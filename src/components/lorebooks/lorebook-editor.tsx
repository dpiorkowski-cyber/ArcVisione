"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Link, useRouter } from "@/i18n/navigation";
import type { CardRating } from "@/lib/cards/rating";
import { estimateTokens, lintLorebook } from "@/lib/lorebooks/lint";
import {
  emptyEntry,
  entryCategories,
  LOREBOOK_LIMITS,
  type EntryCategory,
  type EntryFields,
  type LorebookVisibility,
} from "@/lib/lorebooks/schema";
import type { EntryView, LorebookView } from "@/lib/lorebooks/store";
import {
  EntryForm,
  fromDraft,
  lorebookErrorKey,
  SELECT,
  toDraft,
  type EntryDraft,
} from "./entry-form";
import type { RecipeLanguage } from "@/lib/recipes/languages";
import { EntryGenerator } from "./entry-generator";
import { CostBar, KeyTester, LorebookReview } from "./lorebook-tools";

// Edytor lorebooka (K7): dane, kopia / „Pobierz zmiany ze źródła”, koszt stały, przegląd, test
// kluczy, wpisy. Bez uprawnień do edycji: podgląd + test kluczy + kopia. Uprawnienia sprawdza API.

type Props = {
  initial: LorebookView;
  ratingOptions: CardRating[];
  contextTokens: number;
  signedIn: boolean;
  /** Generator (K11): domyślny język wpisów i własne połączenia API (bez kluczy). */
  defaultLanguage: RecipeLanguage;
  providerOptions: { id: string; label: string; model: string }[];
};

const FIELD_KEYS = [
  "name",
  "category",
  "keys",
  "secondaryKeys",
  "selective",
  "selectiveLogic",
  "content",
  "constant",
  "enabled",
  "position",
  "insertionOrder",
  "sticky",
  "matchWholeWords",
] as const satisfies readonly (keyof EntryFields)[];

function fieldsOf(entry: EntryView | EntryFields): EntryFields {
  return Object.fromEntries(FIELD_KEYS.map((k) => [k, entry[k]])) as EntryFields;
}

