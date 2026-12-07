import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { Gallery } from "@/components/cards/gallery";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

// Zakładka Open World RPG (D1, D11e): opis, rozwijany Help (statyczny, słowniki pl/en),
// wejścia (kreatory świata, lorebooki, persona) i galeria kart świata (`WORLD` z widocznym
// lorebookiem, warunek w galleryCardsWhere).

type HelpSection = { title: string; body: string[] };

export default async function OpenWorldPage({
  params,
  searchParams,
}: PageProps<"/[locale]/open-world">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("OpenWorld");
  const help = t.raw("help.sections") as HelpSection[];

  const entries = [
    { href: "/create/world", title: t("entries.world"), hint: t("entries.worldHint") },
    { href: "/create/world-quick", title: t("entries.quick"), hint: t("entries.quickHint") },
    {
      href: "/open-world/lorebooks",
      title: t("entries.lorebooks"),
      hint: t("entries.lorebooksHint"),
    },
    { href: "/create/persona", title: t("entries.persona"), hint: t("entries.personaHint") },
  ] as const;

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="max-w-3xl text-muted-foreground">{t("intro")}</p>
      </header>

      <details className="max-w-3xl rounded-xl border p-4">
        <summary className="cursor-pointer font-medium">{t("help.title")}</summary>
        <div className="mt-3 flex flex-col gap-2">
          {help.map((section) => (
            <details key={section.title} className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">{section.title}</summary>
              <div className="mt-2 flex flex-col gap-2 text-sm leading-relaxed">
                {section.body.map((paragraph, i) => (
                  <p key={i}>{paragraph}</p>
                ))}
              </div>
            </details>
          ))}
        </div>
      </details>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {entries.map((entry) => (
          <li key={entry.href} className="flex flex-col gap-2 rounded-xl border p-4">
            <Link href={entry.href} className={buttonVariants({ variant: "secondary" })}>
              {entry.title}
            </Link>
            <p className="text-xs text-muted-foreground">{entry.hint}</p>
          </li>
        ))}
      </ul>

      <h2 className="font-heading text-xl font-semibold">{t("gallery")}</h2>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <Gallery searchParams={searchParams} pathname="/open-world" kind="WORLD" />
      </Suspense>
    </section>
  );
}
