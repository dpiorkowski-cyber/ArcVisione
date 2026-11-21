import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  hasSections,
  joinSections,
  patchSections,
  replaceSection,
  splitSections,
  syncTagsSection,
} from "@/lib/cards/description-sections";
import { parseAssistantMessage } from "@/lib/cards/parser";

// Description w sekcjach (edytor kreatora): podział i sklejanie bez strat.

const FIXTURES = path.join(import.meta.dirname, "fixtures");

function fixtureFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return fixtureFiles(full);
    return /\.(md|txt)$/.test(name) && name !== "README.md" ? [full] : [];
  });
}

const BIG = `[Overview]
A tired archivist.

[Basic Info] Name: Mira; Age: 29

[Likes] [Dislikes] [Fears]
Likes: tea. Dislikes: noise.

[Relationships]
{{user}} - her new assistant.
`;

const SMALL = `[Basic Info] Name: Vesna; Age: 34
[Personality: gruff, loyal]
[Likes: fog] [Dislikes: engines]`;

describe("splitSections / joinSections", () => {
  it("Big Card: nagłówki w osobnych liniach i z treścią w tej samej linii", () => {
    const sections = splitSections(BIG);
    expect(sections.map((s) => s.title)).toEqual([
      "Overview",
      "Basic Info",
      "Likes / Dislikes / Fears",
      "Relationships",
    ]);
    expect(sections[0]).toEqual({
      title: "Overview",
      text: "[Overview]\nA tired archivist.",
      gap: 1,
    });
    expect(joinSections(sections)).toBe(BIG);
  });

  it("Small Card: każda linia [Nazwa: ...] to sekcja", () => {
    expect(splitSections(SMALL).map((s) => s.title)).toEqual([
      "Basic Info",
      "Personality",
      "Likes / Dislikes",
    ]);
    expect(joinSections(splitSections(SMALL))).toBe(SMALL);
  });

  it("tekst przed pierwszą sekcją i makra nie są nagłówkami", () => {
    const text = "Intro line\n[{{char}} smiles]\n\n[Speech]\nSoft.";
    const sections = splitSections(text);
    expect(sections.map((s) => s.title)).toEqual([null, "Speech"]);
    expect(joinSections(sections)).toBe(text);
  });

  it("bez strat dla każdego Description z fixture'ów", () => {
    let checked = 0;
    for (const file of fixtureFiles(FIXTURES)) {
      const { description } = parseAssistantMessage(readFileSync(file, "utf8"));
      if (!description) continue;
      expect(joinSections(splitSections(description)), file).toBe(description);
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
  });

  it("przypadki brzegowe", () => {
    for (const text of ["", "\n", "\n\n[A]\n", "[A]\n\n\n[B]", "plain text only"]) {
      expect(joinSections(splitSections(text))).toBe(text);
    }
  });

  it("hasSections: co najmniej dwie nazwane sekcje", () => {
    expect(hasSections(BIG)).toBe(true);
    expect(hasSections("Just a paragraph.\nAnother one.")).toBe(false);
    expect(hasSections("[Overview]\nOnly one.")).toBe(false);
  });

  it("patchSections: podmiana po nagłówku, nowa sekcja na końcu, (delete)", () => {
    const patched = patchSections(
      BIG,
      "[Basic Info] Name: Mira; Age: 31\n\n[Secret]\nShe steals books.\n\n[Relationships]\n(delete)",
    )!;
    expect(patched.changed).toEqual(["Basic Info", "Secret", "Relationships"]);
    expect(patched.text).toContain("[Basic Info] Name: Mira; Age: 31\n\n[Likes]");
    expect(patched.text).not.toContain("[Relationships]");
    expect(patched.text.trimEnd().endsWith("[Secret]\nShe steals books.")).toBe(true);
    expect(patched.text).toContain("Likes: tea. Dislikes: noise.\n\n[Secret]");
  });

  it("patchSections: Small Card bez pustych linii, „[X: ...]” = ta sama sekcja co „[X]”", () => {
    const patched = patchSections(SMALL, "[Personality: gruff, loyal, reckless]")!;
    expect(patched.text).toBe(SMALL.replace("gruff, loyal]", "gruff, loyal, reckless]"));
    expect(patchSections(SMALL, "Some prose first\n[Personality: x]")).toBeUndefined();
  });

  it("sekcja [Tags] zostaje w Description, linia Tags: idzie do pola tagów", () => {
    const parsed = parseAssistantMessage(
      "Description\n```text\n[Overview]\nA calm librarian.\n\n[Basic Info] Name: Ada\n\n" +
        "[Tags] librarian, calm, books\n```\n\nFirst Message\n```text\nAda smiles.\n```\n\n" +
        "Tags: librarian, calm, books",
    );
    expect(parsed.description).toContain("[Tags] librarian, calm, books");
    expect(parsed.tags).toEqual(["librarian", "calm", "books"]);
  });

  it("syncTagsSection i szkic: nowe tagi trafiają do sekcji [Tags] (Lemonade: model jej nie zmienił)", async () => {
    const description = "[Overview]\nA keeper.\n\n[Tags] lonely, stoic";
    expect(syncTagsSection(description, ["lonely", "dark-humor"])).toBe(
      "[Overview]\nA keeper.\n\n[Tags] lonely, dark-humor",
    );
    expect(syncTagsSection("[Overview]\nNo tags section.", ["a"])).toBe(
      "[Overview]\nNo tags section.",
    );

    const { applyNewMessages, editField } = await import("@/lib/cards/draft");
    const { emptyDraft } = await import("@/lib/cards/schema");
    const draft = { ...emptyDraft(), description };
    const fromModel = applyNewMessages(draft, [
      { role: "user", content: "x" },
      { role: "assistant", content: "Tags: lonely, stoic, thalassophobic" },
    ]);
    expect(fromModel.tags).toEqual(["lonely", "stoic", "thalassophobic"]);
    expect(fromModel.description).toContain("[Tags] lonely, stoic, thalassophobic");
    const manual = editField(draft, "tags", ["one", "two"]);
    expect(manual.description).toContain("[Tags] one, two");
    expect(manual.edited.description).toBe(false);
  });

  it("replaceSection zmienia tylko wskazaną sekcję", () => {
    const next = replaceSection(BIG, 1, "[Basic Info] Name: Mira; Age: 31");
    expect(next).toBe(BIG.replace("Age: 29", "Age: 31"));
    expect(replaceSection(BIG, 99, "x")).toBe(BIG);
  });
});
