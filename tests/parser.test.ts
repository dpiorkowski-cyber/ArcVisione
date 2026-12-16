import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { acceptPending, applyNewMessages, editField, lintCard } from "@/lib/cards/draft";
import {
  extractName,
  extractPhaseStatus,
  extractTags,
  fixMacros,
  markdownSectionDrafts,
  parseAssistantMessage,
  splitLikesLine,
  tagsFromSection,
} from "@/lib/cards/parser";
import { emptyDraft } from "@/lib/cards/schema";

const fixture = (name: string) =>
  readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8");

const IDEAL = `Here is your card.

Estimated tokens: ~850
Description
\`\`\`text
[Overview]
Kael is a tired archivist.

[Basic Info]
Name: Kael Venn
Age: 34
\`\`\`

First Message
\`\`\`text
Kael looks up from the ledger. "You're late, {{user}}."
\`\`\`

Tags: fantasy, archivist, slow burn, mystery, drama
`;

describe("parser: format idealny", () => {
  const parsed = parseAssistantMessage(IDEAL);

  it("wyciąga Description, First Message, imię, tagi i liczbę tokenów", () => {
    expect(parsed.description).toMatch(/^\[Overview\]/);
    expect(parsed.description).not.toContain("```");
    expect(parsed.firstMessage).toBe(`Kael looks up from the ledger. "You're late, {{user}}."`);
    expect(parsed.name).toBe("Kael Venn");
    expect(parsed.tags).toEqual(["fantasy", "archivist", "slow burn", "mystery", "drama"]);
    expect(parsed.tokenEstimate).toBe(850);
    expect(parsed.warnings).toEqual([]);
  });
});

describe("parser: testy autora na produkcji 2026-12-06", () => {
  const DRAFT = [
    "[Overview] Lena is a baker.",
    "",
    "[Basic Info]\nName: Lena\nAge: 30",
    "",
    "[Appearance] Tall.",
    "",
    "[Likes] Bread.",
    "",
    "[Dislikes] Rain.",
    "",
    "[Fears] The dark.",
  ].join("\n");
  const FEARS =
    "[Fears] Dark, windowless rooms; losing the bakery her grandmother built; being pitied by the neighbours.";

  it("poprawka „[Updated Fears]” podmienia [Fears], nie dopisuje drugiej sekcji", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-updated-section-header.en.txt"),
      undefined,
      {
        sectionDraft: DRAFT,
      },
    );
    expect(parsed.description).toBe(DRAFT.replace("[Fears] The dark.", FEARS));
  });

  it("modyfikator: „[Fears (revised)]” w bloku sekcji też trafia do [Fears]", () => {
    const reply = "Description sections\n```text\n[Fears (revised)] Spiders.\n```";
    const parsed = parseAssistantMessage(reply, undefined, {
      currentCard: { description: DRAFT, firstMessage: "Hi." },
    });
    expect(parsed.description).toBe(DRAFT.replace("[Fears] The dark.", "[Fears] Spiders."));
  });

  it("„**Updated Fears:**” w markdownie: tylko akapit, bez pytania o zgodę", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-updated-section-markdown.en.txt"),
      undefined,
      { sectionDraft: DRAFT },
    );
    expect(parsed.description).toBe(DRAFT.replace("[Fears] The dark.", FEARS));
  });

  it("„**Updated …:**” bez takiej sekcji w szkicu nie jest sekcją", () => {
    const parsed = parseAssistantMessage("**Updated plan:**\nWe go on with Goals.", undefined, {
      sectionDraft: DRAFT,
    });
    expect(parsed.description).toBeUndefined();
  });

  const TAGS = ["baker", "cozy", "slice of life", "small town", "romance", "modern"];

  it("tagi w bloku pod „**Tags:**”, potem „Press next…” - zdanie to nie tag", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-tags-block-next-hint.en.txt"),
      undefined,
      {
        sectionDraft: DRAFT,
      },
    );
    expect(parsed.tags).toEqual(TAGS);
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("„Tags: …, modern. Press next for the First Message.” w jednej linii", () => {
    const parsed = parseAssistantMessage(fixture("builder-tags-line-next-hint.en.txt"));
    expect(parsed.tags).toEqual(TAGS);
  });

  it("samo „Tags:” i zdanie w następnej linii = brak tagów", () => {
    const parsed = parseAssistantMessage("Tags:\nPress next for the First Message.");
    expect(parsed.tags).toBeUndefined();
  });
});

describe("parser: blok „User Persona”", () => {
  it("imię z „Name:”, opis bez imienia, makra zostają; persona nie jest polem karty", () => {
    const text = readFileSync(
      path.join(__dirname, "fixtures", "persona", "happy", "02.md"),
      "utf8",
    );
    const parsed = parseAssistantMessage(text);
    expect(parsed.userPersona?.name).toBe("Mara Kessel");
    expect(parsed.userPersona?.description).toMatch(/^\{\{user\}\} is a 34-year-old/);
    expect(parsed.userPersona?.description).toContain("{{char}}'s door");
    expect(parsed.description).toBeUndefined();
    expect(parsed.firstMessage).toBeUndefined();
  });
});

