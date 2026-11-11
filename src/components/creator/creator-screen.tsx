"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import type { SessionView } from "@/lib/sessions/types";
import { ActionBar } from "./action-bar";
import { ChatPane } from "./chat-pane";
import { LlmStatusBadge } from "./llm-status-badge";
import { QueueBadge } from "./queue-badge";
import { useSessionStream } from "./use-session-stream";

export function CreatorScreen({ session }: { session: SessionView }) {
  const t = useTranslations("Session");
  const { messages, context, draft, phase, error, truncated, send } = useSessionStream({
    sessionId: session.id,
    initialMessages: session.messages,
    initialContext: session.context,
  });
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const autoStarted = useRef(false);

  const busy = phase.kind !== "idle";
  const awaitingReply = messages.at(-1)?.role === "user";

  // Start sesji (i wznowienie po odświeżeniu): brak odpowiedzi na ostatnią wiadomość.
  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    if (session.messages.at(-1)?.role === "user") void send();
  }, [send, session.messages]);

  async function submit(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    setInput("");
    const result = await send(content);
    if (!result?.ok && result?.rejected) setInput(content);
  }

  function prefill(text: string) {
    setInput(text);
    inputRef.current?.focus();
  }

  const percent = Math.round((context.used / context.limit) * 100);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-xl font-semibold">{session.recipeTitle}</h1>
        <div className="flex items-center gap-3">
          <LlmStatusBadge />
          <Link href="/create" className="text-sm underline underline-offset-4">
            {t("newSession")}
          </Link>
        </div>
      </div>

      {context.warn && (
        <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          {t("contextWarning", { percent })}
        </p>
      )}

      <ChatPane
        messages={messages}
        draft={draft}
        firstMessageLabel={session.mode === "first-message" ? t("card") : t("concept")}
      />

      <div className="flex min-h-6 flex-wrap items-center gap-2">
        <QueueBadge phase={phase} />
        {truncated && <p className="text-sm text-amber-600">{t("truncated")}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors.${error}`)}
          </p>
        )}
        {!busy && awaitingReply && error && (
          <Button size="sm" variant="secondary" onClick={() => void send()}>
            {t("retry")}
          </Button>
        )}
      </div>

      <div className="sticky bottom-0 flex flex-col gap-3 border-t bg-background pt-3 pb-4">
        <ActionBar
          activities={session.activities}
          withBackCommand={session.mode === "full"}
          disabled={busy || awaitingReply}
          onSend={(command) => void submit(command)}
          onPrefill={prefill}
        />
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(input);
          }}
        >
          <Label htmlFor="reply" className="sr-only">
            {t("inputLabel")}
          </Label>
          <Textarea
            id="reply"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void submit(input);
              }
            }}
            placeholder={t("inputPlaceholder")}
            rows={3}
            className="flex-1"
          />
          <Button type="submit" disabled={busy || awaitingReply || !input.trim()}>
            {t("send")}
          </Button>
        </form>
      </div>
    </div>
  );
}
