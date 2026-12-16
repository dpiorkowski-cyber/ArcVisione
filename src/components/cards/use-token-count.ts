"use client";

import { useEffect, useState } from "react";

export interface TokenCount {
  count: number;
  exact: boolean;
}

const DEBOUNCE_MS = 800;

/**
 * Liczba tokenów tekstu z serwera (`/api/sessions/[id]/tokens`, tokenizer modelu lokalnego),
 * liczona po chwili bez zmian. Do czasu odpowiedzi / przy błędzie: null (panel pokazuje
 * przybliżenie).
 */
export function useTokenCount(sessionId: string, text: string): TokenCount | null {
  const [result, setResult] = useState<{ text: string; count: TokenCount } | null>(null);

  useEffect(() => {
    if (!text.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/sessions/${sessionId}/tokens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      })
        .then((res) => (res.ok ? (res.json() as Promise<TokenCount>) : null))
        .then((count) => {
          if (count && typeof count.count === "number") setResult({ text, count });
        })
        .catch(() => {});
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [sessionId, text]);

  // Wynik dla starszej wersji tekstu nie jest pokazywany.
  return result && result.text === text ? result.count : null;
}
