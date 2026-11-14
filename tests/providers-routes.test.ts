import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/viewer";

// Faza 5 krok 4: trasy /api/me/providers. Zalogowany użytkownik podmieniony (sesje Better
// Auth testuje routes-visibility), fetch do providerów podmieniony - bez sieci.
// Każda odpowiedź sprawdzana: klucz nie może się pojawić w treści.

const ORIGIN = "http://localhost:3000";
const KEY = "sk-or-v1-LEAKCHECKSECRET-0123456789-abcd";
const KEY2 = "sk-or-v1-SECONDLEAKCHECK-9876543210-wxyz";
let user: CurrentUser | null = null;

vi.mock("@/lib/viewer", () => ({ getCurrentUser: async () => user }));

function mkUser(id: string): CurrentUser {
  return {
    id,
    username: id,
    email: `${id}@t.local`,
    role: "USER",
    showAdult: false,
    showNsfw: false,
    locale: "pl",
  };
}

let alice: CurrentUser;
let bob: CurrentUser;

beforeAll(async () => {
  const { db } = await import("@/lib/db");
  const create = async () =>
    db.user.create({
      data: {
        email: `${randomUUID()}@test.local`,
        username: randomUUID(),
        name: "R",
        status: "ACTIVE",
      },
    });
  alice = mkUser((await create()).id);
  bob = mkUser((await create()).id);
});

let providerStatus = 200;
const seenUrls: string[] = [];
function stubProvider() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    seenUrls.push(url);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const auth = headers.authorization ?? headers["x-api-key"] ?? "";
    if (providerStatus !== 200) {
      return new Response(`error for ${auth}`, { status: providerStatus });
    }
    if (url.endsWith("/auth/key")) return Response.json({ data: { label: auth } });
    return Response.json({
      data: [{ id: "openai/gpt-4o-mini", context_length: 128000 }, { id: "meta/llama" }],
    });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  providerStatus = 200;
});

async function call(
  method: string,
  path: string,
  body?: unknown,
  origin = ORIGIN,
): Promise<{ status: number; text: string; json: unknown }> {
  const req = new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", origin },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let res: Response;
  const idMatch = /^\/api\/me\/providers\/([^/]+)$/.exec(path);
  if (path === "/api/me/providers") {
    const mod = await import("@/app/api/me/providers/route");
    res = await (method === "GET" ? mod.GET(req) : mod.POST(req));
  } else if (path === "/api/me/providers/models") {
    const mod = await import("@/app/api/me/providers/models/route");
    res = await mod.POST(req);
  } else if (idMatch) {
    const mod = await import("@/app/api/me/providers/[id]/route");
    const ctx = { params: Promise.resolve({ id: idMatch[1] }) };
    res = await (method === "PATCH" ? mod.PATCH(req, ctx) : mod.DELETE(req, ctx));
  } else {
    throw new Error(path);
  }
  const text = await res.text();
  expect(text).not.toContain("LEAKCHECKSECRET");
  expect(text).not.toContain("SECONDLEAKCHECK");
  return { status: res.status, text, json: text ? JSON.parse(text) : null };
}

const valid = { label: "Mój OR", type: "OPENROUTER", model: "openai/gpt-4o-mini", key: KEY };

