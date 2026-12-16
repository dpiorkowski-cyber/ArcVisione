import { describe, expect, it } from "vitest";
import {
  emptySectionHeader,
  expectedSections,
  insertSection,
  sectionOutline,
} from "@/lib/cards/expected-sections";
import { fileRecipe } from "@/lib/recipes/loader";

const titles = (key: Parameters<typeof fileRecipe>[0], intimacy = true) =>
  expectedSections(fileRecipe(key).instructions, { intimacy }).map((s) => s.title);

describe("expectedSections: układ Description z recipe", () => {
  it("Big Card: sekcje w kolejności recipe, Likes / Dislikes / Fears osobno", () => {
    const list = titles("builder");
    expect(list.slice(0, 4)).toEqual(["Overview", "Basic Info", "Appearance", "Personality"]);
    expect(list).toEqual(expect.arrayContaining(["Likes", "Dislikes", "Fears", "Speech", "Tags"]));
    expect(list.indexOf("Dislikes")).toBe(list.indexOf("Likes") + 1);
    expect(list).toContain("Intimacy");
    expect(new Set(list).size).toBe(list.length);
  });

  it("kolejność z prośby autora: Speech po Relationships, Intimacy na końcu (przed Tags)", () => {
    for (const key of ["builder", "quick", "minimal", "compressor"] as const) {
      const list = titles(key);
      expect(list.at(-1), key).toBe(key === "compressor" ? "Intimacy" : "Tags");
      expect(list.indexOf("Intimacy"), key).toBe(list.length - (key === "compressor" ? 1 : 2));
      expect(list.indexOf("Speech"), key).toBeLessThan(list.indexOf("Intimacy"));
      expect(list.indexOf("Dislikes"), key).toBe(list.indexOf("Likes") + 1);
    }
  });

  it("Big Card: fazy wywiadu w kolejności sekcji Description (test autora, Juno)", () => {
    const instructions = fileRecipe("builder").instructions;
    const phases = instructions.slice(
      instructions.indexOf("# PHASES"),
      instructions.indexOf("# FIRST MESSAGE RULES"),
    );
    const drafted = [...phases.matchAll(/Draft:([^.]*)\./g)].flatMap((m) =>
      [...m[1]!.matchAll(/\[([^\]]+)\]/g)].map((s) => s[1]!),
    );
    const list = titles("builder");
    expect(drafted.length).toBeGreaterThanOrEqual(14);
    const positions = drafted.map((title) => list.indexOf(title));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("Intimacy wypada przy nsfw off", () => {
    expect(titles("builder", false)).not.toContain("Intimacy");
    expect(titles("minimal", false)).not.toContain("Intimacy");
  });

  it("Small Card: nagłówki z dwukropkiem, makro zamiast @user", () => {
    const list = expectedSections(fileRecipe("minimal").instructions, { intimacy: true });
    expect(list[0]).toEqual({ title: "Basic Info", colon: false });
    expect(list).toContainEqual({ title: "Appearance", colon: true });
    expect(list).toContainEqual({ title: "Relationship with {{user}}", colon: true });
  });

  it("recipe bez układu Description (modyfikator, FM Builder) = pusta lista", () => {
    expect(titles("modifier")).toEqual([]);
    expect(titles("first-message")).toEqual([]);
  });
});

const EXPECTED = [
  { title: "Overview", colon: false },
  { title: "Appearance", colon: false },
  { title: "Personality", colon: false },
  { title: "Speech", colon: false },
];

describe("sectionOutline / insertSection", () => {
  it("pusty Description: same brakujące sekcje", () => {
    const outline = sectionOutline("", EXPECTED);
    expect(outline.map((o) => o.kind)).toEqual(["missing", "missing", "missing", "missing"]);
  });

  it("brakujące sekcje w miejscu z recipe, sekcje spoza recipe zostają", () => {
    const outline = sectionOutline(
      "[Appearance] Tall.\n\n[Extra] X.\n\n[Speech] Clipped.",
      EXPECTED,
    );
    expect(
      outline.map((o) =>
        o.kind === "missing" ? `-${o.expected.title}@${o.before}` : o.section.title,
      ),
    ).toEqual(["-Overview@0", "Appearance", "Extra", "-Personality@2", "Speech"]);
    expect(outline.find((o) => o.kind === "section" && o.section.title === "Extra")).toMatchObject({
      expected: false,
    });
  });

  it("karta z innymi nagłówkami (np. przetłumaczonymi) nie dostaje pustych sekcji", () => {
    const outline = sectionOutline("[Wygląd] Wysoka.\n\n[Osobowość] Twarda.", EXPECTED);
    expect(outline.every((o) => o.kind === "section")).toBe(true);
  });

  it("wstawienie brakującej sekcji przed wskazaną i na końcu", () => {
    const description = "[Appearance] Tall.\n\n[Speech] Clipped.";
    expect(insertSection(description, "[Personality] Bold.", 1)).toBe(
      "[Appearance] Tall.\n\n[Personality] Bold.\n\n[Speech] Clipped.",
    );
    expect(insertSection(description, "[Tags] a, b", null)).toBe(
      "[Appearance] Tall.\n\n[Speech] Clipped.\n\n[Tags] a, b",
    );
    expect(insertSection("", "[Overview] Hi.", null)).toBe("[Overview] Hi.");
    expect(insertSection("[Basic Info] N\n[Speech: x]", "[Appearance: tall]", 1)).toBe(
      "[Basic Info] N\n[Appearance: tall]\n[Speech: x]",
    );
  });

  it("pusta linia nagłówka w stylu recipe", () => {
    expect(emptySectionHeader({ title: "Appearance", colon: false })).toBe("[Appearance] ");
    expect(emptySectionHeader({ title: "Appearance", colon: true })).toBe("[Appearance: ]");
  });
});
