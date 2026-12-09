import {
  LOREBOOK_LIMITS,
  STYLE_ENTRY_POSITION,
  defaultStickyFor,
  emptyEntry,
  type EntryCategory,
  type EntryFields,
} from "./schema";

// Bloki kreatora świata (recipe `sillytavern-world-card-builder.yaml`, D9): wpisy lorebooka,
// narrator (`system_prompt`, PHI) i warianty startu. Etykieta w linii nad blokiem ```text albo
// (gdy model ją tam wpisze) w pierwszej linii bloku. Czyste funkcje (klient i serwer).

export type WorldBlockKind = "entry" | "systemPrompt" | "postHistory" | "greeting";

export interface WorldBlockLabel {
  kind: WorldBlockKind;
  /** Nazwa wpisu albo opis roli wariantu startu. */
  title: string;
}

/** Wpis od modelu: pola wpisu + znacznik „do sprawdzenia” (tryb Fanowski). */
export interface ParsedEntry {
  fields: EntryFields;
  uncertain: boolean;
}

/** Parametry nowych wpisów z kreatora: po opisie postaci, bez całych słów (D8d1). */
export const WORLD_ENTRY_POSITION = 1;

/**
 * Ustawienia nowego wpisu kreatora / generatora wg kategorii. Styl pisania: zawsze w kontekście,
 * @D głębokość 4 (blisko ostatnich wiadomości = najsilniej wpływa na prozę), bez kluczy i sticky.
 */
export function worldEntryDefaults(
  category: EntryCategory,
): Pick<EntryFields, "constant" | "position" | "sticky" | "matchWholeWords"> {
  return category === "style"
    ? { constant: true, position: STYLE_ENTRY_POSITION, sticky: null, matchWholeWords: false }
    : {
        constant: false,
        position: WORLD_ENTRY_POSITION,
        sticky: defaultStickyFor(category),
        matchWholeWords: false,
      };
}

