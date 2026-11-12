import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@/lib/sessions/types";

// Przycisk Stop (Faza 4.1, krok 2): prawdziwa trasa POST /api/sessions/[id]/messages
// w trybie mock, przerwana przez POST /api/sessions/[id]/stop. Fragment odpowiedzi
// zostaje zapisany jako przerwany, a sesja od razu przyjmuje kolejne żądania.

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

let sessionId = "";

beforeAll(async () => {
  vi.stubEnv("LOCAL_LLM_MODE", "mock");
  vi.stubEnv("MOCK_DELAY_MS", "15");
  const { GUEST_COOKIE, signGuestId } = await import("@/lib/guest");
  const { createSession } = await import("@/lib/sessions/store");
  const guestId = randomUUID();
  current = new Headers({
    origin: ORIGIN,
    cookie: `${GUEST_COOKIE}=${signGuestId(guestId, process.env.BETTER_AUTH_SECRET!)}`,
  });
  sessionId = await createSession({ kind: "guest", guestId }, "quick", { concept: "A test" });
});

function post(path: string, body?: unknown) {
  return new Request(`${ORIGIN}/api/sessions/${sessionId}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function readEvents(res: Response, onToken: () => Promise<void>): Promise<StreamEvent[]> {
  const events: StreamEvent[] = [];
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let stopped = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const event = JSON.parse(buffer.slice(6, sep)) as StreamEvent;
      buffer = buffer.slice(sep + 2);
      events.push(event);
      if (event.type === "token" && !stopped) {
        stopped = true;
        await onToken();
      }
    }
  }
  return events;
}

describe("Stop przerywa generowanie", () => {
  it("fragment zapisany jako przerwany, zdarzenie stopped, sesja odblokowana", async () => {
    const messages = await import("@/app/api/sessions/[id]/messages/route");
    const stop = await import("@/app/api/sessions/[id]/stop/route");
    const ctx = { params: Promise.resolve({ id: sessionId }) };

    const res = await messages.POST(post("/messages", {}), ctx);
    expect(res.status).toBe(200);
    const events = await readEvents(res, async () => {
      const stopRes = await stop.POST(post("/stop"), ctx);
      expect(await stopRes.json()).toEqual({ stopped: true });
    });

    const last = events.at(-1);
    expect(last?.type).toBe("stopped");
    if (last?.type !== "stopped") return;
    expect(last.message?.interrupted).toBe(true);
    expect(last.message?.content.length).toBeGreaterThan(0);
    expect(events.some((e) => e.type === "done")).toBe(false);

    const { db } = await import("@/lib/db");
    const row = await db.creatorSession.findUniqueOrThrow({ where: { id: sessionId } });
    const stored = JSON.parse(row.messages) as { role: string; interrupted?: boolean }[];
    expect(stored.at(-1)).toMatchObject({ role: "assistant", interrupted: true });

    // Generacja zwolniona: Stop bez trwającej generacji nic nie robi, kolejne żądanie przechodzi.
    const again = await stop.POST(post("/stop"), ctx);
    expect(await again.json()).toEqual({ stopped: false });
    const next = await messages.POST(post("/messages", { content: "continue" }), ctx);
    expect(next.status).toBe(200);
    await next.body?.cancel();
  });
});
