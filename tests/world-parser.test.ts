import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  addEntry,
  applyNewMessages,
  editEntry,
  mergeGreetings,
  removeEntry,
  resolveEntryPending,
} from "@/lib/cards/draft";
import { extractName, parseAssistantMessage } from "@/lib/cards/parser";
import { emptyDraft, type CardDraft } from "@/lib/cards/schema";
import { parseEntryBlock, worldBlockLabel } from "@/lib/lorebooks/world-blocks";

// K9 Open World: bloki kreatora świata (wpisy lorebooka, narrator, warianty startu) i ich
// scalanie ze szkicem. Fixture'y: tests/fixtures/world/happy (scenariusz mock).

const reply = (n: number) =>
  readFileSync(
    path.join("tests", "fixtures", "world", "happy", `${String(n).padStart(2, "0")}.md`),
    "utf8",
  );

function conversation(count: number) {
  const messages: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: "Świat portowy" },
  ];
  for (let i = 1; i <= count; i++) {
    messages.push({ role: "assistant", content: reply(i) });
    messages.push({ role: "user", content: "next" });
  }
  return messages.slice(0, -1);
}

const run = (count: number, draft: CardDraft = emptyDraft()) =>
  applyNewMessages(draft, conversation(count), { world: true });

describe("etykiety bloków świata", () => {
  it("rozpoznaje etykiety (także markdown i po polsku), inne bloki = null", () => {
    expect(worldBlockLabel("### Lorebook entry: Gildia Popiołu")).toEqual({
      kind: "entry",
      title: "Gildia Popiołu",
    });
    expect(worldBlockLabel("**Wpis lorebooka: Doki**")?.title).toBe("Doki");
    expect(worldBlockLabel("System Prompt")?.kind).toBe("systemPrompt");
    expect(worldBlockLabel("Post-History Instructions:")?.kind).toBe("postHistory");
    expect(worldBlockLabel("System Prompt: {{original}}")?.kind).toBe("systemPrompt");
    expect(
      worldBlockLabel(
        "[Lorebook entry: Ciche Ryby: applied to the card - see the current card. App note in the history only: never write it yourself, always write full blocks]",
      ),
    ).toEqual({ kind: "entry", title: "Ciche Ryby" });
    expect(worldBlockLabel("Alternate Greeting 2: Nowicjusz")).toEqual({
      kind: "greeting",
      title: "Nowicjusz",
    });
    expect(worldBlockLabel("Description")).toBeNull();
    expect(worldBlockLabel("First Message")).toBeNull();
  });

  it("wpis: nagłówki, klucze bez duplikatów, domyślne pola kreatora", () => {
    const entry = parseEntryBlock(
      "Kessa",
      'Type: NPC\nKeys: Kessa, Kessy, kessa, "Kessą"\nUncertain: yes\n\nKessa to tragarka.',
    )!;
    expect(entry.uncertain).toBe(true);
    expect(entry.fields).toMatchObject({
      name: "Kessa",
      category: "npc",
      keys: ["Kessa", "Kessy", "Kessą"],
      content: "Kessa to tragarka.",
      sticky: 3,
      matchWholeWords: false,
      position: 1,
    });
    // bez kluczy: nazwa jako klucz; bez treści: brak wpisu
    expect(parseEntryBlock("Doki", "Type: location\n\nDoki są mokre.")!.fields.keys).toEqual([
      "Doki",
    ]);
    expect(parseEntryBlock("Pusty", "Type: rule\nKeys: a, b")).toBeNull();
  });
});

