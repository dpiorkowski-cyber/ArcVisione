"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { hasSections, replaceSection, splitSections } from "@/lib/cards/description-sections";
import { estimateTokens } from "@/lib/llm/tokens";
import { cn } from "@/lib/utils";
import { ExpandableTextarea } from "./expandable-textarea";

type View = "sections" | "full";

/**
 * Edytor Description: osobne zwijane okienka dla sekcji karty (`[Personality]` itd.) albo
 * całość w jednym polu. Wartość zawsze jako jeden tekst - sekcje to tylko widok.
 * Karta bez co najmniej dwóch sekcji: tylko widok całości.
 */
export function DescriptionEditor({
  id,
  value,
  onChange,
  maxLength,
  rows = 14,
  className,
  required,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  rows?: number;
  className?: string;
  required?: boolean;
}) {
  const t = useTranslations("Card");
  const sectioned = hasSections(value);
  const [view, setView] = useState<View>("sections");
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const showSections = sectioned && view === "sections";
  const sections = showSections ? splitSections(value) : [];

  const toggle = (index: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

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
              onClick={() =>
                setOpen(
                  open.size === sections.length ? new Set() : new Set(sections.map((_, i) => i)),
                )
              }
            >
              {open.size === sections.length ? t("collapseAll") : t("expandAll")}
            </Button>
          )}
        </div>
      )}

      {showSections ? (
        <ul id={id} className="flex flex-col gap-1.5" aria-label={t("description")}>
          {sections.map((section, index) => {
            const isOpen = open.has(index);
            const title = section.title ?? t("sectionIntro");
            return (
              <li key={index} className="rounded-lg border bg-panel">
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm"
                  aria-expanded={isOpen}
                  onClick={() => toggle(index)}
                >
                  {isOpen ? (
                    <ChevronDown className="size-4 shrink-0" aria-hidden />
                  ) : (
                    <ChevronRight className="size-4 shrink-0" aria-hidden />
                  )}
                  <span className="truncate font-medium">{title}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {t("tokens", { count: estimateTokens(section.text) })}
                  </span>
                </button>
                {isOpen && (
                  <div className="px-2 pb-2">
                    <Textarea
                      aria-label={title}
                      value={section.text}
                      rows={3}
                      className={cn("bg-background", className)}
                      onChange={(e) => {
                        const next = replaceSection(value, index, e.target.value);
                        if (maxLength === undefined || next.length <= maxLength) onChange(next);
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
