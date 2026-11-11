"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { StreamPhase } from "./use-session-stream";

export function QueueBadge({ phase }: { phase: StreamPhase }) {
  const t = useTranslations("Session");
  if (phase.kind === "idle") return null;

  const text =
    phase.kind === "queued"
      ? t("queue", { position: phase.position })
      : phase.kind === "thinking"
        ? t("thinking")
        : phase.kind === "streaming"
          ? t("generating")
          : t("waiting");

  return (
    <Badge variant="secondary" role="status">
      <span className="mr-1 inline-block size-2 animate-pulse rounded-full bg-current" />
      {text}
    </Badge>
  );
}
