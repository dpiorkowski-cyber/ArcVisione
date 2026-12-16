import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, encryptionKey, secretHint } from "@/lib/crypto";

const KEY = "sk-or-v1-0123456789abcdefSECRETMIDDLEa3F9";

describe("crypto", () => {
  it("round-trip z kluczem z env", () => {
    expect(encryptionKey()).toHaveLength(32);
    const secret = encryptSecret(KEY);
    expect(decryptSecret(secret)).toBe(KEY);
    expect(Buffer.from(secret.cipher).toString("utf8")).not.toContain("SECRET");
    expect(secret.iv).toHaveLength(12);
    expect(secret.tag).toHaveLength(16);
  });

  it("inny IV i szyfrogram przy każdym szyfrowaniu", () => {
    const a = encryptSecret(KEY);
    const b = encryptSecret(KEY);
    expect(Buffer.from(a.iv).equals(Buffer.from(b.iv))).toBe(false);
    expect(Buffer.from(a.cipher).equals(Buffer.from(b.cipher))).toBe(false);
  });

  it("podmieniony tag albo szyfrogram = błąd", () => {
    const secret = encryptSecret(KEY);
    const tag = new Uint8Array(secret.tag);
    tag[0] ^= 1;
    expect(() => decryptSecret({ ...secret, tag })).toThrow();
    const cipher = new Uint8Array(secret.cipher);
    cipher[0] ^= 1;
    expect(() => decryptSecret({ ...secret, cipher })).toThrow();
  });

  it("zły klucz = błąd", () => {
    const secret = encryptSecret(KEY);
    expect(() => decryptSecret(secret, randomBytes(32))).toThrow();
  });

  it("maska nie zawiera środka klucza", () => {
    expect(secretHint(KEY)).toBe("sk-...a3F9");
    expect(secretHint(KEY)).not.toContain("SECRET");
    expect(secretHint("abcdEFGHijklmnop")).toBe("...mnop");
    expect(secretHint("short123")).toBe("...23");
  });
});
