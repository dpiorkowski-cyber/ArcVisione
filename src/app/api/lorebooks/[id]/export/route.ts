import { connection } from "next/server";
import { exportFileName } from "@/lib/cards/export";
import { apiError } from "@/lib/http/responses";
import { idSchema } from "@/lib/lorebooks/http";
import { toWorldInfoFile } from "@/lib/lorebooks/st-format";
import { getExportableLorebook } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Pobranie lorebooka jako pliku World Info SillyTavern (World Info -> Import). Dostęp wyłącznie
// przez visibility.ts: niewidoczny = 404.

export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]/export">,
): Promise<Response> {
  await connection();
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const book = await getExportableLorebook(await getViewer(), id.data);
  if (!book) return apiError("not_found", 404);

  const fileName = exportFileName(book.name || "lorebook", "json");
  const asciiName = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return new Response(JSON.stringify(toWorldInfoFile(book.entries), null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "no-store",
    },
  });
}
