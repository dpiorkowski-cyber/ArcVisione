import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { isBlurred, cardImageUrl } from "@/components/cards/card-image";
import { blurredVariant, processCardImage } from "@/lib/images/process";

describe("rozmyty wariant obrazu NSFW", () => {
  it("jest mniejszym PNG bez szczegółów oryginału", async () => {
    // Szachownica 1px: po rozmyciu zostaje jednolita szarość.
    const raw = Buffer.alloc(512 * 768 * 3);
    for (let y = 0; y < 768; y++)
      for (let x = 0; x < 512; x++)
        raw.fill((x + y) % 2 ? 255 : 0, (y * 512 + x) * 3, (y * 512 + x) * 3 + 3);
    const png = await processCardImage(
      await sharp(raw, { raw: { width: 512, height: 768, channels: 3 } })
        .png()
        .toBuffer(),
    );
    const blurred = await blurredVariant(png);
    const meta = await sharp(blurred).metadata();
    expect(meta).toMatchObject({ format: "png", width: 256, height: 384 });
    const stats = await sharp(blurred).stats();
    expect(stats.channels[0]!.stdev).toBeLessThan(10);
  });

  it("rozmyte są tylko karty NSFW oglądane przez kogoś innego niż autor", () => {
    expect(isBlurred({ rating: "NSFW", isAuthor: false })).toBe(true);
    expect(isBlurred({ rating: "NSFW", isAuthor: true })).toBe(false);
    expect(isBlurred({ rating: "ADULT", isAuthor: false })).toBe(false);
    expect(isBlurred({ rating: "SAFE", isAuthor: false })).toBe(false);
    expect(cardImageUrl("a".repeat(32), { blur: true })).toMatch(/variant=blur$/);
    expect(cardImageUrl(null, { blur: true })).toBe("/default-avatar.png");
  });
});
