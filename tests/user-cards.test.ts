import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { getVisibleCard, listGallery, listMyCards, saveSessionCard } from "@/lib/cards/store";
import { cardSettingsPermissions, type Viewer } from "@/lib/cards/visibility";
import { db } from "@/lib/db";
import {
  createSession,
  loadSession,
  ownerMaxRating,
  systemPrompt,
  type Owner,
} from "@/lib/sessions/store";

// Faza 4: sesje i karty zalogowanych (prywatne, NSFW z kreatora, "Moje karty").

async function makeUser(showNsfw: boolean, role: "USER" | "ADMIN" = "USER") {
  const u = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "Test",
      role,
      status: "ACTIVE",
      showAdult: showNsfw,
      showNsfw,
    },
  });
  return u.id;
}

const fields = { name: "Mira", description: "desc {{user}}", firstMessage: "hi", tags: ["x"] };

let adultId = "";
let minorId = "";
let adminId = "";
const asViewer = (userId: string, showNsfw: boolean, role: "USER" | "ADMIN" = "USER"): Viewer => ({
  kind: "user",
  userId,
  role,
  showAdult: showNsfw,
  showNsfw,
});

beforeAll(async () => {
  adultId = await makeUser(true);
  minorId = await makeUser(false);
  adminId = await makeUser(false, "ADMIN");
});

async function sessionFor(owner: Owner, nsfw: "on" | "limited" | "off") {
  const id = await createSession(owner, "quick", { concept: "c", nsfw });
  const loaded = await loadSession(id, owner);
  if (!loaded) throw new Error("brak sesji");
  return loaded;
}

describe("kategoria w kreatorze: serwer przycina do uprawnień", () => {
  it("gość z nsfw=on albo limited dostaje sesję Safe (off)", async () => {
    for (const level of ["on", "limited"] as const) {
      const s = await sessionFor({ kind: "guest", guestId: randomUUID() }, level);
      expect(s.params.nsfw).toBe("off");
      expect(s.rating).toBe("SAFE");
    }
  });

  it("użytkownik bez +18 z nsfw=on dostaje off", async () => {
    const s = await sessionFor(
      { kind: "user", userId: minorId, adultAllowed: false, nsfwAllowed: false },
      "on",
    );
    expect(s.params.nsfw).toBe("off");
    expect(s.rating).toBe("SAFE");
  });

  it("użytkownik tylko z +18: on przycięte do limited (+18)", async () => {
    const s = await sessionFor(
      { kind: "user", userId: adultId, adultAllowed: true, nsfwAllowed: false },
      "on",
    );
    expect(s.params.nsfw).toBe("limited");
    expect(s.rating).toBe("ADULT");
    expect(systemPrompt(s)).toContain("Intimacy section: limited.");
  });

  it("NSFW na modelu lokalnym; po wyłączeniu NSFW sesja spada do +18", async () => {
    const owner: Owner = { kind: "user", userId: adultId, adultAllowed: true, nsfwAllowed: true };
    const s = await sessionFor(owner, "on");
    expect(s.rating).toBe("NSFW");
    expect(ownerMaxRating(owner, false)).toBe("ADULT");
    expect(ownerMaxRating(owner, true)).toBe("NSFW");
    const off = await loadSession(s.id, {
      kind: "user",
      userId: adultId,
      adultAllowed: true,
      nsfwAllowed: false,
    });
    expect(off?.rating).toBe("ADULT");
    // Wybór ze startu zostaje zapamiętany: UI ostrzega o obniżeniu i weryfikacji pod +18.
    expect(off?.requestedRating).toBe("NSFW");
    expect(s.requestedRating).toBe("NSFW");
    expect(systemPrompt(off!)).toContain("Intimacy section: limited.");
    expect(systemPrompt(off!)).toEqual(systemPrompt({ ...s, rating: "ADULT" }));
  });

  it("sesja jest dostępna tylko dla właściciela", async () => {
    const s = await sessionFor(
      { kind: "user", userId: adultId, adultAllowed: true, nsfwAllowed: true },
      "off",
    );
    expect(
      await loadSession(s.id, {
        kind: "user",
        userId: minorId,
        adultAllowed: false,
        nsfwAllowed: false,
      }),
    ).toBe(null);
    expect(await loadSession(s.id, { kind: "guest", guestId: randomUUID() })).toBeNull();
  });
});

