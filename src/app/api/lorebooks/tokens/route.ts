import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { apiError } from "@/lib/http/responses";
import { countTokens } from "@/lib/llm/tokenize";
import { LOREBOOK_LIMITS } from "@/lib/lorebooks/schema";

// Liczba tokenów treści wpisów w edytorze lorebooka (tokenizer modelu lokalnego albo
// przybliżenie, jak `/api/sessions/[id]/tokens`). Tylko zalogowany; tekst nie jest zapisywany.
// `exact` = wszystkie liczby z tokenizera.

const MAX_TOTAL_CHARS = 400_000;

const bodySchema = z.object({
  texts: z
    .array(z.string().max(LOREBOOK_LIMITS.content))
    .max(LOREBOOK_LIMITS.entries)
    .refine((texts) => texts.reduce((sum, t) => sum + t.length, 0) <= MAX_TOTAL_CHARS),
});

export async function POST(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const counts: number[] = [];
  let exact = true;
  // Po kolei: Lemonade liczy szybko, a po pierwszym błędzie reszta idzie przybliżeniem.
  for (const text of parsed.data.texts) {
    const result = await countTokens(text);
    counts.push(result.count);
    if (!result.exact && text.trim()) exact = false;
  }
  return Response.json({ counts, exact });
}