describe("parser: Small na Lemonade (test 2026-12-08)", () => {
  it("sekcja „[Tags: a, b]” zostaje w Description, tagi z linii „Tags:” (bez „]”)", () => {
    const parsed = parseAssistantMessage(fixture("lemonade-small-tags-section.pl.txt"));
    expect(parsed.description).toMatch(/\n\[Tags: zielarka, .*niezależna\]$/);
    expect(parsed.tags).toEqual([
      "zielarka",
      "mazurska",
      "uparta",
      "współczesna Polska",
      "zielarstwo",
      "niezależna",
      "kobieta",
    ]);
  });
});

describe("parser: Big Card PL/EN na q8_0 (test 2026-12-07)", () => {
  const parsed = parseAssistantMessage(fixture("builder-finish-tags-section-status.pl-en.txt"));

  it("bez linii „Tags:” tagi z sekcji [Tags] Description", () => {
    expect(parsed.tags).toEqual([
      "Grumpy",
      "Baker",
      "Secret",
      "Cornish",
      "Craft",
      "Retired",
      "Solitary",
      "CozyMystery",
    ]);
  });

  it("„Status: Ready | First Message OK” na końcu bloku nie trafia do First Message", () => {
    expect(parsed.firstMessage).toMatch(/The bell swings again\.$/);
    expect(parsed.firstMessage).not.toContain("Status");
  });

  it("[Tags: a, b] też jest sekcją tagów; zwykły tekst nie", () => {
    expect(tagsFromSection("[Overview] X\n\n[Tags: Grumpy, Baker]")).toEqual(["Grumpy", "Baker"]);
    expect(tagsFromSection("[Overview] Tags are fun.")).toBeUndefined();
  });
});

