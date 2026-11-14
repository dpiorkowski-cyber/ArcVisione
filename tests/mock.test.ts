import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseAssistantMessage } from "@/lib/cards/parser";
import { chunkText, mockReply, scenarioFiles, streamMockReply } from "@/lib/llm/mock";
import { recipeKeySchema } from "@/lib/recipes/schema";

describe("tryb mock: fixture'y", () => {
  it("każdy recipe ma scenariusz happy", () => {
    for (const key of recipeKeySchema.options) {
      expect(scenarioFiles(key, "happy").length).toBeGreaterThan(0);
    }
  });

  it("odtwarza odpowiedzi po kolei i powtarza ostatnią", () => {
    const first = mockReply("quick", "happy", 1);
    const second = mockReply("quick", "happy", 2);
    expect(first).not.toEqual(second);
    expect(mockReply("quick", "happy", 7)).toEqual(mockReply("quick", "happy", 4));
    expect(mockReply("quick", "happy", 0)).toEqual(first);
  });

  it("happy (recipe 1.4.0) daje kartę w trzech częściach, a makra zostają nietknięte", () => {
    const description = parseAssistantMessage(mockReply("quick", "happy", 2));
    expect(description.name).toBe("Mira Kestrel");
    expect(description.description).toContain("{{user}}");
    expect(description.firstMessage).toBeUndefined();

    const firstMessage = parseAssistantMessage(mockReply("quick", "happy", 3));
    expect(firstMessage.firstMessage).toContain("{{user}}");
    expect(firstMessage.description).toBeUndefined();

    const rest = parseAssistantMessage(mockReply("quick", "happy", 4));
    expect(rest.tags?.length).toBeGreaterThanOrEqual(5);
    expect(rest.imagePrompt).toMatch(/512x768$/);
  });

  it("broken-format nie ma bloków ```text", () => {
    const reply = mockReply("quick", "broken-format", 2);
    expect(reply).not.toMatch(/^```text$/m);
  });

  it("pełny kreator zwraca linię Status", () => {
    expect(parseAssistantMessage(mockReply("builder", "happy", 1)).phaseStatus).toBeDefined();
  });

  it("nieznany scenariusz to błąd", () => {
    expect(() => mockReply("quick", "no-such-scenario", 1)).toThrow();
  });
});

describe("tryb mock: strumień", () => {
  it("porcje składają się w pełny tekst", async () => {
    const text = "abcdefghijklmnopqrstuvwxyz0123456789";
    expect(chunkText(text, 10).join("")).toBe(text);
    let out = "";
    for await (const chunk of streamMockReply(text, undefined, 0)) out += chunk;
    expect(out).toBe(text);
  });

  it("przerwanie sygnałem zatrzymuje strumień", async () => {
    const controller = new AbortController();
    const it = streamMockReply("x".repeat(100), controller.signal, 5);
    await it.next();
    controller.abort(new Error("stop"));
    await expect(it.next()).rejects.toThrow("stop");
  });
});

describe("tryb mock: gateway", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("LOCAL_LLM_MODE", "mock");
    vi.stubEnv("MOCK_DELAY_MS", "0");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("streamChat zwraca fixture z kolejki i zdarzeniami", async () => {
    const { streamChat } = await import("@/lib/llm/gateway");
    const events: string[] = [];
    const result = await streamChat({
      provider: { kind: "local" },
      recipeKey: "quick",
      system: "sys",
      messages: [{ role: "user", content: "concept" }],
      onEvent: (e) => events.push(e.type),
    });
    expect(result.text).toBe(mockReply("quick", "happy", 1));
    expect(result.truncated).toBe(false);
    expect(events[0]).toBe("start");
    expect(events).toContain("token");
  });

  it("health w trybie mock: online z flagą mock", async () => {
    const { getLlmStatus } = await import("@/lib/llm/health");
    const report = await getLlmStatus();
    expect(report).toMatchObject({ status: "online", mock: true });
  });

  it("mock w produkcji wymaga ALLOW_MOCK=true", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { streamChat, GatewayError } = await import("@/lib/llm/gateway");
    await expect(
      streamChat({
        provider: { kind: "local" },
        recipeKey: "quick",
        system: "sys",
        messages: [{ role: "user", content: "c" }],
        onEvent: () => {},
      }),
    ).rejects.toBeInstanceOf(GatewayError);
  });
});
