import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { EntryView, LorebookView } from "@/lib/lorebooks/store";
import { createIsolatedDatabase } from "./setup/isolated-db";

// K3 Open World: prawdziwe route handlery /api/lorebooks/* i /api/cards/[id]/lorebook z
// prawdziwymi sesjami Better Auth (wzór: tests/routes-visibility.test.ts).

createIsolatedDatabase("lorebooks");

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

type Who = "guest" | "author" | "other" | "adult";
const cookies: Partial<Record<Who, string>> = {};
let db: typeof import("@/lib/db").db;

async function signUpAndIn(username: string, showAdult: boolean): Promise<string> {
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
  await db.user.update({
    where: { email },
    data: { status: "ACTIVE", showAdult, showNsfw: showAdult },
  });
  const res = await call("/sign-in/email", { email, password: "password123" });
  const token = /av\.session_token=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
  if (!token) throw new Error(`brak sesji dla ${username}`);
  return `av.session_token=${token}`;
}

function as(who: Who) {
  current = new Headers({ origin: ORIGIN, ...(cookies[who] ? { cookie: cookies[who] } : {}) });
}

function req(path: string, method: string, body?: unknown) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, ...headersOf(current) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function headersOf(h: Headers): Record<string, string> {
  return Object.fromEntries(h.entries());
}

const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("brak oczekiwanej wartości");
  return value;
}

function entry(name: string, extra: Record<string, unknown> = {}) {
  return {
    name,
    category: "faction",
    keys: [name],
    secondaryKeys: [],
    selective: false,
    selectiveLogic: 0,
    content: `${name} kontroluje doki.`,
    constant: false,
    enabled: true,
    position: 0,
    insertionOrder: 100,
    sticky: null,
    matchWholeWords: null,
    ...extra,
  };
}

async function routes() {
  return {
    list: await import("@/app/api/lorebooks/route"),
    one: await import("@/app/api/lorebooks/[id]/route"),
    entries: await import("@/app/api/lorebooks/[id]/entries/route"),
    entryOne: await import("@/app/api/lorebooks/[id]/entries/[entryId]/route"),
    copy: await import("@/app/api/lorebooks/[id]/copy/route"),
    sync: await import("@/app/api/lorebooks/[id]/sync/route"),
    cardLorebook: await import("@/app/api/cards/[id]/lorebook/route"),
    card: await import("@/app/api/cards/[id]/route"),
  };
}

async function createBook(who: Who, meta: Record<string, unknown>) {
  const r = await routes();
  as(who);
  const res = await r.list.POST(
    req("/api/lorebooks", "POST", {
      description: "",
      visibility: "PRIVATE",
      rating: "SAFE",
      ...meta,
    }),
  );
  return {
    status: res.status,
    id: res.status === 201 ? ((await res.json()) as { id: string }).id : "",
  };
}

async function addEntry(who: Who, id: string, body: unknown) {
  const r = await routes();
  as(who);
  const res = await r.entries.POST(
    req(`/api/lorebooks/${id}/entries`, "POST", body),
    params({ id }),
  );
  const json = res.ok ? ((await res.json()) as { entry: { id: string } }) : null;
  return { status: res.status, entryId: json?.entry.id ?? "" };
}

async function getBook(who: Who, id: string) {
  const r = await routes();
  as(who);
  const res = await r.one.GET(req(`/api/lorebooks/${id}`, "GET"), params({ id }));
  return {
    status: res.status,
    body: res.ok ? ((await res.json()) as { lorebook: LorebookView }) : null,
  };
}

beforeAll(async () => {
  // Jawnie mock (przed pierwszym env()): przy działającym Lemonade test tokenów pytał prawdziwy
  // tokenizer (exact: true).
  vi.stubEnv("LOCAL_LLM_MODE", "mock");
  ({ db } = await import("@/lib/db"));
  await signUpAndIn("root", false); // pierwsze konto = ADMIN
  cookies.author = await signUpAndIn("author", false);
  cookies.other = await signUpAndIn("other", false);
  cookies.adult = await signUpAndIn("adult", true);
});

