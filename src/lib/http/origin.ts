// Ochrona przed CSRF: żądania zmieniające stan muszą przyjść z dozwolonego originu.
// Dozwolone: APP_ORIGINS oraz originy loopback (przeglądarka na tym samym PC).

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isLoopback(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin: string | null, allowed: readonly string[]): boolean {
  if (!origin || origin === "null") return false;
  const normalized = origin.replace(/\/+$/, "");
  return allowed.includes(normalized) || isLoopback(normalized);
}
