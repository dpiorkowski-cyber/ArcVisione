import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { Suspense, use } from "react";
import { StartForm, type SourceOption } from "@/components/creator/start-form";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { recipeLanguageSchema, type RecipeLanguage } from "@/lib/recipes/languages";
import { getRecipe } from "@/lib/recipes/loader";
import {
  creatorModes,
  creatorModeSchema,
  isWorldMode,
  modeMessageKeys,
  modeToRecipeKey,
  sourceCardModes,
  type CreatorMode,
} from "@/lib/recipes/schema";
import { sceneStyleOf, type SceneHeaderStyle } from "@/lib/cards/scene-header";
import { getVisibleCard, listMyCards } from "@/lib/cards/store";
import { listMyLorebooks } from "@/lib/lorebooks/store";
import { listConnections } from "@/lib/providers/store";
import { ownerMaxRating } from "@/lib/sessions/store";
import { getCurrentUser, getViewer } from "@/lib/viewer";

export function generateStaticParams() {
  return creatorModes.map((mode) => ({ mode }));
}

const modeKeys = modeMessageKeys;

// Język rozmowy domyślnie = język UI (nazwa po angielsku, bo trafia do modelu).
const uiLanguageName: Record<Locale, RecipeLanguage> = { pl: "Polish", en: "English" };

export default function StartPage({ params, searchParams }: PageProps<"/[locale]/create/[mode]">) {
  const { locale, mode: rawMode } = use(params);
  setRequestLocale(locale as Locale);
  const t = useTranslations("Modes");
  const tf = useTranslations("StartForm");

  const parsed = creatorModeSchema.safeParse(rawMode);
  if (!parsed.success) notFound();
  const mode = parsed.data;

  const recipe = getRecipe(modeToRecipeKey[mode]);
  const promptParam = recipe.parameters.find((p) => p.requirement === "user_prompt");
  const promptKey = promptParam?.key === "card" ? "card" : "concept";
  // Teksty pola: kompresor i modyfikator mają własne (karta do odchudzenia / do zmiany,
  // a nie do sceny otwierającej).
  const promptTextKey =
    mode === "compress"
      ? "compressCard"
      : mode === "modify"
        ? "modifyCard"
        : mode === "persona"
          ? "personaConcept"
          : isWorldMode(mode)
            ? "worldConcept"
            : promptKey;
  // Przełączniki on/off z recipe (Small Card: najpierw pytania).
  const toggles = (["interview"] as const).filter((key) =>
    recipe.parameters.some((p) => p.key === key),
  );
  const defaultOf = (key: string): RecipeLanguage => {
    const parsed = recipeLanguageSchema.safeParse(
      recipe.parameters.find((p) => p.key === key)?.default,
    );
    return parsed.success ? parsed.data : "English";
  };

  return (
    <section className="flex max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href="/create" className="text-sm text-muted-foreground hover:underline">
          ← {tf("back")}
        </Link>
        <h1 className="font-heading text-2xl font-semibold">{t(`${modeKeys[mode]}.title`)}</h1>
        <p className="text-muted-foreground">{t(`${modeKeys[mode]}.description`)}</p>
      </header>
      {/* Dostęp do NSFW zależy od sesji użytkownika (dane dynamiczne). */}
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
        <StartFormForViewer
          searchParams={searchParams}
          mode={mode}
          promptKey={promptKey}
          promptTextKey={promptTextKey}
          toggles={toggles}
          hasNsfw={recipe.parameters.some((p) => p.key === "nsfw")}
          hasSceneHeader={recipe.parameters.some((p) => p.key === "scene_header")}
          defaultChatLanguage={uiLanguageName[locale as Locale] ?? defaultOf("chat_language")}
          defaultCardLanguage={defaultOf("card_language")}
        />
      </Suspense>
    </section>
  );
}

type FormProps = React.ComponentProps<typeof StartForm>;

/**
 * Domyślny styl znacznika z karty źródłowej. Modyfikator: zawsze styl karty (także „brak”).
 * FM Builder pisze nową wiadomość: styl karty tylko, gdy karta ma znacznik.
 */
