import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  cardLineage,
  getEditableCard,
  getVisibleCard,
  imageVisibleTo,
  listGallery,
  listMyCards,
  popularTags,
  saveGuestCard,
  softDeleteCard,
  updateCard,
} from "@/lib/cards/store";
import {
  canEditCard,
  canEditLorebook,
  galleryCardsWhere,
  lorebookFitsCard,
  lorebookRatingOptions,
  lorebookVisibleTo,
  visibleLorebooksWhere,
  type Viewer,
} from "@/lib/cards/visibility";
import { db } from "@/lib/db";

// Testy na prawdziwej (tymczasowej) bazie SQLite. Każdy plik używa własnych
// identyfikatorów, więc testy nie zależą od innych danych w bazie.

const run = randomUUID().slice(0, 8);
const key = (n: number) =>
  `${run}${String(n).padStart(24, "0")}`.slice(0, 32).replace(/[^a-f0-9]/g, "a");

const guestA = randomUUID();
const guestB = randomUUID();
const anonymous: Viewer = { kind: "guest", guestId: null };
const viewerA: Viewer = { kind: "guest", guestId: guestA };
const viewerB: Viewer = { kind: "guest", guestId: guestB };

let author: Viewer;
/** +18 i NSFW włączone. */
let adultUser: Viewer;
/** Tylko +18 (stan po migracji dawnego 18+). */
let adultOnlyUser: Viewer;
let minorUser: Viewer;
let admin: Viewer;
/** Viewer z NSFW, ale bez +18: canSeeNsfw wymaga obu (getViewer i tak tego nie zwróci). */
let nsfwWithoutAdult: Viewer;
const ids: Record<string, string> = {};
const tagMarker = `tag-${run}`;

async function user(role: "USER" | "ADMIN", showAdult: boolean, showNsfw = showAdult) {
  const u = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "Test",
      role,
      status: "ACTIVE",
      showAdult,
      showNsfw,
    },
  });
  return { kind: "user" as const, userId: u.id, role, showAdult, showNsfw };
}

async function card(name: string, data: Record<string, unknown>) {
  const row = await db.card.create({
    data: {
      name,
      searchName: name.toLowerCase(),
      description: "d",
      firstMessage: "f",
      visibility: "PUBLIC",
      tags: {
        create: [
          { tag: { connectOrCreate: { where: { name: tagMarker }, create: { name: tagMarker } } } },
        ],
      },
      ...data,
    },
  });
  return row.id;
}

beforeAll(async () => {
  author = await user("USER", false);
  adultUser = await user("USER", true);
  adultOnlyUser = await user("USER", true, false);
  minorUser = await user("USER", false);
  nsfwWithoutAdult = await user("USER", false, true);
  admin = await user("ADMIN", false);
  const authorId = author.kind === "user" ? author.userId : "";

  ids.publicGuest = await card(`Żaneta ${run}`, { guestId: guestA, imageKey: key(1) });
  ids.nsfw = await card(`Nsfw ${run}`, { ownerId: authorId, rating: "NSFW", imageKey: key(2) });
  ids.adult = await card(`Adult ${run}`, { ownerId: authorId, rating: "ADULT", imageKey: key(5) });
  ids.private = await card(`Private ${run}`, {
    ownerId: authorId,
    visibility: "PRIVATE",
    imageKey: key(3),
  });
  ids.deleted = await card(`Deleted ${run}`, {
    guestId: guestA,
    status: "DELETED",
    imageKey: key(4),
  });
  ids.hidden = await card(`Hidden ${run}`, { guestId: guestA, status: "HIDDEN" });
});

async function galleryIds(viewer: Viewer, query = {}) {
  const { items } = await listGallery(viewer, { tag: tagMarker, ...query });
  return items.map((i) => i.id);
}

