import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { providerErrorResponse } from "@/lib/providers/api";
import { listModels } from "@/lib/providers/check";
import { connectionForUse } from "@/lib/providers/store";
import { connectionKeySchema, providerTypeSchema } from "@/lib/providers/types";

// Lista modeli do formularza: nowy klucz ({ type, key }) albo zapisane połączenie ({ id }).
// POST (nie GET), żeby klucz nie trafiał do URL-a ani logów serwera.

const bodySchema = z.union([
  z.object({ type: providerTypeSchema, key: connectionKeySchema }),
  z.object({ id: z.string().min(1).max(64) }),
]);

export async function POST(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);

  try {
    let type, key;
    if ("id" in parsed.data) {
      const connection = await connectionForUse(auth.user.id, parsed.data.id);
      if (!connection) return apiError("not_found", 404);
      ({ type, key } = connection);
    } else {
      ({ type, key } = parsed.data);
    }
    return Response.json({ models: await listModels(type, key) });
  } catch (err) {
    return providerErrorResponse(err);
  }
}
