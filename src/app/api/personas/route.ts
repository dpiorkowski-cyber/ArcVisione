import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { createPersona, listMyPersonas, personaInputSchema } from "@/lib/personas/store";
import { getViewer } from "@/lib/viewer";

// „Moje persony”: tylko zalogowany użytkownik, zawsze własne persony.

const createSchema = personaInputSchema.extend({
  cardId: z.string().min(1).max(64).optional(),
});

export async function GET(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  return Response.json({ personas: await listMyPersonas(await getViewer()) });
}

export async function POST(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { cardId, ...input } = parsed.data;
  const result = await createPersona(await getViewer(), input, cardId);
  if (!result.ok) {
    if (result.error === "unauthorized") return apiError("unauthorized", 401);
    if (result.error === "limit") return apiError("rate_limited", 429);
    return apiError("not_found", 404);
  }
  return Response.json({ persona: result.persona }, { status: 201 });
}
