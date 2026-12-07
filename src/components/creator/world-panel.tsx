"use client";

import { useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import {
  EntryForm,
  fromDraft,
  SELECT,
  toDraft,
  type EntryDraft,
} from "@/components/lorebooks/entry-form";
import { KeyTester, LorebookReview } from "@/components/lorebooks/lorebook-tools";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  CARD_LIMITS,
  type CardDraft,
  type DraftFields,
  type EditableField,
} from "@/lib/cards/schema";
import { estimateTokens, lintLorebook } from "@/lib/lorebooks/lint";
import {
  entryCategories,
  LOREBOOK_LIMITS,
  type EntryCategory,
  type EntryFields,
} from "@/lib/lorebooks/schema";

// Kreator świata (K9): narrator, warianty startu i wpisy lorebooka ze szkicu. Zmiany idą do
// szkicu (zapis z opóźnieniem jak reszta karty); do bazy trafiają przy „Zapisz kartę”.

interface Props {
  draft: CardDraft;
  onEdit: <F extends EditableField>(field: F, value: DraftFields[F]) => void;
  onAccept: (field: EditableField) => void;
  onEditEntry: (key: string, fields: EntryFields) => void;
  onResolveEntry: (key: string, action: "accept" | "reject") => void;
  onRemoveEntry: (key: string) => void;
  onAddEntry: (category: EntryCategory) => void;
  onConfirmEntry: (key: string) => void;
}

