import { connection } from "next/server";
import { cardDownloadResponse } from "@/lib/cards/download";
import { GUEST_CREATOR } from "@/lib/cards/export";
import { getVisibleCard } from "@/lib/cards/store";
import { apiError } from "@/lib/http/responses";
import { getViewer } from "@/lib/viewer";

// Pobranie zapisanej karty (PNG/JSON). Dostęp wyłącznie przez visibility.ts:
// karta NSFW dla gościa nie istnieje (404), tak samo prywatna dla obcych.

export async function GET(
  request: Request,
  { params }: RouteContext<"/api/cards/[id]/export">,
): Promise<Response> {
  await connection();
  const { id } = await params;
  const format = new URL(request.url).searchParams.get("format") === "json" ? "json" : "png";

  const card = await getVisibleCard(await getViewer(), id);
  if (!card) return apiError("not_found", 404);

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
    },
  );
}
