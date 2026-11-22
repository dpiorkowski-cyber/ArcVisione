// Description podzielony na sekcje tematyczne (`[Personality]`, `[Basic Info] Name: ...`,
// `[Personality: ...]` z Small Card). Tylko widok do edycji: w szkicu, bazie i eksporcie
// Description zostaje jednym tekstem, a `joinSections(splitSections(t)) === t` zawsze.
// Czyste funkcje (klient i serwer).

export interface DescriptionSection {
  /** Nazwa z nawiasu kwadratowego; null = tekst przed pierwszą sekcją. */
  title: string | null;
  /** Treść sekcji razem z linią nagłówka, bez pustych linii na końcu. */
  text: string;
  /** Liczba pustych linii po sekcji (odstęp do następnej). */
  gap: number;
}

/**
 * Linia nagłówka sekcji: `[Nazwa]` albo `[Nazwa: ...` na początku linii. Nazwa może zawierać
 * makro (`[Relationship with {{user}}: …]` z Small Card), ale zaczyna się od litery.
 */
const HEADER = /^[ \t]*\[(\p{L}[^\]\[:\n]{0,59}?)\s*(?:\]|:)/u;

/** Sama linia z kilkoma nagłówkami (`[Likes] [Dislikes] [Fears]`). */
const HEADER_ONLY_LINE = /^[ \t]*(?:\[[^\]\[\n{}]+\][ \t]*)+$/;

export function sectionTitle(line: string): string | null {
  const first = HEADER.exec(line)?.[1]?.trim();
  if (!first) return null;
  if (!HEADER_ONLY_LINE.test(line)) return first;
  const names = [...line.matchAll(/\[([^\]:]+)[\]:]/g)].map((m) => m[1]!.trim());
  return names.join(" / ");
}

export function splitSections(description: string): DescriptionSection[] {
  const lines = description.split("\n");
  const groups: { title: string | null; lines: string[] }[] = [];
  for (const line of lines) {
    const title = sectionTitle(line);
    if (title !== null || groups.length === 0) groups.push({ title, lines: [line] });
    else groups[groups.length - 1]!.lines.push(line);
  }
  return groups.map(({ title, lines: group }) => {
    let end = group.length;
    while (end > 1 && group[end - 1]!.trim() === "") end--;
    return { title, text: group.slice(0, end).join("\n"), gap: group.length - end };
  });
}

export function joinSections(sections: readonly DescriptionSection[]): string {
  return sections.map((s) => s.text + "\n".repeat(s.gap)).join("\n");
}

/** Czy podział ma sens w edytorze: co najmniej dwie nazwane sekcje. */
export function hasSections(description: string): boolean {
  return splitSections(description).filter((s) => s.title !== null).length >= 2;
}

/** Klucz do porównania nagłówków („[Personality: ...]” i „[Personality]” to ta sama sekcja). */
export function sectionKey(title: string): string {
  return title.toLowerCase().replace(/\s+/g, " ").trim();
}

export function namedSectionCount(text: string): number {
  return splitSections(text).filter((s) => s.title !== null).length;
}

const DELETE_MARK = /^\(?\s*(?:delete|deleted|usuń|usun|remove)\s*\)?\.?$/i;

/**
 * Modyfikator (recipe >= 2.0): blok z samymi zmienionymi sekcjami. Każda sekcja z `patch`
 * zastępuje sekcję o tym samym nagłówku, nowa trafia na koniec, a sekcja z treścią „(delete)”
 * jest usuwana. Zwraca undefined, gdy `patch` nie jest listą sekcji (tekst przed pierwszym
 * nagłówkiem).
 */
export function patchSections(
  description: string,
  patch: string,
): { text: string; changed: string[] } | undefined {
  const parts = splitSections(patch.trim());
  if (parts[0]?.title === null) {
    if (parts[0].text.trim()) return undefined;
    parts.shift();
  }
  if (parts.length === 0) return undefined;

  let sections = description.trim() ? splitSections(description) : [];
  // Odstęp między sekcjami jak w karcie (Big: pusta linia, Small: bez).
  const typicalGap = sections.find((s) => s.title !== null)?.gap ?? 1;
  const changed: string[] = [];
  for (const part of parts) {
    const title = part.title!;
    const body = part.text.split("\n").slice(1).join("\n").trim();
    const index = sections.findIndex(
      (s) => s.title !== null && sectionKey(s.title) === sectionKey(title),
    );
    changed.push(title);
    if (DELETE_MARK.test(body)) {
      if (index >= 0) sections = sections.filter((_, i) => i !== index);
      continue;
    }
    if (index >= 0) {
      sections[index] = { ...sections[index]!, text: part.text };
    } else {
      const last = sections.at(-1);
      if (last) sections[sections.length - 1] = { ...last, gap: Math.max(last.gap, typicalGap) };
      sections.push({ title, text: part.text, gap: 0 });
    }
  }
  return { text: joinSections(sections), changed };
}

/**
 * Tagi są w polu Tags i w sekcji `[Tags]` Description (decyzja autora). Gdy Description ma
 * sekcję `[Tags]`, dostaje te same tagi co pole; bez tej sekcji Description się nie zmienia.
 */
export function syncTagsSection(description: string, tags: readonly string[]): string {
  const sections = splitSections(description);
  const index = sections.findIndex((s) => s.title !== null && sectionKey(s.title) === "tags");
  if (index < 0 || tags.length === 0) return description;
  const current = sections[index]!;
  const line = `[Tags] ${tags.join(", ")}`;
  if (current.text === line) return description;
  sections[index] = { ...current, text: line };
  return joinSections(sections);
}

/** Podmienia tekst sekcji o indeksie `index` i zwraca cały Description. */
export function replaceSection(description: string, index: number, text: string): string {
  const sections = splitSections(description);
  const target = sections[index];
  if (!target) return description;
  sections[index] = { ...target, text };
  return joinSections(sections);
}
