"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { RecipeListItem } from "@/lib/recipes/admin";

interface Source {
  yaml: string;
  fileYaml: string;
  overridden: boolean;
}

type Status =
  { kind: "idle" } | { kind: "saved" } | { kind: "reset" } | { kind: "error"; detail?: string };

/** Edycja recipe (instrukcje, prompt, parametry) jako YAML, przywracanie z pliku, eksport. */
export function RecipeEditor() {
  const t = useTranslations("AdminRecipes");
  const ids = useId();
  const [recipes, setRecipes] = useState<RecipeListItem[]>([]);
  const [key, setKey] = useState<string>("");
  const [source, setSource] = useState<Source | null>(null);
  const [yaml, setYaml] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const loadList = useCallback(
    () =>
      fetch("/api/admin/recipes", { cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<{ recipes: RecipeListItem[] }>) : null))
        .then((body) => {
          if (!body) return;
          setRecipes(body.recipes);
          setKey((k) => k || body.recipes[0]?.key || "");
        })
        .catch(() => {}),
    [],
  );

  useEffect(() => {
    // Wynik ustawiany w callbacku fetch (nie synchronicznie w efekcie).
    fetch("/api/admin/recipes", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ recipes: RecipeListItem[] }>) : null))
      .then((body) => {
        if (!body) return;
        setRecipes(body.recipes);
        setKey((k) => k || body.recipes[0]?.key || "");
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    fetch(`/api/admin/recipes/${key}`, { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<Source>) : null))
      .then((body) => {
        if (cancelled || !body) return;
        setSource(body);
        setYaml(body.yaml);
        setStatus({ kind: "idle" });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key]);

  async function call(method: "PUT" | "DELETE") {
    setBusy(true);
    setStatus({ kind: "idle" });
    try {
      const res = await fetch(`/api/admin/recipes/${key}`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "PUT" ? JSON.stringify({ yaml }) : undefined,
      });
      const body = (await res.json().catch(() => ({}))) as Partial<Source> & { detail?: string };
      if (!res.ok) {
        setStatus({ kind: "error", detail: body.detail });
        return;
      }
      setSource(body as Source);
      setYaml(body.yaml ?? "");
      setStatus({ kind: method === "PUT" ? "saved" : "reset" });
      await loadList();
    } catch {
      setStatus({ kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  function exportAll() {
    // Każdy recipe jako osobny plik YAML (bez zależności do archiwów zip).
    recipes.forEach((r, i) => {
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = `/api/admin/recipes/${r.key}/export`;
        a.download = "";
        a.click();
      }, i * 300);
    });
  }

  const current = recipes.find((r) => r.key === key);
  const dirty = source !== null && yaml !== source.yaml;

  const stale = recipes.filter((r) => r.fileNewer);

  return (
    <div className="flex flex-col gap-4">
      {/* Po aktualizacji aplikacji: nadpisania z panelu starsze niż pliki (zmiany z plików nie działają). */}
      {stale.length > 0 && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm"
        >
          <p>{t("staleWarning")}</p>
          <ul className="flex flex-wrap gap-2">
            {stale.map((r) => (
              <li key={r.key}>
                <Button
                  type="button"
                  size="xs"
                  variant={r.key === key ? "secondary" : "outline"}
                  disabled={busy}
                  onClick={() => {
                    if (r.key === key || !dirty || window.confirm(t("discardConfirm"))) {
                      setKey(r.key);
                    }
                  }}
                >
                  {t("staleItem", { title: r.title, current: r.version, file: r.fileVersion })}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-recipe`}>{t("recipe")}</Label>
          <select
            id={`${ids}-recipe`}
            value={key}
            disabled={busy}
            onChange={(e) => {
              if (dirty && !window.confirm(t("discardConfirm"))) return;
              setKey(e.target.value);
            }}
            className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-panel"
          >
            {recipes.map((r) => (
              <option key={r.key} value={r.key}>
                {r.fileNewer ? "⚠ " : ""}
                {r.title} ({r.version})
              </option>
            ))}
          </select>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={exportAll}>
          {t("exportAll")}
        </Button>
      </div>

      {current && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {current.overridden ? (
            <Badge>{t("overridden")}</Badge>
          ) : (
            <Badge variant="outline">{t("fromFile")}</Badge>
          )}
          <span className="text-muted-foreground">
            {t("versions", { current: current.version, file: current.fileVersion })}
          </span>
        </div>
      )}

      <Textarea
        aria-label={t("yaml")}
        value={yaml}
        onChange={(e) => setYaml(e.target.value)}
        spellCheck={false}
        rows={30}
        className="max-h-[70vh] overflow-y-auto font-mono text-xs"
      />
      <p className="text-xs text-muted-foreground">{t("hint")}</p>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={busy || !dirty} onClick={() => void call("PUT")}>
          {t("save")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !source?.overridden}
          onClick={() => {
            if (window.confirm(t("resetConfirm"))) void call("DELETE");
          }}
        >
          {t("reset")}
        </Button>
        {key && (
          <a
            href={`/api/admin/recipes/${key}/export`}
            download
            className="text-sm underline underline-offset-4"
          >
            {t("export")}
          </a>
        )}
        <span role="status" className="text-sm">
          {status.kind === "saved" && t("saved")}
          {status.kind === "reset" && t("resetDone")}
        </span>
      </div>
      {status.kind === "error" && (
        <div role="alert" className="flex flex-col gap-1 text-sm text-destructive">
          <span>{t("error")}</span>
          {status.detail && (
            <pre className="font-mono text-xs whitespace-pre-wrap">{status.detail}</pre>
          )}
        </div>
      )}
    </div>
  );
}
