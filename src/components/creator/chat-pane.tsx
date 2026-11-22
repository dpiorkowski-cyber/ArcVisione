"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { visualLines } from "@/components/cards/expandable-text";
import { Button } from "@/components/ui/button";
import { splitReply, type ReplyPart } from "@/lib/cards/reply-blocks";
import { cn } from "@/lib/utils";
import type { StoredMessage } from "@/lib/sessions/types";
import { ChatMarkdown } from "./chat-markdown";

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
  /**
   * Modyfikator: bloki z odpowiedzi modelu trafiają od razu do karty, więc w czacie są
   * pokazane jako krótka informacja (treść po rozwinięciu).
   */
  blocksAsChanges?: boolean;
}

const SCROLL_UP_KEYS = new Set(["ArrowUp", "PageUp", "Home"]);
/** Ostatnie wiadomości zawsze rozwinięte; starsze długie są zwinięte do kilku linii. */
const RECENT_EXPANDED = 2;
const COLLAPSED_LINES = 6;

// Wiadomości użytkownika jako zwykły tekst; odpowiedzi modelu jako markdown (`ChatMarkdown`,
// elementy React, bez interpretacji HTML).
export function ChatPane({
  messages,
  draft,
  firstMessageLabel,
  onUseAs,
  follow,
  onUserScrollUp,
  blocksAsChanges = false,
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
          blocksAsChanges={blocksAsChanges && i > 0 && m.role === "assistant"}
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
  blocksAsChanges = false,
}: {
  role: StoredMessage["role"];
  label: string;
  content: string;
  onUseAs?: (target: ManualTarget, text: string) => void;
  collapsible?: boolean;
  blocksAsChanges?: boolean;
}) {
  const parts = blocksAsChanges ? splitReply(content) : null;
  if (parts?.some((p) => p.kind === "block")) {
    return <ChangesBubble label={label} parts={parts} collapsible={collapsible} />;
  }
  return (
    <TextBubble
      role={role}
      label={label}
      content={content}
      onUseAs={onUseAs}
      collapsible={collapsible}
    />
  );
}

/** Odpowiedź modyfikatora: proza jak zwykle, bloki jako „Wprowadzone do karty: …”. */
function ChangesBubble({
  label,
  parts,
  collapsible,
}: {
  label: string;
  parts: ReplyPart[];
  collapsible: boolean;
}) {
  const t = useTranslations("Session");
  return (
    <article className="flex max-w-[min(100%,48rem)] flex-col gap-2 self-start rounded-xl border bg-panel px-4 py-3">
      <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
      {parts.map((part, i) =>
        part.kind === "text" ? (
          <div
            key={i}
            className={cn("text-sm leading-relaxed", collapsible && "max-h-36 overflow-hidden")}
          >
            <ChatMarkdown text={part.text} />
          </div>
        ) : (
          <details
            key={i}
            className="rounded-lg border border-emerald-600/40 bg-emerald-500/10 px-3 py-2 text-sm"
          >
            <summary className="cursor-pointer">
              {part.closed
                ? t("changesApplied", { label: part.label || t("changesBlock") })
                : t("changesCut", { label: part.label || t("changesBlock") })}
            </summary>
            <div className="mt-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
              {part.content}
            </div>
          </details>
        ),
      )}
    </article>
  );
}

function TextBubble({
  role,
  label,
  content,
  onUseAs,
  collapsible,
}: {
  role: StoredMessage["role"];
  label: string;
  content: string;
  onUseAs?: (target: ManualTarget, text: string) => void;
  collapsible: boolean;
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
      {role === "assistant" ? (
        // Zwinięta: wysokość ~6 linii (line-clamp nie działa na blokach markdownu).
        <div
          ref={contentRef}
          className={cn("text-sm leading-relaxed", collapsed && "max-h-36 overflow-hidden")}
        >
          <ChatMarkdown text={content} />
        </div>
      ) : (
        <div
          ref={contentRef}
          className={cn(
            "text-sm leading-relaxed break-words whitespace-pre-wrap",
            collapsed && "line-clamp-6",
          )}
        >
          {content}
        </div>
      )}
      {canCollapse && (
        <Button
          size="xs"
          variant="ghost"
          className="mx-auto mt-1 flex text-[13px] text-[#007063] hover:text-[#007063]"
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
