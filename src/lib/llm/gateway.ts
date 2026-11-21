import { streamText } from "ai";
import { env } from "@/lib/env";
import type { RecipeKey } from "@/lib/recipes/schema";
import { assertMockAllowed, isMockMode, mockReply, streamMockReply } from "./mock";
import { redactSecret } from "@/lib/providers/check";
import { localModel, localProviderOptions, publicModel, type ResolvedProvider } from "./providers";
import { AsyncQueue } from "./queue";

// Jedyna droga do modeli językowych. Wołane wyłącznie po stronie serwera.

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export type GatewayEvent =
  | { type: "queue"; position: number }
  | { type: "start" }
  /** Model rozumujący zaczął myśleć. Treść rozumowania nie wychodzi poza gateway. */
  | { type: "thinking" }
  | { type: "token"; text: string };

export interface StreamChatOptions {
  /** Provider sesji (`resolveProvider`). Kolejka GPU tylko dla `local`. */
  provider: ResolvedProvider;
  /** Podmiana fetch dla providerów publicznych (testy, bez sieci). */
  fetch?: typeof fetch;
  /** Recipe sesji; w trybie mock wybiera katalog fixture'ów. */
  recipeKey: RecipeKey;
  system: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
  onEvent: (event: GatewayEvent) => void;
}

export interface ChatResult {
  text: string;
  /** Odpowiedź ucięta przez limit max_tokens. */
  truncated: boolean;
}

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly code: "timeout" | "provider" | "empty",
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

const globalForQueue = globalThis as unknown as { localLlmQueue?: AsyncQueue };

export function localQueue(): AsyncQueue {
  globalForQueue.localLlmQueue ??= new AsyncQueue(env().LOCAL_LLM_CONCURRENCY);
  return globalForQueue.localLlmQueue;
}

/**
 * Przerywa, gdy przez `ms` nie przyszedł żaden token (rozumowanie albo tekst). Do pierwszego
 * tokenu obowiązuje osobny, dłuższy limit `firstMs` (ładowanie modelu, przetwarzanie długiego
 * promptu - np. „continue” w Big Card przy prawie pełnym oknie kontekstu).
 */
export function idleTimer(ms: number, firstMs = ms) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const started = Date.now();
  let firstTokenMs: number | null = null;
  const arm = (limit: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new Error("idle timeout")), limit);
  };
  arm(firstMs);
  return {
    signal: controller.signal,
    reset: () => {
      firstTokenMs ??= Date.now() - started;
      arm(ms);
    },
    clear: () => clearTimeout(timer),
    /** Czas do pierwszego tokenu (null = nie przyszedł). */
    firstTokenMs: () => firstTokenMs,
  };
}

/**
 * Strumieniuje odpowiedź modelu i zwraca jej pełny tekst.
 * LOCAL_LLM_TIMEOUT_MS = maksymalny czas bez nowego tokenu (ładowanie modelu,
 * przetwarzanie promptu, przerwy w generowaniu). Długość ogranicza max_tokens.
 * Rzuca GatewayError albo powód przerwania `signal` (klient się rozłączył).
 */
