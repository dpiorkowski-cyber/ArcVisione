import { z } from "zod";
import { env } from "@/lib/env";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { GatewayError, streamChat } from "@/lib/llm/gateway";
import { currentOwner } from "@/lib/sessions/access";
import { beginGeneration, endGeneration } from "@/lib/sessions/generations";
import {
  countUserMessages,
  loadSession,
  saveMessages,
  sessionContext,
  systemPrompt,
  toChatMessages,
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
  try {
    if (content) await saveMessages(id, messages);
  } catch (error) {
    endGeneration(id, generation);
    throw error;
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

      let partial = "";
      try {
        const { text, truncated } = await streamChat({
          provider: { kind: "local" },
          recipeKey: session.recipeKey,
          system,
          messages: toChatMessages(messages),
          signal,
          onEvent: (event) => {
            if (event.type === "token") partial += event.text;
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
          context: sessionContext(system, updated),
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
            send({ type: "stopped", message, context: sessionContext(system, updated) });
          }
        } else {
          send({ type: "error", code: errorCode(error) });
          if (!(error instanceof GatewayError)) console.error("[sessions/messages]", error);
        }
      } finally {
        endGeneration(id, generation);
        try {
          controller.close();
        } catch {
          // Strumień już zamknięty.
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

function errorCode(error: unknown): StreamErrorCode {
  return error instanceof GatewayError ? error.code : "internal";
}
