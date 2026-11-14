import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { providerErrorResponse, verifyKeyAndModel } from "@/lib/providers/api";
import { createConnection, listConnections } from "@/lib/providers/store";
import {
  connectionKeySchema,
  connectionLabelSchema,
  connectionModelSchema,
  providerTypeSchema,
} from "@/lib/providers/types";

// Własne połączenia z providerami (Faza 5). Odpowiedzi nigdy nie zawierają klucza.

export async function GET(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  return Response.json({ connections: await listConnections(auth.user.id) });
}

const createSchema = z.object({
  label: connectionLabelSchema,
  type: providerTypeSchema,
  model: connectionModelSchema,
  key: connectionKeySchema,
});

/** Test klucza (lista modeli), sprawdzenie modelu, zapis z zaszyfrowanym kluczem. */
export async function POST(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const input = parsed.data;

  try {
    const check = await verifyKeyAndModel(input.type, input.key, input.model);
    if (!check.ok) return check.response;
    const connection = await createConnection(auth.user.id, {
      ...input,
      contextLength: check.contextLength,
    });
    return Response.json({ connection }, { status: 201 });
  } catch (err) {
    return providerErrorResponse(err);
  }
}
