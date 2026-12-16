"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { UserPersona } from "@/lib/cards/schema";

type State = "idle" | "saving" | "saved" | "error" | "limit";

/**
 * „Zapisz w Moich personach” (POST /api/personas). Gość widzi zachętę do zalogowania.
 * Każde kliknięcie tworzy nową personę - po zmianie tekstu przycisk wraca do stanu wyjściowego.
 */
export function SavePersonaButton({
  persona,
  cardId,
  signedIn,
}: {
  persona: UserPersona;
  /** Karta, do której persona pasuje (serwer sprawdza widoczność). */
  cardId?: string | null;
  signedIn: boolean;
}) {
  const t = useTranslations("Persona");
  const [state, setState] = useState<State>("idle");
  const [savedFor, setSavedFor] = useState<string | null>(null);
  const key = `${persona.name}\n${persona.description}`;
  const current: State = state === "saved" && savedFor !== key ? "idle" : state;

  if (!signedIn) {
    return <p className="text-xs text-muted-foreground">{t("guestHint")}</p>;
  }

  async function save() {
    setState("saving");
    try {
      const res = await fetch("/api/personas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...persona, ...(cardId ? { cardId } : {}) }),
      });
      if (res.status === 404 && cardId) {
        // Karta niewidoczna (np. zmieniona na prywatną) - persona i tak się zapisze, bez linku.
        const retry = await fetch("/api/personas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(persona),
        });
        if (!retry.ok) throw new Error(String(retry.status));
      } else if (res.status === 429) {
        setState("limit");
        return;
      } else if (!res.ok) {
        throw new Error(String(res.status));
      }
      setSavedFor(key);
      setState("saved");
    } catch {
      setState("error");
    }
  }

  const ready = persona.name.trim() && persona.description.trim();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={!ready || current === "saving" || current === "saved"}
        onClick={() => void save()}
      >
        {current === "saving" ? t("saving") : t("save")}
      </Button>
      {current === "saved" && (
        <span role="status" className="text-xs text-muted-foreground">
          {t("saved")}{" "}
          <Link href="/me/personas" className="underline underline-offset-4">
            {t("myPersonas")}
          </Link>
        </span>
      )}
      {(current === "error" || current === "limit") && (
        <span role="alert" className="text-xs text-destructive">
          {t(current === "limit" ? "errors.limit" : "errors.generic")}
        </span>
      )}
    </div>
  );
}