describe("API lorebooków", () => {
  it("gość: lista publicznych tak, własne / zapis = 401", async () => {
    const r = await routes();
    as("guest");
    expect((await r.list.GET(req("/api/lorebooks?scope=public", "GET"))).status).toBe(200);
    expect((await r.list.GET(req("/api/lorebooks", "GET"))).status).toBe(401);
    expect((await r.list.POST(req("/api/lorebooks", "POST", { name: "x" }))).status).toBe(401);
  });

  it("kategoria ponad uprawnienia = 403 rating_not_allowed", async () => {
    const res = await createBook("author", { name: "Za ostry", rating: "NSFW" });
    expect(res.status).toBe(403);
    expect((await createBook("adult", { name: "Ostry", rating: "NSFW" })).status).toBe(201);
  });

  it("prywatny lorebook widzi tylko właściciel; cudza edycja = 404", async () => {
    const { id } = await createBook("author", { name: "Halcyon" });
    const { entryId } = await addEntry("author", id, entry("Gildia Popiołu"));
    expect((await getBook("author", id)).body?.lorebook.entries).toHaveLength(1);
    expect((await getBook("other", id)).status).toBe(404);
    expect((await getBook("guest", id)).status).toBe(404);
    expect((await addEntry("other", id, entry("Obcy"))).status).toBe(404);

    const r = await routes();
    as("other");
    const patch = await r.entryOne.PATCH(
      req(`/api/lorebooks/${id}/entries/${entryId}`, "PATCH", { fields: entry("Zmiana") }),
      params({ id, entryId }),
    );
    expect(patch.status).toBe(404);

    as("author");
    await r.one.PATCH(
      req(`/api/lorebooks/${id}`, "PATCH", { visibility: "PUBLIC" }),
      params({ id }),
    );
    expect((await getBook("guest", id)).status).toBe(200);
  });

  it("wpis z niepoprawnymi danymi = 400", async () => {
    const { id } = await createBook("author", { name: "Walidacja" });
    expect((await addEntry("author", id, { ...entry("x"), position: 12 })).status).toBe(400);
    expect((await addEntry("author", id, { name: "bez reszty" })).status).toBe(400);
  });

  it("kopia z atrybucją i „Pobierz zmiany ze źródła”", async () => {
    const r = await routes();
    const { id: srcId } = await createBook("author", { name: "Źródło", visibility: "PUBLIC" });
    const a = await addEntry("author", srcId, entry("Alfa"));
    const b = await addEntry("author", srcId, entry("Beta"));
    const c = await addEntry("author", srcId, entry("Gamma"));

    as("other");
    const copyRes = await r.copy.POST(
      req(`/api/lorebooks/${srcId}/copy`, "POST"),
      params({ id: srcId }),
    );
    expect(copyRes.status).toBe(201);
    const copyId = ((await copyRes.json()) as { id: string }).id;
    const copy = (await getBook("other", copyId)).body!.lorebook;
    expect(copy.visibility).toBe("PRIVATE");
    expect(copy.source).toMatchObject({ id: srcId, name: "Źródło", ownerName: "author" });
    expect(copy.entries).toHaveLength(3);

    // użytkownik poprawia ręcznie kopię wpisu Beta
    const betaCopy = must(copy.entries.find((e: EntryView) => e.name === "Beta"));
    as("other");
    await r.entryOne.PATCH(
      req(`/api/lorebooks/${copyId}/entries/${betaCopy.id}`, "PATCH", {
        fields: entry("Beta", { content: "Moja wersja." }),
      }),
      params({ id: copyId, entryId: betaCopy.id }),
    );

    // autor źródła: zmienia Alfa i Beta, usuwa Gamma, dodaje Delta
    as("author");
    for (const [eid, name] of [
      [a.entryId, "Alfa"],
      [b.entryId, "Beta"],
    ] as const) {
      await r.entryOne.PATCH(
        req(`/api/lorebooks/${srcId}/entries/${eid}`, "PATCH", {
          fields: entry(name, { content: `${name} nowa treść.` }),
        }),
        params({ id: srcId, entryId: eid }),
      );
    }
    await r.entryOne.DELETE(
      req(`/api/lorebooks/${srcId}/entries/${c.entryId}`, "DELETE"),
      params({ id: srcId, entryId: c.entryId }),
    );
    await addEntry("author", srcId, entry("Delta"));

    as("other");
    const syncRes = await r.sync.POST(
      req(`/api/lorebooks/${copyId}/sync`, "POST"),
      params({ id: copyId }),
    );
    expect(syncRes.status).toBe(200);
    expect(((await syncRes.json()) as { summary: unknown }).summary).toEqual({
      added: 1,
      updated: 1,
      pending: 1,
      removed: 1,
    });
    const after = (await getBook("other", copyId)).body!.lorebook;
    const byName = (n: string) => must(after.entries.find((e: EntryView) => e.name === n));
    expect(byName("Alfa").content).toBe("Alfa nowa treść.");
    expect(byName("Beta").content).toBe("Moja wersja.");
    expect(byName("Beta").pending?.content).toBe("Beta nowa treść.");
    expect(byName("Gamma").sourceRemoved).toBe(true);
    expect(byName("Delta")).toBeTruthy();

    // „Użyj wersji źródła”
    await r.entryOne.PATCH(
      req(`/api/lorebooks/${copyId}/entries/${byName("Beta").id}`, "PATCH", {
        action: "accept_pending",
      }),
      params({ id: copyId, entryId: byName("Beta").id }),
    );
    const accepted = (await getBook("other", copyId)).body!.lorebook;
    const beta = must(accepted.entries.find((e: EntryView) => e.name === "Beta"));
    expect(beta.content).toBe("Beta nowa treść.");
    expect(beta.pending).toBeNull();

    // źródło staje się prywatne: sync = 409, atrybucja ukryta
    as("author");
    await r.one.PATCH(
      req(`/api/lorebooks/${srcId}`, "PATCH", { visibility: "PRIVATE" }),
      params({ id: srcId }),
    );
    as("other");
    const blocked = await r.sync.POST(
      req(`/api/lorebooks/${copyId}/sync`, "POST"),
      params({ id: copyId }),
    );
    expect(blocked.status).toBe(409);
    const hidden = (await getBook("other", copyId)).body!.lorebook;
    expect(hidden.source).toBeNull();
    expect(hidden.sourceUnavailable).toBe(true);
  });

  it("podpięcie do karty: tylko własny lorebook, kategoria karty >= lorebooka", async () => {
    const r = await routes();
    const adult = await db.user.findUniqueOrThrow({ where: { username: "adult" } });
    const card = await db.card.create({
      data: {
        ownerId: adult.id,
        visibility: "PUBLIC",
        kind: "WORLD",
        name: "Świat",
        searchName: "świat",
        description: "d",
        firstMessage: "f",
      },
    });
    const { id: nsfwBook } = await createBook("adult", { name: "Mroczny", rating: "NSFW" });
    const { id: foreign } = await createBook("author", { name: "Cudzy", visibility: "PUBLIC" });

    as("adult");
    const put = (lorebookId: string | null) =>
      r.cardLorebook.PUT(
        req(`/api/cards/${card.id}/lorebook`, "PUT", { lorebookId }),
        params({ id: card.id }),
      );
    expect((await put(nsfwBook)).status).toBe(403);
    expect((await put(foreign)).status).toBe(404);

    await db.card.update({ where: { id: card.id }, data: { rating: "NSFW" } });
    expect((await put(nsfwBook)).status).toBe(204);

    // obniżenie kategorii karty poniżej lorebooka = 403
    const patch = await r.card.PATCH(
      req(`/api/cards/${card.id}`, "PATCH", { rating: "SAFE" }),
      params({ id: card.id }),
    );
    expect(patch.status).toBe(403);

    // obcy nie podepnie lorebooka do cudzej karty
    as("other");
    const { id: otherBook } = await createBook("other", { name: "Inny" });
    as("other");
    expect(
      (
        await r.cardLorebook.PUT(
          req(`/api/cards/${card.id}/lorebook`, "PUT", { lorebookId: otherBook }),
          params({ id: card.id }),
        )
      ).status,
    ).toBe(404);

    // usunięcie lorebooka odpina kartę
    as("adult");
    await r.one.DELETE(req(`/api/lorebooks/${nsfwBook}`, "DELETE"), params({ id: nsfwBook }));
    const after = await db.card.findUniqueOrThrow({ where: { id: card.id } });
    expect(after.lorebookId).toBeNull();
  });

  it("podniesienie kategorii lorebooka ponad podpiętą kartę = 403", async () => {
    const r = await routes();
    const adult = await db.user.findUniqueOrThrow({ where: { username: "adult" } });
    const { id: book } = await createBook("adult", { name: "Łagodny" });
    const card = await db.card.create({
      data: {
        ownerId: adult.id,
        visibility: "PUBLIC",
        kind: "WORLD",
        name: "Świat 2",
        searchName: "świat 2",
        description: "d",
        firstMessage: "f",
        lorebookId: book,
      },
    });
    expect(card.lorebookId).toBe(book);
    as("adult");
    const res = await r.one.PATCH(
      req(`/api/lorebooks/${book}`, "PATCH", { rating: "NSFW" }),
      params({ id: book }),
    );
    expect(res.status).toBe(403);
  });
});

