"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { lintCard } from "@/lib/cards/draft";
import { ratingAllowed, type CardRating } from "@/lib/cards/rating";
import type { CardDraft } from "@/lib/cards/schema";
import { CardBadges } from "./card-badges";
import { NsfwWarning } from "./nsfw-warning";

interface Props {
  sessionId: string;
  draft: CardDraft;
  ownerKind: "guest" | "user";
  /** Kategoria sesji: karta zapisze się z nią (Safe / +18 / NSFW). */
  rating: CardRating;
  /** Kategoria wybrana na starcie sesji; wyższa = uprawnienia wyłączone w trakcie sesji. */
  requestedRating: CardRating;
}

/** „Zapisz kartę w galerii” - na górze ekranu kreatora, widoczne w obu zakładkach. */
export function SaveCardControls(props: Props) {
  const { sessionId, draft, ownerKind } = props;
  const c = useTranslations("Categories");
  const t = useTranslations("Card");
  const ids = useId();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<"rate_limited" | "generic" | null>(null);
  const [visibility, setVisibility] = useState<"PUBLIC" | "PRIVATE">("PUBLIC");
  // Kategoria z odpowiedzi serwera (409 rating_downgraded) ma pierwszeństwo przed propsami:
  // widok kreatora mógł zostać przywrócony bez odświeżenia uprawnień.
  const [fromServer, setFromServer] = useState<{
    rating: CardRating;
    requestedRating: CardRating;
  } | null>(null);
  const rating = fromServer?.rating ?? props.rating;
  const requestedRating = fromServer?.requestedRating ?? props.requestedRating;
  const downgraded = !ratingAllowed(requestedRating, rating);

  const card = {
    name: draft.name,
    description: draft.description,
    firstMessage: draft.firstMessage,
    tags: draft.tags,
    imagePrompt: draft.imagePrompt,
  };
  const issues = lintCard(card);
  const canSave = !issues.includes("name_missing") && !issues.includes("description_missing");

  async function saveCard(confirmDowngrade: boolean) {
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/card`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ card, visibility, confirmDowngrade }),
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
          setSaveError(res.status === 429 ? "rate_limited" : "generic");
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
            <Label htmlFor={`${ids}-visibility`} className="text-xs">
              {t("visibility")}
            </Label>
            <select
              id={`${ids}-visibility`}
              value={visibility}
              onChange={(e) => setVisibility(e.target.value === "PRIVATE" ? "PRIVATE" : "PUBLIC")}
              className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel"
            >
              <option value="PUBLIC">{t("visibilityPublic")}</option>
              <option value="PRIVATE">{t("visibilityPrivate")}</option>
            </select>
          </div>
        )}
        <Button disabled={!canSave || saving} onClick={() => void saveCard(downgraded)}>
          {saving
            ? t("saving")
            : downgraded
              ? t("saveDowngraded", { rating: c(`ratings.${rating}`) })
              : ownerKind === "user"
                ? t("saveCardUser")
                : t("saveCard")}
        </Button>
        <p className="text-xs text-muted-foreground">
          {!canSave ? t("exportBlocked") : ownerKind === "guest" ? t("saveHintGuest") : null}
        </p>
      </div>
      {rating !== "SAFE" && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          {t("ratingHint")} <CardBadges visibility="PUBLIC" rating={rating} />
        </p>
      )}
      {downgraded && (
        <p
          role="alert"
          className="rounded-lg border border-amber-500/60 px-3 py-2 text-sm text-amber-600 dark:text-amber-400"
        >
          {t("ratingDowngraded", {
            requested: c(`ratings.${requestedRating}`),
            rating: c(`ratings.${rating}`),
          })}{" "}
          {/* Obniżenie zawsze kończy się na SAFE albo ADULT. */}
          {rating === "SAFE" ? t("ratingDowngradedCheckSafe") : t("ratingDowngradedCheckAdult")}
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
