import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loopDetector, looksLikeLoop } from "@/lib/llm/repetition";

// Pętla powtórzeń w strumieniu (decyzja autora 2026-11-22, odpowiedź z testu „Juno”).

const fixtures = path.join(import.meta.dirname, "fixtures");
const read = (name: string) => readFileSync(path.join(fixtures, name), "utf8");

/** Wszystkie pliki fixture'ów (prawdziwe odpowiedzi modeli, także scenariusze mock). */
function allFixtures(dir = fixtures): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return allFixtures(full);
    return /\.(txt|md)$/.test(entry.name) ? [full] : [];
  });
}

describe("looksLikeLoop", () => {
  it("odpowiedź-śmieć z testu Juno to pętla (strumieniowo, zanim się skończy)", () => {
    const text = read("loop-juno-appearance.en.txt");
    expect(looksLikeLoop(text)).toBe(true);
    const detector = loopDetector();
    let at = -1;
    for (let i = 0; i < text.length; i += 7) {
      if (detector.push(text.slice(i, i + 7))) {
        at = i;
        break;
      }
    }
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(text.length);
  });

  it("powtarzana fraza i ta sama linia wiele razy", () => {
    expect(looksLikeLoop("Empty block. ".repeat(60))).toBe(true);
    expect(looksLikeLoop("She smiles at you and waits.\n".repeat(9))).toBe(true);
  });

  it("żadna prawdziwa odpowiedź z fixture'ów nie jest pętlą", () => {
    const files = allFixtures().filter((f) => !f.includes("loop-"));
    expect(files.length).toBeGreaterThan(30);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(looksLikeLoop(text), path.relative(fixtures, file)).toBe(false);
      // Także w trakcie strumienia (każdy prefiks sprawdzany przez detektor).
      const detector = loopDetector();
      for (let i = 0; i < text.length; i += 50) {
        expect(detector.push(text.slice(i, i + 50)), path.relative(fixtures, file)).toBe(false);
      }
    }
  });

  it("krótki tekst, lista tagów i powtarzane krótkie linie statusu to nie pętla", () => {
    expect(looksLikeLoop("ok ok ok")).toBe(false);
    const tags = Array.from({ length: 90 }, (_, i) => `tag${i}`).join(", ");
    expect(looksLikeLoop(tags)).toBe(false);
    expect(looksLikeLoop("A) x\nB) y\n\n".repeat(3))).toBe(false);
  });
});
