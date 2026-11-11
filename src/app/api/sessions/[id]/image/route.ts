import { apiError } from "@/lib/http/responses";
import { ImageError, MAX_UPLOAD_BYTES, processCardImage } from "@/lib/images/process";
import { imageStorage, newImageKey } from "@/lib/images/storage";
import { sessionFromRequest } from "@/lib/sessions/access";
import { updateDraft } from "@/lib/sessions/store";

// Upload obrazu karty: sharp -> PNG 512x768 bez metadanych -> data/images.
// Poprzedni obraz sesji jest usuwany. Zwraca nowy klucz obrazu.

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/image">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES + 64 * 1024) return imageError("too_large");

  const form = await request.formData().catch(() => null);
  const file = form?.get("image");
  if (!(file instanceof File)) return apiError("invalid_input", 400);
  if (file.size > MAX_UPLOAD_BYTES) return imageError("too_large");

  let png: Buffer;
  try {
    png = await processCardImage(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof ImageError) return imageError(error.code);
    throw error;
  }

  const storage = imageStorage();
  const key = newImageKey();
  await storage.put(key, png);

  let previous: string | null = null;
  await updateDraft(id, (current) => {
    previous = current.imageKey;
    return { ...current, imageKey: key };
  });
  if (previous) await storage.delete(previous);

  return Response.json({ imageKey: key }, { status: 201 });
}

function imageError(code: ImageError["code"]): Response {
  return Response.json({ error: `image_${code}` }, { status: code === "too_large" ? 413 : 415 });
}
