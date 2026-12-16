"use client";

import { useLocale, useTranslations } from "next-intl";
import { Suspense, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

// Ścieżka (usePathname) jest znana dopiero w runtime na stronach dynamicznych,
// więc interaktywna wersja jest w <Suspense>, a w prerenderze widać nieaktywne przyciski.
export function LocaleSwitcher() {
  return (
    <Suspense fallback={<LocaleButtons disabled />}>
      <InteractiveLocaleSwitcher />
    </Suspense>
  );
}

function InteractiveLocaleSwitcher() {
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <LocaleButtons
      disabled={isPending}
      onSelect={(locale) => {
        saveAccountLocale(locale);
        startTransition(() => router.replace(pathname, { locale }));
      }}
    />
  );
}

// Zalogowanemu zapisujemy język w koncie (ten sam, co w Ustawieniach), żeby logowanie nie
// przywracało starego. Gość dostaje 401 - wybór i tak pamięta ciasteczko NEXT_LOCALE.
function saveAccountLocale(locale: Locale) {
  void fetch("/api/me/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ locale }),
  }).catch(() => {});
}

function LocaleButtons({
  disabled,
  onSelect,
}: {
  disabled: boolean;
  onSelect?: (locale: Locale) => void;
}) {
  const t = useTranslations("LocaleSwitcher");
  const current = useLocale();

  return (
    <div role="group" aria-label={t("label")} className="flex gap-1">
      {routing.locales.map((locale) => (
        <Button
          key={locale}
          size="sm"
          variant={locale === current ? "secondary" : "ghost"}
          aria-pressed={locale === current}
          title={t(locale)}
          disabled={disabled}
          onClick={() => onSelect?.(locale)}
        >
          {locale.toUpperCase()}
        </Button>
      ))}
    </div>
  );
}
