import { crc32 } from "node:zlib";

// Minimalna obsługa chunków PNG (bez zewnętrznych bibliotek): odczyt, zapis,
// osadzenie karty w chunku tEXt `chara` (format SillyTavern: base64 z JSON-a).

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHARA_KEYWORDS = new Set(["chara", "ccv3"]);

export interface PngChunk {
  type: string;
  data: Buffer;
}

export function readChunks(png: Buffer): PngChunk[] {
  if (png.length < 8 || !png.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error("To nie jest plik PNG");
  }
  const chunks: PngChunk[] = [];
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (end > png.length) throw new Error("Uszkodzony PNG: chunk poza plikiem");
    const data = png.subarray(offset + 8, offset + 8 + length);
    const crc = png.readUInt32BE(offset + 8 + length);
    if (crc32(png.subarray(offset + 4, offset + 8 + length)) !== crc) {
      throw new Error(`Uszkodzony PNG: zła suma kontrolna chunka ${type}`);
    }
    chunks.push({ type, data });
    offset = end;
    if (type === "IEND") break;
  }
  if (chunks.at(-1)?.type !== "IEND") throw new Error("Uszkodzony PNG: brak IEND");
  return chunks;
}

export function encodeChunks(chunks: PngChunk[]): Buffer {
  const parts: Buffer[] = [SIGNATURE];
  for (const { type, data } of chunks) {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
    parts.push(head, data, crc);
  }
  return Buffer.concat(parts);
}

function textKeyword(chunk: PngChunk): string | null {
  if (chunk.type !== "tEXt" && chunk.type !== "iTXt" && chunk.type !== "zTXt") return null;
  const zero = chunk.data.indexOf(0);
  return zero === -1 ? null : chunk.data.toString("latin1", 0, zero);
}

function textChunk(keyword: string, json: string): PngChunk {
  const payload = Buffer.from(json, "utf8").toString("base64");
  return {
    type: "tEXt",
    data: Buffer.concat([Buffer.from(`${keyword}\0`, "latin1"), Buffer.from(payload, "latin1")]),
  };
}

/**
 * Osadza JSON karty w chunku tEXt `chara` (V2) i opcjonalnie `ccv3` (V3) przed IEND, usuwając
 * wcześniejsze karty. Kolejność jak w SillyTavern: `chara`, potem `ccv3`.
 */
export function embedCharaJson(png: Buffer, json: string, ccv3Json?: string): Buffer {
  const chunks = readChunks(png).filter((c) => {
    const keyword = textKeyword(c);
    return keyword === null || !CHARA_KEYWORDS.has(keyword.toLowerCase());
  });
  const cards = [textChunk("chara", json), ...(ccv3Json ? [textChunk("ccv3", ccv3Json)] : [])];
  const iend = chunks.length - 1;
  return encodeChunks([...chunks.slice(0, iend), ...cards, chunks[iend]]);
}

/**
 * Odczytuje JSON karty z chunku tEXt `chara` (V2), a gdy go brak - z `ccv3` (Character
 * Card V3, nowsze wersje SillyTavern). Null, gdy PNG nie ma karty.
 */
export function extractCharaJson(png: Buffer): string | null {
  let fallback: string | null = null;
  for (const chunk of readChunks(png)) {
    if (chunk.type !== "tEXt") continue;
    const keyword = textKeyword(chunk)?.toLowerCase();
    if (keyword !== "chara" && keyword !== "ccv3") continue;
    const base64 = chunk.data.toString("latin1", chunk.data.indexOf(0) + 1);
    const json = Buffer.from(base64, "base64").toString("utf8");
    if (keyword === "chara") return json;
    fallback ??= json;
  }
  return fallback;
}
