"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { hasSections, replaceSection, sectionKey } from "@/lib/cards/description-sections";
import {
  emptySectionHeader,
  insertSection,
  sectionOutline,
  type ExpectedSection,
  type OutlineItem,
} from "@/lib/cards/expected-sections";
import type { PendingSection } from "@/lib/cards/section-merge";
import { estimateTokens } from "@/lib/llm/tokens";
import { cn } from "@/lib/utils";
import { ExpandableTextarea } from "./expandable-textarea";

type View = "sections" | "full";

/**
 * Pole jednej sekcji. Podział na sekcje obcina puste linie na końcu sekcji (idą do odstępu),
 * więc w trakcie pisania pole trzyma własny tekst - inaczej Enter na końcu sekcji (i w pustej
 * sekcji) nie dodawał nowej linii. Po wyjściu z pola znowu pokazuje tekst z Description.
 */
function SectionTextarea({
  label,
  value,
  className,
  onText,
}: {
  label: string;
  value: string;
  className?: string;
  onText: (text: string) => void;
}) {
  const [local, setLocal] = useState<string | null>(null);
  return (
    <Textarea
      aria-label={label}
      value={local ?? value}
      rows={3}
      className={className}
      onFocus={() => setLocal(value)}
      onBlur={() => setLocal(null)}
      onChange={(e) => {
        setLocal(e.target.value);
        onText(e.target.value);
      }}
    />
  );
}

/** Klucz okienka: ten sam dla pustej sekcji i dla niej po wpisaniu (bez utraty fokusu). */
function itemKeys(items: readonly OutlineItem[]): string[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const title = item.kind === "missing" ? item.expected.title : item.section.title;
    const base = title === null ? "intro" : `s:${sectionKey(title)}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}#${n}`;
  });
}

/**
 * Edytor Description: osobne zwijane okienka dla sekcji karty (`[Personality]` itd.) albo
 * całość w jednym polu. Wartość zawsze jako jeden tekst - sekcje to tylko widok.
 * `expected` (sekcje z układu recipe kreatora): brakujące sekcje są pokazane jako puste
 * okienka do wpisania, a wypełnione wyróżnione kolorem. Bez `expected` karta bez co
 * najmniej dwóch sekcji ma tylko widok całości.
 */
