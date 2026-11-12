import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { embedCharaJson, extractCharaJson } from "@/lib/cards/png";
import type { Owner } from "@/lib/sessions/store";

// Ręczny kreator / import z SillyTavern (Faza 4.1, krok 8): POST /api/cards.
// Właściciel żądania podmieniony (logika tras sesji Better Auth jest w routes-visibility).

const ORIGIN = "http://localhost:3000";
let owner: Owner = { kind: "guest", guestId: randomUUID() };

vi.mock("@/lib/sessions/access", () => ({
  ensureOwner: async () => owner,
  currentOwner: async () => owner,
  ownerSubject: (o: Owner) => (o.kind === "user" ? `user:${o.userId}` : `guest:${o.guestId}`),
}));

const fields = {
  name: "Nora",
  description: "[Overview] {{char}} meets {{user}}.",
  firstMessage: "Hi.",
  tags: ["noir"],
};

let png: Buffer;
let userId = "";

beforeAll(async () => {
  png = await sharp({ create: { width: 400, height: 600, channels: 3, background: "#363" } })
    .png()
    .toBuffer();
  const { db } = await import("@/lib/db");
  const u = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "M",
      status: "ACTIVE",
      showAdult: true,
    },
  });
  userId = u.id;
});

async function post(body: Record<string, unknown>, image?: Buffer) {
  const { POST } = await import("@/app/api/cards/route");
  const form = new FormData();
  form.set("card", JSON.stringify(body));
  if (image) form.set("image", new File([new Uint8Array(image)], "x.png", { type: "image/png" }));
  return POST(
    new Request(`${ORIGIN}/api/cards`, { method: "POST", body: form, headers: { origin: ORIGIN } }),
  );
}

async function row(id: string) {
  const { db } = await import("@/lib/db");
  return db.card.findUniqueOrThrow({
    where: { id },
    include: { tags: { include: { tag: true } } },
  });
}

describe("POST /api/cards", () => {
  it("gość: zawsze PUBLIC i SAFE, styl i rozmiar zapisane, makra nietknięte", async () => {
    owner = { kind: "guest", guestId: randomUUID() };
    for (const rating of ["ADULT", "NSFW"]) {
      const denied = await post({ card: fields, rating });
      expect(denied.status).toBe(403);
      expect(await denied.json()).toEqual({ error: "rating_not_allowed" });
    }
    const res = await post({
      card: fields,
      visibility: "PRIVATE",
      rating: "SAFE",
      artStyle: "ANIME",
      cardSize: "SMALL",
      language: "Polish",
    });
    expect(res.status).toBe(201);
    const card = await row(((await res.json()) as { id: string }).id);
    expect(card).toMatchObject({
      visibility: "PUBLIC",
      rating: "SAFE",
      artStyle: "ANIME",
      cardSize: "SMALL",
      language: "Polish",
      sourceRecipe: "manual",
      ownerId: null,
    });
    expect(card.description).toBe(fields.description);
    expect(card.guestEditUntil).not.toBeNull();
  });

  it("użytkownik tylko z +18: NSFW odrzucone (bez cichego obniżenia), +18 zapisane", async () => {
    owner = { kind: "user", userId, adultAllowed: true, nsfwAllowed: false };
    const denied = await post({ card: fields, rating: "NSFW" });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "rating_not_allowed" });

    const res = await post({
      card: fields,
      source: "import",
      visibility: "PRIVATE",
      rating: "ADULT",
    });
    const card = await row(((await res.json()) as { id: string }).id);
    expect(card).toMatchObject({
      visibility: "PRIVATE",
      rating: "ADULT",
      ownerId: userId,
      sourceRecipe: "import",
      cardSize: "BIG",
    });
  });

  it("obraz z PNG karty ST przechodzi przez sharp: 512x768, bez chunka chara", async () => {
    owner = { kind: "user", userId, adultAllowed: true, nsfwAllowed: false };
    const stCard = embedCharaJson(png, '{"spec":"chara_card_v2"}');
    expect(extractCharaJson(stCard)).not.toBeNull();
    const res = await post({ card: fields }, stCard);
    expect(res.status).toBe(201);
    const card = await row(((await res.json()) as { id: string }).id);
    expect(card.imageKey).toMatch(/^[a-f0-9]{32}$/);
    const { imageStorage } = await import("@/lib/images/storage");
    const stored = await imageStorage().get(card.imageKey!);
    expect(stored).not.toBeNull();
    expect(extractCharaJson(stored!)).toBeNull();
    expect(await sharp(stored!).metadata()).toMatchObject({ width: 512, height: 768 });
  });

  it("brak imienia albo Description, zły obraz i obcy Origin są odrzucane", async () => {
    expect((await post({ card: { ...fields, name: " " } })).status).toBe(400);
    expect((await post({ card: fields }, Buffer.from("not an image"))).status).toBe(415);
    const { POST } = await import("@/app/api/cards/route");
    const form = new FormData();
    form.set("card", JSON.stringify({ card: fields }));
    const foreign = await POST(
      new Request(`${ORIGIN}/api/cards`, {
        method: "POST",
        body: form,
        headers: { origin: "http://evil.example" },
      }),
    );
    expect(foreign.status).toBe(403);
  });
});
