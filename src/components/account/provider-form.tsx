"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ConnectionView, ProviderType } from "@/lib/providers/types";

// Ustawienia -> Providerzy (Faza 5): lista połączeń z maską klucza, dodawanie
// (klucz -> „Testuj i pobierz modele” -> wybór modelu -> zapis), zmiana i usuwanie.
// Klucz jest tylko w polu formularza i w treści żądania POST/PATCH; serwer go nie odsyła.

const TYPES: ProviderType[] = ["OPENROUTER", "OPENAI", "ANTHROPIC"];
// Serwer w tailnecie (M7): tylko admin (serwer i tak sprawdza rolę i adres).
const ADMIN_TYPES: ProviderType[] = [...TYPES, "TAILNET"];
const SELECT =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-panel";

type Model = { id: string; contextLength?: number };
type ErrorCode = string | null;

async function readError(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return typeof body?.error === "string" ? body.error : "internal";
}

const KNOWN_ERRORS = [
  "invalid_key",
  "provider_unavailable",
  "timeout",
  "connection_limit",
  "model_not_available",
  "encryption_unavailable",
  "key_unreadable",
  "invalid_input",
  "admin_only",
  "tailnet_url_invalid",
  "tailnet_address",
] as const;
type KnownError = (typeof KNOWN_ERRORS)[number];

function isKnownError(code: string): code is KnownError {
  return (KNOWN_ERRORS as readonly string[]).includes(code);
}

function ErrorText({ code }: { code: ErrorCode }) {
  const t = useTranslations("Providers.errors");
  if (!code) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {isKnownError(code) ? t(code) : t("internal")}
    </p>
  );
}

function ModelPicker({
  id,
  models,
  value,
  onChange,
}: {
  id: string;
  models: Model[] | null;
  value: string;
  onChange: (v: string) => void;
}) {
  const t = useTranslations("Providers");
  if (models && models.length > 0) {
    return (
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={SELECT}>
        <option value="" disabled>
          {t("chooseModel")}
        </option>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.contextLength ? `${m.id} (${Math.round(m.contextLength / 1000)}k)` : m.id}
          </option>
        ))}
      </select>
    );
  }
  return (
    <>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} maxLength={200} />
      {models && <p className="text-xs text-muted-foreground">{t("emptyModels")}</p>}
    </>
  );
}

