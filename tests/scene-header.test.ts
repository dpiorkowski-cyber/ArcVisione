import { describe, expect, it } from "vitest";
import { applyNewMessages, editField, setSceneVariant } from "@/lib/cards/draft";
import {
  applySceneVariant,
  currentSceneVariant,
  fixedSceneHeader,
  sceneStyleOf,
  splitSceneHeader,
  withSceneHeader,
} from "@/lib/cards/scene-header";
import { emptyDraft } from "@/lib/cards/schema";
import { getRecipe } from "@/lib/recipes/loader";
import { renderRecipe } from "@/lib/recipes/render";
import { modeToRecipeKey, type CreatorMode } from "@/lib/recipes/schema";

const MODERN =
  "[🕰️ 21:15 | 🗓️ Day 1, Wednesday, 4 November 2026 (AD) | 📍 Kawiarnia Pod Lipami | 🌧️ Rain, 8°C]";
const FANTASY =
  "[🕰️ 06:30 | 🗓️ Day 1, Monday, 14 Frostfall 812 (Age of Embers) | 📍 The Gilded Stag | ❄️ Snow, -3°C]";
const BODY = 'Rain taps the glass. "You came," {{char}} says to {{user}}.';

describe("znacznik sceny: rozpoznanie", () => {
  it("modern: styl, miejsce i era z pierwszej linii, treść bez znacznika", () => {
    const { header, body } = splitSceneHeader(`${MODERN}\n\n${BODY}`);
    expect(header).toEqual({
      line: MODERN,
      style: "modern",
      place: "Kawiarnia Pod Lipami",
      era: "AD",
    });
    expect(body).toBe(BODY);
  });

  it("fantasy: nazwa ery z nawiasu w dacie", () => {
    const { header } = splitSceneHeader(`${FANTASY}\n${BODY}`);
    expect(header?.style).toBe("fantasy");
    expect(header?.era).toBe("Age of Embers");
    expect(header?.place).toBe("The Gilded Stag");
  });

  it("emoji bez selektora wariantu (model zgubił U+FE0F) też jest znacznikiem", () => {
    const line = MODERN.replace("🕰️", "\u{1F570}").replace("🗓️", "\u{1F5D3}");
    expect(splitSceneHeader(`${line}\n\n${BODY}`).header?.place).toBe("Kawiarnia Pod Lipami");
  });

  it("zwykły tekst i nawias bez zegara nie są znacznikiem", () => {
    expect(splitSceneHeader(BODY).header).toBeNull();
    expect(splitSceneHeader("[Overview]\nX").header).toBeNull();
  });
});

describe("znacznik sceny: styl karty źródłowej (modyfikator, test autora 2026-12-06)", () => {
  it("fantasy / modern / brak znacznika", () => {
    expect(sceneStyleOf(`${FANTASY}\n\n${BODY}`)).toBe("fantasy");
    expect(sceneStyleOf(`${MODERN}\n\n${BODY}`)).toBe("modern");
    expect(sceneStyleOf(BODY)).toBe("off");
    expect(sceneStyleOf("")).toBe("off");
  });
});

