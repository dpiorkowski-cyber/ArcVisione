import { z } from "zod";
import { env, type Env } from "@/lib/env";

// Argumenty llama.cpp dla ArcVisione (decyzja autora 2026-12-07): przed odpowiedzią modelu
// lokalnego sprawdzamy w Lemonade (GET /health) opcje załadowanego modelu i - gdy różnią się
// od ustawień (LOCAL_LLM_LLAMACPP_ARGS, LOCAL_LLM_LOAD_CONTEXT) - przeładowujemy go przez
// POST /load (bez save_options: zapisane ustawienia modelu w Lemonade zostają). Także bez
// własnych argumentów: model z kontekstem mniejszym niż LOCAL_LLM_CONTEXT jest przeładowywany
// z tym kontekstem (argumenty jak w załadowanym modelu). Lemonade bez
// kluczy nie wymaga autoryzacji; z kluczami argumenty wymagają LEMONADE_ADMIN_API_KEY
// (inaczej 403 admin_required). Klucz nigdy nie trafia do logów ani odpowiedzi.
// Koszt: przeładowanie trwa (tu limit czasu do pierwszego tokenu) i dotyczy też SillyTavern
// na tym samym modelu.

const healthSchema = z.object({
  all_models_loaded: z
    .array(
      z.object({
        model_name: z.string(),
        recipe_options: z
          .object({
            ctx_size: z.number().optional(),
            llamacpp_args: z.string().optional(),
            llamacpp_backend: z.string().optional(),
          })
          .partial()
          .optional(),
      }),
    )
    .default([]),
});

/**
 * Argumenty jako zbiór flag z wartościami, niezależnie od kolejności (Lemonade sortuje je po
 * swojemu: „-fa on -np 1 …” wraca jako „--n-cpu-moe 12 --prio -1 …”). „-1” to wartość, nie flaga.
 */
export function normalizeArgs(args: string): string {
  const groups: string[] = [];
  for (const token of args.trim().split(/\s+/).filter(Boolean)) {
    if (/^--?[a-zA-Z]/.test(token) || groups.length === 0) groups.push(token);
    else groups[groups.length - 1] += ` ${token}`;
  }
  return groups.sort().join(" ");
}

/**
 * Kontekst, z którym model ma być załadowany: `LOCAL_LLM_LOAD_CONTEXT`, a bez niego co najmniej
 * `LOCAL_LLM_CONTEXT` (decyzja autora 2026-12-07: Lemonade z 20370 przy budżecie ArcVisione 32768
 * ucinał długie sesje Big Card). Większy kontekst załadowanego modelu zostaje.
 */
function wantedContext(config: Env, loaded: number | undefined): number | undefined {
  if (config.LOCAL_LLM_LOAD_CONTEXT !== undefined) return config.LOCAL_LLM_LOAD_CONTEXT;
  if (loaded === undefined) return undefined;
  return Math.max(loaded, config.LOCAL_LLM_CONTEXT);
}

export type LoadOutcome = "off" | "unchanged" | "reloaded" | "failed";

/** Tylko do przeładowania raz na zmianę ustawień, gdy Lemonade nie podaje opcji w /health. */
let lastApplied: string | null = null;

export async function ensureLocalModelOptions({
  fetchImpl = fetch,
  log = console.error,
  config = env(),
}: {
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
  /** Tylko testy: konfiguracja zamiast `env()`. */
  config?: Env;
} = {}): Promise<LoadOutcome> {
  if (config.LOCAL_LLM_MODE === "mock") return "off";
  const ownArgs = config.LOCAL_LLM_LLAMACPP_ARGS.trim();
  const base = config.LOCAL_LLM_BASE_URL;
  const model = config.LOCAL_LLM_MODEL;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (config.LEMONADE_ADMIN_API_KEY) {
    headers.authorization = `Bearer ${config.LEMONADE_ADMIN_API_KEY}`;
  }

  let current: { ctx_size?: number; llamacpp_args?: string; llamacpp_backend?: string } | null =
    null;
  try {
    const res = await fetchImpl(`${base}/health`, {
      headers,
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    if (res.ok) {
      const health = healthSchema.safeParse(await res.json());
      const loaded = health.success
        ? health.data.all_models_loaded.find((m) => m.model_name === model)
        : undefined;
      current = loaded ? (loaded.recipe_options ?? {}) : null;
    }
  } catch {
    // Brak odpowiedzi /health: próbujemy załadować (błąd i tak wyjdzie przy /load).
  }

  // Bez własnych argumentów: argumenty załadowanego modelu (zmienia się tylko kontekst).
  // Nieznane (model niezaładowany, /health bez opcji) = nic nie ruszamy.
  const args = ownArgs || current?.llamacpp_args;
  if (args === undefined) return "off";
  const ctx = wantedContext(config, current?.ctx_size);
  const wanted = `${normalizeArgs(args)}|${ctx ?? ""}`;
  if (current?.llamacpp_args !== undefined) {
    const loaded = `${normalizeArgs(current.llamacpp_args)}|${ctx === undefined ? "" : (current.ctx_size ?? "")}`;
    if (loaded === wanted) return "unchanged";
  } else if (current && lastApplied === wanted) {
    return "unchanged";
  }

  const started = Date.now();
  try {
    const res = await fetchImpl(`${base}/load`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model_name: model,
        llamacpp_args: args,
        ...(ctx !== undefined ? { ctx_size: ctx } : {}),
        ...(current?.llamacpp_backend ? { llamacpp_backend: current.llamacpp_backend } : {}),
      }),
      signal: AbortSignal.timeout(config.LOCAL_LLM_FIRST_TOKEN_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) {
      // Bez treści odpowiedzi (mogłaby zawierać szczegóły konfiguracji), tylko kod.
      log(
        `[llm] przeładowanie modelu z argumentami ArcVisione nie powiodło się: HTTP ${res.status}${
          res.status === 403 ? " (Lemonade wymaga LEMONADE_ADMIN_API_KEY)" : ""
        }`,
      );
      return "failed";
    }
    lastApplied = wanted;
    log(
      `[llm] model przeładowany przez ArcVisione: kontekst ${ctx ?? "bez zmian"}${
        ownArgs ? ", argumenty z ustawień" : ""
      } (${Date.now() - started} ms)`,
    );
    return "reloaded";
  } catch {
    log("[llm] przeładowanie modelu z argumentami ArcVisione: brak odpowiedzi Lemonade");
    return "failed";
  }
}

/** Tylko testy. */
export function resetModelLoadState(): void {
  lastApplied = null;
}
