"use client";

import { useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { LintIssue } from "@/lib/lorebooks/lint";
import { matchEntries } from "@/lib/lorebooks/match";
import type { EntryFields } from "@/lib/lorebooks/schema";

// Narzędzia edytora lorebooka (D8b, D8c): przegląd, test kluczy, pasek kosztu stałego.

/** Udział budżetu World Info ST w kontekście (domyślne ustawienie ST: 25%). */
export const ST_BUDGET_RATIO = 0.25;

export function LorebookReview({
  issues,
  entryName,
  onOpen,
}: {
  issues: LintIssue[];
  entryName: (index: number) => string;
  onOpen?: (index: number) => void;
}) {
  const t = useTranslations("Lorebooks");
  return (
    <section className="flex flex-col gap-2 rounded-xl border p-4">
      <h2 className="font-heading text-lg font-semibold">
        {t("review.title", { count: issues.length })}
      </h2>
      <p className="text-xs text-muted-foreground">{t("review.hint")}</p>
      {issues.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("review.none")}</p>
      ) : (
        <ul className="flex max-h-80 flex-col gap-1.5 overflow-y-auto text-sm">
          {issues.map((issue, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-2">
              {issue.entry !== undefined && (
                <span className="font-medium">{entryName(issue.entry)}:</span>
              )}
              <span>
                {t(`review.codes.${issue.code}`, { key: issue.key ?? "", ...issue.params })}
              </span>
              {issue.entry !== undefined && onOpen && (
                <Button size="xs" variant="ghost" onClick={() => onOpen(issue.entry!)}>
                  {t("review.fix")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function KeyTester({
  entries,
  entryName,
  onOpen,
}: {
  entries: readonly EntryFields[];
  entryName: (index: number) => string;
  onOpen?: (index: number) => void;
}) {
  const t = useTranslations("Lorebooks");
  const ids = useId();
  const [text, setText] = useState("");
  const [wholeWords, setWholeWords] = useState(false);
  const results = useMemo(
    () => (text.trim() ? matchEntries(text, entries, { matchWholeWords: wholeWords }) : []),
    [text, entries, wholeWords],
  );
  const activated = results.filter((r) => r.activated);
  const blocked = results.filter((r) => r.reason === "secondary_logic");

  return (
    <section className="flex flex-col gap-2 rounded-xl border p-4">
      <h2 className="font-heading text-lg font-semibold">{t("tester.title")}</h2>
      <p className="text-xs text-muted-foreground">{t("tester.hint")}</p>
      <Textarea
        aria-label={t("tester.input")}
        placeholder={t("tester.placeholder")}
        value={text}
        rows={3}
        className="text-sm"
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${ids}-whole`}
          checked={wholeWords}
          onCheckedChange={(c) => setWholeWords(c === true)}
        />
        <Label htmlFor={`${ids}-whole`}>{t("tester.wholeWords")}</Label>
      </div>
      {text.trim() && (
        <ul className="flex flex-col gap-1 text-sm">
          {activated.length === 0 && <li className="text-muted-foreground">{t("tester.none")}</li>}
          {activated.map((r) => (
            <li key={r.index} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                {entryName(r.index)}
              </span>
              <span className="text-xs text-muted-foreground">
                {r.reason === "constant"
                  ? t("tester.constant")
                  : t("tester.matched", { keys: r.matchedKeys.join(", ") })}
              </span>
              {onOpen && (
                <Button size="xs" variant="ghost" onClick={() => onOpen(r.index)}>
                  {t("tester.open")}
                </Button>
              )}
            </li>
          ))}
          {blocked.map((r) => (
            <li key={`b${r.index}`} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium text-muted-foreground line-through">
                {entryName(r.index)}
              </span>
              <span className="text-xs text-muted-foreground">
                {t("tester.blocked", { keys: r.matchedKeys.join(", ") })}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">{t("tester.limits")}</p>
    </section>
  );
}

export function CostBar({
  constantTokens,
  totalTokens,
  contextTokens,
  exact,
}: {
  constantTokens: number;
  totalTokens: number;
  contextTokens: number;
  exact: boolean;
}) {
  const t = useTranslations("Lorebooks");
  const budget = Math.round(contextTokens * ST_BUDGET_RATIO);
  const pct = (n: number) => Math.min(100, Math.round((n / Math.max(1, budget)) * 100));
  const over = totalTokens > budget;
  return (
    <section className="flex flex-col gap-2 rounded-xl border p-4">
      <h2 className="font-heading text-lg font-semibold">{t("cost.title")}</h2>
      <div
        className="relative h-3 w-full overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={t("cost.aria", { constant: constantTokens, total: totalTokens, budget })}
      >
        <div
          className={`absolute inset-y-0 left-0 ${over ? "bg-amber-500/50" : "bg-primary/30"}`}
          style={{ width: `${pct(totalTokens)}%` }}
        />
        <div
          className="absolute inset-y-0 left-0 bg-primary"
          style={{ width: `${pct(constantTokens)}%` }}
        />
      </div>
      <p className="text-sm">
        {t("cost.summary", {
          constant: constantTokens,
          total: totalTokens,
          budget,
          context: contextTokens,
        })}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("cost.hint")} {exact ? "" : t("cost.estimated")}
      </p>
      {over && <p className="text-xs text-amber-600 dark:text-amber-400">{t("cost.over")}</p>}
    </section>
  );
}
