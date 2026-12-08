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
  // Jak kreator w trybie modyfikatora (`matchDraft`).
  await updateDraft(id, (d) => applyNewMessages(d, messages, { matchDraft: true }));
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
      "tags",
      "image_prompt",
      "user_persona",
      "request",
      "chat_language",
      "card_language",
      "nsfw",
      "scene_header",
      "name_pool",
    ]);
    expect(recipe.instructions).toContain("NEVER output code blocks");
    expect(recipe.instructions).toContain("never an unchanged field");
    expect(recipe.instructions).toContain('"Description sections"');
    expect(recipe.instructions).toContain("Never put the image");
    expect(recipe.activities).toEqual(expect.arrayContaining(["apply the changes", "continue"]));
  });

  it("prośba z formularza trafia do pierwszej wiadomości", async () => {
    const res = await startSession({
      mode: "modify",
      params: { request: "make her braver" },
      sourceCardId: ownCardId,
    });
    const { id } = (await res.json()) as { id: string };
    const { loadSession } = await import("@/lib/sessions/store");
    const first = (await loadSession(id, owner))!.messages[0]!.content;
    expect(first).toContain("What the user wants to change: make her braver");
    expect(first).toContain("Image Prompt:\nink-stained archivist, round glasses");
  });

  it("kolejne rundy: model dostaje bieżący szkic, stare bloki skompaktowane", async () => {
    const res = await startSession({ mode: "modify", params: {}, sourceCardId: ownCardId });
    const { id } = (await res.json()) as { id: string };
    const session = await reply(id, 1, 2, 3);
    const { toModelMessages } = await import("@/lib/sessions/store");
    const sent = toModelMessages(session, session.messages);
    expect(sent[0]!.content).toContain("[Personality: meticulous, curious, blunt]");
    expect(sent[0]!.content).not.toContain("conflict-averse");
    expect(sent[0]!.content).toContain("Tags: archivist, blunt");
    const applied = sent.at(-2)!.content;
    expect(applied).not.toContain("```");
    // Bez notki w miejscu bloku (model ją kopiował zamiast bloków).
    expect(applied).not.toContain("applied to the card");
    expect(applied).not.toContain("[Personality:");
    expect(applied).toContain("Anything else to change?");
  });

  it("Image Prompt trafia do pola promptu, nie do Description", async () => {
    const res = await startSession({ mode: "modify", params: {}, sourceCardId: ownCardId });
    const { id } = (await res.json()) as { id: string };
    const before = (await reply(id, 1, 2, 3)).draft.description;
    const after = await reply(id, 4);
    expect(after.draft.imagePrompt).toMatch(/^adult woman archive restorer/);
    expect(after.draft.description).toBe(before);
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
    // Tylko zmienione sekcje: [Basic Info] zostaje, Personality podmienione, Flaws dopisane.
    expect(applied.draft.description).toBe(
      "[Basic Info] Name: Mira Solenne; Age: 29\n[Personality: meticulous, curious, blunt]\n" +
        "[Flaws: picks arguments with superiors, overworks]",
    );
    expect(applied.draft.firstMessage).toMatch(/^Rain drums on the skylight/);
    expect(applied.draft.tags).toContain("blunt");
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

  it("własna karta: obraz zmieniony w kreatorze trafia do karty", async () => {
    const { db } = await import("@/lib/db");
    const card = (await createCard(userId, { imageKey: "a".repeat(32) })).id;
    const res = await startSession({ mode: "modify", params: {}, sourceCardId: card });
    const { id } = (await res.json()) as { id: string };
    const { updateDraft } = await import("@/lib/sessions/store");
    await updateDraft(id, (d) => ({ ...d, imageKey: "b".repeat(32) }));

    expect((await saveCard(id)).status).toBe(200);
    const saved = await db.card.findUniqueOrThrow({ where: { id: card } });
    expect(saved.imageKey).toBe("b".repeat(32));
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

describe("modyfikator: bloki bez etykiet (karta „Oren Vale”)", () => {
  const OREN_DESCRIPTION =
    '[Basic Info]\nName: Oren Vale (aka GREYCLOAK)\nAliases: Ren, "The Ridge Runner"\nAge: 26\nGender: Male\nSpecies: Human\nOccupation: Mountain ranger and trail guide\nResidence: Ranger hut high in a pine forest';
  const unlabeled = readFileSync(
    path.join(import.meta.dirname, "fixtures", "modifier", "unlabeled-blocks", "01.md"),
    "utf8",
  );
  const orenFirstMessage = /```text\n(Oren Vale drops[\s\S]*?)\n```/
    .exec(unlabeled)![1]!
    .replace(
      "I am Oren Vale.",
      "I am Oren Vale — they call me GREYCLOAK. The Ridge Runner.",
    );

  async function draftWith(options: { matchDraft?: boolean }) {
    const { emptyDraft } = await import("@/lib/cards/schema");
    const { applyNewMessages } = await import("@/lib/cards/draft");
    const draft = {
      ...emptyDraft(),
      name: "Oren Vale (aka GREYCLOAK)",
      description: OREN_DESCRIPTION,
      firstMessage: orenFirstMessage,
      parsedThrough: 0,
    };
    return applyNewMessages(
      draft,
      [
        { role: "user", content: "card" },
        { role: "assistant", content: unlabeled },
      ],
      options,
    );
  }

  it("bloki bez etykiet trafiają do pól po podobieństwie, nagłówek [Basic Info] wraca", async () => {
    const draft = await draftWith({ matchDraft: true });
    expect(draft.description.startsWith("[Basic Info]\nName: Oren Vale\nAge: 23")).toBe(true);
    expect(draft.description).not.toContain("Aliases");
    expect(draft.name).toBe("Oren Vale");
    expect(draft.firstMessage).toContain("I am Oren Vale. And you");
    expect(draft.firstMessage).not.toContain("GREYCLOAK");
  });

  it("bez trybu modyfikatora gołe bloki nie zmieniają szkicu", async () => {
    const draft = await draftWith({});
    expect(draft.description).toBe(OREN_DESCRIPTION);
  });

  it("cytat fragmentu w bloku nie nadpisuje pola", async () => {
    const { emptyDraft } = await import("@/lib/cards/schema");
    const { applyNewMessages } = await import("@/lib/cards/draft");
    const draft = {
      ...emptyDraft(),
      description: OREN_DESCRIPTION,
      firstMessage: orenFirstMessage,
    };
    const quote = "Teraz jest tak:\n\n```text\nI am Oren Vale — they call me GREYCLOAK.\n```\n";
    const next = applyNewMessages(
      draft,
      [
        { role: "user", content: "card" },
        { role: "assistant", content: quote },
      ],
      { matchDraft: true },
    );
    expect(next.firstMessage).toBe(orenFirstMessage);
  });
});

describe("modyfikator: poprawki FIND/REPLACE (recipe 1.1)", () => {
  const DESC =
    '[Basic Info]\nName: Oren Vale (aka GREYCLOAK)\nAliases: Ren, "The Ridge Runner"\nAge: 26\nGender: Male';
  const FM =
    "He lands about two paces away. “I am Oren Vale – they call me GREYCLOAK. The Ridge Runner. And you,” he points at {{user}}.";
  const edits = readFileSync(
    path.join(import.meta.dirname, "fixtures", "modifier", "find-replace", "01.md"),
    "utf8",
  );

  async function run(content: string, options: { matchDraft?: boolean } = { matchDraft: true }) {
    const { emptyDraft } = await import("@/lib/cards/schema");
    const { applyNewMessages } = await import("@/lib/cards/draft");
    const draft = {
      ...emptyDraft(),
      name: "Oren Vale (aka GREYCLOAK)",
      description: DESC,
      firstMessage: FM,
    };
    return applyNewMessages(
      draft,
      [
        { role: "user", content: "card" },
        { role: "assistant", content },
      ],
      options,
    );
  }

  it("zmienia tylko wskazane fragmenty; cudzysłowy i myślniki modelu nie przeszkadzają", async () => {
    const draft = await run(edits);
    expect(draft.description).toBe("[Basic Info]\nName: Oren Vale\nAge: 23\nGender: Male");
    expect(draft.name).toBe("Oren Vale");
    expect(draft.firstMessage).toBe(
      'He lands about two paces away. "I am Oren Vale. And you," he points at {{user}}.',
    );
    // Fragmentu o tukanie nie ma w karcie: ostrzeżenie, reszta poprawek wprowadzona.
    expect(draft.warnings).toContain("edit_not_found");
  });

  it("bez trybu modyfikatora poprawki nie zmieniają szkicu", async () => {
    const draft = await run(edits, {});
    expect(draft.description).toBe(DESC);
    expect(draft.firstMessage).toBe(FM);
  });

  it("poprawka bez etykiety trafia do pola, w którym jest fragment", async () => {
    const draft = await run("```text\nFIND:\nAge: 26\nREPLACE:\nAge: 30\n```\n");
    expect(draft.description).toContain("Age: 30");
    expect(draft.firstMessage).toBe(FM);
  });
});
