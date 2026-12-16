import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createCard, getVisibleCard, setCardImage, updateCard } from "@/lib/cards/store";
import { getCardVersion, listCardVersions, MAX_CARD_VERSIONS } from "@/lib/cards/versions";
import type { Viewer } from "@/lib/cards/visibility";
import { db } from "@/lib/db";

// M3: historia zmian treści karty.

let currentViewer: Viewer = { kind: "guest", guestId: null };
vi.mock("@/lib/viewer", () => ({ getViewer: async () => currentViewer }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

const { GET: listRoute } = await import("@/app/api/cards/[id]/versions/route");
const { GET: versionRoute, POST: restoreRoute } =
  await import("@/app/api/cards/[id]/versions/[version]/route");

let author: Viewer;
let other: Viewer;
let authorId = "";

async function makeUser(): Promise<string> {
  const u = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "T",
      status: "ACTIVE",
    },
  });
  return u.id;
}

beforeAll(async () => {
  authorId = await makeUser();
  author = { kind: "user", userId: authorId, role: "USER", showAdult: false, showNsfw: false };
  other = {
    kind: "user",
    userId: await makeUser(),
    role: "USER",
    showAdult: false,
    showNsfw: false,
  };
});

beforeEach(() => {
  currentViewer = author;
});

const base = {
  name: "Halcyon",
  description: "Wersja pierwsza.",
  firstMessage: "Start.",
  tags: ["fantasy"],
};

function newCard(visibility: "PUBLIC" | "PRIVATE" = "PUBLIC") {
  return createCard(
    {
      imageKey: null,
      recipeKey: "manual",
      recipeVersion: null,
      owner: { kind: "user", userId: authorId, visibility, rating: "SAFE" },
    },
    {
      ...base,
      alternateGreetings: ["Wariant A"],
      userPersona: { name: "Ty", description: "Gość" },
    },
  );
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const vctx = (id: string, version: number | string) => ({
  params: Promise.resolve({ id, version: String(version) }),
});
const post = (url: string) =>
  new Request(url, { method: "POST", headers: { Origin: "http://localhost:3000" } });

describe("historia zmian karty", () => {
  it("zapis treści zapamiętuje poprzednią wersję; zapis bez zmian nie tworzy wersji", async () => {
    const id = await newCard();
    await updateCard(id, { ...base, description: "Wersja druga.", tags: ["fantasy", "port"] });
    await updateCard(id, { ...base, description: "Wersja druga.", tags: ["port", "fantasy"] });
    const list = await listCardVersions(id);
    expect(list.map((v) => v.version)).toEqual([1]);
    const v1 = await getCardVersion(id, 1);
    expect(v1?.description).toBe("Wersja pierwsza.");
    expect(v1?.tags).toEqual(["fantasy"]);
    expect(v1?.alternateGreetings).toEqual(["Wariant A"]);
    expect(v1?.userPersona).toEqual({ name: "Ty", description: "Gość" });
  });

  it("zmiana obrazu podbija numer, ale nie tworzy wersji treści", async () => {
    const id = await newCard();
    await setCardImage(id, "a".repeat(32));
    await updateCard(id, { ...base, description: "Po obrazie." });
    expect((await listCardVersions(id)).map((v) => v.version)).toEqual([2]);
  });

  it(`trzyma najwyżej ${MAX_CARD_VERSIONS} wersji (najstarsze znikają)`, async () => {
    const id = await newCard();
    for (let i = 0; i < MAX_CARD_VERSIONS + 3; i++) {
      await updateCard(id, { ...base, description: `Zmiana ${i}` });
    }
    const list = await listCardVersions(id);
    expect(list).toHaveLength(MAX_CARD_VERSIONS);
    expect(list.at(-1)?.version).toBe(4);
  });

  it("trasy: autor widzi listę i podgląd, przywraca wersję jako nową", async () => {
    const id = await newCard();
    await updateCard(id, { ...base, description: "Zła zmiana.", alternateGreetings: [] });

    const list = await listRoute(new Request("http://localhost/x"), ctx(id));
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ current: 2, versions: [{ version: 1 }] });

    const view = await versionRoute(new Request("http://localhost/x"), vctx(id, 1));
    expect((await view.json()).description).toBe("Wersja pierwsza.");

    const restored = await restoreRoute(post("http://localhost:3000/x"), vctx(id, 1));
    expect(restored.status).toBe(204);
    const card = await getVisibleCard(author, id);
    expect(card?.description).toBe("Wersja pierwsza.");
    expect(card?.alternateGreetings).toEqual(["Wariant A"]);
    expect(card?.version).toBe(3);
    // Zła zmiana też została w historii.
    expect((await listCardVersions(id)).map((v) => v.version)).toEqual([2, 1]);
  });

  it("obcy (także przy karcie publicznej) i gość dostają 404; zły numer = 404", async () => {
    const id = await newCard("PUBLIC");
    await updateCard(id, { ...base, description: "Zmiana." });
    for (const viewer of [other, { kind: "guest", guestId: null } as Viewer]) {
      currentViewer = viewer;
      expect((await listRoute(new Request("http://localhost/x"), ctx(id))).status).toBe(404);
      expect((await versionRoute(new Request("http://localhost/x"), vctx(id, 1))).status).toBe(404);
      expect((await restoreRoute(post("http://localhost:3000/x"), vctx(id, 1))).status).toBe(404);
    }
    currentViewer = author;
    expect((await versionRoute(new Request("http://localhost/x"), vctx(id, "abc"))).status).toBe(
      404,
    );
    expect((await versionRoute(new Request("http://localhost/x"), vctx(id, 99))).status).toBe(404);
    expect((await getVisibleCard(author, id))?.description).toBe("Zmiana.");
  });

  it("przywrócenie z obcego Origin = 403", async () => {
    const id = await newCard();
    await updateCard(id, { ...base, description: "Zmiana." });
    const res = await restoreRoute(
      new Request("http://localhost:3000/x", {
        method: "POST",
        headers: { Origin: "http://evil.example" },
      }),
      vctx(id, 1),
    );
    expect(res.status).toBe(403);
  });
});
