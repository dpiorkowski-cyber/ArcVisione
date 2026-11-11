import { describe, expect, it } from "vitest";
import { isSecureRequest, signGuestId, verifyGuestCookie } from "@/lib/guest";
import { isAllowedOrigin } from "@/lib/http/origin";
import { contextUsage, estimateConversationTokens, estimateTokens } from "@/lib/llm/tokens";

const SECRET = "test-secret-0123456789";
const ID = "3f2b8c1e-9a4d-4e2f-8b7a-1c2d3e4f5a6b";

describe("cookie guest_id", () => {
  it("przyjmuje poprawnie podpisaną wartość", () => {
    expect(verifyGuestCookie(signGuestId(ID, SECRET), SECRET)).toBe(ID);
  });

  it("odrzuca podmieniony identyfikator, zły podpis i inny sekret", () => {
    const signed = signGuestId(ID, SECRET);
    const otherId = ID.replace("3f2b", "0000");
    expect(verifyGuestCookie(signed.replace(ID, otherId), SECRET)).toBeNull();
    expect(verifyGuestCookie(`${ID}.abc`, SECRET)).toBeNull();
    expect(verifyGuestCookie(signed, "other-secret-0123456789")).toBeNull();
    expect(verifyGuestCookie("not-a-uuid.xyz", SECRET)).toBeNull();
    expect(verifyGuestCookie(undefined, SECRET)).toBeNull();
  });

  it("flaga secure zależy od protokołu", () => {
    expect(isSecureRequest(new Headers({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(isSecureRequest(new Headers({ "x-forwarded-proto": "http" }))).toBe(false);
    expect(isSecureRequest(new Headers())).toBe(false);
  });
});

describe("weryfikacja Origin", () => {
  const allowed = ["http://192.168.1.10:3000", "https://pc.tail.ts.net"];

  it("przepuszcza originy z APP_ORIGINS i loopback", () => {
    expect(isAllowedOrigin("https://pc.tail.ts.net", allowed)).toBe(true);
    expect(isAllowedOrigin("http://192.168.1.10:3000", allowed)).toBe(true);
    expect(isAllowedOrigin("http://localhost:3000", allowed)).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:3000", allowed)).toBe(true);
  });

  it("blokuje obce, brakujące i podszywające się originy", () => {
    expect(isAllowedOrigin("https://evil.example", allowed)).toBe(false);
    expect(isAllowedOrigin(null, allowed)).toBe(false);
    expect(isAllowedOrigin("null", allowed)).toBe(false);
    expect(isAllowedOrigin("http://pc.tail.ts.net", allowed)).toBe(false);
    expect(isAllowedOrigin("http://localhost.evil.example", allowed)).toBe(false);
    expect(isAllowedOrigin("https://localhost:3000", allowed)).toBe(false);
  });
});

describe("licznik tokenów", () => {
  it("szacuje ~4 znaki na token", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
    expect(estimateConversationTokens([{ content: "abcd" }, { content: "" }])).toBe(9);
  });

  it("ostrzega od 80% okna", () => {
    expect(contextUsage(799, 1000).warn).toBe(false);
    expect(contextUsage(800, 1000).warn).toBe(true);
  });
});
