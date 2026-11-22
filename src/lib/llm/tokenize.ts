import { z } from "zod";
import { env } from "@/lib/env";
import { ensureSettings } from "@/lib/settings";
import { isMockMode } from "./mock";
import { estimateTokens } from "./tokens";

// Prawdziwa liczba tokenów tekstu karty: POST /tokenize na Lemonade (tokenizer modelu
// lokalnego, bez generacji i bez kolejki GPU). Liczba podawana przez model w odpowiedzi
// bywa mocno zaniżona (Big Card: model ~920, tokenizer 1324), a przybliżenie znaki/4 myli się
// dla polskiego o ~30%. Tryb mock, Lemonade offline albo błąd = przybliżenie (`exact: false`).

export interface TokenCount {
  count: number;
  /** true = tokenizer modelu lokalnego, false = przybliżenie znaki/4. */
  exact: boolean;
}

const TIMEOUT_MS = 3_000;
/** Po błędzie nie pytamy Lemonade przez chwilę (edycja wysyła zapytania co kilka sekund). */
const RETRY_AFTER_MS = 30_000;

const responseSchema = z.object({ tokens: z.array(z.number()) });

let unavailableUntil = 0;

export function estimateCount(text: string): TokenCount {
  return { count: estimateTokens(text), exact: false };
}

export async function countTokens(
  text: string,
  { fetchImpl = fetch, now = Date.now }: { fetchImpl?: typeof fetch; now?: () => number } = {},
): Promise<TokenCount> {
  await ensureSettings();
  if (!text.trim() || isMockMode() || now() < unavailableUntil) return estimateCount(text);
  const { LOCAL_LLM_BASE_URL, LOCAL_LLM_MODEL } = env();
  try {
    const res = await fetchImpl(`${LOCAL_LLM_BASE_URL}/tokenize`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: LOCAL_LLM_MODEL, content: text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = responseSchema.safeParse(await res.json());
    if (!parsed.success) throw new Error("bad response");
    return { count: parsed.data.tokens.length, exact: true };
  } catch {
    unavailableUntil = now() + RETRY_AFTER_MS;
    return estimateCount(text);
  }
}

/** Tylko testy: zapomnij przerwę po błędzie. */
export function resetTokenizeState(): void {
  unavailableUntil = 0;
}
