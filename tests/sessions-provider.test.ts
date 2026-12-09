import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Owner } from "@/lib/sessions/store";
import type { StreamEvent } from "@/lib/sessions/types";

// Faza 5 krok 6: wybór modelu przy starcie sesji (POST /api/sessions, providerRef) i użycie
// go przy generowaniu (tryb mock - każdy provider odtwarza fixture'y, bez sieci).

const ORIGIN = "http://localhost:3000";
const KEY = "sk-test-SESSIONSECRET-0123456789";
let owner: Owner;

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

let aliceId = "";
let bobId = "";
let aliceConn = "";
let bobConn = "";

const alice = (nsfwAllowed = true): Owner => ({
  kind: "user",
  userId: aliceId,
  adultAllowed: true,
  nsfwAllowed,
});

beforeAll(async () => {
  vi.stubEnv("LOCAL_LLM_MODE", "mock");
  vi.stubEnv("MOCK_DELAY_MS", "0");
  const { db } = await import("@/lib/db");
  const { createConnection } = await import("@/lib/providers/store");
  const mk = async () =>
    (
      await db.user.create({
        data: {
          email: `${randomUUID()}@test.local`,
          username: randomUUID(),
          name: "S",
          status: "ACTIVE",
          showAdult: true,
          showNsfw: true,
        },
      })
    ).id;
  aliceId = await mk();
  bobId = await mk();
  aliceConn = (
    await createConnection(aliceId, {
      label: "OR",
      type: "OPENROUTER",
      model: "openai/gpt-4o-mini",
      key: KEY,
      contextLength: 64000,
    })
  ).id;
  bobConn = (await createConnection(bobId, { label: "B", type: "OPENAI", model: "m", key: KEY }))
    .id;
});

async function start(body: Record<string, unknown>) {
  const { POST } = await import("@/app/api/sessions/route");
  return POST(
    new Request(`${ORIGIN}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ mode: "quick", params: { concept: "A test" }, ...body }),
    }),
  );
}

async function generate(id: string): Promise<StreamEvent[]> {
  const { POST } = await import("@/app/api/sessions/[id]/messages/route");
  const res = await POST(
    new Request(`${ORIGIN}/api/sessions/${id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: "{}",
    }),
    { params: Promise.resolve({ id }) },
  );
  const text = await res.text();
  expect(text).not.toContain("SESSIONSECRET");
  return text
    .split("\n\n")
    .filter(Boolean)
    .map((chunk) => JSON.parse(chunk.slice(6)) as StreamEvent);
}

describe("sesja z własnym połączeniem", () => {
  it("gość nie wybierze połączenia (404)", async () => {
    owner = { kind: "guest", guestId: randomUUID() };
    expect((await start({ providerRef: aliceConn })).status).toBe(404);
  });

  it("cudze i nieistniejące połączenie = 404", async () => {
    owner = alice();
    expect((await start({ providerRef: bobConn })).status).toBe(404);
    expect((await start({ providerRef: "nope" })).status).toBe(404);
  });

  it("NSFW na providerze publicznym = 403, na lokalnym OK", async () => {
    owner = alice();
    const pub = await start({ providerRef: aliceConn, params: { concept: "x", nsfw: "on" } });
    expect(pub.status).toBe(403);
    expect(await pub.json()).toEqual({ error: "rating_not_allowed" });
    expect((await start({ params: { concept: "x", nsfw: "on" } })).status).toBe(201);
    expect(
      (await start({ providerRef: aliceConn, params: { concept: "x", nsfw: "limited" } })).status,
    ).toBe(201);
  });

  it("sesja zapisuje ref, widok ma model i okno kontekstu połączenia, mock generuje", async () => {
    owner = alice();
    const res = await start({ providerRef: aliceConn });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };

    const { db } = await import("@/lib/db");
    const row = await db.creatorSession.findUniqueOrThrow({ where: { id } });
    expect(row.providerRef).toBe(aliceConn);

    const { loadSession, toSessionView } = await import("@/lib/sessions/store");
    const view = toSessionView((await loadSession(id, owner))!);
    expect(view.provider).toEqual({
      kind: "public",
      id: aliceConn,
      label: "OR",
      model: "openai/gpt-4o-mini",
    });
    expect(view.context.limit).toBe(64000);
    expect(JSON.stringify(view)).not.toContain("SESSIONSECRET");

    const events = await generate(id);
    expect(events.at(-1)?.type).toBe("done");
    expect(events.some((e) => e.type === "queue")).toBe(false);
  });

  it("domyślnie model lokalny", async () => {
    owner = alice();
    const { id } = (await (await start({})).json()) as { id: string };
    const { db } = await import("@/lib/db");
    expect((await db.creatorSession.findUniqueOrThrow({ where: { id } })).providerRef).toBe(
      "local",
    );
  });

  it("połączenie usunięte w trakcie sesji: provider_missing, wiadomość zostaje", async () => {
    owner = alice();
    const { createConnection, deleteConnection } = await import("@/lib/providers/store");
    const temp = await createConnection(aliceId, {
      label: "tmp",
      type: "ANTHROPIC",
      model: "c",
      key: KEY,
    });
    const { id } = (await (await start({ providerRef: temp.id })).json()) as { id: string };
    await deleteConnection(aliceId, temp.id);

    const { loadSession, toSessionView } = await import("@/lib/sessions/store");
    expect(toSessionView((await loadSession(id, owner))!).provider).toEqual({ kind: "missing" });
    const events = await generate(id);
    expect(events).toEqual([{ type: "error", code: "provider_missing" }]);

    // Generacja zwolniona po błędzie (kolejne żądanie nie dostaje 409 busy).
    const again = await generate(id);
    expect(again).toEqual([{ type: "error", code: "provider_missing" }]);
  });

  it("klucz nie do odszyfrowania: provider_key zamiast błędu serwera", async () => {
    owner = alice();
    const { createConnection } = await import("@/lib/providers/store");
    const conn = await createConnection(aliceId, {
      label: "broken",
      type: "OPENAI",
      model: "m",
      key: KEY,
    });
    const { id } = (await (await start({ providerRef: conn.id })).json()) as { id: string };
    const { db } = await import("@/lib/db");
    await db.providerConnection.update({
      where: { id: conn.id },
      data: { keyTag: new Uint8Array(16) },
    });
    expect(await generate(id)).toEqual([{ type: "error", code: "provider_key" }]);
  });
});

