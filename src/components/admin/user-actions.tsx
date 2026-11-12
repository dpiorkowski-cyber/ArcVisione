"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import type { AccountStatus } from "@/lib/auth/account";
import type { AdminUserAction } from "@/lib/auth/admin";

const actionsFor: Record<AccountStatus, AdminUserAction[]> = {
  PENDING: ["approve", "reject", "block"],
  ACTIVE: ["block"],
  REJECTED: ["approve"],
  BLOCKED: ["unblock"],
};

interface Props {
  userId: string;
  status: AccountStatus;
  /** Własne konto i konta adminów: tylko link resetu hasła. */
  editable: boolean;
}

export function UserActions({ userId, status, editable }: Props) {
  const t = useTranslations("AdminUsers");
  const locale = useLocale();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [resetLink, setResetLink] = useState<string | null>(null);

  async function run(action: AdminUserAction) {
    setPending(true);
    setError(false);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) setError(true);
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  async function makeResetLink() {
    setPending(true);
    setError(false);
    try {
      const res = await fetch(`/api/admin/users/${userId}/reset-link`, { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      const { token } = (await res.json()) as { token: string };
      const url = new URL(`/${locale}/reset-password`, window.location.origin);
      url.searchParams.set("token", token);
      setResetLink(url.toString());
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {editable &&
          actionsFor[status].map((action) => (
            <Button
              key={action}
              size="sm"
              variant={action === "approve" || action === "unblock" ? "default" : "outline"}
              disabled={pending}
              onClick={() => run(action)}
            >
              {t(`actionLabels.${action}`)}
            </Button>
          ))}
        <Button size="sm" variant="ghost" disabled={pending} onClick={makeResetLink}>
          {t("resetLink")}
        </Button>
      </div>
      {resetLink && (
        <div className="flex flex-col gap-1">
          <Input readOnly value={resetLink} onFocus={(e) => e.currentTarget.select()} />
          <p className="text-xs text-muted-foreground">{t("resetLinkHint")}</p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {t("error")}
        </p>
      )}
    </div>
  );
}