export function ProviderManager({
  initial,
  isAdmin = false,
}: {
  initial: ConnectionView[];
  isAdmin?: boolean;
}) {
  const t = useTranslations("Providers");
  const [connections, setConnections] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);

  async function reload() {
    const res = await fetch("/api/me/providers", { cache: "no-store" });
    if (res.ok)
      setConnections(((await res.json()) as { connections: ConnectionView[] }).connections);
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h2 className="font-heading text-lg font-semibold">{t("listTitle")}</h2>
        {connections.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {connections.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 rounded-xl border p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{c.label}</span>
                    <span className="text-xs break-all text-muted-foreground">
                      {t(`types.${c.type}`)} · {c.model} ·{" "}
                      {c.keyHint ? <code>{c.keyHint}</code> : t("noKey")}
                    </span>
                    {c.baseUrl && (
                      <span className="text-xs break-all text-muted-foreground">
                        <code>{c.baseUrl}</code>
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setEditing(editing === c.id ? null : c.id)}
                    >
                      {editing === c.id ? t("cancel") : t("edit")}
                    </Button>
                    <DeleteButton
                      id={c.id}
                      label={c.label}
                      onDeleted={async () => {
                        if (editing === c.id) setEditing(null);
                        await reload();
                      }}
                    />
                  </div>
                </div>
                {editing === c.id && (
                  <EditConnection
                    connection={c}
                    onSaved={async () => {
                      setEditing(null);
                      await reload();
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <AddConnection onSaved={reload} types={isAdmin ? ADMIN_TYPES : TYPES} />
      <p className="text-xs text-muted-foreground">{t("privacyNote")}</p>
    </div>
  );
}

function DeleteButton({
  id,
  label,
  onDeleted,
}: {
  id: string;
  label: string;
  onDeleted: () => Promise<void>;
}) {
  const t = useTranslations("Providers");
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="destructive"
      disabled={pending}
      onClick={async () => {
        if (!window.confirm(t("confirmDelete", { label }))) return;
        setPending(true);
        try {
          await fetch(`/api/me/providers/${encodeURIComponent(id)}`, { method: "DELETE" });
          await onDeleted();
        } finally {
          setPending(false);
        }
      }}
    >
      {t("delete")}
    </Button>
  );
}

function AddConnection({
  onSaved,
  types,
}: {
  onSaved: () => Promise<void>;
  types: ProviderType[];
}) {
  const t = useTranslations("Providers");
  const ids = useId();
  const [type, setType] = useState<ProviderType>("OPENROUTER");
  const [label, setLabel] = useState("");
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const tailnet = type === "TAILNET";
  // TAILNET: adres wymagany, klucz opcjonalny (pusty albo min. 8 znaków).
  const canTest = tailnet
    ? baseUrl.trim().length > 0 && (key.trim().length === 0 || key.trim().length >= 8)
    : key.trim().length >= 8;
  const target = tailnet ? { type, key: key.trim(), baseUrl } : { type, key };
  const [models, setModels] = useState<Model[] | null>(null);
  const [model, setModel] = useState("");
  const [error, setError] = useState<ErrorCode>(null);
  const [pending, setPending] = useState<"test" | "save" | null>(null);
  const [saved, setSaved] = useState(false);

  function resetModels() {
    setModels(null);
    setModel("");
    setSaved(false);
  }

  async function testKey() {
    setPending("test");
    setError(null);
    setSaved(false);
    try {
      const res = await fetch("/api/me/providers/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target),
      });
      if (!res.ok) {
        setError(await readError(res));
        setModels(null);
        return;
      }
      const list = ((await res.json()) as { models: Model[] }).models;
      setModels(list);
      if (!list.some((m) => m.id === model)) setModel("");
    } catch {
      setError("provider_unavailable");
    } finally {
      setPending(null);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!models || !model || !label.trim()) return;
    setPending("save");
    setError(null);
    try {
      const res = await fetch("/api/me/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...target, label, model }),
      });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      setKey("");
      setBaseUrl("");
      setLabel("");
      resetModels();
      setSaved(true);
      await onSaved();
    } catch {
      setError("provider_unavailable");
    } finally {
      setPending(null);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4 rounded-xl border p-4">
      <h2 className="font-heading text-lg font-semibold">{t("addTitle")}</h2>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-type`}>{t("type")}</Label>
        <select
          id={`${ids}-type`}
          value={type}
          onChange={(e) => {
            setType(e.target.value as ProviderType);
            resetModels();
          }}
          className={SELECT}
        >
          {types.map((p) => (
            <option key={p} value={p}>
              {t(`types.${p}`)}
            </option>
          ))}
        </select>
      </div>
      {tailnet && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-url`}>{t("baseUrl")}</Label>
          <Input
            id={`${ids}-url`}
            value={baseUrl}
            onChange={(e) => {
              setBaseUrl(e.target.value);
              resetModels();
            }}
            maxLength={300}
            spellCheck={false}
            placeholder="http://gpu-box.tail1234.ts.net:8000/api/v1"
          />
          <p className="text-xs text-muted-foreground">{t("baseUrlHint")}</p>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-label`}>{t("label")}</Label>
        <Input
          id={`${ids}-label`}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={60}
          placeholder={t("labelPlaceholder")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-key`}>{tailnet ? t("keyOptional") : t("key")}</Label>
        <Input
          id={`${ids}-key`}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
            resetModels();
          }}
          maxLength={400}
        />
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={!canTest || pending !== null}
            onClick={testKey}
          >
            {pending === "test" ? t("testing") : t("test")}
          </Button>
        </div>
      </div>
      {models && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-model`}>{t("model")}</Label>
          <ModelPicker id={`${ids}-model`} models={models} value={model} onChange={setModel} />
        </div>
      )}
      <ErrorText code={error} />
      {saved && (
        <p role="status" className="text-sm text-emerald-600">
          {t("saved")}
        </p>
      )}
      <div>
        <Button type="submit" disabled={!models || !model || !label.trim() || pending !== null}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
}

function EditConnection({
  connection,
  onSaved,
}: {
  connection: ConnectionView;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("Providers");
  const ids = useId();
  const [label, setLabel] = useState(connection.label);
  const [model, setModel] = useState(connection.model);
  const [key, setKey] = useState("");
  const tailnet = connection.type === "TAILNET";
  const [baseUrl, setBaseUrl] = useState(connection.baseUrl ?? "");
  const urlChanged = tailnet && baseUrl.trim() !== (connection.baseUrl ?? "");
  const [models, setModels] = useState<Model[] | null>(null);
  const [error, setError] = useState<ErrorCode>(null);
  const [pending, setPending] = useState(false);

  async function loadModels() {
    setPending(true);
    setError(null);
    try {
      // Nowy klucz / adres: test z formularza; inaczej zapisane połączenie (klucz na serwerze).
      const body = key.trim()
        ? { type: connection.type, key: key.trim(), ...(tailnet ? { baseUrl } : {}) }
        : { id: connection.id, ...(urlChanged ? { baseUrl } : {}) };
      const res = await fetch("/api/me/providers/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      setModels(((await res.json()) as { models: Model[] }).models);
    } catch {
      setError("provider_unavailable");
    } finally {
      setPending(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const body: Record<string, string> = {};
      if (label.trim() !== connection.label) body.label = label;
      if (model.trim() !== connection.model) body.model = model;
      if (key.trim()) body.key = key;
      if (urlChanged) body.baseUrl = baseUrl;
      if (Object.keys(body).length === 0) {
        await onSaved();
        return;
      }
      const res = await fetch(`/api/me/providers/${encodeURIComponent(connection.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      await onSaved();
    } catch {
      setError("provider_unavailable");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3 border-t pt-3">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-label`}>{t("label")}</Label>
        <Input
          id={`${ids}-label`}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={60}
        />
      </div>
      {tailnet && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${ids}-url`}>{t("baseUrl")}</Label>
          <Input
            id={`${ids}-url`}
            value={baseUrl}
            onChange={(e) => {
              setBaseUrl(e.target.value);
              setModels(null);
            }}
            maxLength={300}
            spellCheck={false}
          />
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-key`}>{t("newKey")}</Label>
        <Input
          id={`${ids}-key`}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
            setModels(null);
          }}
          maxLength={400}
          placeholder={t("newKeyPlaceholder")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-model`}>{t("model")}</Label>
        <ModelPicker id={`${ids}-model`} models={models} value={model} onChange={setModel} />
        <div>
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={loadModels}>
            {t("loadModels")}
          </Button>
        </div>
      </div>
      <ErrorText code={error} />
      <div>
        <Button type="submit" size="sm" disabled={pending || !label.trim() || !model.trim()}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
