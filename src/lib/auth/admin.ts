import { z } from "zod";
import { db } from "@/lib/db";
import type { AccountStatus } from "./account";
import { attachGuestCards } from "./guest-cards";

// Panel admina (/admin/users): akceptacja, odrzucenie, blokada kont.
// Autoryzację (rola ADMIN) sprawdza wywołujący endpoint / strona.

export const adminUserActionSchema = z.enum(["approve", "reject", "block", "unblock"]);
export type AdminUserAction = z.infer<typeof adminUserActionSchema>;

/** Dozwolone przejścia statusu: akcja -> (status wyjściowy -> docelowy). */
const transitions: Record<AdminUserAction, { from: AccountStatus[]; to: AccountStatus }> = {
  approve: { from: ["PENDING", "REJECTED"], to: "ACTIVE" },
  reject: { from: ["PENDING"], to: "REJECTED" },
  block: { from: ["ACTIVE", "PENDING"], to: "BLOCKED" },
  unblock: { from: ["BLOCKED"], to: "ACTIVE" },
};

export function nextStatus(action: AdminUserAction, current: string): AccountStatus | null {
  const rule = transitions[action];
  return (rule.from as string[]).includes(current) ? rule.to : null;
}

export interface AdminUserRow {
  id: string;
  username: string;
  email: string;
  role: string;
  status: string;
  createdAt: Date;
}

/** Lista kont: oczekujące na górze, potem od najnowszych. */
export async function listUsersForAdmin(): Promise<AdminUserRow[]> {
  const users = await db.user.findMany({
    select: { id: true, username: true, email: true, role: true, status: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return users.sort((a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING"));
}

export type ChangeStatusResult =
  | { ok: true; status: AccountStatus }
  | { ok: false; error: "not_found" | "self" | "admin_target" | "invalid_transition" };

/**
 * Zmienia status konta. Admin nie zmienia własnego konta ani innych adminów.
 * Konto, które przestaje być ACTIVE, traci wszystkie sesje (natychmiastowe wylogowanie).
 */
export async function changeUserStatus(
  actorId: string,
  targetId: string,
  action: AdminUserAction,
): Promise<ChangeStatusResult> {
  if (actorId === targetId) return { ok: false, error: "self" };
  const target = await db.user.findUnique({
    where: { id: targetId },
    select: { role: true, status: true },
  });
  if (!target) return { ok: false, error: "not_found" };
  if (target.role === "ADMIN") return { ok: false, error: "admin_target" };
  const status = nextStatus(action, target.status);
  if (!status) return { ok: false, error: "invalid_transition" };

  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: targetId }, data: { status } });
    if (status !== "ACTIVE") await tx.session.deleteMany({ where: { userId: targetId } });
    // Po akceptacji karty gościa z przeglądarki rejestracji przechodzą na konto.
    else await attachGuestCards(tx, targetId);
  });
  return { ok: true, status };
}
