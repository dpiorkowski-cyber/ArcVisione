"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import type { CardVersionSummary, CardVersionView } from "@/lib/cards/versions";

// Historia zmian karty (M3): lista poprzednich wersji treści, podgląd i przywrócenie.
// Dostęp sprawdza serwer (tylko edytujący kartę); treść renderowana jako tekst.

type ListState =
  | { kind: "closed" }
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "open"; versions: CardVersionSummary[] };

export function CardHistory({ cardId }: { cardId: string }) {
  const t = useTranslations("CardHistory");
  const format = useFormatter();
  const router = useRouter();
  const [list, setList] = useState<ListState>({ kind: "closed" });
  const [preview, setPreview] = useState<CardVersionView | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function load() {
    setList({ kind: "loading" });
    try {
      const res = await fetch(`/api/cards/${cardId}/versions`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { versions: CardVersionSummary[] };
      setList({ kind: "open", versions: body.versions });
    } catch {
      setList({ kind: "error" });
    }
  }

  async function show(version: number) {
    setError(false);
    if (preview?.version === version) return setPreview(null);
    try {
      const res = await fetch(`/api/cards/${cardId}/versions/${version}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setPreview((await res.json()) as CardVersionView);
    } catch {
      setError(true);
    }
  }

  async function restore(version: number) {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/cards/${cardId}/versions/${version}`, { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      setConfirm(null);
      setPreview(null);
      router.refresh();
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const date = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold">{t("title")}</h2>
        {list.kind === "open" ? (
          <Button size="sm" variant="ghost" onClick={() => setList({ kind: "closed" })}>
            {t("hide")}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={list.kind === "loading"}
            onClick={() => void load()}
          >
            {list.kind === "loading" ? t("loading") : t("show")}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t("hint")}</p>
      {list.kind === "error" && (
        <p role="alert" className="text-xs text-destructive">
          {t("error")}
        </p>
      )}
      {list.kind === "open" && list.versions.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      )}
      {list.kind === "open" && list.versions.length > 0 && (
        <ul className="flex flex-col gap-2">
          {list.versions.map((v) => (
            <li key={v.version} className="flex flex-col gap-2 rounded-lg border p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">
                  {t("item", { version: v.version, date: date(v.savedAt), name: v.name })}
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="ghost" onClick={() => void show(v.version)}>
                    {preview?.version === v.version ? t("closePreview") : t("preview")}
                  </Button>
                  {confirm === v.version ? (
                    <>
                      <Button size="sm" disabled={busy} onClick={() => void restore(v.version)}>
                        {t("confirmRestore")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                        {t("cancel")}
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setConfirm(v.version)}>
                      {t("restore")}
                    </Button>
                  )}
                </span>
              </div>
              {confirm === v.version && (
                <p className="text-xs text-muted-foreground">{t("restoreHint")}</p>
              )}
              {preview?.version === v.version && <VersionPreview version={preview} />}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {t("error")}
        </p>
      )}
    </section>
  );
}

function VersionPreview({ version }: { version: CardVersionView }) {
  const t = useTranslations("CardHistory");
  const block = "rounded-md border bg-panel p-2 text-xs break-words whitespace-pre-wrap";
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold">{version.name}</p>
      {version.tags.length > 0 && (
        <p className="text-xs text-muted-foreground">{version.tags.join(" · ")}</p>
      )}
      <p className="text-xs font-semibold text-muted-foreground">{t("description")}</p>
      <div className={`${block} max-h-64 overflow-auto font-mono`}>{version.description}</div>
      <p className="text-xs font-semibold text-muted-foreground">{t("firstMessage")}</p>
      <div className={`${block} max-h-48 overflow-auto`}>{version.firstMessage}</div>
      {version.alternateGreetings.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("greetings", { count: version.alternateGreetings.length })}
        </p>
      )}
    </div>
  );
}
