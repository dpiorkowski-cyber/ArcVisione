import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildCardV2 } from "@/lib/cards/export";
import { ImportError, parseImportedCard } from "@/lib/cards/import";
import { embedCharaJson } from "@/lib/cards/png";

const fields = {
  name: "Mira",
  description: "[Basic Info] Mira. {{user}} is a guest.",
  firstMessage: "Hello {{user}}.",
  tags: ["lighthouse", "slow burn"],
};
const meta = { creator: "t", characterVersion: "1", recipe: null, recipeVersion: null };

async function png(): Promise<Buffer> {
  return sharp({ create: { width: 4, height: 6, channels: 3, background: "#888" } })
    .png()
    .toBuffer();
}

describe("import karty (First Message Builder)", () => {
  it("PNG z chunkiem chara (eksport ArcVisione) wraca do tych samych pól", async () => {
    const file = embedCharaJson(await png(), JSON.stringify(buildCardV2(fields, meta)));
    expect(parseImportedCard(file)).toEqual(fields);
  });

  it("JSON V2 i V1", () => {
    const v2 = Buffer.from(JSON.stringify(buildCardV2(fields, meta)));
    expect(parseImportedCard(v2)).toEqual(fields);
    const v1 = Buffer.from(
      JSON.stringify({ name: "Old", description: "desc", first_mes: "hi", tags: "x" }),
    );
    expect(parseImportedCard(v1)).toEqual({
      name: "Old",
      description: "desc",
      firstMessage: "hi",
      tags: [],
    });
  });

  it("PNG bez karty, zepsuty JSON i pusty opis to czytelne błędy", async () => {
    const code = (data: Buffer) => {
      try {
        parseImportedCard(data);
        return "ok";
      } catch (e) {
        return e instanceof ImportError ? e.code : "other";
      }
    };
    expect(code(await png())).toBe("no_card");
    expect(code(Buffer.from("{not json"))).toBe("invalid");
    expect(code(Buffer.from(JSON.stringify({ name: "x", description: " " })))).toBe("no_card");
    expect(code(Buffer.alloc(6 * 1024 * 1024))).toBe("too_large");
  });

  it("makra {{char}} i {{user}} zostają nietknięte", () => {
    const card = parseImportedCard(
      Buffer.from(JSON.stringify({ name: "a", description: "{{char}} and {{user}}" })),
    );
    expect(card.description).toBe("{{char}} and {{user}}");
  });
});
