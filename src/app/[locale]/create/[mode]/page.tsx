import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { Suspense, use } from "react";
import { StartForm } from "@/components/creator/start-form";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { recipeLanguageSchema, type RecipeLanguage } from "@/lib/recipes/languages";
import { getRecipe } from "@/lib/recipes/loader";
import { creatorModes, creatorModeSchema, modeToRecipeKey } from "@/lib/recipes/schema";
import { getCurrentUser } from "@/lib/viewer";

export function generateStaticParams() {
  return creatorModes.map((mode) => ({ mode }));
}

const modeKeys = { full: "full", quick: "quick", "first-message": "firstMessage" } as const;

// Język rozmowy domyślnie = język UI (nazwa po angielsku, bo trafia do modelu).
const uiLanguageName: Record<Locale, RecipeLanguage> = { pl: "Polish", en: "English" };

export default function StartPage({ params }: PageProps<"/[locale]/create/[mode]">) {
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
          mode={mode}
          promptKey={promptKey}
          hasNsfw={recipe.parameters.some((p) => p.key === "nsfw")}
          defaultChatLanguage={uiLanguageName[locale as Locale] ?? defaultOf("chat_language")}
          defaultCardLanguage={defaultOf("card_language")}
        />
      </Suspense>
    </section>
  );
}

async function StartFormForViewer(
  props: Omit<React.ComponentProps<typeof StartForm>, "nsfwAccess">,
) {
  const user = await getCurrentUser();
  const nsfwAccess = !user ? "guest" : user.showNsfw ? "adult" : "no-adult";
  return <StartForm {...props} nsfwAccess={nsfwAccess} />;
}
