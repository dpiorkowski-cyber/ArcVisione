"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";

/** „Zrób własną wersję” (M4): prywatna kopia karty, potem przejście do niej. */
export function ForkButton({ cardId }: { cardId: string }) {
  const t = useTranslations("CardPage");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function fork() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/cards/${cardId}/fork`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        id?: string;
        lorebook?: "copied" | "skipped" | null;
        error?: string;
      };
      if (!res.ok || !body.id) {
        setError(body.error === "rate_limited" ? t("forkRateLimited") : t("forkError"));
        return;
      }
      router.push(
        body.lorebook === "skipped" ? `/cards/${body.id}?fork=nolore` : `/cards/${body.id}`,
      );
    } catch {
      setError(t("forkError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="secondary" disabled={busy} onClick={() => void fork()}>
        {busy ? t("forking") : t("fork")}
      </Button>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
