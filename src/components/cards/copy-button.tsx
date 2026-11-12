"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Przycisk kopiowania tekstu do schowka (etykiety z wywołującego, bo komponent jest wspólny). */
export function CopyButton({
  text,
  label,
  copiedLabel,
}: {
  text: string;
  label: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Button size="xs" variant="ghost" disabled={!text.trim()} onClick={() => void copy()}>
      {copied ? copiedLabel : label}
    </Button>
  );
}
