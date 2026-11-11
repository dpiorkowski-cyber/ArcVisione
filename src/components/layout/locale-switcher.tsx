"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

export function LocaleSwitcher() {
  const t = useTranslations("LocaleSwitcher");
  const current = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function switchTo(locale: Locale) {
    startTransition(() => router.replace(pathname, { locale }));
  }

  return (
    <div role="group" aria-label={t("label")} className="flex gap-1">
      {routing.locales.map((locale) => (
        <Button
          key={locale}
          size="sm"
          variant={locale === current ? "secondary" : "ghost"}
          aria-pressed={locale === current}
          title={t(locale)}
          disabled={isPending}
          onClick={() => switchTo(locale)}
        >
          {locale.toUpperCase()}
        </Button>
      ))}
    </div>
  );
}