describe("zapis kart zalogowanych", () => {
  let privateId = "";
  let nsfwId = "";

  beforeAll(async () => {
    const owner: Owner = { kind: "user", userId: adultId, adultAllowed: true, nsfwAllowed: true };
    const s1 = await sessionFor(owner, "off");
    privateId = await saveSessionCard(
      {
        sessionId: s1.id,
        imageKey: null,
        recipeKey: "quick",
        recipeVersion: "1",
        owner: { kind: "user", userId: adultId, visibility: "PRIVATE", rating: "SAFE" },
      },
      fields,
    );
    const s2 = await sessionFor(owner, "on");
    nsfwId = await saveSessionCard(
      {
        sessionId: s2.id,
        imageKey: null,
        recipeKey: "quick",
        recipeVersion: "1",
        owner: {
          kind: "user",
          userId: adultId,
          visibility: "PUBLIC",
          rating: s2.rating,
        },
      },
      fields,
    );
  });

  it("karta z sesji NSFW ma kategorię NSFW", async () => {
    const row = await db.card.findUniqueOrThrow({ where: { id: nsfwId } });
    expect(row).toMatchObject({ rating: "NSFW", visibility: "PUBLIC", ownerId: adultId });
    expect(row.guestId).toBeNull();
  });

  it("prywatna karta: tylko autor (i admin); poza galerią", async () => {
    expect(await getVisibleCard(asViewer(adultId, true), privateId)).not.toBeNull();
    expect(await getVisibleCard(asViewer(adminId, false, "ADMIN"), privateId)).not.toBeNull();
    expect(await getVisibleCard(asViewer(minorId, false), privateId)).toBeNull();
    expect(await getVisibleCard({ kind: "guest", guestId: null }, privateId)).toBeNull();
    const { items } = await listGallery(asViewer(adultId, true), { q: "mira" });
    expect(items.map((i) => i.id)).not.toContain(privateId);
  });

  it("karta NSFW: niewidoczna dla gościa i bez 18+", async () => {
    expect(await getVisibleCard({ kind: "guest", guestId: null }, nsfwId)).toBeNull();
    expect(await getVisibleCard(asViewer(minorId, false), nsfwId)).toBeNull();
  });

  it("Moje karty: prywatne i NSFW autora, nic dla gościa ani innych", async () => {
    const mine = (await listMyCards(asViewer(adultId, true))).map((c) => c.id);
    expect(mine).toEqual(expect.arrayContaining([privateId, nsfwId]));
    expect(await listMyCards(asViewer(minorId, false))).toEqual([]);
    expect(await listMyCards({ kind: "guest", guestId: randomUUID() })).toEqual([]);
  });

  it("autor po wyłączeniu 18+ nadal widzi własną kartę NSFW w Moich kartach", async () => {
    const mine = (await listMyCards(asViewer(adultId, false))).map((c) => c.id);
    expect(mine).toContain(nsfwId);
  });
});

describe("uprawnienia do widoczności i kategorii", () => {
  const userCard = (ownerId: string) => ({
    ownerId,
    guestId: null,
    guestEditUntil: null,
    status: "ACTIVE",
  });
  const guestCard = {
    ownerId: null,
    guestId: "g",
    guestEditUntil: new Date(Date.now() + 3_600_000),
    status: "ACTIVE",
  };

  it("autor: widoczność i kategorie w granicach uprawnień; inny użytkownik: nic", () => {
    expect(cardSettingsPermissions(asViewer(adultId, true), userCard(adultId))).toEqual({
      visibility: true,
      rating: ["SAFE", "ADULT", "NSFW"],
    });
    expect(cardSettingsPermissions(asViewer(minorId, false), userCard(minorId))).toEqual({
      visibility: true,
      rating: ["SAFE"],
    });
    expect(cardSettingsPermissions(asViewer(minorId, false), userCard(adultId))).toEqual({
      visibility: false,
      rating: [],
    });
  });

  it("gość nie zmienia ustawień nawet własnej karty; admin wymusza każdą kategorię, ale nie prywatność", () => {
    expect(cardSettingsPermissions({ kind: "guest", guestId: "g" }, guestCard)).toEqual({
      visibility: false,
      rating: [],
    });
    expect(cardSettingsPermissions(asViewer(adminId, false, "ADMIN"), guestCard)).toEqual({
      visibility: false,
      rating: ["SAFE", "ADULT", "NSFW"],
    });
  });
});

describe("First Message Builder: karta źródłowa", () => {
  it("sesja z kartą źródłową ma sourceCardId, imię, tagi i obraz w szkicu", async () => {
    const owner: Owner = { kind: "user", userId: minorId, adultAllowed: false, nsfwAllowed: false };
    const sourceId = await saveSessionCard(
      {
        sessionId: (await sessionFor(owner, "off")).id,
        imageKey: null,
        recipeKey: "quick",
        recipeVersion: "1",
        owner: { kind: "user", userId: minorId, visibility: "PUBLIC", rating: "SAFE" },
      },
      fields,
    );
    const id = await createSession(
      owner,
      "first-message",
      { card: fields.description },
      {
        id: sourceId,
        name: "Mira",
        description: fields.description,
        firstMessage: fields.firstMessage,
        tags: ["x"],
        imageKey: "a".repeat(32),
      },
    );
    const s = await loadSession(id, owner);
    expect(s?.draft).toMatchObject({
      sourceCardId: sourceId,
      name: "Mira",
      tags: ["x"],
      imageKey: "a".repeat(32),
      description: fields.description,
    });
    expect(s?.params.card).toBe(fields.description);

    const forkId = await saveSessionCard(
      {
        sessionId: id,
        imageKey: null,
        recipeKey: "first-message",
        recipeVersion: "1",
        forkedFromId: sourceId,
        owner: { kind: "user", userId: adultId, visibility: "PUBLIC", rating: "SAFE" },
      },
      fields,
    );
    expect((await db.card.findUniqueOrThrow({ where: { id: forkId } })).forkedFromId).toBe(
      sourceId,
    );
  });
});
