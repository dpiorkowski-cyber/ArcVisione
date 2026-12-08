import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/lib/cards/visibility";
import type { Owner } from "@/lib/sessions/store";

// K9 Open World: kreator świata od startu sesji do zapisu. Lorebook startowy (tylko własny),
// stan świata w pierwszej wiadomości do modelu, entryId tylko z serwera, zapis karty WORLD z
// lorebookiem w jednej transakcji (nowy albo aktualizacja startowego), gość bez zapisu (D11a),
// eksport z `character_book`.

const ORIGIN = "http://localhost:3000";
let owner: Owner;
let viewer: Viewer;

vi.mock("@/lib/viewer", () => ({
  getViewer: async () => viewer,
  getCurrentUser: async () => null,
}));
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

let recipeDir = "world";
const fixture = (n: number) =>
  readFileSync(path.join(import.meta.dirname, "fixtures", recipeDir, "happy", `0${n}.md`), "utf8");

let userId = "";
let otherId = "";

function asUser(id: string) {
  owner = { kind: "user", userId: id, adultAllowed: true, nsfwAllowed: false };
  viewer = { kind: "user", userId: id, role: "USER", showAdult: true, showNsfw: false };
}

function asGuest() {
  owner = { kind: "guest", guestId: randomUUID() };
  viewer = { kind: "guest" } as Viewer;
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
  userId = (await mk("W")).id;
  otherId = (await mk("X")).id;
});

