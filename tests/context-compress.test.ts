import { describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/lib/llm/gateway";
import { estimateConversationTokens } from "@/lib/llm/tokens";
import { draftContextText, fitToContext } from "@/lib/sessions/compress";

// M6: kompresja kontekstu tylko przy przekroczeniu okna (decyzja autora 2026-12-09).

const block = (label: string, body: string) => `${label}:\n\`\`\`text\n${body}\n\`\`\``;
const long = (n: number) => "słowo ".repeat(n);

/** Rozmowa: start + n rund (odpowiedź z blokiem karty, odpowiedź użytkownika) + nowa wiadomość. */
function conversation(rounds: number, words = 300, userWords = 0): ChatMessage[] {
  const list: ChatMessage[] = [{ role: "user", content: "Create a character: a sailor." }];
  for (let i = 0; i < rounds; i++) {
    list.push({
      role: "assistant",
      content: `Runda ${i}.\n\n${block("Description", long(words))}`,
    });
    list.push({ role: "user", content: `Poprawka ${i} ${long(userWords)}`.trim() });
  }
  return list;
}

const tokens = (messages: ChatMessage[], system = "") =>
  estimateConversationTokens([{ content: system }, ...messages]);

describe("fitToContext", () => {
  it("mieści się: bez zmian i bez pytania tokenizera", async () => {
    const messages = conversation(2);
    const exactCount = vi.fn(async () => 1);
    const result = await fitToContext({
      system: "sys",
      messages,
      limit: 100_000,
      reserve: 2048,
      exactCount,
    });
    expect(result).toEqual({ messages, level: "none", dropped: 0 });
    expect(exactCount).not.toHaveBeenCalled();
  });

  it("tokenizer mówi, że się mieści (szacunek z zapasem nie): bez zmian", async () => {
    const messages = conversation(3);
    const raw = tokens(messages, "sys");
    const result = await fitToContext({
      system: "sys",
      messages,
      limit: raw + 100,
      reserve: 50,
      exactCount: async () => raw,
    });
    expect(result.level).toBe("none");
    expect(result.messages).toBe(messages);
  });

  it("krok 1: bloki ze starszych odpowiedzi usunięte, ostatnia odpowiedź w całości", async () => {
    const messages = conversation(3);
    const raw = tokens(messages);
    const result = await fitToContext({ system: "", messages, limit: raw * 0.6, reserve: 0 });
    expect(result.level).toBe("compacted");
    expect(result.messages).toHaveLength(messages.length);
    expect(result.messages[1].content).toBe("Runda 0.");
    expect(result.messages[3].content).toBe("Runda 1.");
    expect(result.messages[5].content).toBe(messages[5].content);
    expect(result.messages[0]).toEqual(messages[0]);
  });

  it("krok 2: najstarsze rundy pominięte parami, pierwsza wiadomość, szkic i ostatnia wymiana zostają", async () => {
    const messages = conversation(6, 600, 600);
    const last = messages.length - 1;
    const result = await fitToContext({
      system: "",
      messages,
      limit: Math.ceil(tokens(messages) * 0.35),
      reserve: 0,
      draftText: "CURRENT CARD DRAFT:\nName: Mira",
    });
    expect(result.level).toBe("dropped");
    expect(result.dropped).toBeGreaterThan(0);
    expect(result.dropped % 2).toBe(0);
    expect(result.messages[0].content).toBe(
      "Create a character: a sailor.\n\nCURRENT CARD DRAFT:\nName: Mira",
    );
    // Role nadal na przemian: user, assistant, user...
    result.messages.forEach((m, i) => expect(m.role).toBe(i % 2 === 0 ? "user" : "assistant"));
    // Ostatnia wymiana: odpowiedź modelu w całości i ostatnia wiadomość użytkownika.
    expect(result.messages.at(-1)).toEqual(messages[last]);
    expect(result.messages.at(-2)).toEqual(messages[last - 1]);
    expect(tokens(result.messages) * 1.35).toBeLessThanOrEqual(tokens(messages) * 0.35 + 10);
  });

  it("bez szkicu (modyfikator / świat): pierwsza wiadomość bez dopisku", async () => {
    const messages = conversation(6, 600, 600);
    const result = await fitToContext({
      system: "",
      messages,
      limit: Math.ceil(tokens(messages) * 0.35),
      reserve: 0,
    });
    expect(result.messages[0]).toEqual(messages[0]);
  });

  it("dokładna liczba z tokenizera skaluje szacunek (więcej tokenów = mocniejsze skrócenie)", async () => {
    const messages = conversation(4);
    const raw = tokens(messages);
    const loose = await fitToContext({
      system: "",
      messages,
      limit: raw * 1.2,
      reserve: 0,
      exactCount: async () => raw,
    });
    expect(loose.level).toBe("none");
    const tight = await fitToContext({
      system: "",
      messages,
      limit: raw * 1.2,
      reserve: 0,
      exactCount: async () => raw * 2,
    });
    expect(tight.level).not.toBe("none");
  });

  it("rezerwa na odpowiedź liczy się do limitu", async () => {
    const messages = conversation(2);
    const raw = tokens(messages);
    const opts = { system: "", messages, limit: raw + 500, exactCount: async () => raw };
    expect((await fitToContext({ ...opts, reserve: 100 })).level).toBe("none");
    expect((await fitToContext({ ...opts, reserve: 1000 })).level).not.toBe("none");
  });

  it("nic do pominięcia (tylko start i ostatnia wymiana): wersja najkrótsza, bez pętli", async () => {
    const messages = conversation(1, 2000);
    const result = await fitToContext({ system: "", messages, limit: 10, reserve: 0 });
    expect(result.messages.length).toBe(messages.length);
  });

  it("za długi sam prompt systemowy, a w rozmowie nie ma czego skrócić: bez zmian (level none)", async () => {
    const messages: ChatMessage[] = [
      { role: "user", content: "Start" },
      { role: "assistant", content: "Pytanie?" },
      { role: "user", content: "Odpowiedź" },
    ];
    const result = await fitToContext({ system: long(5000), messages, limit: 100, reserve: 0 });
    expect(result).toEqual({ messages, level: "none", dropped: 0 });
  });
});

describe("draftContextText", () => {
  it("tylko niepuste pola, makra bez zmian", () => {
    expect(
      draftContextText({
        name: "Mira",
        description: "{{char}} sails.",
        firstMessage: "",
        tags: ["sea"],
      }),
    ).toBe("CURRENT CARD DRAFT:\nName: Mira\n\nDescription:\n{{char}} sails.\n\nTags: sea");
    expect(draftContextText({ name: "", description: "", firstMessage: "", tags: [] })).toBe("");
  });
});
