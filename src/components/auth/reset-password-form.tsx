"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/account";

export function ResetPasswordForm() {
  const t = useTranslations("ResetPassword");
  const token = useSearchParams().get("token") ?? "";
  const ids = useId();
  const [password, setPassword] = useState("");
  const [state, setState] = useState<"idle" | "pending" | "done" | "error">("idle");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (state === "pending" || password.length < PASSWORD_MIN) return;
    setState("pending");
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: password }),
      });
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  if (!token) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t("missingToken")}
      </p>
    );
  }

  if (state === "done") {
    return (
      <div className="flex flex-col gap-3" role="status">
        <p>{t("done")}</p>
        <Link href="/login" className="text-sm underline">
          {t("goToLogin")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-password`}>{t("newPassword")}</Label>
        <Input
          id={`${ids}-password`}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          required
        />
        <p className="text-xs text-muted-foreground">{t("hint", { min: PASSWORD_MIN })}</p>
      </div>
      {state === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      )}
      <Button type="submit" disabled={state === "pending"} className="self-start">
        {t("submit")}
      </Button>
    </form>
  );
}
