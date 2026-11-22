import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyNewMessages, editField } from "@/lib/cards/draft";
import { namedSectionCount, splitSections } from "@/lib/cards/description-sections";
import { emptyDraft, type CardDraft } from "@/lib/cards/schema";

// Big Card (decyzja autora 2026-11-22): szkice sekcji z wywiadu trafiają do szkicu od razu,
// montaż końcowy zastępuje cały Description. Prawdziwa rozmowa z Lemonade (Orion 26B, builder
// 1.6.0): tests/fixtures/builder/lemonade-tram/NN.md, użytkownik zawsze „you decide”.

const DIR = path.join(import.meta.dirname, "fixtures", "builder", "lemonade-tram");
const replies = readdirSync(DIR)
  .filter((f) => /^\d+\.md$/.test(f))
  .sort()
  .map((f) => readFileSync(path.join(DIR, f), "utf8"));

type Msg = { role: "user" | "assistant"; content: string };

/** Szkic po każdej odpowiedzi modelu (jak w kreatorze: odpowiedź po odpowiedzi). */
function replay(options = { collectSections: true }) {
  const messages: Msg[] = [{ role: "user", content: "(prompt)" }];
  let draft: CardDraft = emptyDraft();
  const steps: CardDraft[] = [];
  replies.forEach((reply, i) => {
    if (i > 0) messages.push({ role: "user", content: "You decide everything." });
    messages.push({ role: "assistant", content: reply });
    draft = applyNewMessages(draft, messages, options);
    steps.push(draft);
  });
  return steps;
}

const titles = (d: CardDraft) =>
  splitSections(d.description)
    .map((s) => s.title)
    .filter(Boolean);

describe("Big Card: szkic sekcji na bieżąco", () => {
  it("każda zatwierdzana sekcja dopisuje się do Description, po kolei", () => {
    const steps = replay();
    expect(steps[0].description).toBe(""); // analiza konceptu, bez bloków
    expect(titles(steps[1])).toEqual(["Core Identity"]);
    expect(steps[1].name).toBe("Marek Wrona");
    expect(titles(steps[2])).toEqual(["Core Identity", "Personality"]);
    expect(titles(steps[8])).toEqual([
      "Core Identity",
      "Personality",
      "Appearance",
      "Goals & Motivation",
      "Abilities & Limitations",
      "Background",
      "Relationships",
      "Speech",
    ]);
  });

  it("propozycje First Message nie trafiają ani do Description, ani do First Message", () => {
    const steps = replay();
    expect(steps[9].description).toBe(steps[8].description);
    expect(steps[9].firstMessage).toBe("");
    expect(steps[10].firstMessage).toMatch(/^\[🕰️ 23:47 \|/);
    expect(steps[10].description).toBe(steps[8].description);
  });

  it("montaż końcowy zastępuje cały Description; prompt obrazu go nie zmienia", () => {
    const steps = replay();
    const final = steps[11];
    expect(final.description).toMatch(/^\[Overview\]/);
    expect(titles(final)).not.toContain("Core Identity");
    expect(namedSectionCount(final.description)).toBeGreaterThanOrEqual(12);
    expect(final.tokenEstimate).toBe(920);
    expect(steps[12].description).toBe(final.description);
    expect(steps[12].imagePrompt).toMatch(/512x768$/);
  });

  it("bez collectSections (inne kreatory): sekcje z wywiadu nie trafiają do szkicu", () => {
    const steps = replay({ collectSections: false });
    expect(steps[8].description).toBe("");
    expect(steps[11].description).toMatch(/^\[Overview\]/);
  });

  it("Description poprawiony ręcznie: nowa sekcja od modelu wpisuje się od razu, poprawka zostaje", () => {
    const messages: Msg[] = [{ role: "user", content: "(prompt)" }];
    let draft = emptyDraft();
    for (const reply of replies.slice(0, 2)) {
      messages.push({ role: "assistant", content: reply });
      draft = applyNewMessages(draft, messages, { collectSections: true });
      messages.push({ role: "user", content: "ok" });
    }
    draft = editField(draft, "description", `${draft.description}\n\n[Notes] mine`);
    messages.push({ role: "assistant", content: replies[2] });
    draft = applyNewMessages(draft, messages, { collectSections: true });
    expect(draft.description).toContain("[Notes] mine");
    expect(draft.description).toContain("[Personality]");
    expect(draft.pending.description).toBeUndefined();
    expect(draft.pendingSections).toEqual([]);
  });
});
