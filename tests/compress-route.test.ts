import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { StoredMessage, StreamEvent } from "@/lib/sessions/types";

// M6 w trybie mock: prawdziwa trasa POST /api/sessions/[id]/messages przy małym oknie
// kontekstu. Długa rozmowa = zdarzenie `compressed` przed odpowiedzią; krótka = bez niego.
// Zapisana rozmowa zostaje pełna (skraca się tylko to, co idzie do modelu).

const ORIGIN = "http://localhost:3000";
let current = new Headers();

vi.mock("next/headers", () => ({
  headers: async () => current,
  cookies: async () => {
    const jar = new Map<string, string>();
    for (const part of (current.get("cookie") ?? "").split(";")) {
      const eq = part.indexOf("=");
      if (eq > 0) jar.set(part.slice(0, eq).trim(), decodeURIComponent(part.slice(eq + 1).trim()));
    }
    return {
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
      set: () => {},
    };
  },
}));

let guestId = "";

beforeAll(async () => {
  vi.stubEnv("LOCAL_LLM_MODE", "mock");
  vi.stubEnv("MOCK_DELAY_MS", "0");
  // Okno mieści prompt systemowy recipe i krótką rozmowę, ale nie 8 długich rund.
  vi.stubEnv("LOCAL_LLM_CONTEXT", "10000");
  vi.stubEnv("LOCAL_LLM_MAX_TOKENS", "500");
  const { GUEST_COOKIE, signGuestId } = await import("@/lib/guest");
  guestId = randomUUID();
  current = new Headers({
    origin: ORIGIN,
    cookie: `${GUEST_COOKIE}=${signGuestId(guestId, process.env.BETTER_AUTH_SECRET!)}`,
  });
});

async function events(res: Response): Promise<StreamEvent[]> {
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((chunk) => chunk.startsWith("data: "))
    .map((chunk) => JSON.parse(chunk.slice(6)) as StreamEvent);
}

async function session(rounds: number) {
  const { createSession, saveMessages } = await import("@/lib/sessions/store");
  const id = await createSession({ kind: "guest", guestId }, "quick", { concept: "A sailor" });
  const now = new Date().toISOString();
  const messages: StoredMessage[] = [{ role: "user", content: "Start", createdAt: now }];
  for (let i = 0; i < rounds; i++) {
    messages.push(
      { role: "assistant", content: `Runda ${i} ${"tekst ".repeat(400)}`, createdAt: now },
      { role: "user", content: `Poprawka ${i} ${"uwaga ".repeat(300)}`, createdAt: now },
    );
  }
  await saveMessages(id, messages);
  return { id, count: messages.length };
}

async function answer(id: string) {
  const { POST } = await import("@/app/api/sessions/[id]/messages/route");
  return POST(
    new Request(`${ORIGIN}/api/sessions/${id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({}),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("kompresja kontekstu w trasie (mock)", () => {
  it("długa rozmowa: zdarzenie compressed, odpowiedź i pełna zapisana historia", async () => {
    const { id, count } = await session(8);
    const list = await events(await answer(id));
    const compressed = list.find((e) => e.type === "compressed");
    expect(compressed).toMatchObject({ type: "compressed" });
    expect(list.findIndex((e) => e.type === "compressed")).toBeLessThan(
      list.findIndex((e) => e.type === "done"),
    );
    expect(list.at(-1)?.type).toBe("done");
    const { db } = await import("@/lib/db");
    const row = await db.creatorSession.findUniqueOrThrow({ where: { id } });
    expect(JSON.parse(row.messages)).toHaveLength(count + 1);
  });

  it("krótka rozmowa: bez kompresji", async () => {
    const { id } = await session(0);
    const list = await events(await answer(id));
    expect(list.some((e) => e.type === "compressed")).toBe(false);
    expect(list.at(-1)?.type).toBe("done");
  });
});