describe("parser: Big Card „Lucia” (test autora 2026-11-22)", () => {
  it("szkic sekcji w markdownie („**Appearance Draft:**” + kursywa) trafia do szkicu karty", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-markdown-section-draft.en.txt"),
      undefined,
      {
        sectionDraft: "",
      },
    );
    expect(parsed.description).toMatch(/^\[Appearance\] Lucia stands tall and striking/);
    expect(parsed.description).toMatch(
      /clipping into something sharp and precise when dealing with people\.$/,
    );
    expect(parsed.description).not.toContain("*");
    expect(parsed.description).not.toMatch(/Phase 4|Motivation/);
  });

  it("bez trybu Big Card szkic w markdownie nie jest Description", () => {
    const parsed = parseAssistantMessage(fixture("builder-markdown-section-draft.en.txt"));
    expect(parsed.description).toBeUndefined();
  });

  it("„Here's the finalized **Voice** draft” = sekcja [Speech] z pod-etykietami", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-markdown-section-draft-voice.en.txt"),
      undefined,
      { sectionDraft: "[Appearance] Tall.\n\n[Intimacy] Old." },
    );
    const description = parsed.description ?? "";
    expect(description).toMatch(
      /^\[Appearance\] Tall\.\n\n\[Intimacy\] Old\.\n\n\[Speech\]\nSpeech: Direct, clipped/,
    );
    expect(description).toContain("Verbal Tics: A sharp click");
    expect(description).toContain("Sample Lines:");
    expect(description).toMatch(/we'll get there\."$/);
    expect(description).not.toMatch(/housekeeping|All sections|Phase 10/);
  });

  it("„**Revised Intimacy Draft:**” podmienia istniejącą sekcję [Intimacy]", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-markdown-section-draft-revised.en.txt"),
      undefined,
      { sectionDraft: "[Appearance] Tall.\n\n[Intimacy] Old.\n\n[Background] Miami." },
    );
    expect(parsed.description).toMatch(
      /^\[Appearance\] Tall\.\n\n\[Intimacy\] Pansexual — drawn to energy[^\n]*hide who she is\.\n\n\[Background\] Miami\.$/,
    );
  });

  it("szkic [Overview] + [Basic Info] obok pytań z opcjami: opcje to nie tagi (Ariadne)", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-section-draft-options-not-tags.en.txt"),
      undefined,
      { sectionDraft: "" },
    );
    expect(parsed.description).toMatch(/^\[Overview\]\nAriadne "La Petite" Choomba/);
    expect(parsed.name).toBe('Ariadne "La Petite" Choomba');
    expect(parsed.tags).toBeUndefined();
  });

  it("prompt obrazu bez etykiety (Valentina, builder 1.8.0) rozpoznany po treści", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-image-prompt-unlabeled.en.txt"),
      undefined,
      {
        sectionDraft: "[Overview] A.\n\n[Speech] B.",
      },
    );
    expect(parsed.imagePrompt).toMatch(/^Valentina Cruz, 32, athletic/);
    expect(parsed.imagePrompt).toMatch(/512x768$/);
    expect(parsed.firstMessage).toBeUndefined();
    expect(parsed.description).toBeUndefined();
    // Scena (First Message) z przecinkami i dialogiem nie jest promptem obrazu.
    const scene = parseAssistantMessage(
      'First Message\n```text\nShe turns, laughs, waves, spins, stops, sighs, shrugs, grins, winks. "Mira," she says, 512x768\n```',
    );
    expect(scene.imagePrompt).toBeUndefined();
  });

  it("niezamknięty blok First Message z linią Status (Juno): status poza polem, bez „ucięta”", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-first-message-unclosed-status.en.txt"),
      undefined,
      { sectionDraft: "[Overview] A.\n\n[Speech] B." },
    );
    expect(parsed.firstMessage).toMatch(/^\[🕰️ 01:47/);
    expect(parsed.firstMessage).toMatch(/"What do you want to do next\?"$/);
    expect(parsed.firstMessage).not.toMatch(/Status/);
    expect(parsed.warnings).not.toContain("truncated");
    expect(parsed.phaseStatus).toBeDefined();
    // Bez linii statusu niezamknięty blok dalej jest ucięty.
    const cut = parseAssistantMessage("First Message\n```text\nShe turns and smiles at");
    expect(cut.warnings).toContain("truncated");
  });

  it("nazwy faz wywiadu na sekcje karty, zwykłe zdanie ze słowem „draft” to nie szkic", () => {
    expect(markdownSectionDrafts(["**Motivation Draft:**", "*Wants a shelter.*"])).toEqual([
      "[Goals & Motivation] Wants a shelter.",
    ]);
    expect(markdownSectionDrafts(["## Abilities draft", "Strong.", "---", "Other."])).toEqual([
      "[Abilities & Limitations] Strong.",
    ]);
    expect(markdownSectionDrafts(["**Personality Draft So Far:**", "*Bold.*"])).toEqual([
      "[Personality] Bold.",
    ]);
    expect(markdownSectionDrafts(["Here is the appearance draft for you:", "Tall."])).toEqual([]);
    expect(markdownSectionDrafts(["**Status draft:**", "x"])).toEqual([]);
    // Podsumowanie postaci w trakcie wywiadu, nie sekcja (Lucia, faza 1).
    expect(
      markdownSectionDrafts(["**Current Draft Sketch — Lucia Delgado**", "*La Jefa.*"]),
    ).toEqual([]);
  });

  it("etykieta „Image Prompt” w osobnym bloku, prompt w następnym bloku", () => {
    const parsed = parseAssistantMessage(fixture("builder-image-prompt-label-own-block.en.txt"));
    expect(parsed.imagePrompt).toMatch(/^Portrait of a striking 26-year-old Latina woman/);
    expect(parsed.imagePrompt).toMatch(/512x768$/);
    expect(parsed.description).toBeUndefined();
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("[Likes] [Dislikes] [Fears] w jednej linii - każda sekcja w osobnej linii", () => {
    expect(
      splitLikesLine(
        "[Overview] A.\n\n[Likes] dogs [Dislikes] cats [Fears] rain\n\n[Background] B.",
      ),
    ).toBe("[Overview] A.\n\n[Likes] dogs\n\n[Dislikes] cats\n\n[Fears] rain\n\n[Background] B.");
    expect(splitLikesLine("[Habits: x]\n[Likes: dogs] [Dislikes: cats] [Fears: rain]")).toBe(
      "[Habits: x]\n[Likes: dogs]\n[Dislikes: cats]\n[Fears: rain]",
    );
    expect(splitLikesLine("[Speech] says [Dislikes] here")).toBe("[Speech] says [Dislikes] here");
  });
});

