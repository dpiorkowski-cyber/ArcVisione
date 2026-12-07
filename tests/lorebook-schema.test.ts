import { describe, expect, it } from "vitest";
import { parseCardKind } from "@/lib/cards/kind";
import {
  defaultStickyFor,
  emptyEntry,
  entryFieldsSchema,
  LOREBOOK_LIMITS,
  parseEntryCategory,
  parseJsonObject,
  parseKeyList,
} from "@/lib/lorebooks/schema";

describe("lorebook schema", () => {
  it("parseCardKind: nieznana wartość = CHARACTER", () => {
    expect(parseCardKind("WORLD")).toBe("WORLD");
    expect(parseCardKind("world")).toBe("CHARACTER");
    expect(parseCardKind(null)).toBe("CHARACTER");
  });

  it("sticky 3 domyślnie tylko dla NPC i miejsc (D8e)", () => {
    expect(defaultStickyFor("npc")).toBe(3);
    expect(defaultStickyFor("location")).toBe(3);
    expect(defaultStickyFor("faction")).toBeNull();
    expect(emptyEntry("npc").sticky).toBe(3);
    expect(emptyEntry().sticky).toBeNull();
  });

  it("parseEntryCategory: nieznana = other", () => {
    expect(parseEntryCategory("rumor")).toBe("rumor");
    expect(parseEntryCategory("quest")).toBe("other");
  });

  it("parseKeyList / parseJsonObject są odporne na uszkodzony JSON", () => {
    expect(parseKeyList('["a","b"]')).toEqual(["a", "b"]);
    expect(parseKeyList("[1,2]")).toEqual([]);
    expect(parseKeyList("{")).toEqual([]);
    expect(parseJsonObject('{"probability":50}')).toEqual({ probability: 50 });
    expect(parseJsonObject("[]")).toBeNull();
    expect(parseJsonObject("nope")).toBeNull();
  });

  it("entryFieldsSchema: twarde limity kluczy i treści", () => {
    const ok = { ...emptyEntry("faction"), name: "Gildia", keys: ["Gildia Popiołu"], content: "x" };
    expect(entryFieldsSchema.safeParse(ok).success).toBe(true);
    const tooManyKeys = { ...ok, keys: Array.from({ length: LOREBOOK_LIMITS.keys + 1 }, (_, i) => `k${i}`) };
    expect(entryFieldsSchema.safeParse(tooManyKeys).success).toBe(false);
    const emptyKey = { ...ok, keys: ["  "] };
    expect(entryFieldsSchema.safeParse(emptyKey).success).toBe(false);
    const badPosition = { ...ok, position: 9 };
    expect(entryFieldsSchema.safeParse(badPosition).success).toBe(false);
  });
});
