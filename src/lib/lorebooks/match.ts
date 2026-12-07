import type { EntryFields } from "@/lib/lorebooks/schema";

// Test kluczy (D8b, K6): które wpisy lorebooka SillyTavern włączyłby dla wklejonej wiadomości.
// Odtwarza `WorldInfoBuffer.matchKeys` i logikę kluczy drugorzędnych z `public/scripts/world-info.js`
// (gałąź release, sprawdzone 2026-12-07), łącznie z ich osobliwościami:
// - wielkość liter: `toLowerCase()` tekstu i klucza (domyślnie bez rozróżniania),
// - całe słowa: domyślnie WYŁĄCZONE w ST; granica słowa to `\W` bez flagi `u`, więc polskie litery
//   (ą, ł, ś...) liczą się jako granica, a klucz z kilku słów dopasowuje się zawsze jak podciąg,
// - klucz `/wzorzec/flagi` = wyrażenie regularne na oryginalnym tekście (bez zmiany wielkości liter).
// Bez prawdopodobieństwa, rekurencji, grup i budżetu: to podgląd dopasowania, nie symulacja promptu.
// Bez importów serwerowych: używane w edytorze.

export const ST_MATCH_DEFAULTS = { caseSensitive: false, matchWholeWords: false } as const;

export type MatchOptions = {
  /** Globalne ustawienie ST „Match whole words” (wpis z `matchWholeWords: null` dziedziczy). */
  matchWholeWords?: boolean;
  /** Globalne ustawienie ST „Case-sensitive keys”. */
  caseSensitive?: boolean;
  /** Podstawienie makr w kluczach, jak `substituteParams` w ST. Bez wartości makro zostaje. */
  macros?: { char?: string; user?: string };
};

export type MatchableEntry = Pick<
  EntryFields,
  | "keys"
  | "secondaryKeys"
  | "selective"
  | "selectiveLogic"
  | "constant"
  | "enabled"
  | "matchWholeWords"
> & {
  /** `caseSensitive` z pól ST wpisu (`stExtra`), null = ustawienie globalne. */
  caseSensitive?: boolean | null;
};

export type EntryMatch = {
  index: number;
  activated: boolean;
  /** Dlaczego włączony / wyłączony. */
  reason: "constant" | "keys" | "disabled" | "no_primary" | "secondary_logic";
  matchedKeys: string[];
  matchedSecondaryKeys: string[];
};

/** Klucz `/wzorzec/flagi` jak `parseRegexFromString` w ST; zwykły tekst albo błędny wzorzec = null. */
export function parseRegexKey(key: string): RegExp | null {
  const match = /^\/([\w\W]+?)\/([gimsuy]*)$/.exec(key);
  if (!match) return null;
  const [, pattern = "", flags = ""] = match;
  // ST odrzuca wzorzec z nieescapowanym ukośnikiem.
  if (/(^|[^\\])\//.test(pattern)) return null;
  try {
    return new RegExp(pattern.replace("\\/", "/"), flags);
  } catch {
    return null;
  }
}

/** Czy klucz wygląda na wyrażenie regularne (nawet błędne). */
export function looksLikeRegexKey(key: string): boolean {
  return /^\/.+\/[a-z]*$/.test(key);
}

function escapeRegex(text: string): string {
  return text.replace(/[/\-\\^$*+?.()|[\]{}]/g, "\\$&");
}

function substituteMacros(key: string, macros: MatchOptions["macros"]): string {
  let result = key;
  if (macros?.char !== undefined) result = result.replace(/\{\{char\}\}/gi, macros.char);
  if (macros?.user !== undefined) result = result.replace(/\{\{user\}\}/gi, macros.user);
  return result;
}

/** Jeden klucz względem tekstu, regułami ST. */
export function keyMatches(
  text: string,
  key: string,
  entry: Pick<MatchableEntry, "matchWholeWords" | "caseSensitive">,
  options: MatchOptions = {},
): boolean {
  const needle = substituteMacros(key, options.macros).trim();
  if (!needle) return false;
  const regex = parseRegexKey(needle);
  if (regex) {
    regex.lastIndex = 0;
    return regex.test(text);
  }
  const caseSensitive =
    entry.caseSensitive ?? options.caseSensitive ?? ST_MATCH_DEFAULTS.caseSensitive;
  const haystack = caseSensitive ? text : text.toLowerCase();
  const transformed = caseSensitive ? needle : needle.toLowerCase();
  const wholeWords =
    entry.matchWholeWords ?? options.matchWholeWords ?? ST_MATCH_DEFAULTS.matchWholeWords;
  if (!wholeWords || transformed.split(/\s+/).length > 1) return haystack.includes(transformed);
  // Jak w ST: `\W` bez flagi `u` (litery spoza ASCII są granicą słowa).
  return new RegExp(`(?:^|\\W)(${escapeRegex(transformed)})(?:$|\\W)`).test(haystack);
}

/** Dopasowanie wszystkich wpisów (kolejność wyniku = kolejność wejścia). */
export function matchEntries(
  text: string,
  entries: readonly MatchableEntry[],
  options: MatchOptions = {},
): EntryMatch[] {
  return entries.map((entry, index) => matchEntry(text, entry, index, options));
}

function matchEntry(
  text: string,
  entry: MatchableEntry,
  index: number,
  options: MatchOptions,
): EntryMatch {
  const base = { index, matchedKeys: [] as string[], matchedSecondaryKeys: [] as string[] };
  if (!entry.enabled) return { ...base, activated: false, reason: "disabled" };
  const matchedKeys = entry.keys.filter((k) => keyMatches(text, k, entry, options));
  if (entry.constant) return { ...base, matchedKeys, activated: true, reason: "constant" };
  if (matchedKeys.length === 0) return { ...base, activated: false, reason: "no_primary" };

  const secondary = entry.selective ? entry.secondaryKeys : [];
  if (secondary.length === 0) return { ...base, matchedKeys, activated: true, reason: "keys" };

  const matchedSecondaryKeys = secondary.filter((k) => keyMatches(text, k, entry, options));
  const any = matchedSecondaryKeys.length > 0;
  const all = matchedSecondaryKeys.length === secondary.length;
  const activated = secondaryLogicPasses(entry.selectiveLogic, any, all);
  return {
    index,
    matchedKeys,
    matchedSecondaryKeys,
    activated,
    reason: activated ? "keys" : "secondary_logic",
  };
}

/** 0 AND ANY, 1 NOT ALL, 2 NOT ANY, 3 AND ALL (jak `world_info_logic`). */
function secondaryLogicPasses(logic: number, any: boolean, all: boolean): boolean {
  switch (logic) {
    case 1:
      return !all;
    case 2:
      return !any;
    case 3:
      return all;
    default:
      return any;
  }
}
