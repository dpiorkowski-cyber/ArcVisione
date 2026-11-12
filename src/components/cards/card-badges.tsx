import { useTranslations } from "next-intl";

/** Znaczniki karty: prywatna, NSFW. Nic, gdy karta publiczna i SFW. */
export function CardBadges({ visibility, nsfw }: { visibility: string; nsfw: boolean }) {
  const t = useTranslations("CardBadges");
  if (visibility !== "PRIVATE" && !nsfw) return null;
  return (
    <span className="flex flex-wrap gap-1 text-xs">
      {visibility === "PRIVATE" && (
        <span className="rounded border px-1 text-muted-foreground">{t("private")}</span>
      )}
      {nsfw && (
        <span className="rounded border border-red-500/60 px-1 font-medium text-red-600">
          {t("nsfw")}
        </span>
      )}
    </span>
  );
}
