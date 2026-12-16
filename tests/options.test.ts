import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "@/lib/chat/markdown";
import { COMBINE_NOTE, composeAnswer, findQuestions, parseAnswer } from "@/lib/chat/options";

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

  it("Juno (Background): opcje z pogrubioną literą „**A) Tytuł** — długi opis”", () => {
    const qs = questionsOf(fixture("builder-bold-letter-options.en.txt"));
    expect(qs).toHaveLength(1);
    expect(qs[0]!.options).toEqual([
      { letter: "A", ownIdea: false },
      { letter: "B", ownIdea: false },
      { letter: "C", ownIdea: false },
      { letter: "D", ownIdea: true },
    ]);
    // Tytuł zostaje pogrubiony, litera nie powtarza się w tekście opcji.
    const line = parseMarkdown("**A) The Clash** — long text")[0]!;
    expect(line).toEqual({
      type: "lines",
      lines: [
        {
          marker: "A)",
          inline: [
            { type: "strong", children: [{ type: "text", text: "The Clash" }] },
            { type: "text", text: " — long text" },
          ],
        },
      ],
    });
    // „**A)** opis” i pogrubione pytanie numerowane (to nie opcja).
    expect(parseMarkdown("**B)** text")[0]).toEqual({
      type: "lines",
      lines: [{ marker: "B)", inline: [{ type: "text", text: "text" }] }],
    });
    expect(questionsOf("**1. Build?**\n**A) Lean**\n**B) Soft**")[0]!.options).toHaveLength(2);
  });

  it("Lemonade (faza 0): „**Direction A — Tytuł:** opis” to opcje A-D", () => {
    const qs = questionsOf(fixture("builder-direction-label-options.en.txt"));
    expect(qs).toHaveLength(1);
    expect(qs[0]!.numbered).toBe(false);
    expect(qs[0]!.options).toEqual([
      { letter: "A", ownIdea: false },
      { letter: "B", ownIdea: false },
      { letter: "C", ownIdea: false },
      { letter: "D", ownIdea: true },
    ]);
    expect(parseMarkdown("**Option B: Calm** — text")[0]).toEqual({
      type: "lines",
      lines: [
        {
          marker: "B)",
          inline: [
            { type: "strong", children: [{ type: "text", text: "Calm" }] },
            { type: "text", text: " — text" },
          ],
        },
      ],
    });
    // „**Options**” bez litery to nie opcja.
    expect(parseMarkdown("**Options for her**")[0]).toMatchObject({
      lines: [{ marker: null }],
    });
  });

  it("Juno (faza 0): propozycje numerowane „**1. Tytuł**” + opis = jedno pytanie z numerami", () => {
    const qs = questionsOf(fixture("builder-numbered-proposals.en.txt"));
    expect(qs).toHaveLength(1);
    expect(qs[0]!.numbered).toBe(true);
    expect(qs[0]!.options).toEqual([
      { letter: "1", ownIdea: false },
      { letter: "2", ownIdea: false },
      { letter: "3", ownIdea: false },
      { letter: "4", ownIdea: true },
    ]);
    const answers = new Map([[1, { letters: ["1", "4"], own: "a DJ nurse" }]]);
    expect(composeAnswer(qs, answers)).toBe(`1 + 4: a DJ nurse\n${COMBINE_NOTE}`);
    expect(parseAnswer(composeAnswer(qs, answers), qs).get(1)).toEqual(answers.get(1));
    expect(composeAnswer(qs, new Map([[1, { letters: ["3"] }]]))).toBe("3");
    expect(parseAnswer("3", qs).get(1)).toEqual({ letters: ["3"] });
    expect(parseAnswer("1 and 3", qs).get(1)).toEqual({ letters: ["1", "3"] });
    expect(parseAnswer(composeAnswer(qs, answers), qs).get(1)).toEqual({
      letters: ["1", "4"],
      own: "a DJ nurse",
    });
    // Pogrubione pytania numerowane z „?” i bez opcji to nie propozycje.
    expect(questionsOf("**1. Age?**\nShe is young.\n\n**2. Job?**\nArtist.")).toEqual([]);
  });

  it("bez opcji, pojedyncza opcja i punkty listy to nie pytania; polski „Własny pomysł”", () => {
    expect(questionsOf("Just text.\n\n- one\n- two")).toEqual([]);
    expect(questionsOf("**1. Q?**\nA) only")).toEqual([]);
    const pl = questionsOf("**1. Wiek?**\nA) 24\nB) 30\nC) Własny pomysł");
    expect(pl[0]!.options.map((o) => o.ownIdea)).toEqual([false, false, true]);
  });

  it("kreator świata (test autora 2026-12-07): pytania jako lista „1. **Tytuł:** …?” w jednym bloku", () => {
    const text = fixture("world-numbered-list-questions.pl.txt");
    for (const variant of [text, text.replace("Oto moje pytania:\n", "Oto moje pytania:\n\n")]) {
      const qs = questionsOf(variant);
      expect(qs.map((q) => q.number)).toEqual([1, 2, 3]);
      for (const q of qs) expect(q.options.map((o) => o.letter)).toEqual(["A", "B", "C"]);
      // Każda opcja wskazuje inną linię: wybór w jednym pytaniu nie zaznacza innych.
      const places = qs.flatMap((q) => q.at.map((p) => `${p.block}:${p.line}`));
      expect(new Set(places).size).toBe(9);
    }
  });

  it("FM Builder na Lemonade (2026-12-09): opcje jako punkty listy „- A) …” pod „1. **Pytanie?**”", () => {
    const qs = questionsOf(fixture("fm-bulleted-options.pl.txt"));
    expect(qs.map((q) => q.number)).toEqual([1, 2, 3, 4]);
    for (const q of qs) {
      expect(q.options.map((o) => o.letter)).toEqual(["A", "B", "C", "D"]);
      expect(q.options.map((o) => o.ownIdea)).toEqual([false, false, false, true]);
    }
    // Inne warianty punktu i litery; zwykła lista nadal bez opcji.
    expect(
      questionsOf("**1. Wiek?**\n* A. 24\n• B. 30\n- **C)** 40")[0]!.options.map((o) => o.letter),
    ).toEqual(["A", "B", "C"]);
    expect(questionsOf("**1. Wiek?**\n- 24 lata\n- 30 lat")).toEqual([]);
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
    expect(answer).toBe(
      `1 A + C\n2 D: a rescue ranch\n3 you decide\n4 B + D: both\n${COMBINE_NOTE}`,
    );
  });

  it("jedna opcja na pytanie: bez notki o łączeniu", () => {
    const answer = composeAnswer(qs, new Map([[1, { letters: ["B"] }]]));
    expect(answer).toBe("1 B\n2 you decide\n3 you decide\n4 you decide");
  });

  it("„1 A, C 2 B, C 3 A, B” (test autora): każde pytanie z „+” i notka o łączeniu", () => {
    const answers = new Map([
      [1, { letters: ["A", "C"] }],
      [2, { letters: ["B", "C"] }],
      [3, { letters: ["A", "B"] }],
    ]);
    const answer = composeAnswer(qs, answers);
    expect(answer.split("\n").slice(0, 3)).toEqual(["1 A + C", "2 B + C", "3 A + B"]);
    expect(answer).toContain("combine them");
    const parsed = parseAnswer(answer, qs);
    for (const [n, a] of answers) expect(parsed.get(n)).toEqual(a);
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