const json = (method: string, url: string, body: unknown) =>
  new Request(`${ORIGIN}${url}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify(body),
  });

async function startSession(extra: Record<string, unknown> = {}) {
  const { POST } = await import("@/app/api/sessions/route");
  return POST(
    json("POST", "/api/sessions", {
      mode: "world",
      params: { concept: "Portowe miasto w popiele", nsfw: "off", world_mode: "inspired" },
      ...extra,
    }),
  );
}

/** Odpowiedzi modelu z fixture'ów i szkic jak w kreatorze (`world: true`). */
async function reply(id: string, ...turns: number[]) {
  const { loadSession, saveMessages, updateDraft } = await import("@/lib/sessions/store");
  const { applyNewMessages } = await import("@/lib/cards/draft");
  let messages = (await loadSession(id, owner))!.messages;
  for (const n of turns) {
    messages = [
      ...messages,
      { role: "assistant" as const, content: fixture(n), createdAt: new Date().toISOString() },
      { role: "user" as const, content: "next", createdAt: new Date().toISOString() },
    ];
  }
  await saveMessages(id, messages);
  await updateDraft(id, (d) => applyNewMessages(d, messages, { world: true }));
  return (await loadSession(id, owner))!;
}

function cardBody(draft: import("@/lib/cards/schema").CardDraft) {
  return {
    name: draft.name,
    description: draft.description,
    firstMessage: draft.firstMessage,
    tags: draft.tags,
    imagePrompt: draft.imagePrompt,
    alternateGreetings: draft.alternateGreetings ?? [],
    systemPrompt: draft.systemPrompt ?? "",
    postHistory: draft.postHistory ?? "",
  };
}

async function saveCard(sessionId: string) {
  const { POST } = await import("@/app/api/sessions/[id]/card/route");
  const { loadSession } = await import("@/lib/sessions/store");
  const { draft } = (await loadSession(sessionId, owner))!;
  return POST(json("POST", `/api/sessions/${sessionId}/card`, { card: cardBody(draft) }), {
    params: Promise.resolve({ id: sessionId }),
  });
}

async function createBook(ownerId: string) {
  const { db } = await import("@/lib/db");
  const { entryData } = await import("@/lib/lorebooks/store");
  const { emptyEntry } = await import("@/lib/lorebooks/schema");
  const entry = (name: string, content: string, i: number) => ({
    ...entryData({ ...emptyEntry("faction"), name, keys: [name], content }),
    displayIndex: i,
  });
  return db.lorebook.create({
    data: {
      ownerId,
      name: "Halcyon base",
      searchName: "halcyon base",
      description: "",
      visibility: "PRIVATE",
      rating: "SAFE",
      entries: {
        create: [
          entry("Gildia Popiołu", "Gildia handluje popiołem.", 0),
          entry("Stara Latarnia", "Latarnia na klifie.", 1),
        ],
      },
    },
    include: { entries: { orderBy: { displayIndex: "asc" } } },
  });
}

describe("kreator świata: start sesji", () => {
  it("bez lorebooka: stan świata pusty, world_state nie przychodzi od klienta", async () => {
    asUser(userId);
    const res = await startSession({ params: { concept: "x", world_state: "HACK", nsfw: "off" } });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const { loadSession, toModelMessages } = await import("@/lib/sessions/store");
    const session = (await loadSession(id, owner))!;
    expect(session.params.world_state).toBe("Nothing yet.");
    expect(session.messages[0]!.content).toContain("Nothing yet.");
    expect(session.messages[0]!.content).not.toContain("HACK");
    expect(toModelMessages(session, session.messages)[0]!.content).toContain("Nothing yet.");
  });

  it("pula imion: losuje serwer raz na sesję, name_pool od klienta ignorowany", async () => {
    asUser(userId);
    const res = await startSession({ params: { concept: "x", name_pool: "HACK", nsfw: "off" } });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const { createSession, loadSession, systemPrompt } = await import("@/lib/sessions/store");
    const session = (await loadSession(id, owner))!;
    expect(session.params.name_pool).toMatch(/^NAME POOL/);
    expect(systemPrompt(session)).toContain(session.params.name_pool);
    expect(systemPrompt(session)).not.toContain("HACK");
    // Wartość podana wprost do createSession (poza trasą) też jest nadpisywana.
    const direct = await createSession(owner, "world", { concept: "x", name_pool: "HACK" });
    const other = (await loadSession(direct, owner))!;
    expect(other.params.name_pool).toMatch(/^NAME POOL/);
    expect(systemPrompt(other)).not.toContain("HACK");
    // Kompresor nie ma parametru: pula nie trafia ani do params, ani do promptu.
    const compress = await createSession(owner, "compress", { card: "Name: Ann\nA baker." });
    expect((await loadSession(compress, owner))!.params.name_pool).toBeUndefined();
  });

  it("lorebook startowy: tylko własny; cudzy = 404, gość = 404, inny tryb = 400", async () => {
    const foreign = await createBook(otherId);
    asUser(userId);
    expect((await startSession({ startLorebookId: foreign.id })).status).toBe(404);
    asGuest();
    expect((await startSession({ startLorebookId: foreign.id })).status).toBe(404);
    asUser(userId);
    const { POST } = await import("@/app/api/sessions/route");
    const res = await POST(
      json("POST", "/api/sessions", {
        mode: "full",
        params: { concept: "x", nsfw: "off" },
        startLorebookId: foreign.id,
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("kreator świata: rozmowa i zapis", () => {
  it("nowy lorebook: karta WORLD z narratorem, wariantami i 6 wpisami w jednej transakcji", async () => {
    asUser(userId);
    const { id } = (await (await startSession()).json()) as { id: string };
    const session = await reply(id, 1, 2, 3, 4, 5, 6, 7);
    // 5 wpisów świata + Writing Style (zawsze w kontekście, @D).
    expect(session.draft.lorebook.entries).toHaveLength(6);
    const style = session.draft.lorebook.entries.find((e) => e.fields.category === "style")!;
    expect(style.fields).toMatchObject({ constant: true, position: 4, keys: [], sticky: null });

    // Model widzi bieżący stan świata, a stare bloki są skompaktowane.
    const { toModelMessages } = await import("@/lib/sessions/store");
    const model = toModelMessages(session, session.messages);
    expect(model[0]!.content).toContain("Lorebook index (6 entries)");
    expect(model[0]!.content).toContain("[Powers & Factions]");
    // Stare odpowiedzi bez bloków i bez notek; ostatnia w całości (wzór formatu z blokami).
    expect(model[3]!.content).not.toContain("```");
    expect(model[3]!.content).not.toContain("applied to the card");
    const last = model.findLast((m) => m.role === "assistant")!;
    expect(last.content).toBe(session.messages.findLast((m) => m.role === "assistant")!.content);
    expect(last.content).toContain("```");

    const res = await saveCard(id);
    expect(res.status).toBe(201);
    const { id: cardId } = (await res.json()) as { id: string };
    const { db } = await import("@/lib/db");
    const card = await db.card.findUniqueOrThrow({
      where: { id: cardId },
      include: { lorebook: { include: { entries: { orderBy: { displayIndex: "asc" } } } } },
    });
    expect(card.kind).toBe("WORLD");
    expect(card.systemPrompt).toContain("{{original}}");
    expect(card.postHistory).toContain("{{user}}");
    expect(JSON.parse(card.alternateGreetings!)).toHaveLength(2);
    expect(card.lorebook?.ownerId).toBe(userId);
    expect(card.lorebook?.rating).toBe("SAFE");
    expect(card.lorebook?.visibility).toBe("PUBLIC");
    expect(card.lorebook?.entries.map((e) => e.name)).toEqual([
      "Writing Style",
      "Gildia Popiołu",
      "Zakon Ciszy",
      "Rada Kupiecka",
      "Dolne Doki",
      "Mistrz Gildii Varro",
    ]);
    expect(card.lorebook?.entries.find((e) => e.name.includes("Varro"))?.uncertain).toBe(true);
    const [styleRow, ...worldRows] = card.lorebook!.entries;
    expect(styleRow).toMatchObject({ category: "style", constant: true, position: 4 });
    expect(worldRows.every((e) => e.position === 1 && !e.matchWholeWords)).toBe(true);
    const finished = await db.creatorSession.findUniqueOrThrow({ where: { id } });
    expect(finished.status).toBe("FINISHED");
  });

  it("lorebook startowy: wpisy w szkicu, model nie nadpisuje, zapis aktualizuje ten lorebook", async () => {
    asUser(userId);
    const book = await createBook(userId);
    const res = await startSession({ startLorebookId: book.id });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const { loadSession } = await import("@/lib/sessions/store");
    const started = (await loadSession(id, owner))!;
    expect(started.draft.lorebook.baseLorebookId).toBe(book.id);
    expect(started.draft.lorebook.entries.map((e) => e.entryId)).toEqual(
      book.entries.map((e) => e.id),
    );
    expect(started.messages[0]!.content).toContain("Stara Latarnia");

    // Fixture 04 ma „Gildię Popiołu”: wpis startowy (edited) dostaje pending.
    const session = await reply(id, 1, 2, 3, 4);
    const guild = session.draft.lorebook.entries.find((e) => e.fields.name === "Gildia Popiołu")!;
    expect(guild.fields.content).toBe("Gildia handluje popiołem.");
    expect(guild.pending?.content).toContain("szare rękawiczki");

    // PUT /draft: usunięcie „Starej Latarni”, a podrzucony obcy entryId / baseLorebookId odpada.
    const foreign = await createBook(otherId);
    const { PUT } = await import("@/app/api/sessions/[id]/draft/route");
    const { imageKey: _i, sourceCardId: _s, ...draft } = session.draft;
    void _i;
    void _s;
    const entries = draft.lorebook.entries
      .filter((e) => e.fields.name !== "Stara Latarnia")
      .map((e) =>
        e.fields.name === "Zakon Ciszy" ? { ...e, entryId: foreign.entries[0]!.id } : e,
      );
    const put = await PUT(
      json("PUT", `/api/sessions/${id}/draft`, {
        ...draft,
        lorebook: { baseLorebookId: foreign.id, entries },
      }),
      { params: Promise.resolve({ id }) },
    );
    expect(put.status).toBe(204);
    const afterPut = (await loadSession(id, owner))!.draft.lorebook;
    expect(afterPut.baseLorebookId).toBe(book.id);
    expect(afterPut.entries.find((e) => e.fields.name === "Zakon Ciszy")?.entryId).toBeNull();

    const saved = await saveCard(id);
    expect(saved.status).toBe(201);
    const { id: cardId } = (await saved.json()) as { id: string };
    const { db } = await import("@/lib/db");
    const card = await db.card.findUniqueOrThrow({ where: { id: cardId } });
    expect(card.lorebookId).toBe(book.id);
    const rows = await db.lorebookEntry.findMany({
      where: { lorebookId: book.id },
      orderBy: { displayIndex: "asc" },
    });
    // Writing Style (fixture 03) dopisany po wpisach startowych.
    expect(rows.map((r) => r.name)).toEqual([
      "Gildia Popiołu",
      "Writing Style",
      "Zakon Ciszy",
      "Rada Kupiecka",
    ]);
    expect(rows[0]!.id).toBe(book.entries[0]!.id);
    expect(rows[0]!.content).toBe("Gildia handluje popiołem.");
    expect(rows[0]!.pending).toContain("szare rękawiczki");
    // Obcy lorebook nietknięty.
    expect(await db.lorebookEntry.count({ where: { lorebookId: foreign.id } })).toBe(2);
  });

  it("gość: kreator działa, ale zapis karty świata = 401; eksport z character_book", async () => {
    asGuest();
    const res = await startSession();
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const session = await reply(id, 1, 2, 3, 4, 5, 6);
    expect((await saveCard(id)).status).toBe(401);

    const { POST } = await import("@/app/api/sessions/[id]/export/route");
    const exported = await POST(
      json("POST", `/api/sessions/${id}/export`, { format: "json", card: cardBody(session.draft) }),
      { params: Promise.resolve({ id }) },
    );
    expect(exported.status).toBe(200);
    const v2 = (await exported.json()) as {
      data: {
        system_prompt: string;
        alternate_greetings: string[];
        character_book?: {
          entries: {
            keys: string[];
            content: string;
            constant: boolean;
            position: string;
            extensions: Record<string, unknown>;
          }[];
        };
      };
    };
    expect(v2.data.system_prompt).toContain("{{original}}");
    expect(v2.data.alternate_greetings).toHaveLength(2);
    expect(v2.data.character_book?.entries).toHaveLength(6);
    // Styl pisania w ST: zawsze w kontekście, @D na głębokości 4.
    const style = v2.data.character_book!.entries.find(
      (e) => e.extensions["arcvisione/category"] === "style",
    )!;
    expect(style.constant).toBe(true);
    expect(style.extensions).toMatchObject({ position: 4, depth: 4 });
  });
});

