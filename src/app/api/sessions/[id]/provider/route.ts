import { z } from "zod";
import { apiError } from "@/lib/http/responses";
import { LOCAL_PROVIDER_REF } from "@/lib/llm/providers";
import { getConnection } from "@/lib/providers/store";
import { sessionFromRequest } from "@/lib/sessions/access";
import { beginGeneration, endGeneration } from "@/lib/sessions/generations";
import {
  connectionIsLocalLike,
  loadSession,
  setSessionProvider,
  toSessionView,
} from "@/lib/sessions/store";

// Zmiana modelu trwającej sesji (Faza 5, fallback): np. Lemonade offline -> własne połączenie,
// albo z powrotem na model lokalny. Tylko własne połączenie właściciela; sesja NSFW nigdy
// nie przechodzi na providera publicznego. Nie w trakcie generowania (409 busy).

const bodySchema = z.object({ providerRef: z.string().min(1).max(64) });

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/provider">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;
  const { session, owner } = result;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { providerRef } = parsed.data;

  if (providerRef !== LOCAL_PROVIDER_REF) {
    if (owner.kind !== "user") return apiError("not_found", 404);
    const connection = await getConnection(owner.userId, providerRef);
    if (!connection) return apiError("not_found", 404);
    // Serwer w tailnecie (M7) jak model lokalny: sesja NSFW może na niego przejść.
    if (session.requestedRating === "NSFW" && !connectionIsLocalLike(connection)) {
      return apiError("rating_not_allowed", 403);
    }
  }

  const generation = beginGeneration(id);
  if (!generation) return apiError("busy", 409);
  try {
    await setSessionProvider(id, providerRef);
  } finally {
    endGeneration(id, generation);
  }

  const updated = await loadSession(id, owner);
  if (!updated) return apiError("not_found", 404);
  const view = toSessionView(updated);
  return Response.json({
    provider: view.provider,
    context: view.context,
    rating: view.rating,
    requestedRating: view.requestedRating,
    maxRating: view.maxRating,
  });
}
