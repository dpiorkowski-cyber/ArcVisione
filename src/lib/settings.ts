import { db } from "@/lib/db";
import {
  baseEnv,
  runtimeSettingKeys,
  runtimeSettingsSchema,
  setRuntimeSettings,
  type RuntimeSettings,
} from "@/lib/env";

// Ustawienia modelu AI z panelu admina (tabela AppSetting): nadpisują .env.
// Wczytywane do pamięci procesu przy pierwszym użyciu (`ensureRuntimeConfig` w
// `lib/recipes/loader.ts`) i od razu po zapisie przez admina.

let loaded = false;

export async function reloadSettings(): Promise<void> {
  const rows = await db.appSetting.findMany();
  const raw = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  // Pojedyncza niepoprawna wartość (np. ręczna zmiana w bazie) nie psuje pozostałych.
  const valid: Record<string, unknown> = {};
  for (const key of runtimeSettingKeys) {
    if (raw[key] === undefined) continue;
    const parsed = runtimeSettingsSchema.shape[key].safeParse(raw[key]);
    if (parsed.success) valid[key] = parsed.data;
    else console.error(`[settings] pominięto niepoprawną wartość ${key}`);
  }
  setRuntimeSettings(valid as RuntimeSettings);
  loaded = true;
}

export async function ensureSettings(): Promise<void> {
  if (!loaded) await reloadSettings();
}

export interface SettingView {
  key: keyof RuntimeSettings;
  /** Wartość z .env (albo domyślna). */
  envValue: string;
  /** Wartość z panelu admina; null = używana wartość z .env. */
  value: string | null;
}

export async function listSettings(): Promise<SettingView[]> {
  const rows = await db.appSetting.findMany();
  const base = baseEnv();
  return runtimeSettingKeys.map((key) => ({
    key,
    envValue: String(base[key] ?? ""),
    value: rows.find((r) => r.key === key)?.value ?? null,
  }));
}

/** Zapis ustawień (null = powrót do .env). Wartości już zwalidowane przez wołającego. */
export async function saveSettings(
  changes: Partial<Record<keyof RuntimeSettings, string | null>>,
  adminId: string,
): Promise<void> {
  await db.$transaction(
    Object.entries(changes).map(([key, value]) =>
      value === null
        ? db.appSetting.deleteMany({ where: { key } })
        : db.appSetting.upsert({
            where: { key },
            create: { key, value, updatedById: adminId },
            update: { value, updatedById: adminId },
          }),
    ),
  );
  await reloadSettings();
}