function sourceSceneStyle(mode: CreatorMode, style: SceneHeaderStyle) {
  return mode === "first-message" && style === "off" ? undefined : style;
}

async function StartFormForViewer({
  searchParams,
  ...props
}: Omit<
  FormProps,
  | "ratingAccess"
  | "sourceOptions"
  | "initialSource"
  | "providerOptions"
  | "lorebookOptions"
  | "initialStartScene"
> &
  Pick<PageProps<"/[locale]/create/[mode]">, "searchParams">) {
  const user = await getCurrentUser();
  // Te same reguły co na serwerze (sessions/store.ts: ownerMaxRating, model lokalny).
  const ratingAccess = {
    guest: !user,
    max: ownerMaxRating(
      user
        ? {
            kind: "user",
            userId: user.id,
            adultAllowed: user.showAdult,
            nsfwAllowed: user.showNsfw,
          }
        : { kind: "guest", guestId: "" },
    ),
  };

  // FM Builder / kompresor / modyfikator: "Moje karty" i karta z linku (?card=), tylko przez visibility.ts.
  // Kompresor: tylko karty Big (Small Card już jest odchudzona).
  let sourceOptions: SourceOption[] = [];
  let initialSource: SourceOption | null = null;
  // Persona do startu (K12): `?start=0` = First Message, `?start=n` = wariant n karty z linku.
  let initialStartScene: number | null = null;
  if (sourceCardModes.has(props.mode)) {
    const viewer = await getViewer();
    const onlyBig = props.mode === "compress";
    sourceOptions = (await listMyCards(viewer))
      .filter((c) => !onlyBig || c.cardSize === "BIG")
      .map(({ id, name, rating, sceneStyle }) => ({
        id,
        name,
        rating,
        sceneStyle: sourceSceneStyle(props.mode, sceneStyle),
      }));
    const cardParam = (await searchParams).card;
    const cardId = Array.isArray(cardParam) ? cardParam[0] : cardParam;
    if (cardId) {
      const card = await getVisibleCard(viewer, cardId.slice(0, 64));
      if (card && (!onlyBig || card.cardSize === "BIG")) {
        // Cudza karta (także dla admina) = fork, pokazywana osobno od „Moich kart”.
        initialSource = {
          id: card.id,
          name: card.name,
          rating: card.rating,
          own: card.isAuthor && card.canEdit,
          sceneStyle: sourceSceneStyle(props.mode, sceneStyleOf(card.firstMessage)),
        };
        const startParam = (await searchParams).start;
        const start = Number.parseInt(
          Array.isArray(startParam) ? startParam[0]! : (startParam ?? ""),
          10,
        );
        const scenes = [card.firstMessage, ...card.alternateGreetings];
        if (props.mode === "persona" && Number.isInteger(start) && scenes[start]?.trim()) {
          initialStartScene = start;
        }
      }
    }
  }

  // Własne połączenia API (Faza 5): tylko zalogowany, bez klucza.
  const providerOptions = user
    ? (await listConnections(user.id)).map(({ id, label, model, type }) => ({
        id,
        label,
        model,
        localLike: type === "TAILNET",
      }))
    : [];

  // Kreator świata: własne lorebooki (lub edytowalne) jako lorebook startowy.
  const lorebookOptions =
    isWorldMode(props.mode) && user
      ? (await listMyLorebooks(await getViewer())).map(({ id, name, entryCount }) => ({
          id,
          name,
          entryCount,
        }))
      : [];

  return (
    <StartForm
      // Strona zostaje w pamięci (Activity): inna karta z linku (albo brak) = świeży formularz,
      // inaczej zostaje źródło z poprzedniej modyfikacji.
      key={`${initialSource?.id ?? "none"}-${initialStartScene ?? ""}`}
      {...props}
      ratingAccess={ratingAccess}
      sourceOptions={sourceOptions}
      initialSource={initialSource}
      providerOptions={providerOptions}
      lorebookOptions={lorebookOptions}
      initialStartScene={initialStartScene}
    />
  );
}
