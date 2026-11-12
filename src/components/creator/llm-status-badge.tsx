"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface StatusReport {
  status: "online" | "offline" | "busy";
  queue: number;
  modelAvailable: boolean;
  mock?: boolean;
}

const POLL_MS = 30_000;

export function LlmStatusBadge() {
  const t = useTranslations("LlmStatus");
  const [report, setReport] = useState<StatusReport | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/llm/status", { cache: "no-store" });
        const data = (await res.json()) as StatusReport;
        if (!cancelled) setReport(data);
      } catch {
        if (!cancelled) setReport({ status: "offline", queue: 0, modelAvailable: false });
      }
    };
    void load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const missing = report?.status !== "offline" && report?.modelAvailable === false;
  const text = !report
    ? t("checking")
    : report.status === "offline"
      ? t("offline")
      : missing
        ? t("modelMissing")
        : report.status === "busy"
          ? t("busy", { queue: report.queue })
          : t("online");

  const color = !report
    ? "bg-muted-foreground"
    : report.status === "offline" || missing
      ? "bg-red-500"
      : report.status === "busy"
        ? "bg-amber-500"
        : "bg-emerald-500";

  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
      <span className={cn("inline-block size-2 rounded-full", color)} aria-hidden />
      {text}
      {report?.mock && (
        <span className="rounded border border-amber-500 px-1 font-medium text-amber-600 uppercase">
          {t("mock")}
        </span>
      )}
    </span>
  );
}