async function api(url: string, method: string, body?: unknown): Promise<Response> {
  return fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function errorCode(res: Response): Promise<string> {
  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  return json?.error ?? "generic";
}

export function LorebookEditor({
  initial,
  ratingOptions,
  contextTokens,
  signedIn,
  defaultLanguage,
  providerOptions,
}: Props) {
  const t = useTranslations("Lorebooks");
  const tc = useTranslations("Categories");
  const format = useFormatter();
  const router = useRouter();
  const ids = useId();
  const base = `/api/lorebooks/${initial.id}`;

  const [book, setBook] = useState(initial);
  const [entries, setEntries] = useState<EntryView[]>(initial.entries);
  const [meta, setMeta] = useState({
    name: initial.name,
    description: initial.description,
    visibility: initial.visibility,
    rating: initial.rating,
  });
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<EntryDraft | null>(null);
  const [newCategory, setNewCategory] = useState<EntryCategory>("npc");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [exact, setExact] = useState(false);
  // Wpisy zaznaczone dla generatora (kontekst nowych wpisów albo „Popraw zaznaczone”).
  const [selected, setSelected] = useState<string[]>([]);
  const toggleSelected = (id: string) =>
    setSelected((list) =>
      list.includes(id) ? list.filter((s) => s !== id) : list.length < 8 ? [...list, id] : list,
    );
  const canEdit = book.canEdit;

  // Tokeny treści wpisów z serwera (tokenizer Lemonade albo przybliżenie), z opóźnieniem.
  const tokenInput = useMemo(
    () => JSON.stringify(entries.map((e) => [e.id, e.content])),
    [entries],
  );
  useEffect(() => {
    const list = JSON.parse(tokenInput) as [string, string][];
    if (!signedIn || list.length === 0) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/lorebooks/tokens", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ texts: list.map(([, content]) => content) }),
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as { counts: number[]; exact: boolean };
        setCounts(Object.fromEntries(list.map(([id], i) => [id, json.counts[i] ?? 0])));
        setExact(json.exact);
      } catch {
        // przybliżenie zostaje
      }
    }, 600);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [tokenInput, signedIn]);

  const tokensOf = (e: EntryView) => counts[e.id] ?? estimateTokens(e.content);
  const fields = useMemo(() => entries.map(fieldsOf), [entries]);
  const worldCard = book.cards.find((c) => c.kind === "WORLD");
  const issues = useMemo(() => {
    const byText = new Map(entries.map((e) => [e.content, counts[e.id]]));
    return lintLorebook(fields, {
      cardName: (worldCard ?? book.cards[0])?.name,
      worldCard: Boolean(worldCard),
      countTokens: (text) => byText.get(text) ?? estimateTokens(text),
    });
  }, [entries, fields, counts, worldCard, book.cards]);

  const enabled = entries.filter((e) => e.enabled);
  const constantTokens = enabled.filter((e) => e.constant).reduce((s, e) => s + tokensOf(e), 0);
  const totalTokens = enabled.reduce((s, e) => s + tokensOf(e), 0);
  const entryName = (i: number) => entries[i]?.name || t("entry.untitled", { n: i + 1 });

  function openEntry(id: string | null) {
    setConfirmDelete(null);
    setOpen(id);
    const entry = entries.find((e) => e.id === id);
    setDraft(entry ? toDraft(fieldsOf(entry)) : null);
    if (id) {
      requestAnimationFrame(() =>
        document.getElementById(`entry-${id}`)?.scrollIntoView({ block: "start" }),
      );
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "generic");
    } finally {
      setBusy(false);
    }
  }

  async function must(res: Response): Promise<Response> {
    if (!res.ok) throw new Error(await errorCode(res));
    return res;
  }

  const replaceEntry = (entry: EntryView) =>
    setEntries((list) => list.map((e) => (e.id === entry.id ? entry : e)));

  const saveMeta = () =>
    run(async () => {
      await must(await api(base, "PATCH", meta));
      setBook((b) => ({ ...b, ...meta, name: meta.name.trim() }));
      setNotice(t("saved"));
    });

  const saveEntry = (id: string) =>
    run(async () => {
      if (!draft) return;
      const fields = fromDraft(draft);
      if (id === "new") {
        const res = await must(await api(`${base}/entries`, "POST", fields));
        const { entry } = (await res.json()) as { entry: EntryView };
        setEntries((list) => [...list, entry]);
      } else {
        const res = await must(await api(`${base}/entries/${id}`, "PATCH", { fields }));
        replaceEntry(((await res.json()) as { entry: EntryView }).entry);
      }
      setOpen(null);
      setDraft(null);
    });

  const deleteEntry = (id: string) =>
    run(async () => {
      await must(await api(`${base}/entries/${id}`, "DELETE"));
      setEntries((list) => list.filter((e) => e.id !== id));
      setOpen(null);
    });

  const resolvePending = (id: string, action: "accept_pending" | "dismiss_pending") =>
    run(async () => {
      const res = await must(await api(`${base}/entries/${id}`, "PATCH", { action }));
      replaceEntry(((await res.json()) as { entry: EntryView }).entry);
    });

  const move = (index: number, dir: -1 | 1) =>
    run(async () => {
      const target = index + dir;
      if (target < 0 || target >= entries.length) return;
      const next = [...entries];
      [next[index], next[target]] = [next[target]!, next[index]!];
      // Kolejność = pozycja na liście; zapis tylko zmienionych.
      const changed = next.map((e, i) => ({ e, i })).filter(({ e, i }) => e.displayIndex !== i);
      for (const { e, i } of changed) {
        await must(await api(`${base}/entries/${e.id}`, "PATCH", { displayIndex: i }));
      }
      setEntries(next.map((e, i) => ({ ...e, displayIndex: i })));
    });

  const reload = async () => {
    const res = await must(await api(base, "GET"));
    const { lorebook } = (await res.json()) as { lorebook: LorebookView };
    setBook(lorebook);
    setEntries(lorebook.entries);
  };

  const sync = () =>
    run(async () => {
      const res = await must(await api(`${base}/sync`, "POST"));
      const { summary } = (await res.json()) as {
        summary: { added: number; updated: number; pending: number; removed: number };
      };
      await reload();
      setNotice(t("source.synced", summary));
    });

  const copy = () =>
    run(async () => {
      const res = await must(await api(`${base}/copy`, "POST"));
      const { id } = (await res.json()) as { id: string };
      router.push(`/open-world/lorebooks/${id}`);
    });

  const deleteBook = () =>
    run(async () => {
      await must(await api(base, "DELETE"));
      router.push("/open-world/lorebooks");
    });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold">{book.name}</h1>
        <p className="text-sm text-muted-foreground">
          {t("meta", {
            author: book.ownerName,
            count: entries.length,
            date: format.dateTime(new Date(book.updatedAt), { dateStyle: "medium" }),
          })}
          {" · "}
          {tc(`ratings.${book.rating}`)}
          {book.visibility === "PRIVATE" ? ` · ${t("private")}` : ""}
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        <a href={`${base}/export`} className={buttonVariants({ variant: "outline" })}>
          {t("download")}
        </a>
        {!book.isOwner && signedIn && (
          <Button variant="secondary" disabled={busy} onClick={() => void copy()}>
            {t("copy")}
          </Button>
        )}
        {!signedIn && (
          <Link href="/login" className={buttonVariants({ variant: "ghost" })}>
            {t("copyLogin")}
          </Link>
        )}
      </div>
      <p className="-mt-4 text-xs text-muted-foreground">{t("downloadHint")}</p>

      {(book.source || book.sourceUnavailable) && (
        <section className="flex flex-col gap-2 rounded-xl border p-4 text-sm">
          {book.source ? (
            <p>
              {t.rich("source.copyOf", {
                name: book.source.name,
                author: book.source.ownerName,
                link: (chunks) => (
                  <Link href={`/open-world/lorebooks/${book.source!.id}`} className="underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          ) : (
            <p className="text-muted-foreground">{t("source.unavailable")}</p>
          )}
          {book.sourceSyncedAt && (
            <p className="text-xs text-muted-foreground">
              {t("source.syncedAt", {
                date: format.dateTime(new Date(book.sourceSyncedAt), {
                  dateStyle: "medium",
                  timeStyle: "short",
                }),
              })}
            </p>
          )}
          {canEdit && book.source && (
            <div className="flex flex-col items-start gap-1">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void sync()}>
                {t("source.sync")}
              </Button>
              <p className="text-xs text-muted-foreground">{t("source.syncHint")}</p>
            </div>
          )}
        </section>
      )}

      {book.cards.length > 0 && (
        <section className="flex flex-col gap-1 text-sm">
          <h2 className="font-heading text-lg font-semibold">{t("cards")}</h2>
          <ul className="flex flex-wrap gap-2">
            {book.cards.map((c) => (
              <li key={c.id}>
                <Link href={`/cards/${c.id}`} className="underline underline-offset-4">
                  {c.name}
                </Link>{" "}
                <span className="text-xs text-muted-foreground">
                  ({t(c.kind === "WORLD" ? "kindWorld" : "kindCharacter")})
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canEdit && (
        <section className="flex flex-col gap-3 rounded-xl border p-4">
          <h2 className="font-heading text-lg font-semibold">{t("settings")}</h2>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-name`}>{t("name")}</Label>
            <Input
              id={`${ids}-name`}
              value={meta.name}
              maxLength={LOREBOOK_LIMITS.name}
              onChange={(e) => setMeta({ ...meta, name: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-description`}>{t("description")}</Label>
            <Textarea
              id={`${ids}-description`}
              value={meta.description}
              maxLength={LOREBOOK_LIMITS.description}
              rows={3}
              className="text-sm"
              onChange={(e) => setMeta({ ...meta, description: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">{t("descriptionHint")}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-visibility`}>{t("visibility")}</Label>
              <select
                id={`${ids}-visibility`}
                className={SELECT}
                value={meta.visibility}
                onChange={(e) =>
                  setMeta({ ...meta, visibility: e.target.value as LorebookVisibility })
                }
              >
                <option value="PRIVATE">{t("visibilityPrivate")}</option>
                <option value="PUBLIC">{t("visibilityPublic")}</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-rating`}>{t("rating")}</Label>
              <select
                id={`${ids}-rating`}
                className={SELECT}
                value={meta.rating}
                onChange={(e) => setMeta({ ...meta, rating: e.target.value as CardRating })}
              >
                {[...new Set([...ratingOptions, book.rating])].map((r) => (
                  <option key={r} value={r}>
                    {tc(`ratings.${r}`)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">{t("ratingHint")}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy || !meta.name.trim()} onClick={() => void saveMeta()}>
              {t("save")}
            </Button>
            {confirmDelete === "book" ? (
              <>
                <span className="text-xs">{t("confirmDeleteBook")}</span>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void deleteBook()}
                >
                  {t("delete")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                  {t("cancel")}
                </Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete("book")}>
                {t("deleteBook")}
              </Button>
            )}
          </div>
        </section>
      )}

      {(error || notice) && (
        <p
          role={error ? "alert" : "status"}
          className={`text-sm ${error ? "text-destructive" : "text-muted-foreground"}`}
        >
          {error ? t(`errors.${lorebookErrorKey(error)}`) : notice}
        </p>
      )}

      {!canEdit && book.description && (
        <p className="text-sm whitespace-pre-wrap">{book.description}</p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <CostBar
          constantTokens={constantTokens}
          totalTokens={totalTokens}
          contextTokens={contextTokens}
          exact={exact}
        />
        <KeyTester
          entries={fields}
          entryName={entryName}
          onOpen={(i) => openEntry(entries[i]?.id ?? null)}
        />
      </div>
      {canEdit && (
        <LorebookReview
          issues={issues}
          entryName={entryName}
          onOpen={(i) => openEntry(entries[i]?.id ?? null)}
        />
      )}

      {canEdit && signedIn && (
        <EntryGenerator
          lorebookId={book.id}
          entries={entries}
          selectedIds={selected.filter((id) => entries.some((e) => e.id === id))}
          issues={issues}
          defaultLanguage={defaultLanguage}
          providerOptions={providerOptions}
          onAdded={(entry) => setEntries((list) => [...list, entry])}
          onRevised={() => run(reload)}
          onClearSelection={() => setSelected([])}
        />
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="font-heading text-lg font-semibold">
            {t("entries", { count: entries.length })}
          </h2>
          {canEdit && entries.length < LOREBOOK_LIMITS.entries && (
            <div className="flex items-center gap-2">
              <select
                aria-label={t("entry.category")}
                className={`${SELECT} w-40`}
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as EntryCategory)}
              >
                {entryCategories.map((c) => (
                  <option key={c} value={c}>
                    {t(`categories.${c}`)}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                disabled={busy || open === "new"}
                onClick={() => {
                  setOpen("new");
                  setDraft(toDraft({ ...emptyEntry(newCategory), matchWholeWords: false }));
                }}
              >
                {t("addEntry")}
              </Button>
            </div>
          )}
        </div>

        {open === "new" && draft && (
          <article className="flex flex-col gap-3 rounded-xl border border-primary/50 p-4">
            <EntryForm draft={draft} onChange={setDraft} tokens={estimateTokens(draft.content)} />
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy || !draft.content.trim()}
                onClick={() => void saveEntry("new")}
              >
                {t("save")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => openEntry(null)}>
                {t("cancel")}
              </Button>
            </div>
          </article>
        )}

        {entries.length === 0 && open !== "new" && (
          <p className="text-sm text-muted-foreground">{t("noEntries")}</p>
        )}

        <ul className="flex flex-col gap-2">
          {entries.map((entry, index) => {
            const isOpen = open === entry.id;
            return (
              <li
                key={entry.id}
                id={`entry-${entry.id}`}
                className={`scroll-mt-4 rounded-xl border p-3 ${entry.enabled ? "" : "opacity-60"}`}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {canEdit && (
                    <input
                      type="checkbox"
                      aria-label={t("generator.select", { name: entryName(index) })}
                      checked={selected.includes(entry.id)}
                      onChange={() => toggleSelected(entry.id)}
                    />
                  )}
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    aria-expanded={isOpen}
                    onClick={() => openEntry(isOpen ? null : entry.id)}
                  >
                    <span className="font-medium">{entryName(index)}</span>{" "}
                    <span className="text-xs text-muted-foreground">
                      {t(`categories.${entry.category}`)}
                      {" · "}
                      {entry.constant
                        ? t("flags.constant")
                        : entry.keys.slice(0, 4).join(", ") || t("flags.noKeys")}
                      {" · "}
                      {t("tokens", { count: tokensOf(entry) })}
                    </span>
                  </button>
                  <span className="flex flex-wrap gap-1 text-xs">
                    {!entry.enabled && <Flag>{t("flags.disabled")}</Flag>}
                    {entry.pending && <Flag tone="amber">{t("flags.pending")}</Flag>}
                    {entry.sourceRemoved && <Flag tone="amber">{t("flags.sourceRemoved")}</Flag>}
                    {entry.uncertain && <Flag tone="amber">{t("flags.uncertain")}</Flag>}
                  </span>
                  {canEdit && (
                    <span className="flex gap-1">
                      <Button
                        size="xs"
                        variant="ghost"
                        aria-label={t("moveUp")}
                        disabled={busy || index === 0}
                        onClick={() => void move(index, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        aria-label={t("moveDown")}
                        disabled={busy || index === entries.length - 1}
                        onClick={() => void move(index, 1)}
                      >
                        ↓
                      </Button>
                    </span>
                  )}
                </div>

                {isOpen && (
                  <div className="mt-3 flex flex-col gap-3">
                    {entry.pending && canEdit && (
                      <div className="flex flex-col gap-2 rounded-lg border border-amber-500/50 p-3 text-sm">
                        <p className="font-medium">{t("pending.title")}</p>
                        <p className="font-mono text-xs">{entry.pending.keys.join(", ")}</p>
                        <p className="whitespace-pre-wrap">{entry.pending.content}</p>
                        <div className="flex gap-2">
                          <Button
                            size="xs"
                            disabled={busy}
                            onClick={() => void resolvePending(entry.id, "accept_pending")}
                          >
                            {t("pending.accept")}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void resolvePending(entry.id, "dismiss_pending")}
                          >
                            {t("pending.dismiss")}
                          </Button>
                        </div>
                      </div>
                    )}
                    {entry.sourceRemoved && canEdit && (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        {t("flags.sourceRemovedHint")}
                      </p>
                    )}
                    {canEdit && draft ? (
                      <>
                        <EntryForm
                          draft={draft}
                          onChange={setDraft}
                          tokens={
                            draft.content === entry.content
                              ? tokensOf(entry)
                              : estimateTokens(draft.content)
                          }
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            disabled={busy || !draft.content.trim()}
                            onClick={() => void saveEntry(entry.id)}
                          >
                            {t("save")}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => openEntry(null)}>
                            {t("cancel")}
                          </Button>
                          {confirmDelete === entry.id ? (
                            <>
                              <span className="text-xs">{t("confirmDeleteEntry")}</span>
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={busy}
                                onClick={() => void deleteEntry(entry.id)}
                              >
                                {t("delete")}
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDelete(entry.id)}
                            >
                              {t("deleteEntry")}
                            </Button>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="font-mono text-xs text-muted-foreground">
                          {entry.keys.join(", ")}
                        </p>
                        <p className="text-sm whitespace-pre-wrap">{entry.content}</p>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function Flag({ children, tone }: { children: React.ReactNode; tone?: "amber" }) {
  return (
    <span
      className={`rounded border px-1 ${tone === "amber" ? "border-amber-500/60 text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}
    >
      {children}
    </span>
  );
}
