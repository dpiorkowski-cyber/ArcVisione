import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { env } from "@/lib/env";

// Anonimowy identyfikator gościa w podpisanym cookie (HMAC-SHA256).
// Format wartości: `<uuid>.<podpis base64url>`.

export const GUEST_COOKIE = "av_guest";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function signature(id: string, secret: string): string {
  return createHmac("sha256", secret).update(`guest_id:${id}`).digest("base64url");
}

export function signGuestId(id: string, secret: string): string {
  return `${id}.${signature(id, secret)}`;
}

/** Zwraca guest_id, jeśli podpis jest poprawny; w przeciwnym razie null. */
export function verifyGuestCookie(value: string | undefined, secret: string): string | null {
  if (!value) return null;
  const dot = value.indexOf(".");
  if (dot === -1) return null;
  const id = value.slice(0, dot);
  if (!UUID.test(id)) return null;
  const given = Buffer.from(value.slice(dot + 1));
  const expected = Buffer.from(signature(id, secret));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return id;
}

/** HTTPS przez `tailscale serve` (x-forwarded-proto), HTTP w LAN. */
export function isSecureRequest(h: Headers): boolean {
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto) return proto === "https";
  return h.get("origin")?.startsWith("https://") ?? false;
}

export async function readGuestId(): Promise<string | null> {
  const store = await cookies();
  return verifyGuestCookie(store.get(GUEST_COOKIE)?.value, env().BETTER_AUTH_SECRET);
}

/** Odczytuje guest_id albo tworzy nowy i ustawia cookie (tylko w route handlerach / akcjach). */
export async function ensureGuestId(): Promise<string> {
  const existing = await readGuestId();
  if (existing) return existing;

  const id = randomUUID();
  const store = await cookies();
  store.set(GUEST_COOKIE, signGuestId(id, env().BETTER_AUTH_SECRET), {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(await headers()),
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
  return id;
}
