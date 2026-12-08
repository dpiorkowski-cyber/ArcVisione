// Podtrzymanie strumienia SSE: komentarz „: ping” co kilkanaście sekund, gdy model jeszcze nie
// odpowiada (lokalny model potrafi czekać na pierwszy token do LOCAL_LLM_FIRST_TOKEN_TIMEOUT_MS).
// Bez tego klient albo pośrednik (tailscale serve, klient Node z limitem 5 min) zamyka cichy
// strumień (test na Lemonade 2026-12-08: BodyTimeoutError po 5 min ciszy). Klienci czytają tylko
// linie „data: ”, więc komentarz jest dla nich niewidoczny.

export const SSE_PING_MS = 15_000;
const PING = new TextEncoder().encode(": ping\n\n");

export function keepAlive(
  controller: ReadableStreamDefaultController<Uint8Array>,
  ms = SSE_PING_MS,
): () => void {
  const timer = setInterval(() => {
    try {
      controller.enqueue(PING);
    } catch {
      // Strumień zamknięty albo klient rozłączony.
      clearInterval(timer);
    }
  }, ms);
  return () => clearInterval(timer);
}
