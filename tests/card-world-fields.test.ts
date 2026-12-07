import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createCard, getVisibleCard, updateCard } from "@/lib/cards/store";
import type { Viewer } from "@/lib/cards/visibility";
import { db } from "@/lib/db";

// K4 Open World: alternate_greetings dla wszystkich kart, pola narratora tylko dla WORLD.

let viewer: Viewer;
let userId = "";

beforeAll(async () => {
  const u = await db.user.create({
    data: {
      email: `${randomUUID()}@test.local`,
      username: randomUUID(),
      name: "T",
      status: "ACTIVE",
    },
  });
  userId = u.id;
  viewer = { kind: "user", userId, role: "USER", showAdult: false, showNsfw: false };
});

const base = {
  name: "Halcyon",
  description: "Miasto portowe.",
  firstMessage: "Deszcz nad dokami.",
  tags: ["fantasy"],
};

function source(kind: "CHARACTER" | "WORLD") {
  return {
    imageKey: null,
    recipeKey: "manual",
    recipeVersion: null,
    kind,
    owner: {
      kind: "user" as const,
      userId,
      visibility: "PRIVATE" as const,
      rating: "SAFE" as const,
    },
  };
}

describe("pola karty Open World", () => {
  it("karta świata zapisuje warianty i instrukcje narratora", async () => {
    const id = await createCard(source("WORLD"), {
      ...base,
      alternateGreetings: ["A", " ", "B"],
      systemPrompt: "{{original}}\n\nNarrator.",
      postHistory: "{{original}}\n\nGracz decyduje.",
    });
    const card = await getVisibleCard(viewer, id);
    expect(card?.kind).toBe("WORLD");
    expect(card?.alternateGreetings).toEqual(["A", "B"]);
    expect(card?.systemPrompt).toBe("{{original}}\n\nNarrator.");
    expect(card?.postHistory).toBe("{{original}}\n\nGracz decyduje.");

    // edycja bez pól opcjonalnych = bez zmiany; pusta lista = usunięcie wariantów
    await updateCard(id, { ...base, name: "Halcyon II" }, "WORLD");
    expect((await getVisibleCard(viewer, id))?.alternateGreetings).toEqual(["A", "B"]);
    await updateCard(id, { ...base, alternateGreetings: [], systemPrompt: "" }, "WORLD");
    const after = await getVisibleCard(viewer, id);
    expect(after?.alternateGreetings).toEqual([]);
    expect(after?.systemPrompt).toBe("");
    expect(after?.postHistory).toBe("{{original}}\n\nGracz decyduje.");
  });

  it("karta postaci: warianty tak, instrukcje narratora nigdy", async () => {
    const id = await createCard(source("CHARACTER"), {
      ...base,
      alternateGreetings: ["A"],
      systemPrompt: "Nie powinno się zapisać.",
      postHistory: "Też nie.",
    });
    let card = await getVisibleCard(viewer, id);
    expect(card?.kind).toBe("CHARACTER");
    expect(card?.alternateGreetings).toEqual(["A"]);
    expect(card?.systemPrompt).toBe("");
    expect(card?.postHistory).toBe("");

    await updateCard(id, { ...base, systemPrompt: "Dalej nie." }, "CHARACTER");
    card = await getVisibleCard(viewer, id);
    expect(card?.systemPrompt).toBe("");
  });
});
