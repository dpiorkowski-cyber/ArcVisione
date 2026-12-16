import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildCardV2 } from "@/lib/cards/export";
import { parseImportedCardWithLorebook } from "@/lib/cards/import";
import { embedCharaJson } from "@/lib/cards/png";
import {
  CATEGORY_KEY,
  newEntry,
  parseCharacterBook,
  parseLorebookFile,
  toCharacterBook,
  toWorldInfoFile,
  type ExportableEntry,
} from "@/lib/lorebooks/st-format";

// K5 Open World: format World Info ST i character_book na plikach w formacie eksportu ST
// (tests/fixtures/lorebooks: struktura jak z ST, treść własna) i round-trip bez utraty pól.

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(path.join("tests", "fixtures", "lorebooks", name), "utf8"));

const exportable = (book: ReturnType<typeof parseLorebookFile>): ExportableEntry[] =>
  (book?.entries ?? []).map((e) => ({ ...e.fields, stExtra: e.stExtra }));

describe("import pliku World Info ST", () => {
  it("nowy eksport ST: nazwy z originalData (ST gubi je w comment), pola ST w stExtra", () => {
    const book = parseLorebookFile(fixture("frost-marshal-world-info.json"));
    expect(book?.name).toBe("Ilsa Varn: The Marshal  of Frost and Iron's Lorebook");
    expect(book?.entries).toHaveLength(9);
    const first = book!.entries[0]!;
    expect(first.fields.name).toBe("Marshal Ilsa Varn: The Iron Marshal");
    expect(first.fields.keys).toContain("Stubborn");
    expect(first.fields.position).toBe(1);
    expect(first.fields.enabled).toBe(true);
    expect(first.stExtra).toMatchObject({ probability: 100, useProbability: true, depth: 4 });
    expect(first.stExtra.characterFilter).toEqual({ isExclude: false, names: [], tags: [] });
    // wpis 2: sticky 0 = brak sticky, selective + addMemo
    const third = book!.entries[2]!;
    expect(third.fields.sticky).toBeNull();
    expect(third.fields.selective).toBe(true);
    expect(third.stExtra.addMemo).toBe(true);
  });

  it("stary eksport ST: pozycje, logika kluczy, duplikaty kluczy usunięte", () => {
    const book = parseLorebookFile(fixture("tide-crown-world-info.json"));
    expect(book?.entries.map((e) => e.fields.position)).toEqual([3, 0, 3, 0, 1, 1, 1]);
    const lantern = book!.entries.find((e) => e.fields.name === "Hollow Lantern [PList]")!;
    expect(lantern.fields.selectiveLogic).toBe(1);
    expect(lantern.fields.secondaryKeys).toEqual(["Keeper of the Hollow Lantern"]);
    const glasswood = book!.entries.find((e) => e.fields.name.includes("Inaccessable"))!;
    expect(glasswood.fields.secondaryKeys).toEqual(["Inaccessable", "Locked", "Barbed", "Blocked"]);
    // makra SillyTavern nietknięte
    expect(
      book!.entries.find((e) => e.fields.name === "About Self [Ali:Chat]")!.fields.content,
    ).toContain("{{user}}: Tell me more");
  });

  it("nieznany format = null; puste wpisy pomijane", () => {
    expect(parseLorebookFile({ foo: 1 })).toBeNull();
    expect(parseLorebookFile("x")).toBeNull();
    const book = parseLorebookFile({ entries: { "0": { key: [], content: "  " } } });
    expect(book?.entries).toHaveLength(0);
    expect(book?.skipped).toBe(1);
  });
});

