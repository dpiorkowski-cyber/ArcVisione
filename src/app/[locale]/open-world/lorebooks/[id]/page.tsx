import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { NsfwWarning } from "@/components/cards/nsfw-warning";
import { LorebookEditor } from "@/components/lorebooks/lorebook-editor";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { lorebookRatingOptions } from "@/lib/cards/visibility";
import { env } from "@/lib/env";
import { getVisibleLorebook } from "@/lib/lorebooks/store";
import { listConnections } from "@/lib/providers/store";
import { ensureRuntimeConfig } from "@/lib/recipes/loader";
import { getViewer } from "@/lib/viewer";

// Strona lorebooka: edytor (właściciel / admin) albo podgląd. Niewidoczny = 404 (visibility.ts).
// Lorebook NSFW ukryty dla każdego do kliknięcia „Odsłoń” (?reveal=1), jak karty.
export default function LorebookPage({
  params,
  searchParams,
}: PageProps<"/[locale]/open-world/lorebooks/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
      <LorebookContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function LorebookContent({
  params,
  searchParams,
}: Pick<PageProps<"/[locale]/open-world/lorebooks/[id]">, "params" | "searchParams">) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const { reveal } = await searchParams;
  await connection();
  const viewer = await getViewer();
  const book = await getVisibleLorebook(viewer, id);
  if (!book) notFound();
  await ensureRuntimeConfig();
  const t = await getTranslations("Lorebooks");
  const hidden = book.rating === "NSFW" && reveal !== "1";
  // Generator (K11): własne połączenia właściciela (bez kluczy), język wpisów = język UI.
  const providerOptions =
    viewer.kind === "user" && book.canEdit
      ? (await listConnections(viewer.userId)).map(({ id, label, model }) => ({ id, label, model }))
      : [];

  return (
    <article className="flex flex-col gap-6">
      <Link href="/open-world/lorebooks" className="text-sm text-muted-foreground hover:underline">
        ← {t("back")}
      </Link>
      {book.rating === "NSFW" && <NsfwWarning />}
      {hidden ? (
        <section className="flex flex-col items-start gap-3 rounded-xl border border-red-500/40 p-4">
          <h1 className="font-heading text-2xl font-semibold">{book.name}</h1>
          <p className="text-sm">{t("nsfwHidden")}</p>
          <Link
            href={{ pathname: `/open-world/lorebooks/${book.id}`, query: { reveal: "1" } }}
            className={buttonVariants({ variant: "outline" })}
            scroll={false}
          >
            {t("nsfwReveal")}
          </Link>
        </section>
      ) : (
        <LorebookEditor
          initial={book}
          ratingOptions={lorebookRatingOptions(viewer)}
          contextTokens={env().LOCAL_LLM_CONTEXT}
          signedIn={viewer.kind === "user"}
          defaultLanguage={locale === "pl" ? "Polish" : "English"}
          providerOptions={providerOptions}
        />
      )}
    </article>
  );
}
