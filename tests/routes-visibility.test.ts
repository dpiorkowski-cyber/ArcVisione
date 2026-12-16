import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createIsolatedDatabase } from "./setup/isolated-db";

// "Gotowe, gdy" Fazy 4: prawdziwe route handlery (strona karty = getVisibleCard, eksport,
// obraz z wariantem blur, FM Builder, Moje karty) wołane jako gość, użytkownik bez 18+,
// użytkownik z 18+ i inne konto. Sesje Better Auth są prawdziwe; next/headers podmieniony
// tak, żeby zwracał nagłówki bieżącego "żądania".

createIsolatedDatabase("routes");

const ORIGIN = "http://localhost:3000";
let current = new Headers();

vi.mock("next/headers", () => ({
  headers: async () => current,
  cookies: async () => {
    const jar = new Map<string, string>();
    for (const part of (current.get("cookie") ?? "").split(";")) {
      const eq = part.indexOf("=");
      if (eq > 0) jar.set(part.slice(0, eq).trim(), decodeURIComponent(part.slice(eq + 1).trim()));
    }
    return {
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
      set: () => {},
    };
  },
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

type Who = "guest" | "minor" | "adultOnly" | "adult" | "author" | "other";
const cookies: Partial<Record<Who, string>> = {};
const ids: Record<string, string> = {};
let db: typeof import("@/lib/db").db;

async function signUpAndIn(
  username: string,
  showAdult: boolean,
  showNsfw = showAdult,
): Promise<string> {
  const { handleAuthRequest } = await import("@/lib/auth/server");
  const call = (path: string, body: unknown) =>
    handleAuthRequest(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify(body),
      }),
    );
  const email = `${username}@test.local`;
  await call("/sign-up/email", { name: username, username, email, password: "password123" });
  await db.user.update({ where: { email }, data: { status: "ACTIVE", showAdult, showNsfw } });
  const res = await call("/sign-in/email", { email, password: "password123" });
  const setCookie = res.headers.get("set-cookie") ?? "";
  const token = /av\.session_token=([^;]+)/.exec(setCookie)?.[1];
  if (!token) throw new Error(`brak sesji dla ${username}`);
  return `av.session_token=${token}`;
}

function as(who: Who) {
  current = new Headers({ origin: ORIGIN, ...(cookies[who] ? { cookie: cookies[who] } : {}) });
}

beforeAll(async () => {
  ({ db } = await import("@/lib/db"));
  // Pierwsze konto zostaje adminem - zakładamy je osobno, żeby testowane konta były USER.
  await signUpAndIn("root", false);
  cookies.author = await signUpAndIn("author", false);
  cookies.minor = await signUpAndIn("minor", false);
  cookies.adultOnly = await signUpAndIn("adultonly", true, false);
  cookies.adult = await signUpAndIn("adult", true);
  cookies.other = await signUpAndIn("other", true);

  const author = await db.user.findUniqueOrThrow({ where: { username: "author" } });
  const { imageStorage, newImageKey } = await import("@/lib/images/storage");
  const png = await sharp({ create: { width: 512, height: 768, channels: 3, background: "#c33" } })
    .png()
    .toBuffer();
  const card = async (name: string, data: Record<string, unknown>) => {
    const imageKey = newImageKey();
    await imageStorage().put(imageKey, png);
    const row = await db.card.create({
      data: {
        ownerId: author.id,
        visibility: "PUBLIC",
        name,
        searchName: name.toLowerCase(),
        description: `${name} description`,
        firstMessage: "hi",
        imageKey,
        ...data,
      },
    });
    ids[name] = row.id;
    ids[`${name}:image`] = imageKey;
  };
  await card("nsfw", { rating: "NSFW" });
  await card("adult", { rating: "ADULT" });
  await card("private", { visibility: "PRIVATE" });
  await card("public", {});
});

async function exportStatus(cardId: string, format: "png" | "json") {
  const { GET } = await import("@/app/api/cards/[id]/export/route");
  const res = await GET(new Request(`${ORIGIN}/api/cards/${cardId}/export?format=${format}`), {
    params: Promise.resolve({ id: cardId }),
  });
  return res;
}

async function imageStatus(key: string, variant?: "blur") {
  const { GET } = await import("@/app/api/images/[key]/route");
  const url = `${ORIGIN}/api/images/${key}${variant ? "?variant=blur" : ""}`;
  return (await GET(new Request(url), { params: Promise.resolve({ key }) })).status;
}

async function fmStart(cardId: string) {
  const { POST } = await import("@/app/api/sessions/route");
  return POST(
    new Request(`${ORIGIN}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ mode: "first-message", params: {}, sourceCardId: cardId }),
    }),
  );
}

async function viewerCard(cardId: string) {
  const { getViewer } = await import("@/lib/viewer");
  const { getVisibleCard } = await import("@/lib/cards/store");
  return getVisibleCard(await getViewer(), cardId);
}

async function galleryIds() {
  const { getViewer } = await import("@/lib/viewer");
  const { listGallery } = await import("@/lib/cards/store");
  return (await listGallery(await getViewer(), {})).items.map((i) => i.id);
}

describe("karta NSFW: gość, bez +18 i tylko z +18 nie dostają jej żadną drogą", () => {
  for (const who of ["guest", "minor", "adultOnly"] as const) {
    it(`${who}: galeria, link, eksport PNG/JSON, obraz (też blur), FM Builder`, async () => {
      as(who);
      expect(await galleryIds()).not.toContain(ids.nsfw);
      expect(await viewerCard(ids.nsfw!)).toBeNull();
      expect((await exportStatus(ids.nsfw!, "png")).status).toBe(404);
      expect((await exportStatus(ids.nsfw!, "json")).status).toBe(404);
      expect(await imageStatus(ids["nsfw:image"]!)).toBe(404);
      expect(await imageStatus(ids["nsfw:image"]!, "blur")).toBe(404);
      expect((await fmStart(ids.nsfw!)).status).toBe(404);
    });
  }

  it("użytkownik z 18+ dostaje kartę, eksport, obraz i rozmyty wariant; FM jako fork", async () => {
    as("adult");
    expect(await galleryIds()).toContain(ids.nsfw);
    expect(await viewerCard(ids.nsfw!)).not.toBeNull();
    const exported = await exportStatus(ids.nsfw!, "json");
    expect(exported.status).toBe(200);
    expect(((await exported.json()) as { data: { creator: string } }).data.creator).toBe("author");
    expect(await imageStatus(ids["nsfw:image"]!)).toBe(200);
    expect(await imageStatus(ids["nsfw:image"]!, "blur")).toBe(200);
    expect((await fmStart(ids.nsfw!)).status).toBe(201);
  });
});

describe("karta +18: gość i użytkownik bez +18 nie; z +18 tak (bez NSFW też)", () => {
  for (const who of ["guest", "minor"] as const) {
    it(`${who}: galeria, link, eksport, obraz, FM Builder`, async () => {
      as(who);
      expect(await galleryIds()).not.toContain(ids.adult);
      expect(await viewerCard(ids.adult!)).toBeNull();
      expect((await exportStatus(ids.adult!, "png")).status).toBe(404);
      expect(await imageStatus(ids["adult:image"]!)).toBe(404);
      expect((await fmStart(ids.adult!)).status).toBe(404);
    });
  }

  for (const who of ["adultOnly", "adult"] as const) {
    it(`${who}: galeria, link, eksport, obraz`, async () => {
      as(who);
      expect(await galleryIds()).toContain(ids.adult);
      expect(await viewerCard(ids.adult!)).not.toBeNull();
      expect((await exportStatus(ids.adult!, "png")).status).toBe(200);
      expect(await imageStatus(ids["adult:image"]!)).toBe(200);
    });
  }
});

describe("karta prywatna: niedostępna dla innego konta", () => {
  for (const who of ["guest", "minor", "other"] as const) {
    it(`${who}: link, eksport, obraz, FM Builder, galeria`, async () => {
      as(who);
      expect(await galleryIds()).not.toContain(ids.private);
      expect(await viewerCard(ids.private!)).toBeNull();
      expect((await exportStatus(ids.private!, "png")).status).toBe(404);
      expect(await imageStatus(ids["private:image"]!)).toBe(404);
      expect((await fmStart(ids.private!)).status).toBe(404);
    });
  }

  it("autor: link, eksport, obraz, FM Builder i Moje karty", async () => {
    as("author");
    expect(await viewerCard(ids.private!)).not.toBeNull();
    expect((await exportStatus(ids.private!, "png")).status).toBe(200);
    expect(await imageStatus(ids["private:image"]!)).toBe(200);
    expect((await fmStart(ids.private!)).status).toBe(201);
    const { getViewer } = await import("@/lib/viewer");
    const { listMyCards } = await import("@/lib/cards/store");
    const mine = (await listMyCards(await getViewer())).map((c) => c.id);
    expect(mine).toEqual(expect.arrayContaining([ids.private, ids.nsfw, ids.public]));
  });
});

describe("konto zablokowane traci dostęp jak gość", () => {
  it("po blokadzie sesja nie działa (karta NSFW i prywatna niedostępne)", async () => {
    await db.user.update({ where: { username: "other" }, data: { status: "BLOCKED" } });
    as("other");
    expect(await viewerCard(ids.nsfw!)).toBeNull();
    expect((await exportStatus(ids.nsfw!, "png")).status).toBe(404);
  });
});

describe("gość z cookie bez sesji: publiczna karta SFW dostępna", () => {
  it("link, eksport, obraz", async () => {
    as("guest");
    current.set("cookie", `av_guest=${randomUUID()}.forged`);
    expect(await viewerCard(ids.public!)).not.toBeNull();
    expect((await exportStatus(ids.public!, "png")).status).toBe(200);
    expect(await imageStatus(ids["public:image"]!)).toBe(200);
  });
});

describe("kategoria ponad uprawnienia: 403 rating_not_allowed (bez cichego obniżania)", () => {
  async function startQuick(nsfw: "off" | "limited" | "on") {
    const { POST } = await import("@/app/api/sessions/route");
    return POST(
      new Request(`${ORIGIN}/api/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ mode: "quick", params: { concept: "x", nsfw } }),
      }),
    );
  }

  async function patchRating(cardId: string, rating: string) {
    const { PATCH } = await import("@/app/api/cards/[id]/route");
    return PATCH(
      new Request(`${ORIGIN}/api/cards/${cardId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ rating }),
      }),
      { params: Promise.resolve({ id: cardId }) },
    );
  }

  it("start kreatora: tylko +18 nie zacznie sesji NSFW, zacznie +18; gość tylko Safe", async () => {
    as("adultOnly");
    const denied = await startQuick("on");
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "rating_not_allowed" });
    expect((await startQuick("limited")).status).toBe(201);
    as("guest");
    expect((await startQuick("limited")).status).toBe(403);
    expect((await startQuick("off")).status).toBe(201);
  });

  it("zmiana kategorii na stronie karty: autor bez +18 nie oznaczy karty jako +18", async () => {
    as("author");
    const denied = await patchRating(ids.public!, "ADULT");
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "rating_not_allowed" });
    expect((await db.card.findUniqueOrThrow({ where: { id: ids.public! } })).rating).toBe("SAFE");
    // Ta sama kategoria co obecna (np. po wyłączeniu uprawnień) nie jest błędem.
    expect((await patchRating(ids.nsfw!, "NSFW")).status).toBe(204);
  });
});

describe("GET /api/sessions/[id]/rating: kategoria obniżona w trakcie sesji", () => {
  it("po wyłączeniu NSFW sesja zwraca rating ADULT i requestedRating NSFW; obcy dostaje 404", async () => {
    await db.user.update({
      where: { username: "adult" },
      data: { showAdult: true, showNsfw: true },
    });
    as("adult");
    const { POST } = await import("@/app/api/sessions/route");
    const created = await POST(
      new Request(`${ORIGIN}/api/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ mode: "quick", params: { concept: "x", nsfw: "on" } }),
      }),
    );
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const { GET } = await import("@/app/api/sessions/[id]/rating/route");
    const read = async () =>
      GET(new Request(`${ORIGIN}/api/sessions/${id}/rating`), {
        params: Promise.resolve({ id }),
      });
    expect(await (await read()).json()).toEqual({
      rating: "NSFW",
      requestedRating: "NSFW",
      maxRating: "NSFW",
    });

    await db.user.update({ where: { username: "adult" }, data: { showNsfw: false } });
    expect(await (await read()).json()).toEqual({
      rating: "ADULT",
      requestedRating: "NSFW",
      maxRating: "ADULT",
    });

    as("adultOnly");
    expect((await read()).status).toBe(404);

    // Zapis karty z obniżonej sesji: bez potwierdzenia 409 z kategoriami (UI pokazuje
    // ostrzeżenie), z potwierdzeniem zapis jako +18 (nigdy NSFW bez uprawnień).
    as("adult");
    const { POST: saveCard } = await import("@/app/api/sessions/[id]/card/route");
    const save = (confirmDowngrade?: boolean) =>
      saveCard(
        new Request(`${ORIGIN}/api/sessions/${id}/card`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify({
            card: { name: "Sarge", description: "[Basic Info] x", firstMessage: "", tags: [] },
            ...(confirmDowngrade === undefined ? {} : { confirmDowngrade }),
          }),
        }),
        { params: Promise.resolve({ id }) },
      );
    const denied = await save();
    expect(denied.status).toBe(409);
    expect(await denied.json()).toEqual({
      error: "rating_downgraded",
      rating: "ADULT",
      requestedRating: "NSFW",
    });
    expect((await save(false)).status).toBe(409);
    const saved = await save(true);
    expect(saved.status).toBe(201);
    const { id: cardId } = (await saved.json()) as { id: string };
    expect((await db.card.findUniqueOrThrow({ where: { id: cardId } })).rating).toBe("ADULT");
  });
});

