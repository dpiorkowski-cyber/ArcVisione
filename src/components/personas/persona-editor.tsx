"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";
import { CopyButton } from "@/components/cards/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { hasPersona, PERSONA_LIMITS, type UserPersona } from "@/lib/cards/schema";
import { SavePersonaButton } from "./save-persona-button";

/**
 * Persona użytkownika w kreatorze: propozycja modelu (blok „User Persona”) do poprawienia,
 * skopiowania do SillyTavern i zapisania w „Moich personach”. Nie jest częścią eksportu karty.
 */
export function PersonaEditor({
  persona,
  pending,
  onChange,
  onAccept,
  signedIn,
  cardId,
  title,
  emptyHint,
  saveState,
}: {
  persona: UserPersona;
  pending: UserPersona | null;
  onChange: (persona: UserPersona) => void;
  onAccept: () => void;
  signedIn: boolean;
  cardId?: string | null;
  /** Nagłówek sekcji (h2 w trybie persony, h3 pod kartą). */
  title: React.ReactNode;
  emptyHint: string;
  saveState?: React.ReactNode;
}) {
  const t = useTranslations("Persona");
  const ids = useId();
  const copyText = `${persona.name}\n\n${persona.description}`.trim();

  return (
    <section aria-label={t("title")} className="flex flex-col gap-3">
      <header className="flex items-center justify-between gap-2">
        {title}
        {saveState}
      </header>
      {!hasPersona(persona) && !pending && (
        <p className="text-sm text-muted-foreground">{emptyHint}</p>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-name`}>{t("name")}</Label>
        <Input
          id={`${ids}-name`}
          value={persona.name}
          maxLength={PERSONA_LIMITS.name}
          onChange={(e) => onChange({ ...persona, name: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor={`${ids}-description`}>{t("description")}</Label>
          <CopyButton text={copyText} label={t("copy")} copiedLabel={t("copied")} />
        </div>
        <Textarea
          id={`${ids}-description`}
          value={persona.description}
          maxLength={PERSONA_LIMITS.description}
          rows={8}
          className="text-sm"
          onChange={(e) => onChange({ ...persona, description: e.target.value })}
        />
        <p className="text-xs text-muted-foreground">{t("hint")}</p>
      </div>
      {pending && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs">
          <span>{t("pending", { name: pending.name })}</span>
          <Button size="xs" variant="outline" onClick={onAccept}>
            {t("acceptPending")}
          </Button>
        </div>
      )}
      <SavePersonaButton persona={persona} cardId={cardId} signedIn={signedIn} />
    </section>
  );
}
