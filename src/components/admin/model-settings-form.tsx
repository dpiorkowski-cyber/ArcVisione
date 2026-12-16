"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SettingView } from "@/lib/settings";

/**
 * Ustawienia modelu AI: puste pole = wartość z .env (pokazana jako podpowiedź).
 * Zmiana działa od następnej odpowiedzi modelu, bez restartu serwera.
 */
export function ModelSettingsForm() {
  const t = useTranslations("AdminModel");
  const ids = useId();
  const [settings, setSettings] = useState<SettingView[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [invalid, setInvalid] = useState<string[]>([]);

  function apply(next: SettingView[]) {
    setSettings(next);
    setValues(Object.fromEntries(next.map((s) => [s.key, s.value ?? ""])));
  }

  useEffect(() => {
    fetch("/api/admin/settings", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ settings: SettingView[] }>) : null))
      .then((body) => body && apply(body.settings))
      .catch(() => {});
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus("idle");
    setInvalid([]);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          values: Object.fromEntries(
            settings.map((s) => [s.key, values[s.key]?.trim() ? values[s.key] : null]),
          ),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        settings?: SettingView[];
        fields?: string[];
      };
      if (!res.ok || !body.settings) {
        setInvalid(body.fields ?? []);
        setStatus("error");
        return;
      }
      apply(body.settings);
      setStatus("saved");
    } catch {
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {settings.map((s) => (
          <div
            key={s.key}
            className={
              s.key === "LOCAL_LLM_LLAMACPP_ARGS"
                ? "flex flex-col gap-1.5 sm:col-span-2"
                : "flex flex-col gap-1.5"
            }
          >
            <Label htmlFor={`${ids}-${s.key}`}>{t(`fields.${s.key}`)}</Label>
            {s.key === "LOCAL_LLM_THINKING" ? (
              <select
                id={`${ids}-${s.key}`}
                value={values[s.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [s.key]: e.target.value }))}
                className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-panel"
              >
                <option value="">{t("fromEnv", { value: s.envValue })}</option>
                <option value="on">on</option>
                <option value="off">off</option>
              </select>
            ) : (
              <Input
                id={`${ids}-${s.key}`}
                value={values[s.key] ?? ""}
                placeholder={t("fromEnv", { value: s.envValue })}
                aria-invalid={invalid.includes(s.key) || undefined}
                onChange={(e) => setValues((v) => ({ ...v, [s.key]: e.target.value }))}
              />
            )}
            <span className="font-mono text-xs text-muted-foreground">{s.key}</span>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{t("hint")}</p>
      <p className="text-xs text-muted-foreground">{t("llamacppHint")}</p>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy || settings.length === 0}>
          {t("save")}
        </Button>
        <span role="status" className="text-sm">
          {status === "saved" && t("saved")}
        </span>
        {status === "error" && (
          <span role="alert" className="text-sm text-destructive">
            {t("error")}
          </span>
        )}
      </div>
    </form>
  );
}
