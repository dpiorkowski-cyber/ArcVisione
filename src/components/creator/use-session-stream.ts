"use client";

import { useCallback, useRef, useState } from "react";
import type {
  ContextUsageView,
  StoredMessage,
  StreamErrorCode,
  StreamEvent,
} from "@/lib/sessions/types";

export type StreamErrorKey =
  StreamErrorCode | "busy" | "rate_limited" | "not_found" | "invalid_input" | "network";

export type StreamPhase =
  | { kind: "idle" }
  | { kind: "waiting" }
  | { kind: "queued"; position: number }
  | { kind: "thinking" }
  | { kind: "streaming" };

interface Options {
  sessionId: string;
  initialMessages: StoredMessage[];
  initialContext: ContextUsageView;
}

const HTTP_ERRORS: Record<number, StreamErrorKey> = {
  400: "invalid_input",
  404: "not_found",
  409: "busy",
  429: "rate_limited",
};

/** Stan rozmowy + wysyłanie wiadomości ze strumieniowaniem SSE. */
export function useSessionStream({ sessionId, initialMessages, initialContext }: Options) {
  const [messages, setMessages] = useState(initialMessages);
  const [context, setContext] = useState(initialContext);
  const [draft, setDraft] = useState("");
  const [phase, setPhase] = useState<StreamPhase>({ kind: "idle" });
  const [error, setError] = useState<StreamErrorKey | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [stopped, setStopped] = useState(false);
  /** W ostatniej odpowiedzi wykryto pętlę powtórzeń i model zaczął od nowa. */
  const [restarted, setRestarted] = useState(false);
  /** Ostatnia odpowiedź powstała na skróconej rozmowie (M6, okno kontekstu). */
  const [compressed, setCompressed] = useState(false);
  const [stopping, setStopping] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const send = useCallback(
    async (content?: string) => {
      if (abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      setError(null);
      setTruncated(false);
      setStopped(false);
      setRestarted(false);
      setCompressed(false);
      setDraft("");
      setPhase({ kind: "waiting" });

      const optimistic: StoredMessage | null = content
        ? { role: "user", content, createdAt: new Date().toISOString() }
        : null;
      if (optimistic) setMessages((prev) => [...prev, optimistic]);

      try {
        const res = await fetch(`/api/sessions/${sessionId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(content ? { content } : {}),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          if (optimistic) setMessages((prev) => prev.filter((m) => m !== optimistic));
          setError(HTTP_ERRORS[res.status] ?? "internal");
          return { ok: false as const, rejected: true };
        }

        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        let finished = false;
        while (!finished) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          let sep: number;
          while ((sep = buffer.indexOf("\n\n")) !== -1) {
            const chunk = buffer.slice(0, sep);
            buffer = buffer.slice(sep + 2);
            const data = chunk
              .split("\n")
              .filter((line) => line.startsWith("data: "))
              .map((line) => line.slice(6))
              .join("\n");
            if (!data) continue;
            const event = JSON.parse(data) as StreamEvent;
            switch (event.type) {
              case "queue":
                setPhase({ kind: "queued", position: event.position });
                break;
              case "start":
                setPhase({ kind: "streaming" });
                break;
              case "thinking":
                setPhase({ kind: "thinking" });
                break;
              case "token":
                setDraft((d) => d + event.text);
                break;
              case "restart":
                setDraft("");
                setRestarted(true);
                break;
              case "compressed":
                setCompressed(true);
                break;
              case "done":
                setMessages((prev) => [...prev, event.message]);
                setContext(event.context);
                setTruncated(event.truncated);
                setDraft("");
                finished = true;
                break;
              case "stopped": {
                const partial = event.message;
                if (partial) setMessages((prev) => [...prev, partial]);
                setContext(event.context);
                setStopped(true);
                setDraft("");
                finished = true;
                break;
              }
              case "error":
                setError(event.code);
                setDraft("");
                finished = true;
                break;
            }
          }
        }
        if (!finished) {
          // Strumień urwał się bez zdarzenia done/error.
          setError("network");
          setDraft("");
          return { ok: false as const, rejected: false };
        }
        return { ok: true as const };
      } catch {
        if (!controller.signal.aborted) setError("network");
        setDraft("");
        return { ok: false as const, rejected: false };
      } finally {
        abortRef.current = null;
        setStopping(false);
        setPhase({ kind: "idle" });
      }
    },
    [sessionId],
  );

  /** Stop: serwer przerywa generację, a strumień kończy się zdarzeniem `stopped`. */
  const stop = useCallback(async () => {
    if (!abortRef.current) return;
    setStopping(true);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/stop`, { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      // Awaryjnie: zerwanie połączenia też przerywa generację na serwerze.
      abortRef.current?.abort();
    }
  }, [sessionId]);

  /**
   * „Cofnij i popraw”: usuwa ostatnią wiadomość użytkownika bez odpowiedzi (albo z odpowiedzią
   * przerwaną) i zwraca jej treść do ponownej edycji. null = nie udało się.
   */
  const undo = useCallback(async (): Promise<string | null> => {
    if (abortRef.current) return null;
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/undo`, { method: "POST" });
      if (!res.ok) {
        setError(HTTP_ERRORS[res.status] ?? "internal");
        return null;
      }
      const body = (await res.json()) as {
        content: string;
        messages: StoredMessage[];
        context: ContextUsageView;
      };
      setMessages(body.messages);
      setContext(body.context);
      setStopped(false);
      setTruncated(false);
      return body.content;
    } catch {
      setError("network");
      return null;
    }
  }, [sessionId]);

  return {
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
  };
}
