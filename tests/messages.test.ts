import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import pl from "../messages/pl.json";

// Zasada z CLAUDE.md: każdy tekst UI w obu słownikach.
function keyPaths(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([key, value]) =>
    value !== null && typeof value === "object"
      ? keyPaths(value, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

describe("słowniki next-intl", () => {
  it("pl i en mają identyczny zestaw kluczy", () => {
    expect(keyPaths(en).sort()).toEqual(keyPaths(pl).sort());
  });

  it("żadne tłumaczenie nie jest puste", () => {
    for (const dict of [pl, en]) {
      const empty = keyPaths(dict).filter((p) => {
        const v = p.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], dict);
        return typeof v !== "string" || v.trim() === "";
      });
      expect(empty).toEqual([]);
    }
  });
});
