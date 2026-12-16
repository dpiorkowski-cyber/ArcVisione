"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { CopyButton } from "@/components/cards/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Link } from "@/i18n/navigation";
import { PERSONA_LIMITS } from "@/lib/cards/schema";
import type { PersonaView } from "@/lib/personas/store";

/** Lista „Moich person”: podgląd, kopiowanie, edycja i usuwanie (tylko własne, API sprawdza). */
export function PersonaList({ initial }: { initial: PersonaView[] }) {
  const t = useTranslations("MyPersonas");
  const [personas, setPersonas] = useState(initial);

  if (personas.length === 0) return <p className="text-muted-foreground">{t("empty")}</p>;

  return (
    <ul className="flex flex-col gap-4">
      {personas.map((persona) => (
        <li key={persona.id}>
          <PersonaItem
            persona={persona}
            onSaved={(next) => setPersonas((list) => list.map((p) => (p.id === next.id ? next : p)))}
            onDeleted={() => setPersonas((list) => list.filter((p) => p.id !== persona.id))}
          />
        </li>
      ))}
    </ul>
  );
}

function PersonaItem({
  persona,
  onSaved,
  onDeleted,
}: {
  persona: PersonaView;
  onSaved: (persona: PersonaView) => void;
  onDeleted: () => void;
}) {
  const t = useTranslations("MyPersonas");
  const tp = useTranslations("Persona");
  const ids = useId();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(persona.name);
  const [description, setDescription] = useState(persona.description);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function call(method: "PATCH" | "DELETE", body?: unknown): Promise<Response | null> {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/personas/${persona.id}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error(String(res.status));
      return res;
    } catch {
      setError(true);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const res = await call("PATCH", { name, description });
    if (!res) return;
    onSaved((await res.json()).persona);
    setEditing(false);
  }

  async function remove() {
    if (await call("DELETE")) onDeleted();
  }

  return (
    <article className="flex flex-col gap-3 rounded-xl border p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold">{persona.name}</h2>
        {persona.card && (
          <Link href={`/cards/${persona.card.id}`} className="text-sm underline underline-offset-4">
            {t("forCard", { name: persona.card.name })}
          </Link>
        )}
      </header>

      {editing ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${ids}-name`}>{tp("name")}</Label>
            <Input
              id={`${ids}-name`}
              value={name}
              maxLength={PERSONA_LIMITS.name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${ids}-description`}>{tp("description")}</Label>
            <Textarea
              id={`${ids}-description`}
              value={description}
              maxLength={PERSONA_LIMITS.description}
              rows={8}
              className="text-sm"
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy || !name.trim() || !description.trim()}
              onClick={() => void save()}
            >
              {t("save")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setName(persona.name);
                setDescription(persona.description);
                setEditing(false);
              }}
            >
              {t("cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm whitespace-pre-wrap">{persona.description}</p>
      )}

      {!editing && (
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton
            text={`${persona.name}\n\n${persona.description}`}
            label={tp("copy")}
            copiedLabel={tp("copied")}
          />
          <Button size="xs" variant="outline" onClick={() => setEditing(true)}>
            {t("edit")}
          </Button>
          {confirmDelete ? (
            <>
              <span className="text-xs">{t("confirmDelete")}</span>
              <Button size="xs" variant="destructive" disabled={busy} onClick={() => void remove()}>
                {t("delete")}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setConfirmDelete(false)}>
                {t("cancel")}
              </Button>
            </>
          ) : (
            <Button size="xs" variant="ghost" onClick={() => setConfirmDelete(true)}>
              {t("delete")}
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {t("error")}
        </p>
      )}
    </article>
  );
}
