import { useFormatter, useTranslations } from "next-intl";
import { CardBadges } from "@/components/cards/card-badges";
import { Link } from "@/i18n/navigation";
import type { LorebookSummary } from "@/lib/lorebooks/store";

/** Lista lorebooków (moje / publiczne). Nazwy i opisy jako tekst. */
export function LorebookList({ items, empty }: { items: LorebookSummary[]; empty: string }) {
  const t = useTranslations("Lorebooks");
  const format = useFormatter();
  if (items.length === 0) return <p className="text-muted-foreground">{empty}</p>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((book) => (
        <li key={book.id} className="flex flex-col gap-1 rounded-xl border p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Link
              href={`/open-world/lorebooks/${book.id}`}
              className="font-heading font-semibold underline-offset-4 hover:underline"
            >
              {book.name}
            </Link>
            <CardBadges visibility={book.visibility} rating={book.rating} />
          </div>
          <p className="text-xs text-muted-foreground">
            {t("meta", {
              author: book.ownerName,
              count: book.entryCount,
              date: format.dateTime(new Date(book.updatedAt), { dateStyle: "medium" }),
            })}
          </p>
          {book.source && (
            <p className="text-xs text-muted-foreground">
              {t("source.copyShort", { name: book.source.name, author: book.source.ownerName })}
            </p>
          )}
          {book.description && (
            <p className="line-clamp-3 text-sm whitespace-pre-wrap">{book.description}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