export function WorldPanel(props: Props) {
  const { draft } = props;
  const t = useTranslations("WorldPanel");
  const tl = useTranslations("Lorebooks");
  const ids = useId();
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<EntryDraft | null>(null);
  const [newCategory, setNewCategory] = useState<EntryCategory>("npc");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const entries = draft.lorebook.entries;
  const fields = useMemo(() => entries.map((e) => e.fields), [entries]);
  const issues = useMemo(
    () => lintLorebook(fields, { cardName: draft.name, worldCard: true }),
    [fields, draft.name],
  );
  const entryName = (i: number) => entries[i]?.fields.name || tl("entry.untitled", { n: i + 1 });
  const greetings = draft.alternateGreetings ?? [];

  function openEntry(key: string | null) {
    setConfirmDelete(null);
    setOpen(key);
    const entry = entries.find((e) => e.key === key);
    setForm(entry ? toDraft(entry.fields) : null);
  }

  function setGreeting(index: number, text: string) {
    props.onEdit(
      "alternateGreetings",
      greetings.map((g, i) => (i === index ? text : g)),
    );
  }

  const pendingField = (field: "systemPrompt" | "postHistory") =>
    draft.pending[field] !== undefined && (
      <div className="flex flex-col gap-1 rounded-lg border border-amber-500/50 p-2 text-xs">
        <span>{t("pending")}</span>
        <p className="whitespace-pre-wrap">{draft.pending[field]}</p>
        <Button size="xs" className="self-start" onClick={() => props.onAccept(field)}>
          {t("usePending")}
        </Button>
      </div>
    );

  return (
    <div className="mt-6 flex flex-col gap-6 border-t pt-4">
      <section className="flex flex-col gap-3">
        <h3 className="font-heading font-semibold">{t("narrator.title")}</h3>
        <p className="text-xs text-muted-foreground">{t("narrator.hint")}</p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-system`}>{t("narrator.systemPrompt")}</Label>
          <Textarea
            id={`${ids}-system`}
            value={draft.systemPrompt ?? ""}
            maxLength={CARD_LIMITS.systemPrompt}
            rows={6}
            className="text-sm"
            onChange={(e) => props.onEdit("systemPrompt", e.target.value)}
          />
          <span className="text-xs text-muted-foreground">
            {tl("tokens", { count: estimateTokens(draft.systemPrompt ?? "") })}
          </span>
          {pendingField("systemPrompt")}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-post`}>{t("narrator.postHistory")}</Label>
          <Textarea
            id={`${ids}-post`}
            value={draft.postHistory ?? ""}
            maxLength={CARD_LIMITS.postHistory}
            rows={3}
            className="text-sm"
            onChange={(e) => props.onEdit("postHistory", e.target.value)}
          />
          {pendingField("postHistory")}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-heading font-semibold">
          {t("greetings.title", { count: greetings.length })}
        </h3>
        <p className="text-xs text-muted-foreground">{t("greetings.hint")}</p>
        {greetings.map((g, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-greeting-${i}`}>{t("greetings.item", { n: i + 1 })}</Label>
            <Textarea
              id={`${ids}-greeting-${i}`}
              value={g}
              maxLength={CARD_LIMITS.firstMessage}
              rows={5}
              className="text-sm"
              onChange={(e) => setGreeting(i, e.target.value)}
            />
            <Button
              size="xs"
              variant="ghost"
              className="self-start"
              onClick={() =>
                props.onEdit(
                  "alternateGreetings",
                  greetings.filter((_, j) => j !== i),
                )
              }
            >
              {t("greetings.remove")}
            </Button>
          </div>
        ))}
        {greetings.length < CARD_LIMITS.alternateGreetings && (
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            onClick={() => props.onEdit("alternateGreetings", [...greetings, ""])}
          >
            {t("greetings.add")}
          </Button>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h3 className="font-heading font-semibold">
            {t("entries.title", { count: entries.length })}
          </h3>
          {entries.length < LOREBOOK_LIMITS.entries && (
            <div className="flex items-center gap-2">
              <select
                aria-label={tl("entry.category")}
                className={`${SELECT} w-36`}
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as EntryCategory)}
              >
                {entryCategories.map((c) => (
                  <option key={c} value={c}>
                    {tl(`categories.${c}`)}
                  </option>
                ))}
              </select>
              <Button size="sm" onClick={() => props.onAddEntry(newCategory)}>
                {tl("addEntry")}
              </Button>
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {draft.lorebook.baseLorebookId ? t("entries.hintBase") : t("entries.hint")}
        </p>
        {entries.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("entries.empty")}</p>
        )}
        <ul className="flex flex-col gap-2">
          {entries.map((entry, index) => {
            const isOpen = open === entry.key;
            const f = entry.fields;
            return (
              <li
                key={entry.key}
                className={`rounded-xl border p-3 ${f.enabled ? "" : "opacity-60"}`}
              >
                <button
                  type="button"
                  className="w-full text-left"
                  aria-expanded={isOpen}
                  onClick={() => openEntry(isOpen ? null : entry.key)}
                >
                  <span className="font-medium">{entryName(index)}</span>{" "}
                  <span className="text-xs text-muted-foreground">
                    {tl(`categories.${f.category}`)}
                    {" · "}
                    {f.constant
                      ? tl("flags.constant")
                      : f.keys.slice(0, 4).join(", ") || tl("flags.noKeys")}
                    {" · "}
                    {tl("tokens", { count: estimateTokens(f.content) })}
                  </span>{" "}
                  {entry.pending && <Flag>{tl("flags.pending")}</Flag>}{" "}
                  {entry.uncertain && <Flag>{tl("flags.uncertain")}</Flag>}
                </button>

                {isOpen && form && (
                  <div className="mt-3 flex flex-col gap-3">
                    {entry.uncertain && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-amber-600 dark:text-amber-400">
                        <span>{t("entries.uncertain")}</span>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => props.onConfirmEntry(entry.key)}
                        >
                          {t("entries.confirm")}
                        </Button>
                      </div>
                    )}
                    {entry.pending && (
                      <div className="flex flex-col gap-2 rounded-lg border border-amber-500/50 p-3 text-sm">
                        <p className="font-medium">{tl("pending.title")}</p>
                        <p className="font-mono text-xs">{entry.pending.keys.join(", ")}</p>
                        <p className="whitespace-pre-wrap">{entry.pending.content}</p>
                        <div className="flex gap-2">
                          <Button
                            size="xs"
                            onClick={() => {
                              setForm(toDraft(entry.pending!));
                              props.onResolveEntry(entry.key, "accept");
                            }}
                          >
                            {tl("pending.accept")}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => props.onResolveEntry(entry.key, "reject")}
                          >
                            {tl("pending.dismiss")}
                          </Button>
                        </div>
                      </div>
                    )}
                    <EntryForm
                      draft={form}
                      onChange={setForm}
                      tokens={estimateTokens(form.content)}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        disabled={!form.content.trim()}
                        onClick={() => {
                          props.onEditEntry(entry.key, fromDraft(form));
                          openEntry(null);
                        }}
                      >
                        {tl("save")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => openEntry(null)}>
                        {tl("cancel")}
                      </Button>
                      {confirmDelete === entry.key ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            props.onRemoveEntry(entry.key);
                            openEntry(null);
                          }}
                        >
                          {tl("delete")}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDelete(entry.key)}
                        >
                          {tl("deleteEntry")}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {entries.length > 0 && (
          <>
            <LorebookReview
              issues={issues}
              entryName={entryName}
              onOpen={(i) => openEntry(entries[i]?.key ?? null)}
            />
            <KeyTester
              entries={fields}
              entryName={entryName}
              onOpen={(i) => openEntry(entries[i]?.key ?? null)}
            />
          </>
        )}
      </section>
    </div>
  );
}

function Flag({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded border border-amber-500/60 px-1 text-xs text-amber-600 dark:text-amber-400">
      {children}
    </span>
  );
}