export async function streamChat(options: StreamChatOptions): Promise<ChatResult> {
  const { system, messages, signal, onEvent, provider } = options;
  const config = env();
  const local = provider.kind === "local";
  // Klucz providera publicznego nigdy nie trafia do komunikatu błędu.
  const redact = (text: string) =>
    provider.kind === "public" ? redactSecret(text, provider.connection.key) : text;

  const release = local
    ? await localQueue().acquire({
        signal,
        onPosition: (position) => onEvent({ type: "queue", position }),
      })
    : () => {};

  const idle = local
    ? idleTimer(config.LOCAL_LLM_TIMEOUT_MS, config.LOCAL_LLM_FIRST_TOKEN_TIMEOUT_MS)
    : idleTimer(config.PUBLIC_LLM_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, idle.signal]) : idle.signal;
  const timedOut = () => idle.signal.aborted && !signal?.aborted;
  // Diagnostyka timeoutów (bez treści rozmowy): czy model w ogóle zaczął odpowiadać
  // i jak duży był prompt.
  const timeoutError = () => {
    const first = idle.firstTokenMs();
    const chars = system.length + messages.reduce((sum, m) => sum + m.content.length, 0);
    console.error(
      `[llm] timeout (${provider.kind}): ${
        first === null ? "brak pierwszego tokenu" : `pierwszy token po ${first} ms`
      }, prompt ~${Math.round(chars / 4)} tokenów, ${messages.length} wiadomości`,
    );
    return new GatewayError("Brak tokenów w limicie czasu", "timeout");
  };

  try {
    onEvent({ type: "start" });
    if (isMockMode()) return await streamMock(options, idle.reset);

    const result = streamText({
      model:
        provider.kind === "local" ? localModel() : publicModel(provider.connection, options.fetch),
      instructions: system,
      messages,
      maxOutputTokens: local ? config.LOCAL_LLM_MAX_TOKENS : config.PUBLIC_LLM_MAX_TOKENS,
      maxRetries: 0,
      abortSignal: combined,
      // Domyślnie AI SDK wypisuje błąd strumienia przez console.error z pełną odpowiedzią
      // providera (mogłaby zawierać klucz). Błąd obsługujemy sami niżej (część "error",
      // zredagowany opis), więc domyślny log jest wyłączony.
      onError: () => {},
      ...(local ? { providerOptions: localProviderOptions() } : {}),
    });

    let text = "";
    let thinking = false;
    let truncated = false;
    for await (const part of result.stream) {
      switch (part.type) {
        case "reasoning-delta":
          idle.reset();
          if (!thinking) {
            thinking = true;
            onEvent({ type: "thinking" });
          }
          break;
        case "text-delta":
          idle.reset();
          if (thinking) {
            thinking = false;
            onEvent({ type: "start" });
          }
          text += part.text;
          onEvent({ type: "token", text: part.text });
          break;
        case "finish":
          truncated = part.finishReason === "length";
          break;
        case "error":
          if (signal?.aborted) throw signal.reason;
          if (timedOut()) throw timeoutError();
          throw providerError(redact(describe(part.error)), provider.kind);
      }
    }
    if (signal?.aborted) throw signal.reason;
    if (timedOut()) throw timeoutError();
    if (!text.trim()) throw new GatewayError("Model zwrócił pustą odpowiedź", "empty");
    return { text, truncated };
  } catch (error) {
    if (timedOut() && !(error instanceof GatewayError)) throw timeoutError();
    // Błąd SDK providera publicznego (może nieść szczegóły żądania): tylko zredagowany opis.
    if (!local && !(error instanceof GatewayError) && !signal?.aborted) {
      throw providerError(redact(describe(error)), provider.kind);
    }
    throw error;
  } finally {
    idle.clear();
    release();
  }
}

/** Tryb mock: ta sama kolejka i zdarzenia, odpowiedź z fixture'ów zamiast Lemonade. */
async function streamMock(options: StreamChatOptions, onToken: () => void): Promise<ChatResult> {
  const { recipeKey, messages, signal, onEvent } = options;
  let reply: string;
  try {
    assertMockAllowed();
    const userTurn = messages.filter((m) => m.role === "user").length;
    reply = mockReply(recipeKey, env().MOCK_SCENARIO, userTurn);
  } catch (error) {
    throw new GatewayError(describe(error), "provider");
  }
  let text = "";
  for await (const chunk of streamMockReply(reply, signal)) {
    onToken();
    text += chunk;
    onEvent({ type: "token", text: chunk });
  }
  if (!text.trim()) throw new GatewayError("Fixture mock jest pusty", "empty");
  return { text, truncated: false };
}

/** Błąd providera: krótki, zredagowany wpis w logu serwera (diagnostyka) i GatewayError. */
function providerError(message: string, kind: ResolvedProvider["kind"]): GatewayError {
  console.error(`[llm] błąd providera (${kind}): ${message.slice(0, 300)}`);
  return new GatewayError(message, "provider");
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