describe("FM Builder: „Dodaj jako wariant startu” (M5)", () => {
  async function saveFm(sessionId: string, firstMessageAs: "replace" | "variant") {
    const { POST } = await import("@/app/api/sessions/[id]/card/route");
    return POST(
      new Request(`${ORIGIN}/api/sessions/${sessionId}/card`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({
          card: {
            name: "Var",
            description: "Var description",
            firstMessage: "New start",
            tags: [],
          },
          firstMessageAs,
        }),
      }),
      { params: Promise.resolve({ id: sessionId }) },
    );
  }

  async function ownCard(greetings: string[]) {
    const author = await db.user.findUniqueOrThrow({ where: { username: "author" } });
    const row = await db.card.create({
      data: {
        ownerId: author.id,
        visibility: "PUBLIC",
        name: "Var",
        searchName: "var",
        description: "Var description",
        firstMessage: "Old start",
        sceneHeaderModel: "[Old scene]",
        alternateGreetings: greetings.length ? JSON.stringify(greetings) : null,
      },
    });
    return row.id;
  }

  it("własna karta: stary First Message zostaje, nowy dopisany jako ostatni wariant", async () => {
    const cardId = await ownCard(["Second"]);
    as("author");
    const { id } = (await (await fmStart(cardId)).json()) as { id: string };
    const res = await saveFm(id, "variant");
    expect(res.status).toBe(200);
    const card = await db.card.findUniqueOrThrow({ where: { id: cardId } });
    expect(card.firstMessage).toBe("Old start");
    expect(card.sceneHeaderModel).toBe("[Old scene]");
    expect(JSON.parse(card.alternateGreetings!)).toEqual(["Second", "New start"]);
  });

  it("cudza karta: fork z First Message źródła i nowym wariantem; źródło bez zmian", async () => {
    const cardId = await ownCard([]);
    // „other” zablokowany wcześniej w tym pliku; „minor” widzi kartę SAFE.
    as("minor");
    const { id } = (await (await fmStart(cardId)).json()) as { id: string };
    const res = await saveFm(id, "variant");
    expect(res.status).toBe(201);
    const { id: forkId } = (await res.json()) as { id: string };
    const fork = await db.card.findUniqueOrThrow({ where: { id: forkId } });
    expect(fork.forkedFromId).toBe(cardId);
    expect(fork.firstMessage).toBe("Old start");
    expect(JSON.parse(fork.alternateGreetings!)).toEqual(["New start"]);
    const source = await db.card.findUniqueOrThrow({ where: { id: cardId } });
    expect(source.alternateGreetings).toBeNull();
  });

  it("limit wariantów = 409 greetings_full; „zastąp” działa jak dotąd", async () => {
    const { CARD_LIMITS } = await import("@/lib/cards/schema");
    const full = Array.from({ length: CARD_LIMITS.alternateGreetings }, (_, i) => `G${i}`);
    const cardId = await ownCard(full);
    as("author");
    const { id } = (await (await fmStart(cardId)).json()) as { id: string };
    const denied = await saveFm(id, "variant");
    expect(denied.status).toBe(409);
    expect(await denied.json()).toEqual({ error: "greetings_full" });
    expect((await saveFm(id, "replace")).status).toBe(200);
    const card = await db.card.findUniqueOrThrow({ where: { id: cardId } });
    expect(card.firstMessage).toBe("New start");
    expect(JSON.parse(card.alternateGreetings!)).toHaveLength(CARD_LIMITS.alternateGreetings);
  });
});
