import { describe, expect, it } from "vitest";
import { getRecipe } from "@/lib/recipes/loader";
import { renderRecipe, renderTemplate, resolveParams } from "@/lib/recipes/render";
import type { Recipe } from "@/lib/recipes/schema";

const guest = { maxRating: "SAFE" } as const;
const adultOnly = { maxRating: "ADULT" } as const;
const adult = { maxRating: "NSFW" } as const;

const recipe: Recipe = {
  version: "1.0.0",
  title: "Test",
  description: "",
  instructions:
    "Talk in {{ chat_language }}. Card in {{card_language}}. Intimacy: {{ nsfw }}. " +
    "Macros: {{char}} and {{ user }}. Unknown: {{ mystery }}.",
  prompt: "Concept:\n\n{{ concept }}\n\nStart.",
  activities: [],
  parameters: [
    { key: "concept", input_type: "string", requirement: "user_prompt", description: "" },
    {
      key: "chat_language",
      input_type: "string",
      requirement: "optional",
      description: "",
      default: "English",
    },
    {
      key: "card_language",
      input_type: "string",
      requirement: "optional",
      description: "",
      default: "English",
    },
    { key: "nsfw", input_type: "string", requirement: "optional", description: "", default: "on" },
  ],
};

describe("renderRecipe", () => {
  it("podstawia zadeklarowane parametry (z odstępami i bez)", () => {
    const out = renderRecipe(
      recipe,
      { concept: "A tired knight", chat_language: "Polish", card_language: "German" },
      adult,
    );
    expect(out.system).toContain("Talk in Polish.");
    expect(out.system).toContain("Card in German.");
    expect(out.firstUserMessage).toBe("Concept:\n\nA tired knight\n\nStart.");
  });

  it("używa wartości domyślnych dla brakujących i pustych parametrów", () => {
    const out = renderRecipe(recipe, { concept: "x", chat_language: "   " }, adult);
    expect(out.params.chat_language).toBe("English");
    expect(out.params.card_language).toBe("English");
    expect(out.params.nsfw).toBe("on");
  });

  it("zostawia nieznane {{ x }} bez zmian", () => {
    const out = renderRecipe(recipe, { concept: "x" }, adult);
    expect(out.system).toContain("Unknown: {{ mystery }}.");
  });

  it("nigdy nie podmienia makr SillyTavern {{char}} i {{user}}", () => {
    const out = renderRecipe(recipe, { concept: "x" }, adult);
    expect(out.system).toContain("Macros: {{char}} and {{ user }}.");
  });

  it("nie podmienia makr nawet gdy ktoś poda parametry char/user", () => {
    const out = renderRecipe(recipe, { concept: "x", char: "Bob", user: "Alice" }, adult);
    expect(out.system).toContain("{{char}}");
    expect(out.system).toContain("{{ user }}");
  });

  it("nie renderuje ponownie placeholderów z wartości użytkownika", () => {
    const out = renderRecipe(recipe, { concept: "{{ chat_language }} and {{char}} $& $1" }, adult);
    expect(out.firstUserMessage).toContain("{{ chat_language }} and {{char}} $& $1");
  });

  it("wymusza nsfw=off dla gościa, nawet gdy formularz przysłał on", () => {
    const out = renderRecipe(recipe, { concept: "x", nsfw: "on" }, guest);
    expect(out.params.nsfw).toBe("off");
    expect(out.system).toContain("Intimacy: off.");
  });

  it("wymusza nsfw=off dla gościa także przy domyślnym on", () => {
    expect(resolveParams(recipe, { concept: "x" }, guest).nsfw).toBe("off");
  });

  it("akceptuje tylko off / limited / on; nieznana wartość = off", () => {
    expect(resolveParams(recipe, { concept: "x", nsfw: "yes" }, adult).nsfw).toBe("off");
    expect(resolveParams(recipe, { concept: "x", nsfw: "on" }, adult).nsfw).toBe("on");
    expect(resolveParams(recipe, { concept: "x", nsfw: "limited" }, adult).nsfw).toBe("limited");
  });

  it("+18 bez NSFW: on przycięte do limited; gość: limited przycięte do off", () => {
    expect(resolveParams(recipe, { concept: "x", nsfw: "on" }, adultOnly).nsfw).toBe("limited");
    expect(resolveParams(recipe, { concept: "x", nsfw: "limited" }, adultOnly).nsfw).toBe(
      "limited",
    );
    expect(resolveParams(recipe, { concept: "x", nsfw: "limited" }, guest).nsfw).toBe("off");
  });

  it("rzuca błąd, gdy brakuje parametru bez wartości domyślnej", () => {
    expect(() => renderRecipe(recipe, {}, adult)).toThrow(/concept/);
  });
});

