"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { CardRating } from "@/lib/cards/rating";
import type { ContextUsageView, SessionProviderView } from "@/lib/sessions/types";
import type { ProviderOption } from "./start-form";

// Fallback (Faza 5): po błędzie modelu (Lemonade offline, timeout, usunięte połączenie)
// kreator proponuje przełączenie trwającej sesji na inny model. Sesja NSFW tylko na lokalny.

export interface ProviderSwitchResult {
  provider: SessionProviderView;
  context: ContextUsageView;
  rating: CardRating;
  requestedRating: CardRating;
  maxRating: CardRating;
}

const LOCAL_REF = "local";

export function ProviderSwitch({
  sessionId,
  current,
  options,
  nsfwSession,
  onSwitched,
}: {
  sessionId: string;
  current: SessionProviderView;
  options: ProviderOption[];
  nsfwSession: boolean;
  onSwitched: (result: ProviderSwitchResult) => void;
}) {
  const t = useTranslations("Session");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const currentId = current.kind === "public" ? current.id : null;
  const targets: { ref: string; label: string }[] = [];
  if (current.kind !== "local") targets.push({ ref: LOCAL_REF, label: t("switchLocal") });
  // Sesja NSFW: tylko modele lokalne (Lemonade, serwer w tailnecie).
  for (const o of options) {
    if (o.id !== currentId && (!nsfwSession || o.localLike)) {
      targets.push({ ref: o.id, label: `${o.label} (${o.model})` });
    }
  }
  if (targets.length === 0) return null;

  async function switchTo(ref: string) {
    setPending(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/provider`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerRef: ref }),
      });
      if (!res.ok) {
        setFailed(true);
        return;
      }
      onSwitched((await res.json()) as ProviderSwitchResult);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-amber-500/50 px-3 py-2 text-sm">
      <span>{t("switchPrompt")}</span>
      {targets.map((target) => (
        <Button
          key={target.ref}
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => void switchTo(target.ref)}
        >
          {target.label}
        </Button>
      ))}
      {failed && <span className="text-destructive">{t("switchFailed")}</span>}
    </div>
  );
}
