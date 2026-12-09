import path from "node:path";
import sharp from "sharp";
import { MONOGRAM_NAME_MAX } from "./monogram-url";
import { CARD_IMAGE_HEIGHT, CARD_IMAGE_WIDTH } from "./process";

// Monogram karty bez obrazu (Faza 5.2, M1): inicjały imienia na tle w kolorze wyliczonym z
// nazwy. Ten sam obraz w aplikacji (`/api/monogram`) i w eksportowanym PNG (decyzja autora
// 2026-12-09). Font Geist (OFL) z zależności Next - bez kopii w repo; gdy go brak, Pango
// bierze font systemowy.

const FONT_FILE = path.join(
  process.cwd(),
  "node_modules",
  "next",
  "dist",
  "compiled",
  "@vercel",
  "og",
  "Geist-Regular.ttf",
);

const INITIAL = /[\p{L}\p{N}]/u;

/** Inicjały: pierwsza litera / cyfra pierwszego i ostatniego słowa (max 2), „?” gdy brak. */
export function monogramInitials(name: string): string {
  const words = name
    .normalize("NFC")
    .slice(0, MONOGRAM_NAME_MAX)
    .split(/[\s_\-.,;:/|]+/)
    .map((word) => Array.from(word).find((ch) => INITIAL.test(ch)))
    .filter((ch): ch is string => Boolean(ch));
  if (words.length === 0) return "?";
  const picked = words.length === 1 ? [words[0]] : [words[0], words[words.length - 1]];
  return picked.map((ch) => ch.toLocaleUpperCase()).join("");
}

/** Odcień 0-359 z nazwy (stały dla tej samej nazwy, bez względu na wielkość liter). */
export function monogramHue(name: string): number {
  const key = name.normalize("NFC").trim().toLocaleLowerCase().slice(0, MONOGRAM_NAME_MAX);
  let hash = 5381;
  for (const ch of key) hash = ((hash * 33) ^ ch.codePointAt(0)!) >>> 0;
  return hash % 360;
}

function escapeMarkup(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function render(initials: string, hue: number): Promise<Buffer> {
  const w = CARD_IMAGE_WIDTH;
  const h = CARD_IMAGE_HEIGHT;
  const background = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0" stop-color="hsl(${hue},48%,42%)"/>` +
      `<stop offset="1" stop-color="hsl(${(hue + 40) % 360},52%,22%)"/>` +
      `</linearGradient></defs>` +
      `<rect width="${w}" height="${h}" fill="url(#g)"/>` +
      `<circle cx="${w / 2}" cy="${h / 2}" r="${w * 0.36}" fill="none" ` +
      `stroke="rgba(255,255,255,0.35)" stroke-width="6"/>` +
      `</svg>`,
  );
  const text = await sharp({
    text: {
      text: `<span foreground="#ffffff">${escapeMarkup(initials)}</span>`,
      font: `Geist ${initials.length > 1 ? 190 : 230}`,
      fontfile: FONT_FILE,
      dpi: 72,
      rgba: true,
    },
  })
    .png()
    .toBuffer();
  return sharp(background)
    .composite([{ input: text, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

// Mała pamięć podręczna: klucz = inicjały + odcień, więc różnych obrazów jest niewiele.
const CACHE_MAX = 300;
const cache = new Map<string, Promise<Buffer>>();

/** Monogram jako PNG 512x768 (rozmiar obrazu karty), bez metadanych. */
export function monogramPng(name: string): Promise<Buffer> {
  const initials = monogramInitials(name);
  const hue = monogramHue(name);
  const key = `${initials}|${hue}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const png = render(initials, hue);
  png.catch(() => cache.delete(key));
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, png);
  return png;
}
