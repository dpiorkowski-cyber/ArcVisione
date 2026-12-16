import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compactReply, splitReply } from "@/lib/cards/reply-blocks";

// Odpowiedź modelu jako proza + bloki (czat modyfikatora, historia wysyłana do modelu).

const fixture = (name: string) =>
  readFileSync(path.join(import.meta.dirname, "fixtures", "modifier", name), "utf8");

describe("splitReply / compactReply", () => {
  it("bloki z etykietą z linii nad nimi, proza osobno", () => {
    const parts = splitReply(fixture("happy/03.md"));
    const blocks = parts.filter((p) => p.kind === "block");
    expect(blocks.map((b) => b.label)).toEqual(["Description sections", "First Message"]);
    expect(blocks.every((b) => b.closed)).toBe(true);
    expect(parts.some((p) => p.kind === "text" && p.text.includes("Tags: archivist"))).toBe(true);
  });

  it("compactReply usuwa bloki bez notki w ich miejscu, proza zostaje", () => {
    const compact = compactReply(fixture("happy/03.md"));
    expect(compact).not.toContain("```");
    expect(compact).not.toContain("applied to the card");
    expect(compact).not.toContain("[Personality:");
    expect(compact).toContain("Anything else to change?");
    expect(compactReply("Factions\n```text\nType: faction\n```")).toBe("OK.");
  });

  it("odpowiedź bez bloków i ucięty blok bez zmian", () => {
    const proposals = fixture("happy/02.md");
    expect(compactReply(proposals)).toBe(proposals);
    const cut = "Description sections\n```text\n[Personality]\nBold and";
    expect(compactReply(cut)).toBe(cut);
    expect(splitReply(cut)).toEqual([
      {
        kind: "block",
        label: "Description sections",
        content: "[Personality]\nBold and",
        closed: false,
      },
    ]);
  });
});
