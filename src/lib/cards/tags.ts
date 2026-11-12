import { CARD_LIMITS } from "./schema";

// Tagi wpisywane ręcznie i pisane przez model (Faza 4.1): po przecinku („noir, slow burn”)
// albo jako hashtagi rozdzielone spacją („#noir #slowburn”), także mieszane
// („#noir #mystery, slow burn”). Bez importów serwerowych: używane także w UI.

/** Dzieli tekst na tagi (bez `#`, bez pustych). Nie skraca i nie usuwa duplikatów. */
export function splitTagInput(text: string): string[] {
  return text
    .split(/[,|]/)
    .flatMap((segment) => (segment.includes("#") ? segment.split(/\s+(?=#)/) : [segment]))
    .map((tag) => tag.trim().replace(/^#+/, "").trim())
    .filter(Boolean);
}

/** Tagi z pola formularza: jak `splitTagInput`, z limitami karty i bez duplikatów. */
export function parseTagField(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of splitTagInput(text)) {
    const value = tag.slice(0, CARD_LIMITS.tag);
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length === CARD_LIMITS.tags) break;
  }
  return out;
}
