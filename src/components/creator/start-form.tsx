"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import type { CreatorMode } from "@/lib/recipes/schema";

// Wartości języków idą do modelu, więc są po angielsku (jak w recipe).
const LANGUAGES = ["English", "Polish", "German", "French", "Spanish", "Italian", "Japanese"];

type FormError = "invalid_input" | "rate_limited" | "forbidden_origin" | "generic";

interface Props {
  mode: CreatorMode;
  /** Parametr z requirement: user_prompt (`concept` albo `card`). */
  promptKey: "concept" | "card";
  hasNsfw: boolean;
  defaultChatLanguage: string;
  defaultCardLanguage: string;
}

export function StartForm({
  mode,
  promptKey,
  hasNsfw,
  defaultChatLanguage,
  defaultCardLanguage,
}: Props) {
  const t = useTranslations("StartForm");
  const router = useRouter();
  const ids = useId();
  const [prompt, setPrompt] = useState("");
  const [chatLanguage, setChatLanguage] = useState(defaultChatLanguage);
  const [cardLanguage, setCardLanguage] = useState(defaultCardLanguage);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FormError | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim() || pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          params: {
            [promptKey]: prompt,
            chat_language: chatLanguage,
            card_language: cardLanguage,
            ...(hasNsfw ? { nsfw: "off" } : {}),
          },
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(
          body.error === "invalid_input" ||
            body.error === "rate_limited" ||
            body.error === "forbidden_origin"
            ? body.error
            : "generic",
        );
        setPending(false);
        return;
      }
      const { id } = (await res.json()) as { id: string };
      router.push(`/create/session/${id}`);
    } catch {
      setError("generic");
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-prompt`}>{t(`${promptKey}.label`)}</Label>
        <Textarea
          id={`${ids}-prompt`}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t(`${promptKey}.placeholder`)}
          rows={promptKey === "card" ? 14 : 6}
          maxLength={promptKey === "card" ? 30000 : 6000}
          required
        />
        <p className="text-xs text-muted-foreground">{t(`${promptKey}.hint`)}</p>
      </div>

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
      <datalist id="av-languages">
        {LANGUAGES.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <p className="-mt-3 text-xs text-muted-foreground">{t("languageHint")}</p>

      {hasNsfw && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Checkbox id={`${ids}-nsfw`} checked={false} disabled />
            <Label htmlFor={`${ids}-nsfw`} className="text-muted-foreground">
              {t("nsfw.label")}
            </Label>
          </div>
          <p className="text-xs text-muted-foreground">{t("nsfw.guestHint")}</p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${error}`)}
        </p>
      )}

      <Button type="submit" disabled={pending || !prompt.trim()} className="self-start">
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
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        list="av-languages"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={40}
      />
    </div>
  );
}
