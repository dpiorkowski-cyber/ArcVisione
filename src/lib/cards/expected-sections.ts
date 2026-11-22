import {
  joinSections,
  sectionKey,
  splitSections,
  type DescriptionSection,
} from "./description-sections";

// Sekcje Description, których oczekuje recipe kreatora (blok „# DESCRIPTION FORMAT”).
// Lista jest czytana z recipe (źródło prawdy), nie wpisana w kod. Czyste funkcje.

export interface ExpectedSection {
  title: string;
  /** Styl nagłówka z recipe: `[Personality] …` (Big / Quick) albo `[Personality: …]` (Small). */
  colon: boolean;
  /** Sekcja tylko przy Intimacy limited / on (kategoria +18 albo NSFW). */
  intimacyOnly?: true;
}

const FORMAT_HEADING = /^\s*#\s*DESCRIPTION FORMAT\b/i;
const NEXT_HEADING = /^\s*#\s+\S/;
/** Nagłówki w linii układu: `[Likes] [Dislikes]`, `[Likes: ...] [Dislikes: ...]`. */
const HEADER_IN_LAYOUT = /\[(\p{L}[^\]:\n]{0,59}?)\s*([\]:])/gu;

/**
 * Nazwy sekcji z układu Description w instrukcjach recipe, w kolejności z recipe.
 * Sekcja oznaczona „only if intimacy …” wypada, gdy `intimacy` jest wyłączone.
 * Recipe bez bloku DESCRIPTION FORMAT (modyfikator, FM Builder) = pusta lista.
 */
export function expectedSections(
  instructions: string,
  { intimacy }: { intimacy: boolean },
): ExpectedSection[] {
  const lines = instructions.split("\n");
  const start = lines.findIndex((l) => FORMAT_HEADING.test(l));
  if (start < 0) return [];
  const result: ExpectedSection[] = [];
  const seen = new Set<string>();
  for (const line of lines.slice(start + 1)) {
    if (NEXT_HEADING.test(line)) break;
    // Tylko linie układu (zaczynają się od nagłówka), nie zdania reguł z „[Background] at most…”.
    if (!/^\s*\[/.test(line) || /\]\s+(?:at most|is|are|must)\b/i.test(line)) continue;
    const intimacyOnly = /only if intimacy/i.test(line);
    if (!intimacy && intimacyOnly) continue;
    // Tylko nagłówki z początku linii i te tuż po innym nagłówku (`[Likes] [Dislikes]`).
    const leading = /^\s*(?:\[[^\]\n]*\][ \t]*)+/.exec(line)?.[0] ?? line;
    for (const m of leading.matchAll(HEADER_IN_LAYOUT)) {
      const title = m[1]!.replace(/@(char|user)\b/g, "{{$1}}").trim();
      const key = sectionKey(title);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ title, colon: m[2] === ":", ...(intimacyOnly ? { intimacyOnly } : {}) });
    }
  }
  return result;
}

export type OutlineItem =
  | { kind: "section"; index: number; section: DescriptionSection; expected: boolean }
  | { kind: "missing"; expected: ExpectedSection; before: number | null };

/**
 * Widok edytora: sekcje karty w ich kolejności, a między nimi brakujące sekcje z recipe w
 * miejscu wynikającym z kolejności recipe (`before` = indeks sekcji karty, przed którą
 * wstawić; null = na końcu). Karta z własnymi nagłówkami (np. przetłumaczonymi), która nie
 * ma żadnej sekcji z recipe, nie dostaje pustych sekcji.
 */
export function sectionOutline(
  description: string,
  expected: readonly ExpectedSection[],
): OutlineItem[] {
  const sections = description.trim() ? splitSections(description) : [];
  const order = new Map(expected.map((e, i) => [sectionKey(e.title), i]));
  const present = new Set(
    sections.flatMap((s) =>
      s.title !== null && order.has(sectionKey(s.title)) ? [sectionKey(s.title)] : [],
    ),
  );
  const named = sections.filter((s) => s.title !== null).length;
  const showMissing = expected.length > 0 && (named === 0 || present.size > 0);
  const missing = showMissing ? expected.filter((e) => !present.has(sectionKey(e.title))) : [];

  const items: OutlineItem[] = [];
  let next = 0; // następna brakująca sekcja do wstawienia
  sections.forEach((section, index) => {
    const position = section.title !== null ? order.get(sectionKey(section.title)) : undefined;
    if (position !== undefined) {
      while (next < missing.length && order.get(sectionKey(missing[next]!.title))! < position) {
        items.push({ kind: "missing", expected: missing[next]!, before: index });
        next++;
      }
    }
    // Pusty tekst przed pierwszą sekcją (pusty Description) nie jest pokazywany.
    if (section.title === null && !section.text.trim()) return;
    items.push({ kind: "section", index, section, expected: position !== undefined });
  });
  for (; next < missing.length; next++)
    items.push({ kind: "missing", expected: missing[next]!, before: null });
  return items;
}

/** Pusta linia nagłówka brakującej sekcji (wartość pola, zanim użytkownik coś wpisze). */
export function emptySectionHeader(expected: ExpectedSection): string {
  return expected.colon ? `[${expected.title}: ]` : `[${expected.title}] `;
}

/**
 * Wstawia nową sekcję `text` (z linią nagłówka) przed sekcją `before` albo na końcu, z
 * odstępem jak w karcie (Big: pusta linia, Small: bez).
 */
export function insertSection(description: string, text: string, before: number | null): string {
  if (!description.trim()) return text;
  const sections = splitSections(description);
  const gap = sections.find((s) => s.title !== null)?.gap ?? 1;
  const at = before === null ? sections.length : Math.min(before, sections.length);
  if (at === sections.length) {
    const last = sections.at(-1)!;
    sections[sections.length - 1] = { ...last, gap: Math.max(last.gap, gap) };
    sections.push({ title: null, text, gap: 0 });
  } else {
    sections.splice(at, 0, { title: null, text, gap });
  }
  return joinSections(sections);
}
