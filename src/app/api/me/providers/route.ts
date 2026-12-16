import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { providerErrorResponse, verifyKeyAndModel } from "@/lib/providers/api";
import { createConnection, listConnections } from "@/lib/providers/store";
import { TAILNET_URL_MAX, assertTailnetUrl } from "@/lib/providers/tailnet-url";
import {
  PUBLIC_PROVIDER_TYPES,
  connectionKeySchema,
  connectionLabelSchema,
  connectionModelSchema,
  tailnetKeySchema,
} from "@/lib/providers/types";

// Własne połączenia z providerami (Faza 5). Odpowiedzi nigdy nie zawierają klucza.

export async function GET(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  return Response.json({ connections: await listConnections(auth.user.id) });
}

const createSchema = z.discriminatedUnion("type", [
  z.object({
    label: connectionLabelSchema,
    type: z.enum(PUBLIC_PROVIDER_TYPES),
    model: connectionModelSchema,
    key: connectionKeySchema,
  }),
  // Serwer w tailnecie (M7): adres podaje admin, klucz opcjonalny.
  z.object({
    label: connectionLabelSchema,
    type: z.literal("TAILNET"),
    model: connectionModelSchema,
    key: tailnetKeySchema.default(""),
    baseUrl: z.string().max(TAILNET_URL_MAX),
  }),
]);

/** Test klucza (lista modeli), sprawdzenie modelu, zapis z zaszyfrowanym kluczem. */
export async function POST(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const input = parsed.data;
  if (input.type === "TAILNET" && auth.user.role !== "ADMIN") return apiError("admin_only", 403);

  try {
    // TAILNET: adres sprawdzony (składnia + DNS) i znormalizowany przed testem i zapisem.
    const baseUrl = input.type === "TAILNET" ? await assertTailnetUrl(input.baseUrl) : null;
    const check = await verifyKeyAndModel(input.type, input.key, input.model, baseUrl);
    if (!check.ok) return check.response;
    const connection = await createConnection(auth.user.id, {
      ...input,
      baseUrl,
      contextLength: check.contextLength,
    });
    return Response.json({ connection }, { status: 201 });
  } catch (err) {
    return providerErrorResponse(err);
  }
}
