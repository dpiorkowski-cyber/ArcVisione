import {
  canonicalSectionTitle,
  namedSectionCount,
  patchSections,
  sectionKey,
  sectionTitle,
  splitSections,
} from "./description-sections";
import { splitSceneHeader } from "./scene-header";
import {
  CARD_LIMITS,
  PERSONA_LIMITS,
  type ParseWarning,
  type PhaseState,
  type PhaseStatus,
  type UserPersona,
} from "./schema";
import { splitTagInput } from "./tags";
import type { EntryCategory } from "@/lib/lorebooks/schema";
import {
  entryCategoryOf,
  entryHeaderOnly,
  parseEntryBlock,
  splitEntryBlock,
  startsWithEntryHeader,
  withOriginal,
  worldBlockLabel,
  type ParsedEntry,
  type WorldBlockLabel,
} from "@/lib/lorebooks/world-blocks";

// Wyciąga strukturę karty z odpowiedzi modelu. Format wymuszony przez recipe:
// bloki ```text z etykietą w linii powyżej, linia z liczbą tokenów, linia z tagami.
// Modele często od niego odchodzą, więc parser ma rozsądne fallbacki
// (przykłady w tests/fixtures/). Czysta funkcja, bez zależności serwerowych.

export interface ParsedCard {
  name?: string;
  description?: string;
  firstMessage?: string;
  tags?: string[];
  tokenEstimate?: number;
  relationshipsTrim?: string;
  /** Prompt do generatora obrazów (blok „Image Prompt”). Nie trafia do eksportu ST. */
  imagePrompt?: string;
  /** Persona usera (blok „User Persona”). Nie trafia do eksportu ST. */
  userPersona?: UserPersona;
  phaseStatus?: PhaseStatus;
  /** Kreator świata: wpisy lorebooka (`Lorebook entry: …`). */
  lorebookEntries?: ParsedEntry[];
  /** Kreator świata: `system_prompt` narratora (z `{{original}}`). */
  systemPrompt?: string;
  /** Kreator świata: `post_history_instructions` (z `{{original}}`). */
  postHistory?: string;
  /** Kreator świata: warianty startu (`alternate_greetings`). */
  alternateGreetings?: string[];
  /** Warianty startu zastępują całą listę (pełny etap startu), inaczej to poprawka jednego. */
  greetingsReplaceAll?: boolean;
  warnings: ParseWarning[];
}

export interface ParseOptions {
  /**
   * Czy blok bez etykiety może być samodzielnym First Message (bez Description w tej samej
   * odpowiedzi). Tak tylko w First Message Builderze; w kreatorach taki blok to zwykle
   * coś innego (np. prompt do obrazu z dodatkowej prośby użytkownika).
   */
  loneFirstMessage?: boolean;
  /**
   * Odchudzanie karty (kompresor): First Message nigdy nie jest skracany, więc blok
   * First Message z odpowiedzi modelu nie nadpisuje szkicu (stosowane w `applyNewMessages`).
   */
  keepFirstMessage?: boolean;
  /**
   * Modyfikator: aktualna karta ze szkicu. Bloki bez etykiety (model pominął „Description” /
   * „First Message”) są przypisywane do pola, do którego treść jest najbardziej podobna.
   * `applyNewMessages` podstawia tu bieżący szkic, gdy ustawione jest `matchDraft`.
   */
  currentCard?: { description: string; firstMessage: string };
  /** Modyfikator: włącza `currentCard` w `applyNewMessages`. */
  matchDraft?: boolean;
  /**
   * Big Card: bieżący Description szkicu. Szkic jednej lub kilku sekcji z wywiadu
   * („[Personality] …”) jest do niego dopisywany (ta sama sekcja = podmiana), a pełny
   * Description z montażu końcowego zastępuje całość. `applyNewMessages` podstawia tu bieżący
   * szkic, gdy ustawione jest `collectSections`.
   */
  sectionDraft?: string;
  /** Big Card: włącza `sectionDraft` w `applyNewMessages`. */
  collectSections?: boolean;
  /**
   * Kreator świata: bloki `Lorebook entry: …`, `System Prompt`, `Post-History Instructions` i
   * `Alternate Greeting` wyjmowane przed resztą logiki (nigdy nie są Description / First Message).
   */
  world?: boolean;
}

type BlockKind =
  | "description"
  | "continuation"
  | "firstMessage"
  | "relationships"
  | "imagePrompt"
  | "persona"
  | "unknown";

interface Block {
  label: string;
  content: string;
  closed: boolean;
  tokenEstimate?: number;
  kind: BlockKind;
  /** Rodzaj wynika z etykiety nad blokiem (a nie tylko z treści). */
  labeled: boolean;
}

const FENCE_OPEN = /^\s*```\s*([\w-]*)\s*$/;
const FENCE_CLOSE = /^\s*```\s*$/;
const NESTED_FENCE_OPEN = /^\s*```\s*[\w-]+\s*$/;
const SECTION_HEADER = /^\s*\[[^\]\n]{2,60}\]/gm;
const CONTINUATION_HEADER = /^\s*\[[^\]\n]+\((?:continued|cont\.?|ciąg dalszy)\)\]/i;

function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*|__|`/g, "")
    .replace(/^#+\s*/, "")
    .replace(/^[-*>]\s+/, "")
    .trim();
}

function parseNumber(raw: string): number | undefined {
  const n = Number.parseInt(raw.replace(/[,. ]/g, ""), 10);
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? n : undefined;
}

/**
 * Linia z szacowaną liczbą tokenów, w dowolnym języku i szyku („Estimated tokens: ~850”,
 * „~850 tokens”, „Szacowany token count: ~950”): krótka linia ze słowem „token” i liczbą.
 */
function tokenEstimateOf(line: string): number | undefined {
  const plain = stripMarkdown(line);
  if (plain.length > 60 || !/token/i.test(plain)) return undefined;
  const m = /\d[\d,. ]*\d|\d/.exec(plain);
  return m ? parseNumber(m[0]) : undefined;
}

/**
 * Etykieta bloku z propozycjami do wyboru („[First Message Options]”, „Propozycje First
 * Message”) - to nie treść pola, nawet gdy nazywa pole (Big Card, faza First Message).
 */
const OPTIONS_LABEL =
  /\b(?:options?|proposals?|ideas?|choices?|scenarios?|variants?|alternatives?)\b|opcj|propozycj|wariant|pomysł|scenariusz/i;

/** Blok zaczyna się od znacznika sceny i ma pod nim treść sceny. */
function startsWithSceneHeader(content: string): boolean {
  const { header, body } = splitSceneHeader(content);
  return header !== null && body.trim().length > 0;
}

/** Nagłówki w nawiasach, które nie są sekcjami karty (Big Card: status, pytania). */
const NOT_CARD_SECTION = /^(?:status|checklist|questions?|image questions|pytania)\b/i;

function isOptionsLabel(label: string): boolean {
  const plain = stripMarkdown(label).replace(/^\[(.+)\]$/, "$1");
  return plain.length <= 40 && OPTIONS_LABEL.test(plain);
}

