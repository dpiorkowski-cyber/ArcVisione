import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { filtersQuery, parseCardFilters, toggleRating } from "@/lib/cards/filters";
import { listGallery, listMyCards } from "@/lib/cards/store";
import type { Viewer } from "@/lib/cards/visibility";
import { db } from "@/lib/db";

// Panel filtrów (Faza 4.1, krok 7): parametry z adresu i to, że filtr tylko zawęża wyniki.

describe("parseCardFilters", () => {
  it("odczytuje kategorie, styl, rozmiar, język i reveal; śmieci ignoruje", () => {
    expect(
      parseCardFilters({
        rating: "nsfw,SAFE,bogus",
        style: "anime",
        size: "small",
        lang: "Polish",
        reveal: "1",
      }),
    ).toEqual({
      ratings: ["SAFE", "NSFW"],
      style: "ANIME",
      size: "SMALL",
      language: "Polish",
      reveal: true,
    });
    expect(
      parseCardFilters({
        rating: "x",
        style: "watercolor",
        size: "huge",
        lang: "Klingon",
        reveal: "yes",
      }),
    ).toEqual({ ratings: null, style: null, size: null, language: null, reveal: false });
    expect(parseCardFilters({ style: ["none", "anime"] }).style).toBe("NONE");
    expect(parseCardFilters({ lang: "none" }).language).toBe("NONE");
  });

  it("filtersQuery pomija puste wartości", () => {
    expect(
      filtersQuery({ ratings: null, style: null, size: "BIG", language: "English", reveal: false }),
    ).toEqual({ size: "BIG", lang: "English" });
  });
});

describe("toggleRating", () => {
  const all = ["SAFE", "ADULT", "NSFW"] as const;
  it("odznaczenie z „wszystkich” zostawia pozostałe; zaznaczenie wszystkich = brak filtra", () => {
    expect(toggleRating(null, "NSFW", all)).toEqual(["SAFE", "ADULT"]);
    expect(toggleRating(["SAFE", "ADULT"], "NSFW", all)).toBeNull();
  });
  it("odznaczenie ostatniej = brak filtra (nie pusta lista)", () => {
    expect(toggleRating(["SAFE"], "SAFE", all)).toBeNull();
  });
});

describe("filtry w galerii i Moich kartach", () => {
  const run = randomUUID().slice(0, 8);
  const ids: Record<string, string> = {};
  let ownerId = "";
  const guest: Viewer = { kind: "guest", guestId: null };
  let owner: Viewer;

  beforeAll(async () => {
    const u = await db.user.create({
      data: {
        email: `${randomUUID()}@test.local`,
        username: randomUUID(),
        name: "F",
        status: "ACTIVE",
        showAdult: true,
        showNsfw: true,
      },
    });
    ownerId = u.id;
    owner = { kind: "user", userId: u.id, role: "USER", showAdult: true, showNsfw: true };
    const card = async (key: string, data: Record<string, unknown>) => {
      const row = await db.card.create({
        data: {
          ownerId,
          visibility: "PUBLIC",
          name: `${key} ${run}`,
          searchName: `${key} ${run}`.toLowerCase(),
          description: "d",
          firstMessage: "f",
          ...data,
        },
      });
      ids[key] = row.id;
    };
    await card("safeanime", { rating: "SAFE", artStyle: "ANIME", language: "Polish" });
    await card("safesmall", { rating: "SAFE", cardSize: "SMALL", language: "English" });
    await card("nsfwanime", { rating: "NSFW", artStyle: "ANIME" });
  });

  const gallery = async (viewer: Viewer, sp: Record<string, string>) =>
    (await listGallery(viewer, { q: run, filters: parseCardFilters(sp) })).items.map((i) => i.id);

  it("język karty zawęża wyniki; NONE = bez języka", async () => {
    expect(await gallery(owner, { lang: "Polish" })).toEqual([ids.safeanime]);
    expect(await gallery(owner, { lang: "English" })).toEqual([ids.safesmall]);
    expect(await gallery(owner, { lang: "NONE" })).toEqual([ids.nsfwanime]);
  });

  it("styl i rozmiar zawężają wyniki", async () => {
    expect(await gallery(owner, { style: "ANIME" })).toEqual(
      expect.arrayContaining([ids.safeanime, ids.nsfwanime]),
    );
    expect(await gallery(owner, { style: "ANIME" })).not.toContain(ids.safesmall);
    expect(await gallery(owner, { size: "SMALL" })).toEqual([ids.safesmall]);
    expect(await gallery(owner, { style: "NONE" })).toEqual([ids.safesmall]);
  });

  it("filtr ?rating=NSFW nie pokazuje karty NSFW gościowi", async () => {
    expect(await gallery(guest, { rating: "NSFW" })).toEqual([]);
    expect(await gallery(guest, { style: "ANIME" })).toEqual([ids.safeanime]);
    expect(await gallery(owner, { rating: "NSFW" })).toEqual([ids.nsfwanime]);
  });

  it("kafelki galerii mają nazwę autora", async () => {
    const { items } = await listGallery(owner, { q: run });
    const { db } = await import("@/lib/db");
    const { username } = await db.user.findUniqueOrThrow({ where: { id: ownerId } });
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.ownerName === username)).toBe(true);
  });

  it("Moje karty z filtrami", async () => {
    const mine = (await listMyCards(owner, parseCardFilters({ rating: "NSFW" }))).map((c) => c.id);
    expect(mine).toEqual([ids.nsfwanime]);
  });
});
