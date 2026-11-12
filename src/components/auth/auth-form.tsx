"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link, useRouter } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_MAX,
  USERNAME_MIN,
  loginSchema,
  registerSchema,
} from "@/lib/auth/account";

// Formularz logowania / rejestracji. Woła endpointy Better Auth (/api/auth/*).

const KNOWN_ERRORS = [
  "ACCOUNT_PENDING",
  "ACCOUNT_REJECTED",
  "ACCOUNT_BLOCKED",
  "INVALID_EMAIL_OR_PASSWORD",
  "USER_ALREADY_EXISTS",
  "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
  "USERNAME_TAKEN",
  "INVALID_USERNAME",
  "TOO_MANY_REQUESTS",
] as const;
type KnownError = (typeof KNOWN_ERRORS)[number] | "invalid_input" | "generic";

function toError(code: unknown, status: number): KnownError {
  if (status === 429) return "TOO_MANY_REQUESTS";
  return KNOWN_ERRORS.find((k) => k === code) ?? "generic";
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const t = useTranslations("Auth");
  const router = useRouter();
  const ids = useId();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<KnownError | null>(null);
  const [registered, setRegistered] = useState<"pending" | "active" | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    const parsed =
      mode === "login"
        ? loginSchema.safeParse({ email, password })
        : registerSchema.safeParse({ username, email, password });
    if (!parsed.success) {
      setError("invalid_input");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const path = mode === "login" ? "sign-in/email" : "sign-up/email";
      // Better Auth wymaga pola `name`; u nas to zawsze nazwa użytkownika.
      const body =
        "username" in parsed.data ? { ...parsed.data, name: parsed.data.username } : parsed.data;
      const res = await fetch(`/api/auth/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as {
        code?: string;
        user?: { status?: string; locale?: string };
      };
      if (!res.ok) {
        setError(toError(data.code, res.status));
        setPending(false);
        return;
      }
      if (mode === "register") {
        setRegistered(data.user?.status === "ACTIVE" ? "active" : "pending");
        setPending(false);
        return;
      }
      // Język UI z ustawień konta.
      const locale = routing.locales.find((l) => l === data.user?.locale);
      router.push("/", locale ? { locale } : undefined);
      router.refresh();
    } catch {
      setError("generic");
      setPending(false);
    }
  }

  if (registered) {
    return (
      <div className="flex flex-col gap-3" role="status">
        <p>{t(registered === "active" ? "registeredAdmin" : "registeredPending")}</p>
        <Link href="/login" className="text-sm underline">
          {t("goToLogin")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {mode === "register" && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-username`}>{t("username")}</Label>
          <Input
            id={`${ids}-username`}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            minLength={USERNAME_MIN}
            maxLength={USERNAME_MAX}
            required
          />
          <p className="text-xs text-muted-foreground">
            {t("usernameHint", { min: USERNAME_MIN, max: USERNAME_MAX })}
          </p>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-email`}>{t("email")}</Label>
        <Input
          id={`${ids}-email`}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-password`}>{t("password")}</Label>
        <Input
          id={`${ids}-password`}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          minLength={mode === "register" ? PASSWORD_MIN : 1}
          maxLength={PASSWORD_MAX}
          required
        />
        {mode === "register" && (
          <p className="text-xs text-muted-foreground">
            {t("passwordHint", { min: PASSWORD_MIN })}
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${error}`)}
        </p>
      )}

      <Button type="submit" disabled={pending} className="self-start">
        {pending ? t("submitting") : t(mode === "login" ? "loginSubmit" : "registerSubmit")}
      </Button>

      <p className="text-sm text-muted-foreground">
        {mode === "login" ? t("noAccount") : t("haveAccount")}{" "}
        <Link href={mode === "login" ? "/register" : "/login"} className="underline">
          {mode === "login" ? t("registerLink") : t("loginLink")}
        </Link>
      </p>
    </form>
  );
}
