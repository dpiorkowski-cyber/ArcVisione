import { describe, expect, it } from "vitest";
import { INVENTED_SYLLABLES, NAME_CULTURES, OVERUSED_NAMES } from "@/lib/names/data";
import { INVENTED_COUNT, inventedName, namePoolText, POOL_CULTURES } from "@/lib/names/pool";
import { getRecipe } from "@/lib/recipes/loader";
import { recipeKeySchema } from "@/lib/recipes/schema";

// Pula imion (krok 3 poprawek po teście „Aetheron”): baza bez wytartych imion, losowanie
// powtarzalne przy tym samym ziarnie, parametr `name_pool` we wszystkich recipe poza kompresorem.

/** Prosty generator z ziarnem (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const overused = OVERUSED_NAMES.map((n) => n.toLowerCase());

describe("baza imion", () => {
  it("żadna kultura nie zawiera wytartych imion", () => {
    for (const c of NAME_CULTURES) {
      for (const name of [...c.female, ...c.male, ...c.family]) {
        expect(overused, `${c.label}: ${name}`).not.toContain(name.toLowerCase());
      }
    }
  });

  it("każda kultura ma wystarczająco imion i nazwisk do losowania", () => {
    for (const c of NAME_CULTURES) {
      expect(c.female.length).toBeGreaterThanOrEqual(5);
      expect(c.male.length).toBeGreaterThanOrEqual(5);
      expect(c.family.length).toBeGreaterThanOrEqual(5);
    }
    expect(INVENTED_SYLLABLES.start.length).toBeGreaterThan(0);
  });

  it("wymyślone imiona nie zawierają wytartych", () => {
    const rng = seeded(7);
    for (let i = 0; i < 2000; i++) {
      const name = inventedName(rng).toLowerCase();
      expect(
        overused.some((o) => name.includes(o)),
        name,
      ).toBe(false);
    }
  });
});

describe("namePoolText", () => {
  it("to samo ziarno = ta sama pula, inne ziarno = inna", () => {
    expect(namePoolText(seeded(1))).toBe(namePoolText(seeded(1)));
    expect(namePoolText(seeded(1))).not.toBe(namePoolText(seeded(2)));
  });

  it("układ: nagłówek, kultury, wymyślone, lista wytartych", () => {
    const lines = namePoolText(seeded(3)).split("\n");
    expect(lines[0]).toMatch(/^NAME POOL/);
    const cultures = lines.filter((l) => / women .+; men .+; family names /.test(l));
    expect(cultures).toHaveLength(POOL_CULTURES);
    const invented = lines.find((l) => l.startsWith("- Invented: "))!;
    expect(invented.slice("- Invented: ".length).split(", ")).toHaveLength(INVENTED_COUNT);
    expect(lines.at(-1)).toContain(OVERUSED_NAMES.join(", "));
  });
});

describe("recipe: parametr name_pool", () => {
  for (const key of recipeKeySchema.options) {
    const recipe = getRecipe(key);
    const has = recipe.parameters.some((p) => p.key === "name_pool");
    if (key === "compressor") {
      it(`${key}: bez puli imion (nie tworzy nowych imion)`, () => {
        expect(has).toBe(false);
      });
    } else {
      it(`${key}: sekcja NAMES i parametr opcjonalny z wartością domyślną`, () => {
        expect(has).toBe(true);
        const param = recipe.parameters.find((p) => p.key === "name_pool")!;
        expect(param.requirement).toBe("optional");
        expect(param.default).toBeTruthy();
        expect(recipe.instructions).toContain("# NAMES");
        expect(recipe.instructions).toContain("{{ name_pool }}");
      });
    }
  }
});
