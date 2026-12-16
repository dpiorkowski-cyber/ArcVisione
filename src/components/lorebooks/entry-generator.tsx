"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { LintIssue } from "@/lib/lorebooks/lint";
import { entryCategories, type EntryCategory, type EntryFields } from "@/lib/lorebooks/schema";
import type { EntryView } from "@/lib/lorebooks/store";
import { recipeLanguages, type RecipeLanguage } from "@/lib/recipes/languages";
import {
  EntryForm,
  fromDraft,
  lorebookErrorKey,
  SELECT,
  toDraft,
  type EntryDraft,
} from "./entry-form";

// Generator wpisów (K11, D10) w edytorze lorebooka. Nowe wpisy = propozycje (dodaj / popraw i
// dodaj / odrzuć); „Popraw zaznaczone” = wersja modelu w `pending` przy wpisie. Do modelu idą
// oryginalne komendy z recipe `lorebook-entry-generator.yaml`, tłumaczone są tylko etykiety.

const REVISE_COMMANDS = [
  ["add inflected key variants", "keys"],
  ["make it shorter", "shorter"],
  ["rewrite in the card language", "translate"],
  ["fix the review issues", "fix"],
] as const;

type Proposal = { fields: EntryFields; uncertain: boolean };
type Done = { text: string; truncated: boolean; entries: Proposal[]; revised: string[] };
type StreamEvent =
  | { type: "queue"; position: number }
  | { type: "start" | "thinking" | "restart" }
  | { type: "token"; text: string }
  | ({ type: "done" } & Done)
  | { type: "error"; code: string };

interface Props {
  lorebookId: string;
  entries: EntryView[];
  selectedIds: string[];
  issues: LintIssue[];
  defaultLanguage: RecipeLanguage;
  providerOptions: { id: string; label: string; model: string }[];
  onAdded: (entry: EntryView) => void;
  onRevised: () => Promise<void>;
  onClearSelection: () => void;
}

