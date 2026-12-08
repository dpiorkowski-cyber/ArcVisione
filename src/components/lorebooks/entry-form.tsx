"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  defaultStickyFor,
  entryCategories,
  LOREBOOK_LIMITS,
  STYLE_ENTRY_POSITION,
  type EntryCategory,
  type EntryFields,
} from "@/lib/lorebooks/schema";
import { WORLD_ENTRY_POSITION } from "@/lib/lorebooks/world-blocks";

export const SELECT =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel";

const LOREBOOK_ERRORS = [
  "rating_not_allowed",
  "rate_limited",
  "source_unavailable",
  "not_found",
  "invalid_input",
  "unauthorized",
  "import_invalid",
  "import_no_card",
  "import_too_large",
] as const;
export type LorebookErrorKey = (typeof LOREBOOK_ERRORS)[number] | "generic";

/** Kod błędu API -> klucz tłumaczenia `Lorebooks.errors.*`. */
export function lorebookErrorKey(code: string | null | undefined): LorebookErrorKey {
  const known = LOREBOOK_ERRORS.find((e) => e === code);
  return known ?? "generic";
}

const LOGIC_VALUES = [0, 1, 2, 3] as const;
const POSITION_VALUES = [0, 1, 2, 3, 4, 5, 6, 7] as const;

/** Klucze w polu tekstowym: jeden w linii (przecinki zostają, bo bywają w regexach). */
export function keysToText(keys: readonly string[]): string {
  return keys.join("\n");
}

export function textToKeys(text: string): string[] {
  return text
    .split("\n")
    .map((k) => k.trim().slice(0, LOREBOOK_LIMITS.key))
    .filter(Boolean)
    .slice(0, LOREBOOK_LIMITS.keys);
}

/**
 * Formularz wpisu lorebooka. Ustawienia ST nazwane zwykłym językiem (D7), zaawansowane zwinięte.
 * Klucze trzymane jako tekst (`keysText`), żeby nie gubić pustych linii w trakcie pisania.
 */
export type EntryDraft = Omit<EntryFields, "keys" | "secondaryKeys"> & {
  keysText: string;
  secondaryKeysText: string;
};

export function toDraft(fields: EntryFields): EntryDraft {
  const { keys, secondaryKeys, ...rest } = fields;
  return { ...rest, keysText: keysToText(keys), secondaryKeysText: keysToText(secondaryKeys) };
}

export function fromDraft(draft: EntryDraft): EntryFields {
  const { keysText, secondaryKeysText, ...rest } = draft;
  return {
    ...rest,
    name: rest.name.trim().slice(0, LOREBOOK_LIMITS.entryName),
    keys: textToKeys(keysText),
    secondaryKeys: textToKeys(secondaryKeysText),
  };
}

