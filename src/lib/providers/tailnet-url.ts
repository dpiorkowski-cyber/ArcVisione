import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Adres serwera LLM w tailnecie (Faza 5.2, M7; tylko admin). Ochrona przed SSRF: dozwolone
// wyłącznie nazwy MagicDNS `*.ts.net` i adresy Tailscale (100.64.0.0/10, fd7a:115c:a1e0::/48).
// Nazwa jest rozwiązywana przy zapisie I przed każdym połączeniem - każdy adres z DNS musi być
// w tailnecie (nazwa wskazująca na localhost / LAN / internet = odrzucenie).

export type TailnetUrlCode = "tailnet_url_invalid" | "tailnet_address";

export class TailnetUrlError extends Error {
  constructor(readonly code: TailnetUrlCode) {
    super(code);
    this.name = "TailnetUrlError";
  }
}

export const TAILNET_URL_MAX = 300;

/** Adres IPv4 w 100.64.0.0/10 (CGNAT, z którego Tailscale nadaje adresy). */
export function isTailnetIPv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) return false;
  const [a, b] = parts.map(Number);
  return a === 100 && b >= 64 && b <= 127 && parts.every((p) => Number(p) <= 255);
}

/** Adres IPv6 Tailscale (fd7a:115c:a1e0::/48). */
export function isTailnetIPv6(ip: string): boolean {
  return ip.toLowerCase().startsWith("fd7a:115c:a1e0:");
}

export function isTailnetIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isTailnetIPv4(ip);
  if (version === 6) return isTailnetIPv6(ip);
  return false;
}

const TS_NET_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+ts\.net$/;

/**
 * Sprawdza składnię i normalizuje adres (bez ukośnika na końcu). Bez sieci.
 * Dozwolone: http(s), bez loginu / hasła, zapytania i fragmentu; host `*.ts.net` albo IP Tailscale.
 */
export function normalizeTailnetUrl(raw: string): string {
  const text = raw.trim();
  if (!text || text.length > TAILNET_URL_MAX) throw new TailnetUrlError("tailnet_url_invalid");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new TailnetUrlError("tailnet_url_invalid");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TailnetUrlError("tailnet_url_invalid");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new TailnetUrlError("tailnet_url_invalid");
  }
  const host = hostOf(url);
  if (!isTailnetIp(host) && !TS_NET_HOST.test(host)) {
    throw new TailnetUrlError("tailnet_address");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

function hostOf(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

export type LookupAll = (host: string) => Promise<{ address: string }[]>;

const defaultLookup: LookupAll = (host) => lookup(host, { all: true, verbatim: true });

/**
 * Pełne sprawdzenie przed zapisem i przed każdym połączeniem: składnia + rozwiązanie nazwy.
 * Zwraca znormalizowany adres. `lookupImpl` podmieniany w testach (bez DNS).
 */
export async function assertTailnetUrl(
  raw: string,
  lookupImpl: LookupAll = defaultLookup,
): Promise<string> {
  const normalized = normalizeTailnetUrl(raw);
  const host = hostOf(new URL(normalized));
  if (isIP(host)) return normalized;
  let addresses: { address: string }[];
  try {
    addresses = await lookupImpl(host);
  } catch {
    throw new TailnetUrlError("tailnet_address");
  }
  if (addresses.length === 0 || !addresses.every((a) => isTailnetIp(a.address))) {
    throw new TailnetUrlError("tailnet_address");
  }
  return normalized;
}
