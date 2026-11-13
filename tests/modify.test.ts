import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/lib/cards/visibility";
import type { Owner } from "@/lib/sessions/store";

// „Zmodyfikuj kartę z AI” (recipe modifier): sesja na karcie źródłowej wczytuje całą kartę
// do szkicu, model najpierw pyta i proponuje (bez bloków - szkic bez zmian), a po zgodzie
// oddaje tylko zmienione pola. Własna karta = aktualizacja (nowa wersja), cudza = fork.

const ORIGIN = "http://localhost:3000";
let owner: Owner;
let viewer: Viewer;

vi.mock("@/lib/viewer", () => ({ getViewer: async () => viewer }));
vi.mock("@/lib/sessions/access", async () => {
  const store = await import("@/lib/sessions/store");
  return {
    ensureOwner: async () => owner,
    ownerSubject: (o: Owner) => (o.kind === "user" ? `user:${o.userId}` : `guest:${o.guestId}`),
    sessionFromRequest: async (_request: Request, id: string) => {
      const session = await store.loadSession(id, owner);
      return session
        ? { session, owner }
        : { error: Response.json({ error: "not_found" }, { status: 404 }) };
    },
  };
});

const fixture = (n: number) =>
  readFileSync(path.join(import.meta.dirname, "fixtures", "modifier", "happy", `0${n}.md`), "utf8");

const DESCRIPTION =
  "[Basic Info] Name: Mira Solenne; Age: 29\n[Personality: meticulous, curious, conflict-averse]";
const FIRST_MESSAGE = "Mira apologises for the mess on the table.";

let userId = "";
let otherId = "";
let ownCardId = "";
let foreignCardId = "";

async function createCard(ownerId: string, extra: Record<string, unknown> = {}) {
  const { db } = await import("@/lib/db");
  return db.card.create({
    data: {
      ownerId,
      visibility: "PUBLIC",
      name: "Mira Solenne",
      searchName: "mira solenne",
      description: DESCRIPTION,
      firstMessage: FIRST_MESSAGE,
      imagePrompt: "ink-stained archivist, round glasses",
      rating: "ADULT",
      cardSize: "SMALL",
      ...extra,
    },
  });
}

beforeAll(async () => {
  const { db } = await import("@/lib/db");
  const mk = (name: string) =>
    db.user.create({
      data: {
        email: `${randomUUID()}@test.local`,
        username: randomUUID(),
        name,
        status: "ACTIVE",
        showAdult: true,
      },
    });
  userId = (await mk("M")).id;
  otherId = (await mk("O")).id;
  owner = { kind: "user", userId, adultAllowed: true, nsfwAllowed: false };
  viewer = { kind: "user", userId, role: "USER", showAdult: true, showNsfw: false };
  ownCardId = (await createCard(userId)).id;
  foreignCardId = (await createCard(otherId)).id;
});

