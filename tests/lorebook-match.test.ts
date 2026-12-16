import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { lintLorebook, type LintIssue } from "@/lib/lorebooks/lint";
import { keyMatches, matchEntries, parseRegexKey } from "@/lib/lorebooks/match";
import { emptyEntry, type EntryFields } from "@/lib/lorebooks/schema";
import { newEntry, parseLorebookFile } from "@/lib/lorebooks/st-format";

// K6 Open World: test kluczy (reguły ST z world-info.js) i przegląd lorebooka.

const entry = (fields: Partial<EntryFields>): EntryFields => ({ ...emptyEntry(), ...fields });
const codes = (issues: LintIssue[], index?: number) =>
  issues.filter((i) => i.entry === index).map((i) => i.code);

describe("keyMatches (reguły ST)", () => {
  const plain = { matchWholeWords: null, caseSensitive: null };

  it("bez rozróżniania wielkości liter, także polskie litery", () => {
    expect(keyMatches("Spotykasz ŁOWCĘ w karczmie", "łowcę", plain)).toBe(true);
    expect(keyMatches("Spotykasz ŁOWCĘ", "łowcę", { ...plain, caseSensitive: true })).toBe(false);
  });

  it("domyślnie ST nie wymaga całych słów (podciąg)", () => {
    expect(keyMatches("Gildia Popiołu", "popiół", plain)).toBe(false);
    expect(keyMatches("Gildia Popiołu", "popioł", plain)).toBe(true);
    expect(keyMatches("katedra", "kat", plain)).toBe(true);
  });

  it("całe słowa: granica `\\W` bez flagi u (polskie litery są granicą, jak w ST)", () => {
    const whole = { ...plain, matchWholeWords: true };
    expect(keyMatches("katedra", "kat", whole)).toBe(false);
    expect(keyMatches("Kat, który czeka.", "kat", whole)).toBe(true);
    // odmiana: „kotem” nie pasuje do „kot” (m to litera ASCII) ...
    expect(keyMatches("z kotem", "kot", whole)).toBe(false);
    // ... ale „kotą” pasuje, bo „ą” jest dla ST granicą słowa
    expect(keyMatches("kotą", "kot", whole)).toBe(true);
    // klucz z kilku słów: zwykły podciąg nawet przy całych słowach
    expect(keyMatches("wielkiMistrz Gildiix", "mistrz gildii", whole)).toBe(true);
  });

  it("polska odmiana: formy w kluczach + match_whole_words false (D8d1)", () => {
    const e = { matchWholeWords: false, caseSensitive: null };
    const keys = ["Mistrz Gildii", "Mistrza Gildii", "Mistrzem Gildii", "Mistrzowi Gildii"];
    for (const text of [
      "Idę do Mistrza Gildii.",
      "Rozmawiam z Mistrzem Gildii",
      "Daję list Mistrzowi Gildii",
    ]) {
      expect(keys.some((k) => keyMatches(text, k, e))).toBe(true);
    }
  });

  it("klucz /regex/ na oryginalnym tekście", () => {
    expect(keyMatches("Smok Vharun", "/vharun/i", plain)).toBe(true);
    expect(keyMatches("Smok Vharun", "/vharun/", plain)).toBe(false);
    expect(keyMatches("ul. Szara 7", "/szara \\d+/i", plain)).toBe(true);
    expect(parseRegexKey("/a/b/")).toBeNull(); // nieescapowany ukośnik
    expect(parseRegexKey("/(/")).toBeNull(); // błędny wzorzec
    expect(parseRegexKey("zwykły")).toBeNull();
  });

  it("makra {{char}} / {{user}} w kluczach", () => {
    expect(keyMatches("Ania wchodzi", "{{user}}", plain, { macros: { user: "Ania" } })).toBe(true);
    expect(keyMatches("Ania wchodzi", "{{user}}", plain)).toBe(false);
  });
});

