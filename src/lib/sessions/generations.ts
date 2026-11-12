// Trwające generacje odpowiedzi modelu, po jednej na sesję kreatora (w pamięci procesu).
// Służy jako blokada („odpowiedź już się generuje”) i pozwala przerwać generację
// przyciskiem Stop (POST /api/sessions/[id]/stop), niezależnie od połączenia przeglądarki.

const globalForGenerations = globalThis as unknown as {
  sessionGenerations?: Map<string, AbortController>;
};
const generations = (globalForGenerations.sessionGenerations ??= new Map());

/** Rejestruje generację; zwraca jej kontroler albo null, gdy sesja już generuje. */
export function beginGeneration(sessionId: string): AbortController | null {
  if (generations.has(sessionId)) return null;
  const controller = new AbortController();
  generations.set(sessionId, controller);
  return controller;
}

export function endGeneration(sessionId: string, controller: AbortController): void {
  if (generations.get(sessionId) === controller) generations.delete(sessionId);
}

/** Przerywa trwającą generację sesji. Zwraca false, gdy nic się nie generowało. */
export function stopGeneration(sessionId: string): boolean {
  const controller = generations.get(sessionId);
  if (!controller) return false;
  controller.abort(new Error("stopped by user"));
  return true;
}
