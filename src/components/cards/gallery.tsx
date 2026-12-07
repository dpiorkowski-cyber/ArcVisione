import { getTranslations } from "next-intl/server";
import { CardGrid } from "@/components/cards/card-grid";
import { FilterPanel } from "@/components/cards/filter-panel";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import { filtersQuery, parseCardFilters } from "@/lib/cards/filters";
import type { CardKind } from "@/lib/cards/kind";
import { splitTagInput } from "@/lib/cards/tags";
import { listGallery, popularTags } from "@/lib/cards/store";
import { allowedRatings } from "@/lib/cards/visibility";
import { cn } from "@/lib/utils";
import { getViewer } from "@/lib/viewer";

// Galeria publicznych kart (reguły z visibility.ts): główna (`CHARACTER`, „/”) i Open World
// (`WORLD` z widocznym lorebookiem, „/open-world”). Stan wyszukiwania i filtrów w adresie.

export type GalleryPathname = "/" | "/open-world";

type SearchParams = Record<string, string | string[] | undefined>;

function param(value: string | string[] | undefined): string | undefined {
  return (Array.isArray(value) ? value[0] : value) || undefined;
}

export async function Gallery({
  searchParams,
  pathname,
  kind,
}: {
  searchParams: Promise<SearchParams>;
  pathname: GalleryPathname;
  kind: CardKind;
}) {
  const sp = await searchParams;
  const q = param(sp.q);
  const tag = param(sp.tag);
  // Pole „Tagi”: po przecinku albo #tag #tag; karta musi mieć wszystkie.
  const tagsText = param(sp.tags)?.slice(0, 300);
  const page = Number(param(sp.page) ?? 1) || 1;
  const filters = parseCardFilters(sp);

  const viewer = await getViewer();
  const [result, tags] = await Promise.all([
    listGallery(viewer, {
      q,
      tag,
      tags: tagsText ? splitTagInput(tagsText) : [],
      page,
      filters,
      kind,
    }),
    // Propozycje tagów tylko z kart pasujących do filtrów panelu.
    popularTags(viewer, filters, 20, kind),
  ]);
  const t = await getTranslations("Gallery");

  const ratings = allowedRatings(viewer);
  const filterQuery = filtersQuery({ ...filters, reveal: false });
  const textQuery = { ...(q ? { q } : {}), ...(tagsText ? { tags: tagsText } : {}) };
  const searchQuery = { ...textQuery, ...(tag ? { tag } : {}) };
  const pageHref = (p: number) => ({
    pathname,
    query: { ...searchQuery, ...filterQuery, ...(p > 1 ? { page: String(p) } : {}) },
  });
  const hasFilters = Object.keys(filterQuery).length > 0;

  return (
    <div className="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
      <FilterPanel
        pathname={pathname}
        filters={filters}
        ratings={ratings}
        baseQuery={searchQuery}
        canReveal={ratings.includes("NSFW")}
      />
      <div className="flex min-w-0 flex-col gap-4">
        <form role="search" className="flex flex-wrap gap-2 sm:flex-nowrap" action="">
          <label htmlFor="gallery-q" className="sr-only">
            {t("search")}
          </label>
          <Input id="gallery-q" name="q" defaultValue={q} placeholder={t("searchPlaceholder")} />
          <label htmlFor="gallery-tags" className="sr-only">
            {t("tagsSearch")}
          </label>
          <Input
            id="gallery-tags"
            name="tags"
            defaultValue={tagsText}
            placeholder={t("tagsSearchPlaceholder")}
          />
          {tag && <input type="hidden" name="tag" value={tag} />}
          {Object.entries(filterQuery).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <button type="submit" className={buttonVariants({ variant: "outline" })}>
            {t("search")}
          </button>
        </form>

        {tags.length > 0 && (
          <nav aria-label={t("tags")} className="flex flex-wrap gap-1.5">
            <TagLink href={{ pathname, query: { ...textQuery, ...filterQuery } }} active={!tag}>
              {t("allTags")}
            </TagLink>
            {tags.map((name) => (
              <TagLink
                key={name}
                href={{ pathname, query: { ...textQuery, ...filterQuery, tag: name } }}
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
          <CardGrid items={result.items} reveal={filters.reveal} />
        ) : (
          <p className="rounded-xl border p-8 text-center text-muted-foreground">
            {q || tag || tagsText || hasFilters ? t("emptyFiltered") : t("empty")}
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
    </div>
  );
}

function TagLink({
  href,
  active,
  children,
}: {
  href: { pathname: GalleryPathname; query: Record<string, string> };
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