function classifyLabel(label: string): BlockKind {
  const l = stripMarkdown(label).toLowerCase();
  // Etykieta to krótka linia, nie zdanie komentarza („Oto gotowa karta i wiadomość…”).
  if (l.length > 40 || /[.!?]$/.test(l)) return "unknown";
  if (isOptionsLabel(l)) return "unknown";
  if (/image\s*prompt|prompt\s+(?:do\s+)?(?:generowania\s+)?(?:obrazu|grafiki)/.test(l)) {
    return "imagePrompt";
  }
  // Przed „description”: „User Persona Description” to persona, nie Description karty.
  if (/\bpersona\b/.test(l)) return "persona";
  if (/first\s*mes|pierwsza\s+wiadomo|wiadomość\s+otwieraj/.test(l)) return "firstMessage";
  if (/relationship|relacj/.test(l)) return "relationships";
  if (/description|opis/.test(l)) return "description";
  return "unknown";
}

function classifyContent(content: string): BlockKind {
  const firstLine = content.split("\n").find((l) => l.trim()) ?? "";
  if (CONTINUATION_HEADER.test(firstLine)) return "continuation";
  if (/^\s*\[(?:Overview|Basic Info)\]/im.test(content)) return "description";
  // Pojedyncza sekcja (szkic jednej fazy pełnego kreatora) to jeszcze nie Description.
  if ((content.match(SECTION_HEADER) ?? []).length >= 4) return "description";
  if ((content.match(SECTION_HEADER) ?? []).length > 0) return "unknown";
  if (looksLikeImagePrompt(content)) return "imagePrompt";
  return "firstMessage";
}

/**
 * Prompt obrazu bez etykiety (Big Card „Valentina”: „I'll go ahead and generate the Image
 * Prompt…” nad blokiem): jeden akapit opisów po przecinku zakończony formatem z recipe
 * („vertical portrait, 2:3 aspect ratio, 512x768”). Scena First Message tak nie wygląda.
 */