export function DescriptionEditor({
  id,
  value,
  onChange,
  maxLength,
  rows = 14,
  className,
  required,
  expected = [],
  pending = [],
  onResolvePending,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  rows?: number;
  className?: string;
  required?: boolean;
  expected?: readonly ExpectedSection[];
  /** Propozycje modelu dla sekcji poprawionych ręcznie (osobno przy każdej sekcji). */
  pending?: readonly PendingSection[];
  onResolvePending?: (key: string, action: "accept" | "reject") => void;
}) {
  const t = useTranslations("Card");
  const items = sectionOutline(value, expected);
  const pendingByKey = new Map(pending.map((p) => [p.key, p]));
  const itemKey = (item: OutlineItem) => {
    const title = item.kind === "missing" ? item.expected.title : item.section.title;
    return title === null ? "" : sectionKey(title);
  };
  const shownKeys = new Set(items.map(itemKey));
  // Propozycje dla sekcji, których nie ma w widoku (np. usuniętych przez użytkownika).
  const orphans = pending.filter((p) => !shownKeys.has(p.key));
  const sectioned =
    hasSections(value) || items.some((i) => i.kind === "missing") || pending.length > 0;
  const [view, setView] = useState<View>("sections");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const showSections = sectioned && view === "sections";
  const keys = itemKeys(items);

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const emit = (next: string) => {
    if (maxLength === undefined || next.length <= maxLength) onChange(next);
  };

  return (
    <div className="flex flex-col gap-2">
      {sectioned && (
        <div className="flex flex-wrap items-center gap-1">
          {(["sections", "full"] as const).map((v) => (
            <Button
              key={v}
              type="button"
              size="xs"
              variant={view === v ? "secondary" : "ghost"}
              aria-pressed={view === v}
              onClick={() => setView(v)}
            >
              {t(`descriptionView.${v}`)}
            </Button>
          ))}
          {showSections && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="ml-auto"
              onClick={() => setOpen(open.size === keys.length ? new Set() : new Set(keys))}
            >
              {open.size === keys.length ? t("collapseAll") : t("expandAll")}
            </Button>
          )}
        </div>
      )}

      {showSections ? (
        <ul id={id} className="flex flex-col gap-1.5" aria-label={t("description")}>
          {items.map((item, i) => {
            const key = keys[i]!;
            const isOpen = open.has(key);
            const missing = item.kind === "missing";
            const title = missing ? item.expected.title : (item.section.title ?? t("sectionIntro"));
            const filled = !missing && item.expected;
            const proposal = pendingByKey.get(itemKey(item));
            return (
              <li
                key={key}
                className={cn(
                  "rounded-lg border",
                  missing && "border-dashed bg-background",
                  filled && "border-[#007063]/50 bg-[#007063]/10",
                  !missing && !filled && "bg-panel",
                  proposal && "border-amber-500/60",
                )}
              >
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm"
                  aria-expanded={isOpen}
                  onClick={() => toggle(key)}
                >
                  {isOpen ? (
                    <ChevronDown className="size-4 shrink-0" aria-hidden />
                  ) : (
                    <ChevronRight className="size-4 shrink-0" aria-hidden />
                  )}
                  <span
                    className={cn(
                      "truncate font-medium",
                      missing && "font-normal text-muted-foreground",
                      filled && "text-[#007063] dark:text-[#4fb3a6]",
                    )}
                  >
                    {title}
                  </span>
                  {proposal && (
                    <span className="shrink-0 rounded bg-amber-500/15 px-1.5 text-xs text-amber-700 dark:text-amber-400">
                      {t("sectionPendingBadge")}
                    </span>
                  )}
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {missing
                      ? t("sectionEmpty")
                      : t("tokens", { count: estimateTokens(item.section.text) })}
                  </span>
                </button>
                {proposal && onResolvePending && (
                  <PendingProposal proposal={proposal} onResolve={onResolvePending} />
                )}
                {isOpen && (
                  <div className="px-2 pb-2">
                    <SectionTextarea
                      label={title}
                      value={missing ? emptySectionHeader(item.expected) : item.section.text}
                      className={cn("bg-background", className)}
                      onText={(text) => {
                        if (!missing) {
                          emit(replaceSection(value, item.index, text));
                          return;
                        }
                        // Sama linia nagłówka (nic nie wpisano) nie tworzy sekcji.
                        if (text.trim() === emptySectionHeader(item.expected).trim()) return;
                        if (!text.trim()) return;
                        emit(insertSection(value, text, item.before));
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
          {onResolvePending &&
            orphans.map((proposal) => (
              <li
                key={`pending:${proposal.key}`}
                className="rounded-lg border border-dashed border-amber-500/60"
              >
                <p className="px-2.5 pt-1.5 text-sm font-medium">
                  {proposal.title || t("sectionIntro")}
                </p>
                <PendingProposal proposal={proposal} onResolve={onResolvePending} />
              </li>
            ))}
        </ul>
      ) : (
        <>
          {pending.length > 0 && (
            <p className="rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-2 text-xs">
              {t("sectionsPending", { count: pending.length })}{" "}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => setView("sections")}
              >
                {t("descriptionView.sections")}
              </button>
            </p>
          )}
          <ExpandableTextarea
            id={id}
            value={value}
            maxLength={maxLength}
            rows={rows}
            lines={14}
            className={className}
            required={required}
            expandLabel={t("expand")}
            collapseLabel={t("collapse")}
            onChange={(e) => onChange(e.target.value)}
          />
        </>
      )}
    </div>
  );
}

/** Propozycja modelu dla jednej sekcji (Description poprawiony ręcznie). */
function PendingProposal({
  proposal,
  onResolve,
}: {
  proposal: PendingSection;
  onResolve: (key: string, action: "accept" | "reject") => void;
}) {
  const t = useTranslations("Card");
  return (
    <div className="mx-2 mb-2 flex flex-col gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
      <p className="font-medium">{t("sectionPendingTitle")}</p>
      <p className="max-h-40 overflow-y-auto font-mono break-words whitespace-pre-wrap">
        {proposal.text}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="xs"
          variant="secondary"
          onClick={() => onResolve(proposal.key, "accept")}
        >
          {t("sectionPendingAccept")}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => onResolve(proposal.key, "reject")}
        >
          {t("sectionPendingReject")}
        </Button>
      </div>
    </div>
  );
}
