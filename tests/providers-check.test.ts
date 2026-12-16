import { describe, expect, it } from "vitest";
import { ProviderCheckError, listModels, redactSecret } from "@/lib/providers/check";

// Faza 5 krok 3: test klucza i lista modeli na podmienionym fetch (bez sieci).

const KEY = "sk-test-SUPERSECRET-0123456789";

type Call = { url: string; headers: Record<string, string> };

function fakeFetch(handler: (url: string) => Response | Promise<Response>, calls: Call[] = []) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    return handler(url);
  }) as typeof fetch;
}

const models = (ids: unknown[]) => Response.json({ data: ids });

describe("listModels", () => {
  it("OpenRouter: Bearer, /auth/key i /models z context_length", async () => {
    const calls: Call[] = [];
    const list = await listModels(
      "OPENROUTER",
      KEY,
      fakeFetch(
        (url) =>
          url.endsWith("/auth/key")
            ? Response.json({ data: {} })
            : models([{ id: "b/m", context_length: 8000 }, { id: "a/m" }, { id: 5 }]),
        calls,
      ),
    );
    expect(calls.map((c) => c.url)).toEqual([
      "https://openrouter.ai/api/v1/auth/key",
      "https://openrouter.ai/api/v1/models",
    ]);
    expect(calls[0].headers.authorization).toBe(`Bearer ${KEY}`);
    expect(list).toEqual([{ id: "a/m" }, { id: "b/m", contextLength: 8000 }]);
  });

  it("OpenAI: Bearer", async () => {
    const calls: Call[] = [];
    await listModels(
      "OPENAI",
      KEY,
      fakeFetch(() => models([{ id: "gpt" }]), calls),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.openai.com/v1/models");
    expect(calls[0].headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it("Anthropic: x-api-key i anthropic-version, bez Bearer", async () => {
    const calls: Call[] = [];
    await listModels(
      "ANTHROPIC",
      KEY,
      fakeFetch(() => models([{ id: "claude" }]), calls),
    );
    expect(calls[0].url).toBe("https://api.anthropic.com/v1/models?limit=1000");
    expect(calls[0].headers["x-api-key"]).toBe(KEY);
    expect(calls[0].headers["anthropic-version"]).toBe("2023-06-01");
    expect(calls[0].headers.authorization).toBeUndefined();
  });

  it("401 / 403 -> invalid_key, bez treści odpowiedzi i klucza", async () => {
    for (const status of [401, 403]) {
      const err = await listModels(
        "OPENAI",
        KEY,
        fakeFetch(() => new Response(`bad key ${KEY}`, { status })),
      ).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ProviderCheckError);
      expect((err as ProviderCheckError).code).toBe("invalid_key");
      expect(String(err)).not.toContain("SUPERSECRET");
      expect(JSON.stringify(err)).not.toContain("SUPERSECRET");
    }
  });

  it("500 / zła odpowiedź / błąd sieci -> provider_unavailable", async () => {
    const cases = [
      fakeFetch(() => new Response(`oops ${KEY}`, { status: 500 })),
      fakeFetch(() => new Response("not json")),
      fakeFetch(() => Response.json({ nope: true })),
      fakeFetch(() => {
        throw new TypeError(`fetch failed for ${KEY}`);
      }),
    ];
    for (const f of cases) {
      const err = await listModels("OPENAI", KEY, f).catch((e: unknown) => e);
      expect((err as ProviderCheckError).code).toBe("provider_unavailable");
      expect(String(err)).not.toContain("SUPERSECRET");
    }
  });

  it("timeout", async () => {
    const hang = ((_: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;
    const err = await listModels("OPENAI", KEY, hang, 20).catch((e: unknown) => e);
    expect((err as ProviderCheckError).code).toBe("timeout");
  });

  it("redactSecret", () => {
    expect(redactSecret(`x ${KEY} y ${KEY}`, KEY)).toBe("x [redacted] y [redacted]");
  });
});
