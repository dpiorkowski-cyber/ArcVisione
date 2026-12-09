"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CopyButton } from "./copy-button";
import { DescriptionEditor } from "./description-editor";
import { ExpandableTextarea } from "./expandable-textarea";
import { SceneHeaderControls } from "./scene-header-controls";
import { lintCard } from "@/lib/cards/draft";
import type { ExpectedSection } from "@/lib/cards/expected-sections";
import type { SceneVariant } from "@/lib/cards/scene-header";
import {
  CARD_LIMITS,
  type CardDraft,
  type CardFields,
  type DraftFields,
  type EditableField,
} from "@/lib/cards/schema";
import { parseTagField } from "@/lib/cards/tags";
import { monogramUrl } from "@/lib/images/monogram-url";
import { estimateTokens } from "@/lib/llm/tokens";
import { useTokenCount } from "./use-token-count";
import type { SaveState } from "@/components/creator/use-card-draft";

interface Props {
  sessionId: string;
  draft: CardDraft;
  saveState: SaveState;
  onEdit: <F extends EditableField>(field: F, value: DraftFields[F]) => void;
  onAccept: (field: EditableField) => void;
  /** Propozycja modelu dla jednej sekcji Description: przyjęcie albo odrzucenie. */
  onResolveSection?: (key: string, action: "accept" | "reject") => void;
  onImage: (imageKey: string) => void;
  /** Znacznik sceny: wartości modelu / stałe (bez oznaczania First Message jako poprawionego). */
  onSceneVariant: (variant: SceneVariant) => void;
  /**
   * Komendy recipe dostępne w tej sesji (activities). Jeśli recipe ma „tags” / „image prompt”,
   * przy pustym polu pokazujemy przycisk, który wysyła tę komendę do modelu.
   */
  commands?: readonly string[];
  commandsDisabled?: boolean;
  onCommand?: (command: string) => void;
  /** Sekcje Description z układu recipe: puste do wypełnienia, wypełnione wyróżnione. */
  expectedSections?: readonly ExpectedSection[];
  /** Przed eksportem: zapis szkicu na serwerze (kreator świata bierze stamtąd lorebook). */
  beforeExport?: () => Promise<void>;
}

type ImageErrorKey = "image_too_large" | "image_unsupported" | "image_invalid" | "generic";

/** Tagi po przecinku albo jako #hashtagi rozdzielone spacją. */
const splitTags = parseTagField;

