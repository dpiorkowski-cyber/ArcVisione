import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/lib/cards/visibility";
import type { Owner } from "@/lib/sessions/store";

// „Odchudź kartę” (Faza 4.1, krok 9): sesja kompresora na karcie Big zapisuje NOWĄ kartę
// Small (fork), nawet gdy źródło jest edytowalną kartą autora; źródło zostaje bez zmian.
// Small Card (minimal): karta zapisuje się jako SMALL. Właściciel żądania podmieniony.

const ORIGIN = "http://localhost:3000";
let owner: Owner;
let viewer: Viewer;

vi.mock("@/lib/viewer", () => ({ getViewer: async () => viewer }));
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

const fixture = (name: string) =>
  readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8");

let userId = "";
let sourceId = "";

beforeAll(async () => {
  const { db } = await import("@/lib/db");
  const u = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "C",
      status: "ACTIVE",
      showAdult: true,
    },
  });
  userId = u.id;
  owner = { kind: "user", userId, adultAllowed: true, nsfwAllowed: false };
  viewer = { kind: "user", userId, role: "USER", showAdult: true, showNsfw: false };
  const source = await db.card.create({
    data: {
      ownerId: userId,
      visibility: "PUBLIC",
      name: "Mira Solenne",
      searchName: "mira solenne",
      description: "[Overview] A very long Big description of {{char}} and {{user}}.",
      firstMessage: "Original opening scene.",
      rating: "ADULT",
      artStyle: "PAINTERLY",
    },
  });
  sourceId = source.id;
});

/** Sesja z odpowiedzią modelu z fixture'a, szkic jak po strumieniu (applyNewMessages). */
async function sessionWithReply(
  mode: "compress" | "small",
  reply: string,
  sourceCard?: boolean,
): Promise<string> {
  const { createSession, loadSession, saveMessages, updateDraft } =
    await import("@/lib/sessions/store");
  const { applyNewMessages } = await import("@/lib/cards/draft");
  const { getVisibleCard } = await import("@/lib/cards/store");
  let source;
  if (sourceCard) {
    const card = (await getVisibleCard(viewer, sourceId))!;
    source = {
      id: card.id,
      name: card.name,
      description: card.description,
      firstMessage: card.firstMessage,
      tags: card.tags,
      imageKey: card.imageKey,
    };
  }
  const params = mode === "compress" ? { card: "x", nsfw: "limited" } : { concept: "x" };
  const id = await createSession(owner, mode, params, source);
  const session = (await loadSession(id, owner))!;
  const messages = [
    ...session.messages,
    { role: "assistant" as const, content: reply, createdAt: new Date().toISOString() },
  ];
  await saveMessages(id, messages);
  await updateDraft(id, (d) => applyNewMessages(d, messages));
  return id;
}

async function saveCard(sessionId: string) {
  const { POST } = await import("@/app/api/sessions/[id]/card/route");
  const { loadSession } = await import("@/lib/sessions/store");
  const { draft } = (await loadSession(sessionId, owner))!;
  return POST(
    new Request(`${ORIGIN}/api/sessions/${sessionId}/card`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        card: {
          name: draft.name,
          description: draft.description,
          firstMessage: draft.firstMessage,
          tags: draft.tags,
          imagePrompt: draft.imagePrompt,
        },
      }),
    }),
    { params: Promise.resolve({ id: sessionId }) },
  );
}

describe("Odchudź kartę (kompresor)", () => {
  it("własna karta Big -> nowa karta Small (fork), źródło nietknięte", async () => {
    const id = await sessionWithReply("compress", fixture("compressor/happy/01.md"), true);
    const res = await saveCard(id);
    expect(res.status).toBe(201);
    const { id: newId } = (await res.json()) as { id: string };
    expect(newId).not.toBe(sourceId);

    const { db } = await import("@/lib/db");
    const small = await db.card.findUniqueOrThrow({ where: { id: newId } });
    expect(small).toMatchObject({
      cardSize: "SMALL",
      forkedFromId: sourceId,
      rating: "ADULT",
      artStyle: "PAINTERLY",
      sourceRecipe: "compressor",
      // First Message nieskrócony (shorten_first_message off) = First Message źródła.
      firstMessage: "Original opening scene.",
    });
    expect(small.description).toMatch(/^\[Basic Info\] Name: Mira Solenne/);

    const source = await db.card.findUniqueOrThrow({ where: { id: sourceId } });
    expect(source).toMatchObject({
      cardSize: "BIG",
      description: "[Overview] A very long Big description of {{char}} and {{user}}.",
      version: 1,
    });
  });
});

describe("Small Card (minimal)", () => {
  it("karta z kreatora Small zapisuje się jako SMALL", async () => {
    const id = await sessionWithReply("small", fixture("minimal/happy/01.md"));
    const res = await saveCard(id);
    expect(res.status).toBe(201);
    const { db } = await import("@/lib/db");
    const card = await db.card.findUniqueOrThrow({
      where: { id: ((await res.json()) as { id: string }).id },
    });
    expect(card).toMatchObject({ cardSize: "SMALL", sourceRecipe: "minimal", name: "Vesna Kral" });
  });
});

// Ostatni w pliku: podmienia moduły (vi.resetModules).
describe("start kompresora", () => {
  it("kompresor nie startuje na karcie Small", async () => {
    const { db } = await import("@/lib/db");
    const small = await db.card.create({
      data: {
        ownerId: userId,
        visibility: "PUBLIC",
        name: "S",
        searchName: "s",
        description: "[Basic Info] Name: S",
        firstMessage: "",
        cardSize: "SMALL",
      },
    });
    vi.doMock("@/lib/sessions/access", async () => ({
      ensureOwner: async () => owner,
      ownerSubject: () => `user:${userId}`,
    }));
    vi.resetModules();
    const { POST } = await import("@/app/api/sessions/route");
    const res = await POST(
      new Request(`${ORIGIN}/api/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ mode: "compress", params: {}, sourceCardId: small.id }),
      }),
    );
    expect(res.status).toBe(400);
    vi.doUnmock("@/lib/sessions/access");
    vi.resetModules();
  });
});
