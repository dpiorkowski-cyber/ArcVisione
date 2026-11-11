import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { buildCardV2, exportFileName, GUEST_CREATOR } from "@/lib/cards/export";
import { embedCharaJson } from "@/lib/cards/png";
import { cardFieldsSchema } from "@/lib/cards/schema";
import { apiError } from "@/lib/http/responses";
import { imageStorage } from "@/lib/images/storage";
import { sessionFromRequest } from "@/lib/sessions/access";

// Pobranie karty (PNG z chunkiem `chara` albo JSON V2) z aktualnych pól edytora.
// Nic nie jest zapisywane na serwerze. Obraz bierzemy ze szkicu sesji.

const bodySchema = z.object({
  format: z.enum(["png", "json"]),
  card: cardFieldsSchema,
});

const DEFAULT_AVATAR = path.join(process.cwd(), "public", "default-avatar.png");

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/export">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;
  const { session } = result;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const { format, card } = parsed.data;
  if (!card.name.trim() || !card.description.trim()) return apiError("invalid_input", 400);

  const v2 = buildCardV2(card, {
    creator: GUEST_CREATOR,
    characterVersion: "1",
    sessionId: session.id,
    recipe: session.recipeKey,
    recipeVersion: session.recipeVersion,
  });
  const json = JSON.stringify(v2);
  const fileName = exportFileName(card.name, format);
  const disposition = `attachment; filename="${fileName.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;

  if (format === "json") {
    return new Response(JSON.stringify(v2, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": disposition,
        "Cache-Control": "no-store",
      },
    });
  }

  const key = session.draft.imageKey;
  const image = (key ? await imageStorage().get(key) : null) ?? (await readFile(DEFAULT_AVATAR));
  return new Response(new Uint8Array(embedCharaJson(image, json)), {
    headers: {
      "Content-Type": "image/png",
      "Content-Disposition": disposition,
      "Cache-Control": "no-store",
    },
  });
}
