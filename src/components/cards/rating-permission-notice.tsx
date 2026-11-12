"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { ratingAllowed, type CardRating } from "@/lib/cards/rating";

// Ostrzeżenia przy wyborze kategorii (Faza 4.1): brak uprawnień do wybranej kategorii
// (zapis zablokowany, serwer i tak zwraca 403) oraz ryzyko zaniżenia kategorii treści NSFW.
// Ustawienia otwierają się w nowej karcie przeglądarki, więc formularz nie traci danych;
// po powrocie do tej karty `useRefreshOnFocus` odświeża uprawnienia bez resetu stanu.

/** Odświeża dane serwera (np. uprawnienia) po powrocie do karty; stan klienta zostaje. */
export function useRefreshOnFocus() {
  const router = useRouter();
  const mounted = useRef(false);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    // Powrót na stronę w tej samej karcie (widok przywrócony ze stanem): odśwież od razu.
    if (mounted.current) refresh();
    mounted.current = true;
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
}

interface Props {
  rating: CardRating;
  /** Najostrzejsza kategoria dozwolona dla oglądającego. */
  maxRating: CardRating;
  guest: boolean;
}

export function RatingPermissionNotice({ rating, maxRating, guest }: Props) {
  const t = useTranslations("Categories");
  const locale = useLocale();
  const allowed = ratingAllowed(rating, maxRating);

  function openSettings() {
    // Nowa karta otwarta skryptem: ustawienia mogą ją potem zamknąć (window.close).
    window.open(`/${locale}/${guest ? "login" : "settings?return=1"}`, "_blank");
  }

  return (
    <>
      {!allowed && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-red-500/60 p-3 text-sm"
        >
          <p className="font-medium text-red-500">
            {guest
              ? t("notAllowedGuest", { rating: t(`ratings.${rating}`) })
              : t("notAllowed", { rating: t(`ratings.${rating}`) })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={openSettings}>
              {guest ? t("openLogin") : t("openSettings")}
            </Button>
            <span className="text-xs text-muted-foreground">{t("keepProgress")}</span>
          </div>
        </div>
      )}
      {maxRating !== "NSFW" && (
        <p className="rounded-lg border border-amber-500/50 px-3 py-2 text-xs text-amber-600 dark:text-amber-400">
          {t("mislabelWarning")}
        </p>
      )}
    </>
  );
}
