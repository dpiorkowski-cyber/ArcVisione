import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { GalleryItem } from "@/lib/cards/store";
import { CardBadges } from "./card-badges";
import { cardImageUrl, isBlurred } from "./card-image";

/** `reveal`: odsłonięte grafiki NSFW na tej stronie (przycisk w panelu filtrów). */
export function CardGrid({ items, reveal = false }: { items: GalleryItem[]; reveal?: boolean }) {
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {items.map((item) => (
        <li key={item.id}>
          <CardTile item={item} reveal={reveal} />
        </li>
      ))}
    </ul>
  );
}

function CardTile({ item, reveal }: { item: GalleryItem; reveal: boolean }) {
  const t = useTranslations("Gallery");
  const format = useFormatter();

  return (
    <Link
      href={`/cards/${item.id}`}
      className="group flex h-full flex-col overflow-hidden rounded-xl border transition-colors hover:bg-muted"
    >
      {/* Obraz z endpointu z kontrolą dostępu (cookie), więc bez next/image. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={cardImageUrl(item.imageKey, { blur: isBlurred(item) && !reveal })}
        alt=""
        width={512}
        height={768}
        loading="lazy"
        className="aspect-[2/3] w-full object-cover"
      />
      <div className="flex flex-1 flex-col gap-1 p-2">
        <span className="line-clamp-2 text-sm font-medium">{item.name}</span>
        <CardBadges
          visibility={item.visibility}
          rating={item.rating}
          cardSize={item.cardSize}
          kind={item.kind}
        />
        {item.tags.length > 0 && (
          <span className="line-clamp-1 text-xs text-muted-foreground">
            {item.tags.join(" · ")}
          </span>
        )}
        <span className="mt-auto flex items-center justify-between gap-1 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">
            <time dateTime={item.createdAt}>
              {format.dateTime(new Date(item.createdAt), { dateStyle: "medium" })}
            </time>
            {" · "}
            {item.ownerName ?? t("guestAuthor")}
          </span>
          {item.isAuthor && <span className="rounded bg-secondary px-1">{t("yours")}</span>}
        </span>
      </div>
    </Link>
  );
}
