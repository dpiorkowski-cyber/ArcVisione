import { z } from "zod";
import { env } from "@/lib/env";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { keepAlive } from "@/lib/http/sse";
import { GatewayError, streamChat } from "@/lib/llm/gateway";
import { isLocalLikeProvider, resolveProvider } from "@/lib/llm/providers";
import { countTokens } from "@/lib/llm/tokenize";
import { draftContextText, fitToContext } from "@/lib/sessions/compress";
import { ConnectionKeyError } from "@/lib/providers/store";
import { currentOwner } from "@/lib/sessions/access";
import { beginGeneration, endGeneration } from "@/lib/sessions/generations";
import {
  countUserMessages,
  loadSession,
  modelSeesCurrentDraft,
  saveMessages,
  sessionContext,
  systemPrompt,
  toModelMessages,
} from "@/lib/sessions/store";
import type { StoredMessage, StreamErrorCode, StreamEvent } from "@/lib/sessions/types";

// Wysyła wiadomość użytkownika (opcjonalnie) i strumieniuje odpowiedź modelu (SSE).
// Bez `content`: odpowiedź na ostatnią wiadomość użytkownika (start sesji, ponowienie).
// Odpowiedź zapisywana raz, po zakończeniu strumienia. Stop (POST .../stop) przerywa
// generację: fragment odpowiedzi zostaje zapisany jako przerwany (`interrupted`).

const bodySchema = z.object({
  content: z.string().trim().min(1).optional(),
});

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/messages">,
): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;

  const { id } = await params;
  const owner = await currentOwner();
  if (!owner) return apiError("not_found", 404);

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { content } = parsed.data;
  const config = env();
  if (content && content.length > config.MAX_MESSAGE_CHARS) {
    return apiError("invalid_input", 400);
  }

  const session = await loadSession(id, owner);
  if (!session) return apiError("not_found", 404);

  const messages = [...session.messages];
  if (content) {
    if (countUserMessages(messages) >= config.GUEST_MESSAGES_PER_SESSION) {
      return apiError("rate_limited", 429);
    }
    messages.push({ role: "user", content, createdAt: new Date().toISOString() });
  } else if (messages.at(-1)?.role !== "user") {
    return apiError("nothing_to_answer", 409);
  }

  const generation = beginGeneration(id);
  if (!generation) return apiError("busy", 409);
  let provider;
  try {
    if (content) await saveMessages(id, messages);
    // Model sesji: lokalny albo własne połączenie właściciela. Usunięte połączenie = błąd
    // provider_missing; wiadomość użytkownika zostaje zapisana (ponowienie po zmianie modelu).
    provider = await resolveProvider(
      session.providerRef,
      owner.kind === "user" ? owner.userId : null,
    );
  } catch (error) {
    endGeneration(id, generation);
    if (error instanceof ConnectionKeyError) {
      return singleEventStream({ type: "error", code: "provider_key" });
    }
    throw error;
  }
  if (!provider) {
    endGeneration(id, generation);
    return singleEventStream({ type: "error", code: "provider_missing" });
  }
  // Przerwanie: klient się rozłączył albo użytkownik kliknął Stop.
  const signal = AbortSignal.any([request.signal, generation.signal]);

  const system = systemPrompt(session);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // Klient już się rozłączył.
        }
      };

      const stopPing = keepAlive(controller);
      let partial = "";
      try {
        // M6: skrócenie tylko wtedy, gdy rozmowa z rezerwą na odpowiedź przekroczyłaby okno.
        const fitted = await fitToContext({
          system,
          messages: toModelMessages(session, messages),
          limit: session.contextLimit,
          reserve: isLocalLikeProvider(provider)
            ? config.LOCAL_LLM_MAX_TOKENS
            : config.PUBLIC_LLM_MAX_TOKENS,
          exactCount:
            provider.kind === "local"
              ? async (text) => {
                  const counted = await countTokens(text);
                  return counted.exact ? counted.count : null;
                }
              : undefined,
          draftText: modelSeesCurrentDraft(session.recipeKey)
            ? undefined
            : draftContextText(session.draft),
        });
        if (fitted.level !== "none") send({ type: "compressed", dropped: fitted.dropped });
        const { text, truncated } = await streamChat({
          provider,
          recipeKey: session.recipeKey,
          system,
          messages: fitted.messages,
          signal,
          onEvent: (event) => {
            if (event.type === "token") partial += event.text;
            // Pętla powtórzeń: odrzucony tekst nie jest zapisywany (także po Stop).
            if (event.type === "restart") partial = "";
            send(event);
          },
        });
        const reply: StoredMessage = {
          role: "assistant",
          content: text,
          createdAt: new Date().toISOString(),
        };
        const updated = [...messages, reply];
        await saveMessages(id, updated);
        send({
          type: "done",
          message: reply,
          context: sessionContext(system, updated, session.contextLimit),
          truncated,
        });
      } catch (error) {
        if (signal.aborted) {
          // Stop albo rozłączenie: zapisz fragment, żeby dało się go kontynuować.
          let updated = messages;
          let message: StoredMessage | null = null;
          if (partial.trim()) {
            message = {
              role: "assistant",
              content: partial,
              createdAt: new Date().toISOString(),
              interrupted: true,
            };
            updated = [...messages, message];
            await saveMessages(id, updated).catch((e) =>
              console.error("[sessions/messages] zapis fragmentu", e),
            );
          }
          if (!request.signal.aborted) {
            send({
              type: "stopped",
              message,
              context: sessionContext(system, updated, session.contextLimit),
            });
          }
        } else {
          send({ type: "error", code: errorCode(error) });
          if (!(error instanceof GatewayError)) console.error("[sessions/messages]", error);
        }
      } finally {
        stopPing();
        endGeneration(id, generation);
        try {
          controller.close();
        } catch {
          // Strumień już zamknięty.
        }
      }
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-store, no-transform",
  "X-Accel-Buffering": "no",
};

function singleEventStream(event: StreamEvent): Response {
  return new Response(`data: ${JSON.stringify(event)}\n\n`, { headers: SSE_HEADERS });
}

function errorCode(error: unknown): StreamErrorCode {
  return error instanceof GatewayError ? error.code : "internal";
}