async function startSession(body: Record<string, unknown>) {
  const { POST } = await import("@/app/api/sessions/route");
  return POST(
    new Request(`${ORIGIN}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify(body),
    }),
  );
}

/** Dopisuje odpowiedzi modelu z fixture'ów i aktualizuje szkic jak kreator. */
async function reply(id: string, ...turns: number[]) {
  const { loadSession, saveMessages, updateDraft } = await import("@/lib/sessions/store");
  const { applyNewMessages } = await import("@/lib/cards/draft");
  let messages = (await loadSession(id, owner))!.messages;
  for (const n of turns) {
    messages = [
      ...messages,
      { role: "assistant" as const, content: fixture(n), createdAt: new Date().toISOString() },
      { role: "user" as const, content: "ok", createdAt: new Date().toISOString() },
    ];
  }
  await saveMessages(id, messages);
  await updateDraft(id, (d) => applyNewMessages(d, messages));
  return (await loadSession(id, owner))!;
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

describe("Zmodyfikuj kartę z AI", () => {
  it("recipe: pytanie, propozycje bez bloków, zmiany dopiero po zgodzie", async () => {
    const { getRecipe } = await import("@/lib/recipes/loader");
    const recipe = getRecipe("modifier");
    expect(recipe.parameters.map((p) => p.key)).toEqual([
      "card",
      "first_message",
      "chat_language",
      "card_language",
      "nsfw",
    ]);
    expect(recipe.instructions).toContain("NEVER output code blocks");
    expect(recipe.instructions).toContain("never output an unchanged field");
    expect(recipe.activities).toContain("apply the changes");
  });

  it("start z własnej karty: cała karta w szkicu i w pierwszej wiadomości do modelu", async () => {
    const res = await startSession({
      mode: "modify",
      params: { nsfw: "limited" },
      sourceCardId: ownCardId,
    });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const { loadSession } = await import("@/lib/sessions/store");
    const session = (await loadSession(id, owner))!;
    expect(session.draft).toMatchObject({
      sourceCardId: ownCardId,
      name: "Mira Solenne",
      description: DESCRIPTION,
      firstMessage: FIRST_MESSAGE,
      imagePrompt: "ink-stained archivist, round glasses",
    });
    expect(session.messages[0]!.content).toContain(DESCRIPTION);
    expect(session.messages[0]!.content).toContain(FIRST_MESSAGE);
    expect(session.rating).toBe("ADULT");
  });

  it("pytanie i propozycje nie zmieniają szkicu; po zgodzie tylko zmienione pola", async () => {
    const res = await startSession({ mode: "modify", params: {}, sourceCardId: ownCardId });
    const { id } = (await res.json()) as { id: string };

    const proposed = await reply(id, 1, 2);
    expect(proposed.draft.description).toBe(DESCRIPTION);
    expect(proposed.draft.firstMessage).toBe(FIRST_MESSAGE);

    const applied = await reply(id, 3);
    expect(applied.draft.description).toMatch(/\[Personality: meticulous, curious, blunt\]/);
    expect(applied.draft.firstMessage).toMatch(/^Rain drums on the skylight/);
    expect(applied.draft.name).toBe("Mira Solenne");
  });

  it("własna karta: zapis aktualizuje kartę (nowa wersja), rozmiar i kategoria bez zmian", async () => {
    const res = await startSession({ mode: "modify", params: {}, sourceCardId: ownCardId });
    const { id } = (await res.json()) as { id: string };
    await reply(id, 1, 2, 3);
    const saved = await saveCard(id);
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { id: string }).id).toBe(ownCardId);

    const { db } = await import("@/lib/db");
    const card = await db.card.findUniqueOrThrow({ where: { id: ownCardId } });
    expect(card).toMatchObject({
      version: 2,
      cardSize: "SMALL",
      rating: "ADULT",
      imagePrompt: "ink-stained archivist, round glasses",
    });
    expect(card.description).toMatch(/blunt/);
  });

  it("cudza karta: zapis jako fork, źródło nietknięte", async () => {
    const res = await startSession({ mode: "modify", params: {}, sourceCardId: foreignCardId });
    const { id } = (await res.json()) as { id: string };
    await reply(id, 1, 2, 3);
    const saved = await saveCard(id);
    expect(saved.status).toBe(201);
    const { id: newId } = (await saved.json()) as { id: string };
    expect(newId).not.toBe(foreignCardId);

    const { db } = await import("@/lib/db");
    const fork = await db.card.findUniqueOrThrow({ where: { id: newId } });
    expect(fork).toMatchObject({
      forkedFromId: foreignCardId,
      ownerId: userId,
      cardSize: "SMALL",
      rating: "ADULT",
      sourceRecipe: "modifier",
    });
    const source = await db.card.findUniqueOrThrow({ where: { id: foreignCardId } });
    expect(source).toMatchObject({ version: 1, description: DESCRIPTION });
  });

  it("admin na cudzej karcie: też fork (kreator nie nadpisuje cudzych kart)", async () => {
    const adminCardSource = (await createCard(otherId)).id;
    const prevViewer = viewer;
    viewer = { kind: "user", userId, role: "ADMIN", showAdult: true, showNsfw: false };
    try {
      const res = await startSession({ mode: "modify", params: {}, sourceCardId: adminCardSource });
      const { id } = (await res.json()) as { id: string };
      await reply(id, 1, 2, 3);
      const saved = await saveCard(id);
      expect(saved.status).toBe(201);
      const { id: newId } = (await saved.json()) as { id: string };
      expect(newId).not.toBe(adminCardSource);
      const { db } = await import("@/lib/db");
      const source = await db.card.findUniqueOrThrow({ where: { id: adminCardSource } });
      expect(source).toMatchObject({ version: 1, description: DESCRIPTION });
    } finally {
      viewer = prevViewer;
    }
  });

  it("wklejona karta: Description i First Message z formularza do szkicu i do modelu", async () => {
    const res = await startSession({
      mode: "modify",
      params: { card: "[Basic Info] Name: Pasted Hero", first_message: "Pasted opening." },
    });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const { loadSession } = await import("@/lib/sessions/store");
    const session = (await loadSession(id, owner))!;
    expect(session.draft).toMatchObject({
      sourceCardId: null,
      name: "Pasted Hero",
      description: "[Basic Info] Name: Pasted Hero",
      firstMessage: "Pasted opening.",
    });
    expect(session.messages[0]!.content).toContain("Pasted opening.");
  });

  it("first_message nie trafia do modelu w innych trybach", async () => {
    const res = await startSession({
      mode: "first-message",
      params: { card: "[Basic Info] Name: X", first_message: "Should not leak." },
    });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const { loadSession } = await import("@/lib/sessions/store");
    const session = (await loadSession(id, owner))!;
    expect(session.messages[0]!.content).not.toContain("Should not leak.");
    expect(session.params).not.toHaveProperty("first_message");
  });
});
