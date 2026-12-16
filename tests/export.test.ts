import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildCardV2, buildCardV3, exportFileName } from "@/lib/cards/export";
import { parseImportedCardWithLorebook } from "@/lib/cards/import";
import { toCharacterBook } from "@/lib/lorebooks/st-format";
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

describe("Character Card V3 (M2)", () => {
  const book = toCharacterBook({ name: "Lore", description: "" }, [
    {
      name: "Miasto",
      category: "location",
      keys: ["miasto", "/stoli[cy]a/i"],
      secondaryKeys: [],
      selective: false,
      selectiveLogic: 0,
      content: "Stolica.",
      constant: false,
      enabled: true,
      position: 1,
      insertionOrder: 100,
      sticky: null,
      matchWholeWords: null,
    },
    {
      name: "Zasada",
      category: "rule",
      keys: ["magia"],
      secondaryKeys: [],
      selective: false,
      selectiveLogic: 0,
      content: "Magia kosztuje.",
      constant: false,
      enabled: true,
      position: 1,
      insertionOrder: 100,
      sticky: null,
      matchWholeWords: null,
    },
  ]);
  const dated = {
    ...meta,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    updatedAt: new Date("2026-12-09T10:00:00Z"),
  };
  const v3 = buildCardV3({ ...card, alternateGreetings: ["Drugi start"] }, dated, book);

  it("ma spec V3, te same dane co V2 i pola V3", () => {
    const v2 = buildCardV2({ ...card, alternateGreetings: ["Drugi start"] }, dated);
    expect(v3.spec).toBe("chara_card_v3");
    expect(v3.spec_version).toBe("3.0");
    expect(v3.data.name).toBe(v2.data.name);
    expect(v3.data.description).toBe(v2.data.description);
    expect(v3.data.first_mes).toBe(v2.data.first_mes);
    expect(v3.data.alternate_greetings).toEqual(["Drugi start"]);
    expect(v3.data.description).toContain("{{char}}");
    expect(v3.data.group_only_greetings).toEqual([]);
    expect(v3.data.assets).toEqual([{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }]);
    expect(v3.data.creation_date).toBe(Date.parse("2026-12-01T10:00:00Z") / 1000);
    expect(v3.data.modification_date).toBe(Date.parse("2026-12-09T10:00:00Z") / 1000);
    // V3 nie ma pól V1 na górnym poziomie.
    expect(v3).not.toHaveProperty("name");
  });

  it("lorebook w character_book z use_regex tylko dla wpisów z kluczem /regex/", () => {
    expect(v3.data.character_book?.entries.map((e) => e.use_regex)).toEqual([true, false]);
    expect(v3.data.character_book?.entries[0].keys).toEqual(["miasto", "/stoli[cy]a/i"]);
    expect(buildCardV3(card, meta).data).not.toHaveProperty("character_book");
    expect(buildCardV3(card, meta).data).not.toHaveProperty("creation_date");
  });

  it("PNG: chunk chara (V2) i ccv3 (V3), import czyta kartę z lorebookiem", () => {
    const v2 = buildCardV2(card, dated, book);
    const out = embedCharaJson(defaultAvatar(), JSON.stringify(v2), JSON.stringify(v3));
    const keywords = readChunks(out)
      .filter((c) => c.type === "tEXt")
      .map((c) => c.data.toString("latin1", 0, c.data.indexOf(0)));
    expect(keywords).toEqual(["chara", "ccv3"]);
    const ccv3 = readChunks(out).find((c) => c.data.toString("latin1", 0, 5) === "ccv3\0")!;
    const decoded = JSON.parse(
      Buffer.from(ccv3.data.toString("latin1", 5), "base64").toString("utf8"),
    );
    expect(decoded).toEqual(v3);
    const imported = parseImportedCardWithLorebook(out);
    expect(imported.card.name).toBe("Kael Venn");
    expect(imported.lorebook?.entries).toHaveLength(2);
    // Ponowny eksport zastępuje oba chunki.
    const again = embedCharaJson(out, "{}", "{}");
    expect(readChunks(again).filter((c) => c.type === "tEXt")).toHaveLength(2);
  });

  it("import samego JSON-a V3", () => {
    const imported = parseImportedCardWithLorebook(Buffer.from(JSON.stringify(v3)));
    expect(imported.card.name).toBe("Kael Venn");
    expect(imported.card.alternateGreetings).toEqual(["Drugi start"]);
    expect(imported.lorebook?.entries.map((e) => e.fields.name)).toEqual(["Miasto", "Zasada"]);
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
