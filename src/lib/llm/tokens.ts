// Przybliżony licznik tokenów (bez tokenizera): ~4 znaki na token.
// Wystarcza do ostrzeżeń o zapełnieniu okna kontekstu.

const CHARS_PER_TOKEN = 4;
const MESSAGE_OVERHEAD = 4;
export const CONTEXT_WARN_RATIO = 0.8;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function estimateConversationTokens(parts: readonly { content: string }[]): number {
  return parts.reduce((sum, p) => sum + estimateTokens(p.content) + MESSAGE_OVERHEAD, 0);
}

export interface ContextUsage {
  used: number;
  limit: number;
  ratio: number;
  warn: boolean;
}

export function contextUsage(used: number, limit: number): ContextUsage {
  const ratio = limit > 0 ? used / limit : 1;
  return { used, limit, ratio, warn: ratio >= CONTEXT_WARN_RATIO };
}
