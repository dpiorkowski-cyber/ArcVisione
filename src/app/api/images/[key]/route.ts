import { connection } from "next/server";
import { imageVisibleTo } from "@/lib/cards/store";
import { apiError } from "@/lib/http/responses";
import { IMAGE_KEY, imageStorage } from "@/lib/images/storage";
import { currentOwner } from "@/lib/sessions/access";
import { ownsImage } from "@/lib/sessions/store";
import { getViewer } from "@/lib/viewer";

// Obrazy kart serwowane z kontrolą dostępu, nie jako pliki statyczne.
// Dostęp: obraz karty widocznej dla oglądającego (visibility.ts) albo obraz
// z własnej sesji kreatora (szkic przed zapisem karty).

export async function GET(
  _request: Request,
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

  const data = await imageStorage().get(key);
  if (!data) return apiError("not_found", 404);

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/png",
      // private: odpowiedź zależy od cookie; krótki czas, bo widoczność może się zmienić.
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
