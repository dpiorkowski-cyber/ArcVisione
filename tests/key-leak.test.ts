import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Owner } from "@/lib/sessions/store";
import type { CurrentUser } from "@/lib/viewer";

// Faza 5, „Gotowe, gdy”: klucz nie pojawia się w żadnej odpowiedzi API ani logu.
// Przekrojowo: trasy providerów, start sesji, widok sesji, SSE z błędem prawdziwego
// (nie-mock) wywołania providera i wszystkie wywołania console.*. Provider podmieniony
// (fetch) i celowo odsyła klucz w treści błędu - gorszy przypadek niż prawdziwe API.

const ORIGIN = "http://localhost:3000";
const KEY = "sk-or-v1-CROSSCUTLEAKPROBE-0123456789-qq77";
const PROBE = "CROSSCUTLEAKPROBE";

let owner: Owner;
let user: CurrentUser | null = null;

vi.mock("@/lib/viewer", () => ({
  getCurrentUser: async () => user,
  getViewer: async () =>
    user
      ? { kind: "user", userId: user.id, role: "USER", showAdult: false, showNsfw: false }
      : { kind: "guest" },
}));
vi.mock("@/lib/sessions/access", async () => {
  const store = await import("@/lib/sessions/store");
  return {
    ensureOwner: async () => owner,
    currentOwner: async () => owner,
    ownerSubject: (o: Owner) => (o.kind === "user" ? `user:${o.userId}` : `guest:${o.guestId}`),
    sessionFromRequest: async (_request: Request, id: string) => {
      const session = await store.loadSession(id, owner);
      return session
        ? { session, owner }
        : { error: Response.json({ error: "not_found" }, { status: 404 }) };
    },
  };
});

const logged: string[] = [];
let providerFails = false;

beforeAll(async () => {
  vi.stubEnv("LOCAL_LLM_MODE", "lemonade");
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(
        args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))).join(" "),
      );
      try {
        logged.push(JSON.stringify(args));
      } catch {
        // cykliczne obiekty - wystarczy String()
      }
    });
  }
  // Provider: echo klucza w każdej odpowiedzi błędu; poprawna lista modeli i strumień.
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const auth = headers.get("authorization") ?? headers.get("x-api-key") ?? "";
    if (providerFails) {
      return Response.json(
        { error: { message: `Incorrect API key provided: ${auth}`, code: "invalid_api_key" } },
        { status: 401 },
      );
    }
    if (url.endsWith("/auth/key")) return Response.json({ data: { label: auth } });
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "m1" }] });
    return Response.json({ error: { message: `unexpected ${auth}` } }, { status: 500 });
  });

  const { db } = await import("@/lib/db");
  const row = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "L",
      status: "ACTIVE",
    },
  });
  owner = { kind: "user", userId: row.id, adultAllowed: false, nsfwAllowed: false };
  user = {
    id: row.id,
    username: row.username!,
    email: row.email,
    role: "USER",
    showAdult: false,
    showNsfw: false,
    locale: "pl",
  };
});

afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function req(path: string, method: string, body?: unknown) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function text(res: Response | Promise<Response>): Promise<string> {
  const body = await (await res).text();
  expect(body).not.toContain(PROBE);
  return body;
}

describe("klucz nie wycieka (przekrojowo)", () => {
  it("trasy providerów, sesja i SSE błędu providera", async () => {
    const providers = await import("@/app/api/me/providers/route");
    const one = await import("@/app/api/me/providers/[id]/route");
    const models = await import("@/app/api/me/providers/models/route");

    providerFails = false;
    const created = JSON.parse(
      await text(
        providers.POST(
          req("/api/me/providers", "POST", {
            label: "L",
            type: "OPENROUTER",
            model: "m1",
            key: KEY,
          }),
        ),
      ),
    ) as { connection: { id: string } };
    const id = created.connection.id;
    await text(providers.GET(req("/api/me/providers", "GET")));
    await text(models.POST(req("/api/me/providers/models", "POST", { id })));
    const ctx = { params: Promise.resolve({ id }) };
    await text(one.PATCH(req(`/api/me/providers/${id}`, "PATCH", { label: "L2" }), ctx));

    // Sesja na tym połączeniu: start, widok, zapis w bazie.
    const sessions = await import("@/app/api/sessions/route");
    const started = JSON.parse(
      await text(
        sessions.POST(
          req("/api/sessions", "POST", {
            mode: "quick",
            params: { concept: "c", nsfw: "off" },
            providerRef: id,
          }),
        ),
      ),
    ) as { id: string };
    const { db } = await import("@/lib/db");
    expect(
      JSON.stringify(await db.creatorSession.findUniqueOrThrow({ where: { id: started.id } })),
    ).not.toContain(PROBE);
    const { loadSession, toSessionView } = await import("@/lib/sessions/store");
    expect(JSON.stringify(toSessionView((await loadSession(started.id, owner))!))).not.toContain(
      PROBE,
    );

    // Prawdziwe (nie-mock) wywołanie providera kończy się 401 z kluczem w treści.
    providerFails = true;
    const messages = await import("@/app/api/sessions/[id]/messages/route");
    const sse = await text(
      messages.POST(req(`/api/sessions/${started.id}/messages`, "POST", {}), {
        params: Promise.resolve({ id: started.id }),
      }),
    );
    expect(sse).toContain('"code":"provider"');

    // Generator wpisów lorebooka (K11) na tym połączeniu: ten sam błąd providera w SSE.
    const book = await db.lorebook.create({
      data: {
        ownerId: owner.kind === "user" ? owner.userId : "",
        name: "L",
        searchName: "l",
        description: "",
        visibility: "PRIVATE",
        rating: "SAFE",
      },
    });
    const generate = await import("@/app/api/lorebooks/[id]/generate/route");
    const generated = await text(
      generate.POST(
        req(`/api/lorebooks/${book.id}/generate`, "POST", { task: "new", providerRef: id }),
        { params: Promise.resolve({ id: book.id }) },
      ),
    );
    expect(generated).toContain('"code":"provider"');

    // Błędy tras providerów przy kluczu odrzuconym przez providera.
    await text(
      providers.POST(
        req("/api/me/providers", "POST", { label: "x", type: "OPENAI", model: "m1", key: KEY }),
      ),
    );
    await text(
      models.POST(req("/api/me/providers/models", "POST", { type: "ANTHROPIC", key: KEY })),
    );
    await text(one.PATCH(req(`/api/me/providers/${id}`, "PATCH", { key: KEY }), ctx));
    await text(one.DELETE(req(`/api/me/providers/${id}`, "DELETE"), ctx));

    expect(logged.join("\n")).not.toContain(PROBE);
  });
});