describe("NSFW: gość i użytkownik bez 18+ nigdy nie dostają karty NSFW", () => {
  for (const [label, get] of [
    ["gość bez cookie", () => anonymous],
    ["gość z cookie", () => viewerB],
    ["użytkownik bez 18+", () => minorUser],
    ["użytkownik tylko z +18 (bez NSFW)", () => adultOnlyUser],
    ["NSFW bez +18 (niespójny stan) nic nie daje", () => nsfwWithoutAdult],
  ] as const) {
    it(`${label}: galeria, link bezpośredni, eksport (getVisibleCard), obraz`, async () => {
      const viewer = get();
      expect(await galleryIds(viewer)).not.toContain(ids.nsfw);
      expect(await getVisibleCard(viewer, ids.nsfw)).toBeNull();
      expect(await imageVisibleTo(viewer, key(2))).toBe(false);
    });
  }

  it("użytkownik z 18+ widzi kartę NSFW", async () => {
    expect(await galleryIds(adultUser)).toContain(ids.nsfw);
    expect(await getVisibleCard(adultUser, ids.nsfw)).not.toBeNull();
    expect(await imageVisibleTo(adultUser, key(2))).toBe(true);
  });

  it("autor zawsze widzi własną kartę NSFW (link), ale bez 18+ nie ma jej w galerii", async () => {
    expect(await getVisibleCard(author, ids.nsfw)).not.toBeNull();
    expect(await galleryIds(author)).not.toContain(ids.nsfw);
  });

  it("+18: gość i użytkownik bez +18 nie, użytkownik z +18 (z NSFW i bez) tak", async () => {
    for (const viewer of [anonymous, viewerB, minorUser, nsfwWithoutAdult]) {
      expect(await galleryIds(viewer)).not.toContain(ids.adult);
      expect(await getVisibleCard(viewer, ids.adult)).toBeNull();
      expect(await imageVisibleTo(viewer, key(5))).toBe(false);
    }
    for (const viewer of [adultOnlyUser, adultUser]) {
      expect(await galleryIds(viewer)).toContain(ids.adult);
      expect(await getVisibleCard(viewer, ids.adult)).not.toBeNull();
      expect(await imageVisibleTo(viewer, key(5))).toBe(true);
    }
    const view = await getVisibleCard(adultOnlyUser, ids.adult);
    expect(view).toMatchObject({ rating: "ADULT", cardSize: "BIG", artStyle: null });
  });

  it("tagi z galerii nie zdradzają kart NSFW", async () => {
    const nsfwOnlyTag = `nsfwonly-${run}`;
    await db.card.update({
      where: { id: ids.nsfw },
      data: { tags: { create: [{ tag: { create: { name: nsfwOnlyTag } } }] } },
    });
    expect(await popularTags(anonymous, undefined, 1000)).not.toContain(nsfwOnlyTag);
    expect(await popularTags(adultUser, undefined, 1000)).toContain(nsfwOnlyTag);
    // Filtr panelu: przy wybranym tylko Safe tag kart NSFW znika z propozycji.
    const safeOnly = {
      ratings: ["SAFE" as const],
      style: null,
      size: null,
      language: null,
      reveal: false,
    };
    expect(await popularTags(adultUser, safeOnly, 1000)).not.toContain(nsfwOnlyTag);
  });
});

describe("forki (M4): atrybucja i licznik tylko przez visibility.ts", () => {
  it("źródło NSFW / prywatne nie wycieka przez link „na podstawie”; licznik liczy widoczne", async () => {
    const adultId = adultUser.kind === "user" ? adultUser.userId : "";
    const fromNsfw = await card(`Fork nsfw ${run}`, {
      ownerId: adultId,
      rating: "NSFW",
      forkedFromId: ids.nsfw,
    });
    const fromPrivate = await card(`Fork private ${run}`, {
      ownerId: adultId,
      forkedFromId: ids.private,
    });
    await card(`Fork hidden ${run}`, { forkedFromId: ids.adult, status: "HIDDEN" });
    await card(`Fork public ${run}`, { forkedFromId: ids.adult });

    expect((await cardLineage(adultUser, { id: fromNsfw })).source?.id).toBe(ids.nsfw);
    expect((await cardLineage(minorUser, { id: fromPrivate })).source).toBeNull();
    expect((await cardLineage(author, { id: fromPrivate })).source?.id).toBe(ids.private);
    expect((await cardLineage(anonymous, { id: fromNsfw })).source).toBeNull();
    // Licznik: ukryty fork się nie liczy; fork NSFW karty NSFW widzi tylko ten, kto widzi NSFW.
    expect((await cardLineage(adultUser, { id: ids.adult })).forkCount).toBe(1);
    expect((await cardLineage(adultUser, { id: ids.nsfw })).forkCount).toBe(1);
    expect((await cardLineage(minorUser, { id: ids.nsfw })).forkCount).toBe(0);
  });
});

