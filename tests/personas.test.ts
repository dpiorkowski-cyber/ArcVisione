import { beforeAll, describe, expect, it, vi } from "vitest";
import { createIsolatedDatabase } from "./setup/isolated-db";

// „Moje persony”: prawdziwe route handlery z sesjami Better Auth (wzór: routes-visibility).
// Tylko zalogowany, tylko własne persony, link do karty tylko przez visibility.ts.

createIsolatedDatabase("personas");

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

type Who = "guest" | "owner" | "other" | "minor";
const cookies: Partial<Record<Who, string>> = {};
const cards: Record<string, string> = {};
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

function as(who: Who, origin = ORIGIN) {
  current = new Headers({ origin, ...(cookies[who] ? { cookie: cookies[who] } : {}) });
}

function request(method: string, body?: unknown) {
  return new Request(`${ORIGIN}/api/personas`, {
    method,
    headers: { "content-type": "application/json", ...Object.fromEntries(current) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function create(body: unknown) {
  const { POST } = await import("@/app/api/personas/route");
  return POST(request("POST", body));
}

async function list() {
  const { GET } = await import("@/app/api/personas/route");
  const res = await GET(request("GET"));
  return { status: res.status, body: res.ok ? await res.json() : null };
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const persona = { name: "Mara Kessel", description: "{{user}} is a night-shift paramedic." };

beforeAll(async () => {
  ({ db } = await import("@/lib/db"));
  await signUpAndIn("root", false); // pierwsze konto = ADMIN
  cookies.owner = await signUpAndIn("owner", true);
  cookies.other = await signUpAndIn("other", true);
  cookies.minor = await signUpAndIn("minor", false);
  const other = await db.user.findUniqueOrThrow({ where: { username: "other" } });
  const card = async (name: string, data: Record<string, unknown>) => {
    const row = await db.card.create({
      data: {
        ownerId: other.id,
        visibility: "PUBLIC",
        name,
        searchName: name,
        description: "d",
        firstMessage: "hi",
        ...data,
      },
    });
    cards[name] = row.id;
  };
  await card("public", {});
  await card("nsfw", { rating: "NSFW" });
  await card("private", { visibility: "PRIVATE" });
});

describe("Moje persony: API", () => {
  it("gość: 401; obcy Origin: 403", async () => {
    as("guest");
    expect((await create(persona)).status).toBe(401);
    expect((await list()).status).toBe(401);
    as("owner", "http://evil.example");
    expect((await create(persona)).status).toBe(403);
  });

  it("zalogowany zapisuje personę (makra zostają), widzi tylko swoje", async () => {
    as("owner");
    const res = await create({ ...persona, cardId: cards.public });
    expect(res.status).toBe(201);
    const { persona: saved } = await res.json();
    expect(saved.description).toBe(persona.description);
    expect(saved.card).toEqual({ id: cards.public, name: "public" });
    expect((await list()).body.personas).toHaveLength(1);
    as("other");
    expect((await list()).body.personas).toHaveLength(0);
  });

  it("walidacja: puste imię / za długi opis = 400", async () => {
    as("owner");
    expect((await create({ name: " ", description: "x" })).status).toBe(400);
    expect((await create({ name: "A", description: "x".repeat(8001) })).status).toBe(400);
  });

  it("cardId tylko widocznej karty: cudza prywatna i NSFW dla bez 18+ = 404", async () => {
    as("owner");
    expect((await create({ ...persona, cardId: cards.private })).status).toBe(404);
    as("minor");
    expect((await create({ ...persona, cardId: cards.nsfw })).status).toBe(404);
    as("owner");
    expect((await create({ ...persona, cardId: cards.nsfw })).status).toBe(201);
  });

  it("karta, która przestała być widoczna, znika z linku persony", async () => {
    as("owner");
    const { persona: saved } = await (await create({ ...persona, cardId: cards.public })).json();
    await db.card.update({ where: { id: cards.public }, data: { visibility: "PRIVATE" } });
    const found = (await list()).body.personas.find((p: { id: string }) => p.id === saved.id);
    expect(found.card).toBeNull();
    await db.card.update({ where: { id: cards.public }, data: { visibility: "PUBLIC" } });
  });

  it("eksport karty (JSON i PNG) nie zawiera propozycji persony", async () => {
    const other = await db.user.findUniqueOrThrow({ where: { username: "other" } });
    const row = await db.card.create({
      data: {
        ownerId: other.id,
        visibility: "PUBLIC",
        name: "with-persona",
        searchName: "with-persona",
        description: "d",
        firstMessage: "hi",
        userPersona: JSON.stringify({ name: "Zyta Persona", description: "Sekretny opis persony" }),
      },
    });
    as("owner");
    const { GET } = await import("@/app/api/cards/[id]/export/route");
    for (const format of ["json", "png"]) {
      const res = await GET(
        new Request(`${ORIGIN}/api/cards/${row.id}/export?format=${format}`),
        params(row.id),
      );
      expect(res.status).toBe(200);
      const text = Buffer.from(await res.arrayBuffer()).toString("latin1");
      const json =
        format === "json"
          ? text
          : Buffer.from(/chara\0([A-Za-z0-9+/=]+)/.exec(text)![1]!, "base64").toString("utf8");
      expect(json).toContain("with-persona");
      expect(json).not.toContain("Zyta Persona");
      expect(json).not.toContain("Sekretny opis");
    }
  });

  it("kreator persony: start bez konceptu i z kartą; zapis karty z tej sesji = 400", async () => {
    as("owner");
    const sessions = await import("@/app/api/sessions/route");
    const start = (body: unknown) =>
      sessions.POST(
        new Request(`${ORIGIN}/api/sessions`, {
          method: "POST",
          headers: { "content-type": "application/json", ...Object.fromEntries(current) },
          body: JSON.stringify(body),
        }),
      );
    expect((await start({ mode: "persona", params: { nsfw: "off" } })).status).toBe(201);
    const res = await start({
      mode: "persona",
      params: { concept: "a paramedic", nsfw: "off" },
      sourceCardId: cards.public,
    });
    expect(res.status).toBe(201);
    const { id } = await res.json();
    // Cudza prywatna karta jako źródło persony = 404 (visibility.ts).
    expect(
      (await start({ mode: "persona", params: { nsfw: "off" }, sourceCardId: cards.private }))
        .status,
    ).toBe(404);
    const { POST } = await import("@/app/api/sessions/[id]/card/route");
    const saved = await POST(
      new Request(`${ORIGIN}/api/sessions/${id}/card`, {
        method: "POST",
        headers: { "content-type": "application/json", ...Object.fromEntries(current) },
        body: JSON.stringify({
          card: { name: "X", description: "Y", firstMessage: "", tags: [] },
          visibility: "PRIVATE",
        }),
      }),
      params(id),
    );
    expect(saved.status).toBe(400);
  });

  it("PATCH / DELETE tylko właściciel; cudza = 404", async () => {
    as("owner");
    const { persona: saved } = await (await create(persona)).json();
    const { PATCH, DELETE } = await import("@/app/api/personas/[id]/route");
    as("other");
    expect(
      (await PATCH(request("PATCH", { name: "X", description: "Y" }), params(saved.id))).status,
    ).toBe(404);
    expect((await DELETE(request("DELETE"), params(saved.id))).status).toBe(404);
    as("owner");
    const patched = await PATCH(request("PATCH", { name: "Mara", description: "New" }), params(saved.id));
    expect(patched.status).toBe(200);
    expect((await patched.json()).persona.name).toBe("Mara");
    expect((await DELETE(request("DELETE"), params(saved.id))).status).toBe(204);
    expect((await DELETE(request("DELETE"), params(saved.id))).status).toBe(404);
  });
});
