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

/**
 * Argumenty llama-server dla Lemonade: tylko flagi i proste wartości (bez cudzysłowów i znaków
 * powłoki). Flagi, które Lemonade ustawia sam (model, port, kontekst, szablon), są odrzucane.
 */
export const FORBIDDEN_LLAMACPP_FLAGS = [
  "-m",
  "--model",
  "--port",
  "--host",
  "-c",
  "--ctx-size",
  "--jinja",
  "--device",
  "--mmproj",
  "--model-draft",
  "--embeddings",
  "--reranking",
  "--metrics",
];
export const llamacppArgsSchema = z
  .string()
  .trim()
  .max(1000)
  .regex(/^[\w\s.,:=/+-]*$/, "llama.cpp args: tylko flagi i proste wartości")
  .refine(
    (s) => !s.split(/\s+/).some((t) => FORBIDDEN_LLAMACPP_FLAGS.includes(t.split("=")[0]!)),
    "llama.cpp args: flaga ustawiana przez Lemonade",
  );

const schema = z
  .object({
    APP_ORIGINS: csv,
    BETTER_AUTH_SECRET: z.string().min(16, "BETTER_AUTH_SECRET: min. 16 znaków"),
    // Klucz szyfrowania kluczy API providerów (src/lib/crypto.ts). Opcjonalny: wymagany
    // dopiero przy pierwszym użyciu szyfrowania (encryptionKey()).
    APP_ENCRYPTION_KEY: z
      .string()
      .refine(
        (s) => /^[A-Za-z0-9+/]+={0,2}$/.test(s) && Buffer.from(s, "base64").length === 32,
        "APP_ENCRYPTION_KEY: base64 dokładnie 32 bajtów",
      )
      .optional(),

    LOCAL_LLM_MODE: z.enum(["lemonade", "mock"]).default("lemonade"),
    LOCAL_LLM_BASE_URL: z.url().default("http://localhost:13305/api/v1"),
    // Wymagany w trybie lemonade (sprawdzane niżej); w trybie mock nieużywany.
    LOCAL_LLM_MODEL: z.string().default(""),
    LOCAL_LLM_CONTEXT: z.coerce.number().int().positive().default(32768),
    LOCAL_LLM_CONCURRENCY: z.coerce.number().int().positive().default(1),
    LOCAL_LLM_MAX_TOKENS: z.coerce.number().int().positive().default(2048),
    LOCAL_LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(180000),
    // Czas do pierwszego tokenu (ładowanie modelu + przetwarzanie długiego promptu).
    LOCAL_LLM_FIRST_TOKEN_TIMEOUT_MS: z.coerce.number().int().positive().default(600000),
    LOCAL_LLM_THINKING: z.enum(["on", "off"]).default("off"),
    // Argumenty llama.cpp dla ArcVisione (`lib/llm/model-load.ts`): puste = model jak w Lemonade.
    // Inne niż załadowane = przeładowanie modelu przed odpowiedzią (POST /load w Lemonade).
    LOCAL_LLM_LLAMACPP_ARGS: llamacppArgsSchema.default(""),
    // Okno kontekstu przy przeładowaniu (ctx_size); brak = jak w załadowanym modelu.
    LOCAL_LLM_LOAD_CONTEXT: z.coerce.number().int().min(1024).max(2_000_000).optional(),
    // Klucz admina Lemonade (`LEMONADE_ADMIN_API_KEY` Lemonade), tylko gdy Lemonade ma klucze.
    // Wyłącznie po stronie serwera: nigdy w odpowiedziach API, logach ani panelu admina.
    LEMONADE_ADMIN_API_KEY: z.string().min(1).optional(),

    // Providerzy publiczni (Faza 5): limit odpowiedzi, timeout bezczynności, domyślne okno
    // kontekstu, gdy provider nie podaje go dla modelu.
    PUBLIC_LLM_MAX_TOKENS: z.coerce.number().int().positive().default(4096),
    PUBLIC_LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
    PUBLIC_LLM_CONTEXT: z.coerce.number().int().positive().default(128000),

    // Tryb mock (ARCHITECTURE.md 5.2): odtwarza tests/fixtures/<recipeKey>/<scenario>/NN.md.
    MOCK_SCENARIO: z
      .string()
      .regex(/^[a-z0-9-]+$/, "MOCK_SCENARIO: tylko a-z, 0-9 i -")
      .default("happy"),
    MOCK_DELAY_MS: z.coerce.number().int().nonnegative().default(20),
    ALLOW_MOCK: z.enum(["true", "false"]).default("false"),

    GUEST_SESSIONS_PER_DAY: z.coerce.number().int().nonnegative().default(10),
    GUEST_CARD_SAVES_PER_DAY: z.coerce.number().int().nonnegative().default(20),
    GUEST_EDIT_HOURS: z.coerce.number().positive().default(24),
    GUEST_MESSAGES_PER_SESSION: z.coerce.number().int().positive().default(80),
    MAX_MESSAGE_CHARS: z.coerce.number().int().positive().default(8000),
    STORAGE_DIR: z.string().default("./data/images"),
  })
  .superRefine((value, ctx) => {
    if (value.LOCAL_LLM_MODE === "lemonade" && !value.LOCAL_LLM_MODEL) {
      ctx.addIssue({
        code: "custom",
        path: ["LOCAL_LLM_MODEL"],
        message: "LOCAL_LLM_MODEL nie może być pusty (LOCAL_LLM_MODE=lemonade)",
      });
    }
  });