describe("karty prywatne, usunięte i ukryte", () => {
  it("prywatna karta: tylko autor i admin", async () => {
    expect(await getVisibleCard(author, ids.private)).not.toBeNull();
    expect(await getVisibleCard(admin, ids.private)).not.toBeNull();
    for (const viewer of [anonymous, viewerA, adultUser, minorUser]) {
      expect(await getVisibleCard(viewer, ids.private)).toBeNull();
    }
    expect(await imageVisibleTo(adultUser, key(3))).toBe(false);
    expect(await galleryIds(author)).not.toContain(ids.private);
  });

  it("usunięta i ukryta karta nie istnieją dla nikogo, także dla autora", async () => {
    for (const viewer of [anonymous, viewerA, admin]) {
      expect(await getVisibleCard(viewer, ids.deleted)).toBeNull();
      expect(await getVisibleCard(viewer, ids.hidden)).toBeNull();
    }
    expect(await imageVisibleTo(viewerA, key(4))).toBe(false);
  });

  it("publiczna karta gościa jest widoczna dla wszystkich", async () => {
    for (const viewer of [anonymous, viewerB, minorUser]) {
      expect(await getVisibleCard(viewer, ids.publicGuest)).not.toBeNull();
    }
    expect(await galleryIds(anonymous)).toContain(ids.publicGuest);
  });
});

describe("Moje karty (Faza 4)", () => {
  it("tylko karty autora (także prywatne i NSFW); nic dla innych i gości", async () => {
    const mine = (await listMyCards(author)).map((c) => c.id);
    expect(mine).toEqual(expect.arrayContaining([ids.nsfw, ids.adult, ids.private]));
    expect(mine).not.toContain(ids.publicGuest);
    for (const viewer of [adultUser, minorUser, admin]) {
      const theirs = (await listMyCards(viewer)).map((c) => c.id);
      expect(theirs).not.toContain(ids.private);
      expect(theirs).not.toContain(ids.nsfw);
    }
    expect(await listMyCards(viewerA)).toEqual([]);
  });
  // Ścieżki HTTP (eksport, obraz + blur, FM Builder, sesja Better Auth): tests/routes-visibility.test.ts
});

describe("galeria: pole „Tagi” (wszystkie wpisane tagi)", () => {
  it("karta musi mieć każdy wpisany tag; wielkość liter bez znaczenia", async () => {
    const extra = `extra-${run}`;
    await db.card.update({
      where: { id: ids.publicGuest },
      data: { tags: { create: [{ tag: { create: { name: extra } } }] } },
    });
    const search = async (tags: string[]) =>
      (await listGallery(anonymous, { tags })).items.map((i) => i.id);
    expect(await search([tagMarker.toUpperCase(), extra])).toEqual([ids.publicGuest]);
    expect(await search([tagMarker, "nie-ma-takiego-tagu"])).toEqual([]);
  });
});

describe("galeria", () => {
  it("wyszukiwanie po nazwie bez względu na wielkość liter (też polskie znaki)", async () => {
    expect(await galleryIds(anonymous, { q: `żANETA ${run}` })).toEqual([ids.publicGuest]);
    expect(await galleryIds(anonymous, { q: "nie-ma-takiej-karty-xyz" })).toEqual([]);
  });
});

