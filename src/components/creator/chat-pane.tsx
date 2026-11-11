"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { StoredMessage } from "@/lib/sessions/types";

export type ManualTarget = "description" | "firstMessage";

interface Props {
  messages: StoredMessage[];
  /** Tekst odpowiedzi w trakcie strumieniowania. */
  draft: string;
  /** Etykieta pierwszej wiadomości (koncept albo wklejona karta). */
  firstMessageLabel: string;
  /** Tryb ręczny: przeniesienie zaznaczenia (albo całej odpowiedzi) do pola karty. */
  onUseAs?: (target: ManualTarget, text: string) => void;
}

// Treść wiadomości zawsze jako zwykły tekst (bez interpretacji HTML/markdown).
export function ChatPane({ messages, draft, firstMessageLabel, onUseAs }: Props) {
  const t = useTranslations("Session");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, draft]);

  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      {messages.map((m, i) => (
        <Bubble
          key={`${i}-${m.createdAt}`}
          role={m.role}
          label={i === 0 ? firstMessageLabel : m.role === "user" ? t("you") : t("assistant")}
          content={m.content}
          onUseAs={m.role === "assistant" ? onUseAs : undefined}
        />
      ))}
      {draft && <Bubble role="assistant" label={t("assistant")} content={draft} />}
      <div ref={endRef} />
    </div>
  );
}

/** Usuwa linie ogrodzenia ``` z całej odpowiedzi przenoszonej do karty. */
function withoutFences(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*```/.test(line))
    .join("\n")
    .trim();
}

function Bubble({
  role,
  label,
  content,
  onUseAs,
}: {
  role: StoredMessage["role"];
  label: string;
  content: string;
  onUseAs?: (target: ManualTarget, text: string) => void;
}) {
  const t = useTranslations("Session");
  const contentRef = useRef<HTMLDivElement>(null);

  function pick(target: ManualTarget) {
    const selection = window.getSelection();
    const selected =
      selection && !selection.isCollapsed && contentRef.current?.contains(selection.anchorNode)
        ? selection.toString().trim()
        : "";
    onUseAs?.(target, selected || withoutFences(content));
  }

  return (
    <article
      className={cn(
        "max-w-[min(100%,48rem)] rounded-xl border px-4 py-3",
        role === "user" ? "self-end bg-muted" : "self-start bg-background",
      )}
    >
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">{label}</h3>
      <div ref={contentRef} className="text-sm leading-relaxed break-words whitespace-pre-wrap">
        {content}
      </div>
      {onUseAs && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2">
          <span className="text-xs text-muted-foreground">{t("useAs")}</span>
          {(["description", "firstMessage"] as const).map((target) => (
            <Button
              key={target}
              size="xs"
              variant="ghost"
              title={t("useAsHint")}
              // Bez utraty zaznaczenia tekstu przy kliknięciu.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(target)}
            >
              → {t(`useAsTarget.${target}`)}
            </Button>
          ))}
        </div>
      )}
    </article>
  );
}
