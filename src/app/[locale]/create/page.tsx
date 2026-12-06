import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { modeGroups, modeMessageKeys } from "@/lib/recipes/schema";

const modeKeys = modeMessageKeys;
const TILE = "flex h-full flex-col gap-2 rounded-xl border p-4 transition-colors hover:bg-muted";

// Pracownia: kreatory nowych postaci, narzędzia do istniejących kart (i persony).
export default function CreatePage({ params }: PageProps<"/[locale]/create">) {
  setRequestLocale(use(params).locale as Locale);
  const t = useTranslations("Modes");

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </header>
      {(Object.keys(modeGroups) as (keyof typeof modeGroups)[]).map((group) => (
        <section key={group} className="flex flex-col gap-3">
          <h2 className="font-heading text-lg font-medium">{t(`groups.${group}`)}</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {modeGroups[group].map((mode) => (
              <li key={mode}>
                <Link href={`/create/${mode}`} className={TILE}>
                  <span className="font-medium">{t(`${modeKeys[mode]}.title`)}</span>
                  <span className="text-sm text-muted-foreground">
                    {t(`${modeKeys[mode]}.description`)}
                  </span>
                </Link>
              </li>
            ))}
            {/* Bez czatu z modelem: ręcznie albo import gotowej karty z SillyTavern. */}
            {group === "new" && (
              <li>
                <Link href="/create/manual" className={`${TILE} border-dashed`}>
                  <span className="font-medium">{t("manual.title")}</span>
                  <span className="text-sm text-muted-foreground">{t("manual.description")}</span>
                </Link>
              </li>
            )}
          </ul>
        </section>
      ))}
    </section>
  );
}
