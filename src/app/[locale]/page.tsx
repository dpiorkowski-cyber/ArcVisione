import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { CardGrid } from "@/components/cards/card-grid";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { listGallery, popularTags } from "@/lib/cards/store";
import { cn } from "@/lib/utils";
import { getViewer } from "@/lib/viewer";

// Strona startowa = galeria publicznych kart (z regułami z visibility.ts).
export default async function HomePage({ params, searchParams }: PageProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("HomePage");

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-3xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground">{t("tagline")}</p>
        </div>
        <Link href="/create" className={buttonVariants()}>
          {t("cta")}
        </Link>
      </header>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <Gallery searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

function param(value: string | string[] | undefined): string | undefined {
  return (Array.isArray(value) ? value[0] : value) || undefined;
}

async function Gallery({ searchParams }: Pick<PageProps<"/[locale]">, "searchParams">) {
  const sp = await searchParams;
  const q = param(sp.q);
  const tag = param(sp.tag);
  const page = Number(param(sp.page) ?? 1) || 1;

  const viewer = await getViewer();
  const [result, tags] = await Promise.all([
    listGallery(viewer, { q, tag, page }),
    popularTags(viewer),
  ]);
  const t = await getTranslations("Gallery");

  const pageHref = (p: number) => ({
    pathname: "/" as const,
    query: { ...(q ? { q } : {}), ...(tag ? { tag } : {}), ...(p > 1 ? { page: String(p) } : {}) },
  });

  return (
    <div className="flex flex-col gap-4">
      <form role="search" className="flex gap-2" action="">
        <label htmlFor="gallery-q" className="sr-only">
          {t("search")}
        </label>
        <Input id="gallery-q" name="q" defaultValue={q} placeholder={t("searchPlaceholder")} />
        {tag && <input type="hidden" name="tag" value={tag} />}
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          {t("search")}
        </button>
      </form>

      {tags.length > 0 && (
        <nav aria-label={t("tags")} className="flex flex-wrap gap-1.5">
          <TagLink href={{ pathname: "/", query: q ? { q } : {} }} active={!tag}>
            {t("allTags")}
          </TagLink>
          {tags.map((name) => (
            <TagLink
              key={name}
              href={{ pathname: "/", query: { ...(q ? { q } : {}), tag: name } }}
              active={tag === name}
            >
              {name}
            </TagLink>
          ))}
        </nav>
      )}

      <p className="text-sm text-muted-foreground" role="status">
        {t("count", { count: result.total })}
      </p>

      {result.items.length > 0 ? (
        <CardGrid items={result.items} />
      ) : (
        <p className="rounded-xl border p-8 text-center text-muted-foreground">
          {q || tag ? t("emptyFiltered") : t("empty")}
        </p>
      )}

      {result.pageCount > 1 && (
        <nav aria-label={t("pagination")} className="flex items-center justify-center gap-3">
          {result.page > 1 && (
            <Link
              href={pageHref(result.page - 1)}
              className={buttonVariants({ variant: "outline" })}
            >
              {t("prev")}
            </Link>
          )}
          <span className="text-sm text-muted-foreground">
            {t("page", { page: result.page, pages: result.pageCount })}
          </span>
          {result.page < result.pageCount && (
            <Link
              href={pageHref(result.page + 1)}
              className={buttonVariants({ variant: "outline" })}
            >
              {t("next")}
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}

function TagLink({
  href,
  active,
  children,
}: {
  href: { pathname: "/"; query: Record<string, string> };
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "rounded-full border px-2.5 py-0.5 text-xs transition-colors hover:bg-muted",
        active && "border-primary bg-primary text-primary-foreground hover:bg-primary/80",
      )}
    >
      {children}
    </Link>
  );
}
