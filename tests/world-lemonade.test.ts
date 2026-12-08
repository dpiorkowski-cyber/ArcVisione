import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyNewMessages } from "@/lib/cards/draft";
import { parseAssistantMessage } from "@/lib/cards/parser";
import { emptyDraft } from "@/lib/cards/schema";
import { missingParts, worldStateText } from "@/lib/lorebooks/world-state";

// Test autora 2026-12-07 na Lemonade (świat „Aetheron”, kreator świata 1.0.0): odpowiedzi modelu
// łamały format bloków. Fixture'y: tests/fixtures/world-lemonade-aetheron/01-09.md
// (01 pytania, 02 opis, 03 frakcje, 04 miejsca, 05 NPC, 06 zasady, 07 plotki, 08 start, 09 koniec).

const reply = (n: number) =>
  readFileSync(
    path.join("tests", "fixtures", "world-lemonade-aetheron", `${String(n).padStart(2, "0")}.md`),
    "utf8",
  );

const entriesOf = (n: number) =>
  parseAssistantMessage(reply(n), undefined, { world: true }).lorebookEntries ?? [];

describe("kreator świata na Lemonade (Aetheron)", () => {
  it("frakcje: nagłówek i treść w osobnych blokach, bez „Type:” = 5 frakcji z treścią", () => {
    const entries = entriesOf(3);
    expect(entries.map((e) => e.fields.name)).toEqual([
      "The Arcanum",
      "The Iron Sovereign",
      "The Order of the Sun",
      "Ash Walkers",
      "The Whisper Court",
    ]);
    for (const e of entries) {
      expect(e.fields.category).toBe("faction");
      expect(e.fields.content).toMatch(/^The |^Ash /);
      expect(e.fields.keys.length).toBeGreaterThan(1);
    }
  });

  it("miejsca: 7 wpisów w jednym bloku = 7 wpisów", () => {
    const entries = entriesOf(4);
    expect(entries.map((e) => e.fields.name)).toEqual([
      "Thornspire",
      "Thronehaven",
      "Khaldar Tundra",
      "The Mawwood",
      "Port Solstice",
      "Aethelgard",
      "The Ashlands",
    ]);
    for (const e of entries) {
      expect(e.fields.category).toBe("location");
      expect(e.fields.content).not.toMatch(/Lorebook entry/);
    }
  });

  it("zasady i plotki bez „Type:”: kategoria z etapu w linii Status", () => {
    const rules = entriesOf(6);
    expect(rules.map((e) => e.fields.category)).toEqual(["rule", "rule", "rule"]);
    expect(rules.map((e) => e.fields.constant)).toEqual([true, false, true]);
    expect(entriesOf(7).map((e) => e.fields.category)).toEqual(Array(5).fill("rumor"));
    // NPC z „Type: npc” bez zmian.
    expect(entriesOf(5).map((e) => e.fields.category)).toEqual(Array(6).fill("npc"));
  });

  it("udawane notki „[Block: applied to the card …]” od modelu = ostrzeżenie", () => {
    expect(parseAssistantMessage(reply(9), undefined, { world: true }).warnings).toContain(
      "blocks_omitted",
    );
    expect(parseAssistantMessage(reply(3), undefined, { world: true }).warnings).not.toContain(
      "blocks_omitted",
    );
  });

  it("cała rozmowa: 26 wpisów, start bez „First Message” = pierwszy wariant jako First Message", () => {
    const messages: { role: "user" | "assistant"; content: string }[] = [
      { role: "user", content: "świat magów" },
    ];
    for (let i = 1; i <= 9; i++) {
      messages.push({ role: "assistant", content: reply(i) });
      messages.push({ role: "user", content: "next" });
    }
    const draft = applyNewMessages(emptyDraft(), messages.slice(0, -1), { world: true });
    expect(draft.lorebook.entries).toHaveLength(5 + 7 + 6 + 3 + 5);
    expect(draft.firstMessage).toMatch(/^\[🕰️ 09:00 .*\n\nThe halls of Thornspire/);
    expect(draft.alternateGreetings).toHaveLength(3);
    expect(draft.alternateGreetings?.[0]).toMatch(/Practice Ward/);
    expect(draft.warnings).toContain("blocks_omitted");
    // Stan świata dla modelu wymienia, czego brakuje (model pominął etap narratora).
    // (Tagi są: z sekcji [Tags] opisu świata.)
    // Rozmowa z recipe 1.0.0 (przed etapem Writing Style) - wpisu stylu też brakuje.
    expect(missingParts(draft)).toEqual([
      "System Prompt",
      "Post-History Instructions",
      "the Writing Style entry",
      "Image Prompt",
      "User Persona",
    ]);
    expect(worldStateText(draft)).toMatch(
      /Still missing in the card: System Prompt, Post-History Instructions, the Writing Style entry, Image Prompt, User Persona\.$/,
    );
  });
});
