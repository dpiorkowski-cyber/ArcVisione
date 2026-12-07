import { inlineText, type MdBlock, type MdLine } from "./markdown";

// Klikane opcje w odpowiedzi modelu (prośba autora 2026-11-22): pytanie z opcjami A) B) C) D)
// rozpoznane w blokach `parseMarkdown`, złożenie odpowiedzi w formacie, którego użytkownicy już
// używają („1 A, C”), i odczyt wyborów z następnej wiadomości użytkownika (podświetlenie w
// starszych odpowiedziach bez zapisywania stanu). Czyste funkcje.
// Drugi rodzaj: propozycje numerowane („**1. The High-Achiever**” + opis w kolejnych liniach,
// faza 0 Big Card) - jedno pytanie, odpowiedź to same numery („3”, „1, 3”, „4: pomysł”).

export interface ChoiceOption {
  /** Litera opcji („A”) albo numer propozycji („1”). */
  letter: string;
  /** „Or your own idea” / „Własny pomysł”: po zaznaczeniu pole tekstowe. */
  ownIdea: boolean;
}

export interface ChoiceQuestion {
  /** Numer pytania z tekstu („**2. Residence**”, „Question 2”) albo kolejny. */
  number: number;
  /** Propozycje numerowane: odpowiedź bez numeru pytania. */
  numbered: boolean;
  /** Miejsce każdej opcji (blok `parseMarkdown` i linia w nim), równoległe do `options`. */
  at: { block: number; line: number }[];
  options: ChoiceOption[];
}

const LETTER = /^([A-H])[).]$/;
const OWN_IDEA =
  /\b(?:own idea|your own|something else|other idea)\b|własn\w* (?:pomysł|propozycj|wersj)|inny pomysł|coś innego/i;
const QUESTION_NUMBER = /^\s*(?:question|pytanie)?\s*(\d{1,2})\s*[.):—–-]/i;
/** Pogrubiony tytuł propozycji „**3. The Charming Rebel**” (nie pytanie: bez „?”). */
const PROPOSAL_TITLE = /^(\d)\.\s+(.+)$/;

/** Numer pytania z linii tytułu: znacznik listy „2.” albo tekst („**2. Residence**”, „Question 2”). */
function questionNumber(line: MdLine): string | undefined {
  const marker = line.marker ? /^(\d{1,2})[).]$/.exec(line.marker)?.[1] : undefined;
  return marker ?? QUESTION_NUMBER.exec(inlineText(line.inline))?.[1];
}

export function findQuestions(blocks: readonly MdBlock[]): ChoiceQuestion[] {
  const questions: ChoiceQuestion[] = [];
  blocks.forEach((block, index) => {
    if (block.type !== "lines") return;
    // Blok może mieć kilka pytań (lista „1. **Tytuł:** …?” z opcjami A) B) C) pod spodem, test
    // autora 2026-12-07): linia, która nie jest opcją, po opcjach zaczyna następne pytanie.
    // Pierwsza linia pytania (tytuł) daje numer; opcje przed jakimkolwiek tytułem są pomijane.
    let title: MdLine | undefined;
    let at: ChoiceQuestion["at"] = [];
    let options: ChoiceOption[] = [];
    const close = () => {
      if (title && options.length >= 2) {
        const numbered = questionNumber(title);
        questions.push({
          number: numbered ? Number(numbered) : questions.length + 1,
          numbered: false,
          at,
          options,
        });
      }
      at = [];
      options = [];
    };
    block.lines.forEach((line, i) => {
      const letter = line.marker ? LETTER.exec(line.marker)?.[1] : undefined;
      if (!letter) {
        // Wstęp nad listą („Oto moje pytania:”) ustępuje linii z numerem pytania.
        if (options.length > 0 || !title || questionNumber(line)) {
          close();
          title = line;
        }
        return;
      }
      if (!title) return;
      at.push({ block: index, line: i });
      options.push({ letter, ownIdea: OWN_IDEA.test(inlineText(line.inline)) });
    });
    close();
  });
  if (questions.length === 0) return findProposals(blocks);
  // Numery z tekstu muszą być jednoznaczne; inaczej kolejne (1, 2, 3).
  const unique = new Set(questions.map((q) => q.number)).size === questions.length;
  return unique ? questions : questions.map((q, i) => ({ ...q, number: i + 1 }));
}

/**
 * Propozycje numerowane: kolejne bloki zaczynające się pogrubionym „**N. Tytuł**” (1, 2, 3…,
 * bez „?”), co najmniej dwie. Tylko gdy w odpowiedzi nie ma pytań z opcjami A) B) C) -
 * wtedy „**1. …**” to numer pytania.
 */
