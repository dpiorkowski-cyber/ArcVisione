import { inlineText, type MdBlock } from "./markdown";

// Klikane opcje w odpowiedzi modelu (prośba autora 2026-11-22): pytanie z opcjami A) B) C) D)
// rozpoznane w blokach `parseMarkdown`, złożenie odpowiedzi w formacie, którego użytkownicy już
// używają („1 A, C”), i odczyt wyborów z następnej wiadomości użytkownika (podświetlenie w
// starszych odpowiedziach bez zapisywania stanu). Czyste funkcje.

export interface ChoiceOption {
  letter: string;
  /** „Or your own idea” / „Własny pomysł”: po zaznaczeniu pole tekstowe. */
  ownIdea: boolean;
}

export interface ChoiceQuestion {
  /** Numer pytania z tekstu („**2. Residence**”, „Question 2”) albo kolejny. */
  number: number;
  /** Indeks bloku w wyniku `parseMarkdown`. */
  block: number;
  /** Indeksy linii bloku z opcjami (w kolejności), równoległe do `options`. */
  lines: number[];
  options: ChoiceOption[];
}

const LETTER = /^([A-H])[).]$/;
const OWN_IDEA =
  /\b(?:own idea|your own|something else|other idea)\b|własn\w* (?:pomysł|propozycj|wersj)|inny pomysł|coś innego/i;
const QUESTION_NUMBER = /^\s*(?:question|pytanie)?\s*(\d{1,2})\s*[.):—–-]/i;

export function findQuestions(blocks: readonly MdBlock[]): ChoiceQuestion[] {
  const questions: ChoiceQuestion[] = [];
  blocks.forEach((block, index) => {
    if (block.type !== "lines") return;
    const first = block.lines[0];
    if (!first || first.marker !== null) return;
    const lines: number[] = [];
    const options: ChoiceOption[] = [];
    block.lines.forEach((line, i) => {
      const letter = line.marker ? LETTER.exec(line.marker)?.[1] : undefined;
      if (!letter) return;
      lines.push(i);
      options.push({ letter, ownIdea: OWN_IDEA.test(inlineText(line.inline)) });
    });
    if (options.length < 2) return;
    const numbered = QUESTION_NUMBER.exec(inlineText(first.inline))?.[1];
    questions.push({
      number: numbered ? Number(numbered) : questions.length + 1,
      block: index,
      lines,
      options,
    });
  });
  // Numery z tekstu muszą być jednoznaczne; inaczej kolejne (1, 2, 3).
  const unique = new Set(questions.map((q) => q.number)).size === questions.length;
  return unique ? questions : questions.map((q, i) => ({ ...q, number: i + 1 }));
}

export interface Answer {
  letters: string[];
  own?: string;
}

/**
 * Odpowiedź do pola wiadomości: jedna linia na pytanie („1 A, C”, „2 D: własny pomysł”),
 * pytania bez wyboru = „you decide” (decyzja zostaje przy modelu).
 */
export function composeAnswer(
  questions: readonly ChoiceQuestion[],
  answers: ReadonlyMap<number, Answer>,
): string {
  return questions
    .map((q) => {
      const answer = answers.get(q.number);
      const ownLetter = q.options.find((o) => o.ownIdea)?.letter;
      const own = answer?.own?.trim();
      const letters = (answer?.letters ?? []).filter((l) => l !== ownLetter || !own);
      const parts = [letters.join(", "), own ? `${ownLetter ?? "own idea"}: ${own}` : ""].filter(
        Boolean,
      );
      return `${q.number} ${parts.length ? parts.join("; ") : "you decide"}`;
    })
    .join("\n");
}

/**
 * Wybory z wiadomości użytkownika („1 A + C”, „2 a and b”, „3: D - mix of …”): numer pytania na
 * początku linii, potem litery opcji tego pytania. Tekst po literze własnego pomysłu = `own`.
 */
export function parseAnswer(
  text: string,
  questions: readonly ChoiceQuestion[],
): Map<number, Answer> {
  const byNumber = new Map(questions.map((q) => [q.number, q]));
  const result = new Map<number, Answer>();
  for (const line of text.split("\n")) {
    const m = /^\s*(\d{1,2})\s*[.):]?\s+(.+)$/.exec(line);
    const question = m ? byNumber.get(Number(m[1])) : undefined;
    if (!m || !question) continue;
    const rest = m[2]!;
    const available = new Set(question.options.map((o) => o.letter));
    const letters: string[] = [];
    // Litery jako osobne słowa na początku odpowiedzi (do pierwszego słowa, które literą nie jest).
    // Tekst po dwukropku / myślniku to opis („D: a rescue ranch”), nie kolejne litery.
    const head = rest.split(/\s*[:—–]\s*|\s+-\s+/)[0]!;
    const tokens = head.split(/[\s,+&/;]+|\band\b|\boraz\b|\bi\b/i).filter(Boolean);
    for (const token of tokens) {
      const letter = /^([a-h])\)?$/i.exec(token)?.[1]?.toUpperCase();
      if (!letter || !available.has(letter)) break;
      if (!letters.includes(letter)) letters.push(letter);
    }
    if (letters.length === 0) continue;
    const ownLetter = question.options.find((o) => o.ownIdea)?.letter;
    const own =
      ownLetter && letters.includes(ownLetter)
        ? new RegExp(`\\b${ownLetter}\\b\\s*[:—–-]?\\s*(.+)$`, "i").exec(rest)?.[1]?.trim()
        : undefined;
    result.set(question.number, own ? { letters, own } : { letters });
  }
  return result;
}
