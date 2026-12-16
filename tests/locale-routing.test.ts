import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import proxy from "@/proxy";
import { routing } from "@/i18n/routing";

function visit(path: string, headers: Record<string, string> = {}) {
  return proxy(
    new NextRequest(`http://localhost:3000${path}`, {
      headers: { "sec-fetch-dest": "document", ...headers },
    }),
  );
}

function redirectPath(res: Response): string | null {
  const location = res.headers.get("location");
  return location ? new URL(location).pathname : null;
}

describe("wybór języka (proxy next-intl)", () => {
  it("gość bez ciasteczka: język z przeglądarki", async () => {
    expect(redirectPath(await visit("/", { "accept-language": "en-US,en;q=0.9" }))).toBe("/en");
    expect(redirectPath(await visit("/", { "accept-language": "pl-PL,pl;q=0.9" }))).toBe("/pl");
  });

  it("nieobsługiwany język przeglądarki: język domyślny", async () => {
    expect(redirectPath(await visit("/create", { "accept-language": "de-DE" }))).toBe(
      `/${routing.defaultLocale}/create`,
    );
  });

  it("ciasteczko z przełącznika ma pierwszeństwo przed przeglądarką", async () => {
    const res = await visit("/", { "accept-language": "pl-PL", cookie: "NEXT_LOCALE=en" });
    expect(redirectPath(res)).toBe("/en");
  });

  it("wejście na adres z innym językiem zapisuje go w ciasteczku na rok", async () => {
    const res = await visit("/en", { "accept-language": "pl-PL" });
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/NEXT_LOCALE=en/);
    expect(cookie).toMatch(/Max-Age=31536000/i);
  });
});
