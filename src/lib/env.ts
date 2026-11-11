import { z } from "zod";

// Konfiguracja serwera z .env, walidowana raz przy pierwszym użyciu.
// Tylko po stronie serwera: nie importuj w komponentach klienckich.

const csv = z
  .string()
  .default("")
  .transform((s) =>
    s
      .split(",")
      .map((x) => x.trim().replace(/\/+$/, ""))
      .filter(Boolean),
  );

const schema = z.object({
  APP_ORIGINS: csv,
  BETTER_AUTH_SECRET: z.string().min(16, "BETTER_AUTH_SECRET: min. 16 znaków"),

  LOCAL_LLM_BASE_URL: z.url().default("http://localhost:13305/api/v1"),
  LOCAL_LLM_MODEL: z.string().min(1, "LOCAL_LLM_MODEL nie może być pusty"),
  LOCAL_LLM_CONTEXT: z.coerce.number().int().positive().default(32768),
  LOCAL_LLM_CONCURRENCY: z.coerce.number().int().positive().default(1),
  LOCAL_LLM_MAX_TOKENS: z.coerce.number().int().positive().default(2048),
  LOCAL_LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(180000),
  LOCAL_LLM_THINKING: z.enum(["on", "off"]).default("off"),

  GUEST_SESSIONS_PER_DAY: z.coerce.number().int().nonnegative().default(10),
  GUEST_CARD_SAVES_PER_DAY: z.coerce.number().int().nonnegative().default(20),
  GUEST_EDIT_HOURS: z.coerce.number().positive().default(24),
  GUEST_MESSAGES_PER_SESSION: z.coerce.number().int().positive().default(80),
  MAX_MESSAGE_CHARS: z.coerce.number().int().positive().default(8000),
  STORAGE_DIR: z.string().default("./data/images"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    // Puste wartości z .env (KEY=) traktujemy jak brak, żeby zadziałały domyślne.
    const raw = Object.fromEntries(
      Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ""),
    );
    cached = schema.parse(raw);
  }
  return cached;
}
