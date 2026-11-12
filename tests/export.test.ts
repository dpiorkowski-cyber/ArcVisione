import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildCardV2, exportFileName } from "@/lib/cards/export";
import { embedCharaJson, extractCharaJson, readChunks } from "@/lib/cards/png";
import { ImageError, processCardImage } from "@/lib/images/process";

const card = {
  name: "Kael Venn",
  description: "[Overview]\n{{char}} is an archivist. Zażółć gęślą jaźń.",
  firstMessage: '"You\'re late, {{user}}."',
  tags: ["fantasy", " archivist "],
};
const meta = {
  creator: "ArcVisione guest",
  characterVersion: "1",
  sessionId: "s1",
  recipe: "quick",
  recipeVersion: "1.0.0",
};

const defaultAvatar = () =>
  readFileSync(path.join(import.meta.dirname, "..", "public", "default-avatar.png"));

describe("Character Card V2", () => {
  const v2 = buildCardV2(card, meta);

  it("ma spec V2, dane karty i puste pola dodatkowe", () => {
    expect(v2.spec).toBe("chara_card_v2");
    expect(v2.spec_version).toBe("2.0");
    expect(v2.data.name).toBe("Kael Venn");
    expect(v2.data.first_mes).toBe(card.firstMessage);
    expect(v2.data.tags).toEqual(["fantasy", "archivist"]);
    expect(v2.data.personality).toBe("");
    expect(v2.data.alternate_greetings).toEqual([]);
    expect(v2.data.creator_notes).toBe("Created with ArcVisione");
    expect(v2.data.extensions).toEqual({
      arcvisione: { sessionId: "s1", recipe: "quick", recipeVersion: "1.0.0" },
    });
  });

  it("dubluje pola V1 na górnym poziomie i zachowuje makra", () => {
    expect(v2.name).toBe(v2.data.name);
    expect(v2.description).toBe(v2.data.description);
    expect(v2.first_mes).toBe(v2.data.first_mes);
    expect(v2.description).toContain("{{char}}");
  });

  it("nazwa pliku bez znaków niebezpiecznych, z polskimi literami", () => {
    expect(exportFileName("Zażółć / ../ <Gęś>", "png")).toBe("Zażółć_Gęś.png");
    expect(exportFileName("???", "json")).toBe("character.json");
  });
});

describe("chunk chara w PNG", () => {
  it("roundtrip: JSON wraca bez zmian (UTF-8), chara przed IEND", () => {
    const json = JSON.stringify(buildCardV2(card, meta));
    const out = embedCharaJson(defaultAvatar(), json);
    expect(extractCharaJson(out)).toBe(json);
    const types = readChunks(out).map((c) => c.type);
    expect(types.at(-1)).toBe("IEND");
    expect(types.at(-2)).toBe("tEXt");
  });

  it("zastępuje istniejącą kartę zamiast dodawać drugą", () => {
    const once = embedCharaJson(defaultAvatar(), '{"a":1}');
    const twice = embedCharaJson(once, '{"b":2}');
    const charaChunks = readChunks(twice).filter((c) => c.type === "tEXt");
    expect(charaChunks).toHaveLength(1);
    expect(extractCharaJson(twice)).toBe('{"b":2}');
  });

  it("odrzuca pliki, które nie są PNG", () => {
    expect(() => embedCharaJson(Buffer.from("GIF89a"), "{}")).toThrow();
  });

  it("wynik jest poprawnym PNG dla sharp", async () => {
    const out = embedCharaJson(defaultAvatar(), "{}");
    const metadata = await sharp(out).metadata();
    expect(metadata.format).toBe("png");
  });
});

describe("przetwarzanie obrazu", () => {
  it("przycina do 512x768 PNG i usuwa metadane (EXIF)", async () => {
    const jpeg = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: "#884422" },
    })
      .jpeg()
      .withExif({ IFD0: { Artist: "secret author" } })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();

    const out = await processCardImage(jpeg);
    const metadata = await sharp(out).metadata();
    expect(metadata.format).toBe("png");
    expect(metadata.width).toBe(512);
    expect(metadata.height).toBe(768);
    expect(metadata.exif).toBeUndefined();
    expect(out.includes(Buffer.from("secret author"))).toBe(false);
  });

  it("usuwa cudzą kartę chara z wgranego PNG", async () => {
    const withCard = embedCharaJson(defaultAvatar(), '{"name":"stolen"}');
    const out = await processCardImage(withCard);
    expect(extractCharaJson(out)).toBeNull();
  });

  it("odrzuca nieobsługiwane formaty i śmieci", async () => {
    const gif = await sharp({
      create: { width: 10, height: 10, channels: 3, background: "#000" },
    })
      .gif()
      .toBuffer();
    await expect(processCardImage(gif)).rejects.toEqual(new ImageError("unsupported"));
    await expect(processCardImage(Buffer.from("not an image"))).rejects.toEqual(
      new ImageError("invalid"),
    );
  });
});

describe("prompt obrazu nie trafia do eksportu SillyTavern", () => {
  it("cardFieldsSchema odrzuca imagePrompt, więc V2 go nie zawiera", async () => {
    const { cardFieldsSchema } = await import("@/lib/cards/schema");
    const fields = cardFieldsSchema.parse({ ...card, imagePrompt: "SECRET IMAGE PROMPT" });
    expect(fields).not.toHaveProperty("imagePrompt");
    const json = JSON.stringify(buildCardV2(fields, meta));
    expect(json).not.toContain("SECRET IMAGE PROMPT");
  });
});
