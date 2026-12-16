"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { lorebookErrorKey, SELECT, type LorebookErrorKey } from "./entry-form";

/**
 * Podpięcie własnego lorebooka do karty (D1b, PUT /api/cards/[id]/lorebook). Cudzy publiczny
 * lorebook najpierw kopiuje się do swoich (D2b). Kategoria karty >= lorebooka sprawdza API.
 */
export function CardLorebookPicker({
  cardId,
  currentId,
  options,
}: {
  cardId: string;
  currentId: string | null;
  options: { id: string; name: string }[];
}) {
  const t = useTranslations("Lorebooks");
  const router = useRouter();
  const ids = useId();
  const [value, setValue] = useState(currentId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<LorebookErrorKey | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/cards/${cardId}/lorebook`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lorebookId: value || null }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(lorebookErrorKey(json?.error));
        return;
      }
      router.refresh();
    } catch {
      setError("generic");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${ids}-book`}>{t("attach.label")}</Label>
      <div className="flex gap-2">
        <select
          id={`${ids}-book`}
          className={SELECT}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        >
          <option value="">{t("attach.none")}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || value === (currentId ?? "")}
          onClick={() => void save()}
        >
          {t("save")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("attach.hint")}</p>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {t(`errors.${error}`)}
        </p>
      )}
    </div>
  );
}
