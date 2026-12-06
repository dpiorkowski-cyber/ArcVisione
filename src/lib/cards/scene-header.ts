import { z } from "zod";

// Znacznik sceny: pierwsza linia First Message, np.
// [🕰️ 08:00 | 🗓️ Day 1, Friday, 1 May 2026 (AD) | 📍 Cafe | ☀️ Sunny, 15°C]
// Model uzupełnia wszystkie pola (parametr recipe `scene_header`); wersja „stała” ma
// stałą godzinę, datę i pogodę, a miejsce i erę bierze z wersji modelu.
// Czyste funkcje bez importów serwerowych (klient i serwer).

export const sceneHeaderStyles = ["modern", "fantasy", "off"] as const;
export const sceneHeaderStyleSchema = z.enum(sceneHeaderStyles);
export type SceneHeaderStyle = z.infer<typeof sceneHeaderStyleSchema>;

export const sceneVariants = ["model", "fixed"] as const;
export const sceneVariantSchema = z.enum(sceneVariants);
export type SceneVariant = z.infer<typeof sceneVariantSchema>;

export const SCENE_HEADER_MAX = 500;
export const PLACE_PLACEHOLDER = "[Insert Place]";
export const ERA_PLACEHOLDER = "[Insert Era]";

export interface SceneHeader {
  line: string;
  style: "modern" | "fantasy";
  place: string | null;
  era: string | null;
}

// 🕰 (U+1F570) z opcjonalnym selektorem wariantu; modele często gubią U+FE0F.
const HEADER_START = /^\[\s*\u{1F570}️?/u;
const PLACE_EMOJI = /^\u{1F4CD}️?\s*/u;
const DATE_EMOJI = /^\u{1F5D3}️?\s*/u;
const MODERN_ERAS = /^(AD|A\.D\.|CE|C\.E\.|n\.\s*e\.)$/i;

/** Rozpoznaje znacznik w pierwszej niepustej linii First Message. */
export function splitSceneHeader(firstMessage: string): {
  header: SceneHeader | null;
  body: string;
} {
  const match = /^\s*([^\n]*)(?:\n|$)/.exec(firstMessage);
  const line = match?.[1].trim() ?? "";
  if (!HEADER_START.test(line) || !line.endsWith("]") || line.length > SCENE_HEADER_MAX) {
    return { header: null, body: firstMessage };
  }
  const body = firstMessage.slice(match![0].length).replace(/^\s*\n/, "");
  const parts = line
    .slice(1, -1)
    .split("|")
    .map((p) => p.trim());
  const placePart = parts.find((p) => PLACE_EMOJI.test(p));
  const datePart = parts.find((p) => DATE_EMOJI.test(p)) ?? parts[1] ?? "";
  // Era = ostatni nawias w dacie: „1 May 2026 (AD)”, „1 May 1000 (Age of Embers)”.
  const era = /\(([^()]+)\)\s*$/.exec(datePart)?.[1].trim() ?? null;
  const place = placePart?.replace(PLACE_EMOJI, "").trim() || null;
  return {
    header: {
      line,
      style: era && !MODERN_ERAS.test(era) ? "fantasy" : "modern",
      place,
      era,
    },
    body,
  };
}

/** Znacznik ze stałymi wartościami; miejsce i era z modelu albo do uzupełnienia. */
export function fixedSceneHeader(
  style: "modern" | "fantasy",
  place?: string | null,
  era?: string | null,
): string {
  const where = place?.trim() || PLACE_PLACEHOLDER;
  const date =
    style === "modern"
      ? "1 May 2026 (AD)"
      : `1 May 1000 (${era?.trim() && !MODERN_ERAS.test(era.trim()) ? era.trim() : ERA_PLACEHOLDER})`;
  return `[🕰️ 08:00 | 🗓️ Day 1, Friday, ${date} | 📍 ${where} | ☀️ Sunny, 15°C]`;
}

/** Wersja stała dla rozpoznanego znacznika (zachowuje jego styl, miejsce i erę). */
export function fixedVersionOf(header: SceneHeader): string {
  return fixedSceneHeader(header.style, header.place, header.era);
}

/** Ustawia (albo z `null` usuwa) znacznik na początku First Message. */
export function withSceneHeader(firstMessage: string, line: string | null): string {
  const { body } = splitSceneHeader(firstMessage);
  const rest = body.replace(/^\s+/, "");
  if (!line) return rest;
  return rest ? `${line}\n\n${rest}` : line;
}

/**
 * Wariant znacznika w First Message: `model` (wersja modelu) albo `fixed` (stałe wartości).
 * Bez znacznika w tekście zostaje bez zmian; `model` bez zapamiętanej wersji modelu też.
 */
export function applySceneVariant(
  firstMessage: string,
  variant: SceneVariant,
  modelLine: string | null,
): string {
  const { header } = splitSceneHeader(firstMessage);
  if (!header) return firstMessage;
  if (variant === "model")
    return modelLine ? withSceneHeader(firstMessage, modelLine) : firstMessage;
  const model = modelLine ? splitSceneHeader(modelLine).header : null;
  // Miejsce i era: z wersji modelu, chyba że autor wpisał je w znaczniku ręcznie.
  const source = header.line === modelLine || !model ? header : model;
  return withSceneHeader(firstMessage, fixedVersionOf({ ...source, style: header.style }));
}

/** Który wariant jest teraz w tekście (`custom` = znacznik zmieniony ręcznie). */
export function currentSceneVariant(
  firstMessage: string,
  modelLine: string | null,
): SceneVariant | "custom" | null {
  const { header } = splitSceneHeader(firstMessage);
  if (!header) return null;
  if (modelLine && header.line === modelLine) return "model";
  const model = modelLine ? splitSceneHeader(modelLine).header : null;
  if (header.line === fixedVersionOf(model ?? header) || header.line === fixedVersionOf(header)) {
    return "fixed";
  }
  return "custom";
}

/**
 * Styl znacznika w First Message karty (`off` = bez znacznika). Domyślny styl w formularzu
 * modyfikatora / FM Buildera: inaczej model zamieniał znacznik karty fantasy na modern.
 */
export function sceneStyleOf(firstMessage: string): SceneHeaderStyle {
  return splitSceneHeader(firstMessage).header?.style ?? "off";
}

/** Znacznik od modelu w tekście First Message (do zapamiętania), inaczej `null`. */
export function modelSceneLine(firstMessage: string): string | null {
  return splitSceneHeader(firstMessage).header?.line ?? null;
}
