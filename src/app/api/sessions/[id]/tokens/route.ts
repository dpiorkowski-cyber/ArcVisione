import { z } from "zod";
import { CARD_LIMITS } from "@/lib/cards/schema";
import { apiError } from "@/lib/http/responses";
import { countTokens } from "@/lib/llm/tokenize";
import { sessionFromRequest } from "@/lib/sessions/access";

// Liczba tokenów Description w panelu kreatora (tokenizer modelu lokalnego albo przybliżenie).
// Dostęp jak do całej sesji (właściciel); tekst nie jest zapisywany.

const bodySchema = z.object({ text: z.string().max(CARD_LIMITS.description) });

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/tokens">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  return Response.json(await countTokens(parsed.data.text));
}
