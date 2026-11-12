import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { env } from "@/lib/env";
import type { RecipeKey } from "@/lib/recipes/schema";

// Tryb mock providera `local` (ARCHITECTURE.md 5.2): zamiennik Lemonade dla środowisk
// bez GPU (testy, CI, sesje w chmurze). Odtwarza po kolei odpowiedzi z
// tests/fixtures/<recipeKey>/<scenario>/01.md, 02.md, ... - jedną na każdą wiadomość
// użytkownika; po ostatnim pliku powtarza ostatni.

const FIXTURES_DIR = path.join(process.cwd(), "tests", "fixtures");
const FILE = /^\d+\.md$/;
const CHUNK_CHARS = 12;

export class MockUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MockUnavailableError";
  }
}

export function isMockMode(): boolean {
  return env().LOCAL_LLM_MODE === "mock";
}

/** Mock w produkcji tylko z jawnym ALLOW_MOCK=true. */
export function assertMockAllowed(): void {
  if (process.env.NODE_ENV === "production" && env().ALLOW_MOCK !== "true") {
    throw new MockUnavailableError("LOCAL_LLM_MODE=mock wymaga ALLOW_MOCK=true w produkcji");
  }
}

/** Pliki odpowiedzi scenariusza posortowane numerycznie. */
export function scenarioFiles(recipeKey: RecipeKey, scenario: string): string[] {
  const dir = path.join(FIXTURES_DIR, recipeKey, scenario);
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => FILE.test(n));
  } catch {
    names = [];
  }
  if (names.length === 0) {
    throw new MockUnavailableError(`Brak fixture'ów mock: ${recipeKey}/${scenario}`);
  }
  return names
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
    .map((n) => path.join(dir, n));
}

/** Odpowiedź dla n-tej (od 1) wiadomości użytkownika. */
export function mockReply(recipeKey: RecipeKey, scenario: string, userTurn: number): string {
  const files = scenarioFiles(recipeKey, scenario);
  const index = Math.min(Math.max(userTurn, 1), files.length) - 1;
  return readFileSync(files[index]!, "utf8");
}

/** Dzieli tekst na porcje do symulacji strumienia. */
export function chunkText(text: string, size = CHUNK_CHARS): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
  return chunks;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** Symuluje strumień tokenów odpowiedzi mock. */
export async function* streamMockReply(
  text: string,
  signal?: AbortSignal,
  delayMs = env().MOCK_DELAY_MS,
): AsyncGenerator<string> {
  for (const chunk of chunkText(text)) {
    await delay(delayMs, signal);
    yield chunk;
  }
}