/** Edytor karty obok czatu. Edytor, nie czat, jest źródłem prawdy dla eksportu. */
export function CardPanel({
  sessionId,
  draft,
  saveState,
  onEdit,
  onAccept,
  onResolveSection,
  onImage,
  onSceneVariant,
  commands = [],
  commandsDisabled = false,
  onCommand,
  expectedSections,
  beforeExport,
}: Props) {
  const t = useTranslations("Card");
  const ids = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState<ImageErrorKey | null>(null);
  const [exporting, setExporting] = useState<"png" | "json" | "json-v3" | null>(null);
  const [exportError, setExportError] = useState(false);
  const [tagsRaw, setTagsRaw] = useState<string | null>(null);

  const fields: CardFields = {
    name: draft.name,
    description: draft.description,
    firstMessage: draft.firstMessage,
    tags: draft.tags,
    // Kreator świata: warianty startu i narrator (serwer odrzuca narratora poza kartą świata).
    ...(draft.alternateGreetings?.length ? { alternateGreetings: draft.alternateGreetings } : {}),
    ...(draft.systemPrompt?.trim() ? { systemPrompt: draft.systemPrompt } : {}),
    ...(draft.postHistory?.trim() ? { postHistory: draft.postHistory } : {}),
  };
  const issues = lintCard(fields);
  const canExport = !issues.includes("name_missing") && !issues.includes("description_missing");
  const counted = useTokenCount(sessionId, draft.description);

  async function upload(file: File) {
    setUploading(true);
    setImageError(null);
    try {
      const form = new FormData();
      form.set("image", file);
      const res = await fetch(`/api/sessions/${sessionId}/image`, { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as { imageKey?: string; error?: string };
      if (!res.ok || !body.imageKey) {
        const known = ["image_too_large", "image_unsupported", "image_invalid"];
        setImageError(known.includes(body.error ?? "") ? (body.error as ImageErrorKey) : "generic");
        return;
      }
      onImage(body.imageKey);
    } catch {
      setImageError("generic");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function download(format: "png" | "json" | "json-v3") {
    setExporting(format);
    setExportError(false);
    try {
      await beforeExport?.();
      const res = await fetch(`/api/sessions/${sessionId}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, card: fields }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const fileName =
        /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1] ??
        `character.${format === "png" ? "png" : "json"}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = decodeURIComponent(fileName);
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setExportError(true);
    } finally {
      setExporting(null);
    }
  }

  // Komenda z recipe idzie do modelu w oryginale; tłumaczona jest tylko etykieta przycisku.
  const askButton = (command: string, show: boolean, label: string) =>
    show &&
    onCommand &&
    commands.includes(command) && (
      <Button
        size="xs"
        variant="outline"
        className="self-start"
        disabled={commandsDisabled}
        onClick={() => onCommand(command)}
      >
        {label}
      </Button>
    );

  const pendingNotice = (field: EditableField) =>
    draft.pending[field] !== undefined && (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs">
        <span>{t("pending")}</span>
        <Button size="xs" variant="outline" onClick={() => onAccept(field)}>
          {t("acceptPending")}
        </Button>
      </div>
    );

  return (
    <section aria-label={t("title")} className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold">{t("title")}</h2>
        <span className="text-xs text-muted-foreground" role="status">
          {t(`save.${saveState}`)}
        </span>
      </header>

      <div className="flex gap-4">
        {/* Obraz z endpointu z kontrolą dostępu (cookie), więc bez next/image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={draft.imageKey ? `/api/images/${draft.imageKey}` : monogramUrl(draft.name)}
          alt={t("imageAlt")}
          width={128}
          height={192}
          className="h-48 w-32 shrink-0 rounded-lg border object-cover"
        />
        <div className="flex flex-col justify-end gap-2">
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
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            {uploading ? t("uploading") : t("upload")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("imageHint")}</p>
          {imageError && (
            <p role="alert" className="text-xs text-destructive">
              {t(`imageErrors.${imageError}`)}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-name`}>{t("name")}</Label>
        <Input
          id={`${ids}-name`}
          value={draft.name}
          maxLength={CARD_LIMITS.name}
          onChange={(e) => onEdit("name", e.target.value)}
        />
        {pendingNotice("name")}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor={`${ids}-description`}>{t("description")}</Label>
          {/* Liczba podawana przez model (`tokenEstimate`) jest zaniżona - nie pokazujemy jej. */}
          <span
            className="text-xs text-muted-foreground"
            title={counted?.exact ? t("tokensExactHint") : t("tokensHint")}
          >
            {counted?.exact
              ? t("tokensExact", { count: counted.count })
              : t("tokens", { count: counted?.count ?? estimateTokens(draft.description) })}
          </span>
        </div>
        <DescriptionEditor
          id={`${ids}-description`}
          value={draft.description}
          maxLength={CARD_LIMITS.description}
          className="font-mono text-xs"
          expected={expectedSections}
          pending={draft.pendingSections}
          onResolvePending={onResolveSection}
          onChange={(value) => onEdit("description", value)}
        />
        {pendingNotice("description")}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-first`}>{t("firstMessage")}</Label>
        <ExpandableTextarea
          id={`${ids}-first`}
          value={draft.firstMessage}
          maxLength={CARD_LIMITS.firstMessage}
          rows={8}
          className="text-sm"
          expandLabel={t("expand")}
          collapseLabel={t("collapse")}
          onChange={(e) => onEdit("firstMessage", e.target.value)}
        />
        <SceneHeaderControls
          firstMessage={draft.firstMessage}
          modelLine={draft.scene.model}
          onChange={(text) => onEdit("firstMessage", text)}
          onVariant={onSceneVariant}
        />
        {pendingNotice("firstMessage")}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-tags`}>{t("tags")}</Label>
        <Input
          id={`${ids}-tags`}
          value={tagsRaw ?? draft.tags.join(", ")}
          placeholder={t("tagsPlaceholder")}
          onChange={(e) => {
            setTagsRaw(e.target.value);
            onEdit("tags", splitTags(e.target.value));
          }}
          onBlur={() => setTagsRaw(null)}
        />
        {pendingNotice("tags")}
        {askButton("tags", draft.tags.length === 0, t("askTags"))}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor={`${ids}-image-prompt`}>{t("imagePrompt")}</Label>
          <CopyButton text={draft.imagePrompt} label={t("copy")} copiedLabel={t("copied")} />
        </div>
        <Textarea
          id={`${ids}-image-prompt`}
          value={draft.imagePrompt}
          maxLength={CARD_LIMITS.imagePrompt}
          rows={4}
          placeholder={t("imagePromptPlaceholder")}
          className="font-mono text-xs"
          onChange={(e) => onEdit("imagePrompt", e.target.value)}
        />
        <p className="text-xs text-muted-foreground">{t("imagePromptHint")}</p>
        {pendingNotice("imagePrompt")}
        {askButton("image prompt", !draft.imagePrompt.trim(), t("askImagePrompt"))}
      </div>

      {(draft.warnings.length > 0 || issues.length > 0) && (
        <ul className="flex flex-col gap-1 text-xs" aria-label={t("warningsLabel")}>
          {draft.warnings.map((w) => (
            <li key={w} className="text-amber-700 dark:text-amber-400">
              {t(`warnings.${w}`)}
            </li>
          ))}
          {issues.map((i) => (
            <li key={i} className="text-muted-foreground">
              {t(`issues.${i}`)}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2 border-t pt-3">
        <div className="flex flex-wrap gap-2">
          <Button disabled={!canExport || exporting !== null} onClick={() => void download("png")}>
            {exporting === "png" ? t("exporting") : t("exportPng")}
          </Button>
          <Button
            variant="outline"
            disabled={!canExport || exporting !== null}
            onClick={() => void download("json")}
          >
            {exporting === "json" ? t("exporting") : t("exportJson")}
          </Button>
          <Button
            variant="outline"
            disabled={!canExport || exporting !== null}
            onClick={() => void download("json-v3")}
          >
            {exporting === "json-v3" ? t("exporting") : t("exportJsonV3")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {canExport ? t("exportHint") : t("exportBlocked")}
        </p>
        {exportError && (
          <p role="alert" className="text-xs text-destructive">
            {t("exportError")}
          </p>
        )}
      </div>
    </section>
  );
}