describe("/api/me/providers", () => {
  it("gość: 401 na każdej trasie", async () => {
    user = null;
    stubProvider();
    expect((await call("GET", "/api/me/providers")).status).toBe(401);
    expect((await call("POST", "/api/me/providers", valid)).status).toBe(401);
    expect(
      (await call("POST", "/api/me/providers/models", { type: "OPENAI", key: KEY })).status,
    ).toBe(401);
    expect((await call("PATCH", "/api/me/providers/x", { label: "a" })).status).toBe(401);
    expect((await call("DELETE", "/api/me/providers/x")).status).toBe(401);
  });

  it("obcy Origin: 403", async () => {
    user = alice;
    stubProvider();
    expect((await call("POST", "/api/me/providers", valid, "http://evil.test")).status).toBe(403);
  });

  it("lista modeli dla nowego klucza", async () => {
    user = alice;
    stubProvider();
    const res = await call("POST", "/api/me/providers/models", { type: "OPENROUTER", key: KEY });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      models: [{ id: "meta/llama" }, { id: "openai/gpt-4o-mini", contextLength: 128000 }],
    });
    expect(seenUrls.every((u) => u.startsWith("https://openrouter.ai/api/v1/"))).toBe(true);
  });

  it("zły klucz -> 400 invalid_key; provider niedostępny -> 502", async () => {
    user = alice;
    stubProvider();
    providerStatus = 401;
    const bad = await call("POST", "/api/me/providers", valid);
    expect(bad).toMatchObject({ status: 400, json: { error: "invalid_key" } });
    providerStatus = 500;
    const down = await call("POST", "/api/me/providers/models", { type: "OPENAI", key: KEY });
    expect(down).toMatchObject({ status: 502, json: { error: "provider_unavailable" } });
  });

  it("model spoza listy -> 400 model_not_available", async () => {
    user = alice;
    stubProvider();
    const res = await call("POST", "/api/me/providers", { ...valid, model: "nope" });
    expect(res).toMatchObject({ status: 400, json: { error: "model_not_available" } });
  });

  it("zapis, lista, zmiana, usunięcie; cudze id = 404", async () => {
    user = alice;
    stubProvider();
    const created = await call("POST", "/api/me/providers", valid);
    expect(created.status).toBe(201);
    const conn = (created.json as { connection: { id: string; keyHint: string } }).connection;
    expect(conn.keyHint).toBe("sk-...abcd");

    const list = await call("GET", "/api/me/providers");
    expect((list.json as { connections: { id: string }[] }).connections.map((c) => c.id)).toContain(
      conn.id,
    );

    const models = await call("POST", "/api/me/providers/models", { id: conn.id });
    expect(models.status).toBe(200);

    const patched = await call("PATCH", `/api/me/providers/${conn.id}`, {
      label: "Nowa",
      model: "meta/llama",
      key: KEY2,
    });
    expect(patched.status).toBe(200);
    expect(patched.json).toMatchObject({
      connection: { label: "Nowa", model: "meta/llama", keyHint: "sk-...wxyz" },
    });

    user = bob;
    expect((await call("PATCH", `/api/me/providers/${conn.id}`, { label: "x" })).status).toBe(404);
    expect((await call("DELETE", `/api/me/providers/${conn.id}`)).status).toBe(404);
    expect((await call("POST", "/api/me/providers/models", { id: conn.id })).status).toBe(404);
    const bobList = await call("GET", "/api/me/providers");
    expect(bobList.json).toEqual({ connections: [] });

    user = alice;
    expect((await call("DELETE", `/api/me/providers/${conn.id}`)).status).toBe(204);
    expect((await call("DELETE", `/api/me/providers/${conn.id}`)).status).toBe(404);
  });

  it("klucz nie do odszyfrowania: lista modeli 409 key_unreadable, nowy klucz naprawia", async () => {
    user = alice;
    stubProvider();
    const created = await call("POST", "/api/me/providers", valid);
    const id = (created.json as { connection: { id: string } }).connection.id;
    const { db } = await import("@/lib/db");
    // Jak po zmianie APP_ENCRYPTION_KEY: tag GCM się nie zgadza.
    await db.providerConnection.update({
      where: { id },
      data: { keyTag: new Uint8Array(16) },
    });
    const models = await call("POST", "/api/me/providers/models", { id });
    expect(models).toMatchObject({ status: 409, json: { error: "key_unreadable" } });
    const label = await call("PATCH", `/api/me/providers/${id}`, { label: "tylko nazwa" });
    expect(label.status).toBe(200);
    const fixed = await call("PATCH", `/api/me/providers/${id}`, { key: KEY2 });
    expect(fixed.status).toBe(200);
    expect((await call("POST", "/api/me/providers/models", { id })).status).toBe(200);
  });

  it("nieprawidłowe dane -> 400", async () => {
    user = alice;
    stubProvider();
    expect((await call("POST", "/api/me/providers", { ...valid, type: "LOCAL" })).status).toBe(400);
    expect(
      (await call("POST", "/api/me/providers", { ...valid, key: "a b c d e f g h" })).status,
    ).toBe(400);
    expect((await call("PATCH", "/api/me/providers/x", {})).status).toBe(400);
  });
});
