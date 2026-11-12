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
  | "busy"
  | "nothing_to_answer"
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