function findProposals(blocks: readonly MdBlock[]): ChoiceQuestion[] {
  let best: ChoiceQuestion["at"] = [];
  let run: ChoiceQuestion["at"] = [];
  let options: ChoiceOption[] = [];
  let bestOptions: ChoiceOption[] = [];
  blocks.forEach((block, index) => {
    const first = block.type === "lines" ? block.lines[0] : undefined;
    const title =
      first &&
      first.marker === null &&
      first.inline.length >= 1 &&
      first.inline[0]!.type === "strong"
        ? PROPOSAL_TITLE.exec(inlineText([first.inline[0]!]).trim())
        : null;
    const valid = title && !title[2]!.trim().endsWith("?") && Number(title[1]) === run.length + 1;
    if (!valid) {
      if (run.length > best.length) [best, bestOptions] = [run, options];
      const restart = title && Number(title[1]) === 1 && !title[2]!.trim().endsWith("?");
      run = restart ? [{ block: index, line: 0 }] : [];
      options = restart ? [{ letter: "1", ownIdea: OWN_IDEA.test(title[2]!) }] : [];
      return;
    }
    run.push({ block: index, line: 0 });
    options.push({ letter: title[1]!, ownIdea: OWN_IDEA.test(title[2]!) });
  });
  if (run.length > best.length) [best, bestOptions] = [run, options];
  if (best.length < 2) return [];
  return [{ number: 1, numbered: true, at: best, options: bestOptions }];
}

export interface Answer {
  letters: string[];
  own?: string;
}

/**
 * Odpowiedź do pola wiadomości: jedna linia na pytanie („1 A, C”, „2 D: własny pomysł”),
 * pytania bez wyboru = „you decide” (decyzja zostaje przy modelu). Propozycje numerowane:
 * same numery („1, 3”, „4: pomysł”).
 */
export function composeAnswer(
  questions: readonly ChoiceQuestion[],
  answers: ReadonlyMap<number, Answer>,
): string {
  let combined = false;
  const lines = questions.map((q) => {
    const answer = answers.get(q.number);
    const ownLetter = q.options.find((o) => o.ownIdea)?.letter;
    const own = answer?.own?.trim();
    const letters = (answer?.letters ?? []).filter((l) => l !== ownLetter || !own);
    if (letters.length + (own ? 1 : 0) > 1) combined = true;
    // „A + C”: model brał „A, C” za listę do wyboru i wybierał jedną (test autora 2026-12-06).
    const parts = [letters.join(" + "), own ? `${ownLetter ?? "own idea"}: ${own}` : ""].filter(
      Boolean,
    );
    const text = parts.length ? parts.join(" + ") : "you decide";
    return q.numbered ? text : `${q.number} ${text}`;
  });
  // Notka dla modelu (po angielsku jak „you decide”; parseAnswer jej nie czyta).
  if (combined) lines.push(COMBINE_NOTE);
  return lines.join("\n");
}

export const COMBINE_NOTE =
  "(Several picks for one question = combine them into one answer that keeps the key element of each; do not choose just one.)";

/** Wybrane opcje z początku odpowiedzi („a and b”, „1, 3”, „D - opis”) i tekst własnego pomysłu. */
function readChoices(rest: string, question: ChoiceQuestion): Answer | undefined {
  const available = new Set(question.options.map((o) => o.letter));
  const letters: string[] = [];
  // Litery jako osobne słowa na początku odpowiedzi (do pierwszego słowa, które literą nie jest).
  // Tekst po dwukropku / myślniku to opis („D: a rescue ranch”), nie kolejne litery.
  const head = rest.split(/\s*[:—–]\s*|\s+-\s+/)[0]!;
  const tokens = head.split(/[\s,+&/;]+|\band\b|\boraz\b|\bi\b/i).filter(Boolean);
  for (const token of tokens) {
    const letter = /^([a-h]|\d)[).]?$/i.exec(token)?.[1]?.toUpperCase();
    if (!letter || !available.has(letter)) break;
    if (!letters.includes(letter)) letters.push(letter);
  }
  if (letters.length === 0) return undefined;
  const ownLetter = question.options.find((o) => o.ownIdea)?.letter;
  const own =
    ownLetter && letters.includes(ownLetter)
      ? new RegExp(`\\b${ownLetter}\\b\\s*[:—–-]?\\s*(.+)$`, "i").exec(rest)?.[1]?.trim()
      : undefined;
  return own ? { letters, own } : { letters };
}

/**
 * Wybory z wiadomości użytkownika („1 A + C”, „2 a and b”, „3: D - mix of …”): numer pytania na
 * początku linii, potem litery opcji tego pytania. Tekst po literze własnego pomysłu = `own`.
 * Propozycje numerowane: numery na początku wiadomości („3”, „1 and 3”).
 */
export function parseAnswer(
  text: string,
  questions: readonly ChoiceQuestion[],
): Map<number, Answer> {
  const result = new Map<number, Answer>();
  const proposals = questions.find((q) => q.numbered);
  if (proposals) {
    const answer = readChoices(text.trim().split("\n")[0] ?? "", proposals);
    if (answer) result.set(proposals.number, answer);
    return result;
  }
  const byNumber = new Map(questions.map((q) => [q.number, q]));
  for (const line of text.split("\n")) {
    const m = /^\s*(\d{1,2})\s*[.):]?\s+(.+)$/.exec(line);
    const question = m ? byNumber.get(Number(m[1])) : undefined;
    if (!m || !question) continue;
    const answer = readChoices(m[2]!, question);
    if (answer) result.set(question.number, answer);
  }
  return result;
}