describe("edycja karty gościa przez 24 h", () => {
  const created = new Date("2026-01-01T12:00:00Z");
  let cardId = "";

  beforeAll(async () => {
    const session = await db.creatorSession.create({
      data: {
        guestId: guestA,
        recipeKey: "quick",
        recipeVersion: "1.0.0",
        params: "{}",
        providerRef: "local",
        messages: "[]",
        status: "ACTIVE",
      },
    });
    cardId = await saveGuestCard(
      {
        sessionId: session.id,
        guestId: guestA,
        imageKey: null,
        recipeKey: "quick",
        recipeVersion: "1.0.0",
        editHours: 24,
      },
      {
        name: " Kael ",
        description: "desc",
        firstMessage: "hi",
        tags: ["Fantasy", " fantasy ", "Slow  Burn"],
      },
      created,
    );
  });

  it("zapis: PUBLIC, SAFE, BIG, tagi znormalizowane, sesja zamknięta", async () => {
    const row = await db.card.findUniqueOrThrow({
      where: { id: cardId },
      include: { tags: { include: { tag: true } } },
    });
    expect(row.visibility).toBe("PUBLIC");
    expect(row.rating).toBe("SAFE");
    expect(row.cardSize).toBe("BIG");
    expect(row.name).toBe("Kael");
    expect(row.searchName).toBe("kael");
    expect(row.tags.map((t) => t.tag.name).sort()).toEqual(["fantasy", "slow burn"]);
    expect(row.guestEditUntil?.toISOString()).toBe("2026-01-02T12:00:00.000Z");
    const session = await db.creatorSession.findFirstOrThrow({ where: { cardId } });
    expect(session.status).toBe("FINISHED");
  });

  it("ta sama przeglądarka może edytować przed upływem 24 h, inna nigdy", async () => {
    const before = new Date("2026-01-02T11:59:59Z");
    expect(await getEditableCard(viewerA, cardId, before)).not.toBeNull();
    expect(await getEditableCard(viewerB, cardId, before)).toBeNull();
    expect(await getEditableCard(anonymous, cardId, before)).toBeNull();
  });

  it("po 24 h karta jest zamrożona (czas przesunięty)", async () => {
    const after = new Date("2026-01-02T12:00:01Z");
    expect(await getEditableCard(viewerA, cardId, after)).toBeNull();
    const view = await getVisibleCard(viewerA, cardId, after);
    expect(view?.canEdit).toBe(false);
    expect(view?.isAuthor).toBe(true);
  });

  it("edycja podbija wersję i podmienia tagi; usunięcie ukrywa kartę", async () => {
    await updateCard(cardId, {
      name: "Kael II",
      description: "d2",
      firstMessage: "f2",
      tags: ["Noir"],
    });
    const view = await getVisibleCard(anonymous, cardId);
    expect(view?.name).toBe("Kael II");
    expect(view?.version).toBe(2);
    expect(view?.tags).toEqual(["noir"]);
    await softDeleteCard(cardId);
    expect(await getVisibleCard(viewerA, cardId)).toBeNull();
  });

  it("canEditCard: karta przypisana do konta nie jest edytowalna przez gościa", () => {
    const facts = {
      ownerId: "u1",
      guestId: guestA,
      guestEditUntil: new Date(2100, 0),
      status: "ACTIVE",
    };
    expect(canEditCard(viewerA, facts)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Lorebooki i galeria Open World (docs/OPEN-WORLD.md, D1a, D2c)
// ---------------------------------------------------------------------------

describe("lorebooki: visibility.ts", () => {
  const lb: Record<string, string> = {};
  const worldCards: Record<string, string> = {};
  let owner: Viewer;
  let stranger: Viewer;
  let strangerAdult: Viewer;
  let boss: Viewer;
  const marker = `world-${run}`;

  async function book(
    name: string,
    ownerId: string,
    data: Record<string, unknown>,
    enabled = true,
  ) {
    const row = await db.lorebook.create({
      data: {
        name,
        ownerId,
        visibility: "PUBLIC",
        entries: { create: [{ name: "Wpis", content: "Treść", keys: '["Klucz"]', enabled }] },
        ...data,
      },
    });
    return row.id;
  }

  async function world(name: string, ownerId: string, lorebookId: string | null, extra = {}) {
    const row = await db.card.create({
      data: {
        name: `${marker} ${name}`,
        searchName: `${marker} ${name}`.toLowerCase(),
        description: "świat",
        firstMessage: "start",
        visibility: "PUBLIC",
        kind: "WORLD",
        ownerId,
        lorebookId,
        ...extra,
      },
    });
    return row.id;
  }

  beforeAll(async () => {
    owner = await user("USER", false);
    stranger = await user("USER", false);
    strangerAdult = await user("USER", true);
    boss = await user("ADMIN", false);
    const ownerId = owner.kind === "user" ? owner.userId : "";

    lb.public = await book("Publiczny", ownerId, {});
    lb.private = await book("Prywatny", ownerId, { visibility: "PRIVATE" });
    lb.nsfw = await book("Nsfw", ownerId, { rating: "NSFW" });
    lb.hidden = await book("Ukryty", ownerId, { status: "HIDDEN" });
    lb.disabled = await book("Wyłączone wpisy", ownerId, {}, false);

    worldCards.ok = await world("ok", ownerId, lb.public);
    worldCards.noBook = await world("bez lorebooka", ownerId, null);
    worldCards.privateBook = await world("prywatny lorebook", ownerId, lb.private);
    worldCards.disabledBook = await world("wyłączone wpisy", ownerId, lb.disabled);
    worldCards.nsfwBook = await world("nsfw", ownerId, lb.nsfw, { rating: "NSFW" });
  });

  async function visibleBookIds(viewer: Viewer) {
    const rows = await db.lorebook.findMany({
      where: { AND: [{ id: { in: Object.values(lb) } }, visibleLorebooksWhere(viewer)] },
      select: { id: true },
    });
    return rows.map((r) => r.id).sort();
  }

  async function worldGalleryIds(viewer: Viewer) {
    const rows = await db.card.findMany({
      where: { AND: [{ searchName: { startsWith: marker } }, galleryCardsWhere(viewer, "WORLD")] },
      select: { id: true },
    });
    return rows.map((r) => r.id).sort();
  }

  it("gość i obcy widzą tylko publiczne SAFE; właściciel także prywatne i NSFW; nikt ukrytych poza adminem", async () => {
    expect(await visibleBookIds(anonymous)).toEqual([lb.public, lb.disabled].sort());
    expect(await visibleBookIds(stranger)).toEqual([lb.public, lb.disabled].sort());
    expect(await visibleBookIds(owner)).toEqual(
      [lb.public, lb.private, lb.nsfw, lb.disabled].sort(),
    );
    expect(await visibleBookIds(boss)).toEqual(
      [lb.public, lb.private, lb.nsfw, lb.disabled].sort(),
    );
    // NSFW wymaga +18 i NSFW
    expect(await visibleBookIds(strangerAdult)).toContain(lb.nsfw);
  });

  it("lorebookVisibleTo zgadza się z visibleLorebooksWhere", async () => {
    const rows = await db.lorebook.findMany({ where: { id: { in: Object.values(lb) } } });
    for (const viewer of [anonymous, stranger, strangerAdult, owner, boss]) {
      const expected = await visibleBookIds(viewer);
      const actual = rows
        .filter((r) =>
          lorebookVisibleTo(viewer, { ...r, rating: r.rating as "SAFE" | "ADULT" | "NSFW" }),
        )
        .map((r) => r.id)
        .sort();
      expect(actual).toEqual(expected);
    }
  });

  it("galeria główna nie pokazuje kart świata", async () => {
    const rows = await db.card.findMany({
      where: { AND: [{ searchName: { startsWith: marker } }, galleryCardsWhere(stranger)] },
    });
    expect(rows).toEqual([]);
  });

  it("galeria Open World: tylko karty z widocznym lorebookiem z włączonym wpisem", async () => {
    expect(await worldGalleryIds(stranger)).toEqual([worldCards.ok]);
    expect(await worldGalleryIds(anonymous)).toEqual([worldCards.ok]);
    // właściciel widzi też kartę z własnym prywatnym lorebookiem
    expect(await worldGalleryIds(owner)).toEqual([worldCards.ok, worldCards.privateBook].sort());
    // NSFW: karta i lorebook dopiero z +18 i NSFW
    expect(await worldGalleryIds(strangerAdult)).toEqual(
      [worldCards.ok, worldCards.nsfwBook].sort(),
    );
  });

  it("canEditLorebook: właściciel i admin, gość nigdy, ukryty nigdy", () => {
    const ownerId = owner.kind === "user" ? owner.userId : "";
    const facts = { ownerId, status: "ACTIVE" };
    expect(canEditLorebook(owner, facts)).toBe(true);
    expect(canEditLorebook(boss, facts)).toBe(true);
    expect(canEditLorebook(stranger, facts)).toBe(false);
    expect(canEditLorebook(viewerA, facts)).toBe(false);
    expect(canEditLorebook(owner, { ownerId, status: "HIDDEN" })).toBe(false);
  });

  it("lorebookFitsCard: kategoria karty >= kategoria lorebooka", () => {
    expect(lorebookFitsCard("SAFE", "SAFE")).toBe(true);
    expect(lorebookFitsCard("NSFW", "SAFE")).toBe(true);
    expect(lorebookFitsCard("ADULT", "NSFW")).toBe(false);
    expect(lorebookFitsCard("SAFE", "ADULT")).toBe(false);
  });

  it("lorebookRatingOptions: gość nic, użytkownik w granicach uprawnień, admin wszystko", () => {
    expect(lorebookRatingOptions(anonymous)).toEqual([]);
    expect(lorebookRatingOptions(stranger)).toEqual(["SAFE"]);
    expect(lorebookRatingOptions(strangerAdult)).toEqual(["SAFE", "ADULT", "NSFW"]);
    expect(lorebookRatingOptions(boss)).toEqual(["SAFE", "ADULT", "NSFW"]);
  });
});