describe("znacznik sceny: wartości stałe i przełączanie", () => {
  it("wersje stałe z wzoru autora (miejsce i era do uzupełnienia)", () => {
    expect(fixedSceneHeader("modern")).toBe(
      "[🕰️ 08:00 | 🗓️ Day 1, Friday, 1 May 2026 (AD) | 📍 [Insert Place] | ☀️ Sunny, 15°C]",
    );
    expect(fixedSceneHeader("fantasy", "Karczma", "Era Smoków")).toBe(
      "[🕰️ 08:00 | 🗓️ Day 1, Friday, 1 May 1000 (Era Smoków) | 📍 Karczma | ☀️ Sunny, 15°C]",
    );
    expect(fixedSceneHeader("fantasy")).toContain("1 May 1000 ([Insert Era]) | 📍 [Insert Place]");
  });

  it("model -> stałe -> model: miejsce i era zostają od modelu, tekst sceny bez zmian", () => {
    const text = `${FANTASY}\n\n${BODY}`;
    const fixed = applySceneVariant(text, "fixed", FANTASY);
    expect(fixed).toBe(
      `[🕰️ 08:00 | 🗓️ Day 1, Friday, 1 May 1000 (Age of Embers) | 📍 The Gilded Stag | ☀️ Sunny, 15°C]\n\n${BODY}`,
    );
    expect(currentSceneVariant(fixed, FANTASY)).toBe("fixed");
    const back = applySceneVariant(fixed, "model", FANTASY);
    expect(back).toBe(text);
    expect(currentSceneVariant(back, FANTASY)).toBe("model");
  });

  it("znacznik zmieniony ręcznie = custom; bez znacznika = null", () => {
    const custom = withSceneHeader(BODY, MODERN.replace("21:15", "22:00"));
    expect(currentSceneVariant(custom, MODERN)).toBe("custom");
    expect(currentSceneVariant(BODY, MODERN)).toBeNull();
  });

  it("wstawienie, podmiana i usunięcie znacznika", () => {
    const inserted = withSceneHeader(BODY, fixedSceneHeader("modern"));
    expect(inserted).toBe(`${fixedSceneHeader("modern")}\n\n${BODY}`);
    expect(withSceneHeader(inserted, MODERN)).toBe(`${MODERN}\n\n${BODY}`);
    expect(withSceneHeader(inserted, null)).toBe(BODY);
    expect(withSceneHeader("", MODERN)).toBe(MODERN);
  });
});

describe("znacznik sceny w szkicu kreatora", () => {
  const reply = `First Message\n\`\`\`text\n${MODERN}\n\n${BODY}\n\`\`\``;
  const messages = [
    { role: "user" as const, content: "concept" },
    { role: "assistant" as const, content: reply },
  ];

  it("wariant model: znacznik od modelu w tekście i zapamiętany", () => {
    const draft = applyNewMessages(emptyDraft(), messages);
    expect(draft.firstMessage).toBe(`${MODERN}\n\n${BODY}`);
    expect(draft.scene).toEqual({ model: MODERN, variant: "model" });
  });

  it("wariant stały z formularza: w tekście wartości stałe, wersja modelu zapamiętana", () => {
    const start = { ...emptyDraft(), scene: { model: null, variant: "fixed" as const } };
    const draft = applyNewMessages(start, messages);
    expect(draft.firstMessage).toBe(
      `${fixedSceneHeader("modern", "Kawiarnia Pod Lipami")}\n\n${BODY}`,
    );
    expect(draft.scene.model).toBe(MODERN);
    const back = setSceneVariant(draft, "model");
    expect(back.firstMessage).toBe(`${MODERN}\n\n${BODY}`);
    expect(back.edited.firstMessage).toBe(false);
  });

  it("pole poprawione ręcznie: wersja modelu w pending też dostaje wybrany wariant", () => {
    const edited = editField(
      { ...emptyDraft(), scene: { model: null, variant: "fixed" } },
      "firstMessage",
      "Mine.",
    );
    const draft = applyNewMessages(edited, messages);
    expect(draft.firstMessage).toBe("Mine.");
    expect(draft.pending.firstMessage).toMatch(/^\[🕰️ 08:00 /);
    expect(setSceneVariant(draft, "model").pending.firstMessage).toBe(`${MODERN}\n\n${BODY}`);
  });
});

describe("znacznik sceny w recipe", () => {
  const modes: CreatorMode[] = ["full", "quick", "small", "first-message", "modify"];

  it.each(modes)("%s: parametr scene_header (domyślnie modern) trafia do instrukcji", (mode) => {
    const recipe = getRecipe(modeToRecipeKey[mode]);
    expect(recipe.parameters.find((p) => p.key === "scene_header")?.default).toBe("modern");
    const input = { concept: "x", card: "x", scene_header: "fantasy" };
    const rendered = renderRecipe(recipe, input, { maxRating: "SAFE" });
    expect(rendered.system).toContain("Scene header: fantasy.");
    expect(rendered.system).toContain("# SCENE HEADER");
    expect(rendered.system).not.toContain("{{ scene_header }}");
  });

  it("kompresor nie ma znacznika (nie zmienia First Message)", () => {
    const recipe = getRecipe(modeToRecipeKey.compress);
    expect(recipe.parameters.some((p) => p.key === "scene_header")).toBe(false);
  });
});
