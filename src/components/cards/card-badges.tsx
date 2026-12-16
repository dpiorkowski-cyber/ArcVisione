import { useTranslations } from "next-intl";
import type { CardKind } from "@/lib/cards/kind";
import type { CardRating, CardSize } from "@/lib/cards/rating";

/**
 * Znaczniki karty: prywatna, świat (Open World), +18 (pomarańczowy), NSFW (czerwony), Small.
 * Safe / Big / postać bez znacznika.
 */
export function CardBadges({
  visibility,
  rating,
  cardSize = "BIG",
  kind = "CHARACTER",
}: {
  visibility: string;
  rating: CardRating;
  cardSize?: CardSize;
  kind?: CardKind;
}) {
  const t = useTranslations("CardBadges");
  const c = useTranslations("Categories");
  if (visibility !== "PRIVATE" && rating === "SAFE" && cardSize === "BIG" && kind !== "WORLD")
    return null;
  return (
    <span className="flex flex-wrap gap-1 text-xs">
      {visibility === "PRIVATE" && (
        <span className="rounded border px-1 text-muted-foreground">{t("private")}</span>
      )}
      {kind === "WORLD" && (
        <span className="rounded border border-emerald-500/60 px-1 text-emerald-600 dark:text-emerald-400">
          {t("world")}
        </span>
      )}
      {rating === "ADULT" && (
        <span className="rounded border border-orange-500/60 px-1 font-medium text-orange-500">
          {c("ratings.ADULT")}
        </span>
      )}
      {rating === "NSFW" && (
        <span className="rounded border border-red-500/60 px-1 font-medium text-red-500">
          {c("ratings.NSFW")}
        </span>
      )}
      {cardSize === "SMALL" && (
        <span className="rounded border border-sky-500/60 px-1 text-sky-500">{t("small")}</span>
      )}
    </span>
  );
}
