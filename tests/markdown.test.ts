import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { inlineText, parseInline, parseMarkdown, type MdBlock } from "@/lib/chat/markdown";

const fixture = (name: string) =>
  readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8");

/** Skrót bloku: „L:A)|B)” = linie ze znacznikami, „H1:…”, „HR”, „C:…”. */
function shape(blocks: MdBlock[]): string[] {
  return blocks.map((b) =>
    b.type === "lines"
      ? `L:${b.lines.map((l) => l.marker ?? "-").join("|")}`
      : b.type === "heading"
        ? `H${b.level}:${inlineText(b.inline)}`
        : b.type === "hr"
          ? "HR"
          : `C:${b.text}`,
  );
}

describe("parseInline", () => {
  it("pogrubienie, kursywa, kod; makra i gwiazdki w środku słów zostają tekstem", () => {
    expect(parseInline("A **bold** and *it* `x`")).toEqual([
      { type: "text", text: "A " },
      { type: "strong", children: [{ type: "text", text: "bold" }] },
      { type: "text", text: " and " },
      { type: "em", children: [{ type: "text", text: "it" }] },
      { type: "text", text: " " },
      { type: "code", text: "x" },
    ]);
    expect(parseInline("{{user}} 5 * 3 * 2")).toEqual([
      { type: "text", text: "{{user}} 5 * 3 * 2" },
    ]);
    expect(inlineText(parseInline("**Loves:** *Rainy* mornings"))).toBe("Loves: Rainy mornings");
  });
});

describe("parseMarkdown", () => {
  it("pytanie z opcjami = jeden zwarty blok, następne pytanie osobno (także bez pustej linii)", () => {
    const text = [
      "**1. Surname** — what feels right?",
      "A) Delgado",
      "B) Romero",
      "D) Or your own idea",
      "**2. Residence**",
      "A) Austin",
    ].join("\n");
    expect(shape(parseMarkdown(text))).toEqual(["L:-|A)|B)|D)", "L:-|A)"]);
  });

  it("opcje rozdzielone pustymi liniami dołączają do pytania", () => {
    const text =
      "**1. Build?**\n\nA) **Small:** wiry.\n\nB) **Tall:** striking.\n\nD) Or your own idea\n\n**2. Scars?**";
    expect(shape(parseMarkdown(text))).toEqual(["L:-|A)|B)|D)", "L:-"]);
  });

  it("nagłówki, linia ---, blok kodu (także niezamknięty w trakcie strumienia)", () => {
    const text =
      "# Phase 0\n\nIntro.\n\n---\n\n```text\n[Overview]\nA **not bold**\n```\nAfter\n\n```text\nCut";
    expect(shape(parseMarkdown(text))).toEqual([
      "H1:Phase 0",
      "L:-",
      "HR",
      "C:[Overview]\nA **not bold**",
      "L:-",
      "C:Cut",
    ]);
  });

  it("prawdziwa odpowiedź Big Card (Lucia): szkic, faza, pytania z opcjami, status", () => {
    const blocks = parseMarkdown(fixture("builder-markdown-section-draft.en.txt"));
    const s = shape(blocks);
    expect(s).toContain("HR");
    // 4 pytania fazy 4, każde z opcjami A-D w jednym bloku.
    expect(s.filter((b) => b === "L:-|A)|B)|C)|D)")).toHaveLength(4);
    const last = blocks.at(-1)!;
    expect(last.type === "lines" && inlineText(last.lines[0]!.inline)).toMatch(
      /^Status: Appearance OK/,
    );
  });
});
