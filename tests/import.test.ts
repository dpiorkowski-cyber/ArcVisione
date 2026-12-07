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

describe("import karty V3 (nowsze SillyTavern)", () => {
  const v3 = {
    spec: "chara_card_v3",
    spec_version: "3.0",
    data: {
      name: "Nova",
      description: "[Basic Info] Nova. {{user}} is her pilot.",
      first_mes: "Engines hum as {{user}} boards.",
      tags: ["sci-fi"],
      group_only_greetings: [],
    },
  };
  const expected = {
    name: "Nova",
    description: "[Basic Info] Nova. {{user}} is her pilot.",
    firstMessage: "Engines hum as {{user}} boards.",
    tags: ["sci-fi"],
  };

  it("JSON z spec chara_card_v3", () => {
    expect(parseImportedCard(Buffer.from(JSON.stringify(v3)))).toEqual(expected);
  });

  it("PNG tylko z chunkiem ccv3 (bez chara)", async () => {
    const { readChunks, encodeChunks } = await import("@/lib/cards/png");
    const chunks = readChunks(await png());
    const payload = Buffer.from(JSON.stringify(v3), "utf8").toString("base64");
    const ccv3 = {
      type: "tEXt",
      data: Buffer.concat([Buffer.from("ccv3\0", "latin1"), Buffer.from(payload, "latin1")]),
    };
    const file = encodeChunks([...chunks.slice(0, -1), ccv3, chunks.at(-1)!]);
    expect(parseImportedCard(file)).toEqual(expected);
  });
});

describe("alternate_greetings i pola narratora (Open World, K4)", () => {
  const world = {
    ...fields,
    alternateGreetings: ["Start w porcie.", "Start na targu."],
    systemPrompt: "{{original}}\n\nNarrator prowadzi świat.",
    postHistory: "{{original}}\n\n{{user}} decyduje za siebie.",
  };

  it("eksport V2 ma alternate_greetings, system_prompt i post_history_instructions", () => {
    const v2 = buildCardV2(world, meta);
    expect(v2.data.alternate_greetings).toEqual(world.alternateGreetings);
    expect(v2.data.system_prompt).toBe(world.systemPrompt);
    expect(v2.data.post_history_instructions).toBe(world.postHistory);
  });

  it("puste warianty są pomijane w eksporcie", () => {
    const v2 = buildCardV2({ ...fields, alternateGreetings: ["  ", "B"] }, meta);
    expect(v2.data.alternate_greetings).toEqual(["B"]);
  });

  it("import zachowuje warianty i pola narratora (round-trip)", async () => {
    const file = embedCharaJson(await png(), JSON.stringify(buildCardV2(world, meta)));
    expect(parseImportedCard(file)).toEqual(world);
  });
});
