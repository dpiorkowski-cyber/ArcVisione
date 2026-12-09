import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionForUse } from "@/lib/providers/types";

// Faza 5 krok 5: gateway dla providerów publicznych. fetch podmieniony (strumień SSE w formacie
// OpenAI / Anthropic) - bez sieci. Klucz nie może trafić do błędu.

const KEY = "sk-test-GATEWAYSECRET-0123456789";

type Seen = { url: string; headers: Headers; body: Record<string, unknown> };

function sse(lines: string[]): Response {
  return new Response(lines.map((l) => `${l}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });
}

const openAiStream = () =>
  sse([
    ...["Hel", "lo"].map(
      (t) =>
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { role: "assistant", content: t }, finish_reason: null }] })}`,
    ),
    `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}`,
    "data: [DONE]",
  ]);

const anthropicStream = () =>
  sse(
    [
      {
        type: "message_start",
        message: {
          id: "msg",
          type: "message",
          role: "assistant",
          model: "claude-x",
          content: [],
          stop_reason: null,
          usage: { input_tokens: 1, output_tokens: 0 },
        },
      },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi " } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "there" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "max_tokens" }, usage: { output_tokens: 2 } },
      { type: "message_stop" },
    ].map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}`),
  );

function fakeFetch(respond: () => Response, seen: Seen[]) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    });
    return respond();
  }) as typeof fetch;
}

const conn = (type: ConnectionForUse["type"], model: string): ConnectionForUse => ({
  id: "c1",
  type,
  model,
  key: KEY,
  baseUrl: null,
});

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("LOCAL_LLM_MODE", "lemonade");
});
afterEach(() => vi.unstubAllEnvs());

async function run(connection: ConnectionForUse, fetchImpl: typeof fetch) {
  const { streamChat } = await import("@/lib/llm/gateway");
  const events: string[] = [];
  const result = await streamChat({
    provider: { kind: "public", connection },
    recipeKey: "quick",
    system: "SYSTEM PROMPT",
    messages: [{ role: "user", content: "concept" }],
    fetch: fetchImpl,
    onEvent: (e) => events.push(e.type),
  });
  return { result, events };
}

describe("gateway: providerzy publiczni", () => {
  it("OpenRouter: stały base URL, Bearer, limit publiczny, bez kolejki i chat_template_kwargs", async () => {
    const seen: Seen[] = [];
    const { result, events } = await run(
      conn("OPENROUTER", "openai/gpt-4o-mini"),
      fakeFetch(openAiStream, seen),
    );
    expect(result).toEqual({ text: "Hello", truncated: false });
    expect(events).not.toContain("queue");
    expect(seen[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(seen[0].headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(seen[0].body.model).toBe("openai/gpt-4o-mini");
    expect(seen[0].body.max_tokens).toBe(4096);
    expect(seen[0].body.chat_template_kwargs).toBeUndefined();
    expect(JSON.stringify(seen[0].body.messages)).toContain("SYSTEM PROMPT");
  });

  it("OpenAI: api.openai.com", async () => {
    const seen: Seen[] = [];
    await run(conn("OPENAI", "gpt-4o-mini"), fakeFetch(openAiStream, seen));
    expect(seen[0].url).toBe("https://api.openai.com/v1/chat/completions");
  });

  it("Anthropic: /messages, x-api-key, max_tokens -> truncated", async () => {
    const seen: Seen[] = [];
    const { result } = await run(conn("ANTHROPIC", "claude-x"), fakeFetch(anthropicStream, seen));
    expect(result).toEqual({ text: "Hi there", truncated: true });
    expect(seen[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(seen[0].headers.get("x-api-key")).toBe(KEY);
    expect(seen[0].headers.get("authorization")).toBeNull();
    expect(seen[0].body.max_tokens).toBe(4096);
    expect(JSON.stringify(seen[0].body.system)).toContain("SYSTEM PROMPT");
  });

  it("błąd providera: GatewayError provider, bez klucza w komunikacie", async () => {
    const { GatewayError } = await import("@/lib/llm/gateway");
    for (const type of ["OPENROUTER", "ANTHROPIC"] as const) {
      const failing = fakeFetch(
        () =>
          Response.json(
            { error: { message: `Invalid key ${KEY}`, type: "auth" } },
            { status: 401 },
          ),
        [],
      );
      const err = await run(conn(type, "m"), failing).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(GatewayError);
      expect((err as InstanceType<typeof GatewayError>).code).toBe("provider");
      expect(String(err)).not.toContain("GATEWAYSECRET");
      expect((err as Error).message).not.toContain("GATEWAYSECRET");
    }
  });

  it("pętla powtórzeń: żądanie przerwane, restart i jedno ponowienie; druga pętla = repetition", async () => {
    const chunk = (t: string) =>
      `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { role: "assistant", content: t }, finish_reason: null }] })}`;
    const loopStream = () =>
      sse([
        ...Array.from({ length: 200 }, () => chunk("Atti,")),
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}`,
        "data: [DONE]",
      ]);
    let calls = 0;
    const seen: Seen[] = [];
    const { result, events } = await run(
      conn("OPENAI", "m"),
      fakeFetch(() => (++calls === 1 ? loopStream() : openAiStream()), seen),
    );
    expect(result).toEqual({ text: "Hello", truncated: false });
    expect(seen).toHaveLength(2);
    expect(events.filter((e) => e === "restart")).toHaveLength(1);
    expect(events.indexOf("restart")).toBeLessThan(events.lastIndexOf("token"));

    const { GatewayError } = await import("@/lib/llm/gateway");
    const err = await run(conn("OPENAI", "m"), fakeFetch(loopStream, [])).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GatewayError);
    expect((err as InstanceType<typeof GatewayError>).code).toBe("repetition");
  });

  it("tryb mock: publiczny provider odtwarza fixture, bez sieci", async () => {
    vi.stubEnv("LOCAL_LLM_MODE", "mock");
    vi.stubEnv("MOCK_DELAY_MS", "0");
    const { mockReply } = await import("@/lib/llm/mock");
    const seen: Seen[] = [];
    const { result, events } = await run(conn("OPENROUTER", "m"), fakeFetch(openAiStream, seen));
    expect(result.text).toBe(mockReply("quick", "happy", 1));
    expect(seen).toHaveLength(0);
    expect(events).not.toContain("queue");
  });
});

