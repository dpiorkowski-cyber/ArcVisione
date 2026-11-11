import { CARD_LIMITS, type ParseWarning, type PhaseState, type PhaseStatus } from "./schema";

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
  phaseStatus?: PhaseStatus;
  warnings: ParseWarning[];
}

type BlockKind = "description" | "continuation" | "firstMessage" | "relationships" | "unknown";

interface Block {
  label: string;
  content: string;
  closed: boolean;
  tokenEstimate?: number;
  kind: BlockKind;
}

const FENCE_OPEN = /^\s*```\s*([\w-]*)\s*$/;
const FENCE_CLOSE = /^\s*```\s*$/;
const TOKEN_LINE =
  /^\W*(?:estimated\s+)?(?:token\s+count|tokens?|token\s+estimate|liczba\s+tokenów|szacowana\s+liczba\s+tokenów)\W*[:~≈]?\s*~?\s*(\d[\d,. ]*)\b|^\W*~?\s*(\d[\d,. ]*)\s+tokens?\b/i;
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

function tokenEstimateOf(line: string): number | undefined {
  const m = TOKEN_LINE.exec(stripMarkdown(line));
  if (!m) return undefined;
  return parseNumber(m[1] ?? m[2] ?? "");
}

function classifyLabel(label: string): BlockKind {
  const l = stripMarkdown(label).toLowerCase();
  // Etykieta to krótka linia, nie zdanie komentarza („Oto gotowa karta i wiadomość…”).
  if (l.length > 40 || /[.!?]$/.test(l)) return "unknown";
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
  return "firstMessage";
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
        blocks.push(finishBlock(current.labelLines, current.lines, true));
        current = null;
        pendingLabel = [];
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
  if (current) blocks.push(finishBlock(current.labelLines, current.lines, false));
  return { blocks, outside };
}

function finishBlock(labelLines: string[], lines: string[], closed: boolean): Block {
  let tokenEstimate: number | undefined;
  for (const l of labelLines) tokenEstimate ??= tokenEstimateOf(l);

  // Linia z liczbą tokenów bywa pierwszą linią bloku: wycinamy ją z treści.
  const body = [...lines];
  const first = body.findIndex((l) => l.trim());
  if (first !== -1) {
    const inner = tokenEstimateOf(body[first]);
    if (inner !== undefined) {
      tokenEstimate ??= inner;
      body.splice(0, first + 1);
    }
  }
  const content = body.join("\n").trim();
  const label = labelLines.filter((l) => tokenEstimateOf(l) === undefined).at(-1) ?? "";
  const byLabel = classifyLabel(label);
  const byContent = classifyContent(content);
  // Treść z [Overview]/[Basic Info] lub kontynuacją rozstrzyga niezależnie od etykiety.
  const strong = byContent === "continuation" || /^\s*\[(?:Overview|Basic Info)\]/im.test(content);
  const kind = strong ? byContent : byLabel !== "unknown" ? byLabel : byContent;
  return { label, content, closed, tokenEstimate, kind };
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

function splitTagList(text: string): string[] {
  const parts = text.includes(",") ? text.split(",") : text.split(/\s+(?=#)|\s*\|\s*/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function extractTags(outsideLines: string[]): string[] | undefined {
  // 1) Linia z etykietą „tags”.
  for (const line of outsideLines) {
    const m = /^\W*(?:suggested\s+)?(?:tags|tagi|sugerowane\s+tagi)\W*?:\s*(.+)$/i.exec(
      stripMarkdown(line),
    );
    if (m) {
      const tags = uniqueTags(splitTagList(m[1]));
      if (tags.length) return tags;
    }
  }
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

export function extractName(description: string): string | undefined {
  const named = /^\W*Name\W*:\s*(.+)$/im.exec(description);
  const basic = /\[Basic Info\][ \t]*(?:Name\s*:\s*)?([^\n]+)/i.exec(description);
  const raw = named?.[1] ?? basic?.[1];
  if (!raw) return undefined;
  const name = stripMarkdown(raw.split(/\s+\/\s+|\s*\|\s*|;/)[0]).replace(/[.,]$/, "");
  if (!name || name.length > CARD_LIMITS.name || /^(Aliases|Age|Gender)\b/i.test(name)) {
    return undefined;
  }
  return name;
}

const PHASE_STATES: [RegExp, PhaseState][] = [
  [/^(ok|done|✓|✔|approved|gotowe)$/i, "ok"],
  [/^(draft|szkic|in progress|wip)$/i, "draft"],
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
        ? { label: words.slice(0, -1).join(" ").slice(0, 100), state }
        : { label: segment.slice(0, 100), state: "other" as const };
    });
  return { raw: raw.slice(0, 1000), items };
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

/**
 * Parsuje jedną odpowiedź modelu. `previous` = poprzednia odpowiedź modelu,
 * potrzebna do sklejenia Description po ucięciu i „continue”.
 */
export function parseAssistantMessage(content: string, previous?: string): ParsedCard {
  const warnings = new Set<ParseWarning>();
  const result: ParsedCard = { warnings: [] };
  const { blocks, outside } = extractBlocks(content);

  const phaseStatus = extractPhaseStatus(content);
  if (phaseStatus) result.phaseStatus = phaseStatus;

  if (blocks.length === 0) {
    result.warnings = ["no_blocks"];
    return result;
  }

  const description = blocks.find((b) => b.kind === "description");
  const continuation = blocks.find((b) => b.kind === "continuation");
  const firstMessage = blocks.find((b) => b.kind === "firstMessage" && b !== description);
  const relationships = blocks.find((b) => b.kind === "relationships");

  if (description) {
    result.description = description.content;
    if (description.tokenEstimate) result.tokenEstimate = description.tokenEstimate;
    if (!description.closed) warnings.add("truncated");
  } else if (continuation) {
    const prev = previous ? extractBlocks(previous).blocks : [];
    const cut = prev.find((b) => b.kind === "description" && !b.closed);
    if (cut) {
      result.description = `${cut.content}\n\n${continuation.content}`;
      if (cut.tokenEstimate) result.tokenEstimate = cut.tokenEstimate;
      warnings.add("continuation_merged");
    } else {
      warnings.add("partial_description");
    }
  }

  if (firstMessage) {
    result.firstMessage = firstMessage.content;
    if (!firstMessage.closed) warnings.add("truncated");
  }
  if (relationships) result.relationshipsTrim = relationships.content;

  if (result.description) {
    const name = extractName(result.description);
    if (name) result.name = name;
  }

  const tags = extractTags(outside);
  if (tags && (result.description || result.firstMessage)) result.tags = tags;

  for (const key of ["description", "firstMessage", "relationshipsTrim", "name"] as const) {
    const value = result[key];
    if (value === undefined) continue;
    const fixed = fixMacros(value);
    if (fixed.changed) {
      result[key] = fixed.text;
      warnings.add("macros_fixed");
    }
  }

  result.warnings = [...warnings];
  return result;
}
