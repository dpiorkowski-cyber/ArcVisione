import { z } from "zod";

// Model konta (ARCHITECTURE.md 5.6). Wartości wyliczeniowe jako String w bazie, zod tutaj.
// Bez importów serwerowych: używane też w komponentach klienckich (formularze).

export const roleSchema = z.enum(["USER", "ADMIN"]);
export type Role = z.infer<typeof roleSchema>;

export const accountStatusSchema = z.enum(["PENDING", "ACTIVE", "REJECTED", "BLOCKED"]);
export type AccountStatus = z.infer<typeof accountStatusSchema>;

export const localeSchema = z.enum(["pl", "en"]);

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export const usernameSchema = z
  .string()
  .trim()
  .min(USERNAME_MIN)
  .max(USERNAME_MAX)
  .regex(/^[\p{L}\p{N}_.-]+$/u);

export const registerSchema = z.object({
  username: usernameSchema,
  email: z.email().max(254),
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
});

export const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(PASSWORD_MAX),
});

/** Pierwsze konto w bazie = ADMIN + ACTIVE, kolejne USER + PENDING (do akceptacji admina). */
export function initialAccount(existingUsers: number): { role: Role; status: AccountStatus } {
  return existingUsers === 0
    ? { role: "ADMIN", status: "ACTIVE" }
    : { role: "USER", status: "PENDING" };
}

/** Kody błędów logowania widoczne w UI (tłumaczone w słownikach `Auth.errors`). */
export const loginBlockCodes = {
  PENDING: "ACCOUNT_PENDING",
  REJECTED: "ACCOUNT_REJECTED",
  BLOCKED: "ACCOUNT_BLOCKED",
} as const satisfies Record<Exclude<AccountStatus, "ACTIVE">, string>;

/** Kod blokady logowania albo null, gdy konto może się zalogować. */
export function loginBlockCode(status: string): string | null {
  const parsed = accountStatusSchema.safeParse(status);
  if (!parsed.success) return loginBlockCodes.BLOCKED;
  return parsed.data === "ACTIVE" ? null : loginBlockCodes[parsed.data];
}
