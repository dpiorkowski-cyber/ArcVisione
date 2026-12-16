import type { CharacterBookEntryV2, CharacterBookV2 } from "@/lib/cards/export";
import {
  defaultStickyFor,
  emptyEntry,
  LOREBOOK_LIMITS,
  parseEntryCategory,
  type EntryCategory,
  type EntryFields,
} from "./schema";

// Konwersja lorebooków SillyTavern <-> model ArcVisione (docs/OPEN-WORLD.md, sekcja
// „Mapowanie ST <-> character_book”). Dwa formaty ST:
// - plik World Info (`{ entries: { "<uid>": { key, keysecondary, comment, disable, order, ... } } }`,
//   pola camelCase, opcjonalnie `originalData` = character_book, z którego ST zrobił plik),
// - `character_book` w karcie V2 (`entries[]` ze standardowymi polami + klucze ST w `extensions`
//   w snake_case).
// Pola ST spoza naszego modelu trafiają do `stExtra` (camelCase; nieznane klucze z `extensions`
// w `stExtra.extensions`) i wracają przy eksporcie (spec V2: nie niszczyć nieznanych pól).

/** Wpis gotowy do zapisu w bazie. */
export interface ImportedEntry {
  fields: EntryFields;
  stExtra: Record<string, unknown>;
}

export interface ImportedLorebook {
  name: string;
  description: string;
  entries: ImportedEntry[];
  /** Wpisy pominięte (puste albo ponad limit). */
  skipped: number;
}

/** Wpis do eksportu (z bazy albo ze szkicu kreatora). */
export interface ExportableEntry extends EntryFields {
  stExtra?: Record<string, unknown>;
}

/** Nasza kategoria w `extensions` wpisu (przestrzeń nazw jak w specu V2: „aplikacja/klucz”). */
export const CATEGORY_KEY = "arcvisione/category";

/** Pola ST mapowane 1:1 między plikiem World Info (camelCase) a `extensions` karty (snake_case). */
const KNOWN_ST_FIELDS: readonly (readonly [camel: string, snake: string])[] = [
  ["excludeRecursion", "exclude_recursion"],
  ["preventRecursion", "prevent_recursion"],
  ["delayUntilRecursion", "delay_until_recursion"],
  ["probability", "probability"],
  ["useProbability", "useProbability"],
  ["depth", "depth"],
  ["outletName", "outlet_name"],
  ["group", "group"],
  ["groupOverride", "group_override"],
  ["groupWeight", "group_weight"],
  ["scanDepth", "scan_depth"],
  ["caseSensitive", "case_sensitive"],
  ["useGroupScoring", "use_group_scoring"],
  ["automationId", "automation_id"],
  ["role", "role"],
  ["vectorized", "vectorized"],
  ["cooldown", "cooldown"],
  ["delay", "delay"],
  ["triggers", "triggers"],
  ["ignoreBudget", "ignore_budget"],
  ["matchPersonaDescription", "match_persona_description"],
  ["matchCharacterDescription", "match_character_description"],
  ["matchCharacterPersonality", "match_character_personality"],
  ["matchCharacterDepthPrompt", "match_character_depth_prompt"],
  ["matchScenario", "match_scenario"],
  ["matchCreatorNotes", "match_creator_notes"],
];

/** Pola pliku World Info obsługiwane przez nasz model (nie trafiają do `stExtra`). */
const WI_MODEL_FIELDS = new Set([
  "uid",
  "displayIndex",
  "key",
  "keysecondary",
  "comment",
  "content",
  "constant",
  "selective",
  "selectiveLogic",
  "order",
  "position",
  "disable",
  "sticky",
  "matchWholeWords",
  "extensions",
]);

/** Snake_case w `extensions` karty obsługiwane przez model albo mapowane (nie do `stExtra.extensions`). */
const CARD_EXT_MODEL_FIELDS = new Set([
  "position",
  "display_index",
  "selectiveLogic",
  "sticky",
  "match_whole_words",
  CATEGORY_KEY,
  ...KNOWN_ST_FIELDS.map(([, snake]) => snake),
]);

/** Domyślne pola wpisu w pliku World Info (jak nowy wpis w ST). */
const WI_DEFAULTS: Record<string, unknown> = {
  addMemo: true,
  excludeRecursion: false,
  preventRecursion: false,
  delayUntilRecursion: false,
  probability: 100,
  useProbability: true,
  depth: 4,
  outletName: "",
  group: "",
  groupOverride: false,
  groupWeight: 100,
  scanDepth: null,
  caseSensitive: null,
  useGroupScoring: null,
  automationId: "",
  role: null,
  vectorized: false,
  cooldown: null,
  delay: null,
  triggers: [],
  ignoreBudget: false,
};

