import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "@/lib/env";

// Szyfrowanie sekretów (klucze API providerów): AES-256-GCM, losowy IV 12 B.
// Jedyne miejsce w kodzie, które szyfruje / odszyfrowuje klucze. Tylko serwer.
// Jawny klucz nigdy nie trafia do bazy, odpowiedzi API, SSE ani logów.

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

export type EncryptedSecret = {
  cipher: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  tag: Uint8Array<ArrayBuffer>;
};

export class EncryptionKeyMissingError extends Error {
  constructor() {
    super(
      "APP_ENCRYPTION_KEY nie jest ustawiony (base64 32 bajtów) - wymagany do zapisu kluczy API",
    );
    this.name = "EncryptionKeyMissingError";
  }
}

/** Klucz z APP_ENCRYPTION_KEY; czytelny błąd, gdy brak. */
export function encryptionKey(): Buffer {
  const value = env().APP_ENCRYPTION_KEY;
  if (!value) throw new EncryptionKeyMissingError();
  return Buffer.from(value, "base64");
}

function bytes(buf: Buffer): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(buf.length);
  out.set(buf);
  return out;
}

export function encryptSecret(plain: string, key: Buffer = encryptionKey()): EncryptedSecret {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return { cipher: bytes(data), iv: bytes(iv), tag: bytes(cipher.getAuthTag()) };
}

/** Rzuca, gdy klucz, IV, tag albo szyfrogram się nie zgadzają (GCM). */
export function decryptSecret(secret: EncryptedSecret, key: Buffer = encryptionKey()): string {
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(secret.iv));
  decipher.setAuthTag(Buffer.from(secret.tag));
  return Buffer.concat([decipher.update(Buffer.from(secret.cipher)), decipher.final()]).toString(
    "utf8",
  );
}

/**
 * Maska klucza do UI: prefiks do pierwszego "-" (max 8 znaków) + "..." + 4 ostatnie znaki,
 * np. "sk-...a3F9". Krótkie klucze (< 12 znaków): tylko "..." + 2 ostatnie znaki.
 */
export function secretHint(key: string): string {
  const k = key.trim();
  if (k.length < 12) return `...${k.slice(-2)}`;
  const dash = k.indexOf("-");
  const prefix = dash > 0 && dash < 8 ? k.slice(0, dash + 1) : "";
  return `${prefix}...${k.slice(-4)}`;
}
