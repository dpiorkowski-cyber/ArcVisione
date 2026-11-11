import { describe, expect, it } from "vitest";
import { getRecipe } from "@/lib/recipes/loader";
import { renderRecipe, renderTemplate, resolveParams } from "@/lib/recipes/render";
import type { Recipe } from "@/lib/recipes/schema";

const guest = { nsfwAllowed: false };
const adult = { nsfwAllowed: true };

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

  it("akceptuje tylko dokładnie 'on' jako włączone NSFW", () => {
    expect(resolveParams(recipe, { concept: "x", nsfw: "yes" }, adult).nsfw).toBe("off");
    expect(resolveParams(recipe, { concept: "x", nsfw: "on" }, adult).nsfw).toBe("on");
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
});
