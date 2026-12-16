import { LOREBOOK_SOFT, type EntryFields } from "@/lib/lorebooks/schema";
import { looksLikeRegexKey, parseRegexKey } from "@/lib/lorebooks/match";

// Przegląd lorebooka (D8b, K6): ostrzeżenia z „popraw”, bez automatycznych napraw. Działa też dla
// lorebooków importowanych. Kody tłumaczone w UI (next-intl), parametry jako wartości.
// Bez importów serwerowych: używane w edytorze.

export type LintCode =
  | "no_keys"
  | "empty_content"
  | "short_key"
  | "common_key"
  | "card_name_key"
  | "article_key"
  | "invalid_regex"
  | "few_keys"
  | "many_keys"
  | "duplicate_key"
  | "author_note_position"
  | "entry_too_long"
  | "dialogue_entry"
  | "inflection_whole_words"
  | "too_many_constant"
  | "duplicate_style";

export type LintIssue = {
  code: LintCode;
  /** Indeks wpisu; brak = uwaga o całym lorebooku. */
  entry?: number;
  /** Klucz, którego dotyczy uwaga. */
  key?: string;
  params?: Record<string, string | number>;
};

export type LintOptions = {
  /** Nazwa podpiętej karty: jako klucz nic nie daje (karta i tak jest w kontekście). */
  cardName?: string;
  /** Lorebook karty świata: dialogi `{{user}}:` / `{{char}}:` mylą narratora. */
  worldCard?: boolean;
  /**
   * Treść nie po angielsku (D8d1): klucze z formami odmiany i `match_whole_words: false`.
   * Bez wartości: wykrywane po znakach diakrytycznych w kluczach i treści.
   */
  nonEnglish?: boolean;
  /** Liczba tokenów treści wpisu (tokenizer Lemonade); bez niej szacunek. */
  countTokens?: (text: string) => number;
};

export const MIN_KEY_LENGTH = 3;

/**
 * Słowa, które w roleplayu padają ciągle i włączałyby wpis przy co drugiej wiadomości.
 * Porównanie bez rozróżniania wielkości liter, na całym kluczu.
 */
// prettier-ignore
export const COMMON_KEYS: ReadonlySet<string> = new Set([
  // en
  "the", "a", "an", "he", "she", "it", "they", "you", "i", "me", "we", "him", "her", "his",
  "man", "woman", "people", "person", "city", "town", "village", "king", "queen", "god",
  "sword", "magic", "war", "love", "house", "home", "room", "door", "world", "time", "day",
  "night", "fire", "water", "blood", "eyes", "hand", "head", "guard", "soldier", "money",
  // pl
  "on", "ona", "ono", "oni", "one", "ty", "ja", "my", "wy", "jego", "jej", "się", "nie", "tak",
  "człowiek", "ludzie", "mężczyzna", "kobieta", "miasto", "wioska", "wieś", "król", "królowa",
  "bóg", "miecz", "magia", "wojna", "miłość", "dom", "pokój", "drzwi", "świat", "czas", "dzień",
  "noc", "ogień", "woda", "krew", "oczy", "ręka", "głowa", "straż", "strażnik", "żołnierz",
  "pieniądze",
]);

const POLISH_LETTERS = /[ąćęłńóśźż]/i;
const DIALOGUE_LINE = /^\s*\{\{(user|char)\}\}\s*:/im;
const ARTICLE = /^(the|a|an)\s+\S/i;

/** Szacunek bez tokenizera: ~3 znaki na token (ostrożnie dla polskiego). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

export function lintLorebook(
  entries: readonly EntryFields[],
  options: LintOptions = {},
): LintIssue[] {
  const issues: LintIssue[] = [];
  const count = options.countTokens ?? estimateTokens;
  const cardName = options.cardName?.trim().toLowerCase();
  const nonEnglish =
    options.nonEnglish ??
    entries.some(
      (e) => POLISH_LETTERS.test(e.content) || e.keys.some((k) => POLISH_LETTERS.test(k)),
    );

  // Klucz -> wpisy, w których występuje (tylko włączone, bez regexów).
  const keyOwners = new Map<string, number[]>();

  entries.forEach((entry, index) => {
    if (!entry.enabled) return;
    const push = (code: LintCode, extra: Omit<LintIssue, "code" | "entry"> = {}) =>
      issues.push({ code, entry: index, ...extra });

    if (!entry.content.trim()) push("empty_content");
    if (!entry.constant && entry.keys.length === 0) push("no_keys");

    for (const key of entry.keys) {
      const trimmed = key.trim();
      if (looksLikeRegexKey(trimmed)) {
        if (!parseRegexKey(trimmed)) push("invalid_regex", { key });
        continue;
      }
      const lower = trimmed.toLowerCase();
      const owners = keyOwners.get(lower) ?? [];
      if (!owners.includes(index)) keyOwners.set(lower, [...owners, index]);

      if (cardName && lower === cardName) push("card_name_key", { key });
      else if (COMMON_KEYS.has(lower)) push("common_key", { key });
      else if ([...lower].length < MIN_KEY_LENGTH) push("short_key", { key });
      if (ARTICLE.test(trimmed)) push("article_key", { key });
    }

    if (!entry.constant && entry.keys.length > 0) {
      if (entry.keys.length < LOREBOOK_SOFT.keys.min)
        push("few_keys", { params: { min: LOREBOOK_SOFT.keys.min } });
      else if (entry.keys.length > LOREBOOK_SOFT.keys.max)
        push("many_keys", { params: { max: LOREBOOK_SOFT.keys.max } });
    }

    if (entry.position === 2 || entry.position === 3) push("author_note_position");

    const tokens = count(entry.content);
    const warnAt =
      entry.category === "style" ? LOREBOOK_SOFT.styleTokens.warn : LOREBOOK_SOFT.entryTokens.warn;
    if (tokens > warnAt) push("entry_too_long", { params: { tokens, max: warnAt } });

    if (options.worldCard && DIALOGUE_LINE.test(entry.content)) push("dialogue_entry");

    if (nonEnglish && !entry.constant && entry.keys.length > 0 && entry.matchWholeWords !== false)
      push("inflection_whole_words");
  });

  for (const [key, owners] of keyOwners) {
    if (owners.length < 2) continue;
    for (const index of owners) {
      const others = owners.filter((o) => o !== index);
      issues.push({
        code: "duplicate_key",
        entry: index,
        key: entries[index]!.keys.find((k) => k.trim().toLowerCase() === key) ?? key,
        params: { entries: others.map((o) => entries[o]!.name || `#${o + 1}`).join(", ") },
      });
    }
  }

  // Styl pisania jest jeden na lorebook; drugi włączony = ostrzeżenie przy każdym z nich.
  const styles = entries.flatMap((e, i) => (e.enabled && e.category === "style" ? [i] : []));
  if (styles.length > 1)
    for (const index of styles)
      issues.push({ code: "duplicate_style", entry: index, params: { count: styles.length } });

  // Wpis stylu (zawsze w kontekście z założenia) nie wlicza się do limitu wpisów stałych.
  const constants = entries.filter((e) => e.enabled && e.constant && e.category !== "style").length;
  if (constants > LOREBOOK_SOFT.constantEntries)
    issues.push({
      code: "too_many_constant",
      params: { count: constants, max: LOREBOOK_SOFT.constantEntries },
    });

  return issues.sort((a, b) => (a.entry ?? -1) - (b.entry ?? -1));
}
