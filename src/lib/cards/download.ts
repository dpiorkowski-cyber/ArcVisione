import { monogramPng } from "@/lib/images/monogram";
import { imageStorage } from "@/lib/images/storage";
import {
  buildCardV2,
  buildCardV3,
  exportFileName,
  type CharacterBookV2,
  type ExportMeta,
} from "./export";
import { embedCharaJson } from "./png";
import type { CardFields } from "./schema";

// Odpowiedź HTTP z plikiem karty: PNG z chunkami `chara` (V2) i `ccv3` (V3), JSON V2 albo
// JSON V3. Wołać dopiero po sprawdzeniu dostępu (visibility.ts / właściciel sesji).

export const EXPORT_FORMATS = ["png", "json", "json-v3"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export async function cardDownloadResponse(
  format: ExportFormat,
  card: CardFields,
  imageKey: string | null,
  meta: ExportMeta,
  characterBook?: CharacterBookV2,
): Promise<Response> {
  const v2 = buildCardV2(card, meta, characterBook);
  const v3 = buildCardV3(card, meta, characterBook);
  const fileName = exportFileName(card.name, format === "png" ? "png" : "json");
  const asciiName = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  const headers = {
    "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Cache-Control": "no-store",
  };

  if (format !== "png") {
    return new Response(JSON.stringify(format === "json" ? v2 : v3, null, 2), {
      headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
    });
  }

  // Karta bez obrazu: monogram z imienia (decyzja autora 2026-12-09: także w pliku).
  const image =
    (imageKey ? await imageStorage().get(imageKey) : null) ?? (await monogramPng(card.name));
  return new Response(
    new Uint8Array(embedCharaJson(image, JSON.stringify(v2), JSON.stringify(v3))),
    { headers: { ...headers, "Content-Type": "image/png" } },
  );
}
