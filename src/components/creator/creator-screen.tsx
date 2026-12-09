"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CardPanel } from "@/components/cards/card-panel";
import { SaveCardControls } from "@/components/cards/save-card-controls";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ScrollTopButton } from "@/components/layout/scroll-top-button";
import { PersonaEditor } from "@/components/personas/persona-editor";
import { Link } from "@/i18n/navigation";
import { hasPersona } from "@/lib/cards/schema";
import type { SessionView } from "@/lib/sessions/types";
import { isWorldMode } from "@/lib/recipes/schema";
import { cn } from "@/lib/utils";
import { ActionBar } from "./action-bar";
import { activityLabelKey, flowActivities, primaryActivities } from "./activity-labels";
import { ChatPane, type ManualTarget } from "./chat-pane";
import { LlmStatusBadge } from "./llm-status-badge";
import { PhaseStatusBar } from "./phase-status";
import { ProviderSwitch } from "./provider-switch";
import { QueueBadge } from "./queue-badge";
import type { ProviderOption } from "./start-form";
import { useCardDraft } from "./use-card-draft";
import { useSessionStream } from "./use-session-stream";
import { WorldPanel } from "./world-panel";

type Tab = "chat" | "card";

/** Błędy, po których kreator proponuje przełączenie modelu sesji (Faza 5). */
const SWITCH_ERRORS = new Set(["provider", "timeout", "provider_missing", "provider_key"]);

