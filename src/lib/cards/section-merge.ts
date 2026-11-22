import {
  joinSections,
  sectionKey,
  splitSections,
  type DescriptionSection,
} from "./description-sections";

// Description poprawiony ręcznie + nowa wersja od modelu: scalanie sekcja po sekcji (prośba
// autora 2026-11-22). Porównanie trzech wersji: bieżąca (użytkownika), ostatnia od modelu
// (`base`) i nowa od modelu. Czyste funkcje (klient i serwer).

export interface PendingSection {
  /** Klucz sekcji (`sectionKey` nagłówka; "" = tekst przed pierwszą sekcją). */
  key: string;
  title: string;
  /** Proponowana treść sekcji razem z linią nagłówka. */
  text: string;
}

const keyOf = (s: DescriptionSection) => (s.title === null ? "" : sectionKey(s.title));

function sectionsOf(text: string | null): DescriptionSection[] {
  return text?.trim() ? splitSections(text) : [];
}

export interface MergeResult {
  description: string;
  /** Sekcje, które użytkownik poprawił, a model zmienił: do decyzji użytkownika. */
  conflicts: PendingSection[];
  /** Klucze sekcji z nowej wersji modelu (stare propozycje dla nich są nieaktualne). */
  touched: string[];
}

/**
 * - sekcji nie ma u użytkownika (pusta) -> wpisana od razu, w kolejności modelu;
 * - użytkownik jej nie zmieniał (tekst = ostatnia wersja modelu) -> podmieniona od razu;
 * - użytkownik ją poprawił, a model zmienił -> konflikt (propozycja przy tej sekcji);
 * - model ją pominął (montaż końcowy), a użytkownik jej nie zmieniał -> usunięta.
 * Bez `base` (starszy szkic) każda różna sekcja użytkownika jest konfliktem.
 */
export function mergeModelDescription(
  current: string,
  base: string | null,
  incoming: string,
): MergeResult {
  const result = sectionsOf(current);
  const baseText = new Map(sectionsOf(base).map((s) => [keyOf(s), s.text]));
  const incomingSections = sectionsOf(incoming);
  const incomingKeys = new Set(incomingSections.map(keyOf));
  const typicalGap = result.find((s) => s.title !== null)?.gap ?? 1;
  const conflicts: PendingSection[] = [];
  const touched: string[] = [];
  const indexOf = (key: string) => result.findIndex((s) => keyOf(s) === key);

  // Sekcje pominięte przez model (pełny Description bez nich), nietknięte przez użytkownika.
  for (const section of [...result]) {
    const key = keyOf(section);
    if (incomingKeys.has(key) || !baseText.has(key)) continue;
    if (baseText.get(key) === section.text) result.splice(result.indexOf(section), 1);
  }

  let anchor = -1; // pozycja w `result` ostatniej sekcji modelu (wstawianie za nią)
  for (const section of incomingSections) {
    const key = keyOf(section);
    if (key === "" && !section.text.trim()) continue;
    touched.push(key);
    const index = indexOf(key);
    if (index < 0) {
      // Użytkownik usunął sekcję, którą model miał wcześniej: nie wracamy z nią bez pytania.
      if (baseText.has(key)) {
        if (baseText.get(key) !== section.text) {
          conflicts.push({ key, title: section.title ?? "", text: section.text });
        }
        continue;
      }
      const at = anchor + 1;
      const previous = result[at - 1];
      if (previous) result[at - 1] = { ...previous, gap: Math.max(previous.gap, typicalGap) };
      result.splice(at, 0, { ...section, gap: at < result.length ? typicalGap : 0 });
      anchor = at;
      continue;
    }
    anchor = Math.max(anchor, index);
    const mine = result[index]!;
    if (mine.text === section.text) continue;
    if (baseText.get(key) === mine.text) {
      result[index] = { ...mine, text: section.text };
    } else {
      conflicts.push({ key, title: section.title ?? "", text: section.text });
    }
  }
  return { description: joinSections(result), conflicts, touched };
}

/** Przyjęcie propozycji modelu dla jednej sekcji (podmiana albo dopisanie na końcu). */
export function applyPendingSection(description: string, pending: PendingSection): string {
  const sections = sectionsOf(description);
  const index = sections.findIndex((s) => keyOf(s) === pending.key);
  if (index >= 0) {
    sections[index] = { ...sections[index]!, text: pending.text };
    return joinSections(sections);
  }
  if (sections.length === 0) return pending.text;
  const gap = sections.find((s) => s.title !== null)?.gap ?? 1;
  const last = sections.at(-1)!;
  sections[sections.length - 1] = { ...last, gap: Math.max(last.gap, gap) };
  sections.push({ title: pending.title || null, text: pending.text, gap: 0 });
  return joinSections(sections);
}
