import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { ImportError, MAX_IMPORT_BYTES, parseImportedCardWithLorebook } from "@/lib/cards/import";
import { cardRatingSchema } from "@/lib/cards/rating";
import { apiError } from "@/lib/http/responses";
import { lorebookErrorResponse } from "@/lib/lorebooks/http";
import { LOREBOOK_LIMITS } from "@/lib/lorebooks/schema";
import { parseLorebookFile, type ImportedLorebook } from "@/lib/lorebooks/st-format";
import { createLorebook } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Import lorebooka (tylko zalogowany): plik World Info ST (JSON), sam `character_book` albo
// karta (PNG / JSON) z wbudowanym lorebookiem. Nowy lorebook jest prywatny; kategoria z
// formularza (ponad uprawnienia = 403 rating_not_allowed).

const formSchema = z.object({
  rating: cardRatingSchema.default("SAFE"),
  name: z.string().trim().max(LOREBOOK_LIMITS.name).optional(),
});

function readLorebook(data: Buffer): ImportedLorebook | null {
  try {
    return parseLorebookFile(JSON.parse(data.toString("utf8").replace(/^﻿/, "")));
  } catch {
    // nie JSON lorebooka - może karta (PNG / JSON) z character_book
  }
  try {
    return parseImportedCardWithLorebook(data).lorebook;
  } catch (error) {
    if (error instanceof ImportError) return null;
    throw error;
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_IMPORT_BYTES + 64 * 1024) return importError("too_large");
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return apiError("invalid_input", 400);
  if (file.size > MAX_IMPORT_BYTES) return importError("too_large");
  const fields = formSchema.safeParse({
    rating: form?.get("rating") ?? undefined,
    name: form?.get("name") ?? undefined,
  });
  if (!fields.success) return apiError("invalid_input", 400);

  let data: Buffer = Buffer.from(await file.arrayBuffer());
  if (data.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))) data = data.subarray(3);
  const book = readLorebook(data);
  if (!book) return importError("invalid");
  if (book.entries.length === 0) return importError("no_card");

  const fallbackName = file.name.replace(/\.(json|png)$/i, "").slice(0, LOREBOOK_LIMITS.name);
  const result = await createLorebook(
    await getViewer(),
    {
      name: fields.data.name || book.name || fallbackName || "Lorebook",
      description: book.description,
      visibility: "PRIVATE",
      rating: fields.data.rating,
    },
    book.entries,
  );
  if (!result.ok) return lorebookErrorResponse(result.error);
  return Response.json(
    { id: result.value.id, entries: book.entries.length, skipped: book.skipped },
    { status: 201 },
  );
}

function importError(code: ImportError["code"]): Response {
  return Response.json({ error: `import_${code}` }, { status: code === "too_large" ? 413 : 422 });
}
