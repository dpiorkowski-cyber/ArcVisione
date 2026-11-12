import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { Suspense, use } from "react";
import { ManualCardForm } from "@/components/creator/manual-card-form";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { currentOwner } from "@/lib/sessions/access";
import { ownerMaxRating } from "@/lib/sessions/store";

// Ręczny kreator bez czatu i import gotowej karty z SillyTavern (Faza 4.1, krok 8).
// Statyczny segment `manual` ma pierwszeństwo przed `create/[mode]`.
export default function ManualCardPage({ params }: PageProps<"/[locale]/create/manual">) {
  setRequestLocale(use(params).locale as Locale);
  const t = useTranslations("ManualCard");
  const tf = useTranslations("StartForm");

  return (
    <section className="flex max-w-5xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href="/create" className="text-sm text-muted-foreground hover:underline">
          ← {tf("back")}
        </Link>
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </header>
      {/* Uprawnienia (kategorie, prywatność) zależą od sesji użytkownika. */}
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}>
        <FormForViewer />
      </Suspense>
    </section>
  );
}

async function FormForViewer() {
  const owner = await currentOwner();
  const ownerKind = owner?.kind === "user" ? "user" : "guest";
  return (
    <ManualCardForm ownerKind={ownerKind} maxRating={owner ? ownerMaxRating(owner) : "SAFE"} />
  );
}
