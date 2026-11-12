import { beforeAll, describe, expect, it } from "vitest";
import { initialAccount, loginBlockCode, registerSchema } from "@/lib/auth/account";
import { createIsolatedDatabase } from "./setup/isolated-db";

// Rejestracja i logowanie przez prawdziwe endpointy Better Auth na pustej bazie.

createIsolatedDatabase("auth");

const ORIGIN = "http://localhost:3000";

type AuthModule = typeof import("@/lib/auth/server");
type DbModule = typeof import("@/lib/db");
let handleAuthRequest: AuthModule["handleAuthRequest"];
let db: DbModule["db"];

beforeAll(async () => {
  ({ handleAuthRequest } = await import("@/lib/auth/server"));
  ({ db } = await import("@/lib/db"));
});

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const request = new Request(`${ORIGIN}/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });
  return handleAuthRequest(request);
}

const register = (username: string, email: string, password = "password123") =>
  post("/sign-up/email", { name: username, username, email, password });
const login = (email: string, password = "password123") =>
  post("/sign-in/email", { email, password });

describe("konto: reguły", () => {
  it("pierwsze konto = ADMIN + ACTIVE, kolejne USER + PENDING", () => {
    expect(initialAccount(0)).toEqual({ role: "ADMIN", status: "ACTIVE" });
    expect(initialAccount(3)).toEqual({ role: "USER", status: "PENDING" });
  });

  it("logowanie tylko dla ACTIVE", () => {
    expect(loginBlockCode("ACTIVE")).toBeNull();
    expect(loginBlockCode("PENDING")).toBe("ACCOUNT_PENDING");
    expect(loginBlockCode("REJECTED")).toBe("ACCOUNT_REJECTED");
    expect(loginBlockCode("BLOCKED")).toBe("ACCOUNT_BLOCKED");
    expect(loginBlockCode("???")).toBe("ACCOUNT_BLOCKED");
  });

  it("walidacja formularza rejestracji", () => {
    expect(
      registerSchema.safeParse({ username: "ab", email: "a@b.pl", password: "x" }).success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({ username: "Zażółć_1", email: "a@b.pl", password: "password1" })
        .success,
    ).toBe(true);
    expect(
      registerSchema.safeParse({ username: "a b<c>", email: "a@b.pl", password: "password1" })
        .success,
    ).toBe(false);
  });
});

describe("Better Auth: rejestracja i logowanie", () => {
  it("pierwsze konto zostaje adminem i może się zalogować", async () => {
    const res = await register("admin", "admin@test.local");
    expect(res.status).toBe(200);
    const user = await db.user.findUniqueOrThrow({ where: { email: "admin@test.local" } });
    expect(user).toMatchObject({ role: "ADMIN", status: "ACTIVE", name: "admin" });

    const signIn = await login("admin@test.local");
    expect(signIn.status).toBe(200);
    expect(signIn.headers.get("set-cookie")).toMatch(/av\.session_token=/);
    // Żądanie HTTP (LAN): bez flagi Secure.
    expect(signIn.headers.get("set-cookie")).not.toMatch(/Secure/i);
  });

  it("drugie konto czeka na akceptację i nie może się zalogować", async () => {
    expect((await register("alice", "alice@test.local")).status).toBe(200);
    const user = await db.user.findUniqueOrThrow({ where: { email: "alice@test.local" } });
    expect(user).toMatchObject({ role: "USER", status: "PENDING" });

    const signIn = await login("alice@test.local");
    expect(signIn.status).toBe(403);
    expect(await signIn.json()).toMatchObject({ code: "ACCOUNT_PENDING" });
    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
  });

  it("po akceptacji logowanie działa; zablokowane konto znowu nie", async () => {
    await db.user.update({ where: { email: "alice@test.local" }, data: { status: "ACTIVE" } });
    expect((await login("alice@test.local")).status).toBe(200);
    await db.user.update({ where: { email: "alice@test.local" }, data: { status: "BLOCKED" } });
    const blocked = await login("alice@test.local");
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ code: "ACCOUNT_BLOCKED" });
  });

  it("klient nie ustawi sobie roli ani statusu", async () => {
    const res = await post("/sign-up/email", {
      name: "mallory",
      username: "mallory",
      email: "mallory@test.local",
      password: "password123",
      role: "ADMIN",
      status: "ACTIVE",
    });
    // Pola z input: false są ignorowane albo odrzucane - nigdy przyjęte.
    const user = await db.user.findUnique({ where: { email: "mallory@test.local" } });
    if (res.status === 200) expect(user).toMatchObject({ role: "USER", status: "PENDING" });
    else expect(user).toBeNull();
  });

  it("zajęta nazwa użytkownika i niepoprawna nazwa", async () => {
    const taken = await register("alice", "alice2@test.local");
    expect(taken.status).toBe(422);
    expect(await taken.json()).toMatchObject({ code: "USERNAME_TAKEN" });
    const invalid = await register("a b", "ab@test.local");
    expect(invalid.status).toBe(400);
  });

  it("obcy Origin jest odrzucany", async () => {
    const res = await register("eve", "eve@test.local").then(() =>
      post(
        "/sign-up/email",
        { name: "eve2", username: "eve2", email: "eve2@test.local", password: "password123" },
        { origin: "http://evil.example" },
      ),
    );
    expect(res.status).toBe(403);
  });

  it("HTTPS (tailscale serve): ciasteczko z flagą Secure", async () => {
    const res = await post(
      "/sign-in/email",
      { email: "admin@test.local", password: "password123" },
      { "x-forwarded-proto": "https" },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/__Secure-av\.session_token=.*Secure/i);
  });
});

describe("panel admina: statusy kont i reset hasła", () => {
  it("przejścia statusów", async () => {
    const { nextStatus } = await import("@/lib/auth/admin");
    expect(nextStatus("approve", "PENDING")).toBe("ACTIVE");
    expect(nextStatus("reject", "PENDING")).toBe("REJECTED");
    expect(nextStatus("reject", "ACTIVE")).toBeNull();
    expect(nextStatus("unblock", "BLOCKED")).toBe("ACTIVE");
    expect(nextStatus("approve", "BLOCKED")).toBeNull();
  });

  it("akceptacja, blokada (z wylogowaniem), bez zmian własnego konta i adminów", async () => {
    const { changeUserStatus } = await import("@/lib/auth/admin");
    const admin = await db.user.findUniqueOrThrow({ where: { email: "admin@test.local" } });
    expect((await register("carol", "carol@test.local")).status).toBe(200);
    const carol = await db.user.findUniqueOrThrow({ where: { email: "carol@test.local" } });

    expect(await changeUserStatus(admin.id, carol.id, "approve")).toEqual({
      ok: true,
      status: "ACTIVE",
    });
    expect((await login("carol@test.local")).status).toBe(200);
    expect(await db.session.count({ where: { userId: carol.id } })).toBe(1);

    expect(await changeUserStatus(admin.id, carol.id, "block")).toMatchObject({ ok: true });
    expect(await db.session.count({ where: { userId: carol.id } })).toBe(0);

    expect(await changeUserStatus(admin.id, admin.id, "block")).toEqual({
      ok: false,
      error: "self",
    });
    expect(await changeUserStatus(carol.id, admin.id, "block")).toEqual({
      ok: false,
      error: "admin_target",
    });
    expect(await changeUserStatus(admin.id, "missing", "approve")).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  it("link resetu: nowe hasło działa, token jednorazowy, stare sesje wylogowane", async () => {
    const { createPasswordResetToken } = await import("@/lib/auth/server");
    const { changeUserStatus } = await import("@/lib/auth/admin");
    const admin = await db.user.findUniqueOrThrow({ where: { email: "admin@test.local" } });
    const carol = await db.user.findUniqueOrThrow({ where: { email: "carol@test.local" } });
    await changeUserStatus(admin.id, carol.id, "unblock");
    expect((await login("carol@test.local")).status).toBe(200);

    const token = await createPasswordResetToken(carol.id);
    const reset = await post("/reset-password", { token, newPassword: "new-password-1" });
    expect(reset.status).toBe(200);
    expect(await db.session.count({ where: { userId: carol.id } })).toBe(0);

    expect((await login("carol@test.local")).status).toBe(401);
    expect((await login("carol@test.local", "new-password-1")).status).toBe(200);

    const again = await post("/reset-password", { token, newPassword: "other-password-2" });
    expect(again.status).toBe(400);
  });
});

describe("ustawienia konta", () => {
  it("+18 wymaga potwierdzenia pełnoletności, NSFW wymaga +18; wyłączenie zawsze możliwe", async () => {
    const { updateSettings, settingsUpdateSchema } = await import("@/lib/auth/settings");
    const admin = await db.user.findUniqueOrThrow({ where: { email: "admin@test.local" } });

    expect(await updateSettings(admin.id, { showAdult: true })).toEqual({
      ok: false,
      error: "adult_confirmation_required",
    });
    expect(await updateSettings(admin.id, { showNsfw: true })).toEqual({
      ok: false,
      error: "adult_required",
    });
    const before = await db.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(before).toMatchObject({ showAdult: false, showNsfw: false });

    const now = new Date("2026-11-12T10:00:00Z");
    expect(await updateSettings(admin.id, { showAdult: true, confirmAdult: true }, now)).toEqual({
      ok: true,
      locale: "pl",
      showAdult: true,
      showNsfw: false,
    });
    const after = await db.user.findUniqueOrThrow({ where: { id: admin.id } });
    expect(after.adultConfirmedAt).toEqual(now);

    // Tak wysyła formularz: stan obu przełączników, bez ponownego potwierdzenia wieku,
    // gdy +18 jest już włączone. Data potwierdzenia zostaje ta sama.
    const later = new Date("2026-11-13T10:00:00Z");
    expect(
      await updateSettings(admin.id, { locale: "pl", showAdult: true, showNsfw: true }, later),
    ).toEqual({
      ok: true,
      locale: "pl",
      showAdult: true,
      showNsfw: true,
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).adultConfirmedAt).toEqual(
      now,
    );

    // Wyłączenie +18 wyłącza też NSFW.
    expect(await updateSettings(admin.id, { showAdult: false, locale: "en" })).toEqual({
      ok: true,
      locale: "en",
      showAdult: false,
      showNsfw: false,
    });

    expect(settingsUpdateSchema.safeParse({ role: "ADMIN" }).success).toBe(false);
    expect(settingsUpdateSchema.safeParse({ locale: "de" }).success).toBe(false);
  });
});

describe("przepięcie kart gościa na konto po akceptacji", () => {
  const SECRET = "test-secret-0123456789";

  async function guestCard(guestId: string, name: string) {
    return db.card.create({
      data: {
        guestId,
        guestEditUntil: new Date(Date.now() + 3_600_000),
        visibility: "PUBLIC",
        name,
        searchName: name.toLowerCase(),
        description: "d",
        firstMessage: "f",
      },
    });
  }

  it("cookie gościa z poprawnym podpisem jest rozpoznawane, sfałszowane nie", async () => {
    const { guestIdFromCookieHeader } = await import("@/lib/auth/guest-cards");
    const { signGuestId, GUEST_COOKIE } = await import("@/lib/guest");
    const id = "11111111-2222-4333-8444-555555555555";
    const header = `foo=bar; ${GUEST_COOKIE}=${encodeURIComponent(signGuestId(id, SECRET))}`;
    expect(guestIdFromCookieHeader(header, SECRET)).toBe(id);
    expect(guestIdFromCookieHeader(`${GUEST_COOKIE}=${id}.forged`, SECRET)).toBeNull();
    expect(guestIdFromCookieHeader(null, SECRET)).toBeNull();
  });

  it("karty i sesje z przeglądarki rejestracji przechodzą na konto dopiero po akceptacji", async () => {
    const { signGuestId, GUEST_COOKIE } = await import("@/lib/guest");
    const { changeUserStatus } = await import("@/lib/auth/admin");
    const guestId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const otherGuest = "aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff";
    const mine = await guestCard(guestId, "Mine");
    const foreign = await guestCard(otherGuest, "Foreign");
    const session = await db.creatorSession.create({
      data: {
        guestId,
        recipeKey: "quick",
        recipeVersion: "1",
        params: "{}",
        providerRef: "local",
        messages: "[]",
        status: "ACTIVE",
      },
    });

    const res = await post(
      "/sign-up/email",
      { name: "dave", username: "dave", email: "dave@test.local", password: "password123" },
      { cookie: `${GUEST_COOKIE}=${encodeURIComponent(signGuestId(guestId, SECRET))}` },
    );
    expect(res.status).toBe(200);
    const dave = await db.user.findUniqueOrThrow({ where: { email: "dave@test.local" } });
    expect(dave.pendingGuestId).toBe(guestId);
    expect(JSON.stringify(await res.json())).not.toContain("pendingGuestId");

    // PENDING: karty jeszcze przy gościu.
    expect((await db.card.findUniqueOrThrow({ where: { id: mine.id } })).ownerId).toBeNull();

    const admin = await db.user.findUniqueOrThrow({ where: { email: "admin@test.local" } });
    await changeUserStatus(admin.id, dave.id, "approve");

    const moved = await db.card.findUniqueOrThrow({ where: { id: mine.id } });
    expect(moved).toMatchObject({ ownerId: dave.id, guestId: null, guestEditUntil: null });
    expect(await db.card.findUniqueOrThrow({ where: { id: foreign.id } })).toMatchObject({
      ownerId: null,
      guestId: otherGuest,
    });
    expect(await db.creatorSession.findUniqueOrThrow({ where: { id: session.id } })).toMatchObject({
      userId: dave.id,
      guestId: null,
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: dave.id } })).pendingGuestId).toBeNull();
  });
});
