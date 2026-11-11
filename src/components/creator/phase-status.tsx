"use client";

import { useTranslations } from "next-intl";
import type { PhaseState, PhaseStatus } from "@/lib/cards/schema";
import { cn } from "@/lib/utils";

const STATE_STYLES: Record<PhaseState, string> = {
  ok: "border-emerald-500/40 bg-emerald-500/10",
  draft: "border-amber-500/40 bg-amber-500/10",
  todo: "border-border text-muted-foreground",
  skipped: "border-border text-muted-foreground line-through",
  other: "border-border",
};

/** Pasek faz pełnego kreatora z linii `Status:` ostatniej odpowiedzi modelu. */
export function PhaseStatusBar({ status }: { status: PhaseStatus | null }) {
  const t = useTranslations("Card");
  if (!status || status.items.length === 0) return null;

  return (
    <ol aria-label={t("phases")} className="flex flex-wrap gap-1.5">
      {status.items.map((item, i) => (
        <li
          key={`${i}-${item.label}`}
          title={t(`phaseState.${item.state}`)}
          className={cn("rounded-md border px-2 py-0.5 text-xs", STATE_STYLES[item.state])}
        >
          {item.label}
        </li>
      ))}
    </ol>
  );
}