type Obj = Record<string, unknown>;

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function int(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

function keyList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const key = item.trim().slice(0, LOREBOOK_LIMITS.key);
    if (key) seen.add(key);
    if (seen.size >= LOREBOOK_LIMITS.keys) break;
  }
  return [...seen];
}

function stickyOf(value: unknown): number | null {
  const n = int(value, 0, 0, 1000);
  return n > 0 ? n : null;
}

function nullableBool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

/** Pola wspólne po odczycie (przycięte do limitów). */
function buildFields(input: {
  name: string;
  category: EntryCategory;
  keys: string[];
  secondaryKeys: string[];
  selective: boolean;
  selectiveLogic: number;
  content: string;
  constant: boolean;
  enabled: boolean;
  position: number;
  insertionOrder: number;
  sticky: number | null;
  matchWholeWords: boolean | null;
}): EntryFields {
  return {
    ...input,
    name: input.name.trim().slice(0, LOREBOOK_LIMITS.entryName),
    content: input.content.slice(0, LOREBOOK_LIMITS.content),
  };
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/** Wpis pliku World Info (camelCase). `names` = nazwy z `originalData` po uid. */
function entryFromWorldInfo(raw: Obj, names: Map<number, string>): ImportedEntry {
  const uid = int(raw.uid, -1, -1, Number.MAX_SAFE_INTEGER);
  const ext = isObj(raw.extensions) ? raw.extensions : {};
  const fields = buildFields({
    name: str(raw.comment) || names.get(uid) || "",
    category: parseEntryCategory(str(ext[CATEGORY_KEY])),
    keys: keyList(raw.key),
    secondaryKeys: keyList(raw.keysecondary),
    selective: bool(raw.selective, false),
    selectiveLogic: int(raw.selectiveLogic, 0, 0, 3),
    content: str(raw.content),
    constant: bool(raw.constant, false),
    enabled: !bool(raw.disable, false),
    position: int(raw.position, 0, 0, 7),
    insertionOrder: int(raw.order, 100, -10_000, 10_000),
    sticky: stickyOf(raw.sticky),
    matchWholeWords: nullableBool(raw.matchWholeWords),
  });
  const stExtra: Obj = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!WI_MODEL_FIELDS.has(k)) stExtra[k] = v;
  }
  const extRest = Object.fromEntries(Object.entries(ext).filter(([k]) => k !== CATEGORY_KEY));
  if (Object.keys(extRest).length) stExtra.extensions = extRest;
  return { fields, stExtra };
}

/** Wpis `character_book` (V2 + klucze ST w `extensions`). */
function entryFromCharacterBook(raw: Obj): ImportedEntry {
  const ext = isObj(raw.extensions) ? raw.extensions : {};
  const position =
    ext.position !== undefined && ext.position !== null
      ? int(ext.position, 0, 0, 7)
      : raw.position === "before_char"
        ? 0
        : 1;
  const fields = buildFields({
    // ST czyta tytuł z `comment`; `name` to pole specu (nasz eksport pisze oba).
    name: str(raw.comment) || str(raw.name),
    category: parseEntryCategory(str(ext[CATEGORY_KEY])),
    keys: keyList(raw.keys),
    secondaryKeys: keyList(raw.secondary_keys),
    selective: bool(raw.selective, false),
    selectiveLogic: int(ext.selectiveLogic, 0, 0, 3),
    content: str(raw.content),
    constant: bool(raw.constant, false),
    // Spec wymaga `enabled`; brak traktujemy jako włączony (ST zaimportowałby wyłączony).
    enabled: bool(raw.enabled, true),
    position,
    insertionOrder: int(raw.insertion_order, 100, -10_000, 10_000),
    sticky: stickyOf(ext.sticky),
    matchWholeWords: nullableBool(ext.match_whole_words),
  });
  const stExtra: Obj = {};
  for (const [camel, snake] of KNOWN_ST_FIELDS) {
    if (ext[snake] !== undefined) stExtra[camel] = ext[snake];
  }
  if (stExtra.caseSensitive === undefined && typeof raw.case_sensitive === "boolean") {
    stExtra.caseSensitive = raw.case_sensitive;
  }
  const extRest = Object.fromEntries(
    Object.entries(ext).filter(([k]) => !CARD_EXT_MODEL_FIELDS.has(k)),
  );
  if (Object.keys(extRest).length) stExtra.extensions = extRest;
  return { fields, stExtra };
}

function finish(name: string, description: string, all: ImportedEntry[]): ImportedLorebook {
  const useful = all.filter((e) => e.fields.content.trim() || e.fields.keys.length);
  const entries = useful.slice(0, LOREBOOK_LIMITS.entries);
  return {
    name: name.trim().slice(0, LOREBOOK_LIMITS.name),
    description: description.slice(0, LOREBOOK_LIMITS.description),
    entries,
    skipped: all.length - entries.length,
  };
}

