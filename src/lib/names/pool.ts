import { INVENTED_SYLLABLES, NAME_CULTURES, OVERUSED_NAMES } from "./data";

// Losowa pula imion dla modelu (parametr recipe `name_pool`, wypełniany wyłącznie przez serwer,
// raz na sesję). Model bez puli wybiera w kółko te same imiona (Elara, Aldric, Voss).

export const POOL_CULTURES = 4;
export const NAMES_PER_LIST = 5;
export const INVENTED_COUNT = 8;

type Rng = () => number;

function pick<T>(items: readonly T[], count: number, rng: Rng): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, count);
}

/** Wymyślone imię z sylab (2-3 sylaby), bez imion z listy wytartych. */
export function inventedName(rng: Rng): string {
  const { start, middle, end } = INVENTED_SYLLABLES;
  for (;;) {
    const parts: string[] = [pick(start, 1, rng)[0]!];
    if (rng() < 0.5) parts.push(pick(middle, 1, rng)[0]!);
    parts.push(pick(end, 1, rng)[0]!);
    const name = parts.join("");
    if (!OVERUSED_NAMES.some((o) => name.toLowerCase().includes(o.toLowerCase()))) return name;
  }
}

/** Tekst parametru `name_pool`: kilka losowych kultur, wymyślone imiona i lista wytartych. */
export function namePoolText(rng: Rng = Math.random): string {
  const cultures = pick(NAME_CULTURES, POOL_CULTURES, rng).map(
    (c) =>
      `- ${c.label}: women ${pick(c.female, NAMES_PER_LIST, rng).join(", ")}; men ${pick(
        c.male,
        NAMES_PER_LIST,
        rng,
      ).join(", ")}; family names ${pick(c.family, NAMES_PER_LIST, rng).join(", ")}`,
  );
  const invented = new Set<string>();
  while (invented.size < INVENTED_COUNT) invented.add(inventedName(rng));
  return [
    "NAME POOL (picked at random for this session):",
    ...cultures,
    `- Invented: ${[...invented].join(", ")}`,
    `Overused names, never use them, not even as part of a name: ${OVERUSED_NAMES.join(", ")}.`,
  ].join("\n");
}