export function CreatorScreen({
  session,
  providerOptions = [],
}: {
  session: SessionView;
  /** Własne połączenia właściciela (bez klucza) do przełączenia modelu po błędzie. */
  providerOptions?: ProviderOption[];
}) {
  const t = useTranslations("Session");
  const ta = useTranslations("Actions");
  const tp = useTranslations("Persona");
  const tc = useTranslations("Card");
  const personaMode = session.mode === "persona";
  const worldMode = isWorldMode(session.mode);
  const {
    messages,
    context,
    setContext,
    draft,
    phase,
    error,
    truncated,
    stopped,
    restarted,
    compressed,
    stopping,
    send,
    stop,
    undo,
  } = useSessionStream({
    sessionId: session.id,
    initialMessages: session.messages,
    initialContext: session.context,
  });
  const card = useCardDraft(session.id, session.draft, messages, {
    loneFirstMessage: session.mode === "first-message",
    keepFirstMessage: session.mode === "compress",
    matchDraft: session.mode === "modify",
    collectSections: session.mode === "full",
    world: worldMode,
  });
  const [input, setInput] = useState("");
  const [tab, setTab] = useState<Tab>("chat");
  const [follow, setFollow] = useState(true);
  const followId = useId();
  const stopFollowing = useCallback(() => setFollow(false), []);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const autoStarted = useRef(false);
  // Kategoria sesji odświeżana po powrocie do karty przeglądarki (np. z ustawień konta):
  // wyłączenie NSFW / +18 w trakcie sesji obniża kategorię, a panel zapisu ostrzega o tym.
  const ratingsMounted = useRef(false);
  const [ratings, setRatings] = useState({
    rating: session.rating,
    requestedRating: session.requestedRating,
    maxRating: session.maxRating,
  });
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      fetch(`/api/sessions/${session.id}/rating`)
        .then((res) => (res.ok ? (res.json() as Promise<typeof ratings>) : null))
        .then((next) => {
          if (next) {
            const { rating, requestedRating, maxRating } = next;
            setRatings({ rating, requestedRating, maxRating });
          }
        })
        .catch(() => {});
    };
    // Powrót na stronę w tej samej karcie (Next.js przywraca widok ze stanem, efekty
    // uruchamiają się ponownie): odśwież od razu; przy pierwszym montażu dane są świeże.
    if (ratingsMounted.current) refresh();
    ratingsMounted.current = true;
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [session.id]);

  const [provider, setProvider] = useState(session.provider);
  const busy = phase.kind !== "idle";
  const awaitingReply = messages.at(-1)?.role === "user";
  // Ostatnią wiadomość użytkownika (nie pierwszą) da się cofnąć, gdy model nie odpowiedział
  // albo odpowiedź została przerwana.
  const lastMessage = messages.at(-1);
  const undoable =
    !busy &&
    messages.length > 1 &&
    (awaitingReply ||
      (lastMessage?.role === "assistant" &&
        lastMessage.interrupted === true &&
        messages.at(-2)?.role === "user" &&
        messages.length > 2));

  async function undoLast() {
    const content = await undo();
    if (content === null) return;
    // Tekst już wpisany w pole nie ginie.
    setInput((prev) => (prev.trim() ? `${content}\n\n${prev}` : content));
    inputRef.current?.focus();
  }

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
    setFollow(true);
    // Modyfikator: model dostaje bieżący szkic z serwera, więc niezapisane zmiany najpierw.
    await card.flush();
    const result = await send(content);
    if (!result?.ok && result?.rejected) setInput(content);
  }

  function prefill(text: string) {
    setInput(text);
    inputRef.current?.focus();
  }

  function moveToCard(target: ManualTarget, text: string) {
    card.edit(target, text);
    setTab("card");
  }

  const percent = Math.round((context.used / context.limit) * 100);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-xl font-semibold">{session.recipeTitle}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor={followId} className="flex items-center gap-2 text-sm">
            <Checkbox
              id={followId}
              checked={follow}
              onCheckedChange={(checked) => setFollow(checked === true)}
            />
            {t("follow")}
          </label>
          {provider.kind === "local" ? (
            <LlmStatusBadge />
          ) : provider.kind === "public" ? (
            <span className="text-sm text-muted-foreground">
              {t("providerPublic", {
                label: provider.label,
                model: provider.model,
              })}
            </span>
          ) : (
            <span className="text-sm text-destructive">{t("providerMissing")}</span>
          )}
          <Link href="/create" className="text-sm underline underline-offset-4">
            {t("newSession")}
          </Link>
        </div>
      </div>

      {/* Kreator persony nie tworzy karty: persona zapisuje się w „Moich personach”. */}
      {!personaMode && (
        <SaveCardControls
          sessionId={session.id}
          draft={card.draft}
          ownerKind={session.ownerKind}
          rating={ratings.rating}
          requestedRating={ratings.requestedRating}
          maxRating={ratings.maxRating}
          onSessionRating={setRatings}
          beforeSave={card.flush}
          accountRequired={worldMode}
          firstMessageChoice={session.mode === "first-message" && !!card.draft.sourceCardId}
        />
      )}

      <div role="tablist" className="flex gap-1 lg:hidden">
        {(["chat", "card"] as const).map((id) => (
          <Button
            key={id}
            role="tab"
            aria-selected={tab === id}
            size="sm"
            variant={tab === id ? "secondary" : "ghost"}
            onClick={() => setTab(id)}
          >
            {id === "card" && personaMode ? tp("title") : t(`tabs.${id}`)}
          </Button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
        <div className={cn("min-w-0 flex-col gap-4", tab === "chat" ? "flex" : "hidden lg:flex")}>
          {context.warn && (
            <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
              {t("contextWarning", { percent })}
            </p>
          )}

          <ChatPane
            messages={messages}
            draft={draft}
            firstMessageLabel={
              session.mode === "first-message" ||
              session.mode === "compress" ||
              session.mode === "modify"
                ? t("card")
                : t("concept")
            }
            onUseAs={moveToCard}
            blocksAsChanges={session.mode === "modify"}
            onInsertAnswer={busy || awaitingReply ? undefined : prefill}
            follow={follow}
            onUserScrollUp={stopFollowing}
          />

          <div className="flex min-h-6 flex-wrap items-center gap-2">
            <QueueBadge phase={phase} />
            {truncated && <p className="text-sm text-amber-600">{t("truncated")}</p>}
            {stopped && <p className="text-sm text-amber-600">{t("stopped")}</p>}
            {restarted && !error && <p className="text-sm text-amber-600">{t("loopRestarted")}</p>}
            {compressed && !error && (
              <p role="status" className="text-sm text-muted-foreground">
                {t("contextCompressed")}
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {t(`errors.${error}`)}
              </p>
            )}
            {!busy && awaitingReply && (error || stopped) && (
              <Button size="sm" variant="secondary" onClick={() => void send()}>
                {t("retry")}
              </Button>
            )}
            {undoable && (
              <Button
                size="sm"
                variant="outline"
                title={t("undoHint")}
                onClick={() => void undoLast()}
              >
                {t("undo")}
              </Button>
            )}
            {!busy && error && SWITCH_ERRORS.has(error) && (
              <ProviderSwitch
                sessionId={session.id}
                current={provider}
                options={providerOptions}
                nsfwSession={ratings.requestedRating === "NSFW"}
                onSwitched={(result) => {
                  setProvider(result.provider);
                  setContext(result.context);
                  setRatings({
                    rating: result.rating,
                    requestedRating: result.requestedRating,
                    maxRating: result.maxRating,
                  });
                  // Brak odpowiedzi na ostatnią wiadomość: od razu ponów na nowym modelu.
                  if (awaitingReply) void send();
                }}
              />
            )}
          </div>

          <div className="sticky bottom-0 flex flex-col gap-3 border-t bg-background pt-3 pb-4">
            {/* Pod oknem czatu, przy polu odpowiedzi (prośba autora 2026-11-22). */}
            {(session.mode === "full" || worldMode) && (
              <PhaseStatusBar status={card.draft.phaseStatus} />
            )}
            <div className="flex items-start justify-between gap-2">
              <ActionBar
                activities={session.activities.filter((a) => !flowActivities.includes(a))}
                withBackCommand={session.mode === "full"}
                disabled={busy || awaitingReply}
                onSend={(command) => void submit(command)}
                onPrefill={prefill}
              />
              <ScrollTopButton className="shrink-0" onScrollTop={stopFollowing} />
            </div>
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
              <div className="flex flex-col gap-2">
                {/* Przebieg kreatora nad „Wyślij”: Dalej (next / go), Dokończ uciętą (continue). */}
                {!busy &&
                  flowActivities
                    .filter((a) => session.activities.includes(a))
                    .map((activity) => (
                      <Button
                        key={activity}
                        type="button"
                        variant={primaryActivities.has(activity) ? "default" : "outline"}
                        disabled={awaitingReply}
                        title={ta("sendsCommand", { command: activity })}
                        onClick={() => void submit(activity)}
                      >
                        {ta(`items.${activityLabelKey(activity) ?? "next"}`)}
                      </Button>
                    ))}
                {busy && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={stopping}
                    onClick={() => void stop()}
                  >
                    {stopping ? t("stopping") : t("stop")}
                  </Button>
                )}
                <Button type="submit" disabled={busy || awaitingReply || !input.trim()}>
                  {t("send")}
                </Button>
              </div>
            </form>
          </div>
        </div>

        <aside
          data-scroll-root
          className={cn(
            "min-w-0 lg:sticky lg:top-4 lg:block lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto lg:pr-1",
            tab === "card" ? "block" : "hidden",
          )}
        >
          {personaMode ? (
            <PersonaEditor
              persona={card.draft.userPersona}
              pending={card.draft.pendingPersona}
              onChange={card.persona}
              onAccept={card.acceptPersona}
              signedIn={session.ownerKind === "user"}
              cardId={card.draft.sourceCardId}
              title={<h2 className="font-heading text-lg font-semibold">{tp("title")}</h2>}
              emptyHint={tp("emptyCreator")}
              saveState={
                <span className="text-xs text-muted-foreground" role="status">
                  {tc(`save.${card.saveState}`)}
                </span>
              }
            />
          ) : (
            <>
              <CardPanel
                sessionId={session.id}
                draft={card.draft}
                saveState={card.saveState}
                onEdit={card.edit}
                onAccept={card.accept}
                onResolveSection={card.resolveSection}
                onImage={card.setImageKey}
                onSceneVariant={card.sceneVariant}
                commands={session.activities}
                expectedSections={session.descriptionSections.filter(
                  (s) => !s.intimacyOnly || ratings.rating !== "SAFE",
                )}
                commandsDisabled={busy || awaitingReply}
                onCommand={(command) => {
                  setTab("chat");
                  void submit(command);
                }}
                beforeExport={card.flush}
              />
              {worldMode && (
                <WorldPanel
                  draft={card.draft}
                  onEdit={card.edit}
                  onAccept={card.accept}
                  onEditEntry={card.editEntry}
                  onResolveEntry={card.resolveEntry}
                  onRemoveEntry={card.removeEntry}
                  onAddEntry={card.addEntry}
                  onConfirmEntry={card.confirmEntry}
                />
              )}
              {/* Propozycja persony z końca kreatora (nie trafia do eksportu karty). */}
              {(hasPersona(card.draft.userPersona) || card.draft.pendingPersona) && (
                <div className="mt-6 border-t pt-4">
                  <PersonaEditor
                    persona={card.draft.userPersona}
                    pending={card.draft.pendingPersona}
                    onChange={card.persona}
                    onAccept={card.acceptPersona}
                    signedIn={session.ownerKind === "user"}
                    title={<h3 className="font-heading font-semibold">{tp("titleProposal")}</h3>}
                    emptyHint={tp("emptyCard")}
                  />
                </div>
              )}
            </>
          )}
          <ScrollTopButton className="mt-2" onScrollTop={stopFollowing} />
        </aside>
      </div>
    </div>
  );
}
