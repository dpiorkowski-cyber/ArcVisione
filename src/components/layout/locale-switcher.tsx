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
      onSelect={(locale) => startTransition(() => router.replace(pathname, { locale }))}
    />
  );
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