describe("parser (opcja world)", () => {
  it("bez opcji world bloki świata nie są rozpoznawane", () => {
    const parsed = parseAssistantMessage(reply(4));
    expect(parsed.lorebookEntries).toBeUndefined();
  });

  it("narrator: {{original}} dopisany, gdy go brak; makra poprawione", () => {
    const parsed = parseAssistantMessage(reply(3), undefined, { world: true });
    expect(parsed.systemPrompt?.startsWith("{{original}}\n")).toBe(true);
    expect(parsed.systemPrompt).toContain("{{user}}");
    expect(parsed.systemPrompt).not.toContain("@user");
    expect(parsed.postHistory).toBe(
      "{{original}}\nTylko {{user}} decyduje, co {{user}} mówi, robi i myśli. Odpowiedź kończy się w chwili, gdy {{user}} może zareagować.",
    );
    expect(parsed.description).toBeUndefined();
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("wpisy: etykieta nad blokiem, w markdownie i w pierwszej linii bloku", () => {
    const parsed = parseAssistantMessage(reply(4), undefined, { world: true });
    expect(parsed.lorebookEntries?.map((e) => e.fields.name)).toEqual([
      "Gildia Popiołu",
      "Zakon Ciszy",
      "Rada Kupiecka",
    ]);
    expect(parsed.lorebookEntries?.[1]?.fields.constant).toBe(true);
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("First Message i warianty: warianty nie nadpisują First Message", () => {
    const parsed = parseAssistantMessage(reply(6), undefined, { world: true });
    expect(parsed.firstMessage).toContain("Kessa");
    expect(parsed.alternateGreetings).toHaveLength(2);
    expect(parsed.greetingsReplaceAll).toBe(true);
  });

  // Test na Lemonade 2026-12-08 (świat „Vethora”): etykieta narratora z {{original}} w tej
  // samej linii, notka „applied to the card” jako etykieta wpisu, kolejne wpisy bez etykiet.
  const mgla = (name: string) =>
    readFileSync(path.join("tests", "fixtures", "world-lemonade-mgla", `${name}.md`), "utf8");

  it("narrator: „System Prompt: {{original}}” w pierwszej linii bloku", () => {
    const parsed = parseAssistantMessage(mgla("01-narrator"), undefined, { world: true });
    expect(parsed.systemPrompt).toMatch(/^\{\{original\}\}\nNarrator jest światem/);
    expect(parsed.postHistory).toMatch(/^\{\{original\}\}\nTylko \{\{user\}\} decyduje/);
    expect(parsed.lorebookEntries).toBeUndefined();
  });

  it("notka „applied to the card” jako etykieta i wpisy bez etykiet: nazwa z kluczy", () => {
    const parsed = parseAssistantMessage(mgla("02-rumors"), undefined, { world: true });
    expect(parsed.lorebookEntries?.map((e) => [e.fields.name, e.fields.category])).toEqual([
      ["Ciche Ryby", "rumor"],
      ["Skradzione muszle", "rumor"],
      ["Złota Muszla", "rumor"],
    ]);
    expect(parsed.lorebookEntries?.[1]?.fields.keys).toEqual([
      "skradzione muszle",
      "złodziej wspomnień",
      "kradzież muszli",
    ]);
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("„Lorebook entry: First Message” to First Message, nie wpis", () => {
    const parsed = parseAssistantMessage(mgla("03-first-message-as-entry"), undefined, {
      world: true,
    });
    expect(parsed.lorebookEntries).toBeUndefined();
    expect(parsed.firstMessage).toMatch(/^\[🕰️ 03:12/);
    expect(parsed.alternateGreetings).toHaveLength(1);
  });

  it("persona bez etykiety „User Persona”: „Name: X” + tekst o personie obok", () => {
    const parsed = parseAssistantMessage(mgla("04-persona-unlabeled"), undefined, {
      world: true,
    });
    expect(parsed.userPersona?.name).toBe("Tobias");
    expect(parsed.userPersona?.description).toMatch(/^Tobias budzi się/);
    expect(parsed.firstMessage).toBeUndefined();
    // bez wzmianki o personie ten sam blok nie jest personą
    const plainBlock = mgla("04-persona-unlabeled").replace(/propozycja Twojej postaci \(User Persona\)/, "gotowy blok");
    expect(
      parseAssistantMessage(plainBlock, undefined, { world: true }).userPersona,
    ).toBeUndefined();
  });

  it("warianty notki „applied” i „Type: style” z kluczami spoza stylu = zwykły wpis", () => {
    const parsed = parseAssistantMessage(mgla("05-extension-notes"), undefined, { world: true });
    expect(parsed.lorebookEntries?.map((e) => [e.fields.name, e.fields.category])).toEqual([
      ["Dzieci Mgły", "npc"],
      ["Złomiarze Mgły", "faction"],
      ["Sztuka Pustych Ram", "other"],
    ]);
    expect(parsed.lorebookEntries?.[2]?.fields.constant).toBe(false);
  });

  it("zagnieżdżone „```text” pod etykietą wpisu: typ i klucze czytane", () => {
    const parsed = parseAssistantMessage(mgla("06-nested-fences"), undefined, { world: true });
    expect(parsed.lorebookEntries?.map((e) => [e.fields.name, e.fields.category])).toEqual([
      ["Writing Style", "style"],
      ["Cistern Hegemony", "faction"],
      ["Star-Guided Conclave", "faction"],
      ["Dust-Veiled", "faction"],
      ["Zeth-Kaar", "location"],
      ["The Shattered Well", "location"],
      ["The Hum", "location"],
    ]);
    expect(parsed.lorebookEntries?.[1]?.fields.keys).toEqual([
      "Hegemony",
      "cistern-lords",
      "water-credit",
    ]);
    expect(parsed.lorebookEntries?.[1]?.fields.content).toMatch(/^The Cistern Hegemony is/);
  });

  it("Finish: „Image Prompt: …” w pierwszej linii bloku, persona przy „Twojej postaci”", () => {
    const parsed = parseAssistantMessage(mgla("07-inline-image-prompt"), undefined, {
      world: true,
    });
    expect(parsed.imagePrompt).toMatch(/^A mysterious archipelagic world/);
    expect(parsed.imagePrompt).toMatch(/512x768\.$/);
    expect(parsed.userPersona?.name).toBe("Fergus");
    expect(parsed.userPersona?.description).toMatch(/^Mężczyzna w średnim wieku/);
    expect(parsed.firstMessage).toBeUndefined();
    expect(parsed.lorebookEntries ?? []).toEqual([]);
  });

  it("Status z ✅ zamiast OK: etap Factions daje kategorię wpisom bez Type", () => {
    const parsed = parseAssistantMessage(mgla("08-status-checkmarks"), undefined, {
      world: true,
    });
    expect(parsed.phaseStatus?.items.find((i) => i.label === "Factions")?.state).toBe("ok");
    expect(parsed.lorebookEntries?.map((e) => [e.fields.name, e.fields.category])).toEqual([
      ["Gildia Mnemonów", "faction"],
      ["Kult Mgły", "faction"],
      ["Syndykat Przesmyk", "faction"],
      ["Bractwo Pustej Muszli", "faction"],
    ]);
    const now = parseAssistantMessage("Status: World ✔️ | Style (now) | Factions -");
    expect(now?.phaseStatus?.items.map((i) => i.state)).toEqual(["ok", "draft", "todo"]);
  });

  it("Finish z samymi notkami z historii (długa notka compactReply) = blocks_omitted", () => {
    const parsed = parseAssistantMessage(mgla("09-finish-notes-only"), undefined, {
      world: true,
    });
    expect(parsed.warnings).toEqual(["blocks_omitted"]);
    expect(parsed.imagePrompt).toBeUndefined();
  });

  it("nazwa świata bez „Name:” - „[World Overview] Qan-Zhara — a world…”; status „World - OK”", () => {
    const parsed = parseAssistantMessage(mgla("10-world-name-dash"), undefined, { world: true });
    expect(parsed.name).toBe("Qan-Zhara");
    expect(parsed.phaseStatus?.items[1]).toEqual({ label: "World", state: "ok" });
    // Myślnik dalej w zdaniu (nie zaraz po nazwie) nazwą nie jest.
    expect(
      parseAssistantMessage(
        "Description\n```text\n[World Overview]\nThe great glass desert stretches far beyond every horizon and every map — endless.\n```",
        undefined,
        { world: true },
      ).name,
    ).toBeUndefined();
  });

  it("„System Prompt: {{original}} treść” w jednej linii bloku = narrator z {{original}}", () => {
    const parsed = parseAssistantMessage(mgla("11-inline-system-prompt"), undefined, {
      world: true,
    });
    expect(parsed.systemPrompt).toMatch(/^\{\{original\}\} The narrator plays the world of Huliun/);
    expect(parsed.postHistory).toMatch(/^\{\{original\}\} Only \{\{user\}\} decides/);
    expect(parsed.lorebookEntries).toBeUndefined();
  });

  it("bez Type i ze statusem przesuniętym o etap: kategoria z etykiet szablonu", () => {
    const categories = (name: string) =>
      parseAssistantMessage(mgla(name), undefined, { world: true }).lorebookEntries?.map(
        (e) => e.fields.category,
      );
    // Status mówi „Factions OK | Places -”, a bloki to miejsca (Wygląd / Kto tam jest / Haki).
    expect(categories("12-places-status-lag")).toEqual(Array(6).fill("location"));
    // Status „Places OK | NPCs -”, bloki to NPC (Rola / Wygląd / Osobowość / Mowa).
    expect(categories("13-npcs-status-lag")).toEqual(Array(6).fill("npc"));
    // Status „… Rules OK | Rumors OK”: 3 zasady (Jak to działa) i 5 plotek (Prawda / Haczyk).
    expect(categories("14-rules-rumors-headings")).toEqual([
      ...Array(3).fill("rule"),
      ...Array(5).fill("rumor"),
    ]);
  });

  it("etykiety szablonu po angielsku; jedna etykieta albo remis = kategoria ze statusu", () => {
    const block = (body: string) =>
      parseAssistantMessage(
        `Lorebook entry: X\n\`\`\`text\nKeys: X\n\n${body}\n\`\`\`\nStatus: World OK | Factions draft | Places -`,
        undefined,
        { world: true },
      ).lorebookEntries?.[0]?.fields.category;
    expect(block("X is a rule.\nHow it works: a.\nLimits & costs: b.\nIn play: c.")).toBe("rule");
    expect(block("X is a rumor.\nWhat people say: a.\nThe truth: b.\nHook: c.")).toBe("rumor");
    expect(block("X is a place.\nLook & feel: a.\nWho is there: b.\nHooks: c.")).toBe("location");
    expect(block("X is a man.\nRole: a.\nAppearance: b.\nSpeech: c.")).toBe("npc");
    expect(block("X is a guild.\nGoal: a.\nMethods: b.\nReputation: c.")).toBe("faction");
    expect(block("X is something.\nGoal: a.")).toBe("faction");
    expect(block("X is something.\nAppearance: a.\nGoal: b.")).toBe("faction");
  });

  it("ucięty wpis + „continue” bez etykiety = jeden wpis", () => {
    const cut =
      "Lorebook entry: Latarnia\n```text\nType: location\nKeys: Latarnia\n\nLatarnia stoi na";
    const rest = "```text\nklifie i świeci białym ogniem.\n```";
    expect(parseAssistantMessage(cut, undefined, { world: true }).warnings).toContain("truncated");
    const parsed = parseAssistantMessage(rest, cut, { world: true });
    expect(parsed.lorebookEntries?.[0]?.fields.content).toBe(
      "Latarnia stoi na klifie i świeci białym ogniem.",
    );
    expect(parsed.firstMessage).toBeUndefined();
  });
});

describe("szkic kreatora świata", () => {
  it("cała rozmowa: opis, narrator, wpisy, start, tagi, persona", () => {
    const draft = run(7);
    expect(draft.name).toBe("Halcyon");
    expect(draft.description).toContain("[Powers & Factions]");
    expect(draft.systemPrompt).toContain("narratorem świata Halcyon");
    expect(draft.postHistory?.startsWith("{{original}}")).toBe(true);
    expect(draft.lorebook.entries.map((e) => e.fields.name)).toEqual([
      "Writing Style",
      "Gildia Popiołu",
      "Zakon Ciszy",
      "Rada Kupiecka",
      "Dolne Doki",
      "Mistrz Gildii Varro",
    ]);
    expect(draft.lorebook.entries.find((e) => e.fields.name.includes("Varro"))?.uncertain).toBe(
      true,
    );
    expect(new Set(draft.lorebook.entries.map((e) => e.key)).size).toBe(6);
    expect(draft.firstMessage).toContain("Kessa");
    // 07: poprawiony jeden wariant zastępuje podobny, drugi zostaje
    expect(draft.alternateGreetings).toHaveLength(2);
    expect(draft.alternateGreetings?.[0]).toContain("strachem");
    expect(draft.alternateGreetings?.[1]).toContain("Dzwon");
    expect(draft.tags).toContain("dark fantasy");
    expect(draft.userPersona.name).toBe("Ilan");
    expect(draft.imagePrompt).toContain("512x768");
  });

  it("wpis poprawiony ręcznie: wersja modelu do pending, przyjęcie / odrzucenie", () => {
    const base = run(4);
    // [0] = Writing Style (etap 3), [1] = pierwszy wpis z etapu 4.
    const key = base.lorebook.entries[1]!.key;
    const edited = editEntry(base, key, { ...base.lorebook.entries[1]!.fields, content: "Moje." });
    const again = applyNewMessages(
      edited,
      [
        ...conversation(4),
        { role: "user", content: "popraw" },
        { role: "assistant", content: reply(4) },
      ],
      { world: true },
    );
    const entry = again.lorebook.entries[1]!;
    expect(entry.fields.content).toBe("Moje.");
    expect(entry.pending?.content).toContain("szare rękawiczki");
    expect(resolveEntryPending(again, key, "accept").lorebook.entries[1]!.fields.content).toContain(
      "szare rękawiczki",
    );
    const rejected = resolveEntryPending(again, key, "reject").lorebook.entries[1]!;
    expect(rejected.pending).toBeNull();
    expect(rejected.fields.content).toBe("Moje.");
  });

  it("dodanie i usunięcie wpisu ręcznie", () => {
    const base = run(4);
    const added = addEntry(base, "rumor");
    const last = added.lorebook.entries.at(-1)!;
    expect(last).toMatchObject({ edited: true, fields: { category: "rumor", position: 1 } });
    expect(removeEntry(added, last.key).lorebook.entries).toHaveLength(4);
    // Ręcznie dodany styl: zawsze w kontekście, @D.
    const style = addEntry(base, "style").lorebook.entries.at(-1)!;
    expect(style.fields).toMatchObject({ constant: true, position: 4, sticky: null });
  });

  it("Writing Style: blok bez kluczy = wpis stały @D; drugi styl od modelu podmienia pierwszy", () => {
    const block = (name: string, text: string) =>
      `Lorebook entry: ${name}\n\`\`\`text\nType: style\n\n${text}\n\`\`\``;
    const first = parseAssistantMessage(
      block("Writing Style", "Proza powolna i zmysłowa."),
      undefined,
      {
        world: true,
      },
    ).lorebookEntries![0]!;
    expect(first.fields).toMatchObject({
      category: "style",
      constant: true,
      position: 4,
      keys: [],
      sticky: null,
    });
    const base = run(3);
    expect(base.lorebook.entries.filter((e) => e.fields.category === "style")).toHaveLength(1);
    const again = applyNewMessages(
      base,
      [
        ...conversation(3),
        { role: "user", content: "inny styl" },
        { role: "assistant", content: block("Styl opowieści", "Krótkie, suche zdania.") },
      ],
      { world: true },
    );
    const styles = again.lorebook.entries.filter((e) => e.fields.category === "style");
    expect(styles).toHaveLength(1);
    expect(styles[0]!.fields.content).toBe("Krótkie, suche zdania.");
  });

  it("mergeGreetings: podobny wariant podmieniony, inny dopisany", () => {
    const current = ["Dzwon bije trzy razy nad wieżą.", "Kantor pachnie atramentem."];
    expect(mergeGreetings(current, ["Kantor pachnie atramentem i strachem."])).toEqual([
      current[0],
      "Kantor pachnie atramentem i strachem.",
    ]);
    expect(mergeGreetings(current, ["Zupełnie inna scena na statku."])).toHaveLength(3);
  });
});

describe("nazwa świata", () => {
  it("nazwa i opis w jednej linii (world-quick/happy/02), krótkie „Dr. Smith” bez zmian", () => {
    expect(
      extractName(
        "[World Overview] Name: Thornwall. A walled mining town at the edge of the Gloamwood, where silver keeps the town alive.",
      ),
    ).toBe("Thornwall");
    expect(extractName("Name: Dr. Smith")).toBe("Dr. Smith");
  });
});
