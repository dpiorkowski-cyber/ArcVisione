import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getVisibleCard, imageInUse } from "@/lib/cards/store";
import type { Viewer } from "@/lib/cards/visibility";
import { db } from "@/lib/db";

// M4: „Zrób własną wersję” - POST /api/cards/[id]/fork.

let currentViewer: Viewer = { kind: "guest", guestId: null };
vi.mock("@/lib/viewer", () => ({ getViewer: async () => currentViewer }));

const { POST } = await import("@/app/api/cards/[id]/fork/route");

async function makeUser(showAdult = false, showNsfw = showAdult) {
  const u = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "T",
      status: "ACTIVE",
      showAdult,
      showNsfw,
    },
  });
  return { kind: "user" as const, userId: u.id, role: "USER" as const, showAdult, showNsfw };
}

let author: Awaited<ReturnType<typeof makeUser>>;
let reader: Awaited<ReturnType<typeof makeUser>>;
let adult: Awaited<ReturnType<typeof makeUser>>;

beforeAll(async () => {
  author = await makeUser();
  reader = await makeUser();
  adult = await makeUser(true);
});

beforeEach(() => {
  currentViewer = reader;
});

async function card(data: Record<string, unknown> = {}) {
  const row = await db.card.create({
    data: {
      ownerId: author.userId,
      name: "Kael Venn",
      searchName: "kael venn",
      description: "{{char}} is an archivist.",
      firstMessage: "Hello {{user}}.",
      visibility: "PUBLIC",
      alternateGreetings: JSON.stringify(["Second start"]),
      imagePrompt: "portrait",
      artStyle: "ANIME",
      cardSize: "SMALL",
      language: "English",
      tags: {
        create: [
          { tag: { connectOrCreate: { where: { name: "fork" }, create: { name: "fork" } } } },
        ],
      },
      ...data,
    },
  });
  return row.id;
}

const fork = (id: string, origin = "http://localhost:3000") =>
  POST(new Request("http://localhost:3000/x", { method: "POST", headers: { Origin: origin } }), {
    params: Promise.resolve({ id }),
  });

describe("fork karty", () => {
  it("prywatna kopia z atrybucją, tą samą treścią, kategorią i obrazem", async () => {
    const imageKey = randomUUID().replace(/-/g, "");
    const source = await card({ imageKey });
    const res = await fork(source);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: string; lorebook: null };
    expect(body.lorebook).toBeNull();

    const copy = await getVisibleCard(reader, body.id);
    expect(copy).toMatchObject({
      name: "Kael Venn",
      description: "{{char}} is an archivist.",
      firstMessage: "Hello {{user}}.",
      alternateGreetings: ["Second start"],
      imagePrompt: "portrait",
      tags: ["fork"],
      visibility: "PRIVATE",
      rating: "SAFE",
      artStyle: "ANIME",
      cardSize: "SMALL",
      language: "English",
      imageKey,
      isAuthor: true,
    });
    const row = await db.card.findUniqueOrThrow({ where: { id: body.id } });
    expect(row.forkedFromId).toBe(source);
    // Kopia prywatna: autor oryginału jej nie widzi.
    expect(await getVisibleCard(author, body.id)).toBeNull();
    // Wspólny obraz nie zostanie usunięty przy zmianie obrazu oryginału.
    expect(await imageInUse(imageKey, source)).toBe(true);
  });

  it("karta niewidoczna (prywatna cudza, NSFW bez uprawnień) = 404; gość = 401", async () => {
    const priv = await card({ visibility: "PRIVATE" });
    const nsfw = await card({ rating: "NSFW" });
    expect((await fork(priv)).status).toBe(404);
    expect((await fork(nsfw)).status).toBe(404);
    currentViewer = adult;
    const ok = await fork(nsfw);
    expect(ok.status).toBe(201);
    const { id } = (await ok.json()) as { id: string };
    expect((await getVisibleCard(adult, id))?.rating).toBe("NSFW");
    currentViewer = { kind: "guest", guestId: randomUUID() };
    expect((await fork(await card())).status).toBe(401);
  });

  it("obcy Origin = 403", async () => {
    expect((await fork(await card(), "http://evil.example")).status).toBe(403);
  });

  it("karta świata: pola narratora i kopia lorebooka z atrybucją", async () => {
    const book = await db.lorebook.create({
      data: {
        ownerId: author.userId,
        name: "Halcyon lore",
        searchName: "halcyon lore",
        visibility: "PUBLIC",
        entries: { create: [{ name: "Port", content: "Doki.", keys: '["port"]' }] },
      },
    });
    const world = await card({
      kind: "WORLD",
      lorebookId: book.id,
      systemPrompt: "{{original}}\n\nNarrator.",
      postHistory: "{{original}}\n\nGracz decyduje.",
    });
    const res = await fork(world);
    const body = (await res.json()) as { id: string; lorebook: string };
    expect(body.lorebook).toBe("copied");
    const copy = await getVisibleCard(reader, body.id);
    expect(copy?.kind).toBe("WORLD");
    expect(copy?.systemPrompt).toBe("{{original}}\n\nNarrator.");
    expect(copy?.lorebookId).not.toBe(book.id);
    const copiedBook = await db.lorebook.findUniqueOrThrow({
      where: { id: copy!.lorebookId! },
      include: { entries: true },
    });
    expect(copiedBook.ownerId).toBe(reader.userId);
    expect(copiedBook.sourceLorebookId).toBe(book.id);
    expect(copiedBook.visibility).toBe("PRIVATE");
    expect(copiedBook.entries.map((e) => e.name)).toEqual(["Port"]);
  });

  it("lorebook niewidoczny dla kopiującego: fork bez lorebooka (skipped)", async () => {
    const book = await db.lorebook.create({
      data: {
        ownerId: author.userId,
        name: "Secret",
        searchName: "secret",
        visibility: "PRIVATE",
      },
    });
    const res = await fork(await card({ lorebookId: book.id }));
    const body = (await res.json()) as { id: string; lorebook: string };
    expect(body.lorebook).toBe("skipped");
    expect((await getVisibleCard(reader, body.id))?.lorebookId).toBeNull();
  });
});
