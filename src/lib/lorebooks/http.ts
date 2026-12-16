import { z } from "zod";
import { apiError } from "@/lib/http/responses";
import type { LorebookError } from "./store";

// Wspólne dla tras /api/lorebooks/*.

export const idSchema = z.string().min(1).max(64);

export function lorebookErrorResponse(error: LorebookError): Response {
  switch (error) {
    case "unauthorized":
      return apiError("unauthorized", 401);
    case "limit":
      return apiError("rate_limited", 429);
    case "rating_not_allowed":
      return apiError("rating_not_allowed", 403);
    case "source_unavailable":
      return apiError("source_unavailable", 409);
    default:
      return apiError("not_found", 404);
  }
}