describe("matchEntries", () => {
  const text = "Wchodzisz do Szarej Wieży. Strażnik mruczy coś o smoku.";

  it("stałe, wyłączone, brak klucza", () => {
    const result = matchEntries(text, [
      entry({ constant: true }),
      entry({ keys: ["Szarej Wieży"], enabled: false }),
      entry({ keys: ["Port"] }),
      entry({ keys: ["port", "szarej wieży"] }),
    ]);
    expect(result.map((r) => [r.activated, r.reason])).toEqual([
      [true, "constant"],
      [false, "disabled"],
      [false, "no_primary"],
      [true, "keys"],
    ]);
    expect(result[3]!.matchedKeys).toEqual(["szarej wieży"]);
  });

  it("logika kluczy drugorzędnych 0-3", () => {
    const base = { keys: ["wieży"], selective: true, secondaryKeys: ["smoku", "elfie"] };
    const result = matchEntries(
      text,
      [0, 1, 2, 3].map((selectiveLogic) => entry({ ...base, selectiveLogic })),
    );
    // AND ANY: smok jest; NOT ALL: nie ma elfa; NOT ANY: smok jest; AND ALL: brak elfa
    expect(result.map((r) => r.activated)).toEqual([true, true, false, false]);
    expect(result[0]!.matchedSecondaryKeys).toEqual(["smoku"]);
    // selective false: klucze drugorzędne ignorowane
    expect(
      matchEntries(text, [entry({ ...base, selective: false, selectiveLogic: 3 })])[0]!.activated,
    ).toBe(true);
  });

  it("globalne całe słowa dziedziczone przez wpis z null", () => {
    const e = entry({ keys: ["wież"] });
    expect(matchEntries(text, [e])[0]!.activated).toBe(true);
    expect(matchEntries(text, [e], { matchWholeWords: true })[0]!.activated).toBe(false);
    expect(
      matchEntries(text, [{ ...e, matchWholeWords: false }], { matchWholeWords: true })[0]!
        .activated,
    ).toBe(true);
  });

  it("lorebook z eksportu ST (stary format)", () => {
    const book = parseLorebookFile(
      JSON.parse(
        readFileSync(
          path.join("tests", "fixtures", "lorebooks", "tide-crown-world-info.json"),
          "utf8",
        ),
      ),
    )!;
    const result = matchEntries(
      "I seek the Hollow Lantern beneath the harbor.",
      book.entries.map((e) => e.fields),
    );
    const names = result.filter((r) => r.activated).map((r) => book.entries[r.index]!.fields.name);
    // NOT ALL: „Keeper of the Hollow Lantern” nie pada, więc wpis się włącza ...
    expect(names).toContain("Hollow Lantern [PList]");
    // ... a gdy pada, wpis zostaje wyłączony (to temat innego wpisu)
    const keeper = matchEntries(
      "The Keeper of the Hollow Lantern awaits.",
      book.entries.map((e) => e.fields),
    );
    const lantern = book.entries.findIndex((e) => e.fields.name === "Hollow Lantern [PList]");
    expect(keeper[lantern]!.reason).toBe("secondary_logic");
  });
});

