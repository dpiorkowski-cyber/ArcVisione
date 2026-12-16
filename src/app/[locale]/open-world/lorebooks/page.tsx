import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { LorebookCreate } from "@/components/lorebooks/lorebook-create";
import { LorebookList } from "@/components/lorebooks/lorebook-list";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { lorebookRatingOptions } from "@/lib/cards/visibility";
import { listMyLorebooks, listPublicLorebooks } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Zakładka Lorebooki (K7): moje (zalogowany) i publiczne (także gość, w granicach kategorii
// z visibility.ts). Edycja na stronie lorebooka.
export default async function LorebooksPage({
  params,
  searchParams,
}: PageProps<"/[locale]/open-world/lorebooks">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("Lorebooks");

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href="/open-world" className="text-sm text-muted-foreground hover:underline">
          ← {t("backToOpenWorld")}
        </Link>
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </header>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <Lorebooks searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function Lorebooks({
  searchParams,
}: Pick<PageProps<"/[locale]/open-world/lorebooks">, "searchParams">) {
  const query = await searchParams;
  await connection();
  const [viewer, t] = await Promise.all([getViewer(), getTranslations("Lorebooks")]);
  const signedIn = viewer.kind === "user";
  const scope = !signedIn || first(query.scope) === "public" ? "public" : "mine";
  const q = first(query.q)?.slice(0, 100) ?? "";
  const pageNumber = Number(first(query.page) ?? 1) || 1;

  const tab = (value: "mine" | "public", label: string) => (
    <Link
      href={{
        pathname: "/open-world/lorebooks",
        query: value === "public" ? { scope: value } : {},
      }}
      className={buttonVariants({ variant: scope === value ? "secondary" : "ghost", size: "sm" })}
    >
      {label}
    </Link>
  );

  return (
    <div className="flex flex-col gap-4">
      <nav className="flex gap-2">
        {signedIn && tab("mine", t("tabMine"))}
        {tab("public", t("tabPublic"))}
      </nav>

      {scope === "mine" ? (
        <>
          <LorebookCreate ratingOptions={lorebookRatingOptions(viewer)} />
          <LorebookList items={await listMyLorebooks(viewer)} empty={t("emptyMine")} />
        </>
      ) : (
        <PublicList viewer={viewer} q={q} page={pageNumber} signedIn={signedIn} />
      )}
    </div>
  );
}

async function PublicList({
  viewer,
  q,
  page,
  signedIn,
}: {
  viewer: Awaited<ReturnType<typeof getViewer>>;
  q: string;
  page: number;
  signedIn: boolean;
}) {
  const t = await getTranslations("Lorebooks");
  const result = await listPublicLorebooks(viewer, { q, page });
  const pageLink = (p: number) => ({
    pathname: "/open-world/lorebooks",
    query: { scope: "public", ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) },
  });
  return (
    <div className="flex flex-col gap-4">
      <form className="flex max-w-md gap-2" action="">
        <input type="hidden" name="scope" value="public" />
        <Input name="q" defaultValue={q} placeholder={t("search")} aria-label={t("search")} />
        <Button type="submit" variant="outline">
          {t("searchButton")}
        </Button>
      </form>
      {!signedIn && <p className="text-xs text-muted-foreground">{t("guestHint")}</p>}
      <LorebookList items={result.items} empty={t("emptyPublic")} />
      {result.pageCount > 1 && (
        <nav className="flex items-center gap-2 text-sm">
          {result.page > 1 && (
            <Link href={pageLink(result.page - 1)} className="underline">
              ← {t("prev")}
            </Link>
          )}
          <span>{t("page", { page: result.page, count: result.pageCount })}</span>
          {result.page < result.pageCount && (
            <Link href={pageLink(result.page + 1)} className="underline">
              {t("next")} →
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
