import sharp from "sharp";

// Każdy obraz przechodzi przez sharp: dekodowanie, orientacja, przycięcie do 2:3,
// zapis jako PNG bez metadanych (usuwa EXIF i cudze chunki `chara`).

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const CARD_IMAGE_WIDTH = 512;
export const CARD_IMAGE_HEIGHT = 768;
const ALLOWED_FORMATS = new Set(["png", "jpeg", "webp"]);
const MAX_INPUT_PIXELS = 40_000_000;

export class ImageError extends Error {
  constructor(readonly code: "too_large" | "unsupported" | "invalid") {
    super(code);
    this.name = "ImageError";
  }
}

export async function processCardImage(input: Buffer): Promise<Buffer> {
  if (input.length > MAX_UPLOAD_BYTES) throw new ImageError("too_large");

  let format: string | undefined;
  try {
    format = (await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()).format;
  } catch {
    throw new ImageError("invalid");
  }
  if (!format || !ALLOWED_FORMATS.has(format)) throw new ImageError("unsupported");

  try {
    return await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(CARD_IMAGE_WIDTH, CARD_IMAGE_HEIGHT, { fit: "cover", position: "attention" })
      .png({ compressionLevel: 9 })
      .toBuffer();
  } catch {
    throw new ImageError("invalid");
  }
}

/**
 * Rozmyty wariant obrazu karty NSFW (ARCHITECTURE.md 5.8). Robiony na serwerze ze
 * zmniejszonej kopii, więc pełny obraz nie trafia do przeglądarki przed odsłonięciem.
 */
export async function blurredVariant(png: Buffer): Promise<Buffer> {
  const small = await sharp(png)
    .resize(CARD_IMAGE_WIDTH / 8, CARD_IMAGE_HEIGHT / 8, { fit: "cover" })
    .toBuffer();
  return sharp(small)
    .resize(CARD_IMAGE_WIDTH / 2, CARD_IMAGE_HEIGHT / 2, { kernel: "cubic" })
    .blur(12)
    .png({ compressionLevel: 9 })
    .toBuffer();
}