async function switchProvider(id: string, providerRef: string) {
  const { POST } = await import("@/app/api/sessions/[id]/provider/route");
  return POST(
    new Request(`${ORIGIN}/api/sessions/${id}/provider`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ providerRef }),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("przełączenie modelu trwającej sesji (fallback)", () => {
  it("lokalna -> własne połączenie -> lokalna; widok i ref zaktualizowane", async () => {
    owner = alice();
    // Jawnie Safe: domyślne nsfw recipe = on (konto z NSFW na lokalnym = sesja NSFW).
    const { id } = (await (await start({ params: { concept: "x", nsfw: "off" } })).json()) as {
      id: string;
    };
    const res = await switchProvider(id, aliceConn);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { provider: unknown; context: { limit: number } };
    expect(body.provider).toEqual({
      kind: "public",
      id: aliceConn,
      label: "OR",
      model: "openai/gpt-4o-mini",
    });
    expect(body.context.limit).toBe(64000);
    expect(JSON.stringify(body)).not.toContain("SESSIONSECRET");
    const { db } = await import("@/lib/db");
    expect((await db.creatorSession.findUniqueOrThrow({ where: { id } })).providerRef).toBe(
      aliceConn,
    );
    expect((await generate(id)).at(-1)?.type).toBe("done");

    const back = await switchProvider(id, "local");
    expect(((await back.json()) as { provider: unknown }).provider).toEqual({ kind: "local" });
  });

  it("sesja NSFW nie przejdzie na publicznego (403)", async () => {
    owner = alice();
    const { id } = (await (await start({ params: { concept: "x", nsfw: "on" } })).json()) as {
      id: string;
    };
    expect((await switchProvider(id, aliceConn)).status).toBe(403);
  });

  it("serwer w tailnecie (M7): NSFW jak lokalny, sesja NSFW może na niego przejść", async () => {
    const { db } = await import("@/lib/db");
    const { createConnection } = await import("@/lib/providers/store");
    await db.user.update({ where: { id: aliceId }, data: { role: "ADMIN" } });
    try {
      owner = alice();
      const gpu = await createConnection(aliceId, {
        label: "GPU",
        type: "TAILNET",
        model: "qwen",
        key: "",
        baseUrl: "http://100.101.102.103:8000/v1",
      });
      const started = await start({ providerRef: gpu.id, params: { concept: "x", nsfw: "on" } });
      expect(started.status).toBe(201);
      const { id } = (await started.json()) as { id: string };
      const { loadSession } = await import("@/lib/sessions/store");
      const session = (await loadSession(id, owner))!;
      expect(session.rating).toBe("NSFW");
      expect(session.maxRating).toBe("NSFW");
      // Mock: bez sieci, bez kolejki Lemonade.
      const events = await generate(id);
      expect(events.at(-1)?.type).toBe("done");
      expect(events.some((e) => e.type === "queue")).toBe(false);

      const local = (await (await start({ params: { concept: "x", nsfw: "on" } })).json()) as {
        id: string;
      };
      expect((await switchProvider(local.id, gpu.id)).status).toBe(200);
      expect((await switchProvider(local.id, aliceConn)).status).toBe(403);

      // Po odebraniu roli admina połączenie znika: sesja widzi brak modelu.
      const fresh = (await (await start({ providerRef: gpu.id })).json()) as { id: string };
      await db.user.update({ where: { id: aliceId }, data: { role: "USER" } });
      expect((await loadSession(id, owner))!.provider).toEqual({ kind: "missing" });
      expect(await generate(fresh.id)).toEqual([{ type: "error", code: "provider_missing" }]);
    } finally {
      await db.user.update({ where: { id: aliceId }, data: { role: "USER" } });
    }
  });

  it("cudze połączenie 404, gość 404, cudza sesja 404", async () => {
    owner = alice();
    const { id } = (await (await start({})).json()) as { id: string };
    expect((await switchProvider(id, bobConn)).status).toBe(404);
    owner = { kind: "user", userId: bobId, adultAllowed: true, nsfwAllowed: true };
    expect((await switchProvider(id, bobConn)).status).toBe(404);

    owner = { kind: "guest", guestId: randomUUID() };
    const guest = (await (await start({})).json()) as { id: string };
    expect((await switchProvider(guest.id, aliceConn)).status).toBe(404);
  });

  it("w trakcie generowania: 409 busy", async () => {
    owner = alice();
    const { id } = (await (await start({ params: { concept: "x", nsfw: "off" } })).json()) as {
      id: string;
    };
    const { beginGeneration, endGeneration } = await import("@/lib/sessions/generations");
    const generation = beginGeneration(id)!;
    try {
      expect((await switchProvider(id, aliceConn)).status).toBe(409);
    } finally {
      endGeneration(id, generation);
    }
  });
});
