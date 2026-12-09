import { env } from "@/lib/env";
import { isAllowedOrigin } from "./origin";

export type ApiErrorCode =
  | "forbidden_origin"
  | "invalid_input"
  | "not_found"
  | "unauthorized"
  | "conflict"
  | "rate_limited"
  /** Kategoria karty ponad uprawnienia konta (Faza 4.1). */
  | "rating_not_allowed"
  /** Połączenia z providerami (Faza 5). */
  | "invalid_key"
  | "provider_unavailable"
  | "timeout"
  | "connection_limit"
  | "model_not_available"
  | "encryption_unavailable"
  /** Zapisanego klucza nie da się odszyfrować - trzeba podać nowy. */
  | "key_unreadable"
  | "busy"
  | "nothing_to_answer"
  /** „Cofnij i popraw”: brak wiadomości użytkownika bez odpowiedzi. */
  | "nothing_to_undo"
  /** Lorebook: źródło kopii prywatne / usunięte („Pobierz zmiany ze źródła”). */
  | "source_unavailable"
  /** FM Builder „Dodaj jako wariant”: karta ma już maks. liczbę wariantów startu (M5). */
  | "greetings_full"
  /** Serwer w tailnecie (M7): tylko admin, adres tylko `*.ts.net` / IP Tailscale. */
  | "admin_only"
  | "tailnet_url_invalid"
  | "tailnet_address"
  | "internal";

export function apiError(code: ApiErrorCode, status: number): Response {
  return Response.json({ error: code }, { status });
}

/** Zwraca odpowiedź 403, gdy Origin nie jest dozwolony; w przeciwnym razie null. */
export function rejectForeignOrigin(request: Request): Response | null {
  return isAllowedOrigin(request.headers.get("origin"), env().APP_ORIGINS)
    ? null
    : apiError("forbidden_origin", 403);
}
