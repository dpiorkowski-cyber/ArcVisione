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

  it("rozmyte są karty NSFW - dla każdego, także dla autora; +18 i Safe nie", () => {
    expect(isBlurred({ rating: "NSFW" })).toBe(true);
    expect(isBlurred({ rating: "ADULT" })).toBe(false);
    expect(isBlurred({ rating: "SAFE" })).toBe(false);
    expect(cardImageUrl({ imageKey: "a".repeat(32), name: "X" }, { blur: true })).toMatch(
      /variant=blur$/,
    );
    // Karta bez obrazu: monogram (same inicjały), nierozmyty.
    expect(cardImageUrl({ imageKey: null, name: "Łucja Żak" }, { blur: true })).toBe(
      `/api/monogram?name=${encodeURIComponent("Łucja Żak")}`,
    );
  });
});
