import { z } from "zod";
import { requireAdminRequest } from "@/lib/auth/require";
import { runtimeSettingKeys, runtimeSettingsSchema } from "@/lib/env";
import { apiError } from "@/lib/http/responses";
import { listSettings, saveSettings } from "@/lib/settings";

// Ustawienia modelu AI (panel admina): wartości z .env i nadpisania. PUT: { values: { KEY:
// "wartość" | null } } - null = powrót do .env. Adres Lemonade nie jest ustawieniem (tylko .env).

const bodySchema = z.object({
  // partialRecord: w zod 4 `record` z kluczem enum wymaga wszystkich kluczy.
  // 1000 znaków: argumenty llama.cpp; pozostałe ustawienia mają własne limity w schemacie.
  values: z.partialRecord(z.enum(runtimeSettingKeys), z.string().trim().max(1000).nullable()),
});

export async function GET(request: Request): Promise<Response> {
  const auth = await requireAdminRequest(request);
  if ("error" in auth) return auth.error;
  return Response.json({ settings: await listSettings() });
}

export async function PUT(request: Request): Promise<Response> {
  const auth = await requireAdminRequest(request);
  if ("error" in auth) return auth.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);

  // Każda wartość walidowana schematem ustawienia; pusta = powrót do .env.
  const changes: Record<string, string | null> = {};
  const invalid: string[] = [];
  for (const [key, raw] of Object.entries(parsed.data.values)) {
    const k = key as (typeof runtimeSettingKeys)[number];
    if (raw === null || raw === "") {
      changes[k] = null;
      continue;
    }
    const value = runtimeSettingsSchema.shape[k].safeParse(raw);
    if (value.success) changes[k] = String(value.data);
    else invalid.push(k);
  }
  if (invalid.length) {
    return Response.json({ error: "invalid_input", fields: invalid }, { status: 400 });
  }
  await saveSettings(changes, auth.admin.id);
  return Response.json({ settings: await listSettings() });
}
