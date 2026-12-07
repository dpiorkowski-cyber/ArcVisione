import { readFile } from "node:fs/promises";
import path from "node:path";
import { imageStorage } from "@/lib/images/storage";
import { buildCardV2, exportFileName, type CharacterBookV2, type ExportMeta } from "./export";
import { embedCharaJson } from "./png";
import type { CardFields } from "./schema";

// Odpowiedź HTTP z plikiem karty (PNG z chunkiem `chara` albo JSON V2).
// Wołać dopiero po sprawdzeniu dostępu (visibility.ts / właściciel sesji).

const DEFAULT_AVATAR = path.join(process.cwd(), "public", "default-avatar.png");

export async function cardDownloadResponse(
  format: "png" | "json",
  card: CardFields,
  imageKey: string | null,
  meta: ExportMeta,
  characterBook?: CharacterBookV2,
): Promise<Response> {
  const v2 = buildCardV2(card, meta, characterBook);
  const fileName = exportFileName(card.name, format);
  const asciiName = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  const headers = {
    "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Cache-Control": "no-store",
  };

  if (format === "json") {
    return new Response(JSON.stringify(v2, null, 2), {
      headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
    });
  }

  const image =
    (imageKey ? await imageStorage().get(imageKey) : null) ?? (await readFile(DEFAULT_AVATAR));
  return new Response(new Uint8Array(embedCharaJson(image, JSON.stringify(v2))), {
    headers: { ...headers, "Content-Type": "image/png" },
  });
}
