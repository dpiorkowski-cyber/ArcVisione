import { readGuestId } from "@/lib/guest";
import { apiError } from "@/lib/http/responses";
import { IMAGE_KEY, imageStorage } from "@/lib/images/storage";
import { ownsImage } from "@/lib/sessions/store";

// Obrazy kart serwowane z kontrolą dostępu, nie jako pliki statyczne.
// Faza 2: obraz widzi tylko właściciel sesji, która go używa.
// Od Fazy 3 dochodzą zapisane karty (reguły w lib/cards/visibility.ts).

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/images/[key]">,
): Promise<Response> {
  const { key } = await params;
  if (!IMAGE_KEY.test(key)) return apiError("not_found", 404);

  const guestId = await readGuestId();
  if (!guestId || !(await ownsImage({ guestId }, key))) return apiError("not_found", 404);

  const data = await imageStorage().get(key);
  if (!data) return apiError("not_found", 404);

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
