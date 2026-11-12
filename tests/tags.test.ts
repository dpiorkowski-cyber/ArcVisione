import { describe, expect, it } from "vitest";
import { parseAssistantMessage } from "@/lib/cards/parser";
import { parseTagField, splitTagInput } from "@/lib/cards/tags";

// Tagi po przecinku albo jako #hashtagi rozdzielone spacją (Faza 4.1, poprawki autora).

describe("splitTagInput / parseTagField", () => {
  it("przecinki", () => {
    expect(splitTagInput("noir, slow burn ,mystery")).toEqual(["noir", "slow burn", "mystery"]);
  });

  it("hashtagi rozdzielone spacją", () => {
    expect(splitTagInput("#noir #slowburn #mystery")).toEqual(["noir", "slowburn", "mystery"]);
  });

  it("mieszane: hashtagi i przecinki; tag ze spacją po przecinku zostaje cały", () => {
    expect(splitTagInput("#noir #mystery, slow burn, #1970s")).toEqual([
      "noir",
      "mystery",
      "slow burn",
      "1970s",
    ]);
  });

  it("pole formularza: bez duplikatów (bez względu na wielkość liter) i z limitem długości", () => {
    expect(parseTagField("#Noir #noir, NOIR, x")).toEqual(["Noir", "x"]);
    expect(parseTagField(`#${"a".repeat(60)}`)[0]).toHaveLength(40);
  });
});

describe("parser: linia „Tags:” z hashtagami", () => {
  it("rozpoznaje #tagi rozdzielone spacją", () => {
    const parsed = parseAssistantMessage("Tags: #noir #harbour #slowburn #mystery #1970s");
    expect(parsed.tags).toEqual(["noir", "harbour", "slowburn", "mystery", "1970s"]);
  });
});