describe("round-trip", () => {
  it("World Info -> plik World Info -> te same pola i stExtra", () => {
    for (const name of ["frost-marshal-world-info.json", "tide-crown-world-info.json"]) {
      const book = parseLorebookFile(fixture(name))!;
      const again = parseLorebookFile(toWorldInfoFile(exportable(book)))!;
      expect(again.entries.map((e) => e.fields)).toEqual(book.entries.map((e) => e.fields));
      // Stary eksport (tide-crown) dostaje brakujące pola z domyślnymi wartościami ST;
      // żadne pole z oryginału nie ginie ani się nie zmienia.
      again.entries.forEach((e, i) => expect(e.stExtra).toMatchObject(book.entries[i]!.stExtra));
    }
    const marshal = parseLorebookFile(fixture("frost-marshal-world-info.json"))!;
    const marshalAgain = parseLorebookFile(toWorldInfoFile(exportable(marshal)))!;
    expect(marshalAgain.entries.map((e) => e.stExtra)).toEqual(
      marshal.entries.map((e) => e.stExtra),
    );
  });

  it("World Info -> character_book -> te same pola; klucze ST w extensions (snake_case)", () => {
    const book = parseLorebookFile(fixture("tide-crown-world-info.json"))!;
    const cb = toCharacterBook({ name: "TC", description: "" }, exportable(book));
    const e0 = cb.entries[0]!;
    expect(e0.name).toBe(e0.comment);
    expect(e0.enabled).toBe(true);
    expect(e0.position).toBe("after_char"); // pozycja 3 (Author's Note) poza specem
    expect(e0.extensions).toMatchObject({
      position: 3,
      exclude_recursion: true,
      probability: 100,
      depth: 4,
      sticky: null,
      match_whole_words: null,
    });
    const again = parseCharacterBook(cb)!;
    expect(again.entries.map((e) => e.fields)).toEqual(book.entries.map((e) => e.fields));
  });

  it("nowy wpis ArcVisione: sticky i match_whole_words lądują tam, gdzie czyta je ST", () => {
    const entry: ExportableEntry = newEntry("npc", {
      name: "Mistrz Gildii",
      keys: ["Mistrz Gildii", "Mistrza Gildii", "Mistrzem Gildii"],
      content: "Mistrz Gildii Popiołu to stary przemytnik.",
      matchWholeWords: false,
    });
    expect(entry.sticky).toBe(3);
    const cb = toCharacterBook({ name: "Halcyon", description: "" }, [entry]);
    expect(cb.entries[0]!.extensions).toMatchObject({
      sticky: 3,
      match_whole_words: false,
      [CATEGORY_KEY]: "npc",
    });
    const wi = toWorldInfoFile([entry]).entries["0"]!;
    expect(wi).toMatchObject({
      sticky: 3,
      matchWholeWords: false,
      disable: false,
      comment: "Mistrz Gildii",
    });
    expect(parseCharacterBook(cb)!.entries[0]!.fields).toEqual(entry);
  });
});

describe("karta z lorebookiem (PNG)", () => {
  it("eksport karty z character_book i import z powrotem", async () => {
    const image = await sharp({ create: { width: 4, height: 6, channels: 3, background: "#222" } })
      .png()
      .toBuffer();
    const book = parseLorebookFile(fixture("frost-marshal-world-info.json"))!;
    const v2 = buildCardV2(
      { name: "Świat", description: "Opis świata.", firstMessage: "Start.", tags: [] },
      { creator: "t", characterVersion: "1", recipe: null, recipeVersion: null },
      toCharacterBook({ name: book.name, description: "" }, exportable(book)),
    );
    const file = embedCharaJson(image, JSON.stringify(v2));
    const { card, lorebook } = parseImportedCardWithLorebook(file);
    expect(card.name).toBe("Świat");
    expect(lorebook?.entries).toHaveLength(9);
    expect(lorebook?.entries[0]!.fields.name).toBe("Marshal Ilsa Varn: The Iron Marshal");

    const plain = buildCardV2(
      { name: "Postać", description: "Opis.", firstMessage: "Hej.", tags: [] },
      { creator: "t", characterVersion: "1", recipe: null, recipeVersion: null },
    );
    expect(parseImportedCardWithLorebook(Buffer.from(JSON.stringify(plain))).lorebook).toBeNull();
  });
});