describe("K5: import / eksport lorebooków i character_book w karcie", () => {
  async function importBook(who: Who, file: Blob, name: string, rating = "SAFE") {
    const { POST } = await import("@/app/api/lorebooks/import/route");
    as(who);
    const form = new FormData();
    form.set("file", new File([file], name));
    form.set("rating", rating);
    const res = await POST(
      new Request(`${ORIGIN}/api/lorebooks/import`, {
        method: "POST",
        headers: headersOf(current),
        body: form,
      }),
    );
    return { status: res.status, body: (await res.json()) as { id?: string; entries?: number } };
  }

  const worldInfo = () =>
    new Blob([
      readFileSync(path.join("tests", "fixtures", "lorebooks", "frost-marshal-world-info.json")),
    ]);

  it("import pliku World Info: zalogowany tak (prywatny), gość 401", async () => {
    expect((await importBook("guest", worldInfo(), "e.json")).status).toBe(401);
    const res = await importBook("author", worldInfo(), "e.json");
    expect(res.status).toBe(201);
    expect(res.body.entries).toBe(9);
    const book = (await getBook("author", res.body.id!)).body!.lorebook;
    expect(book.visibility).toBe("PRIVATE");
    expect(book.entries[0]!.name).toBe("Marshal Ilsa Varn: The Iron Marshal");
    expect((await importBook("author", new Blob(["nie json"]), "x.json")).status).toBe(422);
  });

  it("eksport World Info i character_book w karcie tylko dla tych, którzy widzą lorebook", async () => {
    const { id: bookId } = await importBook("author", worldInfo(), "e.json").then((r) => ({
      id: r.body.id!,
    }));
    const exportRoute = await import("@/app/api/lorebooks/[id]/export/route");
    as("author");
    const own = await exportRoute.GET(
      req(`/api/lorebooks/${bookId}/export`, "GET"),
      params({ id: bookId }),
    );
    expect(own.status).toBe(200);
    const wi = (await own.json()) as { entries: Record<string, { comment: string }> };
    expect(Object.keys(wi.entries)).toHaveLength(9);
    as("other");
    const foreign = await exportRoute.GET(
      req(`/api/lorebooks/${bookId}/export`, "GET"),
      params({ id: bookId }),
    );
    expect(foreign.status).toBe(404);

    // publiczna karta świata autora z prywatnym lorebookiem
    const author = await db.user.findUniqueOrThrow({ where: { username: "author" } });
    const card = await db.card.create({
      data: {
        ownerId: author.id,
        visibility: "PUBLIC",
        kind: "WORLD",
        name: "Świat eksportu",
        searchName: "świat eksportu",
        description: "d",
        firstMessage: "f",
        lorebookId: bookId,
        systemPrompt: "{{original}}\n\nNarrator.",
      },
    });
    const cardExport = await import("@/app/api/cards/[id]/export/route");
    const download = async (who: Who) => {
      as(who);
      const res = await cardExport.GET(
        req(`/api/cards/${card.id}/export?format=json`, "GET"),
        params({ id: card.id }),
      );
      return (await res.json()) as {
        data: { character_book?: { entries: unknown[] }; system_prompt: string };
      };
    };
    const mine = await download("author");
    expect(mine.data.character_book?.entries).toHaveLength(9);
    expect(mine.data.system_prompt).toBe("{{original}}\n\nNarrator.");
    expect((await download("other")).data.character_book).toBeUndefined();
  });

  it("import karty z lorebookiem: POST /api/cards tworzy i podpina lorebook (gość 401)", async () => {
    const { POST } = await import("@/app/api/cards/route");
    const payload = (who: Who) => {
      as(who);
      const form = new FormData();
      form.set(
        "card",
        JSON.stringify({
          card: { name: "Halcyon", description: "Miasto.", firstMessage: "Start.", tags: [] },
          source: "import",
          kind: "WORLD",
          visibility: "PUBLIC",
          lorebook: {
            name: "Halcyon lore",
            entries: [{ fields: entry("Gildia Popiołu"), stExtra: { probability: 50 } }],
          },
        }),
      );
      return POST(
        new Request(`${ORIGIN}/api/cards`, {
          method: "POST",
          headers: headersOf(current),
          body: form,
        }),
      );
    };
    expect((await payload("guest")).status).toBe(401);
    const res = await payload("author");
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const card = await db.card.findUniqueOrThrow({
      where: { id },
      include: { lorebook: { include: { entries: true } } },
    });
    expect(card.kind).toBe("WORLD");
    expect(card.lorebook?.name).toBe("Halcyon lore");
    expect(card.lorebook?.visibility).toBe("PUBLIC");
    expect(JSON.parse(card.lorebook!.entries[0]!.stExtra)).toEqual({ probability: 50 });
  });

  it("tokeny wpisów (K7): tylko zalogowany, liczby w kolejności, limit wejścia", async () => {
    const { POST } = await import("@/app/api/lorebooks/tokens/route");
    as("guest");
    expect((await POST(req("/api/lorebooks/tokens", "POST", { texts: ["a"] }))).status).toBe(401);
    as("author");
    const res = await POST(
      req("/api/lorebooks/tokens", "POST", { texts: ["", "abcd".repeat(10)] }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { counts: number[]; exact: boolean };
    expect(json.counts).toHaveLength(2);
    expect(json.counts[1]).toBeGreaterThan(0);
    expect(json.exact).toBe(false); // tryb mock: przybliżenie
    const tooMany = { texts: Array.from({ length: 301 }, () => "x") };
    expect((await POST(req("/api/lorebooks/tokens", "POST", tooMany))).status).toBe(400);
  });
});
