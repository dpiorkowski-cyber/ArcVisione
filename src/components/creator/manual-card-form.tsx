"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState } from "react";
import { NsfwWarning } from "@/components/cards/nsfw-warning";
import { SceneHeaderControls } from "@/components/cards/scene-header-controls";
import {
  RatingPermissionNotice,
  useRefreshOnFocus,
} from "@/components/cards/rating-permission-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DescriptionEditor } from "@/components/cards/description-editor";
import { ExpandableTextarea } from "@/components/cards/expandable-textarea";
import { ScrollTopButton } from "@/components/layout/scroll-top-button";
import { useRouter } from "@/i18n/navigation";
import {
  artStyleSchema,
  artStyles,
  cardRatings,
  cardSizes,
  ratingAllowed,
  type ArtStyle,
  type CardRating,
  type CardSize,
} from "@/lib/cards/rating";
import type { CardKind } from "@/lib/cards/kind";
import { CARD_LIMITS } from "@/lib/cards/schema";
import { monogramUrl } from "@/lib/images/monogram-url";
import type { EntryFields } from "@/lib/lorebooks/schema";
import { parseTagField } from "@/lib/cards/tags";
import {
  recipeLanguages,
  recipeLanguageSchema,
  type RecipeLanguage,
} from "@/lib/recipes/languages";

// Ręczny kreator bez czatu (Faza 4.1, krok 8): pola wpisane z notatek albo wczytane z gotowej
// karty SillyTavern (PNG/JSON), obraz z pliku albo wklejony ze schowka (Ctrl+V).
// Serwer i tak przycina kategorię do uprawnień i przepuszcza obraz przez sharp.

const MAX_FILE_BYTES = 5 * 1024 * 1024;

type FormError =
  | "rating_not_allowed"
  | "invalid_input"
  | "rate_limited"
  | "image_too_large"
  | "image_unsupported"
  | "image_invalid"
  | "import_too_large"
  | "import_no_card"
  | "import_invalid"
  | "generic";

const knownErrors = new Set<string>([
  "rating_not_allowed",
  "invalid_input",
  "rate_limited",
  "image_too_large",
  "image_unsupported",
  "image_invalid",
  "import_too_large",
  "import_no_card",
  "import_invalid",
]);

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel";

// Też na każdej <option>: opcje dziedziczą kolor z <select>, więc SAFE potrzebuje własnego.
const ratingText: Record<CardRating, string> = {
  SAFE: "text-foreground",
  ADULT: "text-orange-500",
  NSFW: "text-red-500",
};

/** Tagi po przecinku albo jako #hashtagi rozdzielone spacją. */
const splitTags = parseTagField;

/** Lorebook z importowanej karty (`character_book`), odsyłany przy zapisie (tylko konto). */
interface ImportedLorebook {
  name: string;
  description: string;
  entries: { fields: EntryFields; stExtra: Record<string, unknown> }[];
  skipped: number;
}

/** Pola karty V2 spoza formularza, zachowywane z importu (warianty startu, narrator). */
interface ImportedExtra {
  alternateGreetings?: string[];
  systemPrompt?: string;
  postHistory?: string;
}

interface Props {
  ownerKind: "guest" | "user";
  /** Najostrzejsza kategoria, jaką może ustawić oglądający (gość: SAFE). */
  maxRating: CardRating;
}