describe("lintLorebook", () => {
  it("dobry wpis ArcVisione bez uwag", () => {
    const good = newEntry("npc", {
      name: "Mistrz Gildii",
      keys: ["Mistrz Gildii", "Mistrza Gildii", "Mistrzem Gildii"],
      content: "Mistrz Gildii Popiołu to stary przemytnik.",
      matchWholeWords: false,
    });
    expect(lintLorebook([good], { cardName: "Halcyon", worldCard: true })).toEqual([]);
  });

  it("klucze: krótkie, pospolite, nazwa karty, rodzajnik, błędny regex, liczba kluczy", () => {
    const issues = lintLorebook(
      [
        entry({ name: "A", content: "x", keys: ["Ul", "miasto", "Halcyon", "The Tower", "/(/"] }),
        entry({ name: "B", content: "x", keys: ["Smok"] }),
        entry({ name: "C", content: "x", keys: ["a1", "b1", "c1", "d1", "e1", "f1", "g1"] }),
      ],
      { cardName: "halcyon", nonEnglish: false },
    );
    expect(codes(issues, 0)).toEqual([
      "short_key",
      "common_key",
      "card_name_key",
      "article_key",
      "invalid_regex",
    ]);
    expect(codes(issues, 1)).toEqual(["few_keys"]);
    expect(codes(issues, 2)).toContain("many_keys");
  });

  it("duplikaty kluczy wskazują drugi wpis; wyłączone wpisy pomijane", () => {
    const issues = lintLorebook(
      [
        entry({ name: "Wieża", content: "x", keys: ["Wieża", "Szara Wieża"] }),
        entry({ name: "Strażnica", content: "x", keys: ["wieża", "Strażnica"] }),
        entry({ name: "Stara", content: "x", keys: ["Wieża", "Ruina"], enabled: false }),
      ],
      { nonEnglish: false },
    );
    const dup = issues.filter((i) => i.code === "duplicate_key");
    expect(dup).toEqual([
      { code: "duplicate_key", entry: 0, key: "Wieża", params: { entries: "Strażnica" } },
      { code: "duplicate_key", entry: 1, key: "wieża", params: { entries: "Wieża" } },
    ]);
  });

  it("pozycja AN, za długi wpis, dialog w karcie świata, odmiana, za dużo stałych", () => {
    const long = "słowo ".repeat(200);
    const issues = lintLorebook(
      [
        entry({ name: "AN", content: "x", keys: ["Alfa", "Beta"], position: 3 }),
        entry({ name: "Długi", content: long, keys: ["Gamma", "Delta"], matchWholeWords: false }),
        entry({
          name: "Dialog",
          content: "{{user}}: Kim jesteś?\n{{char}}: Nikim.",
          keys: ["Eta", "Theta"],
        }),
        entry({ name: "S1", content: "x", constant: true }),
        entry({ name: "S2", content: "x", constant: true }),
        entry({ name: "S3", content: "x", constant: true }),
      ],
      { worldCard: true, countTokens: (t) => t.length },
    );
    expect(codes(issues, 0)).toEqual(["author_note_position", "inflection_whole_words"]);
    expect(codes(issues, 1)).toEqual(["entry_too_long"]);
    expect(codes(issues, 2)).toEqual(["dialogue_entry", "inflection_whole_words"]);
    expect(codes(issues)).toEqual(["too_many_constant"]);
    // lorebook karty postaci: dialogi dozwolone (Ali:Chat)
    expect(
      lintLorebook([entry({ content: "{{user}}: hej", keys: ["Eta", "Theta"] })], {
        nonEnglish: false,
      }),
    ).toEqual([]);
  });

  it("Writing Style: poza limitem stałych, własny próg długości, dwa style = ostrzeżenie", () => {
    const style = (name: string, content = "x") =>
      entry({ name, category: "style", content, constant: true, position: 4 });
    const one = lintLorebook(
      [
        style("Writing Style", "a".repeat(300)),
        entry({ name: "S1", content: "x", constant: true }),
        entry({ name: "S2", content: "x", constant: true }),
      ],
      { nonEnglish: false, countTokens: (t) => t.length },
    );
    // 300 tokenów: dla stylu w normie (próg 350), zwykły wpis miałby entry_too_long.
    expect(one).toEqual([]);
    const two = lintLorebook([style("Styl A"), style("Styl B")], { nonEnglish: false });
    expect(two.filter((i) => i.code === "duplicate_style").map((i) => i.entry)).toEqual([0, 1]);
  });

  it("importowany lorebook (stary eksport ST): uwagi bez wyjątków", () => {
    const book = parseLorebookFile(
      JSON.parse(
        readFileSync(
          path.join("tests", "fixtures", "lorebooks", "tide-crown-world-info.json"),
          "utf8",
        ),
      ),
    )!;
    const issues = lintLorebook(
      book.entries.map((e) => e.fields),
      { worldCard: true },
    );
    expect(issues.some((i) => i.code === "author_note_position")).toBe(true);
    expect(issues.some((i) => i.code === "dialogue_entry")).toBe(true);
    expect(issues.some((i) => i.code === "inflection_whole_words")).toBe(false);
  });
});