describe("resolveProvider", () => {
  it("local, gość, cudze i własne połączenie", async () => {
    const { randomUUID } = await import("node:crypto");
    const { db } = await import("@/lib/db");
    const { createConnection } = await import("@/lib/providers/store");
    const { resolveProvider } = await import("@/lib/llm/providers");
    const mk = () =>
      db.user.create({
        data: {
          email: `${randomUUID()}@t.local`,
          username: randomUUID(),
          name: "G",
          status: "ACTIVE",
        },
      });
    const [a, b] = [await mk(), await mk()];
    const c = await createConnection(a.id, { label: "x", type: "OPENAI", model: "m", key: KEY });

    expect(await resolveProvider("local", null)).toEqual({ kind: "local" });
    expect(await resolveProvider(c.id, null)).toBeNull();
    expect(await resolveProvider(c.id, b.id)).toBeNull();
    expect(await resolveProvider(c.id, a.id)).toEqual({
      kind: "public",
      connection: { id: c.id, type: "OPENAI", model: "m", key: KEY, baseUrl: null },
    });
  });

  it("TAILNET tylko dla admina: po odebraniu roli połączenie znika (M7)", async () => {
    const { randomUUID } = await import("node:crypto");
    const { db } = await import("@/lib/db");
    const { createConnection, listConnections } = await import("@/lib/providers/store");
    const { resolveProvider } = await import("@/lib/llm/providers");
    const admin = await db.user.create({
      data: {
        email: `${randomUUID()}@t.local`,
        username: randomUUID(),
        name: "A",
        status: "ACTIVE",
        role: "ADMIN",
      },
    });
    const c = await createConnection(admin.id, {
      label: "gpu",
      type: "TAILNET",
      model: "qwen",
      key: "",
      baseUrl: "http://100.101.102.103:8000/v1",
    });
    expect(c.keyHint).toBe("");
    expect(c.baseUrl).toBe("http://100.101.102.103:8000/v1");
    expect(await resolveProvider(c.id, admin.id)).toEqual({
      kind: "public",
      connection: {
        id: c.id,
        type: "TAILNET",
        model: "qwen",
        key: "",
        baseUrl: "http://100.101.102.103:8000/v1",
      },
    });
    await db.user.update({ where: { id: admin.id }, data: { role: "USER" } });
    expect(await resolveProvider(c.id, admin.id)).toBeNull();
    expect(await listConnections(admin.id)).toEqual([]);
  });
});

describe("gateway: serwer w tailnecie (M7)", () => {
  const tailnet = (baseUrl: string, key = ""): ConnectionForUse => ({
    id: "t1",
    type: "TAILNET",
    model: "qwen",
    key,
    baseUrl,
  });

  it("adres z połączenia, bez klucza = bez autoryzacji, limity lokalne, bez kolejki Lemonade", async () => {
    const { env } = await import("@/lib/env");
    const seen: Seen[] = [];
    const { result, events } = await run(
      tailnet("http://100.101.102.103:8000/v1"),
      fakeFetch(openAiStream, seen),
    );
    expect(result).toEqual({ text: "Hello", truncated: false });
    expect(events).not.toContain("queue");
    expect(seen[0].url).toBe("http://100.101.102.103:8000/v1/chat/completions");
    expect(seen[0].headers.get("authorization")).toBeNull();
    expect(seen[0].body.max_tokens).toBe(env().LOCAL_LLM_MAX_TOKENS);
    expect(seen[0].body.chat_template_kwargs).toEqual({
      enable_thinking: env().LOCAL_LLM_THINKING === "on",
    });
  });

  it("klucz serwera = Bearer", async () => {
    const seen: Seen[] = [];
    await run(tailnet("http://100.101.102.103:8000/v1", KEY), fakeFetch(openAiStream, seen));
    expect(seen[0].headers.get("authorization")).toBe(`Bearer ${KEY}`);
  });

  it("adres spoza tailnetu w bazie: błąd providera bez żądania (SSRF)", async () => {
    const { GatewayError } = await import("@/lib/llm/gateway");
    for (const url of ["http://127.0.0.1:13305/api/v1", "http://192.168.1.10/v1", ""]) {
      const seen: Seen[] = [];
      const err = await run(tailnet(url), fakeFetch(openAiStream, seen)).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(GatewayError);
      expect(seen).toHaveLength(0);
    }
  });
});