function plain(line: string): string {
  return line
    .replace(/\*\*|__|`/g, "")
    .replace(/^#+\s*/, "")
    .replace(/^[-*>]\s+/, "")
    .replace(/^\[(.+)\]$/, "$1")
    .trim();
}

const ENTRY_LABEL =
  /^(?:lorebook\s+entry|world\s+info\s+entry|entry|wpis(?:\s+lorebooka)?)\s*(?:\d+\s*)?[:\-–—]\s*(.+?)\s*:?$/i;
// „System Prompt: {{original}}” - makro w linii etykiety (test na Lemonade 2026-12-08);
// withOriginal i tak dopisuje je na początku treści.
const ORIGINAL_TAIL = String.raw`\s*(?::\s*\{\{original\}\}\s*|:)?$`;
const SYSTEM_LABEL = new RegExp(
  String.raw`^(?:system\s*prompt|narrator(?:\s+instructions)?|main\s+prompt)${ORIGINAL_TAIL}`,
  "i",
);
const POST_HISTORY_LABEL = new RegExp(
  String.raw`^(?:post[-\s]?history(?:\s+instructions?)?|phi|jailbreak)${ORIGINAL_TAIL}`,
  "i",
);
/** Pola karty poza światem (etykieta wpisu z taką nazwą = pomyłka modelu). */
const CARD_FIELD =
  /^(?:first\s+message|description|image\s+prompt|user\s+persona|persona|tags|pierwsza\s+wiadomo\w*|opis(?:\s+świata)?)$/i;
/** Notka z historii (`compactReply`) przepisana przez model jako etykieta: liczy się nazwa. */
const APPLIED_NOTE_TAIL = /\s*[:\-–—]\s*applied to the card\b.*$/i;
/** W notce także bez dwukropka po „Lorebook entry” (test na Lemonade 2026-12-08). */
const NOTE_ENTRY_LABEL = /^(?:lorebook\s+entry|wpis\s+lorebooka)\s+(.+?)$/i;
const GREETING_LABEL =
  /^(?:alternate\s+greeting|alternative\s+greeting|alt\.?\s+greeting|wariant\s+startu|alternatywne\s+powitanie)\s*(?:\d+)?\s*(?:[:\-–—]\s*(.*?))?\s*:?$/i;

/** Rodzaj bloku świata z etykiety; inny blok = null. */
export function worldBlockLabel(label: string): WorldBlockLabel | null {
  const raw = plain(label);
  const note = APPLIED_NOTE_TAIL.test(raw);
  // Notka bywa w wariantach „[Lorebook entry X: applied…]” i „[[Lorebook entry X]: applied…]”.
  const text = note ? plain(raw.replace(APPLIED_NOTE_TAIL, "")) : raw;
  if (!text || text.length > 160) return null;
  const entry = ENTRY_LABEL.exec(text) ?? (note ? NOTE_ENTRY_LABEL.exec(text) : null);
  if (entry) {
    const title = plain(entry[1]!).replace(/^["„“]|["”]$/g, "");
    // „Lorebook entry: First Message” (test na Lemonade 2026-12-08): blok karty, nie wpis.
    if (CARD_FIELD.test(title)) return null;
    return { kind: "entry", title };
  }
  if (SYSTEM_LABEL.test(text)) return { kind: "systemPrompt", title: "" };
  if (POST_HISTORY_LABEL.test(text)) return { kind: "postHistory", title: "" };
  const greeting = GREETING_LABEL.exec(text);
  if (greeting) return { kind: "greeting", title: plain(greeting[1] ?? "") };
  return null;
}

const CATEGORY_WORDS: [RegExp, EntryCategory][] = [
  [/^(?:faction|frakcj|organi[sz]ation|organizacj|guild|gildi|power|ugrupowani)/i, "faction"],
  [/^(?:location|place|miejsc|lokacj|region|city|miasto)/i, "location"],
  [/^(?:npc|character|posta[cć]|person|bohater)/i, "npc"],
  [/^(?:rule|zasad|law|prawo|magic|magia|mechanic)/i, "rule"],
  [/^(?:rumou?r|plotk|hook|zaczepk|quest|legend)/i, "rumor"],
  [/^(?:style|styl|writing|prose|proza|narration style|tone)/i, "style"],
];

export function entryCategoryOf(text: string): EntryCategory {
  const word = plain(text).toLowerCase();
  return CATEGORY_WORDS.find(([re]) => re.test(word))?.[1] ?? "other";
}

/**
 * Etykiety linii z `# ENTRY TEMPLATES` w recipe świata (po angielsku i polsku). Etykieta wspólna
 * dla kilku kategorii (np. Wygląd, Cel, Hook) liczy się ułamkowo.
 */
const TEMPLATE_LABELS: [EntryCategory, RegExp[]][] = [
  [
    "faction",
    [
      /^(?:goal|cel)$/,
      /^(?:methods|metody)/,
      /^(?:members|leaders|członkowie|przywódc)/,
      /^(?:relations|relacje|stosunki)/,
      /^(?:reputation|reputacja|opinia)/,
    ],
  ],
  [
    "location",
    [
      /^(?:look|wygląd)/,
      /^(?:who is there|who's there|kto tam (?:jest|bywa))/,
      /^(?:dangers|zagrożenia|niebezpieczeństwa)/,
      /^(?:hooks?|haki|haczyk)/,
    ],
  ],
  [
    "npc",
    [
      /^(?:role|rola)$/,
      /^(?:appearance|wygląd)/,
      /^(?:personality|osobowość|charakter)$/,
      /^(?:goal|cel)$/,
      /^(?:knows|hides|wiadomo|wie|ukrywa)/,
      /^(?:with strangers|z nieznajomymi|wobec obcych)/,
      /^(?:speech|mowa|sposób mówienia)/,
    ],
  ],
  [
    "rule",
    [
      /^(?:how it works|jak to działa|działanie)/,
      /^(?:limits|ograniczenia|koszty)/,
      /^(?:consequences|konsekwencje|skutki)/,
      /^(?:in play|w grze)/,
    ],
  ],
  [
    "rumor",
    [
      /^(?:what people say|co mówią|co się mówi|plotka)/,
      /^(?:the truth|truth|prawda)/,
      /^(?:who knows|kto wie)/,
      /^(?:hooks?|haczyk|haki)/,
    ],
  ],
];

/**
 * Kategoria z etykiet szablonu w treści wpisu („Wygląd: …”, „Jak to działa: …”). Wymaga co
 * najmniej 2 punktów i jednoznacznego zwycięzcy, inaczej null. Test na Lemonade 2026-12-09: bez
 * `Type:` model miał status przesunięty o etap (miejsca przy „Factions OK | Places -”).
 */
export function templateCategoryOf(content: string): EntryCategory | null {
  const labels = new Set<string>();
  for (const line of content.split("\n")) {
    const m = /^([^:\n]{2,40}):/.exec(plain(line));
    if (m) labels.add(m[1]!.trim().toLowerCase());
  }
  const scores = new Map<EntryCategory, number>();
  for (const label of labels) {
    const hits = TEMPLATE_LABELS.filter(([, res]) => res.some((re) => re.test(label)));
    for (const [cat] of hits) scores.set(cat, (scores.get(cat) ?? 0) + 1 / hits.length);
  }
  const ranked = [...scores].sort((a, b) => b[1] - a[1]);
  const [best, second] = ranked;
  if (!best || best[1] < 2 || (second && second[1] === best[1])) return null;
  return best[0];
}

const STYLE_NAME =/writing|style|styl|narra|prose|proz|tone|ton\b/i;

const HEADER =
  /^\W*(type|typ|kategoria|category|keys|key\s*words|klucze|słowa\s+kluczowe|uncertain|niepewn\w*|always|zawsze|name|nazwa)\s*:\s*(.*)$/i;
const YES = /^(?:yes|true|tak|y)\b/i;

/** Lista kluczy z linii „Keys:” (przecinki / średniki), bez duplikatów, w limitach. */
export function parseEntryKeys(text: string): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const raw of text.split(/[,;]/)) {
    const key = raw
      .trim()
      .replace(/^["'„“”`]+|["'„“”`.]+$/g, "")
      .trim()
      .slice(0, LOREBOOK_LIMITS.key);
    const lower = key.toLowerCase();
    if (!key || seen.has(lower)) continue;
    seen.add(lower);
    keys.push(key);
  }
  return keys.slice(0, LOREBOOK_LIMITS.keys);
}

/**
 * Blok bez etykiety zaczynający się od nagłówka wpisu (`Type:` albo `Keys:`): model pominął
 * etykietę „Lorebook entry: X” (test na Lemonade 2026-12-08, plotki świata „Vethora”).
 */
export function startsWithEntryHeader(content: string): boolean {
  const first = content.split("\n").find((l) => l.trim());
  const m = first ? HEADER.exec(plain(first)) : null;
  return Boolean(m && /^(?:type|typ|kategoria|category|keys|key|klucze|słowa)/i.test(m[1]!));
}

/** Blok z samym nagłówkiem wpisu (`Type:` / `Keys:` …), bez treści - treść w następnym bloku. */
export function entryHeaderOnly(content: string): boolean {
  const lines = content.split("\n").filter((l) => l.trim());
  return lines.length > 0 && lines.every((l) => HEADER.test(plain(l)));
}

/**
 * Kilka wpisów w jednym bloku („Lorebook entry: X” w środku bloku, test autora 2026-12-07 na
 * Lemonade: 7 miejsc w jednym bloku). Zwraca wpisy po kolei: pierwszy z tytułem z etykiety.
 */
export function splitEntryBlock(
  title: string,
  content: string,
): { title: string; content: string }[] {
  const parts: { title: string; content: string }[] = [];
  let current = { title, lines: [] as string[] };
  for (const line of content.split("\n")) {
    const label = line.trim() ? worldBlockLabel(line) : null;
    if (label?.kind === "entry") {
      if (current.title || current.lines.some((l) => l.trim())) {
        parts.push({ title: current.title, content: current.lines.join("\n").trim() });
      }
      current = { title: label.title, lines: [] };
      continue;
    }
    current.lines.push(line);
  }
  parts.push({ title: current.title, content: current.lines.join("\n").trim() });
  return parts;
}

/**
 * Treść bloku wpisu: linie nagłówka (`Type:`, `Keys:`, `Uncertain:`, `Always:`) i treść.
 * Bez nazwy (ani w etykiecie, ani w bloku) i bez treści = null. Bez linii `Type:` kategoria
 * z etykiet szablonu (`templateCategoryOf`), potem z `fallback` (etap kreatora z linii Status),
 * inaczej „other”.
 */
export function parseEntryBlock(
  title: string,
  content: string,
  fallback?: EntryCategory,
): ParsedEntry | null {
  const lines = content.split("\n");
  let name = title;
  let category: EntryCategory | null = null;
  let keys: string[] = [];
  let uncertain = false;
  let constant = false;
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    const m = HEADER.exec(plain(line));
    if (!m) break;
    const field = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (/^(type|typ|kategoria|category)/.test(field)) category = entryCategoryOf(value);
    else if (/^(keys|key|klucze|słowa)/.test(field)) keys = parseEntryKeys(value);
    else if (/^(uncertain|niepewn)/.test(field)) uncertain = YES.test(value);
    else if (/^(always|zawsze)/.test(field)) constant = YES.test(value);
    else if (!name) name = plain(value);
  }
  const text = lines.slice(i).join("\n").trim().slice(0, LOREBOOK_LIMITS.content);
  name = name.slice(0, LOREBOOK_LIMITS.entryName).trim();
  // Blok bez etykiety (test na Lemonade 2026-12-08): nazwa z pierwszego klucza.
  if (!name && (category ?? fallback) === "style") name = "Writing Style";
  if (!name && keys[0]) name = keys[0].charAt(0).toUpperCase() + keys[0].slice(1);
  if (!name && text)
    name = text
      .split(/[.!?\n]/)[0]!
      .slice(0, 60)
      .trim();
  if (!name || !text) return null;
  // „Lorebook entry: Writing Style” bez linii Type (świat szybki EN na Lemonade 2026-12-08).
  if (!category && /^(?:writing\s+style|styl\s+pisania)$/i.test(name)) category = "style";
  // Bez `Type:` etykiety szablonu są pewniejsze niż etap z linii Status (bywa przesunięty).
  let cat = category ?? templateCategoryOf(text) ?? fallback ?? "other";
  // „Type: style” z kluczami i nazwą spoza stylu to wpis o świecie (sztuka „Sztuka Pustych
  // Ram”, test na Lemonade 2026-12-08), nie Writing Style - inaczej podmieniłby prawdziwy styl.
  if (cat === "style" && keys.length > 0 && !STYLE_NAME.test(name)) cat = "other";
  const defaults = worldEntryDefaults(cat);
  return {
    uncertain,
    fields: {
      ...emptyEntry(cat),
      ...defaults,
      name,
      // Wpis stylu jest zawsze w kontekście: klucze zbędne (ST ich nie sprawdza).
      keys: cat === "style" ? [] : keys.length ? keys : [name],
      content: text,
      constant: defaults.constant || constant,
    },
  };
}

/** Narrator ST zaczyna się od `{{original}}` (D3); model czasem go pomija. */
export function withOriginal(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return /\{\{original\}\}/i.test(trimmed) ? trimmed : `{{original}}\n${trimmed}`;
}