export function ManualCardForm({ ownerKind, maxRating }: Props) {
  const t = useTranslations("ManualCard");
  const tc = useTranslations("Card");
  const c = useTranslations("Categories");
  const locale = useLocale();
  const router = useRouter();
  const ids = useId();

  const [name, setName] = useState("");
  const [tags, setTags] = useState("");
  const [description, setDescription] = useState("");
  const [firstMessage, setFirstMessage] = useState("");
  const [imagePrompt, setImagePrompt] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [source, setSource] = useState<"manual" | "import">("manual");
  const [rating, setRating] = useState<CardRating>("SAFE");
  const [artStyle, setArtStyle] = useState<ArtStyle | null>(null);
  const [cardSize, setCardSize] = useState<CardSize>("BIG");
  const [visibility, setVisibility] = useState<"PUBLIC" | "PRIVATE">("PUBLIC");
  // Domyślnie język interfejsu (pl -> Polish); można zmienić albo ustawić „nie określono”.
  const defaultLanguage: RecipeLanguage = locale === "en" ? "English" : "Polish";
  const [language, setLanguage] = useState<RecipeLanguage | null>(defaultLanguage);
  const [busy, setBusy] = useState<"import" | "save" | null>(null);
  const [error, setError] = useState<FormError | null>(null);
  const [imported, setImported] = useState<string | null>(null);
  const [kind, setKind] = useState<CardKind>("CHARACTER");
  const [lorebook, setLorebook] = useState<ImportedLorebook | null>(null);
  const [withLorebook, setWithLorebook] = useState(true);
  const [extra, setExtra] = useState<ImportedExtra>({});

  // Wszystkie kategorie do wyboru; niedozwolona = ostrzeżenie + link do ustawień, zapis zablokowany.
  const allowed = ratingAllowed(rating, maxRating);
  useRefreshOnFocus();

  // Podgląd obrazu: lokalny URL liczony z pliku, zwalniany przy zmianie.
  const preview = useMemo(() => (image ? URL.createObjectURL(image) : null), [image]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  // Ctrl+V z obrazem w schowku ustawia obraz karty (tekst wkleja się normalnie).
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) =>
        f.type.startsWith("image/"),
      );
      if (!file) return;
      e.preventDefault();
      pickImage(file);
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  function pickImage(file: File) {
    if (file.size > MAX_FILE_BYTES) {
      setError("image_too_large");
      return;
    }
    setError(null);
    setImage(file);
  }

  async function importFile(file: File) {
    setBusy("import");
    setError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/cards/import", { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        card?: {
          name: string;
          description: string;
          firstMessage: string;
          tags: string[];
        } & ImportedExtra;
        lorebook?: ImportedLorebook | null;
      };
      if (!res.ok || !body.card) {
        setError(body.error && knownErrors.has(body.error) ? (body.error as FormError) : "generic");
        return;
      }
      setName(body.card.name);
      setDescription(body.card.description);
      setFirstMessage(body.card.firstMessage);
      setTags(body.card.tags.join(", "));
      setExtra({
        alternateGreetings: body.card.alternateGreetings,
        systemPrompt: body.card.systemPrompt,
        postHistory: body.card.postHistory,
      });
      setLorebook(body.lorebook ?? null);
      setWithLorebook(true);
      // Pola narratora = karta świata z dużym prawdopodobieństwem; typ można zmienić.
      setKind(body.card.systemPrompt || body.card.postHistory ? "WORLD" : "CHARACTER");
      setSource("import");
      setImported(file.name);
      // PNG karty ST to jednocześnie jej obraz (serwer usunie z niego chunk `chara`).
      if (file.type === "image/png" || file.name.toLowerCase().endsWith(".png")) setImage(file);
    } catch {
      setError("generic");
    } finally {
      setBusy(null);
    }
  }

  function reset() {
    setName("");
    setTags("");
    setDescription("");
    setFirstMessage("");
    setImagePrompt("");
    setImage(null);
    setSource("manual");
    setRating("SAFE");
    setArtStyle(null);
    setCardSize("BIG");
    setVisibility("PUBLIC");
    setLanguage(defaultLanguage);
    setImported(null);
    setKind("CHARACTER");
    setLorebook(null);
    setExtra({});
    setError(null);
    setBusy(null);
  }

  const canSave = name.trim() !== "" && description.trim() !== "" && busy === null && allowed;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    setBusy("save");
    setError(null);
    try {
      const form = new FormData();
      form.set(
        "card",
        JSON.stringify({
          card: {
            name,
            description,
            firstMessage,
            tags: splitTags(tags),
            imagePrompt,
            ...extra,
          },
          source,
          kind,
          ...(lorebook && withLorebook && ownerKind === "user"
            ? {
                lorebook: {
                  name: lorebook.name,
                  description: lorebook.description,
                  entries: lorebook.entries,
                },
              }
            : {}),
          visibility,
          rating,
          artStyle,
          cardSize,
          language,
        }),
      );
      if (image) form.set("image", image);
      const res = await fetch("/api/cards", { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !body.id) {
        setError(body.error && knownErrors.has(body.error) ? (body.error as FormError) : "generic");
        setBusy(null);
        return;
      }
      // Next.js zachowuje stan odwiedzonych stron: po zapisie formularz wraca do stanu
      // początkowego, żeby kolejna wizyta na /create/manual zaczynała od pustej karty.
      reset();
      router.push(`/cards/${body.id}`);
    } catch {
      setError("generic");
      setBusy(null);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      {/* Ustawienia karty i zapis na samej górze (decyzja autora). */}
      <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-3">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-rating`}>{t("rating")}</Label>
            <select
              id={`${ids}-rating`}
              value={rating}
              onChange={(e) => setRating(cardRatings.find((r) => r === e.target.value) ?? "SAFE")}
              className={`${selectClass} ${ratingText[rating]}`}
            >
              {cardRatings.map((r) => (
                <option key={r} value={r} className={ratingText[r]}>
                  {c(`ratings.${r}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-language`}>{t("language")}</Label>
            <select
              id={`${ids}-language`}
              value={language ?? ""}
              onChange={(e) =>
                setLanguage(recipeLanguageSchema.safeParse(e.target.value).data ?? null)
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
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-size`}>{t("size")}</Label>
            <select
              id={`${ids}-size`}
              value={cardSize}
              onChange={(e) => setCardSize(e.target.value === "SMALL" ? "SMALL" : "BIG")}
              className={selectClass}
            >
              {cardSizes.map((s) => (
                <option key={s} value={s}>
                  {c(`sizes.${s}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-style`}>{t("artStyle")}</Label>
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
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-visibility`}>{t("visibility")}</Label>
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
        </div>
        {ownerKind === "guest" && <p className="text-xs text-muted-foreground">{t("guestHint")}</p>}
        <RatingPermissionNotice
          rating={rating}
          maxRating={maxRating}
          guest={ownerKind === "guest"}
        />
        {rating === "NSFW" && allowed && <NsfwWarning />}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors.${error}`)}
          </p>
        )}
        <Button type="submit" disabled={!canSave} className="self-start">
          {busy === "save" ? t("saving") : t("save")}
        </Button>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border p-3">
        <Label htmlFor={`${ids}-import`}>{t("import")}</Label>
        <input
          id={`${ids}-import`}
          type="file"
          accept="image/png,application/json,.json"
          disabled={busy !== null}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void importFile(file);
            e.target.value = "";
          }}
          className="text-sm file:mr-3 file:rounded-md file:border file:bg-transparent file:px-2 file:py-1"
        />
        <p className="text-xs text-muted-foreground">
          {imported ? t("imported", { file: imported }) : t("importHint")}
        </p>
        <div className="flex flex-col gap-1.5 sm:max-w-xs">
          <Label htmlFor={`${ids}-kind`}>{t("kind")}</Label>
          <select
            id={`${ids}-kind`}
            value={kind}
            onChange={(e) => setKind(e.target.value === "WORLD" ? "WORLD" : "CHARACTER")}
            className={selectClass}
          >
            <option value="CHARACTER">{t("kindCharacter")}</option>
            <option value="WORLD">{t("kindWorld")}</option>
          </select>
        </div>
        {lorebook && kind === "CHARACTER" && (
          <p className="text-xs text-amber-600 dark:text-amber-400">{t("kindWorldHint")}</p>
        )}
        {lorebook && (
          <div className="flex flex-col gap-1 rounded-lg border p-2 text-sm">
            <p>{t("lorebookFound", { name: lorebook.name, count: lorebook.entries.length })}</p>
            {ownerKind === "user" ? (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={withLorebook}
                  onChange={(e) => setWithLorebook(e.target.checked)}
                />
                {t("lorebookImport")}
              </label>
            ) : (
              <p className="text-xs text-muted-foreground">{t("lorebookGuest")}</p>
            )}
          </div>
        )}
        {(extra.alternateGreetings?.length ?? 0) > 0 && (
          <p className="text-xs text-muted-foreground">
            {t("greetingsKept", { count: extra.alternateGreetings!.length })}
          </p>
        )}
      </div>

      <div className="grid gap-5 md:grid-cols-[12rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-image`}>{t("image")}</Label>
          {/* Podgląd lokalnego pliku (blob:), więc bez next/image. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview ?? monogramUrl(name)}
            alt=""
            width={512}
            height={768}
            className="aspect-[2/3] w-full rounded-xl border object-cover"
          />
          <input
            id={`${ids}-image`}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) pickImage(file);
              e.target.value = "";
            }}
            className="text-xs file:mr-2 file:rounded-md file:border file:bg-transparent file:px-2 file:py-1"
          />
          <p className="text-xs text-muted-foreground">{t("imageHint")}</p>
          {image && (
            <button
              type="button"
              className="self-start text-xs underline"
              onClick={() => setImage(null)}
            >
              {t("removeImage")}
            </button>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-name`}>{t("name")}</Label>
              <Input
                id={`${ids}-name`}
                value={name}
                maxLength={CARD_LIMITS.name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-tags`}>{t("tags")}</Label>
              <Input id={`${ids}-tags`} value={tags} onChange={(e) => setTags(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-description`}>Description</Label>
            <DescriptionEditor
              id={`${ids}-description`}
              value={description}
              maxLength={CARD_LIMITS.description}
              onChange={setDescription}
              rows={12}
              className="font-mono text-xs"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-first`}>First Message</Label>
            <ExpandableTextarea
              id={`${ids}-first`}
              value={firstMessage}
              maxLength={CARD_LIMITS.firstMessage}
              onChange={(e) => setFirstMessage(e.target.value)}
              rows={8}
              className="font-mono text-xs"
              expandLabel={tc("expand")}
              collapseLabel={tc("collapse")}
            />
            <SceneHeaderControls
              firstMessage={firstMessage}
              modelLine={null}
              onChange={setFirstMessage}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-prompt`}>{t("imagePrompt")}</Label>
            <Textarea
              id={`${ids}-prompt`}
              value={imagePrompt}
              maxLength={CARD_LIMITS.imagePrompt}
              onChange={(e) => setImagePrompt(e.target.value)}
              rows={3}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">{t("imagePromptHint")}</p>
          </div>
        </div>
      </div>
      {/* Zapis jest na górze formularza: przy długich polach szybki powrót. */}
      <ScrollTopButton className="self-start" />
    </form>
  );
}
