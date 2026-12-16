import { EncryptionKeyMissingError } from "@/lib/crypto";
import { apiError } from "@/lib/http/responses";
import { ProviderCheckError, listModels, type ProviderModel } from "./check";
import { ConnectionKeyError, ConnectionLimitError } from "./store";
import { TailnetUrlError } from "./tailnet-url";
import type { ProviderType } from "./types";

// Wspólne dla tras /api/me/providers: mapowanie błędów na odpowiedzi (bez treści błędu,
// która mogłaby zawierać klucz) i sprawdzenie modelu względem listy providera.

export function providerErrorResponse(err: unknown): Response {
  if (err instanceof ProviderCheckError) {
    if (err.code === "invalid_key") return apiError("invalid_key", 400);
    if (err.code === "timeout") return apiError("timeout", 504);
    return apiError("provider_unavailable", 502);
  }
  if (err instanceof TailnetUrlError) return apiError(err.code, 400);
  if (err instanceof ConnectionLimitError) return apiError("connection_limit", 409);
  if (err instanceof ConnectionKeyError) return apiError("key_unreadable", 409);
  if (err instanceof EncryptionKeyMissingError) {
    console.error("[providers] APP_ENCRYPTION_KEY nie jest ustawiony");
    return apiError("encryption_unavailable", 500);
  }
  console.error("[providers] nieoczekiwany błąd", err instanceof Error ? err.name : typeof err);
  return apiError("internal", 500);
}

/**
 * Sprawdza klucz (lista modeli) i model: musi być na liście, chyba że provider zwrócił
 * pustą listę (wtedy model podany ręcznie). Rzuca ProviderCheckError.
 */
export async function verifyKeyAndModel(
  type: ProviderType,
  key: string,
  model: string,
  baseUrl?: string | null,
): Promise<{ ok: true; contextLength: number | null } | { ok: false; response: Response }> {
  const models: ProviderModel[] = await listModels(type, key, fetch, undefined, baseUrl);
  const found = models.find((m) => m.id === model);
  if (models.length > 0 && !found) {
    return { ok: false, response: apiError("model_not_available", 400) };
  }
  return { ok: true, contextLength: found?.contextLength ?? null };
}
