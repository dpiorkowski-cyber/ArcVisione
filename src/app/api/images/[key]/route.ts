import { connection } from "next/server";
import { z } from "zod";
import { imageVisibleTo } from "@/lib/cards/store";
import { apiError } from "@/lib/http/responses";
import { blurredVariant } from "@/lib/images/process";
import { IMAGE_KEY, imageStorage } from "@/lib/images/storage";
import { currentOwner } from "@/lib/sessions/access";
import { ownsImage } from "@/lib/sessions/store";
import { getViewer } from "@/lib/viewer";

// Obrazy kart serwowane z kontrolą dostępu, nie jako pliki statyczne.
// Dostęp: obraz karty widocznej dla oglądającego (visibility.ts) albo obraz
// z własnej sesji kreatora (szkic przed zapisem karty).
// `?variant=blur`: rozmyty wariant dla kart NSFW (przed kliknięciem "odsłoń").

const variantSchema = z.enum(["full", "blur"]).catch("full");

export async function GET(
  request: Request,
  { params }: RouteContext<"/api/images/[key]">,
): Promise<Response> {
  await connection();
  const { key } = await params;
  if (!IMAGE_KEY.test(key)) return apiError("not_found", 404);

  const viewer = await getViewer();
  let allowed = await imageVisibleTo(viewer, key);
  if (!allowed) {
    const owner = await currentOwner();
    allowed = owner !== null && (await ownsImage(owner, key));
  }
  if (!allowed) return apiError("not_found", 404);

  const stored = await imageStorage().get(key);
  if (!stored) return apiError("not_found", 404);
  const variant = variantSchema.parse(new URL(request.url).searchParams.get("variant"));
  const data = variant === "blur" ? await blurredVariant(stored) : stored;

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/png",
      // private: odpowiedź zależy od cookie; krótki czas, bo widoczność może się zmienić.
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
