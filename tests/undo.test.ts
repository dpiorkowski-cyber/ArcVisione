import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Owner } from "@/lib/sessions/store";
import type { StoredMessage } from "@/lib/sessions/types";

// „Cofnij i popraw” (POST /api/sessions/[id]/undo): ostatnia wiadomość użytkownika bez
// odpowiedzi albo z przerwaną odpowiedzią wraca do pola; pierwsza wiadomość zostaje.

const ORIGIN = "http://localhost:3000";
let owner: Owner;

vi.mock("@/lib/sessions/access", async () => {
  const store = await import("@/lib/sessions/store");
  return {
    ownerSubject: (o: Owner) => (o.kind === "user" ? `user:${o.userId}` : `guest:${o.guestId}`),
    sessionFromRequest: async (_request: Request, id: string) => {
      const session = await store.loadSession(id, owner);
      return session
        ? { session, owner }
        : { error: Response.json({ error: "not_found" }, { status: 404 }) };
    },
  };
});

const msg = (role: StoredMessage["role"], content: string, interrupted?: boolean) => ({
  role,
  content,
  createdAt: new Date().toISOString(),
  ...(interrupted ? { interrupted } : {}),
});

beforeAll(async () => {
  const { db } = await import("@/lib/db");
  const user = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "U",
      status: "ACTIVE",
    },
  });
  owner = { kind: "user", userId: user.id, adultAllowed: false, nsfwAllowed: false };
});

async function session(messages: StoredMessage[]) {
  const { createSession, saveMessages } = await import("@/lib/sessions/store");
  const id = await createSession(owner, "quick", { concept: "a librarian", nsfw: "off" });
  await saveMessages(id, messages);
  return id;
}

async function undo(id: string) {
  const { POST } = await import("@/app/api/sessions/[id]/undo/route");
  return POST(new Request(`${ORIGIN}/api/sessions/${id}/undo`, { method: "POST" }), {
    params: Promise.resolve({ id }),
  });
}

describe("Cofnij i popraw", () => {
  it("wiadomość bez odpowiedzi wraca do pola i znika z rozmowy", async () => {
    const id = await session([msg("user", "concept"), msg("assistant", "Q1"), msg("user", "typo")]);
    const res = await undo(id);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { content: string; messages: StoredMessage[] };
    expect(body.content).toBe("typo");
    expect(body.messages.map((m) => m.content)).toEqual(["concept", "Q1"]);
    const { loadSession } = await import("@/lib/sessions/store");
    expect((await loadSession(id, owner))!.messages).toHaveLength(2);
  });

  it("przerwana odpowiedź jest usuwana razem z wiadomością", async () => {
    const id = await session([
      msg("user", "concept"),
      msg("assistant", "Q1"),
      msg("user", "wrong"),
      msg("assistant", "partial", true),
    ]);
    const body = (await (await undo(id)).json()) as { content: string; messages: StoredMessage[] };
    expect(body.content).toBe("wrong");
    expect(body.messages).toHaveLength(2);
  });

  it("pełna odpowiedź i pierwsza wiadomość nie są cofane", async () => {
    const done = await session([msg("user", "concept"), msg("assistant", "Q1")]);
    expect((await undo(done)).status).toBe(409);
    const first = await session([msg("user", "concept")]);
    expect((await undo(first)).status).toBe(409);
  });

  it("w trakcie generowania: busy", async () => {
    const id = await session([msg("user", "concept"), msg("assistant", "Q1"), msg("user", "x")]);
    const { beginGeneration, endGeneration } = await import("@/lib/sessions/generations");
    const generation = beginGeneration(id)!;
    expect((await undo(id)).status).toBe(409);
    endGeneration(id, generation);
  });

  it("szkic przetwarza ponownie odpowiedź na pozycji cofniętej", async () => {
    const { applyNewMessages } = await import("@/lib/cards/draft");
    const { emptyDraft } = await import("@/lib/cards/schema");
    const start = [msg("user", "concept"), msg("assistant", "Q1")];
    // Szkic widział już przerwaną odpowiedź na pozycji 3, potem cofnięcie do 2 wiadomości.
    const rewound = applyNewMessages({ ...emptyDraft(), parsedThrough: 3 }, start);
    expect(rewound.parsedThrough).toBe(1);
    const next = applyNewMessages(rewound, [
      ...start,
      msg("user", "fixed"),
      msg("assistant", "Description\n```text\n[Overview] A calm librarian.\n```"),
    ]);
    expect(next.description).toContain("A calm librarian.");
  });
});
