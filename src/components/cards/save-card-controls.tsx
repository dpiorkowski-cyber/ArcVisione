"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { lintCard } from "@/lib/cards/draft";
import {
  artStyleSchema,
  artStyles,
  cardRatings,
  ratingAllowed,
  type ArtStyle,
  type CardRating,
} from "@/lib/cards/rating";
import { hasPersona, type CardDraft } from "@/lib/cards/schema";
import { NsfwWarning } from "./nsfw-warning";

const selectClass =
  "h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel";

// Też na każdej <option>: opcje dziedziczą kolor z <select>, więc SAFE potrzebuje własnego.
const ratingText: Record<CardRating, string> = {
  SAFE: "text-foreground",
  ADULT: "text-orange-500",
  NSFW: "text-red-500",
};

interface Props {
  sessionId: string;
  draft: CardDraft;
  ownerKind: "guest" | "user";
  /** Kategoria sesji (domyślna kategoria karty). */
  rating: CardRating;
  /** Kategoria wybrana na starcie sesji; wyższa = uprawnienia wyłączone w trakcie sesji. */
  requestedRating: CardRating;
  /** Najostrzejsza kategoria w uprawnieniach właściciela (wybór przy zapisie). */
  maxRating: CardRating;
  /**
   * Kreator: zmiana kategorii zmienia też poziom Intimacy rozmowy (PATCH /rating). Bez tego
   * kategoria dotyczy tylko zapisu karty.
   */
  onSessionRating?: (ratings: {
    rating: CardRating;
    requestedRating: CardRating;
    maxRating: CardRating;
  }) => void;
  /** Przed zapisem: szkic na serwer (kreator świata zapisuje lorebook ze szkicu serwera). */
  beforeSave?: () => Promise<void>;
  /** Kreator świata: zapis tylko dla zalogowanego (D11a); gość może pobrać kartę. */
  accountRequired?: boolean;
  /**
   * FM Builder na karcie źródłowej (M5): wybór „Zastąp First Message” / „Dodaj jako wariant
   * startu” (`firstMessageAs`).
   */
  firstMessageChoice?: boolean;
}

