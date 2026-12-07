"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { RatingPermissionNotice, useRefreshOnFocus } from "./rating-permission-notice";
import { SceneHeaderControls } from "./scene-header-controls";
import { DescriptionEditor } from "./description-editor";
import { ExpandableTextarea } from "./expandable-textarea";
import {
  artStyleSchema,
  artStyles,
  cardRatingSchema,
  cardRatings,
  type ArtStyle,
  type CardRating,
} from "@/lib/cards/rating";
import { CARD_LIMITS } from "@/lib/cards/schema";
import { parseTagField } from "@/lib/cards/tags";
import {
  recipeLanguages,
  recipeLanguageSchema,
  type RecipeLanguage,
} from "@/lib/recipes/languages";
import type { CardView } from "@/lib/cards/store";

type Mode = "idle" | "edit" | "confirmDelete";

const selectClass =
  "h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel";

/** Tagi po przecinku albo jako #hashtagi rozdzielone spacją. */
const splitTags = parseTagField;

/**
 * Narzędzia autora na stronie karty. Uprawnienia sprawdza serwer
 * (visibility.ts); tu tylko pokazujemy stan (np. koniec okna 24 h).
 */
export function CardOwnerTools({ card }: { card: CardView }) {
  const t = useTranslations("CardPage");
  const c = useTranslations("Categories");
  const format = useFormatter();
  const router = useRouter();
  const ids = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("idle");
  const [name, setName] = useState(card.name);
  const [description, setDescription] = useState(card.description);
  const [firstMessage, setFirstMessage] = useState(card.firstMessage);
  const [tags, setTags] = useState(card.tags.join(", "));
  const [imagePrompt, setImagePrompt] = useState(card.imagePrompt ?? "");
  const [greetings, setGreetings] = useState<string[]>(card.alternateGreetings);
  const [systemPrompt, setSystemPrompt] = useState(card.systemPrompt);
  const [postHistory, setPostHistory] = useState(card.postHistory);
  const world = card.kind === "WORLD";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kategoria wybrana ponad uprawnienia: nie zapisujemy, tylko pokazujemy ostrzeżenie
  // z linkiem do ustawień (nowa karta); po powrocie uprawnienia odświeżają się same.
  const [wantedRating, setWantedRating] = useState<CardRating | null>(null);
  const maxRating: CardRating = card.canChange.rating.at(-1) ?? "SAFE";
  useRefreshOnFocus();

  const until = card.guestEditUntil
    ? format.dateTime(new Date(card.guestEditUntil), { dateStyle: "medium", timeStyle: "short" })
    : null;

  if (!card.canEdit) {
    return (
      <p className="rounded-lg border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
        {t("frozen")}
      </p>
    );
  }

  async function call(input: RequestInfo, init: RequestInit): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(input, init);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(
          body.error === "not_found"
            ? t("errors.expired")
            : body.error === "rating_not_allowed"
              ? t("errors.rating_not_allowed")
              : t("errors.generic"),
        );
        return false;
      }
      return true;
    } catch {
      setError(t("errors.generic"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const ok = await call(`/api/cards/${card.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        card: {
          name,
          description,
          firstMessage,
          tags: splitTags(tags),
          imagePrompt,
          alternateGreetings: greetings,
          ...(world ? { systemPrompt, postHistory } : {}),
        },
      }),
    });
    if (ok) {
      setMode("idle");
      router.refresh();
    }
  }

  async function changeSettings(settings: {
    visibility?: "PUBLIC" | "PRIVATE";
    rating?: CardRating;
    artStyle?: ArtStyle | null;
    language?: RecipeLanguage | null;
  }) {
    const ok = await call(`/api/cards/${card.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (ok) router.refresh();
  }

  async function remove() {
    const ok = await call(`/api/cards/${card.id}`, { method: "DELETE" });
    if (ok) router.push(card.canChange.visibility ? "/me/cards" : "/");
  }

  async function upload(file: File) {
    const form = new FormData();
    form.set("image", file);
    const ok = await call(`/api/cards/${card.id}/image`, { method: "POST", body: form });
    if (fileRef.current) fileRef.current.value = "";
    if (ok) router.refresh();
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-dashed p-3">
      <p className="text-sm">{until ? t("editableUntil", { until }) : t("editable")}</p>

      {mode === "idle" && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setMode("edit")}>
            {t("edit")}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {t("changeImage")}
          </Button>
          <Button size="sm" variant="destructive" onClick={() => setMode("confirmDelete")}>
            {t("delete")}
          </Button>
        </div>
      )}

      {mode === "idle" && (
        <div className="flex flex-wrap items-center gap-4 text-sm">
          {card.canChange.visibility && (
            <div className="flex items-center gap-2">
              <Label htmlFor={`${ids}-visibility`}>{t("visibility")}</Label>
              <select
                id={`${ids}-visibility`}
                value={card.visibility}
                disabled={busy}
                onChange={(e) =>
                  void changeSettings({
                    visibility: e.target.value === "PRIVATE" ? "PRIVATE" : "PUBLIC",
                  })
                }
                className={selectClass}
              >
                <option value="PUBLIC">{t("visibilityPublic")}</option>
                <option value="PRIVATE">{t("visibilityPrivate")}</option>
              </select>
            </div>
          )}
          {card.canChange.rating.length > 0 && (
            <div className="flex items-center gap-2">
              <Label htmlFor={`${ids}-rating`}>{t("rating")}</Label>
              <select
                id={`${ids}-rating`}
                value={wantedRating ?? card.rating}
                disabled={busy}
                onChange={(e) => {
                  const rating = cardRatingSchema.parse(e.target.value);
                  if (rating === card.rating || card.canChange.rating.includes(rating)) {
                    setWantedRating(null);
                    if (rating !== card.rating) void changeSettings({ rating });
                  } else {
                    setWantedRating(rating);
                  }
                }}
                className={selectClass}
              >
                {cardRatings.map((r) => (
                  <option key={r} value={r}>
                    {c(`ratings.${r}`)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex items-center gap-2">
            <Label htmlFor={`${ids}-style`}>{t("artStyle")}</Label>
            <select
              id={`${ids}-style`}
              value={card.artStyle ?? ""}
              disabled={busy}
              onChange={(e) =>
                void changeSettings({
                  artStyle: e.target.value ? artStyleSchema.parse(e.target.value) : null,
                })
              }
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
          <div className="flex items-center gap-2">
            <Label htmlFor={`${ids}-language`}>{t("language")}</Label>
            <select
              id={`${ids}-language`}
              value={card.language ?? ""}
              disabled={busy}
              onChange={(e) =>
                void changeSettings({
                  language: recipeLanguageSchema.safeParse(e.target.value).data ?? null,
                })
              }
              className={selectClass}
            >
              <option value="">{t("languageNone")}</option>
              {recipeLanguages.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {mode === "idle" && wantedRating && card.canChange.rating.includes(wantedRating) && (
        // Uprawnienia włączone w ustawieniach (nowa karta), strona odświeżona: można zapisać.
        <Button
          size="sm"
          className="self-start"
          disabled={busy}
          onClick={() => {
            void changeSettings({ rating: wantedRating });
            setWantedRating(null);
          }}
        >
          {t("saveRating", { rating: c(`ratings.${wantedRating}`) })}
        </Button>
      )}
      {mode === "idle" && card.canChange.rating.length > 0 && (
        <RatingPermissionNotice
          rating={wantedRating ?? card.rating}
          maxRating={maxRating}
          guest={false}
        />
      )}

      {mode === "confirmDelete" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{t("confirmDelete")}</span>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove()}>
            {t("deleteConfirm")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMode("idle")}>
            {t("cancel")}
          </Button>
        </div>
      )}

      {mode === "edit" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-name`}>{t("name")}</Label>
            <Input
              id={`${ids}-name`}
              value={name}
              maxLength={CARD_LIMITS.name}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          {/* Kolejność jak na stronie karty: tagi, Description, First Message, prompt obrazu. */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-tags`}>{t("tags")}</Label>
            <Input id={`${ids}-tags`} value={tags} onChange={(e) => setTags(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-description`}>{t("description")}</Label>
            <DescriptionEditor
              id={`${ids}-description`}
              value={description}
              required
              className="font-mono text-xs"
              maxLength={CARD_LIMITS.description}
              onChange={setDescription}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-first`}>{t("firstMessage")}</Label>
            <ExpandableTextarea
              id={`${ids}-first`}
              value={firstMessage}
              rows={8}
              maxLength={CARD_LIMITS.firstMessage}
              expandLabel={t("expand")}
              collapseLabel={t("collapse")}
              onChange={(e) => setFirstMessage(e.target.value)}
            />
            <SceneHeaderControls
              firstMessage={firstMessage}
              modelLine={card.sceneHeaderModel}
              onChange={setFirstMessage}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>{t("alternateGreetings", { count: greetings.length })}</Label>
            <p className="text-xs text-muted-foreground">{t("alternateGreetingsHint")}</p>
            {greetings.map((greeting, i) => (
              <div key={i} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    {t("alternateGreetingLabel", { n: i + 1 })}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setGreetings(greetings.filter((_, j) => j !== i))}
                  >
                    {t("alternateGreetingRemove")}
                  </Button>
                </div>
                <ExpandableTextarea
                  value={greeting}
                  rows={5}
                  maxLength={CARD_LIMITS.firstMessage}
                  expandLabel={t("expand")}
                  collapseLabel={t("collapse")}
                  onChange={(e) =>
                    setGreetings(greetings.map((g, j) => (j === i ? e.target.value : g)))
                  }
                />
              </div>
            ))}
            {greetings.length < CARD_LIMITS.alternateGreetings && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="self-start"
                onClick={() => setGreetings([...greetings, ""])}
              >
                {t("alternateGreetingAdd")}
              </Button>
            )}
          </div>
          {world && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-system`}>{t("narratorSystem")}</Label>
              <Textarea
                id={`${ids}-system`}
                value={systemPrompt}
                rows={6}
                className="font-mono text-xs"
                maxLength={CARD_LIMITS.systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
              />
              <Label htmlFor={`${ids}-post`}>{t("narratorPostHistory")}</Label>
              <Textarea
                id={`${ids}-post`}
                value={postHistory}
                rows={3}
                className="font-mono text-xs"
                maxLength={CARD_LIMITS.postHistory}
                onChange={(e) => setPostHistory(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t("narratorHint")}</p>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-image-prompt`}>{t("imagePrompt")}</Label>
            <Textarea
              id={`${ids}-image-prompt`}
              value={imagePrompt}
              rows={4}
              className="font-mono text-xs"
              maxLength={CARD_LIMITS.imagePrompt}
              onChange={(e) => setImagePrompt(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy || !name.trim() || !description.trim()}>
              {t("save")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode("idle")}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
