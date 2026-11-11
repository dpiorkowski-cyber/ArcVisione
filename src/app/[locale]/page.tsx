import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

// Strona startowa. Docelowo galeria publicznych kart (Faza 3).
export default function HomePage({ params }: PageProps<"/[locale]">) {
  // Poprawność języka sprawdza [locale]/layout.tsx (notFound dla nieznanych).
  const locale = use(params).locale as Locale;
  setRequestLocale(locale);
  const t = useTranslations("HomePage");

  return (
    <section className="flex flex-col gap-3">
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="text-lg text-muted-foreground">{t("tagline")}</p>
      <Link href="/create" className={buttonVariants({ className: "self-start" })}>
        {t("cta")}
      </Link>
      <p className="text-sm text-muted-foreground">{t("status")}</p>
    </section>
  );
}
