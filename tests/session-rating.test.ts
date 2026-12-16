import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Owner } from "@/lib/sessions/store";

// Zmiana kategorii w trakcie sesji (prośba autora 2026-11-22, sesja Ariadne: +18 -> NSFW, a model
// dalej dostawał „limited”). PATCH /api/sessions/[id]/rating zmienia parametr `nsfw` sesji.

const ORIGIN = "http://localhost:3000";
let owner: Owner;

vi.mock("@/lib/sessions/access", async () => {
  const store = await import("@/lib/sessions/store");
  return {
    ensureOwner: async () => owner,
    currentOwner: async () => owner,
    ownerSubject: (o: Owner) => (o.kind === "user" ? `user:${o.userId}` : `guest:${o.guestId}`),
    sessionFromRequest: async (_request: Request, id: string) => {
      const session = await store.loadSession(id, owner);
      return session
        ? { session, owner }
        : { error: Response.json({ error: "not_found" }, { status: 404 }) };
    },
  };
});

let userId = "";
let connId = "";
const user = (nsfwAllowed = true): Owner => ({
  kind: "user",
  userId,
  adultAllowed: true,
  nsfwAllowed,
});

beforeAll(async () => {
  vi.stubEnv("LOCAL_LLM_MODE", "mock");
  const { db } = await import("@/lib/db");
  const { createConnection } = await import("@/lib/providers/store");
  userId = (
    await db.user.create({
      data: {
        email: `${randomUUID()}@test.local`,
        username: randomUUID(),
        name: "R",
        status: "ACTIVE",
        showAdult: true,
        showNsfw: true,
      },
    })
  ).id;
  connId = (
    await createConnection(userId, {
      label: "OR",
      type: "OPENROUTER",
      model: "m",
      key: "sk-test-0123456789abcdef",
    })
  ).id;
});

async function start(nsfw: string, providerRef?: string): Promise<string> {
  const { POST } = await import("@/app/api/sessions/route");
  const res = await POST(
    new Request(`${ORIGIN}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ mode: "full", params: { concept: "A test", nsfw }, providerRef }),
    }),
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function patch(id: string, body: unknown) {
  const { PATCH } = await import("@/app/api/sessions/[id]/rating/route");
  return PATCH(
    new Request(`${ORIGIN}/api/sessions/${id}/rating`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("PATCH /api/sessions/[id]/rating", () => {
  it("+18 -> NSFW: parametr nsfw sesji = on, prompt systemowy z nowym poziomem", async () => {
    owner = user();
    const id = await start("limited");
    const res = await patch(id, { rating: "NSFW" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      rating: "NSFW",
      requestedRating: "NSFW",
      maxRating: "NSFW",
    });
    const { loadSession, systemPrompt } = await import("@/lib/sessions/store");
    const session = (await loadSession(id, owner))!;
    expect(session.params.nsfw).toBe("on");
    expect(systemPrompt(session)).toContain("Intimacy section: on");
  });

  it("obniżenie do Safe: nsfw = off", async () => {
    owner = user();
    const id = await start("on");
    expect(await (await patch(id, { rating: "SAFE" })).json()).toMatchObject({ rating: "SAFE" });
    const { loadSession } = await import("@/lib/sessions/store");
    expect((await loadSession(id, owner))!.params.nsfw).toBe("off");
  });

  it("ponad uprawnienia = 403 rating_not_allowed (bez NSFW na koncie, model publiczny)", async () => {
    owner = user(false);
    const id = await start("limited");
    const res = await patch(id, { rating: "NSFW" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "rating_not_allowed" });

    owner = user();
    const pub = await start("limited", connId);
    expect((await patch(pub, { rating: "NSFW" })).status).toBe(403);
    const { loadSession } = await import("@/lib/sessions/store");
    expect((await loadSession(pub, owner))!.params.nsfw).toBe("limited");
  });

  it("gość: tylko Safe; zła wartość = 400; cudza sesja = 404", async () => {
    owner = { kind: "guest", guestId: randomUUID() };
    const guest = await start("off");
    expect((await patch(guest, { rating: "ADULT" })).status).toBe(403);
    expect((await patch(guest, { rating: "EXTREME" })).status).toBe(400);
    owner = user();
    expect((await patch(guest, { rating: "SAFE" })).status).toBe(404);
  });
});