export function EntryForm({
  draft,
  onChange,
  tokens,
}: {
  draft: EntryDraft;
  onChange: (draft: EntryDraft) => void;
  tokens: number | null;
}) {
  const t = useTranslations("Lorebooks");
  const ids = useId();
  const set = <K extends keyof EntryDraft>(key: K, value: EntryDraft[K]) =>
    onChange({ ...draft, [key]: value });

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-name`}>{t("entry.name")}</Label>
          <Input
            id={`${ids}-name`}
            value={draft.name}
            maxLength={LOREBOOK_LIMITS.entryName}
            onChange={(e) => set("name", e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-category`}>{t("entry.category")}</Label>
          <select
            id={`${ids}-category`}
            className={SELECT}
            value={draft.category}
            onChange={(e) => {
              const category = e.target.value as EntryCategory;
              // Sticky domyślny dla typu, jeśli użytkownik go nie zmieniał.
              const sticky =
                draft.sticky === defaultStickyFor(draft.category)
                  ? defaultStickyFor(category)
                  : draft.sticky;
              // Styl pisania: zawsze w kontekście i @D (głębokość 4); zmiana z powrotem
              // przywraca zwykły wpis po opisie postaci.
              const style =
                category === "style"
                  ? { constant: true, position: STYLE_ENTRY_POSITION }
                  : draft.category === "style"
                    ? { constant: false, position: WORLD_ENTRY_POSITION }
                    : {};
              onChange({ ...draft, category, sticky, ...style });
            }}
          >
            {entryCategories.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-keys`}>{t("entry.keys")}</Label>
        <Textarea
          id={`${ids}-keys`}
          value={draft.keysText}
          rows={3}
          className="font-mono text-xs"
          onChange={(e) => set("keysText", e.target.value)}
        />
        <p className="text-xs text-muted-foreground">{t("entry.keysHint")}</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor={`${ids}-content`}>{t("entry.content")}</Label>
          <span className="text-xs text-muted-foreground">
            {tokens === null ? "" : t("tokens", { count: tokens })}
          </span>
        </div>
        <Textarea
          id={`${ids}-content`}
          value={draft.content}
          rows={6}
          maxLength={LOREBOOK_LIMITS.content}
          className="text-sm"
          onChange={(e) => set("content", e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          {t(draft.category === "style" ? "entry.styleHint" : "entry.contentHint")}
        </p>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${ids}-enabled`}
            checked={draft.enabled}
            onCheckedChange={(c) => set("enabled", c === true)}
          />
          <Label htmlFor={`${ids}-enabled`}>{t("entry.enabled")}</Label>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${ids}-constant`}
            checked={draft.constant}
            onCheckedChange={(c) => set("constant", c === true)}
          />
          <Label htmlFor={`${ids}-constant`}>{t("entry.constant")}</Label>
        </div>
      </div>
      {draft.constant && <p className="text-xs text-muted-foreground">{t("entry.constantHint")}</p>}

      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">{t("entry.advanced")}</summary>
        <div className="mt-3 flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <Checkbox
                id={`${ids}-selective`}
                checked={draft.selective}
                onCheckedChange={(c) => set("selective", c === true)}
              />
              <Label htmlFor={`${ids}-selective`}>{t("entry.selective")}</Label>
            </div>
            {draft.selective && (
              <div className="grid gap-2 sm:grid-cols-[14rem_minmax(0,1fr)]">
                <select
                  aria-label={t("entry.selectiveLogic")}
                  className={SELECT}
                  value={draft.selectiveLogic}
                  onChange={(e) => set("selectiveLogic", Number(e.target.value))}
                >
                  {LOGIC_VALUES.map((v) => (
                    <option key={v} value={v}>
                      {t(`logic.${v}`)}
                    </option>
                  ))}
                </select>
                <Textarea
                  aria-label={t("entry.secondaryKeys")}
                  value={draft.secondaryKeysText}
                  rows={2}
                  className="font-mono text-xs"
                  onChange={(e) => set("secondaryKeysText", e.target.value)}
                />
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t("entry.selectiveHint")}</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-position`}>{t("entry.position")}</Label>
              <select
                id={`${ids}-position`}
                className={SELECT}
                value={draft.position}
                onChange={(e) => set("position", Number(e.target.value))}
              >
                {POSITION_VALUES.map((p) => (
                  <option key={p} value={p}>
                    {t(`positions.${p}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-order`}>{t("entry.order")}</Label>
              <Input
                id={`${ids}-order`}
                type="number"
                min={-10000}
                max={10000}
                value={draft.insertionOrder}
                onChange={(e) =>
                  set(
                    "insertionOrder",
                    Math.max(-10000, Math.min(10000, Math.trunc(Number(e.target.value) || 0))),
                  )
                }
              />
              <p className="text-xs text-muted-foreground">{t("entry.orderHint")}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-sticky`}>{t("entry.sticky")}</Label>
              <Input
                id={`${ids}-sticky`}
                type="number"
                min={0}
                max={1000}
                value={draft.sticky ?? ""}
                placeholder={t("entry.stickyOff")}
                onChange={(e) => {
                  const n = Math.trunc(Number(e.target.value));
                  set(
                    "sticky",
                    e.target.value === "" || !n ? null : Math.min(1000, Math.max(0, n)),
                  );
                }}
              />
              <p className="text-xs text-muted-foreground">{t("entry.stickyHint")}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-whole`}>{t("entry.wholeWords")}</Label>
              <select
                id={`${ids}-whole`}
                className={SELECT}
                value={draft.matchWholeWords === null ? "" : String(draft.matchWholeWords)}
                onChange={(e) =>
                  set("matchWholeWords", e.target.value === "" ? null : e.target.value === "true")
                }
              >
                <option value="">{t("entry.wholeWordsInherit")}</option>
                <option value="true">{t("entry.wholeWordsYes")}</option>
                <option value="false">{t("entry.wholeWordsNo")}</option>
              </select>
              <p className="text-xs text-muted-foreground">{t("entry.wholeWordsHint")}</p>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
