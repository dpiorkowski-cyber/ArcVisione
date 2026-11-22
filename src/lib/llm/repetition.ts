// Wykrywanie pętli powtórzeń w strumieniu odpowiedzi (decyzja autora 2026-11-22, test „Juno”:
// model po „ok” pisał „Atti,Atti,Atti…” i „Empty block. empty block.” aż do limitu tokenów).
// Czyste funkcje, sprawdzają tylko koniec tekstu, więc wołanie co kilkaset znaków jest tanie.

/** Ile ostatnich słów sprawdzać i ile najwyżej różnych słów to już pętla. */
const WINDOW_WORDS = 80;
const MAX_DISTINCT = 16;
/** Ta sama niepusta linia tyle razy pod rząd (na końcu tekstu) to pętla. */
const REPEATED_LINES = 8;
const TAIL_CHARS = 4000;

/**
 * Czy koniec tekstu to pętla powtórzeń: wśród ostatnich 80 słów najwyżej 16 różnych (zwykła
 * proza, listy tagów i opcje mają ich kilkadziesiąt) albo 8 tych samych linii pod rząd.
 * Bloki kodu i znaczniki markdown nie są wyjątkiem - model w nich też nie powtarza się tak długo.
 */
export function looksLikeLoop(text: string): boolean {
  const tail = text.slice(-TAIL_CHARS);
  const words = tail
    .toLowerCase()
    .split(/[\s,;|]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
  if (words.length >= WINDOW_WORDS) {
    const window = words.slice(-WINDOW_WORDS);
    if (new Set(window).size <= MAX_DISTINCT) return true;
  }
  const lines = tail
    .split("\n")
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean)
    // Ostatnia linia może być jeszcze w trakcie pisania.
    .slice(0, -1);
  if (lines.length >= REPEATED_LINES) {
    const last = lines.slice(-REPEATED_LINES);
    if (last[0]!.length >= 3 && last.every((l) => l === last[0])) return true;
  }
  return false;
}

/** Sprawdza tekst co `every` nowych znaków (nie przy każdym tokenie). */
export function loopDetector(every = 200) {
  let text = "";
  let checkedAt = 0;
  return {
    push(chunk: string): boolean {
      text += chunk;
      if (text.length - checkedAt < every) return false;
      checkedAt = text.length;
      return looksLikeLoop(text);
    },
    reset() {
      text = "";
      checkedAt = 0;
    },
  };
}
