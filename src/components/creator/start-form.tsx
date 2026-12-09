"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { NsfwWarning } from "@/components/cards/nsfw-warning";
import {
  RatingPermissionNotice,
  useRefreshOnFocus,
} from "@/components/cards/rating-permission-notice";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { cardRatings, intimacyForRating, ratingAllowed, type CardRating } from "@/lib/cards/rating";
import {
  sceneHeaderStyles,
  sceneHeaderStyleSchema,
  sceneStyleOf,
  sceneVariants,
  type SceneHeaderStyle,
  type SceneVariant,
} from "@/lib/cards/scene-header";
import { recipeLanguages, type RecipeLanguage } from "@/lib/recipes/languages";
import { isWorldMode, type CreatorMode } from "@/lib/recipes/schema";

type FormError =
  | "rating_not_allowed"
  | "invalid_input"
  | "rate_limited"
  | "forbidden_origin"
  | "not_found"
  | "import_too_large"
  | "import_no_card"
  | "import_invalid"
  | "generic";

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel";

const ratingText: Record<CardRating, string> = {
  SAFE: "",
  ADULT: "text-orange-500",
  NSFW: "text-red-500",
};
const ratingBorder: Record<CardRating, string> = {
  SAFE: "border-primary",
  ADULT: "border-orange-500",
  NSFW: "border-red-500",
};

export interface SourceOption {
  id: string;
  name: string;
  /** Kategoria karty: modyfikator domyślnie pracuje w kategorii źródła. */
  rating?: CardRating;
  /** false = karta innego użytkownika (zapis jako fork); pokazywana osobno, nie na liście. */
  own?: boolean;
  /** Styl znacznika sceny w First Message karty: domyślny styl w formularzu. */
  sceneStyle?: SceneHeaderStyle;
}

/** Własne połączenie API do wyboru w formularzu (bez klucza). */
export interface ProviderOption {
  id: string;
  label: string;
  model: string;
  /** Serwer w tailnecie (M7): NSFW jak na modelu lokalnym. */
  localLike?: boolean;
}

const LOCAL_REF = "local";
const SELECT_CLASS =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel";

interface Props {
  mode: CreatorMode;
  /** Parametr z requirement: user_prompt (`concept` albo `card`). */
  promptKey: "concept" | "card";
  /** Klucz tekstów pola w słowniku (kompresor: `compressCard`, modyfikator: `modifyCard`). */
  promptTextKey:
    "concept" | "card" | "compressCard" | "modifyCard" | "personaConcept" | "worldConcept";
  /** Przełączniki on/off z recipe (domyślnie off). */
  toggles?: readonly "interview"[];
  hasNsfw: boolean;
  /** Recipe ma parametr `scene_header` (znacznik sceny na początku First Message). */
  hasSceneHeader: boolean;
  /** Gość: tylko SAFE. Zalogowany: najostrzejsza dozwolona kategoria (serwer i tak weryfikuje). */
  ratingAccess: { guest: boolean; max: CardRating };
  defaultChatLanguage: RecipeLanguage;
  defaultCardLanguage: RecipeLanguage;
  /** First Message Builder: karty do wyboru ("Moje karty") i karta wskazana linkiem (galeria). */
  sourceOptions?: SourceOption[];
  initialSource?: SourceOption | null;
  /** Własne połączenia zalogowanego (Faza 5); gość: brak (tylko model lokalny). */
  providerOptions?: ProviderOption[];
  /** Kreator świata: własne lorebooki do wyboru jako lorebook startowy (tylko zalogowany). */
  lorebookOptions?: { id: string; name: string; entryCount: number }[];
  /** Persona do startu (K12): 0 = First Message, n = wariant n karty z linku. */
  initialStartScene?: number | null;
}