export function EntryGenerator(props: Props) {
  const t = useTranslations("Lorebooks.generator");
  const tl = useTranslations("Lorebooks");
  const ids = useId();
  const [entryType, setEntryType] = useState<EntryCategory | "any">("any");
  const [count, setCount] = useState(3);
  const [request, setRequest] = useState("");
  const [language, setLanguage] = useState<RecipeLanguage>(props.defaultLanguage);
  const [providerRef, setProviderRef] = useState("local");
  const [running, setRunning] = useState(false);
  const [queue, setQueue] = useState<number | null>(null);
  const [live, setLive] = useState("");
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [editing, setEditing] = useState<{ index: number; draft: EntryDraft } | null>(null);
  const [cut, setCut] = useState<{ text: string; body: Record<string, unknown> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const selected = props.entries.filter((e) => props.selectedIds.includes(e.id));

  async function run(body: Record<string, unknown>) {
    setRunning(true);
    setError(null);
    setNotice(null);
    setLive("");
    setQueue(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const res = await fetch(`/api/lorebooks/${props.lorebookId}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...body,
          chatLanguage: language,
          cardLanguage: language,
          ...(providerRef !== "local" ? { providerRef } : {}),
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(json?.error === "busy" ? "busy" : lorebookErrorKey(json?.error));
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let split;
        while ((split = buffer.indexOf("\n\n")) >= 0) {
          const chunk = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          if (!chunk.startsWith("data: ")) continue;
          const event = JSON.parse(chunk.slice(6)) as StreamEvent;
          if (event.type === "queue") setQueue(event.position);
          else if (event.type === "start") setQueue(null);
          else if (event.type === "restart") setLive("");
          else if (event.type === "token") setLive((s) => s + event.text);
          else if (event.type === "error") setError(`stream.${event.code}`);
          else if (event.type === "done") finish(event, body);
        }
      }
    } catch {
      if (!controller.signal.aborted) setError("generic");
    } finally {
      setRunning(false);
      setQueue(null);
      abort.current = null;
    }
  }

  function finish(done: Done, body: Record<string, unknown>) {
    const previous = typeof body.previous === "string" ? body.previous : "";
    // Kontynuacja: ta sama treść dalej, odpowiedź łączona do kolejnego „Kontynuuj”.
    setCut(done.truncated ? { text: previous + done.text, body } : null);
    if (body.task === "new") {
      setProposals(done.entries);
      if (done.entries.length === 0 && !done.truncated) setNotice(t("noEntries"));
    } else if (!done.truncated) {
      setNotice(t("revised", { count: done.revised.length }));
      props.onClearSelection();
      void props.onRevised();
    }
  }

  async function add(index: number, fields: EntryFields, origin: "model" | "user") {
    const proposal = proposals[index];
    if (!proposal) return;
    const res = await fetch(`/api/lorebooks/${props.lorebookId}/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...fields, origin, uncertain: proposal.uncertain }),
    });
    if (!res.ok) {
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(lorebookErrorKey(json?.error));
      return;
    }
    props.onAdded(((await res.json()) as { entry: EntryView }).entry);
    setProposals((list) => list.filter((_, i) => i !== index));
    setEditing(null);
  }

  async function addAll() {
    for (let i = proposals.length - 1; i >= 0; i--) await add(i, proposals[i]!.fields, "model");
  }

  function revise(command: string) {
    let text = command;
    if (command === "fix the review issues") {
      const lines = props.issues
        .filter(
          (i) =>
            i.entry !== undefined && props.selectedIds.includes(props.entries[i.entry]?.id ?? ""),
        )
        .map((i) => `- ${props.entries[i.entry!]?.name}: ${i.code}${i.key ? ` (${i.key})` : ""}`);
      if (lines.length > 0) text = `${command}\n${lines.join("\n")}`;
    }
    if (request.trim()) text = `${text}\n${request.trim()}`;
    void run({ task: "revise", selectedIds: props.selectedIds, request: text });
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border p-4">
      <h2 className="font-heading text-lg font-semibold">{t("title")}</h2>
      <p className="text-xs text-muted-foreground">{t("hint")}</p>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-type`}>{t("type")}</Label>
          <select
            id={`${ids}-type`}
            className={SELECT}
            value={entryType}
            onChange={(e) => setEntryType(e.target.value as EntryCategory | "any")}
          >
            <option value="any">{t("any")}</option>
            {entryCategories.map((c) => (
              <option key={c} value={c}>
                {tl(`categories.${c}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-count`}>{t("count")}</Label>
          <select
            id={`${ids}-count`}
            className={SELECT}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          >
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-language`}>{t("language")}</Label>
          <select
            id={`${ids}-language`}
            className={SELECT}
            value={language}
            onChange={(e) => setLanguage(e.target.value as RecipeLanguage)}
          >
            {recipeLanguages.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {props.providerOptions.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-provider`}>{t("provider")}</Label>
          <select
            id={`${ids}-provider`}
            className={SELECT}
            value={providerRef}
            onChange={(e) => setProviderRef(e.target.value)}
          >
            <option value="local">{t("providerLocal")}</option>
            {props.providerOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.model})
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-request`}>{t("request")}</Label>
        <Textarea
          id={`${ids}-request`}
          value={request}
          maxLength={1500}
          rows={2}
          className="text-sm"
          placeholder={t("requestPlaceholder")}
          onChange={(e) => setRequest(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          {selected.length > 0 ? t("selected", { count: selected.length }) : t("selectHint")}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={running}
          onClick={() =>
            void run({
              task: "new",
              entryType,
              count,
              selectedIds: props.selectedIds,
              ...(request.trim() ? { request: request.trim() } : {}),
            })
          }
        >
          {t("generate")}
        </Button>
        {selected.length > 0 &&
          REVISE_COMMANDS.map(([command, key]) => (
            <Button
              key={key}
              size="sm"
              variant="outline"
              disabled={running}
              title={t("sendsCommand", { command })}
              onClick={() => revise(command)}
            >
              {t(`revise.${key}`)}
            </Button>
          ))}
        {running && (
          <Button size="sm" variant="destructive" onClick={() => abort.current?.abort()}>
            {t("stop")}
          </Button>
        )}
        {!running && cut && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void run({ ...cut.body, previous: cut.text })}
          >
            {t("continue")}
          </Button>
        )}
      </div>

      {queue !== null && (
        <p className="text-xs text-muted-foreground">{t("queue", { position: queue })}</p>
      )}
      {running && live && (
        <pre className="max-h-64 overflow-y-auto rounded-lg bg-muted/40 p-2 text-xs whitespace-pre-wrap">
          {live}
        </pre>
      )}
      {cut && !running && <p className="text-xs text-amber-600">{t("truncated")}</p>}
      {(error || notice) && (
        <p
          role={error ? "alert" : "status"}
          className={`text-sm ${error ? "text-destructive" : "text-muted-foreground"}`}
        >
          {error
            ? error.startsWith("stream.")
              ? t("streamError")
              : error === "busy"
                ? t("busy")
                : tl(`errors.${lorebookErrorKey(error)}`)
            : notice}
        </p>
      )}

      {proposals.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-medium">{t("proposals", { count: proposals.length })}</h3>
            <Button size="xs" onClick={() => void addAll()}>
              {t("addAll")}
            </Button>
          </div>
          <ul className="flex flex-col gap-2">
            {proposals.map((p, index) => (
              <li
                key={`${p.fields.name}-${index}`}
                className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
              >
                <p>
                  <span className="font-medium">{p.fields.name}</span>{" "}
                  <span className="text-xs text-muted-foreground">
                    {tl(`categories.${p.fields.category}`)} · {p.fields.keys.join(", ")}
                  </span>
                  {p.uncertain && (
                    <span className="ml-2 text-xs text-amber-600">{tl("flags.uncertain")}</span>
                  )}
                </p>
                {editing?.index === index ? (
                  <>
                    <EntryForm
                      draft={editing.draft}
                      onChange={(draft) => setEditing({ index, draft })}
                      tokens={null}
                    />
                    <div className="flex gap-2">
                      <Button
                        size="xs"
                        disabled={!editing.draft.content.trim()}
                        onClick={() => void add(index, fromDraft(editing.draft), "user")}
                      >
                        {t("add")}
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => setEditing(null)}>
                        {tl("cancel")}
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="whitespace-pre-wrap">{p.fields.content}</p>
                    <div className="flex gap-2">
                      <Button size="xs" onClick={() => void add(index, p.fields, "model")}>
                        {t("add")}
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => setEditing({ index, draft: toDraft(p.fields) })}
                      >
                        {t("edit")}
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => setProposals((list) => list.filter((_, i) => i !== index))}
                      >
                        {t("reject")}
                      </Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
