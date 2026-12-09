import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { cardImageUrl, isBlurred } from "@/components/cards/card-image";
import { CardBadges } from "@/components/cards/card-badges";
import { CardHistory } from "@/components/cards/card-history";
import { CardOwnerTools } from "@/components/cards/card-owner-tools";
import { CopyButton } from "@/components/cards/copy-button";
import { ForkButton } from "@/components/cards/fork-button";
import { ExpandableText } from "@/components/cards/expandable-text";
import { NsfwWarning } from "@/components/cards/nsfw-warning";
import { CardLorebookPicker } from "@/components/lorebooks/card-lorebook-picker";
import { SavePersonaButton } from "@/components/personas/save-persona-button";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { cardLineage, getVisibleCard } from "@/lib/cards/store";
import { listMyLorebooks, visibleLorebookRef } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";

// Strona karty. Niewidoczna karta (NSFW dla gościa, prywatna, usunięta) = 404.
// Karta NSFW jest rozmyta dla każdego, także dla autora: rozmyty obraz z serwera, treść
// ukryta, dopóki oglądający nie kliknie "odsłoń" (?reveal=1).
export default function CardPage({ params, searchParams }: PageProps<"/[locale]/cards/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
      <CardContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CardContent({
  params,
  searchParams,
}: Pick<PageProps<"/[locale]/cards/[id]">, "params" | "searchParams">) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  // Dane per żądanie: najpierw dynamiczne wejścia, potem `new Date()` w getVisibleCard
  // (inaczej prerender zgłasza „unstable value new Date()”).
  const { reveal, fork } = await searchParams;
  await connection();
  const viewer = await getViewer();
  const card = await getVisibleCard(viewer, id);
  if (!card) notFound();
  const hidden = isBlurred(card) && reveal !== "1";

  const t = await getTranslations("CardPage");
  const format = await getFormatter();
  // Lorebook karty tylko, gdy oglądający go widzi (visibility.ts); podpinanie: autor z kontem.
  const lorebook = card.lorebookId ? await visibleLorebookRef(viewer, card.lorebookId) : null;
  const canAttach = card.canEdit && viewer.kind === "user";
  const myLorebooks = canAttach ? await listMyLorebooks(viewer) : [];
  // Atrybucja forka: źródło tylko widoczne, licznik tylko widocznych forków (visibility.ts).
  const lineage = await cardLineage(viewer, card);

  return (
    <article className="flex flex-col gap-6">
      <Link href="/" className="text-sm text-muted-foreground hover:underline">
        ← {t("back")}
      </Link>

      {/* Narzędzia autora („To Twoja karta”) na samej górze strony. */}
      {(card.isAuthor || card.canEdit) && <CardOwnerTools card={card} />}

      <div className="grid gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          {/* Obraz z endpointu z kontrolą dostępu (cookie), więc bez next/image. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={cardImageUrl(card, { blur: hidden })}
            alt={t("imageAlt", { name: card.name })}
            width={512}
            height={768}
            className="aspect-[2/3] w-full max-w-64 rounded-xl border object-cover"
          />
          <div className="flex flex-wrap gap-2">
            <a href={`/api/cards/${card.id}/export?format=png`} className={buttonVariants()}>
              {t("downloadPng")}
            </a>
            <a
              href={`/api/cards/${card.id}/export?format=json`}
              className={buttonVariants({ variant: "outline" })}
            >
              {t("downloadJson")}
            </a>
            <a
              href={`/api/cards/${card.id}/export?format=json-v3`}
              className={buttonVariants({ variant: "outline" })}
            >
              {t("downloadJsonV3")}
            </a>
          </div>
          <p className="text-xs text-muted-foreground">{t("downloadHint")}</p>
          <Link
            href={{ pathname: "/create/first-message", query: { card: card.id } }}
            className={buttonVariants({ variant: "secondary" })}
          >
            {t("firstMessageBuilder")}
          </Link>
          <p className="text-xs text-muted-foreground">
            {card.isAuthor && card.canEdit
              ? t("firstMessageBuilderOwn")
              : t("firstMessageBuilderFork")}
          </p>
          <Link
            href={{ pathname: "/create/modify", query: { card: card.id } }}
            className={buttonVariants({ variant: "secondary" })}
          >
            {t("modify")}
          </Link>
          <p className="text-xs text-muted-foreground">
            {card.isAuthor && card.canEdit ? t("modifyHint") : t("modifyHintFork")}
          </p>
          {viewer.kind === "user" ? <ForkButton cardId={card.id} /> : null}
          <p className="text-xs text-muted-foreground">
            {viewer.kind === "user" ? t("forkHint") : t("forkGuest")}
          </p>
          {card.cardSize === "BIG" && (
            <>
              <Link
                href={{ pathname: "/create/compress", query: { card: card.id } }}
                className={buttonVariants({ variant: "secondary" })}
              >
                {t("compress")}
              </Link>
              <p className="text-xs text-muted-foreground">{t("compressHint")}</p>
            </>
          )}
          {(lorebook || canAttach) && (
            <section className="mt-2 flex flex-col gap-2 rounded-xl border p-3">
              <h2 className="font-heading font-semibold">{t("lorebook")}</h2>
              {lorebook ? (
                <>
                  <Link
                    href={`/open-world/lorebooks/${lorebook.id}`}
                    className="text-sm underline underline-offset-4"
                  >
                    {t("lorebookLink", { name: lorebook.name, count: lorebook.entryCount })}
                  </Link>
                  <a
                    href={`/api/lorebooks/${lorebook.id}/export`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    {t("lorebookDownload")}
                  </a>
                  <p className="text-xs text-muted-foreground">{t("lorebookHint")}</p>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">{t("lorebookNone")}</p>
              )}
              {canAttach && (
                <CardLorebookPicker
                  cardId={card.id}
                  currentId={card.lorebookId}
                  options={myLorebooks.map((b) => ({ id: b.id, name: b.name }))}
                />
              )}
            </section>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <header className="flex flex-col gap-1">
            <h1 className="font-heading text-2xl font-semibold">{card.name}</h1>
            <p className="text-sm text-muted-foreground">
              {t("meta", {
                date: format.dateTime(new Date(card.createdAt), { dateStyle: "medium" }),
                author: card.ownerName ?? t("guestAuthor"),
                version: card.version,
              })}
            </p>
            {(lineage.source || lineage.forkCount > 0) && (
              <p className="text-sm text-muted-foreground">
                {lineage.source && (
                  <>
                    {t("forkedFrom")}{" "}
                    <Link
                      href={`/cards/${lineage.source.id}`}
                      className="underline underline-offset-4"
                    >
                      {lineage.source.name}
                    </Link>
                  </>
                )}
                {lineage.source && lineage.forkCount > 0 && " · "}
                {lineage.forkCount > 0 && t("forkCount", { count: lineage.forkCount })}
              </p>
            )}
            {fork === "nolore" && (
              <p role="status" className="text-sm text-muted-foreground">
                {t("forkNoLorebook")}
              </p>
            )}
            <CardBadges
              visibility={card.visibility}
              rating={card.rating}
              cardSize={card.cardSize}
              kind={card.kind}
            />
            {card.tags.length > 0 && (
              <ul className="flex flex-wrap gap-1.5 pt-1">
                {card.tags.map((tag) => (
                  <li key={tag}>
                    <Link
                      href={{ pathname: "/", query: { tag } }}
                      className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted"
                    >
                      {tag}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </header>

          {card.rating === "NSFW" && <NsfwWarning />}

          {hidden ? (
            <section className="flex flex-col items-start gap-3 rounded-xl border border-red-500/40 p-4">
              <p className="text-sm">{t("nsfwHidden")}</p>
              <Link
                href={{ pathname: `/cards/${card.id}`, query: { reveal: "1" } }}
                className={buttonVariants({ variant: "outline" })}
                scroll={false}
              >
                {t("nsfwReveal")}
              </Link>
            </section>
          ) : (
            <>
              {/* Kolejność: tagi (w nagłówku), Description, First Message, prompt obrazu. */}
              <section className="flex flex-col gap-2">
                <h2 className="font-heading text-lg font-semibold">{t("description")}</h2>
                <ExpandableText
                  text={card.description}
                  className="font-mono text-xs"
                  expandLabel={t("expand")}
                  collapseLabel={t("collapse")}
                />
              </section>

              <section className="flex flex-col gap-2">
                <h2 className="font-heading text-lg font-semibold">{t("firstMessage")}</h2>
                <ExpandableText
                  text={card.firstMessage || t("empty")}
                  className="text-sm"
                  expandLabel={t("expand")}
                  collapseLabel={t("collapse")}
                />
                {/* K12: persona dopasowana do tego startu (karta świata / karta z wariantami). */}
                {card.firstMessage &&
                  (card.kind === "WORLD" || card.alternateGreetings.length > 0) && (
                    <PersonaForStart cardId={card.id} start={0} label={t("personaForStart")} />
                  )}
              </section>

              {card.alternateGreetings.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h2 className="font-heading text-lg font-semibold">
                    {t("alternateGreetings", { count: card.alternateGreetings.length })}
                  </h2>
                  <p className="text-xs text-muted-foreground">{t("alternateGreetingsHint")}</p>
                  {card.alternateGreetings.map((greeting, i) => (
                    <div key={i} className="flex flex-col gap-1 rounded-lg border p-2">
                      <p className="text-xs font-semibold text-muted-foreground">
                        {t("alternateGreetingLabel", { n: i + 1 })}
                      </p>
                      <ExpandableText
                        text={greeting}
                        className="text-sm"
                        expandLabel={t("expand")}
                        collapseLabel={t("collapse")}
                      />
                      <PersonaForStart
                        cardId={card.id}
                        start={i + 1}
                        label={t("personaForStart")}
                      />
                    </div>
                  ))}
                </section>
              )}

              {card.kind === "WORLD" && (card.systemPrompt || card.postHistory) && (
                <section className="flex flex-col gap-2">
                  <h2 className="font-heading text-lg font-semibold">{t("narrator")}</h2>
                  <p className="text-xs text-muted-foreground">{t("narratorHint")}</p>
                  {card.systemPrompt && (
                    <ExpandableText
                      text={card.systemPrompt}
                      className="font-mono text-xs"
                      expandLabel={t("expand")}
                      collapseLabel={t("collapse")}
                    />
                  )}
                  {card.postHistory && (
                    <ExpandableText
                      text={card.postHistory}
                      className="font-mono text-xs"
                      expandLabel={t("expand")}
                      collapseLabel={t("collapse")}
                    />
                  )}
                </section>
              )}

              {card.imagePrompt && (
                <section className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="font-heading text-lg font-semibold">{t("imagePrompt")}</h2>
                    <CopyButton
                      text={card.imagePrompt}
                      label={t("copy")}
                      copiedLabel={t("copied")}
                    />
                  </div>
                  <div className="rounded-xl border bg-panel p-4 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
                    {card.imagePrompt}
                  </div>
                  <p className="text-xs text-muted-foreground">{t("imagePromptHint")}</p>
                </section>
              )}

              {/* Propozycja persony usera: tylko na stronie, nigdy w eksporcie karty. */}
              <section className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-heading text-lg font-semibold">{t("persona")}</h2>
                  {card.userPersona && (
                    <CopyButton
                      text={`${card.userPersona.name}\n\n${card.userPersona.description}`}
                      label={t("copy")}
                      copiedLabel={t("copied")}
                    />
                  )}
                </div>
                {card.userPersona ? (
                  <>
                    <div className="flex flex-col gap-1 rounded-xl border bg-panel p-4 text-sm leading-relaxed break-words">
                      <p className="font-semibold">{card.userPersona.name}</p>
                      <p className="whitespace-pre-wrap">{card.userPersona.description}</p>
                    </div>
                    <p className="text-xs text-muted-foreground">{t("personaHint")}</p>
                    <SavePersonaButton
                      persona={card.userPersona}
                      cardId={card.id}
                      signedIn={viewer.kind === "user"}
                    />
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("personaEmpty")}</p>
                )}
                <Link
                  href={{ pathname: "/create/persona", query: { card: card.id } }}
                  className="text-sm underline underline-offset-4"
                >
                  {t("personaCreate")}
                </Link>
              </section>

              {card.canEdit && <CardHistory cardId={card.id} />}
            </>
          )}
        </div>
      </div>
    </article>
  );
}

/** Link do kreatora persony z kartą i wybranym startem (0 = First Message, n = wariant n). */
function PersonaForStart({
  cardId,
  start,
  label,
}: {
  cardId: string;
  start: number;
  label: string;
}) {
  return (
    <Link
      href={{ pathname: "/create/persona", query: { card: cardId, start: String(start) } }}
      className="self-start text-xs underline underline-offset-4"
    >
      {label}
    </Link>
  );
}
