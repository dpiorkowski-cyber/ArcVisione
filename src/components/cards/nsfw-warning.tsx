import { useTranslations } from "next-intl";

/** Ostrzeżenie dla kart i sesji NSFW: tylko lokalny model (kreator, strona karty). */
export function NsfwWarning({ className = "" }: { className?: string }) {
  const t = useTranslations("Categories");
  return (
    <p
      role="note"
      className={`rounded-lg border border-red-500/60 px-3 py-2 text-sm font-medium text-red-500 ${className}`}
    >
      {t("nsfwWarning")}
    </p>
  );
}