function looksLikeImagePrompt(content: string): boolean {
  const text = content.trim();
  if (text.includes("\n") || /["“”„]/.test(text)) return false;
  return (
    (text.match(/,/g) ?? []).length >= 8 &&
    /(?:\b\d{3,4}\s*x\s*\d{3,4}|aspect ratio)\W*$/i.test(text)
  );
}

/**
 * Etykieta First Message / Image Prompt wpisana WEWNĄTRZ bloku, także w nawiasach
 * („[First Message]”, „[Image Prompt]”, „Image Prompt:”). Sekcje Description w nawiasach
 * ([Overview], [Relationships]…) etykietami nie są.
 */
function innerLabelKind(line: string): BlockKind | undefined {
  const plain = stripMarkdown(line)
    .replace(/^\[(.+)\]$/, "$1")
    .replace(/:$/, "")
    .trim();
  if (!plain || plain.split(/\s+/).length > 4) return undefined;
  const kind = classifyLabel(plain);
  return kind === "firstMessage" || kind === "imagePrompt" ? kind : undefined;
}

/**
 * Podpowiedź modelu wpisana do bloku zamiast pod nim („Kliknij „next”, aby otrzymać kolejną
 * część karty.”, „Reply "next" to continue.”) - nie jest częścią karty (karta „Papa Bruno”).
 */
const NEXT_HINT =
  /(?:kliknij|naciśnij|wciśnij|wpisz|napisz|odpowiedz|wyślij|press|click|type|reply|send|say)\b.{0,40}?["'„“”`«]?(?:next|dalej)["'”“`»]?/i;

function isNextHint(line: string): boolean {
  const plain = stripMarkdown(line);
  return plain.length <= 200 && NEXT_HINT.test(plain);
}

/**
 * Dzieli treść jednego bloku ```text na części, gdy model wpisał kilka pól do jednego bloku:
 * linia „Tags: …” wychodzi poza blok (jak zwykła linia tagów), a etykieta First Message /
 * Image Prompt w środku bloku zaczyna nowy blok z tą etykietą.
 */
function splitInnerBlocks(
  labelLines: string[],
  lines: string[],
): { parts: { labelLines: string[]; lines: string[] }[]; tagLines: string[] } {
  const parts = [{ labelLines, lines: [] as string[] }];
  const tagLines: string[] = [];
  for (const line of lines) {
    const current = parts[parts.length - 1];
    // Sekcja „[Tags: a, b]” to część Description (layout z recipe), nie linia tagów - inaczej
    // znika z karty, a ostatni tag ma „]” (Small na Lemonade 2026-12-08).
    if (TAGS_LABEL.test(stripMarkdown(line)) && !/^\s*\[(?:tags|tagi)\b/i.test(line)) {
      tagLines.push(line);
      continue;
    }
    if (innerLabelKind(line) && current.lines.some((l) => l.trim())) {
      parts.push({ labelLines: [line], lines: [] });
      continue;
    }
    current.lines.push(line);
  }
  return { parts: parts.filter((p) => p.lines.some((l) => l.trim())), tagLines };
}

function extractBlocks(text: string): { blocks: Block[]; outside: string[] } {
  const lines = text.split(/\r?\n/);
  const blocks: Block[] = [];
  const outside: string[] = [];
  let current: { labelLines: string[]; lines: string[] } | null = null;
  let pendingLabel: string[] = [];

  for (const line of lines) {
    if (current) {
      if (FENCE_CLOSE.test(line)) {
        // Tagi w bloku pod samą etykietą „**Tags:**”: lista idzie poza blok, zaraz pod etykietę
        // (inaczej następną linią po etykiecie byłoby zdanie „Press next…”, a blok z listą
        // mógłby zostać wzięty za First Message).
        const label = stripMarkdown(current.labelLines.at(-1) ?? "");
        if (TAGS_LABEL.exec(label)?.[1]?.trim() === "") {
          outside.push(current.lines.filter((l) => l.trim()).join(", "));
          current = null;
          pendingLabel = [];
          continue;
        }
        // Linia statusu fazy na końcu zamkniętego bloku („Status: Ready | First Message OK”
        // w First Message, Big Card q8_0 2026-12-07) nie należy do pola.
        const lastLine = current.lines.findLastIndex((l) => l.trim());
        if (
          lastLine > 0 &&
          isStatusLine(current.lines[lastLine]!) &&
          current.lines.slice(0, lastLine).some((l) => l.trim())
        ) {
          outside.push(current.lines[lastLine]!);
          current.lines = current.lines.slice(0, lastLine);
        }
        const { parts, tagLines } = splitInnerBlocks(current.labelLines, current.lines);
        const finished = parts.map((part) => finishBlock(part.labelLines, part.lines, true));
        outside.push(...tagLines);
        current = null;
        pendingLabel = [];
        // Blok z samą etykietą („```text\nImage Prompt\n```”, treść w następnym bloku -
        // Big Card „Lucia”): etykieta przechodzi na następny blok.
        const only = finished.length === 1 ? finished[0] : undefined;
        if (only && !only.content && classifyLabel(only.label) !== "unknown") {
          pendingLabel = [only.label];
          continue;
        }
        blocks.push(...finished);
      } else if (
        // Zagnieżdżone otwarcie („```text\nLorebook entry: X\n```text\nType: …”, świat szybki
        // na Lemonade 2026-12-08): pod samą etykietą to nie treść bloku.
        NESTED_FENCE_OPEN.test(line) &&
        current.lines.filter((l) => l.trim()).length <= 1
      ) {
        continue;
      } else {
        current.lines.push(line);
      }
      continue;
    }
    if (FENCE_OPEN.test(line)) {
      current = { labelLines: pendingLabel.slice(-2), lines: [] };
      continue;
    }
    outside.push(line);
    if (line.trim()) pendingLabel.push(line);
  }
  if (current) {
    // Model nie zamknął bloku, ale odpowiedź skończył linią statusu fazy (test autora, Juno
    // Reyes: First Message z „Status: …” w środku): blok kończy się przed statusem i nie jest
    // ucięty, a status i dalsze linie są poza blokiem.
    const status = current.lines.findLastIndex((l) => STATUS_LINE.test(l));
    if (status > 0 && current.lines.slice(0, status).some((l) => l.trim())) {
      blocks.push(finishBlock(current.labelLines, current.lines.slice(0, status), true));
      outside.push(...current.lines.slice(status));
    } else {
      blocks.push(finishBlock(current.labelLines, current.lines, false));
    }
  }
  return { blocks, outside };
}

/** Linia statusu fazy z recipe („Status: Core approved | … | Phase 11 pending”). */
const STATUS_LINE =
  /^\W*Status\W*:\s*.*\b(?:approved|pending|draft|in progress|complete|completed|done)\b/i;

/** Status fazy: słowa z recipe albo lista rozdzielona „|” („Status: Ready | First Message OK”). */
function isStatusLine(line: string): boolean {
  return STATUS_LINE.test(line) || /^\W*Status\W*:\s*\S[^|]*\|/i.test(line);
}

const INLINE_IMAGE_PROMPT = /^\s*([^:]{3,40}):\s*(\S.*)$/;

function finishBlock(labelLines: string[], lines: string[], closed: boolean): Block {
  let tokenEstimate: number | undefined;
  for (const l of labelLines) tokenEstimate ??= tokenEstimateOf(l);

  // Pierwsze linie bloku bywają metadanymi zamiast treści: liczba tokenów i/lub etykieta
  // („Image Prompt” wpisane wewnątrz bloku zamiast nad nim). Wycinamy je z treści.
  const body = [...lines];
  let innerLabel = "";
  for (let pass = 0; pass < 2; pass++) {
    const first = body.findIndex((l) => l.trim());
    if (first === -1) break;
    const inner = tokenEstimateOf(body[first]);
    if (inner !== undefined) {
      tokenEstimate ??= inner;
      body.splice(0, first + 1);
      continue;
    }
    const asLabel = stripMarkdown(body[first]).replace(/:$/, "");
    const looksLikeLabel = asLabel.split(/\s+/).length <= 4 && !/^\[/.test(asLabel);
    if (!innerLabel && looksLikeLabel && classifyLabel(asLabel) !== "unknown") {
      innerLabel = asLabel;
      body.splice(0, first + 1);
      continue;
    }
    // Etykieta z treścią w tej samej linii („Image Prompt: A mysterious…”, świat na Lemonade
    // 2026-12-08) - tylko prompt obrazu (jeden akapit).
    const inline = INLINE_IMAGE_PROMPT.exec(stripMarkdown(body[first]));
    if (!innerLabel && inline && classifyLabel(inline[1]!) === "imagePrompt") {
      innerLabel = inline[1]!.trim();
      body[first] = inline[2]!;
      continue;
    }
    // Etykieta w nawiasach („[First Message]”, „[Image Prompt]”) - tylko te dwa pola.
    if (!innerLabel && innerLabelKind(body[first])) {
      innerLabel = stripMarkdown(body[first]).replace(/^\[(.+)\]$/, "$1");
      body.splice(0, first + 1);
      continue;
    }
    break;
  }
  // Na końcu bloku: linia z liczbą tokenów i/lub podpowiedź „kliknij next” (w dowolnej
  // kolejności) - nie należą do treści karty.
  for (let pass = 0; pass < 3; pass++) {
    const last = body.findLastIndex((l) => l.trim());
    if (last === -1) break;
    const trailing = tokenEstimateOf(body[last]);
    if (trailing !== undefined) {
      tokenEstimate ??= trailing;
      body.splice(last, 1);
      continue;
    }
    if (isNextHint(body[last])) {
      body.splice(last, 1);
      continue;
    }
    break;
  }
  const content = body.join("\n").trim();
  const outerLabel = labelLines.filter((l) => tokenEstimateOf(l) === undefined).at(-1) ?? "";
  const label = classifyLabel(outerLabel) !== "unknown" ? outerLabel : innerLabel || outerLabel;
  const byLabel = classifyLabel(label);
  const byContent = classifyContent(content);
  // Treść z [Overview]/[Basic Info] lub kontynuacją rozstrzyga niezależnie od etykiety.
  const strong = byContent === "continuation" || /^\s*\[(?:Overview|Basic Info)\]/im.test(content);
  // Etykieta „Description” nad zwykłą prozą bez żadnej sekcji [..] to pomyłka modelu:
  // Description zawsze ma sekcje, więc taki blok jest First Message (karta „Pani Zbigniewa”).
  const misnamed = byLabel === "description" && (content.match(SECTION_HEADER) ?? []).length === 0;
  const firstContentLine = stripMarkdown(content.split("\n").find((l) => l.trim()) ?? "");
  const options =
    isOptionsLabel(outerLabel) ||
    (/^\[[^\]]+\]$/.test(firstContentLine) && isOptionsLabel(firstContentLine));
  // Znacznik sceny ([🕰️ … | 🗓️ …]) jest zawsze pierwszą linią First Message: taki blok jest
  // First Message także bez etykiety i samodzielnie (quick PL z myśleniem: FM w osobnej
  // odpowiedzi pod zdaniem „Oto druga część — pierwsza wiadomość…”).
  const scene = !strong && !options && startsWithSceneHeader(content);
  const kind = strong
    ? byContent
    : options
      ? "unknown"
      : misnamed || scene
        ? "firstMessage"
        : byLabel !== "unknown"
          ? byLabel
          : byContent;
  const labeled = !strong && (byLabel !== "unknown" || scene);
  return { label, content, closed, tokenEstimate, kind, labeled };
}

function cleanTag(raw: string): string {
  return stripMarkdown(raw)
    .replace(/^#/, "")
    .replace(/[.;]+$/, "")
    .trim();
}

function uniqueTags(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const tag = cleanTag(raw);
    const key = tag.toLowerCase();
    if (!tag || tag.length > CARD_LIMITS.tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out.slice(0, CARD_LIMITS.tags);
}

const TAGS_LABEL =
  /^\W*(?:suggested\s+|sugerowane\s+|proponowane\s+)?(?:tags|tagi|tagy)\W*?:\s*(.*)$/i;

function splitTagList(text: string): string[] {
  // `tag a` `tag b` (markdown inline code): każdy element w backtickach to jeden tag.
  const quoted = [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter(Boolean);
  if (quoted.length > 1) return quoted;
  // Przecinki i/lub hashtagi rozdzielone spacją (wspólne z polami formularzy).
  return splitTagInput(text);
}

/** Tagi z linii z etykietą („Tags:”); tagi w tej samej albo w następnej niepustej linii. */
export function extractLabeledTags(outsideLines: string[]): string[] | undefined {
  for (let i = 0; i < outsideLines.length; i++) {
    const line = outsideLines[i];
    if (!TAGS_LABEL.test(stripMarkdown(line))) continue;
    let rest = line.slice(line.indexOf(":") + 1).trim();
    if (!stripMarkdown(rest)) {
      // Lista w następnej linii - ale nie zdanie („Press next for the First Message.”).
      const next = outsideLines.slice(i + 1).find((l) => l.trim()) ?? "";
      rest = isNextHint(next) || splitTagList(next).length < 2 ? "" : next;
    }
    // Zdanie po liście w tej samej linii („…, modern. Press next for the First Message.”).
    rest = rest.split(/\.\s+(?=\p{Lu})/u)[0]!;
    const tags = uniqueTags(splitTagList(rest));
    if (tags.length) return tags;
  }
  return undefined;
}

const TAGS_SECTION = /^\[(?:tags|tagi)(?:\]\s*:?|\s*:)\s*(.+?)\]?\s*$/im;

/** Tagi z sekcji `[Tags] a, b, …` (albo `[Tags: a, b]`) w Description. */
export function tagsFromSection(description: string): string[] | undefined {
  const match = TAGS_SECTION.exec(description);
  if (!match) return undefined;
  const tags = uniqueTags(splitTagList(match[1]!));
  return tags.length ? tags : undefined;
}

export function extractTags(outsideLines: string[]): string[] | undefined {
  // 1) Linia z etykietą „tags”.
  const labeled = extractLabeledTags(outsideLines);
  if (labeled) return labeled;
  // 2) Linia samych krótkich elementów rozdzielonych przecinkami (4-12 sztuk).
  for (const line of outsideLines) {
    const plain = stripMarkdown(line);
    if (/[.!?]$/.test(plain) || plain.includes(":")) continue;
    const parts = splitTagList(plain);
    if (parts.length >= 4 && parts.length <= 12 && parts.every((p) => p.split(/\s+/).length <= 4)) {
      return uniqueTags(parts);
    }
  }
  return undefined;
}

/** Etykieta imienia w języku karty (en / pl), także łączona („Imię / Przydomki:”). */
const NAME_LABEL = String.raw`(?:Name|Full Name|Imię(?:\s+i\s+nazwisko)?|Nazwa)(?:\s*\/\s*[^:/\n]{1,30})*`;
/** Nagłówek sekcji z danymi podstawowymi (en / pl). */
const BASIC_INFO = String.raw`\[(?:Basic Info|Core Identity|Podstawowe informacje|Informacje podstawowe|Dane podstawowe)\]`;
/** Pierwsza wartość bez etykiety, która imieniem nie jest (Aliases / Age… zamiast imienia). */
const NOT_A_NAME =
  /^(?:Name|Imię|Nazwa|Aliases|Age|Gender|Species|Occupation|Pseudonimy|Przydomki|Wiek|Płeć|Gatunek|Zawód)$|^(?:Aliases|Age|Gender|Species|Occupation|Pseudonimy|Przydomki|Wiek|Płeć|Gatunek|Zawód)\b/i;

const WORLD_OVERVIEW_NAME =
  /\[(?:World Overview|Przegląd świata|O świecie)\]\s*\n?[ \t]*(\p{Lu}[^\n—–]{0,38}?)\s+[—–-]\s+\S/iu;

export function extractName(description: string): string | undefined {
  // „Name:” na początku linii albo zaraz po nagłówku sekcji („[Podstawowe informacje] Imię: …”,
  // karta „Jozin z Bazin”).
  const named = new RegExp(
    String.raw`^(?:\W*|\[[^\]\n]+\]\s*)${NAME_LABEL}\W*:\s*(.+)$`,
    "im",
  ).exec(description);
  // Imię bez etykiety w tej samej linii co [Basic Info] albo w następnej (karta „Papa Bruno”).
  const basic = new RegExp(
    String.raw`${BASIC_INFO}\s*(?:${NAME_LABEL}\s*:\s*)?([^\n[]+)`,
    "i",
  ).exec(description);
  // Karta świata bez „Name:”: „[World Overview]\nQan-Zhara — a world where…” (świat EN na
  // Lemonade 2026-12-08) - nazwa przed myślnikiem na początku sekcji.
  const overview = WORLD_OVERVIEW_NAME.exec(description);
  const raw = named?.[1] ?? basic?.[1] ?? overview?.[1];
  if (!raw) return undefined;
  let first = stripMarkdown(raw.split(/\s+\/\s+|\s*\|\s*|;/)[0]);
  // Nazwa i opis w jednej linii (karta świata: „Name: Thornwall. A walled mining town…”).
  // Tylko długa linia: krótkie „Dr. Smith” zostaje w całości.
  if (first.length > 40) first = first.split(/[.!?]\s+(?=\p{Lu})/u)[0] ?? first;
  const name = first.replace(/[.,]$/, "");
  if (!name || name.length > CARD_LIMITS.name || NOT_A_NAME.test(name) || /:/.test(name)) {
    return undefined;
  }
  return name;
}

const PHASE_STATES: [RegExp, PhaseState][] = [
  // Emoji zamiast „OK” („Factions ✅”, świat na Lemonade 2026-12-08), także z U+FE0F.
  [/^(ok|done|[✓✔✅☑]️?|approved|gotowe)$/iu, "ok"],
  [/^(draft|szkic|in progress|wip|\(now\)|\(teraz\))$/i, "draft"],
  [/^(-|–|—|todo|pending|brak)$/i, "todo"],
  [/^(skipped|skip|pominięte)$/i, "skipped"],
];

export function extractPhaseStatus(text: string): PhaseStatus | undefined {
  const matches = [...text.matchAll(/^\W*Status\W*:\s*(.+)$/gim)];
  const raw = matches.at(-1)?.[1]?.trim();
  if (!raw || !raw.includes("|")) return undefined;
  const items = raw
    .split("|")
    .map((s) => stripMarkdown(s))
    .filter(Boolean)
    .slice(0, 30)
    .map((segment) => {
      const words = segment.split(/\s+/);
      const last = words.at(-1) ?? "";
      const state = PHASE_STATES.find(([re]) => re.test(last))?.[1];
      return state && words.length > 1
        ? // „World - OK”: myślnik przed stanem nie należy do etykiety.
          {
            label: words
              .slice(0, -1)
              .join(" ")
              .replace(/\s+[-–—]$/, "")
              .slice(0, 100),
            state,
          }
        : { label: segment.slice(0, 100), state: "other" as const };
    });
  return { raw: raw.slice(0, 1000), items };
}

/** Sklejenie uciętego tekstu z kontynuacją: w środku zdania spacja, inaczej nowa linia. */
function joinContinuation(cutText: string, continuation: string): string {
  const tail = cutText.trimEnd();
  const next = continuation.trimStart();
  if (next.startsWith("[")) return `${tail}\n\n${next}`;
  if (/[.!?…"”)\]:]$/.test(tail)) return `${tail}\n${next}`;
  return `${tail} ${next}`;
}

const LITERAL_MACRO = /(?<![\w.{])@(char|user)\b/gi;

export function fixMacros(text: string): { text: string; changed: boolean } {
  let changed = false;
  const fixed = text.replace(LITERAL_MACRO, (_, who: string) => {
    changed = true;
    return `{{${who.toLowerCase()}}}`;
  });
  return { text: fixed, changed };
}

function wordSet(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
}

function similarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common / (a.size + b.size - common);
}

/**
 * Modyfikator: model oddaje pełny nowy tekst zmienionego pola, ale bywa, że bez etykiety
 * (karta „Oren Vale”: dwa gołe bloki ```text). Blok bez etykiety przypisujemy do pola
 * szkicu, do którego jest wyraźnie podobny i porównywalnie długi (cytat fragmentu w rozmowie
 * nie nadpisze pola). Gdy model zgubił nagłówek pierwszej sekcji Description („[Basic Info]”),
 * a reszta zaczyna się tak jak w szkicu, nagłówek wraca.
 */
function matchBlocksToCard(
  blocks: Block[],
  card: { description: string; firstMessage: string },
): void {
  const fields = [
    { kind: "description" as const, text: card.description, words: wordSet(card.description) },
    { kind: "firstMessage" as const, text: card.firstMessage, words: wordSet(card.firstMessage) },
  ].filter((f) => f.text.trim());
  for (const block of blocks) {
    if (block.labeled || !["firstMessage", "unknown"].includes(block.kind)) continue;
    const words = wordSet(block.content);
    const scored = fields
      .map((f) => ({ ...f, score: similarity(words, f.words) }))
      .sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best || best.score < 0.3 || block.content.length < best.text.length * 0.4) continue;
    if (scored[1] && scored[1].score >= best.score * 0.8) continue;
    block.kind = best.kind;
    block.labeled = true;
    block.label = best.kind === "description" ? "Description" : "First Message";
    if (best.kind === "description") block.content = restoreLeadingHeader(block.content, best.text);
  }
}

function restoreLeadingHeader(content: string, current: string): string {
  if ((content.match(SECTION_HEADER) ?? []).length > 0 && /^\s*\[/.test(content)) return content;
  const lines = current.trim().split("\n");
  const header = lines[0]?.trim() ?? "";
  if (!/^\[[^\]]+\]$/.test(header)) return content;
  const nextLine = lines
    .slice(1)
    .find((l) => l.trim())
    ?.trim();
  const firstLine = content
    .split("\n")
    .find((l) => l.trim())
    ?.trim();
  if (!nextLine || !firstLine) return content;
  // Ta sama etykieta pola („Name:”) w pierwszej linii = zgubiony nagłówek sekcji.
  const key = (line: string) => /^([^:]{1,40}):/.exec(line)?.[1]?.toLowerCase();
  if (firstLine === nextLine || (key(firstLine) && key(firstLine) === key(nextLine))) {
    return `${header}\n${content}`;
  }
  return content;
}

const EDIT_PAIR = /^\s*FIND\s*:[ \t]*\n?([\s\S]*?)\n\s*REPLACE\s*:[ \t]*\n?([\s\S]*)$/i;

function isEditBlock(block: Block): boolean {
  return /^\s*FIND\s*:/im.test(block.content) && /^\s*REPLACE\s*:/im.test(block.content);
}

/** Wyszukiwanie odporne na typografię modelu (cudzysłowy, myślniki, białe znaki). */
function looseRegExp(find: string): RegExp {
  const pattern = find
    .trim()
    .split(/\s+/)
    .map((word) =>
      word
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/["“”„«»]/g, '["“”„«»]')
        .replace(/['‘’`]/g, "['‘’`]")
        .replace(/[-–—]/g, "[-–—]"),
    )
    .join("\\s+");
  return new RegExp(pattern);
}

function replaceOnce(text: string, find: string, replacement: string): string | undefined {
  const needle = find.trim();
  if (!needle) return undefined;
  let start = text.indexOf(needle);
  let length = needle.length;
  if (start < 0) {
    const m = looseRegExp(needle).exec(text);
    if (!m) return undefined;
    start = m.index;
    length = m[0].length;
  }
  let end = start + length;
  // Usunięcie całej linii: bez pustej linii w miejscu usuniętej.
  if (!replacement && (start === 0 || text[start - 1] === "\n") && text[end] === "\n") end += 1;
  return text.slice(0, start) + replacement + text.slice(end);
}

/**
 * Modyfikator: poprawki zamiast całych pól (recipe modifier >= 1.1). Blok z parami
 * „FIND: / REPLACE:” zmienia tylko wskazany fragment pola szkicu. Pole z etykiety bloku
 * („Description edit” / „First Message edit”), bez etykiety (albo gdy fragmentu tam nie ma):
 * pole, w którym fragment występuje. Bloki poprawek są usuwane z listy bloków.
 */
function applyEditBlocks(
  blocks: Block[],
  card: { description: string; firstMessage: string } | undefined,
  warnings: Set<ParseWarning>,
): { description?: string; firstMessage?: string } {
  const changed: { description?: string; firstMessage?: string } = {};
  const edits = blocks.filter(isEditBlock);
  for (const block of edits) blocks.splice(blocks.indexOf(block), 1);
  if (!card) return changed;
  const fields = { description: card.description, firstMessage: card.firstMessage };
  for (const block of edits) {
    const byLabel = classifyLabel(block.label);
    const order: ("description" | "firstMessage")[] =
      byLabel === "firstMessage"
        ? ["firstMessage", "description"]
        : ["description", "firstMessage"];
    const pairs = block.content.split(/^(?=\s*FIND\s*:)/im).filter((s) => s.trim());
    for (const pair of pairs) {
      const m = EDIT_PAIR.exec(pair);
      if (!m) continue;
      const find = m[1].trim();
      const replacement = m[2].trim();
      const field = order.find((f) => replaceOnce(fields[f], find, replacement) !== undefined);
      if (!field) {
        warnings.add("edit_not_found");
        continue;
      }
      fields[field] = replaceOnce(fields[field], find, replacement)!;
      changed[field] = fields[field];
    }
  }
  return changed;
}

/**
 * Modyfikator (recipe >= 2.0): blok „Description sections” z samymi zmienionymi sekcjami
 * (każda w całości) zmienia tylko te sekcje Description. Blok z etykietą „Description” albo
 * bez etykiety też jest traktowany jako lista sekcji, gdy zaczyna się od nagłówka sekcji, a
 * sekcji jest wyraźnie mniej niż w karcie (model pominął słowo „sections”). Zastosowane bloki
 * są usuwane z listy bloków.
 */
function applySectionBlocks(
  blocks: Block[],
  description: string,
  warnings: Set<ParseWarning>,
  { collect = false }: { collect?: boolean } = {},
): { description?: string; changed: string[] } {
  let current = description;
  const changed: string[] = [];
  const currentCount = namedSectionCount(description);
  for (const block of [...blocks]) {
    if (block.kind === "imagePrompt" || block.kind === "continuation") continue;
    if (block.labeled && block.kind === "firstMessage") continue;
    const firstLine = block.content.split("\n").find((l) => l.trim()) ?? "";
    const title = sectionTitle(firstLine);
    if (title === null) continue;
    const fewer = currentCount > 0 && namedSectionCount(block.content) < currentCount * 0.6;
    if (collect) {
      // Big Card: szkic sekcji z wywiadu. Propozycje do wyboru i pytania to nie sekcje karty;
      // pełny Description (montaż końcowy, komenda „draft”) idzie zwykłą ścieżką.
      if (isOptionsLabel(block.label) || isOptionsLabel(firstLine)) continue;
      if (NOT_CARD_SECTION.test(title)) continue;
      if (block.kind === "description" && !fewer) continue;
    } else {
      const explicit = /section|sekcj/i.test(block.label);
      if (!explicit && !fewer) continue;
    }
    const patched = patchSections(current, block.content);
    if (!patched) continue;
    current = patched.text;
    changed.push(...patched.changed);
    if (!block.closed) warnings.add("truncated");
    blocks.splice(blocks.indexOf(block), 1);
  }
  return changed.length ? { description: current, changed } : { changed };
}

/**
 * Big Card: szkic sekcji pokazany markdownem zamiast blokiem z nagłówkiem
 * („**Appearance Draft:**” i akapit kursywą, „Here's the finalized **Voice** draft:” - sesja
 * „Lucia”). Etykieta: krótka linia ze słowem „draft”, nazwa sekcji przed nim (albo
 * pogrubiona w zdaniu). Treść: kolejne linie do `---`, nagłówka, pogrubionej linii bez
 * dwukropka (następna faza) albo linii statusu.
 */
const MD_DRAFT_LABEL =
  /^\s*(?:#+\s*\**|\*\*)\s*(?:(?:revised|updated|final|new|finalized)\s+)?([\p{L}&']+(?: [\p{L}&']+){0,3}?)\s+draft(?:\s+so\s+far)?\s*(?:\([^)\n]{0,30}\))?\s*:?\s*\**\s*:?\s*$/iu;
const MD_DRAFT_IN_SENTENCE = /\*\*([\p{L}&' ]{2,40})\*\*\s+(?:section\s+)?draft\b.*:\s*$/iu;
/** Nazwy faz wywiadu, które w karcie mają inną sekcję (recipe Big Card, DESCRIPTION FORMAT). */
const PHASE_SECTION: Record<string, string> = {
  voice: "Speech",
  motivation: "Goals & Motivation",
  goals: "Goals & Motivation",
  abilities: "Abilities & Limitations",
};

/** „**Updated Fears:**” - poprawka sekcji bez słowa „draft” (tylko istniejące sekcje szkicu). */
const MD_UPDATED_LABEL =
  /^\s*(?:#+\s*\**|\*\*)\s*((?:updated|revised|corrected|poprawion\w*|zaktualizowan\w*)\s+[\p{L}&' ]{2,40}?)\s*:?\s*\**\s*:?\s*$/iu;

function markdownDraftTitle(
  line: string,
  known: ReadonlySet<string>,
): { title: string; paragraph: boolean } | undefined {
  if (line.length > 120) return undefined;
  const updated = MD_UPDATED_LABEL.exec(line)?.[1];
  if (updated) {
    // Poprawka jednej sekcji: tylko akapit pod etykietą (dalej zwykle pytanie o zgodę).
    const title = canonicalSectionTitle(updated, known);
    if (known.has(sectionKey(title))) return { title, paragraph: true };
  }
  const raw = (MD_DRAFT_LABEL.exec(line) ?? MD_DRAFT_IN_SENTENCE.exec(line))?.[1]?.trim();
  if (!raw || NOT_CARD_SECTION.test(raw) || /^(?:description|card|first message)$/i.test(raw)) {
    return undefined;
  }
  const title = raw.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  return { title: PHASE_SECTION[raw.toLowerCase()] ?? title, paragraph: false };
}

function isDraftEnd(line: string): boolean {
  const t = line.trim();
  return (
    /^(?:-{3,}|\*{3,}|_{3,})$/.test(t) ||
    /^#/.test(t) ||
    (/^\*\*[^*]+\*\*$/.test(t) && !/:\*\*$/.test(t)) ||
    /^\**status\s*:/i.test(t)
  );
}

function plainDraftLine(line: string): string {
  return line
    .replace(/\*\*([^*\n]+?)\*\*/g, "$1")
    .replace(/(?<![\w*])\*([^*\n]+?)\*(?![\w*])/g, "$1");
}

export function markdownSectionDrafts(outside: readonly string[], draft = ""): string[] {
  const known = new Set(
    splitSections(draft).flatMap((s) => (s.title === null ? [] : [sectionKey(s.title)])),
  );
  const drafts: string[] = [];
  for (let i = 0; i < outside.length; i++) {
    const label = markdownDraftTitle(outside[i]!, known);
    if (!label) continue;
    const { title } = label;
    let j = i + 1;
    // Pusta linia i jedna linia `---` zaraz po etykiecie należą jeszcze do niej.
    while (j < outside.length && !outside[j]!.trim()) j++;
    if (j < outside.length && /^\s*-{3,}\s*$/.test(outside[j]!)) j++;
    const body: string[] = [];
    for (; j < outside.length && !isDraftEnd(outside[j]!); j++) {
      if (label.paragraph && !outside[j]!.trim()) break;
      body.push(plainDraftLine(outside[j]!));
    }
    const text = body.join("\n").trim();
    if (!text) continue;
    // Akapit kursywą (jedna sekcja): w tej samej linii co nagłówek, jak w karcie.
    drafts.push(text.includes("\n") ? `[${title}]\n${text}` : `[${title}] ${text}`);
    i = j - 1;
  }
  return drafts;
}

/**
 * `[Likes] … [Dislikes] … [Fears] …` w jednej linii (szablon recipe) - każda sekcja w osobnej
 * linii, żeby edytor pokazał je osobno (decyzja autora 2026-11-22).
 */
const LIKES_LINE = /^[ \t]*\[(?:Likes|Lubi|Upodobania)\b/i;
const INLINE_LIKES_HEADER = /(\S)[ \t]+(?=\[(?:Dislikes|Fears|Nie lubi|Lęki|Obawy)\s*[\]:])/gi;

export function splitLikesLine(description: string): string {
  const gap = /\n[ \t]*\n[ \t]*\[/.test(description) ? "\n\n" : "\n";
  return description
    .split("\n")
    .map((line) => (LIKES_LINE.test(line) ? line.replace(INLINE_LIKES_HEADER, `$1${gap}`) : line))
    .join("\n");
}

/**
 * Parsuje jedną odpowiedź modelu. `previous` = poprzednia odpowiedź modelu,
 * potrzebna do sklejenia Description po ucięciu i „continue”.
 */
export function parseAssistantMessage(
  content: string,
  previous?: string,
  options: ParseOptions = {},
): ParsedCard {
  const warnings = new Set<ParseWarning>();
  const result: ParsedCard = { warnings: [] };
  const { blocks, outside } = extractBlocks(content);
  // Persona usera: osobne pole, nigdy Description / First Message (wyjęta przed resztą logiki).
  const personaBlock =
    blocks.find((b) => b.kind === "persona") ??
    (options.world ? unlabeledPersona(blocks, outside) : undefined);
  if (personaBlock) {
    blocks.splice(blocks.indexOf(personaBlock), 1);
    const persona = parsePersonaBlock(personaBlock.content);
    if (persona) result.userPersona = persona;
    if (!personaBlock.closed) warnings.add("truncated");
  }
  if (options.world) {
    extractWorldBlocks(
      blocks,
      previous,
      result,
      warnings,
      worldStageCategory(extractPhaseStatus(content)),
    );
    // Model naśladuje notki z historii („[Block: applied to the card …]”) zamiast pisać bloki
    // (test autora 2026-12-07: narrator, tagi, prompt obrazu i persona nie powstały).
    if (FAKE_APPLIED_NOTE.test(outside.join("\n"))) warnings.add("blocks_omitted");
  }
  const hasWorld = Boolean(
    result.lorebookEntries?.length ||
    result.systemPrompt ||
    result.postHistory ||
    result.alternateGreetings?.length,
  );
  // Bloki FIND/REPLACE nigdy nie są treścią pola; stosowane tylko w modyfikatorze.
  const edited = applyEditBlocks(blocks, options.currentCard, warnings);
  if (options.currentCard) {
    const sections = applySectionBlocks(
      blocks,
      edited.description ?? options.currentCard.description,
      warnings,
    );
    if (sections.description !== undefined) edited.description = sections.description;
  } else if (options.sectionDraft !== undefined) {
    const sections = applySectionBlocks(blocks, options.sectionDraft, warnings, { collect: true });
    // Szkice w markdownie (bez bloku) - osobna lista, żeby niezastosowane nie trafiły do
    // zwykłej logiki bloków (np. jako kontynuacja ucięcia).
    const markdown = markdownSectionDrafts(outside, options.sectionDraft).map((content): Block => ({
      label: "",
      content,
      closed: true,
      kind: "unknown",
      labeled: false,
    }));
    const fromMarkdown = applySectionBlocks(
      markdown,
      sections.description ?? options.sectionDraft,
      warnings,
      { collect: true },
    );
    const collected = fromMarkdown.description ?? sections.description;
    if (collected !== undefined) edited.description = collected;
  }
  const hadEdits = edited.description !== undefined || edited.firstMessage !== undefined;
  if (options.currentCard) matchBlocksToCard(blocks, options.currentCard);

  const phaseStatus = extractPhaseStatus(content);
  if (phaseStatus) result.phaseStatus = phaseStatus;

  // Linia „Tags:” liczy się zawsze, także jako jedyna treść odpowiedzi (komenda „tags”).
  const labeledTags = extractLabeledTags(outside);

  if (blocks.length === 0 && !hadEdits) {
    if (labeledTags) result.tags = labeledTags;
    if (result.userPersona || hasWorld) return finish(result, warnings);
    result.warnings = warnings.has("edit_not_found")
      ? ["edit_not_found"]
      : warnings.has("blocks_omitted")
        ? ["blocks_omitted"]
        : ["no_blocks"];
    return result;
  }
  if (blocks.length === 0) {
    // Same poprawki (modyfikator): pola po zmianach, bez reszty logiki bloków.
    Object.assign(result, edited);
    if (labeledTags) result.tags = labeledTags;
    return finish(result, warnings);
  }

  const description = blocks.find((b) => b.kind === "description");
  const relationships = blocks.find((b) => b.kind === "relationships");
  const imagePrompt = blocks.find((b) => b.kind === "imagePrompt");

  // „continue” po ucięciu: poprzednia odpowiedź ma niedomknięty Description, a ta zaczyna
  // się od bloku, który go kontynuuje (nagłówek „(continued)”, dalsze sekcje albo proza
  // bez etykiety First Message). Pełny nowy Description ([Overview]) po prostu go zastępuje.
  const cut = previous
    ? extractBlocks(previous).blocks.find((b) => b.kind === "description" && !b.closed)
    : undefined;
  const head = blocks[0];
  const headIsFirstMessage =
    head.labeled &&
    (classifyLabel(head.label) === "firstMessage" || startsWithSceneHeader(head.content));
  const resumed =
    !description &&
    (head.kind === "continuation" ||
      (cut !== undefined &&
        !headIsFirstMessage &&
        (head.kind === "unknown" || head.kind === "firstMessage")))
      ? head
      : undefined;

  // Blok bez etykiety jest First Message tylko obok Description (albo w FM Builderze).
  const loneAllowed = Boolean(description || resumed || options.loneFirstMessage);
  const firstMessage = blocks.find(
    (b) =>
      b.kind === "firstMessage" && b !== description && b !== resumed && (b.labeled || loneAllowed),
  );

  if (description) {
    result.description = description.content;
    if (description.tokenEstimate) result.tokenEstimate = description.tokenEstimate;
    if (!description.closed) warnings.add("truncated");
  } else if (resumed) {
    if (cut) {
      result.description = joinContinuation(cut.content, resumed.content);
      if (cut.tokenEstimate) result.tokenEstimate = cut.tokenEstimate;
      warnings.add("continuation_merged");
      if (!resumed.closed) warnings.add("truncated");
    } else {
      warnings.add("partial_description");
    }
  }

  if (result.alternateGreetings && firstMessage) result.greetingsReplaceAll = true;
  if (firstMessage) {
    result.firstMessage = firstMessage.content;
    if (!firstMessage.closed) warnings.add("truncated");
  }
  if (relationships) result.relationshipsTrim = relationships.content;
  if (imagePrompt) result.imagePrompt = imagePrompt.content.slice(0, CARD_LIMITS.imagePrompt);
  // Poprawki FIND/REPLACE dla pól, których model nie oddał w całości.
  result.description ??= edited.description;
  result.firstMessage ??= edited.firstMessage;

  // Tagi bez etykiety (sama lista po przecinkach) tylko obok bloków karty: pełnego Description
  // albo First Message. Szkic sekcji z wywiadu Big Card się nie liczy - obok są pytania z
  // opcjami po przecinku („B) Physical — scratching, biting, …” jako tagi, sesja Ariadne).
  const fullDescription =
    description !== undefined &&
    (options.sectionDraft === undefined || namedSectionCount(description.content) >= 4);
  const cardBlocks = Boolean(fullDescription || resumed || firstMessage || options.currentCard);
  const tags =
    labeledTags ??
    (cardBlocks && (result.description || result.firstMessage)
      ? extractTags(outside)
      : undefined) ??
    // Bez linii „Tags:” - tagi z sekcji [Tags] pełnego Description (Big Card, q8_0, 2026-12-07).
    (fullDescription && result.description ? tagsFromSection(result.description) : undefined);
  if (tags) result.tags = tags;

  return finish(result, warnings);
}

/** Notka z historii dla modelu (`compactReply`), przepisana przez model do odpowiedzi. */
// Ogon do 300 znaków: notka z compactReply ma ~110 znaków po „applied to the card”.
const FAKE_APPLIED_NOTE = /\[[^\]\n]{0,80}applied to the card[^\]\n]{0,300}\]/i;

/**
 * Etap wpisów z linii Status: ostatni etap lorebooka oznaczony OK albo draft (etapy idą po
 * kolei). Kategoria dla wpisów bez linii `Type:`.
 */
function worldStageCategory(status: PhaseStatus | undefined): EntryCategory | undefined {
  const stages = (status?.items ?? []).filter(
    (item) => item.state === "ok" || item.state === "draft",
  );
  for (const item of [...stages].reverse()) {
    // „Questions” zaczyna się jak „quest” (plotki), a to etap pytań.
    if (/^(?:questions?|pytani)/i.test(item.label)) continue;
    const category = entryCategoryOf(item.label);
    if (category !== "other") return category;
  }
  return undefined;
}

const INLINE_NARRATOR = /^\W*([^:\n]{3,40}?)\s*:\s*(\S.*)$/;

/** Etykieta świata nad blokiem albo w jego pierwszej linii (wtedy wycięta z treści). */
function worldLabelOf(block: Block): { label: WorldBlockLabel; content: string } | null {
  const byLabel = worldBlockLabel(block.label);
  if (byLabel) return { label: byLabel, content: block.content };
  const lines = block.content.split("\n");
  const first = lines.findIndex((l) => l.trim());
  const inner = first >= 0 ? worldBlockLabel(lines[first]!) : null;
  // Etykieta narratora z treścią w tej samej linii („System Prompt: {{original}} The narrator…”,
  // świat szybki EN na Lemonade 2026-12-08): treść od dwukropka, {{original}} zostaje.
  const inline = !inner && first >= 0 ? INLINE_NARRATOR.exec(lines[first]!) : null;
  const narrator = inline ? worldBlockLabel(inline[1]!) : null;
  if (inline && (narrator?.kind === "systemPrompt" || narrator?.kind === "postHistory")) {
    return {
      label: narrator,
      content: [inline[2]!, ...lines.slice(first + 1)].join("\n").trim(),
    };
  }
  // Bez etykiety, ale z nagłówkiem wpisu (Type / Keys): wpis, nazwa z kluczy.
  if (!inner && !block.labeled && startsWithEntryHeader(block.content)) {
    return { label: { kind: "entry", title: "" }, content: block.content };
  }
  return inner
    ? {
        label: inner,
        content: lines
          .slice(first + 1)
          .join("\n")
          .trim(),
      }
    : null;
}

/**
 * Kreator świata: wyjmuje z `blocks` wpisy lorebooka, narratora i warianty startu. Blok bez
 * etykiety na początku odpowiedzi po uciętym bloku świata („continue”) go kontynuuje.
 */
function extractWorldBlocks(
  blocks: Block[],
  previous: string | undefined,
  result: ParsedCard,
  warnings: Set<ParseWarning>,
  fallbackCategory: EntryCategory | undefined,
): void {
  const found: { label: WorldBlockLabel; content: string; closed: boolean }[] = [];
  const cutBlock = previous ? extractBlocks(previous).blocks.at(-1) : undefined;
  const cut = cutBlock && !cutBlock.closed ? worldLabelOf(cutBlock) : null;
  const head = blocks[0];
  if (cut && head && !head.labeled && !worldLabelOf(head)) {
    found.push({
      label: cut.label,
      content: joinContinuation(cut.content, head.content),
      closed: head.closed,
    });
    blocks.splice(0, 1);
    warnings.add("continuation_merged");
  }
  for (let i = 0; i < blocks.length; i++) {
    const world = worldLabelOf(blocks[i]!);
    if (!world) continue;
    // Nagłówek wpisu (Keys / Type) w jednym bloku, treść w następnym bloku bez etykiety (test
    // autora 2026-12-07 na Lemonade, frakcje świata „Aetheron”).
    const next = blocks[i + 1];
    if (
      world.label.kind === "entry" &&
      entryHeaderOnly(world.content) &&
      next &&
      !next.labeled &&
      !worldLabelOf(next)
    ) {
      found.push({
        label: world.label,
        content: `${world.content.trim()}\n\n${next.content.trim()}`,
        closed: next.closed,
      });
      blocks.splice(i, 2);
      i--;
      continue;
    }
    found.push({ ...world, closed: blocks[i]!.closed });
    blocks.splice(i, 1);
    i--;
  }
  for (const item of found) {
    if (!item.closed) warnings.add("truncated");
    const text = item.content.trim();
    if (!text) continue;
    switch (item.label.kind) {
      case "entry": {
        for (const part of splitEntryBlock(item.label.title, text)) {
          const entry = parseEntryBlock(part.title, part.content, fallbackCategory);
          if (entry) (result.lorebookEntries ??= []).push(entry);
        }
        break;
      }
      case "systemPrompt":
        result.systemPrompt = withOriginal(text).slice(0, CARD_LIMITS.systemPrompt);
        break;
      case "postHistory":
        result.postHistory = withOriginal(text).slice(0, CARD_LIMITS.postHistory);
        break;
      case "greeting":
        if ((result.alternateGreetings ??= []).length < CARD_LIMITS.alternateGreetings) {
          result.alternateGreetings.push(text.slice(0, CARD_LIMITS.firstMessage));
        }
        break;
    }
  }
  if ((result.alternateGreetings?.length ?? 0) > 1) result.greetingsReplaceAll = true;
}

const PERSONA_NAME = new RegExp(String.raw`^\W*${NAME_LABEL}\W*:\s*(.+)$`, "i");
const PERSON_NAME_LINE = /^\W*(?:Name|Imię)\s*:\s*\S/i;
/** Wzmianka o personie obok bloku: „persona”, „propozycja Twojej postaci”, „your character”. */
const PERSONA_MENTION = /persona|\b(?:twoj\w*|your)\s+(?:posta(?:ć|ci)|character|bohater\w*)/i;

/**
 * Kreator świata: persona bez etykiety „User Persona” - blok zaczynający się od „Name: X”
 * (bez nagłówków wpisu), a tekst obok mówi o personie (test na Lemonade 2026-12-08, „Tobias”).
 */
function unlabeledPersona(blocks: Block[], outside: string[]): Block | undefined {
  if (!PERSONA_MENTION.test(outside.join("\n"))) return undefined;
  return blocks.find((b) => {
    if (b.labeled) return false;
    const lines = b.content.split("\n").filter((l) => l.trim());
    return (
      lines.length > 1 &&
      PERSON_NAME_LINE.test(lines[0]!) &&
      !lines.slice(1, 4).some((l) => startsWithEntryHeader(l))
    );
  });
}

/**
 * Blok „User Persona”: pierwsza linia „Name: …” (albo „Imię: …”) i opis persony. Bez linii
 * z imieniem cały blok jest opisem (imię wpisze użytkownik).
 */
export function parsePersonaBlock(content: string): UserPersona | undefined {
  const lines = content.trim().split("\n");
  const name = PERSONA_NAME.exec(lines[0] ?? "")?.[1];
  const description = (name ? lines.slice(1) : lines).join("\n").trim();
  if (!name && !description) return undefined;
  return {
    name: stripMarkdown(name ?? "")
      .replace(/^["„“]|["”]$/g, "")
      .slice(0, PERSONA_LIMITS.name),
    description: description.slice(0, PERSONA_LIMITS.description),
  };
}

function finish(result: ParsedCard, warnings: Set<ParseWarning>): ParsedCard {
  if (result.description) {
    result.description = splitLikesLine(result.description);
    const name = extractName(result.description);
    if (name) result.name = name;
  }

  for (const key of ["description", "firstMessage", "relationshipsTrim", "name"] as const) {
    const value = result[key];
    if (value === undefined) continue;
    const fixed = fixMacros(value);
    if (fixed.changed) {
      result[key] = fixed.text;
      warnings.add("macros_fixed");
    }
  }
  for (const key of ["systemPrompt", "postHistory"] as const) {
    const value = result[key];
    if (value === undefined) continue;
    const fixed = fixMacros(value);
    if (fixed.changed) {
      result[key] = fixed.text;
      warnings.add("macros_fixed");
    }
  }
  if (result.alternateGreetings) {
    result.alternateGreetings = result.alternateGreetings.map((g) => {
      const fixed = fixMacros(g);
      if (fixed.changed) warnings.add("macros_fixed");
      return fixed.text;
    });
  }
  if (result.lorebookEntries) {
    result.lorebookEntries = result.lorebookEntries.map((e) => {
      const fixed = fixMacros(e.fields.content);
      if (fixed.changed) warnings.add("macros_fixed");
      return { ...e, fields: { ...e.fields, content: fixed.text } };
    });
  }
  if (result.userPersona) {
    const fixed = fixMacros(result.userPersona.description);
    if (fixed.changed) {
      result.userPersona = { ...result.userPersona, description: fixed.text };
      warnings.add("macros_fixed");
    }
  }

  result.warnings = [...warnings];
  return result;
}
