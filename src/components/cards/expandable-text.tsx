"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const COLLAPSED_LINES = 10;
/** Przybliżona liczba znaków w wierszu okienka (do oceny, czy tekst ma więcej niż 10 linii). */
const CHARS_PER_LINE = 90;

export function visualLines(text: string): number {
  return text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0);
}

/** Okienko tekstu zwinięte do 10 linii z przyciskiem „Rozwiń / Zwiń”. Treść jako tekst. */
export function ExpandableText({
  text,
  className,
  expandLabel,
  collapseLabel,
}: {
  text: string;
  className?: string;
  expandLabel: string;
  collapseLabel: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const long = visualLines(text) > COLLAPSED_LINES;

  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn(
          "rounded-xl border bg-panel p-4 leading-relaxed break-words whitespace-pre-wrap",
          long && !expanded && "line-clamp-10",
          className,
        )}
      >
        {text}
      </div>
      {long && (
        <Button
          size="xs"
          variant="ghost"
          className="self-start"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? collapseLabel : expandLabel}
        </Button>
      )}
    </div>
  );
}
