"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import type { StoredMessage } from "@/lib/sessions/types";

interface Props {
  messages: StoredMessage[];
  /** Tekst odpowiedzi w trakcie strumieniowania. */
  draft: string;
  /** Etykieta pierwszej wiadomości (koncept albo wklejona karta). */
  firstMessageLabel: string;
}

// Treść wiadomości zawsze jako zwykły tekst (bez interpretacji HTML/markdown).
export function ChatPane({ messages, draft, firstMessageLabel }: Props) {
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
        />
      ))}
      {draft && <Bubble role="assistant" label={t("assistant")} content={draft} />}
      <div ref={endRef} />
    </div>
  );
}

function Bubble({
  role,
  label,
  content,
}: {
  role: StoredMessage["role"];
  label: string;
  content: string;
}) {
  return (
    <article
      className={cn(
        "max-w-[min(100%,48rem)] rounded-xl border px-4 py-3",
        role === "user" ? "self-end bg-muted" : "self-start bg-background",
      )}
    >
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">{label}</h3>
      <div className="text-sm leading-relaxed break-words whitespace-pre-wrap">{content}</div>
    </article>
  );
}
