import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { SettingsForm } from "@/components/account/settings-form";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/viewer";

export default async function SettingsPage({
  params,
  searchParams,
}: PageProps<"/[locale]/settings">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("Settings");

  return (
    <section className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      </header>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}>
        <Settings searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

/** `?return=1`: otwarte z formularza karty w nowej karcie przeglądarki (przycisk powrotu). */
async function Settings({ searchParams }: Pick<PageProps<"/[locale]/settings">, "searchParams">) {
  const returnable = (await searchParams).return === "1";
  const [user, t, format] = await Promise.all([
    getCurrentUser(),
    getTranslations("Settings"),
    getFormatter(),
  ]);
  if (!user) {
    return (
      <p className="text-muted-foreground">
        {t("loginRequired")}{" "}
        <Link href="/login" className="underline">
          {t("loginLink")}
        </Link>
      </p>
    );
  }
  const extra = await db.user.findUnique({
    where: { id: user.id },
    select: { adultConfirmedAt: true },
  });

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">{t("username")}</dt>
        <dd>{user.username}</dd>
        <dt className="text-muted-foreground">{t("email")}</dt>
        <dd className="break-all">{user.email}</dd>
      </dl>
      <SettingsForm
        locale={user.locale}
        showAdult={user.showAdult}
        showNsfw={user.showNsfw}
        returnable={returnable}
        confirmedAt={
          extra?.adultConfirmedAt
            ? format.dateTime(extra.adultConfirmedAt, { dateStyle: "medium" })
            : null
        }
      />
      <Link
        href="/settings/providers"
        className="flex flex-col gap-1 rounded-xl border p-4 hover:bg-muted"
      >
        <span className="font-medium">{t("providersLink")}</span>
        <span className="text-xs text-muted-foreground">{t("providersHint")}</span>
      </Link>
    </div>
  );
}
