import { streamText } from "ai";
import { env } from "@/lib/env";
import { localModel, localProviderOptions, type ProviderRef } from "./providers";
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
  providerRef: ProviderRef;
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

/** Przerywa, gdy przez `ms` nie przyszedł żaden token (rozumowanie albo tekst). */
function idleTimer(ms: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reset = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new Error("idle timeout")), ms);
  };
  reset();
  return { signal: controller.signal, reset, clear: () => clearTimeout(timer) };
}

/**
 * Strumieniuje odpowiedź modelu i zwraca jej pełny tekst.
 * LOCAL_LLM_TIMEOUT_MS = maksymalny czas bez nowego tokenu (ładowanie modelu,
 * przetwarzanie promptu, przerwy w generowaniu). Długość ogranicza max_tokens.
 * Rzuca GatewayError albo powód przerwania `signal` (klient się rozłączył).
 */
export async function streamChat(options: StreamChatOptions): Promise<ChatResult> {
  const { system, messages, signal, onEvent } = options;
  const config = env();

  const release = await localQueue().acquire({
    signal,
    onPosition: (position) => onEvent({ type: "queue", position }),
  });

  const idle = idleTimer(config.LOCAL_LLM_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, idle.signal]) : idle.signal;
  const timedOut = () => idle.signal.aborted && !signal?.aborted;

  try {
    onEvent({ type: "start" });
    const result = streamText({
      model: localModel(),
      instructions: system,
      messages,
      maxOutputTokens: config.LOCAL_LLM_MAX_TOKENS,
      maxRetries: 0,
      abortSignal: combined,
      providerOptions: localProviderOptions(),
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
          if (timedOut()) throw new GatewayError("Brak tokenów w limicie czasu", "timeout");
          throw new GatewayError(describe(part.error), "provider");
      }
    }
    if (signal?.aborted) throw signal.reason;
    if (timedOut()) throw new GatewayError("Brak tokenów w limicie czasu", "timeout");
    if (!text.trim()) throw new GatewayError("Model zwrócił pustą odpowiedź", "empty");
    return { text, truncated };
  } catch (error) {
    if (timedOut() && !(error instanceof GatewayError)) {
      throw new GatewayError("Brak tokenów w limicie czasu", "timeout");
    }
    throw error;
  } finally {
    idle.clear();
    release();
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