describe("szybki kreator świata (world-quick)", () => {
  it("ten sam parser i zapis: 7 wpisów w dwóch częściach, 2 warianty, persona", async () => {
    asUser(userId);
    recipeDir = "world-quick";
    try {
      const res = await startSession({
        mode: "world-quick",
        params: { concept: "Frontier mining town", nsfw: "off", world_mode: "inspired" },
      });
      expect(res.status).toBe(201);
      const { id } = (await res.json()) as { id: string };
      const session = await reply(id, 1, 2, 3, 4, 5, 6, 7);
      const { draft } = session;
      expect(draft.name).toBe("Thornwall");
      expect(draft.systemPrompt?.startsWith("{{original}}")).toBe(true);
      expect(draft.lorebook.entries).toHaveLength(8);
      expect(
        draft.lorebook.entries.find((e) => e.fields.name === "Memory Price")?.fields.constant,
      ).toBe(true);
      expect(draft.alternateGreetings).toHaveLength(2);
      expect(draft.userPersona.name).toBe("Oren Kask");

      const { toModelMessages } = await import("@/lib/sessions/store");
      expect(toModelMessages(session, session.messages)[0]!.content).toContain(
        "Lorebook index (8 entries)",
      );

      const saved = await saveCard(id);
      expect(saved.status).toBe(201);
      const { id: cardId } = (await saved.json()) as { id: string };
      const { db } = await import("@/lib/db");
      const card = await db.card.findUniqueOrThrow({
        where: { id: cardId },
        include: { lorebook: { include: { entries: true } } },
      });
      expect(card.kind).toBe("WORLD");
      expect(card.sourceRecipe).toBe("world-quick");
      expect(card.lorebook?.entries).toHaveLength(8);
    } finally {
      recipeDir = "world";
    }
  });
});

