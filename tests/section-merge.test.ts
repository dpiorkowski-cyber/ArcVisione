import { describe, expect, it } from "vitest";
import { applyParsed, editField, resolvePendingSection } from "@/lib/cards/draft";
import { mergeModelDescription } from "@/lib/cards/section-merge";
import { emptyDraft, type CardDraft } from "@/lib/cards/schema";

const BASE = "[Overview] A.\n\n[Personality] Bold.\n\n[Speech] Clipped.";

describe("mergeModelDescription", () => {
  it("nietknięte sekcje podmienione, nowe wpisane, poprawione przez użytkownika = konflikt", () => {
    const mine = "[Overview] A.\n\n[Personality] Bold and mine.\n\n[Speech] Clipped.";
    const incoming =
      "[Overview] A2.\n\n[Personality] Bold, rewritten.\n\n[Likes] Coffee.\n\n[Speech] Clipped.";
    const merged = mergeModelDescription(mine, BASE, incoming);
    expect(merged.description).toBe(
      "[Overview] A2.\n\n[Personality] Bold and mine.\n\n[Likes] Coffee.\n\n[Speech] Clipped.",
    );
    expect(merged.conflicts).toEqual([
      { key: "personality", title: "Personality", text: "[Personality] Bold, rewritten." },
    ]);
  });

  it("model pominął sekcję (montaż końcowy): nietknięta usunięta, poprawiona zostaje", () => {
    const base = "[Core Identity] X.\n\n[Personality] Bold.\n\n[Notes] model";
    const mine = "[Core Identity] X.\n\n[Personality] Bold.\n\n[Notes] mine";
    const merged = mergeModelDescription(mine, base, "[Overview] O.\n\n[Personality] Bold.");
    expect(merged.description).toBe("[Overview] O.\n\n[Personality] Bold.\n\n[Notes] mine");
  });

  it("sekcja usunięta przez użytkownika nie wraca bez pytania", () => {
    const merged = mergeModelDescription("[Overview] A.", BASE, BASE);
    expect(merged.description).toBe("[Overview] A.");
    expect(merged.conflicts).toEqual([]);
    const changed = mergeModelDescription("[Overview] A.", BASE, `${BASE}`.replace("Bold", "Calm"));
    expect(changed.conflicts.map((c) => c.key)).toEqual(["personality"]);
  });

  it("Small Card bez pustych linii między sekcjami", () => {
    const base = "[Basic Info] N\n[Speech: x]";
    const merged = mergeModelDescription(base, base, "[Basic Info] N\n[Likes: tea]\n[Speech: x]");
    expect(merged.description).toBe("[Basic Info] N\n[Likes: tea]\n[Speech: x]");
  });
});

function modelSays(draft: CardDraft, description: string): CardDraft {
  return applyParsed(draft, { description, warnings: [] });
}

describe("szkic: propozycje sekcji (prośba autora 2026-11-22, sesja Ariadne)", () => {
  it("kolejne fazy nie gubią wcześniejszej propozycji; przyjęcie i odrzucenie osobno", () => {
    let draft = modelSays(emptyDraft(), BASE);
    draft = editField(
      draft,
      "description",
      BASE.replace("Bold.", "Bold, mine.").replace("Clipped.", "Mine."),
    );
    // Faza 1: model zmienia Personality (poprawioną) i dopisuje Likes (pusta).
    draft = modelSays(draft, `${BASE.replace("Bold.", "Bold v2.")}\n\n[Likes] Coffee.`);
    // Faza 2: model zmienia Speech (poprawioną), Personality bez zmian względem v2.
    draft = modelSays(
      draft,
      `${BASE.replace("Bold.", "Bold v2.").replace("Clipped.", "Clipped v2.")}\n\n[Likes] Coffee.`,
    );
    expect(draft.description).toContain("[Likes] Coffee.");
    expect(draft.description).toContain("[Personality] Bold, mine.");
    expect(draft.pendingSections.map((p) => p.key).sort()).toEqual(["personality", "speech"]);

    draft = resolvePendingSection(draft, "personality", "accept");
    expect(draft.description).toContain("[Personality] Bold v2.");
    draft = resolvePendingSection(draft, "speech", "reject");
    expect(draft.description).toContain("[Speech] Mine.");
    expect(draft.pendingSections).toEqual([]);
    expect(draft.edited.description).toBe(true);
  });

  it("po przyjęciu wszystkich propozycji pole znowu „od modelu”", () => {
    let draft = modelSays(emptyDraft(), BASE);
    draft = editField(draft, "description", BASE.replace("Bold.", "Mine."));
    draft = modelSays(draft, BASE.replace("Bold.", "Bold v2."));
    expect(draft.pendingSections).toHaveLength(1);
    draft = resolvePendingSection(draft, "personality", "accept");
    expect(draft.edited.description).toBe(false);
    expect(draft.description).toBe(BASE.replace("Bold.", "Bold v2."));
  });
});
