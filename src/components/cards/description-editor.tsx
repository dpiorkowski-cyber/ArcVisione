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
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  rows?: number;
  className?: string;
  required?: boolean;
  expected?: readonly ExpectedSection[];
}) {
  const t = useTranslations("Card");
  const items = sectionOutline(value, expected);
  const sectioned = hasSections(value) || items.some((i) => i.kind === "missing");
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
            return (
              <li
                key={key}
                className={cn(
                  "rounded-lg border",
                  missing && "border-dashed bg-background",
                  filled && "border-[#007063]/50 bg-[#007063]/10",
                  !missing && !filled && "bg-panel",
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
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {missing
                      ? t("sectionEmpty")
                      : t("tokens", { count: estimateTokens(item.section.text) })}
                  </span>
                </button>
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
        </ul>
      ) : (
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
      )}
    </div>
  );
}
