"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

interface Props {
  locale: Locale;
  showAdult: boolean;
  showNsfw: boolean;
  /** Sformatowana data potwierdzenia pełnoletności albo null. */
  confirmedAt: string | null;
  /** Otwarte z formularza karty (nowa karta przeglądarki): podpowiedź i przycisk powrotu. */
  returnable?: boolean;
}

/** Ustawienia konta: język, +18 (z potwierdzeniem wieku) i osobno NSFW (wymaga +18). */
export function SettingsForm({
  locale,
  showAdult,
  showNsfw,
  confirmedAt,
  returnable = false,
}: Props) {
  const t = useTranslations("Settings");
  const tLocale = useTranslations("LocaleSwitcher");
  const router = useRouter();
  const pathname = usePathname();
  const ids = useId();
  const [nextLocale, setNextLocale] = useState<Locale>(locale);
  const [adult, setAdult] = useState(showAdult);
  const [nsfw, setNsfw] = useState(showNsfw);
  const [adultConfirmed, setAdultConfirmed] = useState(false);
  const [state, setState] = useState<"idle" | "pending" | "saved" | "error">("idle");

  const enabling = adult && !showAdult;
  const canSave = !enabling || adultConfirmed;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave || state === "pending") return;
    setState("pending");
    try {
      const res = await fetch("/api/me/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale: nextLocale,
          showAdult: adult,
          showNsfw: adult && nsfw,
          ...(enabling ? { confirmAdult: true } : {}),
        }),
      });
      if (!res.ok) {
        setState("error");
        return;
      }
      setState("saved");
      setAdultConfirmed(false);
      if (nextLocale !== locale) router.replace(pathname, { locale: nextLocale });
      router.refresh();
    } catch {
      setState("error");
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5 rounded-xl border p-4">
      {returnable && (
        <p className="rounded-lg border border-primary/50 px-3 py-2 text-sm">{t("returnHint")}</p>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-locale`}>{t("language")}</Label>
        <select
          id={`${ids}-locale`}
          value={nextLocale}
          onChange={(e) => setNextLocale(e.target.value as Locale)}
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel"
        >
          {routing.locales.map((l) => (
            <option key={l} value={l}>
              {tLocale(l)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${ids}-adult`}
            checked={adult}
            onCheckedChange={(checked) => {
              setAdult(checked === true);
              if (checked !== true) setNsfw(false);
            }}
          />
          <Label htmlFor={`${ids}-adult`} className="text-orange-500">
            {t("showAdult")}
          </Label>
        </div>
        <p className="text-xs text-muted-foreground">{t("showAdultHint")}</p>
        {showAdult && confirmedAt && (
          <p className="text-xs text-muted-foreground">{t("confirmedAt", { date: confirmedAt })}</p>
        )}
        {enabling && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/50 p-3">
            <Checkbox
              id={`${ids}-confirm`}
              checked={adultConfirmed}
              onCheckedChange={(checked) => setAdultConfirmed(checked === true)}
            />
            <Label htmlFor={`${ids}-confirm`} className="leading-snug">
              {t("confirmAdult")}
            </Label>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${ids}-nsfw`}
            checked={adult && nsfw}
            disabled={!adult}
            onCheckedChange={(checked) => setNsfw(checked === true)}
          />
          <Label htmlFor={`${ids}-nsfw`} className="text-red-500">
            {t("showNsfw")}
          </Label>
        </div>
        <p className="text-xs text-muted-foreground">{t("showNsfwHint")}</p>
      </div>

      {state === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      )}
      {state === "saved" && (
        <p role="status" className="text-sm text-emerald-600">
          {t("saved")}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!canSave || state === "pending"}>
          {t("save")}
        </Button>
        {returnable && (
          // Karta otwarta skryptem (window.open) z formularza karty, więc można ją zamknąć.
          <Button type="button" variant="outline" onClick={() => window.close()}>
            {t("returnClose")}
          </Button>
        )}
      </div>
    </form>
  );
}
