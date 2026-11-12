import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { creatorModes, type CreatorMode } from "@/lib/recipes/schema";

const modeKeys: Record<CreatorMode, "full" | "quick" | "firstMessage"> = {
  full: "full",
  quick: "quick",
  "first-message": "firstMessage",
};

export default function CreatePage({ params }: PageProps<"/[locale]/create">) {
  setRequestLocale(use(params).locale as Locale);
  const t = useTranslations("Modes");

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </header>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {creatorModes.map((mode) => (
          <li key={mode}>
            <Link
              href={`/create/${mode}`}
              className="flex h-full flex-col gap-2 rounded-xl border p-4 transition-colors hover:bg-muted"
            >
              <span className="font-medium">{t(`${modeKeys[mode]}.title`)}</span>
              <span className="text-sm text-muted-foreground">
                {t(`${modeKeys[mode]}.description`)}
              </span>
            </Link>
          </li>
        ))}
        {/* Bez czatu z modelem: ręcznie albo import gotowej karty z SillyTavern. */}
        <li>
          <Link
            href="/create/manual"
            className="flex h-full flex-col gap-2 rounded-xl border border-dashed p-4 transition-colors hover:bg-muted"
          >
            <span className="font-medium">{t("manual.title")}</span>
            <span className="text-sm text-muted-foreground">{t("manual.description")}</span>
          </Link>
        </li>
      </ul>
    </section>
  );
}