export function StartForm({
  mode,
  promptKey,
  promptTextKey,
  toggles = [],
  hasNsfw,
  hasSceneHeader,
  ratingAccess,
  defaultChatLanguage,
  defaultCardLanguage,
  sourceOptions = [],
  initialSource = null,
  providerOptions = [],
  lorebookOptions = [],
  initialStartScene = null,
}: Props) {
  const t = useTranslations("StartForm");
  const tc = useTranslations("Categories");
  const router = useRouter();
  const ids = useId();
  const [prompt, setPrompt] = useState("");
  const [chatLanguage, setChatLanguage] = useState<RecipeLanguage>(defaultChatLanguage);
  const [cardLanguage, setCardLanguage] = useState<RecipeLanguage>(defaultCardLanguage);
  // Modyfikator: domyślnie kategoria karty źródłowej (inaczej model „wygładziłby” kartę +18).
  const [rating, setRating] = useState<CardRating>(
    mode === "modify" ? (initialSource?.rating ?? "SAFE") : "SAFE",
  );
  // Model: lokalny albo własne połączenie. NSFW tylko na modelu lokalnym (i w tailnecie).
  const [providerRef, setProviderRef] = useState(LOCAL_REF);
  const publicProvider =
    providerRef !== LOCAL_REF && !providerOptions.find((p) => p.id === providerRef)?.localLike;
  // Fallback: gdy Lemonade jest offline, podpowiedź użycia własnego połączenia.
  const [localOffline, setLocalOffline] = useState(false);
  const hasProviders = providerOptions.length > 0;
  useEffect(() => {
    if (!hasProviders) return;
    let cancelled = false;
    fetch("/api/llm/status", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ status?: string }>) : null))
      .then((report) => {
        if (!cancelled) setLocalOffline(report?.status === "offline");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hasProviders]);
  const nsfwLocalOnly = publicProvider && ratingAccess.max === "NSFW";
  const maxRating: CardRating = nsfwLocalOnly ? "ADULT" : ratingAccess.max;
  // Niedozwolona kategoria: ostrzeżenie + ustawienia w nowej karcie, start zablokowany.
  const allowed = !hasNsfw || ratingAllowed(rating, maxRating);
  useRefreshOnFocus();
  const [source, setSourceState] = useState<SourceOption | null>(initialSource);
  // Obraz z wczytanego pliku PNG: po utworzeniu sesji trafia do szkicu (upload jak w edytorze).
  const [importedImage, setImportedImage] = useState<File | null>(null);
  function setSource(next: SourceOption | null) {
    setSourceState(next);
    if (next) setImportedImage(null);
    if (mode === "modify" && next?.rating) setRating(next.rating);
    if (next?.sceneStyle) setSceneStyle(next.sceneStyle);
  }
  // Znacznik sceny: domyślnie Modern z wartościami dopasowanymi przez model. Karta źródłowa
  // (modyfikator, FM Builder): styl jej znacznika - inaczej model zamieniał fantasy na modern.
  const [sceneStyle, setSceneStyle] = useState<SceneHeaderStyle>(
    initialSource?.sceneStyle ?? "modern",
  );
  // Wklejony First Message (modyfikator): styl z jego znacznika, dopóki autor nie wybrał sam.
  const [sceneTouched, setSceneTouched] = useState(false);
  function onPastedFirstMessage(text: string) {
    setFirstMessage(text);
    if (!sceneTouched && text.trim()) setSceneStyle(sceneStyleOf(text));
  }
  const [sceneVariant, setSceneVariant] = useState<SceneVariant>("model");
  const [toggleValues, setToggleValues] = useState<Record<string, boolean>>({});
  // Kompresor z wklejoną kartą: First Message osobno (nie idzie do modelu, zostaje bez zmian).
  // Modyfikator z wklejoną kartą: First Message osobno, idzie do modelu razem z Description.
  const compress = mode === "compress";
  const modify = mode === "modify";
  const persona = mode === "persona";
  const world = isWorldMode(mode);
  const [worldMode, setWorldMode] = useState<"inspired" | "fan">("inspired");
  const [startLorebookId, setStartLorebookId] = useState("");
  const [startScene, setStartScene] = useState<number | null>(initialStartScene);
  // Start dotyczy karty z linku; inna karta = bez sceny startu.
  const sceneActive = startScene !== null && source?.id === initialSource?.id;
  const [firstMessage, setFirstMessage] = useState("");
  // Modyfikator: co zmienić - model od razu proponuje zmiany zamiast najpierw pytać.
  const [request, setRequest] = useState("");
  const [importing, setImporting] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FormError | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Persona: koncept i karta opcjonalne (bez nich model zaczyna od pytań).
    if ((!source && !prompt.trim() && !persona) || pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          ...(source ? { sourceCardId: source.id } : {}),
          ...(compress && !source && firstMessage.trim() ? { firstMessage } : {}),
          params: {
            ...(persona
              ? prompt.trim()
                ? { concept: prompt }
                : {}
              : source
                ? {}
                : { [promptKey]: prompt }),
            ...(modify && !source && firstMessage.trim() ? { first_message: firstMessage } : {}),
            ...(modify && request.trim() ? { request } : {}),
            chat_language: chatLanguage,
            card_language: cardLanguage,
            ...(hasNsfw ? { nsfw: intimacyForRating(rating) } : {}),
            ...Object.fromEntries(toggles.map((k) => [k, toggleValues[k] ? "on" : "off"])),
            ...(hasSceneHeader ? { scene_header: sceneStyle } : {}),
            ...(world ? { world_mode: worldMode } : {}),
          },
          ...(world && startLorebookId ? { startLorebookId } : {}),
          ...(sceneActive ? { startScene } : {}),
          ...(hasSceneHeader ? { sceneVariant } : {}),
          ...(publicProvider ? { providerRef } : {}),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(
          body.error === "invalid_input" ||
            body.error === "rating_not_allowed" ||
            body.error === "rate_limited" ||
            body.error === "forbidden_origin" ||
            body.error === "not_found"
            ? body.error
            : "generic",
        );
        setPending(false);
        return;
      }
      const { id } = (await res.json()) as { id: string };
      if (!source && importedImage) {
        // Najlepszy wysiłek: gdy się nie uda, obraz można dodać ręcznie w edytorze karty.
        const image = new FormData();
        image.set("image", importedImage);
        await fetch(`/api/sessions/${id}/image`, { method: "POST", body: image }).catch(() => null);
      }
      // Stan strony zostaje zachowany przy powrocie: odblokuj formularz i wyczyść pola.
      setPending(false);
      setPrompt("");
      setFirstMessage("");
      setRequest("");
      setImportedImage(null);
      router.push(`/create/session/${id}`);
    } catch {
      setError("generic");
      setPending(false);
    }
  }

  async function importFile(file: File) {
    setImporting(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/cards/import", { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        card?: { description: string; firstMessage: string };
      };
      if (!res.ok || !body.card) {
        setError(
          body.error === "import_too_large" ||
            body.error === "import_no_card" ||
            body.error === "import_invalid"
            ? body.error
            : "generic",
        );
        return;
      }
      setSource(null);
      setPrompt(body.card.description);
      const isPng = file.type === "image/png" || file.name.toLowerCase().endsWith(".png");
      setImportedImage(isPng ? file : null);
      // Kompresor: First Message wczytanej karty zostaje bez zmian w nowej karcie Small.
      if (compress || modify) onPastedFirstMessage(body.card.firstMessage);
    } catch {
      setError("generic");
    } finally {
      setImporting(false);
    }
  }

  const isCardPrompt = promptKey === "card";
  // Wybrana karta spoza „Moich kart” (link z galerii do cudzej karty).
  const ownSourceId = source && sourceOptions.some((o) => o.id === source.id) ? source.id : "";
  const offListSource = source && !ownSourceId ? source : null;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      {(isCardPrompt || persona) && (
        <div className="flex flex-col gap-3 rounded-xl border p-3">
          <span className="text-sm font-medium">{t("source.title")}</span>
          {/* Karta innego użytkownika (z galerii): osobno, nigdy na liście „Moje karty”. */}
          {offListSource && (
            <p className="rounded-lg border border-dashed p-2 text-sm">
              {offListSource.own === false
                ? t("source.foreignSelected", { name: offListSource.name })
                : t("source.selected", { name: offListSource.name })}{" "}
              <button type="button" className="underline" onClick={() => setSource(null)}>
                {t("source.clear")}
              </button>
            </p>
          )}
          {sourceOptions.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-source`}>{t("source.myCards")}</Label>
              <select
                id={`${ids}-source`}
                value={ownSourceId}
                onChange={(e) =>
                  setSource(sourceOptions.find((o) => o.id === e.target.value) ?? null)
                }
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel"
              >
                <option value="">{t("source.none")}</option>
                {sourceOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className={persona ? "hidden" : "flex flex-col gap-1.5"}>
            <Label htmlFor={`${ids}-import`}>{t("source.import")}</Label>
            <input
              id={`${ids}-import`}
              type="file"
              accept="image/png,application/json,.json"
              disabled={importing}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importFile(file);
                e.target.value = "";
              }}
              className="text-sm file:mr-3 file:rounded-md file:border file:bg-transparent file:px-2 file:py-1"
            />
            {importedImage && !source && (
              <p className="text-xs text-muted-foreground">{t("source.imageImported")}</p>
            )}
          </div>
          {sceneActive && (
            <p className="rounded-lg border border-dashed p-2 text-sm">
              {startScene === 0
                ? t("source.startFirst")
                : t("source.startVariant", { n: startScene ?? 0 })}{" "}
              <button type="button" className="underline" onClick={() => setStartScene(null)}>
                {t("source.clear")}
              </button>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t(modify ? "source.hintModify" : persona ? "source.hintPersona" : "source.hint")}
          </p>
        </div>
      )}

      <div className={source && !persona ? "hidden" : "flex flex-col gap-2"}>
        <Label htmlFor={`${ids}-prompt`}>{t(`${promptTextKey}.label`)}</Label>
        <Textarea
          id={`${ids}-prompt`}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t(`${promptTextKey}.placeholder`)}
          rows={promptKey === "card" ? 14 : 6}
          maxLength={promptKey === "card" ? 30000 : 6000}
          required={!source && !persona}
        />
        <p className="text-xs text-muted-foreground">{t(`${promptTextKey}.hint`)}</p>
      </div>

      {(compress || modify) && !source && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-first`}>
            {t(modify ? "modifyFirstMessage.label" : "compressFirstMessage.label")}
          </Label>
          <Textarea
            id={`${ids}-first`}
            value={firstMessage}
            onChange={(e) => onPastedFirstMessage(e.target.value)}
            rows={6}
            maxLength={20000}
          />
          <p className="text-xs text-muted-foreground">
            {t(modify ? "modifyFirstMessage.hint" : "compressFirstMessage.hint")}
          </p>
        </div>
      )}

      {modify && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-request`}>{t("modifyRequest.label")}</Label>
          <Textarea
            id={`${ids}-request`}
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            placeholder={t("modifyRequest.placeholder")}
            rows={4}
            maxLength={4000}
          />
          <p className="text-xs text-muted-foreground">{t("modifyRequest.hint")}</p>
        </div>
      )}

      {world && (
        <div className="flex flex-col gap-3 rounded-xl border p-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-world-mode`}>{t("world.mode")}</Label>
            <select
              id={`${ids}-world-mode`}
              value={worldMode}
              onChange={(e) => setWorldMode(e.target.value === "fan" ? "fan" : "inspired")}
              className={selectClass}
            >
              <option value="inspired">{t("world.modes.inspired")}</option>
              <option value="fan">{t("world.modes.fan")}</option>
            </select>
          </div>
          {lorebookOptions.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-lorebook`}>{t("world.lorebook")}</Label>
              <select
                id={`${ids}-lorebook`}
                value={startLorebookId}
                onChange={(e) => setStartLorebookId(e.target.value)}
                className={selectClass}
              >
                <option value="">{t("world.lorebookNone")}</option>
                {lorebookOptions.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.entryCount})
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">{t("world.lorebookHint")}</p>
            </div>
          )}
          {ratingAccess.guest && (
            <p className="text-xs text-muted-foreground">{t("world.guestHint")}</p>
          )}
        </div>
      )}

      {toggles.map((key) => (
        <label key={key} className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={toggleValues[key] === true}
            onChange={(e) => setToggleValues((v) => ({ ...v, [key]: e.target.checked }))}
            className="mt-1"
          />
          <span className="flex flex-col gap-0.5">
            <span>{t(`toggles.${key}.label`)}</span>
            <span className="text-xs text-muted-foreground">{t(`toggles.${key}.hint`)}</span>
          </span>
        </label>
      ))}

      <div className="grid gap-4 sm:grid-cols-2">
        <LanguageField
          id={`${ids}-chat`}
          label={t("chatLanguage")}
          value={chatLanguage}
          onChange={setChatLanguage}
        />
        <LanguageField
          id={`${ids}-card`}
          label={t("cardLanguage")}
          value={cardLanguage}
          onChange={setCardLanguage}
        />
      </div>

      {hasSceneHeader && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{t("sceneHeader.label")}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-scene-style`}>{t("sceneHeader.style")}</Label>
              <select
                id={`${ids}-scene-style`}
                value={sceneStyle}
                onChange={(e) => {
                  setSceneTouched(true);
                  setSceneStyle(sceneHeaderStyleSchema.catch("modern").parse(e.target.value));
                }}
                className={selectClass}
              >
                {sceneHeaderStyles.map((s) => (
                  <option key={s} value={s}>
                    {t(`sceneHeader.styles.${s}`)}
                  </option>
                ))}
              </select>
            </div>
            {sceneStyle !== "off" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-scene-variant`}>{t("sceneHeader.variant")}</Label>
                <select
                  id={`${ids}-scene-variant`}
                  value={sceneVariant}
                  onChange={(e) => setSceneVariant(e.target.value === "fixed" ? "fixed" : "model")}
                  className={selectClass}
                >
                  {sceneVariants.map((v) => (
                    <option key={v} value={v}>
                      {t(`sceneHeader.variants.${v}`)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {sceneStyle === "off" ? t("sceneHeader.hintOff") : t("sceneHeader.hint")}
          </p>
        </fieldset>
      )}

      {providerOptions.length > 0 && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-provider`}>{t("provider.label")}</Label>
          <select
            id={`${ids}-provider`}
            value={providerRef}
            onChange={(e) => setProviderRef(e.target.value)}
            className={SELECT_CLASS}
          >
            <option value={LOCAL_REF}>{t("provider.local")}</option>
            {providerOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.model})
              </option>
            ))}
          </select>
          {publicProvider && (
            <p className="text-xs text-muted-foreground">{t("provider.publicHint")}</p>
          )}
          {!publicProvider && localOffline && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/50 px-3 py-2 text-sm">
              <span>{t("provider.localOffline")}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setProviderRef(providerOptions[0].id)}
              >
                {t("provider.useConnection", { label: providerOptions[0].label })}
              </Button>
            </div>
          )}
        </div>
      )}

      {hasNsfw && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{t("rating.label")}</legend>
          {cardRatings.map((r) => {
            const enabled = ratingAllowed(r, maxRating);
            return (
              <label
                key={r}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-sm ${
                  enabled ? "" : "opacity-60"
                } ${rating === r ? ratingBorder[r] : ""}`}
              >
                <input
                  type="radio"
                  name={`${ids}-rating`}
                  value={r}
                  checked={rating === r}
                  onChange={() => setRating(r)}
                  className="mt-1"
                />
                <span className="flex flex-col gap-0.5">
                  <span className={`font-medium ${ratingText[r]}`}>{tc(`ratings.${r}`)}</span>
                  <span className="text-xs text-muted-foreground">
                    {t(`rating.descriptions.${r}`)}
                  </span>
                </span>
              </label>
            );
          })}
          {ratingAccess.max !== "NSFW" && (
            <p className="text-xs text-muted-foreground">
              {ratingAccess.guest
                ? t("rating.guestHint")
                : ratingAccess.max === "SAFE"
                  ? t("rating.safeOnlyHint")
                  : t("rating.adultOnlyHint")}
            </p>
          )}
          {nsfwLocalOnly && rating === "NSFW" ? (
            <p role="alert" className="text-sm text-destructive">
              {t("provider.nsfwLocalOnly")}
            </p>
          ) : (
            <RatingPermissionNotice
              rating={rating}
              maxRating={ratingAccess.max}
              guest={ratingAccess.guest}
            />
          )}
          {rating === "NSFW" && allowed && <NsfwWarning />}
        </fieldset>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${error}`)}
        </p>
      )}

      <Button
        type="submit"
        disabled={pending || importing || !allowed || (!source && !prompt.trim() && !persona)}
        className="self-start"
      >
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}

function LanguageField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: RecipeLanguage;
  onChange: (v: RecipeLanguage) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as RecipeLanguage)}
        className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel"
      >
        {recipeLanguages.map((l) => (
          <option key={l.value} value={l.value}>
            {l.label}
          </option>
        ))}
      </select>
    </div>
  );
}
