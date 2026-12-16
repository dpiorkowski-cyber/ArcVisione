import { ImportError, MAX_IMPORT_BYTES, parseImportedCardWithLorebook } from "@/lib/cards/import";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";

// Odczyt karty z pliku PNG/JSON (First Message Builder, import do galerii). Nic nie zapisuje:
// zwraca pola karty i ewentualny lorebook (`character_book`), który formularz importu może
// odesłać przy zapisie karty (POST /api/cards, tylko zalogowany).

export async function POST(request: Request): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_IMPORT_BYTES + 64 * 1024) return importError("too_large");

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return apiError("invalid_input", 400);
  if (file.size > MAX_IMPORT_BYTES) return importError("too_large");

  try {
    const { card, lorebook } = parseImportedCardWithLorebook(Buffer.from(await file.arrayBuffer()));
    return Response.json({ card, lorebook });
  } catch (error) {
    if (error instanceof ImportError) return importError(error.code);
    throw error;
  }
}

function importError(code: ImportError["code"]): Response {
  return Response.json({ error: `import_${code}` }, { status: code === "too_large" ? 413 : 422 });
}
