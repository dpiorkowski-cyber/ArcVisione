import { randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { isSecureRequest } from "@/lib/guest";
import { rejectForeignOrigin } from "@/lib/http/responses";
import { attachGuestCards, guestIdFromCookieHeader } from "./guest-cards";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  initialAccount,
  loginBlockCode,
  usernameSchema,
} from "./account";

// Better Auth (email + hasło). Konta do akceptacji admina, pierwsze konto = ADMIN.
// Flaga `secure` ciasteczek zależy od protokołu żądania (HTTPS przez tailscale serve,
// HTTP w LAN), a Better Auth ustala ją raz na instancję - stąd dwie instancje.

export const RESET_TOKEN_TTL_SECONDS = 60 * 60 * 24;

const LOOPBACK_ORIGINS = ["http://localhost:*", "http://127.0.0.1:*", "http://[::1]:*"];

function hostsFromOrigins(origins: readonly string[]): string[] {
  const hosts = origins.flatMap((origin) => {
    try {
      return [new URL(origin).host];
    } catch {
      return [];
    }
  });
  return [...hosts, "localhost:*", "127.0.0.1:*", "[::1]:*"];
}

function createAuth(secure: boolean) {
  const config = env();
  return betterAuth({
    appName: "ArcVisione",
    secret: config.BETTER_AUTH_SECRET,
    basePath: "/api/auth",
    baseURL: {
      allowedHosts: hostsFromOrigins(config.APP_ORIGINS),
      fallback: config.APP_ORIGINS[0] ?? "http://localhost:3000",
      protocol: secure ? "https" : "http",
    },
    trustedOrigins: [...config.APP_ORIGINS, ...LOOPBACK_ORIGINS],
    database: prismaAdapter(db, { provider: "sqlite" }),
    advanced: {
      cookiePrefix: "av",
      useSecureCookies: secure,
    },
    emailAndPassword: {
      enabled: true,
      // Konto PENDING nie może mieć sesji; pierwsze konto loguje się zaraz po rejestracji.
      autoSignIn: false,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      // Reset hasła przez link wygenerowany przez admina (bez wysyłki maili w etapie LAN).
      resetPasswordTokenExpiresIn: RESET_TOKEN_TTL_SECONDS,
      revokeSessionsOnPasswordReset: true,
    },
    user: {
      additionalFields: {
        username: { type: "string", required: true, input: true },
        role: { type: "string", required: false, input: false, defaultValue: "USER" },
        status: { type: "string", required: false, input: false, defaultValue: "PENDING" },
        showAdult: { type: "boolean", required: false, input: false, defaultValue: false },
        showNsfw: { type: "boolean", required: false, input: false, defaultValue: false },
        locale: { type: "string", required: false, input: false, defaultValue: "pl" },
        pendingGuestId: { type: "string", required: false, input: false, returned: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const username = usernameSchema.safeParse(user.username);
            if (!username.success) {
              throw new APIError("BAD_REQUEST", {
                message: "Invalid username",
                code: "INVALID_USERNAME",
              });
            }
            const taken = await db.user.findUnique({
              where: { username: username.data },
              select: { id: true },
            });
            if (taken) {
              throw new APIError("UNPROCESSABLE_ENTITY", {
                message: "Username taken",
                code: "USERNAME_TAKEN",
              });
            }
            const account = initialAccount(await db.user.count());
            // Karty gościa z tej przeglądarki przejdą na konto po akceptacji.
            const headers = ctx?.request?.headers ?? ctx?.headers;
            const pendingGuestId = guestIdFromCookieHeader(
              headers?.get("cookie") ?? null,
              config.BETTER_AUTH_SECRET,
            );
            return {
              data: {
                ...user,
                username: username.data,
                name: username.data,
                ...account,
                pendingGuestId,
              },
            };
          },
          // Pierwsze konto (admin) jest aktywne od razu: przepinamy karty gościa od razu.
          after: async (user) => {
            await db.$transaction((tx) => attachGuestCards(tx, user.id));
          },
        },
      },
      session: {
        create: {
          // Logowanie tylko dla kont ACTIVE (PENDING / REJECTED / BLOCKED dostają kod błędu).
          before: async (session) => {
            const user = await db.user.findUnique({
              where: { id: session.userId },
              select: { status: true },
            });
            const code = user ? loginBlockCode(user.status) : "ACCOUNT_BLOCKED";
            if (code) throw new APIError("FORBIDDEN", { message: code, code });
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { auth?: { http?: Auth; https?: Auth } };

/** Instancja Better Auth dopasowana do protokołu żądania. */
export function authFor(headers: Headers): Auth {
  const store = (globalForAuth.auth ??= {});
  if (isSecureRequest(headers)) return (store.https ??= createAuth(true));
  return (store.http ??= createAuth(false));
}

/**
 * Obsługa /api/auth/*. Origin sprawdzamy sami względem APP_ORIGINS dla każdego żądania
 * zmieniającego stan: Better Auth pomija tę kontrolę, gdy żądanie nie niesie ciasteczek.
 */
export async function handleAuthRequest(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const forbidden = rejectForeignOrigin(request);
    if (forbidden) return forbidden;
  }
  return authFor(request.headers).handler(request);
}

/** Token resetu hasła w formacie Better Auth (`reset-password:<token>` w tabeli Verification). */
export async function createPasswordResetToken(userId: string): Promise<string> {
  const ctx = await authFor(new Headers()).$context;
  const token = randomBytes(24).toString("base64url");
  await ctx.internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: userId,
    expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_SECONDS * 1000),
  });
  return token;
}
