"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  applySceneVariant,
  currentSceneVariant,
  fixedSceneHeader,
  splitSceneHeader,
  withSceneHeader,
  type SceneVariant,
} from "@/lib/cards/scene-header";

interface Props {
  firstMessage: string;
  /** Znacznik od modelu (szkic: `scene.model`, karta: `sceneHeaderModel`), inaczej null. */
  modelLine: string | null;
  /** Nowy tekst First Message (wstawienie / usunięcie / zmiana wariantu). */
  onChange: (firstMessage: string) => void;
  /** Szkic kreatora: zmiana wariantu przez `setSceneVariant` (zapamiętuje wybór). */
  onVariant?: (variant: SceneVariant) => void;
}

/**
 * Przyciski znacznika sceny pod polem First Message: wartości modelu / stałe, wstawienie
 * (Modern / Fantasy, wartości stałe) i usunięcie. Tekst zostaje zwykłym polem do edycji.
 */
export function SceneHeaderControls({ firstMessage, modelLine, onChange, onVariant }: Props) {
  const t = useTranslations("SceneHeader");
  const { header } = splitSceneHeader(firstMessage);
  const variant = currentSceneVariant(firstMessage, modelLine);
  const model = modelLine ? splitSceneHeader(modelLine).header : null;

  function choose(next: SceneVariant) {
    if (onVariant) onVariant(next);
    else onChange(applySceneVariant(firstMessage, next, modelLine));
  }

  function insert(style: "modern" | "fantasy") {
    onChange(withSceneHeader(firstMessage, fixedSceneHeader(style, model?.place, model?.era)));
  }

  const chip = (active: boolean) =>
    active ? "border-primary bg-primary/10" : "text-muted-foreground";

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="font-medium">{t("label")}</span>
      {header ? (
        <>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className={chip(variant === "model")}
            disabled={!modelLine}
            title={modelLine ? undefined : t("noModel")}
            aria-pressed={variant === "model"}
            onClick={() => choose("model")}
          >
            {t("model")}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className={chip(variant === "fixed")}
            aria-pressed={variant === "fixed"}
            onClick={() => choose("fixed")}
          >
            {t("fixed")}
          </Button>
          {variant === "custom" && <span className="text-muted-foreground">{t("custom")}</span>}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => onChange(withSceneHeader(firstMessage, null))}
          >
            {t("remove")}
          </Button>
        </>
      ) : (
        <>
          {modelLine && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => onChange(withSceneHeader(firstMessage, modelLine))}
            >
              {t("insertModel")}
            </Button>
          )}
          <Button type="button" size="xs" variant="outline" onClick={() => insert("modern")}>
            {t("insertModern")}
          </Button>
          <Button type="button" size="xs" variant="outline" onClick={() => insert("fantasy")}>
            {t("insertFantasy")}
          </Button>
        </>
      )}
    </div>
  );
}
