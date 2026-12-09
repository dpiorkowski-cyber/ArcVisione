import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { providerErrorResponse } from "@/lib/providers/api";
import { listModels } from "@/lib/providers/check";
import { connectionForUse } from "@/lib/providers/store";
import { TAILNET_URL_MAX } from "@/lib/providers/tailnet-url";
import {
  PUBLIC_PROVIDER_TYPES,
  connectionKeySchema,
  tailnetKeySchema,
  type ProviderType,
} from "@/lib/providers/types";

// Lista modeli do formularza: nowy klucz ({ type, key }) albo zapisane połączenie ({ id }).
// POST (nie GET), żeby klucz nie trafiał do URL-a ani logów serwera.

const bodySchema = z.union([
  z.object({ type: z.enum(PUBLIC_PROVIDER_TYPES), key: connectionKeySchema }),
  // Serwer w tailnecie (M7, tylko admin): adres sprawdzany w listModels (składnia + DNS).
  z.object({
    type: z.literal("TAILNET"),
    key: tailnetKeySchema.default(""),
    baseUrl: z.string().max(TAILNET_URL_MAX),
  }),
  // Zapisane połączenie; TAILNET: opcjonalnie nowy adres (test przed zmianą, zapisany klucz).
  z.object({ id: z.string().min(1).max(64), baseUrl: z.string().max(TAILNET_URL_MAX).optional() }),
]);

export async function POST(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);

  try {
    let type: ProviderType, key: string;
    let baseUrl: string | null = null;
    if ("id" in parsed.data) {
      const connection = await connectionForUse(auth.user.id, parsed.data.id);
      if (!connection) return apiError("not_found", 404);
      ({ type, key, baseUrl } = connection);
      if (parsed.data.baseUrl !== undefined) {
        if (type !== "TAILNET") return apiError("invalid_input", 400);
        baseUrl = parsed.data.baseUrl;
      }
    } else if (parsed.data.type === "TAILNET") {
      if (auth.user.role !== "ADMIN") return apiError("admin_only", 403);
      ({ type, key, baseUrl } = parsed.data);
    } else {
      ({ type, key } = parsed.data);
    }
    return Response.json({ models: await listModels(type, key, fetch, undefined, baseUrl) });
  } catch (err) {
    return providerErrorResponse(err);
  }
}
