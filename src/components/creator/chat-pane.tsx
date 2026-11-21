"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { visualLines } from "@/components/cards/expandable-text";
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
  /** „Podążaj za tekstem”: przewijanie do końca przy każdej nowej porcji odpowiedzi. */
  follow: boolean;
  /** Użytkownik sam przewinął w górę - wtedy przestajemy podążać za tekstem. */
  onUserScrollUp: () => void;
}

const SCROLL_UP_KEYS = new Set(["ArrowUp", "PageUp", "Home"]);
/** Ostatnie wiadomości zawsze rozwinięte; starsze długie są zwinięte do kilku linii. */
const RECENT_EXPANDED = 2;
const COLLAPSED_LINES = 6;

// Treść wiadomości zawsze jako zwykły tekst (bez interpretacji HTML/markdown).
export function ChatPane({
  messages,
  draft,
  firstMessageLabel,
  onUseAs,
  follow,
  onUserScrollUp,
}: Props) {
  const t = useTranslations("Session");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (follow) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, draft, follow]);

  // Ręczne przewijanie w górę (kółko, dotyk, klawisze) wyłącza podążanie za tekstem,
  // żeby nowe porcje odpowiedzi nie ściągały strony z powrotem na dół.
  useEffect(() => {
    let touchY: number | null = null;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) onUserScrollUp();
    };
    const onTouchStart = (e: TouchEvent) => {
      touchY = e.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (e: TouchEvent) => {
      const y = e.touches[0]?.clientY;
      if (touchY !== null && y !== undefined && y > touchY + 10) onUserScrollUp();
    };
    const onKey = (e: KeyboardEvent) => {
      if (SCROLL_UP_KEYS.has(e.key) && !(e.target instanceof HTMLTextAreaElement)) {
        onUserScrollUp();
      }
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("keydown", onKey);
    };
  }, [onUserScrollUp]);

  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      {messages.map((m, i) => (
        <Bubble
          key={`${i}-${m.createdAt}`}
          role={m.role}
          label={
            i === 0
              ? firstMessageLabel
              : m.role === "user"
                ? t("you")
                : m.interrupted
                  ? `${t("assistant")} · ${t("interrupted")}`
                  : t("assistant")
          }
          content={m.content}
          onUseAs={m.role === "assistant" ? onUseAs : undefined}
          collapsible={i < messages.length - RECENT_EXPANDED}
        />
      ))}
      {draft && <Bubble role="assistant" label={t("assistant")} content={draft} />}
      {/* Zapas pod ostatnią wiadomością: przewinięcie zostawia ją nad polem odpowiedzi. */}
      <div ref={endRef} className="h-4 scroll-mb-80" />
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
  collapsible = false,
}: {
  role: StoredMessage["role"];
  label: string;
  content: string;
  onUseAs?: (target: ManualTarget, text: string) => void;
  collapsible?: boolean;
}) {
  const t = useTranslations("Session");
  const contentRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const canCollapse = collapsible && visualLines(content) > COLLAPSED_LINES + 2;
  const collapsed = canCollapse && !expanded;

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
        role === "user" ? "self-end bg-muted" : "self-start bg-panel",
      )}
    >
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">{label}</h3>
      <div
        ref={contentRef}
        className={cn(
          "text-sm leading-relaxed break-words whitespace-pre-wrap",
          collapsed && "line-clamp-6",
        )}
      >
        {content}
      </div>
      {canCollapse && (
        <Button
          size="xs"
          variant="ghost"
          className="mt-1"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? t("collapseMessage") : t("expandMessage")}
        </Button>
      )}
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
