import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "@/lib/chat/markdown";
import { composeAnswer, findQuestions, parseAnswer } from "@/lib/chat/options";

const fixture = (name: string) =>
  readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8");

const questionsOf = (text: string) => findQuestions(parseMarkdown(text));

describe("findQuestions: prawdziwe odpowiedzi modelu", () => {
  it("Lucia (faza 4): 4 pytania, opcje A-D, D = własny pomysł", () => {
    const qs = questionsOf(fixture("builder-markdown-section-draft.en.txt"));
    expect(qs.map((q) => q.number)).toEqual([1, 2, 3, 4]);
    for (const q of qs) {
      expect(q.options.map((o) => o.letter)).toEqual(["A", "B", "C", "D"]);
      expect(q.options.map((o) => o.ownIdea)).toEqual([false, false, false, true]);
    }
  });

  it("Ariadne: „**Question 1 — …**” z opcjami „D) Your own idea”", () => {
    const qs = questionsOf(fixture("builder-section-draft-options-not-tags.en.txt"));
    expect(qs.map((q) => q.number)).toEqual([1, 2, 3]);
    expect(qs[2]!.options.at(-1)).toEqual({ letter: "D", ownIdea: true });
  });

  it("bez opcji, pojedyncza opcja i punkty listy to nie pytania; polski „Własny pomysł”", () => {
    expect(questionsOf("Just text.\n\n- one\n- two")).toEqual([]);
    expect(questionsOf("**1. Q?**\nA) only")).toEqual([]);
    const pl = questionsOf("**1. Wiek?**\nA) 24\nB) 30\nC) Własny pomysł");
    expect(pl[0]!.options.map((o) => o.ownIdea)).toEqual([false, false, true]);
  });

  it("powtórzone numery z tekstu: numeracja kolejna", () => {
    const qs = questionsOf("**1. A?**\nA) x\nB) y\n\n**1. B?**\nA) x\nB) y");
    expect(qs.map((q) => q.number)).toEqual([1, 2]);
  });
});

describe("composeAnswer / parseAnswer", () => {
  const qs = questionsOf(fixture("builder-markdown-section-draft.en.txt"));

  it("kilka opcji, własny pomysł, pytania bez wyboru = you decide", () => {
    const answer = composeAnswer(
      qs,
      new Map([
        [1, { letters: ["A", "C"] }],
        [2, { letters: ["D"], own: "a rescue ranch" }],
        [4, { letters: ["B", "D"], own: "both" }],
      ]),
    );
    expect(answer).toBe("1 A, C\n2 D: a rescue ranch\n3 you decide\n4 B; D: both");
  });

  it("odczyt odpowiedzi w stylu autora (sesje Lucia / Ariadne)", () => {
    const parsed = parseAnswer("1 a and b\n2 C\n3 A + C\n4 D - mix of gothic and cyberpunk", qs);
    expect(parsed.get(1)).toEqual({ letters: ["A", "B"] });
    expect(parsed.get(2)).toEqual({ letters: ["C"] });
    expect(parsed.get(3)).toEqual({ letters: ["A", "C"] });
    expect(parsed.get(4)).toEqual({ letters: ["D"], own: "mix of gothic and cyberpunk" });
    expect(parseAnswer("1 all of them - she is explosive", qs).size).toBe(0);
  });

  it("złożona odpowiedź czyta się z powrotem tak samo", () => {
    const answers = new Map([
      [1, { letters: ["A", "C"] }],
      [2, { letters: ["D"], own: "a rescue ranch" }],
    ]);
    const parsed = parseAnswer(composeAnswer(qs, answers), qs);
    expect(parsed.get(1)).toEqual({ letters: ["A", "C"] });
    expect(parsed.get(2)).toEqual({ letters: ["D"], own: "a rescue ranch" });
    expect(parsed.has(3)).toBe(false);
  });
});