/** `character_book` z karty (V2/V3). Null, gdy to nie lorebook. */
export function parseCharacterBook(book: unknown): ImportedLorebook | null {
  if (!isObj(book) || !Array.isArray(book.entries)) return null;
  const entries = book.entries.filter(isObj).map(entryFromCharacterBook);
  return finish(str(book.name), str(book.description), entries);
}

/**
 * Plik lorebooka: World Info ST (obiekt `entries`) albo sam `character_book` (tablica `entries`).
 * Null, gdy format nieznany.
 */
export function parseLorebookFile(json: unknown): ImportedLorebook | null {
  if (!isObj(json)) return null;
  if (Array.isArray(json.entries)) return parseCharacterBook(json);
  if (!isObj(json.entries)) return null;
  const original = isObj(json.originalData) ? json.originalData : null;
  const names = new Map<number, string>();
  if (original && Array.isArray(original.entries)) {
    original.entries.filter(isObj).forEach((e, i) => {
      const n = str(e.comment) || str(e.name);
      if (n) names.set(int(e.id, i, 0, Number.MAX_SAFE_INTEGER), n);
    });
  }
  const raws = Object.values(json.entries).filter(isObj);
  raws.sort(
    (a, b) =>
      int(a.displayIndex, int(a.uid, 0, 0, 1e9), 0, 1e9) -
      int(b.displayIndex, int(b.uid, 0, 0, 1e9), 0, 1e9),
  );
  const entries = raws.map((raw) => entryFromWorldInfo(raw, names));
  return finish(
    str(json.name) || str(original?.name),
    str(json.description) || str(original?.description),
    entries,
  );
}

// ---------------------------------------------------------------------------
// Eksport
// ---------------------------------------------------------------------------

function extensionsOf(entry: ExportableEntry): Obj {
  const extra = entry.stExtra ?? {};
  return isObj(extra.extensions) ? { ...extra.extensions } : {};
}

/** `character_book` do karty V2 (tytuł w `name` i `comment`, zawsze `enabled`). */
export function toCharacterBook(
  meta: { name: string; description: string },
  entries: readonly ExportableEntry[],
): CharacterBookV2 {
  return {
    name: meta.name,
    description: meta.description,
    extensions: {},
    entries: entries.map((entry, id): CharacterBookEntryV2 => {
      const extra = entry.stExtra ?? {};
      const known: Obj = {};
      for (const [camel, snake] of KNOWN_ST_FIELDS) {
        known[snake] = extra[camel] !== undefined ? extra[camel] : (WI_DEFAULTS[camel] ?? null);
      }
      return {
        id,
        keys: entry.keys,
        secondary_keys: entry.secondaryKeys,
        name: entry.name,
        comment: entry.name,
        content: entry.content,
        constant: entry.constant,
        selective: entry.selective,
        insertion_order: entry.insertionOrder,
        enabled: entry.enabled,
        position: entry.position === 0 ? "before_char" : "after_char",
        extensions: {
          ...extensionsOf(entry),
          ...known,
          position: entry.position,
          display_index: id,
          selectiveLogic: entry.selectiveLogic,
          sticky: entry.sticky,
          match_whole_words: entry.matchWholeWords,
          [CATEGORY_KEY]: entry.category,
        },
      };
    }),
  };
}

/** Plik World Info ST (do importu w ST: World Info -> Import). */
export function toWorldInfoFile(entries: readonly ExportableEntry[]): {
  entries: Record<string, Obj>;
} {
  const out: Record<string, Obj> = {};
  entries.forEach((entry, uid) => {
    const { extensions: _ext, ...extra } = entry.stExtra ?? {};
    void _ext;
    out[String(uid)] = {
      ...WI_DEFAULTS,
      ...extra,
      uid,
      displayIndex: uid,
      key: entry.keys,
      keysecondary: entry.secondaryKeys,
      comment: entry.name,
      content: entry.content,
      constant: entry.constant,
      selective: entry.selective,
      selectiveLogic: entry.selectiveLogic,
      order: entry.insertionOrder,
      position: entry.position,
      disable: !entry.enabled,
      sticky: entry.sticky,
      matchWholeWords: entry.matchWholeWords,
      extensions: { ...extensionsOf(entry), [CATEGORY_KEY]: entry.category },
    };
  });
  return { entries: out };
}

/** Nowy wpis z domyślnym sticky dla kategorii (kreator, generatory). */
export function newEntry(category: EntryCategory, patch: Partial<EntryFields>): EntryFields {
  return { ...emptyEntry(category), sticky: defaultStickyFor(category), ...patch };
}
