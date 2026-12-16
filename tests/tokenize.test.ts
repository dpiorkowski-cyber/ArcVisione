import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Licznik tokenów Description przez tokenizer Lemonade (POST /tokenize), z przybliżeniem
// znaki/4 w trybie mock i przy błędzie. fetch podmieniony - bez sieci.

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("LOCAL_LLM_MODE", "lemonade");
});
afterEach(() => vi.unstubAllEnvs());

const okFetch = (tokens: number, seen: { url: string; body: unknown }[] = []) =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return Response.json({ tokens: Array.from({ length: tokens }, (_, i) => i) });
  }) as typeof fetch;

describe("countTokens", () => {
  it("liczy tokenizerem Lemonade (model z env, tekst bez zmian)", async () => {
    const { countTokens } = await import("@/lib/llm/tokenize");
    const seen: { url: string; body: unknown }[] = [];
    const result = await countTokens("[Overview] {{char}} is here.", {
      fetchImpl: okFetch(7, seen),
    });
    expect(result).toEqual({ count: 7, exact: true });
    expect(seen[0].url).toMatch(/\/tokenize$/);
    expect(seen[0].body).toEqual({ model: "test-model", content: "[Overview] {{char}} is here." });
  });

  it("błąd albo zła odpowiedź = przybliżenie, potem przerwa bez zapytań", async () => {
    const { countTokens } = await import("@/lib/llm/tokenize");
    let calls = 0;
    const failing = (async () => {
      calls++;
      return new Response("nope", { status: 500 });
    }) as typeof fetch;
    let t = 1_000_000;
    const now = () => t;
    expect(await countTokens("abcdefgh", { fetchImpl: failing, now })).toEqual({
      count: 2,
      exact: false,
    });
    expect(await countTokens("abcdefgh", { fetchImpl: okFetch(5), now })).toEqual({
      count: 2,
      exact: false,
    });
    expect(calls).toBe(1);
    t += 31_000;
    expect(await countTokens("abcdefgh", { fetchImpl: okFetch(5), now })).toEqual({
      count: 5,
      exact: true,
    });
    const bad = (async () => Response.json({ count: 3 })) as typeof fetch;
    t += 31_000;
    expect((await countTokens("abcd", { fetchImpl: bad, now })).exact).toBe(false);
  });

  it("tryb mock i pusty tekst: przybliżenie bez zapytania", async () => {
    vi.stubEnv("LOCAL_LLM_MODE", "mock");
    const { countTokens } = await import("@/lib/llm/tokenize");
    let calls = 0;
    const spy = (async () => {
      calls++;
      return Response.json({ tokens: [1] });
    }) as typeof fetch;
    expect(await countTokens("abcdefgh", { fetchImpl: spy })).toEqual({ count: 2, exact: false });
    expect(await countTokens("   ", { fetchImpl: spy })).toEqual({ count: 1, exact: false });
    expect(calls).toBe(0);
  });
});
