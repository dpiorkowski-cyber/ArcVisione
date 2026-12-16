import { beforeAll, describe, expect, it, vi } from "vitest";
import type { EntryView, LorebookView } from "@/lib/lorebooks/store";
import { createIsolatedDatabase } from "./setup/isolated-db";

// K11 Open World: generator wpisów (POST /api/lorebooks/[id]/generate) z prawdziwymi sesjami
// Better Auth i trybem mock (fixture'y tests/fixtures/lorebook-generator/happy | revise).

createIsolatedDatabase("lorebook-generator");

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

type Who = "guest" | "author" | "other";
const cookies: Partial<Record<Who, string>> = {};
let db: typeof import("@/lib/db").db;

async function signUpAndIn(username: string): Promise<string> {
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
  await db.user.update({ where: { email }, data: { status: "ACTIVE" } });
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
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      ...Object.fromEntries(current.entries()),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });

/** Zdarzenia SSE z odpowiedzi. */
async function events(res: Response): Promise<{ type: string; [k: string]: unknown }[]> {
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((chunk) => chunk.startsWith("data: "))
    .map((chunk) => JSON.parse(chunk.slice(6)) as { type: string });
}

let bookId = "";
let guildId = "";

beforeAll(async () => {
  vi.stubEnv("LOCAL_LLM_MODE", "mock");
  db = (await import("@/lib/db")).db;
  cookies.author = await signUpAndIn("genauthor");
  cookies.other = await signUpAndIn("genother");
  as("author");
  const list = await import("@/app/api/lorebooks/route");
  const res = await list.POST(
    req("/api/lorebooks", "POST", {
      name: "Halcyon",
      description: "Portowe miasto w popiele.",
      visibility: "PRIVATE",
      rating: "SAFE",
    }),
  );
  bookId = ((await res.json()) as { id: string }).id;
  const entries = await import("@/app/api/lorebooks/[id]/entries/route");
  const created = await entries.POST(
    req(`/api/lorebooks/${bookId}/entries`, "POST", {
      name: "Gildia Popiołu",
      category: "faction",
      keys: ["Gildia Popiołu"],
      secondaryKeys: [],
      selective: false,
      selectiveLogic: 0,
      content: "Gildia Popiołu handluje popiołem.",
      constant: false,
      enabled: true,
      position: 1,
      insertionOrder: 100,
      sticky: null,
      matchWholeWords: false,
    }),
    params({ id: bookId }),
  );
  guildId = ((await created.json()) as { entry: EntryView }).entry.id;
});

async function generate(body: unknown, id = bookId) {
  const { POST } = await import("@/app/api/lorebooks/[id]/generate/route");
  return POST(req(`/api/lorebooks/${id}/generate`, "POST", body), params({ id }));
}

describe("generator wpisów lorebooka", () => {
  it("gość 401, cudzy lorebook 404, revise bez zaznaczenia 400, obcy wpis 400", async () => {
    as("guest");
    expect((await generate({ task: "new" })).status).toBe(401);
    as("other");
    expect((await generate({ task: "new" })).status).toBe(404);
    as("author");
    expect((await generate({ task: "revise" })).status).toBe(400);
    expect((await generate({ task: "new", selectedIds: ["nope"] })).status).toBe(400);
  });

  it("new: propozycje w `done`, nic nie zapisane; dodanie jako wpis modelu", async () => {
    as("author");
    const res = await generate({
      task: "new",
      entryType: "any",
      count: 3,
      cardLanguage: "Polish",
      selectedIds: [guildId],
    });
    expect(res.status).toBe(200);
    const all = await events(res);
    const done = all.find((e) => e.type === "done") as unknown as {
      entries: { fields: { name: string; category: string; keys: string[] } }[];
      revised: string[];
    };
    expect(all.some((e) => e.type === "token")).toBe(true);
    expect(done.entries.map((e) => e.fields.name)).toEqual([
      "Kapitan Ostra Melis",
      "Targ Szarej Soli",
      "Popiołowa Gorączka",
    ]);
    expect(done.entries[0]!.fields.category).toBe("npc");
    expect(done.revised).toEqual([]);
    expect(await db.lorebookEntry.count({ where: { lorebookId: bookId } })).toBe(1);

    const entries = await import("@/app/api/lorebooks/[id]/entries/route");
    const added = await entries.POST(
      req(`/api/lorebooks/${bookId}/entries`, "POST", {
        ...done.entries[0]!.fields,
        origin: "model",
      }),
      params({ id: bookId }),
    );
    expect(added.status).toBe(201);
    const entry = ((await added.json()) as { entry: EntryView }).entry;
    expect(entry.editedByUser).toBe(false);
  });

  it("revise: wersja modelu do pending (nawet dla wpisu nieedytowanego), treść bez zmian", async () => {
    as("author");
    const res = await generate({
      task: "revise",
      selectedIds: [guildId],
      request: "add inflected key variants",
      cardLanguage: "Polish",
    });
    const done = (await events(res)).find((e) => e.type === "done") as unknown as {
      revised: string[];
    };
    expect(done.revised).toEqual([guildId]);
    const one = await import("@/app/api/lorebooks/[id]/route");
    const view = (
      (await (
        await one.GET(req(`/api/lorebooks/${bookId}`, "GET"), params({ id: bookId }))
      ).json()) as {
        lorebook: LorebookView;
      }
    ).lorebook;
    const guild = view.entries.find((e) => e.id === guildId)!;
    expect(guild.content).toBe("Gildia Popiołu handluje popiołem.");
    expect(guild.pending?.keys).toContain("Gildią Popiołu");
    // Ustawienia ST wpisu zostają (model zmienia tylko klucze i treść).
    expect(guild.pending?.position).toBe(1);
  });

  it("prompt: opis i indeks lorebooka, zaznaczone wpisy w całości, kategoria przycięta", async () => {
    const { generatorPrompt } = await import("@/lib/lorebooks/generator");
    const { getVisibleLorebook } = await import("@/lib/lorebooks/store");
    const user = await db.user.findUniqueOrThrow({ where: { email: "genauthor@test.local" } });
    const book = (await getVisibleLorebook(
      { kind: "user", userId: user.id, role: "USER", showAdult: false, showNsfw: false },
      bookId,
    ))!;
    const { system, messages } = generatorPrompt(
      book,
      {
        task: "new",
        entryType: "npc",
        count: 2,
        selectedIds: [guildId],
        chatLanguage: "Polish",
        cardLanguage: "Polish",
        previous: "Lorebook entry: X",
      },
      "Portowe miasto w popiele.",
      "SAFE",
    );
    expect(system).toContain("Entry type: npc.");
    expect(system).toContain("Number of entries: 2.");
    expect(system).toContain("Intimacy level: off.");
    expect(messages[0]!.content).toContain("Portowe miasto w popiele.");
    expect(messages[0]!.content).toContain("Lorebook index (2 entries)");
    expect(messages[0]!.content).toContain("Lorebook entry: Gildia Popiołu");
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(messages[2]!.content).toBe("continue");
  });
});