describe("persona do startu (K12)", () => {
  it("scena startu z karty: First Message albo wariant; inny tryb / brak sceny = 400", async () => {
    asUser(userId);
    const { db } = await import("@/lib/db");
    const card = await db.card.create({
      data: {
        ownerId: userId,
        visibility: "PUBLIC",
        rating: "SAFE",
        kind: "WORLD",
        name: "Halcyon",
        searchName: "halcyon",
        description: "[World Overview] Name: Halcyon",
        firstMessage: "Mgła nad Dolnymi Dokami.",
        alternateGreetings: JSON.stringify(["Dzwon bije trzy razy."]),
      },
    });
    const { POST } = await import("@/app/api/sessions/route");
    const start = (mode: string, startScene: number) =>
      POST(
        json("POST", "/api/sessions", {
          mode,
          params: { nsfw: "off", concept: "x" },
          sourceCardId: card.id,
          startScene,
        }),
      );
    const res = await start("persona", 1);
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const { loadSession } = await import("@/lib/sessions/store");
    const session = (await loadSession(id, owner))!;
    expect(session.params.start_scene).toBe("Dzwon bije trzy razy.");
    expect(session.messages[0]!.content).toContain("START SCENE");
    expect(session.messages[0]!.content).toContain("Dzwon bije trzy razy.");
    expect((await start("persona", 5)).status).toBe(400);
    expect((await start("modify", 0)).status).toBe(400);
  });
});
