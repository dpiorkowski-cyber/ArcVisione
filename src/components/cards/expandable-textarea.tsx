"use client";

import { useState, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { visualLines } from "./expandable-text";

/**
 * Pole tekstowe zwinięte do ok. `lines` linii (przewijane w środku) z przyciskiem
 * „Rozwiń / Zwiń”, jak okienka w podglądzie karty. Rozwinięte rośnie z treścią.
 */
export function ExpandableTextarea({
  value,
  lines = 10,
  expandLabel,
  collapseLabel,
  className,
  ...props
}: ComponentProps<typeof Textarea> & {
  value: string;
  lines?: number;
  expandLabel: string;
  collapseLabel: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const long = visualLines(value) > lines;

  return (
    <div className="flex flex-col gap-1">
      <Textarea
        value={value}
        // ok. 1.5rem na linię + padding pola.
        style={long && !expanded ? { maxHeight: `${lines * 1.5 + 1}rem` } : undefined}
        className={cn(long && !expanded && "overflow-y-auto", className)}
        {...props}
      />
      {long && (
        <Button
          type="button"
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
