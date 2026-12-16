"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { CardRating } from "@/lib/cards/rating";
import { LOREBOOK_LIMITS } from "@/lib/lorebooks/schema";
import { lorebookErrorKey, SELECT, type LorebookErrorKey } from "./entry-form";

/** Nowy pusty lorebook albo import pliku ST (World Info JSON / karta PNG z lorebookiem). */
export function LorebookCreate({ ratingOptions }: { ratingOptions: CardRating[] }) {
  const t = useTranslations("Lorebooks");
  const tc = useTranslations("Categories");
  const router = useRouter();
  const ids = useId();
  const [name, setName] = useState("");
  const [rating, setRating] = useState<CardRating>(ratingOptions[0] ?? "SAFE");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<LorebookErrorKey | null>(null);

  async function submit(kind: "new" | "import") {
    setBusy(true);
    setError(null);
    try {
      let res: Response;
      if (kind === "new") {
        res = await fetch("/api/lorebooks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, description: "", visibility: "PRIVATE", rating }),
        });
      } else {
        const form = new FormData();
        form.set("file", file!);
        form.set("rating", rating);
        if (name.trim()) form.set("name", name.trim());
        res = await fetch("/api/lorebooks/import", { method: "POST", body: form });
      }
      const json = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (!res.ok || !json?.id) {
        setError(lorebookErrorKey(json?.error));
        return;
      }
      router.push(`/open-world/lorebooks/${json.id}`);
    } catch {
      setError("generic");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border p-4">
      <h2 className="font-heading text-lg font-semibold">{t("create.title")}</h2>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-name`}>{t("name")}</Label>
          <Input
            id={`${ids}-name`}
            value={name}
            maxLength={LOREBOOK_LIMITS.name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-rating`}>{t("rating")}</Label>
          <select
            id={`${ids}-rating`}
            className={SELECT}
            value={rating}
            onChange={(e) => setRating(e.target.value as CardRating)}
          >
            {ratingOptions.map((r) => (
              <option key={r} value={r}>
                {tc(`ratings.${r}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy || !name.trim()} onClick={() => void submit("new")}>
          {t("create.new")}
        </Button>
        <span className="text-sm text-muted-foreground">{t("create.or")}</span>
        <Input
          type="file"
          accept=".json,.png,application/json,image/png"
          aria-label={t("create.file")}
          className="max-w-xs"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <Button variant="outline" disabled={busy || !file} onClick={() => void submit("import")}>
          {t("create.import")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("create.hint")}</p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${error}`)}
        </p>
      )}
    </section>
  );
}
