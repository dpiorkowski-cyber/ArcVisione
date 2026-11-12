"use client";

import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { lintCard } from "@/lib/cards/draft";
import {
  CARD_LIMITS,
  type CardDraft,
  type CardFields,
  type EditableField,
} from "@/lib/cards/schema";
import { estimateTokens } from "@/lib/llm/tokens";
import type { SaveState } from "@/components/creator/use-card-draft";

interface Props {
  sessionId: string;
  draft: CardDraft;
  saveState: SaveState;
  onEdit: <F extends EditableField>(field: F, value: CardFields[F]) => void;
  onAccept: (field: EditableField) => void;
  onImage: (imageKey: string) => void;
  ownerKind: "guest" | "user";
  /** Sesja NSFW: karta zapisze się z flagą NSFW. */
  nsfw: boolean;
}

type ImageErrorKey = "image_too_large" | "image_unsupported" | "image_invalid" | "generic";

function splitTags(raw: string): string[] {
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, CARD_LIMITS.tags)
    .map((t) => t.slice(0, CARD_LIMITS.tag));
}

/** Edytor karty obok czatu. Edytor, nie czat, jest źródłem prawdy dla eksportu. */
export function CardPanel({
  sessionId,
  draft,
  saveState,
  onEdit,
  onAccept,
  onImage,
  ownerKind,
  nsfw,
}: Props) {
  const t = useTranslations("Card");
  const ids = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState<ImageErrorKey | null>(null);
  const [exporting, setExporting] = useState<"png" | "json" | null>(null);
  const [exportError, setExportError] = useState(false);
  const [tagsRaw, setTagsRaw] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<"rate_limited" | "generic" | null>(null);
  const [visibility, setVisibility] = useState<"PUBLIC" | "PRIVATE">("PUBLIC");
  const router = useRouter();

  const fields: CardFields = {
    name: draft.name,
    description: draft.description,
    firstMessage: draft.firstMessage,
    tags: draft.tags,
  };
  const issues = lintCard(fields);
  const canExport = !issues.includes("name_missing") && !issues.includes("description_missing");
  const ownTokens = estimateTokens(draft.description);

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

  async function download(format: "png" | "json") {
    setExporting(format);
    setExportError(false);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, card: fields }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const fileName =
        /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1] ??
        `character.${format}`;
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

  async function saveCard() {
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/card`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ card: fields, visibility }),
      });
      if (!res.ok) {
        setSaveError(res.status === 429 ? "rate_limited" : "generic");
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
          src={draft.imageKey ? `/api/images/${draft.imageKey}` : "/default-avatar.png"}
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
          <span className="text-xs text-muted-foreground">
            {t("tokens", { count: ownTokens })}
            {draft.tokenEstimate !== null &&
              ` · ${t("modelTokens", { count: draft.tokenEstimate })}`}
          </span>
        </div>
        <Textarea
          id={`${ids}-description`}
          value={draft.description}
          maxLength={CARD_LIMITS.description}
          rows={14}
          className="font-mono text-xs"
          onChange={(e) => onEdit("description", e.target.value)}
        />
        {pendingNotice("description")}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-first`}>{t("firstMessage")}</Label>
        <Textarea
          id={`${ids}-first`}
          value={draft.firstMessage}
          maxLength={CARD_LIMITS.firstMessage}
          rows={8}
          className="text-sm"
          onChange={(e) => onEdit("firstMessage", e.target.value)}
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

      <div className="flex flex-col gap-2 border-t pt-3">
        {ownerKind === "user" && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-visibility`}>{t("visibility")}</Label>
            <select
              id={`${ids}-visibility`}
              value={visibility}
              onChange={(e) => setVisibility(e.target.value === "PRIVATE" ? "PRIVATE" : "PUBLIC")}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              <option value="PUBLIC">{t("visibilityPublic")}</option>
              <option value="PRIVATE">{t("visibilityPrivate")}</option>
            </select>
          </div>
        )}
        {nsfw && <p className="text-xs text-amber-600">{t("nsfwFlagHint")}</p>}
        <Button
          variant="secondary"
          disabled={!canExport || saving}
          onClick={() => void saveCard()}
          className="self-start"
        >
          {saving ? t("saving") : ownerKind === "user" ? t("saveCardUser") : t("saveCard")}
        </Button>
        {ownerKind === "guest" && (
          <p className="text-xs text-muted-foreground">{t("saveHintGuest")}</p>
        )}
        {saveError && (
          <p role="alert" className="text-xs text-destructive">
            {t(`saveErrors.${saveError}`)}
          </p>
        )}
      </div>
    </section>
  );
}