describe("parser: fixture'y z prawdziwego modelu", () => {
  it("odpowiedź bez bloków (pytania rundy 1)", () => {
    const parsed = parseAssistantMessage(fixture("quick-round1-questions.en.txt"));
    expect(parsed.warnings).toEqual(["no_blocks"]);
    expect(parsed.description).toBeUndefined();
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("analiza FM Buildera bez bloków", () => {
    const parsed = parseAssistantMessage(fixture("first-message-step1-analysis.pl.txt"));
    expect(parsed.warnings).toContain("no_blocks");
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("karta ucięta limitem tokenów: Description bez etykiety, licznik w bloku", () => {
    const parsed = parseAssistantMessage(fixture("quick-final-card-truncated.en.txt"));
    expect(parsed.description).toMatch(/^\[Overview\]/);
    expect(parsed.description).not.toMatch(/Estimated token count/);
    expect(parsed.tokenEstimate).toBe(980);
    expect(parsed.name).toBe("Zbigniew Gnat");
    expect(parsed.firstMessage).toBeUndefined();
    expect(parsed.warnings).toContain("truncated");
  });

  it("kontynuacja po „continue” skleja Description i wyciąga First Message oraz tagi", () => {
    const truncated = fixture("quick-final-card-truncated.en.txt");
    const parsed = parseAssistantMessage(fixture("quick-final-card-continued.en.txt"), truncated);
    expect(parsed.description).toMatch(/^\[Overview\]/);
    expect(parsed.description).toContain("[Opinions & Worldview (continued)]");
    expect(parsed.name).toBe("Zbigniew Gnat");
    expect(parsed.firstMessage).toMatch(/^The rally hall reeks/);
    expect(parsed.firstMessage).not.toMatch(/Estimated token count/);
    expect(parsed.firstMessage).toMatch(/The water dispenser groans\.$/);
    expect(parsed.tags).toEqual([
      "Political Drama",
      "Thriller",
      "Corruption",
      "Europe",
      "Cynicism",
      "Tension",
      "Dark Humour",
    ]);
    expect(parsed.warnings).toContain("continuation_merged");
  });

  it("imię z polskiej karty: „[Podstawowe informacje] Imię: …” (karta „Jozin z Bazin”)", () => {
    const parsed = parseAssistantMessage(fixture("minimal-pl-name-in-basic-info.pl.txt"));
    expect(parsed.description).toMatch(/^\[Podstawowe informacje\]/);
    expect(parsed.name).toBe('Józef "Jozin" Bazin');
  });

  it("imię: polskie etykiety w osobnej linii i nagłówek bez etykiety", () => {
    expect(extractName("[Dane podstawowe]\nImię i nazwisko: Anna Kowalska\nWiek: 30")).toBe(
      "Anna Kowalska",
    );
    expect(extractName("[Podstawowe informacje] Anna Kowalska / 30 / Kobieta")).toBe(
      "Anna Kowalska",
    );
    expect(extractName("[Informacje podstawowe] Wiek: 30; Płeć: Kobieta")).toBeUndefined();
    expect(extractName('[Basic Info] Marek Wrona / "Marek" / 37')).toBe("Marek Wrona");
  });

  it("imię z łączonej etykiety „Imię / Przydomki: …” (quick PL z myśleniem)", () => {
    const parsed = parseAssistantMessage(
      fixture("quick-pl-thinking-description-name-aliases.pl.txt"),
    );
    expect(parsed.description).toMatch(/^\[Overview\]/);
    expect(parsed.name).toBe('Seamus "Ogień" O\'Brien');
    expect(extractName("[Basic Info]\nName / Aliases: Ilsa / none\nAge: 41")).toBe("Ilsa");
    expect(extractName("[Basic Info] Imię / Wiek / Płeć")).toBeUndefined();
  });

  it("samodzielny blok ze znacznikiem sceny to First Message, w kolejnej odpowiedzi quick", () => {
    const description = fixture("quick-pl-thinking-description-name-aliases.pl.txt");
    const alone = fixture("quick-pl-thinking-first-message-alone-scene-header.pl.txt");
    const parsed = parseAssistantMessage(alone, description);
    expect(parsed.firstMessage).toMatch(/^\[🕰️ 19:30 \|/);
    expect(parsed.firstMessage).toMatch(/czekając na reakcję\.$/);
    expect(parsed.description).toBeUndefined();
    const draft = applyNewMessages(emptyDraft(), [
      { role: "user", content: "(prompt)" },
      { role: "assistant", content: description },
      { role: "user", content: "dalej" },
      { role: "assistant", content: alone },
    ]);
    expect(draft.description).toMatch(/^\[Overview\]/);
    expect(draft.firstMessage).toMatch(/^\[🕰️ 19:30 \|/);
  });

  it("propozycje First Message w bloku „[First Message Options]” nie trafiają do pola (Big Card)", () => {
    const parsed = parseAssistantMessage(fixture("builder-first-message-options.en.txt"));
    expect(parsed.firstMessage).toBeUndefined();
    expect(parsed.description).toBeUndefined();
  });

  it("etykieta z propozycjami nad blokiem też nie wskazuje pola, krótka linia prozy w FM tak", () => {
    const options = parseAssistantMessage(
      "Propozycje First Message:\n\n```text\nA) Scena w deszczu.\nB) Scena w barze.\n```\n",
      undefined,
      { loneFirstMessage: true },
    );
    expect(options.firstMessage).toBeUndefined();
    const prose = parseAssistantMessage(
      "First Message\n\n```text\nThe scenario was simple.\n\n{{char}} waits at the door.\n```\n",
    );
    expect(prose.firstMessage).toMatch(/^The scenario was simple\./);
  });

  it("szkic First Message z etykietą „[First Message]” w bloku trafia do pola (Big Card)", () => {
    const parsed = parseAssistantMessage(
      fixture("builder-first-message-draft-bracket-label.en.txt"),
    );
    expect(parsed.firstMessage).toMatch(/^\[🕰️ 23:47 \|/);
    expect(parsed.firstMessage).not.toMatch(/\[First Message\]/);
    expect(parsed.firstMessage).toMatch(/tonight\?"$/);
  });

  it("kontynuacja bez poprzedniej ucięty wiadomości nie nadpisuje Description", () => {
    const parsed = parseAssistantMessage(fixture("quick-final-card-continued.en.txt"));
    expect(parsed.description).toBeUndefined();
    expect(parsed.firstMessage).toBeDefined();
    expect(parsed.warnings).toContain("partial_description");
  });
});

describe("parser: przypadki brzegowe", () => {
  it("szkic jednej sekcji pełnego kreatora nie jest traktowany jako Description", () => {
    const parsed = parseAssistantMessage("Draft:\n```text\n[Appearance]\nTall.\n```\nOK?");
    expect(parsed.description).toBeUndefined();
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("blok z etykietą Relationships trafia do relationshipsTrim (FM Builder)", () => {
    const parsed = parseAssistantMessage(
      "First Message\n```text\nHi.\n```\n\nRelationships (@user part)\n```text\n{{user}} met {{char}} at war.\n```",
    );
    expect(parsed.firstMessage).toBe("Hi.");
    expect(parsed.relationshipsTrim).toBe("{{user}} met {{char}} at war.");
  });

  it("zamienia literalne @char/@user na makra i zgłasza ostrzeżenie", () => {
    const parsed = parseAssistantMessage("First Message\n```text\n@char smiles at @User.\n```");
    expect(parsed.firstMessage).toBe("{{char}} smiles at {{user}}.");
    expect(parsed.warnings).toContain("macros_fixed");
  });

  it("nie rusza adresów e-mail ani istniejących makr", () => {
    expect(fixMacros("mail me@user.com, {{user}}").changed).toBe(false);
  });

  it("odczytuje linię Status pełnego kreatora", () => {
    const status = extractPhaseStatus(
      "Text...\nStatus: Core OK | Personality draft | Appearance - | Intimacy skipped",
    );
    expect(status?.items).toEqual([
      { label: "Core", state: "ok" },
      { label: "Personality", state: "draft" },
      { label: "Appearance", state: "todo" },
      { label: "Intimacy", state: "skipped" },
    ]);
  });

  it("imię z [Basic Info] w jednej linii albo z pola Name", () => {
    expect(extractName("[Basic Info] Ana Lis / Age: 30")).toBe("Ana Lis");
    expect(extractName("[Basic Info]\n**Name:** Ana Lis\nAge: 30")).toBe("Ana Lis");
    expect(extractName("[Overview]\nNo info.")).toBeUndefined();
  });

  it("tagi z hashtagami i bez etykiety", () => {
    expect(extractTags(["Tags: #fantasy #dark #elf"])).toEqual(["fantasy", "dark", "elf"]);
    expect(extractTags(["Fantasy, Romance, Slow Burn, Elf"])).toEqual([
      "Fantasy",
      "Romance",
      "Slow Burn",
      "Elf",
    ]);
    expect(extractTags(["This is a sentence, with commas, and more, words."])).toBeUndefined();
  });
});

describe("szkic karty", () => {
  const messages = [
    { role: "user" as const, content: "concept" },
    { role: "assistant" as const, content: IDEAL },
  ];

  it("wypełnia pola z nowych odpowiedzi i zapamiętuje, co przetworzył", () => {
    const draft = applyNewMessages(emptyDraft(), messages);
    expect(draft.name).toBe("Kael Venn");
    expect(draft.parsedThrough).toBe(1);
    expect(applyNewMessages(draft, messages)).toEqual(draft);
  });

  it("nie nadpisuje pól poprawionych ręcznie, tylko odkłada wersję modelu", () => {
    const edited = editField(emptyDraft(), "name", "Moje imię");
    const draft = applyNewMessages(edited, messages);
    expect(draft.name).toBe("Moje imię");
    expect(draft.pending.name).toBe("Kael Venn");
    const accepted = acceptPending(draft, "name");
    expect(accepted.name).toBe("Kael Venn");
    expect(accepted.edited.name).toBe(false);
    expect(accepted.pending.name).toBeUndefined();
  });

  it("lintCard zgłasza braki i literalne makra", () => {
    expect(lintCard({ name: "", description: "@char", firstMessage: "", tags: [] })).toEqual([
      "name_missing",
      "first_message_missing",
      "macros_literal",
    ]);
  });
});

describe("parser: karta Jadzi (PL) i dodatkowa prośba o prompt obrazu", () => {
  const card = fixture("quick-final-card-pl-token-line.pl.txt");
  const imageReply = fixture("quick-followup-image-prompt.pl.txt");

  it("usuwa polską linię z liczbą tokenów z Description i zapamiętuje liczbę", () => {
    const parsed = parseAssistantMessage(card);
    expect(parsed.description).toMatch(/^\[Overview\]/);
    expect(parsed.description).not.toMatch(/token/i);
    expect(parsed.tokenEstimate).toBe(950);
  });

  it("czyta tagi z etykiety w osobnej linii i z backticków", () => {
    const parsed = parseAssistantMessage(card);
    expect(parsed.tags).toEqual([
      "polski archetyp",
      "rodzina",
      "babcia",
      "nostalgia",
      "komedia",
      "życie codzienne",
      "warm personality",
      "Slice of Life",
    ]);
  });

  it("bloki bez etykiety w odpowiedzi bez Description nie nadpisują First Message", () => {
    const parsed = parseAssistantMessage(imageReply, card);
    expect(parsed.firstMessage).toBeUndefined();
    expect(parsed.description).toBeUndefined();
  });

  it("cały przebieg: First Message z karty zostaje po odpowiedzi z promptami", () => {
    const draft = applyNewMessages(emptyDraft(), [
      { role: "user", content: "concept" },
      { role: "assistant", content: card },
      { role: "user", content: "przygotuj prompt do obrazu" },
      { role: "assistant", content: imageReply },
    ]);
    expect(draft.firstMessage).toMatch(/^Drzwi|^[A-ZŻŹĆŁŚ"]/);
    expect(draft.firstMessage).not.toMatch(/^Portrait of/);
    expect(draft.description).not.toMatch(/token/i);
  });

  it("FM Builder: blok bez etykiety może być samodzielnym First Message", () => {
    const parsed = parseAssistantMessage("Proszę:\n```text\nHello {{user}}.\n```", undefined, {
      loneFirstMessage: true,
    });
    expect(parsed.firstMessage).toBe("Hello {{user}}.");
  });

  it("blok z etykietą Image Prompt trafia do imagePrompt, nie do First Message", () => {
    const parsed = parseAssistantMessage(
      "Image Prompt\n```text\nPortrait of an old lady, 2:3, 512x768\n```",
    );
    expect(parsed.imagePrompt).toBe("Portrait of an old lady, 2:3, 512x768");
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("linie tokenów w innych wariantach", () => {
    for (const line of ["~850 tokens", "Estimated tokens: 1,050", "**Token count:** ~700"]) {
      const parsed = parseAssistantMessage(
        `Description\n\`\`\`text\n${line}\n[Overview]\nX\n\`\`\``,
      );
      expect(parsed.description).toBe("[Overview]\nX");
    }
  });
});

describe("parser: scenariusz mock quick/happy z recipe 1.4.0 (karta w trzech częściach)", () => {
  it("Description, potem First Message, potem tagi i prompt obrazu składają się w kartę", () => {
    const read = (n: string) => fixture(`quick/happy/${n}.md`);
    const draft = applyNewMessages(emptyDraft(), [
      { role: "user", content: "concept" },
      { role: "assistant", content: read("01") },
      { role: "user", content: "you decide everything" },
      { role: "assistant", content: read("02") },
      { role: "user", content: "next" },
      { role: "assistant", content: read("03") },
      { role: "user", content: "next" },
      { role: "assistant", content: read("04") },
    ]);
    expect(draft.description).toMatch(/^\[Basic Info\]/);
    expect(draft.tags.length).toBeGreaterThanOrEqual(5);
    expect(draft.imagePrompt).toMatch(/^Half-body portrait/);
    expect(draft.imagePrompt).toMatch(/512x768$/);
    // Znacznik sceny (recipe quick 1.6.0) zostaje pierwszą linią First Message.
    expect(draft.firstMessage).toMatch(/^\[🕰️ 07:40 \|[^\n]*\]\n\nThe storm has finally exhausted/);
    expect(draft.scene.model).toMatch(/Skerry Lighthouse/);
    expect(draft.name).toBeTruthy();
  });
});

describe("parser: aktualizacje częściowe (karta Doroty, recipe 1.3.0)", () => {
  it("etykieta „Image Prompt” wewnątrz bloku: blok rozpoznany, etykieta wycięta", () => {
    const parsed = parseAssistantMessage(fixture("quick-image-prompt-label-inside.en.txt"));
    expect(parsed.imagePrompt).toMatch(/^Close-up portrait of a warm/);
    expect(parsed.imagePrompt).not.toMatch(/Image Prompt/);
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("karta bez tagów: Description i First Message są, tagów brak", () => {
    const parsed = parseAssistantMessage(fixture("quick-final-card-no-tags.en.txt"));
    expect(parsed.description).toMatch(/^\[Overview\]/);
    expect(parsed.firstMessage).toBeDefined();
    expect(parsed.tags).toBeUndefined();
  });

  it("odpowiedź z samą linią „Tags:” (komenda „tags”) uzupełnia tylko tagi", () => {
    const parsed = parseAssistantMessage("Tags: florist, cozy, slice of life, warm, Polish");
    expect(parsed.tags).toEqual(["florist", "cozy", "slice of life", "warm", "Polish"]);
    expect(parsed.description).toBeUndefined();
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("zwykłe zdanie z przecinkami bez etykiety i bez karty nie jest tagami", () => {
    expect(parseAssistantMessage("Warm, kind, patient, attentive person.").tags).toBeUndefined();
  });

  it("etykieta Description w pierwszej linii bloku z licznikiem tokenów pod nią", () => {
    const parsed = parseAssistantMessage(
      "```text\nDescription\nEstimated tokens: ~500\n[Overview]\nX\n```",
    );
    expect(parsed.description).toBe("[Overview]\nX");
    expect(parsed.tokenEstimate).toBe(500);
  });

  it("cały przebieg Doroty: prompt i tagi trafiają do szkicu bez przepisywania karty", () => {
    const draft = applyNewMessages(emptyDraft(), [
      { role: "user", content: "concept" },
      { role: "assistant", content: fixture("quick-final-card-no-tags.en.txt") },
      { role: "user", content: "1. realistic" },
      { role: "assistant", content: fixture("quick-image-prompt-label-inside.en.txt") },
      { role: "user", content: "tags" },
      { role: "assistant", content: "Tags: florist, cozy, slice of life, warm, Polish" },
    ]);
    expect(draft.imagePrompt).toMatch(/^Close-up portrait/);
    expect(draft.tags).toHaveLength(5);
    expect(draft.description).toMatch(/^\[Overview\]/);
  });
});

describe("parser: ucięcie i „continue” (karta „Pani Zbigniewa”)", () => {
  const truncated = fixture("quick-truncated-18k.en.txt");
  const restart = fixture("quick-continue-restart.en.txt");

  it("ucięta odpowiedź: Description z ostrzeżeniem truncated", () => {
    const parsed = parseAssistantMessage(truncated);
    expect(parsed.description).toMatch(/^\[Overview\]/);
    expect(parsed.warnings).toContain("truncated");
  });

  it("model zaczął od nowa: pełny Description zastępuje ucięty, blok „Description:” z prozą to First Message", () => {
    const parsed = parseAssistantMessage(restart, truncated);
    expect(parsed.description).toMatch(/^\[Overview\]/);
    expect(parsed.description).not.toMatch(/Token count/);
    expect(parsed.tokenEstimate).toBe(1150);
    expect(parsed.firstMessage).toMatch(/^The morning bell above the door/);
    expect(parsed.firstMessage).not.toMatch(/^Description/);
    expect(parsed.tags?.length).toBeGreaterThan(3);
  });

  it("First Message z etykietą „First Message:” wewnątrz bloku", () => {
    const parsed = parseAssistantMessage(fixture("quick-first-message-label-inside.en.txt"));
    expect(parsed.firstMessage).toMatch(/^The morning bell/);
    expect(parsed.description).toBeUndefined();
  });

  it("kontynuacja w środku zdania dokleja się do uciętego Description", () => {
    const cut = "Description\n```text\n[Overview]\nAnna is a baker who\n";
    const parsed = parseAssistantMessage(
      "```text\nloves bread.\n[Speech]\nShort sentences.\n```\n\nFirst Message\n```text\nHi.\n```",
      cut,
    );
    expect(parsed.description).toBe(
      "[Overview]\nAnna is a baker who loves bread.\n[Speech]\nShort sentences.",
    );
    expect(parsed.firstMessage).toBe("Hi.");
    expect(parsed.warnings).toContain("continuation_merged");
  });

  it("blok z etykietą First Message po uciętym Description nie jest traktowany jako kontynuacja", () => {
    const cut = "Description\n```text\n[Overview]\nAnna is a baker who\n";
    const parsed = parseAssistantMessage("First Message\n```text\nHello there.\n```", cut);
    expect(parsed.firstMessage).toBe("Hello there.");
    expect(parsed.description).toBeUndefined();
  });
});

describe("parser: Small Card (minimal 1.1.0) i kompresor (1.1.0), scenariusze mock", () => {
  it("minimal: Description w formacie tagów, First Message, linia „Tags:”, makra nietknięte", () => {
    const draft = applyNewMessages(emptyDraft(), [
      { role: "user", content: "concept" },
      { role: "assistant", content: fixture("minimal/happy/01.md") },
    ]);
    expect(draft.description).toMatch(/^\[Basic Info\] Name: Vesna Kral/);
    expect(draft.description).toContain("{{user}}");
    expect(draft.description).toMatch(/\{\{char\}\}: "Quiet\./);
    expect(draft.description).not.toMatch(/tokens/i);
    expect(draft.firstMessage).toMatch(/^\[🕰️ 00:05 [^\n]*\]\n\nRain needles the cabin window/);
    expect(draft.tags).toEqual(["noir", "harbour", "ferry pilot", "slow burn", "mystery", "1970s"]);
    expect(draft.name).toBe("Vesna Kral");
    // minimal 1.3.0: prompt obrazu w tej samej odpowiedzi, w osobnym bloku.
    expect(draft.imagePrompt).toMatch(/^Half-body portrait of a wiry woman/);
    expect(draft.imagePrompt).toMatch(/512x768$/);
    expect(draft.firstMessage).not.toContain("Half-body portrait");
  });

  it("minimal: „another first message” podmienia tylko First Message", () => {
    const draft = applyNewMessages(emptyDraft(), [
      { role: "user", content: "concept" },
      { role: "assistant", content: fixture("minimal/happy/01.md") },
      { role: "user", content: "another first message" },
      { role: "assistant", content: fixture("minimal/happy/02.md") },
    ]);
    expect(draft.firstMessage).toMatch(/^\[🕰️ 23:40 [^\n]*\]\n\nThe ferry rocks against the pier/);
    expect(draft.scene.model).toMatch(/Pier 9, Old Harbour/);
    expect(draft.description).toMatch(/^\[Basic Info\] Name: Vesna Kral/);
  });

  it("kompresor: linia „Tokens: ~X -> ~Y” poza kartą, Description i tagi, lista pominiętych nie trafia do pól", () => {
    const parsed = parseAssistantMessage(fixture("compressor/happy/01.md"));
    expect(parsed.description).toMatch(/^\[Basic Info\] Name: Mira Solenne/);
    expect(parsed.description).not.toContain("Tokens:");
    expect(parsed.firstMessage).toBeUndefined();
    expect(parsed.tags).toEqual([
      "archive",
      "librarian",
      "slow burn",
      "mystery",
      "cozy",
      "academia",
    ]);
    expect(parsed.name).toBe("Mira Solenne");
  });
});

describe("parser: karta „Papa Bruno” (quick 1.5.2, Orion) - formaty spoza recipe", () => {
  const description = fixture("quick-bruno-description-next-hint.pl.txt");
  const firstMessage = fixture("quick-bruno-first-message-bracket-label.pl.txt");
  const rest = fixture("quick-bruno-tags-and-image-prompt-one-block.pl.txt");

  it("Description bez etykiety: imię z [Basic Info] w następnej linii, bez podpowiedzi „next”", () => {
    const parsed = parseAssistantMessage(description);
    expect(parsed.name).toBe("Papa Bruno");
    expect(parsed.description).toMatch(/^\[Overview\]/);
    expect(parsed.description).not.toMatch(/next/i);
    expect(parsed.description).toMatch(/nawigować bezpiecznie\.$/);
    expect(parsed.tokenEstimate).toBe(680);
  });

  it("First Message z etykietą [First Message] wewnątrz bloku, bez podpowiedzi „next”", () => {
    const parsed = parseAssistantMessage(firstMessage, description);
    expect(parsed.firstMessage).toMatch(/^Wieczorne światło wpada do kuchni/);
    expect(parsed.firstMessage).not.toContain("[First Message]");
    expect(parsed.firstMessage).not.toMatch(/Kliknij/);
    expect(parsed.firstMessage).toContain("{{user}}");
    expect(parsed.description).toBeUndefined();
  });

  it("Tags i [Image Prompt] w jednym bloku: oba rozpoznane osobno", () => {
    const parsed = parseAssistantMessage(rest, firstMessage);
    expect(parsed.tags).toEqual([
      "baśniowy",
      "ojciec",
      "melancholijny",
      "opiekuńczy",
      "mądrze mówiący",
      "baśniowa przygoda",
      "emocjonalny",
    ]);
    expect(parsed.imagePrompt).toMatch(/^A large anthropomorphic creature/);
    expect(parsed.imagePrompt).toMatch(/512x768$/);
    expect(parsed.imagePrompt).not.toContain("Tags:");
    expect(parsed.firstMessage).toBeUndefined();
  });

  it("cały przebieg składa się w kompletną kartę (także powtórzenie całości na prośbę)", () => {
    const draft = applyNewMessages(emptyDraft(), [
      { role: "user", content: "concept" },
      { role: "assistant", content: description },
      { role: "user", content: "next" },
      { role: "assistant", content: firstMessage },
      { role: "user", content: "next" },
      { role: "assistant", content: rest },
    ]);
    expect(draft.name).toBe("Papa Bruno");
    expect(draft.firstMessage).toMatch(/^Wieczorne światło/);
    expect(draft.imagePrompt).toMatch(/512x768$/);
    expect(draft.tags.length).toBe(7);

    const repeat = parseAssistantMessage(fixture("quick-bruno-full-card-repeat.pl.txt"));
    expect(repeat.name).toBe("Papa Bruno");
    expect(repeat.description).toMatch(/^\[Overview\]/);
    expect(repeat.firstMessage).toMatch(/^Wieczorne światło/);
    expect(repeat.imagePrompt).toMatch(/512x768$/);
    expect(repeat.tags).toContain("cozy");
  });
});