describe("renderTemplate", () => {
  it("nie dotyka parametrów spoza listy", () => {
    expect(renderTemplate("{{ a }} {{ b }}", { a: "1" })).toBe("1 {{ b }}");
  });
});

describe("prawdziwe recipe", () => {
  it("szybki kreator gościa: nsfw off, makra zostają, koncept w pierwszej wiadomości", () => {
    const out = renderRecipe(
      getRecipe("quick"),
      { concept: "Elven archivist", chat_language: "Polish" },
      guest,
    );
    expect(out.system).toContain("Talk to the user in Polish.");
    expect(out.system).toContain("Intimacy section: off.");
    expect(out.system).not.toMatch(/\{\{\s*(chat_language|card_language|nsfw|concept)\s*\}\}/);
    expect(out.firstUserMessage).toContain("Elven archivist");
  });

  it("first-message builder nie ma parametru nsfw i przyjmuje kartę", () => {
    const out = renderRecipe(getRecipe("first-message"), { card: "[Overview] {{char}}" }, guest);
    expect(out.params).not.toHaveProperty("nsfw");
    expect(out.firstUserMessage).toContain("[Overview] {{char}}");
  });

  it("quick i builder opisują poziomy intymności; karta bez ograniczeń treści, instrukcje jako nakazy", () => {
    for (const key of ["quick", "builder"] as const) {
      const out = renderRecipe(getRecipe(key), { concept: "x", nsfw: "limited" }, adultOnly);
      expect(out.system).toContain("Intimacy section: limited.");
      expect(out.system).toContain("- limited: mature themes are allowed");
      expect(out.system).toContain("only for creation and roleplay on a local LLM");
      expect(out.system).toMatch(/never holds warnings or content restrictions/);
      expect(out.system).toContain("# ROLEPLAY INSTRUCTIONS");
      expect(out.system).not.toMatch(/Never put rules/);
    }
  });

  it("instrukcje dla roleplayu: sekcje [Roleplay Notes] / [How to Play] w układzie Description", async () => {
    const { expectedSections } = await import("@/lib/cards/expected-sections");
    const titles = (key: Parameters<typeof getRecipe>[0]) =>
      expectedSections(getRecipe(key).instructions, { intimacy: true }).map((s) => s.title);
    for (const key of ["builder", "quick", "minimal", "compressor"] as const) {
      const list = titles(key);
      // Przed [Intimacy] (Intimacy zostaje na końcu, przed [Tags]).
      expect(list.indexOf("Roleplay Notes"), key).toBe(list.indexOf("Intimacy") - 1);
    }
    for (const key of ["world", "world-quick"] as const) {
      const list = titles(key);
      expect(list.indexOf("How to Play"), key).toBe(list.indexOf("The Player's Place") + 1);
      expect(getRecipe(key).instructions).not.toContain("No rules for the narrator");
    }
  });

  it("kreatory świata: etap z listy braków aplikacji (ta sama fraza co world-state.ts)", async () => {
    const { worldStateText } = await import("@/lib/lorebooks/world-state");
    const { emptyDraft } = await import("@/lib/cards/schema");
    const state = worldStateText({ ...emptyDraft(), description: "[World Overview] Name: X" });
    const phrase = "Still missing in the card";
    expect(state).toContain(`${phrase}: System Prompt`);
    for (const key of ["world", "world-quick"] as const) {
      const text = getRecipe(key).instructions;
      expect(text, key).toContain(`"${phrase}"`);
      expect(text, key).toMatch(/FIRST missing/);
      expect(text, key).toMatch(/never write two (?:stages|parts) in one message/);
    }
  });
});
