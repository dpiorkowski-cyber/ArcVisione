// Mały parser markdownu odpowiedzi modelu w czacie kreatora (prośba autora 2026-11-22).
// Zwraca strukturę danych renderowaną jako zwykłe elementy React (bez HTML z tekstu modelu,
// bez `dangerouslySetInnerHTML`). Obsługuje tylko to, czego używają modele w wywiadzie:
// nagłówki, linie `---`, bloki ```, pogrubienie, kursywę, `kod` i listy / opcje A) B) C).
// Pojedyncze nowe linie zostają (jak dotąd w czacie). Pytanie i jego opcje tworzą jeden
// zwarty blok (także gdy model rozdzielił opcje pustymi liniami), a następne pytanie albo
// akapit ma odstęp.

export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "code"; text: string };

export interface MdLine {
  /** Znacznik opcji / punktu listy („A)”, „1.”, „•”) albo null dla zwykłej linii. */
  marker: string | null;
  inline: Inline[];
}

export type MdBlock =
  | { type: "heading"; level: number; inline: Inline[] }
  | { type: "hr" }
  | { type: "code"; text: string }
  /** Zwarty blok linii: akapit albo pytanie z opcjami. */
  | { type: "lines"; lines: MdLine[] };

const FENCE = /^\s*```/;
const HEADING = /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/;
const HR = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
/** Opcja A) / A. , punkt „- ”, „* ”, „• ” albo „1. ” / „1) ” (bez pogrubienia na początku). */
const ITEM = /^\s*([A-H][).]|\d{1,2}[).]|[-*•])\s+(.*)$/;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const pattern = /\*\*(.+?)\*\*|`([^`\n]+)`|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) out.push({ type: "text", text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ type: "strong", children: parseInline(m[1]) });
    else if (m[2] !== undefined) out.push({ type: "code", text: m[2] });
    else out.push({ type: "em", children: parseInline(m[3]!) });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

/**
 * Opcja z pogrubioną literą: „**A) The Conservative Clash** — opis” albo „**A)** opis” (test
 * autora, Juno Reyes). Tylko litery: „**1. Pytanie?**” to pytanie, nie opcja.
 */
const BOLD_OPTION = /^\s*\*\*([A-H][).])\s*([^*]*?)\s*\*\*\s*(.*)$/;

/**
 * Opcja z pogrubionym słowem i literą: „**Direction A — The Infectious Socialite:** opis”,
 * „**Option B: …**” (test na Lemonade, faza 0). Tylko litery A-H.
 */
const LABELED_OPTION =
  /^\s*\*\*(?:direction|option|proposal|choice|kierunek|opcja|propozycja|wariant)\s+([A-H])\b\s*(?:[—–:.)-]\s*)?([^*]*?)\s*:?\s*\*\*\s*(.*)$/i;

/**
 * Punkt listy przed literą opcji: „- A) …”, „* B. …”, „- **C)** …” (FM Builder na Lemonade,
 * 2026-12-09) - punkt pomijany, linia to opcja.
 */
const BULLET_BEFORE_OPTION = /^\s*[-*•]\s+(?=(?:\*\*)?[A-H][).](?:\s|\*\*))/;

function parseLine(source: string): MdLine {
  const line = source.replace(BULLET_BEFORE_OPTION, "");
  const labeled = LABELED_OPTION.exec(line);
  if (labeled) {
    const [, letter, title, rest] = labeled as unknown as [string, string, string, string];
    const tail = parseInline(title ? ` ${rest}`.trimEnd() : rest);
    return {
      marker: `${letter.toUpperCase()})`,
      inline: title ? [{ type: "strong", children: parseInline(title) }, ...tail] : tail,
    };
  }
  const bold = BOLD_OPTION.exec(line);
  if (bold) {
    const [, marker, title, rest] = bold as unknown as [string, string, string, string];
    const tail = parseInline(title ? ` ${rest}`.trimEnd() : rest);
    return {
      marker,
      inline: title ? [{ type: "strong", children: parseInline(title) }, ...tail] : tail,
    };
  }
  const item = ITEM.exec(line);
  if (!item) return { marker: null, inline: parseInline(line.trim()) };
  const raw = item[1]!;
  return { marker: /^[-*•]$/.test(raw) ? "•" : raw, inline: parseInline(item[2]!) };
}

const isItem = (line: MdLine | undefined) => line !== undefined && line.marker !== null;

export function parseMarkdown(text: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: MdLine[] = [];
  /** Ostatni blok to linie zakończone opcją, oddzielone od bieżącego tylko pustymi liniami. */
  let continuesItems = false;

  const flush = () => {
    if (paragraph.length === 0) return;
    const previous = blocks.at(-1);
    // Kolejne opcje po pustej linii dołączają do pytania i poprzednich opcji.
    if (continuesItems && paragraph.every(isItem) && previous?.type === "lines") {
      previous.lines.push(...paragraph);
    } else {
      blocks.push({ type: "lines", lines: paragraph });
    }
    // Opcje mogą dołączyć po pustej linii do opcji albo do jednoliniowego pytania nad nimi.
    const block = blocks.at(-1);
    continuesItems =
      isItem(paragraph.at(-1)) || (block?.type === "lines" && block.lines.length === 1);
    paragraph = [];
  };
  const breakBlock = () => {
    flush();
    continuesItems = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (FENCE.test(line)) {
      breakBlock();
      const body: string[] = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]!); i++) body.push(lines[i]!);
      blocks.push({ type: "code", text: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      breakBlock();
      blocks.push({ type: "heading", level: heading[1]!.length, inline: parseInline(heading[2]!) });
      continue;
    }
    if (HR.test(line)) {
      breakBlock();
      blocks.push({ type: "hr" });
      continue;
    }
    const parsed = parseLine(line);
    // Zwykła linia zaraz po opcjach (następne pytanie bez pustej linii) zaczyna nowy blok.
    if (!isItem(parsed) && isItem(paragraph.at(-1))) breakBlock();
    paragraph.push(parsed);
  }
  flush();
  return blocks;
}

/** Sam tekst (bez znaczników) - do testów i liczenia linii. */
export function inlineText(inline: readonly Inline[]): string {
  return inline
    .map((n) => (n.type === "text" || n.type === "code" ? n.text : inlineText(n.children)))
    .join("");
}
