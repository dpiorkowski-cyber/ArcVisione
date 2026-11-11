import { getEditableCard, imageInUse, setCardImage } from "@/lib/cards/store";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { ImageError, MAX_UPLOAD_BYTES, processCardImage } from "@/lib/images/process";
import { imageStorage, newImageKey } from "@/lib/images/storage";
import { getViewer } from "@/lib/viewer";

// Zmiana obrazu zapisanej karty (te same reguły co edycja).

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/cards/[id]/image">,
): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;
  const { id } = await params;

  const card = await getEditableCard(await getViewer(), id);
  if (!card) return apiError("not_found", 404);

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
  const previous = await setCardImage(id, key);
  if (previous && !(await imageInUse(previous, id))) await storage.delete(previous);

  return Response.json({ imageKey: key }, { status: 201 });
}

function imageError(code: ImageError["code"]): Response {
  return Response.json({ error: `image_${code}` }, { status: code === "too_large" ? 413 : 415 });
}
