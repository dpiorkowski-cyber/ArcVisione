import { TailnetUrlError, assertTailnetUrl } from "./tailnet-url";
import { PROVIDER_BASE_URLS, isPublicProviderType, type ProviderType } from "./types";

// Test klucza i lista modeli providera (Faza 5 krok 3). Base URL stały (types.ts).
// `fetchImpl` wstrzykiwany - testy nigdy nie wołają prawdziwych API.
// Błędy nigdy nie zawierają klucza ani treści odpowiedzi providera.

export const CHECK_TIMEOUT_MS = 10_000;
const ANTHROPIC_VERSION = "2023-06-01";

export type ProviderCheckCode = "invalid_key" | "provider_unavailable" | "timeout";

export class ProviderCheckError extends Error {
  constructor(readonly code: ProviderCheckCode) {
    super(code);
    this.name = "ProviderCheckError";
  }
}

export type ProviderModel = { id: string; contextLength?: number };

type FetchImpl = typeof fetch;

/** Nagłówki autoryzacji per typ providera. */
export function authHeaders(type: ProviderType, key: string): Record<string, string> {
  if (type === "ANTHROPIC") return { "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION };
  // Serwer w tailnecie bez klucza: bez nagłówka.
  if (type === "TAILNET" && !key.trim()) return {};
  return { authorization: `Bearer ${key}` };
}

/** Usuwa klucz z tekstu (komunikaty błędów, logi). */
export function redactSecret(text: string, key: string): string {
  const k = key.trim();
  return k.length >= 4 ? text.split(k).join("[redacted]") : text;
}

async function getJson(
  url: string,
  headers: Record<string, string>,
  fetchImpl: FetchImpl,
  timeoutMs: number,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "GET",
      headers: { accept: "application/json", ...headers },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
      cache: "no-store",
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    throw new ProviderCheckError(
      name === "TimeoutError" || name === "AbortError" ? "timeout" : "provider_unavailable",
    );
  }
  if (res.status === 401 || res.status === 403) throw new ProviderCheckError("invalid_key");
  if (!res.ok) throw new ProviderCheckError("provider_unavailable");
  try {
    return await res.json();
  } catch {
    throw new ProviderCheckError("provider_unavailable");
  }
}

function parseModels(body: unknown): ProviderModel[] {
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) throw new ProviderCheckError("provider_unavailable");
  const out: ProviderModel[] = [];
  for (const item of data) {
    const id = (item as { id?: unknown })?.id;
    if (typeof id !== "string" || !id || id.length > 200) continue;
    const ctx = (item as { context_length?: unknown }).context_length;
    out.push(
      typeof ctx === "number" && Number.isInteger(ctx) && ctx > 0
        ? { id, contextLength: ctx }
        : { id },
    );
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Sprawdza klucz i zwraca listę modeli. OpenRouter udostępnia /models bez klucza,
 * więc klucz sprawdzamy osobno przez /auth/key.
 */
export async function listModels(
  type: ProviderType,
  key: string,
  fetchImpl: FetchImpl = fetch,
  timeoutMs: number = CHECK_TIMEOUT_MS,
  /** Tylko TAILNET: adres serwera (sprawdzany tu przez assertTailnetUrl, przed każdym żądaniem). */
  baseUrl?: string | null,
): Promise<ProviderModel[]> {
  let base: string;
  if (isPublicProviderType(type)) {
    base = PROVIDER_BASE_URLS[type];
  } else {
    if (!baseUrl) throw new TailnetUrlError("tailnet_url_invalid");
    base = await assertTailnetUrl(baseUrl);
  }
  const headers = authHeaders(type, key);
  if (type === "OPENROUTER") await getJson(`${base}/auth/key`, headers, fetchImpl, timeoutMs);
  const url = type === "ANTHROPIC" ? `${base}/models?limit=1000` : `${base}/models`;
  return parseModels(await getJson(url, headers, fetchImpl, timeoutMs));
}