export type Env = z.infer<typeof schema>;

/**
 * Ustawienia modelu AI zmieniane w panelu admina (tabela AppSetting, `lib/settings.ts`).
 * Nadpisują wartości z .env. Bez adresu Lemonade (LOCAL_LLM_BASE_URL) - tylko z .env (SSRF).
 */
export const runtimeSettingsSchema = z
  .object({
    LOCAL_LLM_MODEL: z.string().trim().min(1).max(200),
    LOCAL_LLM_CONTEXT: z.coerce.number().int().min(1024).max(2_000_000),
    LOCAL_LLM_MAX_TOKENS: z.coerce.number().int().min(64).max(200_000),
    LOCAL_LLM_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(3_600_000),
    LOCAL_LLM_FIRST_TOKEN_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(3_600_000),
    LOCAL_LLM_THINKING: z.enum(["on", "off"]),
    LOCAL_LLM_LLAMACPP_ARGS: llamacppArgsSchema,
    LOCAL_LLM_LOAD_CONTEXT: z.coerce.number().int().min(1024).max(2_000_000),
    PUBLIC_LLM_MAX_TOKENS: z.coerce.number().int().min(64).max(200_000),
    PUBLIC_LLM_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(3_600_000),
    PUBLIC_LLM_CONTEXT: z.coerce.number().int().min(1024).max(10_000_000),
  })
  .partial();
export type RuntimeSettings = z.infer<typeof runtimeSettingsSchema>;
export const runtimeSettingKeys = Object.keys(
  runtimeSettingsSchema.shape,
) as (keyof RuntimeSettings)[];

let base: Env | undefined;
let cached: Env | undefined;
let overrides: RuntimeSettings = {};

/** Wartości z .env (bez nadpisań z panelu admina). */
export function baseEnv(): Env {
  if (!base) {
    // Puste wartości z .env (KEY=) traktujemy jak brak, żeby zadziałały domyślne.
    const raw = Object.fromEntries(
      Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ""),
    );
    base = schema.parse(raw);
  }
  return base;
}

export function env(): Env {
  cached ??= { ...baseEnv(), ...overrides };
  return cached;
}

/** Podmienia nadpisania z panelu admina (wołane przez `lib/settings.ts`). */
export function setRuntimeSettings(next: RuntimeSettings): void {
  overrides = next;
  cached = undefined;
}