/** „Zapisz kartę w galerii” - na górze ekranu kreatora, widoczne w obu zakładkach. */
export function SaveCardControls(props: Props) {
  const { sessionId, draft, ownerKind } = props;
  const c = useTranslations("Categories");
  const t = useTranslations("Card");
  const ids = useId();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<"rate_limited" | "greetings_full" | "generic" | null>(
    null,
  );
  const [visibility, setVisibility] = useState<"PUBLIC" | "PRIVATE">("PUBLIC");
  const [firstMessageAs, setFirstMessageAs] = useState<"replace" | "variant">("replace");
  const [artStyle, setArtStyle] = useState<ArtStyle | null>(null);
  // Kategoria wybrana przy zapisie (null = kategoria sesji). Decyzja autora: każda
  // w uprawnieniach; zaniżenie względem sesji = żółte ostrzeżenie.
  const [chosen, setChosen] = useState<CardRating | null>(null);
  // Kategoria z odpowiedzi serwera (409 rating_downgraded) ma pierwszeństwo przed propsami:
  // widok kreatora mógł zostać przywrócony bez odświeżenia uprawnień.
  const [fromServer, setFromServer] = useState<{
    rating: CardRating;
    requestedRating: CardRating;
  } | null>(null);
  const sessionRating = fromServer?.rating ?? props.rating;
  const requestedRating = fromServer?.requestedRating ?? props.requestedRating;
  const downgraded = !ratingAllowed(requestedRating, sessionRating);
  const allowedRatings = cardRatings.filter((r) => ratingAllowed(r, props.maxRating));
  // Wybór ponad aktualne uprawnienia (np. po ich wyłączeniu) wraca do kategorii sesji.
  const rating =
    ownerKind === "user" && chosen && ratingAllowed(chosen, props.maxRating)
      ? chosen
      : sessionRating;
  // Zmiana kategorii sesji w trakcie rozmowy: komunikat o nowym poziomie dla modelu, a po
  // obniżeniu ostrzeżenie, że karta może mieć już treści z wyższej kategorii.
  const [sessionChange, setSessionChange] = useState<{
    to: CardRating;
    loweredFrom: CardRating | null;
  } | null>(null);
  const [changeError, setChangeError] = useState(false);
  const lowered = !ratingAllowed(sessionRating, rating);

  async function changeSessionRating(next: CardRating) {
    if (!props.onSessionRating) {
      setChosen(next);
      return;
    }
    const previous = sessionRating;
    setChangeError(false);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/rating`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: next }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const ratings = (await res.json()) as {
        rating: CardRating;
        requestedRating: CardRating;
        maxRating: CardRating;
      };
      setChosen(null);
      setFromServer(null);
      props.onSessionRating(ratings);
      setSessionChange({
        to: ratings.rating,
        loweredFrom: ratingAllowed(previous, ratings.rating) ? null : previous,
      });
    } catch {
      setChangeError(true);
    }
  }

  const card = {
    name: draft.name,
    description: draft.description,
    firstMessage: draft.firstMessage,
    tags: draft.tags,
    imagePrompt: draft.imagePrompt,
    sceneHeaderModel: draft.scene.model,
    // Propozycja persony (strona karty, nie eksport). Wyczyszczona ręcznie = usunięcie.
    userPersona: hasPersona(draft.userPersona)
      ? draft.userPersona
      : draft.edited.userPersona
        ? null
        : undefined,
    ...(draft.alternateGreetings !== undefined
      ? { alternateGreetings: draft.alternateGreetings.filter((g) => g.trim()) }
      : {}),
    ...(draft.systemPrompt !== undefined ? { systemPrompt: draft.systemPrompt } : {}),
    ...(draft.postHistory !== undefined ? { postHistory: draft.postHistory } : {}),
  };
  const issues = lintCard(card);
  const canSave = !issues.includes("name_missing") && !issues.includes("description_missing");

  async function saveCard(confirmDowngrade: boolean) {
    setSaving(true);
    setSaveError(null);
    try {
      await props.beforeSave?.();
      const res = await fetch(`/api/sessions/${sessionId}/card`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          card,
          visibility,
          confirmDowngrade,
          artStyle,
          ...(ownerKind === "user" ? { rating } : {}),
          ...(props.firstMessageChoice ? { firstMessageAs } : {}),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          rating?: CardRating;
          requestedRating?: CardRating;
        };
        if (body.error === "rating_downgraded" && body.rating && body.requestedRating) {
          // Serwer wymaga potwierdzenia: pokaż ostrzeżenie i przycisk „Zapisz jako …”.
          setFromServer({ rating: body.rating, requestedRating: body.requestedRating });
        } else {
          setSaveError(
            res.status === 429
              ? "rate_limited"
              : body.error === "greetings_full"
                ? "greetings_full"
                : "generic",
          );
        }
        setSaving(false);
        return;
      }
      const { id } = (await res.json()) as { id: string };
      router.push(`/cards/${id}`);
    } catch {
      setSaveError("generic");
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-3">
      <div className="flex flex-wrap items-end gap-3">
        {ownerKind === "user" && (
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${ids}-rating`} className="text-xs">
              {t("rating")}
            </Label>
            <select
              id={`${ids}-rating`}
              value={rating}
              onChange={(e) => {
                const next = cardRatings.find((r) => r === e.target.value);
                if (next) void changeSessionRating(next);
              }}
              className={`${selectClass} ${ratingText[rating]}`}
            >
              {allowedRatings.map((r) => (
                <option key={r} value={r} className={ratingText[r]}>
                  {c(`ratings.${r}`)}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${ids}-style`} className="text-xs">
            {t("artStyle")}
          </Label>
          <select
            id={`${ids}-style`}
            value={artStyle ?? ""}
            onChange={(e) => setArtStyle(artStyleSchema.safeParse(e.target.value).data ?? null)}
            className={selectClass}
          >
            <option value="">{t("artStyleNone")}</option>
            {artStyles.map((s) => (
              <option key={s} value={s}>
                {c(`styles.${s}`)}
              </option>
            ))}
          </select>
        </div>
        {ownerKind === "user" && (
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${ids}-visibility`} className="text-xs">
              {t("visibility")}
            </Label>
            <select
              id={`${ids}-visibility`}
              value={visibility}
              onChange={(e) => setVisibility(e.target.value === "PRIVATE" ? "PRIVATE" : "PUBLIC")}
              className={selectClass}
            >
              <option value="PUBLIC">{t("visibilityPublic")}</option>
              <option value="PRIVATE">{t("visibilityPrivate")}</option>
            </select>
          </div>
        )}
        {props.firstMessageChoice && (
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${ids}-fm`} className="text-xs">
              {t("firstMessageAs")}
            </Label>
            <select
              id={`${ids}-fm`}
              value={firstMessageAs}
              onChange={(e) =>
                setFirstMessageAs(e.target.value === "variant" ? "variant" : "replace")
              }
              className={selectClass}
            >
              <option value="replace">{t("firstMessageAsReplace")}</option>
              <option value="variant">{t("firstMessageAsVariant")}</option>
            </select>
          </div>
        )}
        <Button
          disabled={!canSave || saving || (props.accountRequired && ownerKind !== "user")}
          onClick={() => void saveCard(downgraded)}
        >
          {saving
            ? t("saving")
            : downgraded
              ? t("saveDowngraded", { rating: c(`ratings.${rating}`) })
              : ownerKind === "user"
                ? t("saveCardUser")
                : t("saveCard")}
        </Button>
        <p className="text-xs text-muted-foreground">
          {!canSave
            ? t("exportBlocked")
            : ownerKind === "guest"
              ? t(props.accountRequired ? "saveWorldGuest" : "saveHintGuest")
              : null}
        </p>
      </div>
      {downgraded && (
        <p
          role="alert"
          className="rounded-lg border border-amber-500/60 px-3 py-2 text-sm text-amber-600 dark:text-amber-400"
        >
          {t("ratingDowngraded", {
            requested: c(`ratings.${requestedRating}`),
            rating: c(`ratings.${sessionRating}`),
          })}{" "}
          {/* Obniżenie zawsze kończy się na SAFE albo ADULT. */}
          {sessionRating === "SAFE"
            ? t("ratingDowngradedCheckSafe")
            : t("ratingDowngradedCheckAdult")}
        </p>
      )}
      {lowered && (
        <p
          role="alert"
          className="rounded-lg border border-amber-500/60 px-3 py-2 text-sm text-amber-600 dark:text-amber-400"
        >
          {t("ratingLowered", {
            session: c(`ratings.${sessionRating}`),
            rating: c(`ratings.${rating}`),
          })}
        </p>
      )}
      {sessionChange && (
        <p role="status" className="rounded-lg border px-3 py-2 text-sm">
          {t("ratingSessionChanged", { rating: c(`ratings.${sessionChange.to}`) })}
          {sessionChange.loweredFrom &&
            ` ${t("ratingSessionLowered", { previous: c(`ratings.${sessionChange.loweredFrom}`) })}`}
        </p>
      )}
      {changeError && (
        <p role="alert" className="text-xs text-destructive">
          {t("ratingSessionError")}
        </p>
      )}
      {rating === "NSFW" && <NsfwWarning />}
      {saveError && (
        <p role="alert" className="text-xs text-destructive">
          {t(`saveErrors.${saveError}`)}
        </p>
      )}
    </div>
  );
}
