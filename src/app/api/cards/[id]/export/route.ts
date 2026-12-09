import { connection } from "next/server";
import { z } from "zod";
import { cardDownloadResponse, EXPORT_FORMATS } from "@/lib/cards/download";
import { GUEST_CREATOR } from "@/lib/cards/export";
import { getVisibleCard } from "@/lib/cards/store";
import { apiError } from "@/lib/http/responses";
import { toCharacterBook } from "@/lib/lorebooks/st-format";
import { getExportableLorebook } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Pobranie zapisanej karty (PNG/JSON). Dostęp wyłącznie przez visibility.ts:
// karta NSFW dla gościa nie istnieje (404), tak samo prywatna dla obcych.
// `?format=`: png (domyślnie, V2 + V3 w chunkach), json (V2), json-v3.

const formatSchema = z.enum(EXPORT_FORMATS).catch("png");

export async function GET(
  request: Request,
  { params }: RouteContext<"/api/cards/[id]/export">,
): Promise<Response> {
  await connection();
  const { id } = await params;
  const format = formatSchema.parse(new URL(request.url).searchParams.get("format"));

  const viewer = await getViewer();
  const card = await getVisibleCard(viewer, id);
  if (!card) return apiError("not_found", 404);
  // Lorebook główny wbudowany tylko, gdy oglądający go widzi (visibility.ts, D2c).
  const book = card.lorebookId ? await getExportableLorebook(viewer, card.lorebookId) : null;

  return cardDownloadResponse(
    format,
    {
      name: card.name,
      description: card.description,
      firstMessage: card.firstMessage,
      tags: card.tags,
      alternateGreetings: card.alternateGreetings,
      ...(card.kind === "WORLD"
        ? { systemPrompt: card.systemPrompt, postHistory: card.postHistory }
        : {}),
    },
    card.imageKey,
    {
      creator: card.ownerName ?? GUEST_CREATOR,
      characterVersion: String(card.version),
      cardId: card.id,
      recipe: card.sourceRecipe,
      recipeVersion: card.sourceRecipeVersion,
      createdAt: new Date(card.createdAt),
      updatedAt: new Date(card.updatedAt),
    },
    book ? toCharacterBook(book, book.entries) : undefined,
  );
}
