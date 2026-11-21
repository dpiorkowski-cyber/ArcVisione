import { env } from "@/lib/env";
import { apiError } from "@/lib/http/responses";
import { consumeRateLimit } from "@/lib/ratelimit";
import { ownerSubject, sessionFromRequest } from "@/lib/sessions/access";
import { beginGeneration, endGeneration } from "@/lib/sessions/generations";
import { saveMessages, sessionContext, systemPrompt } from "@/lib/sessions/store";

// „Cofnij i popraw”: usuwa ostatnią wiadomość użytkownika, na którą model nie odpowiedział
// (brak odpowiedzi albo odpowiedź przerwana Stopem / błędem), i zwraca jej treść do pola
// odpowiedzi. Pierwszej wiadomości (koncept / karta) nie da się cofnąć. W trakcie generowania
// 409 `busy` - najpierw Stop. Gość: limit cofnięć na dobę (inaczej obejście limitu wiadomości).

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/undo">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;
  const { session, owner } = result;

  const generation = beginGeneration(session.id);
  if (!generation) return apiError("busy", 409);
  try {
    const messages = [...session.messages];
    const last = messages.at(-1);
    if (last?.role === "assistant" && last.interrupted) messages.pop();
    const target = messages.at(-1);
    if (target?.role !== "user" || messages.length < 2) {
      return apiError("nothing_to_undo", 409);
    }

    if (owner.kind === "guest") {
      const config = env();
      const allowed = await consumeRateLimit(
        ownerSubject(owner),
        "message_undo",
        config.GUEST_MESSAGES_PER_SESSION,
      );
      if (!allowed) return apiError("rate_limited", 429);
    }

    messages.pop();
    await saveMessages(session.id, messages);
    return Response.json({
      content: target.content,
      messages,
      context: sessionContext(systemPrompt(session), messages, session.contextLimit),
    });
  } finally {
    endGeneration(session.id, generation);
  }
}
