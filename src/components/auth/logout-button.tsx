"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { useRouter } from "@/i18n/navigation";

export function LogoutButton() {
  const t = useTranslations("Header");
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function logout() {
    setPending(true);
    try {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
    } finally {
      router.push("/");
      router.refresh();
      setPending(false);
    }
  }

  return (
    <button type="button" onClick={logout} disabled={pending} className="hover:underline">
      {t("logout")}
    </button>
  );
}
