"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

// Motyw: domyślnie ciemny (klasa `dark` na <html> już w HTML z serwera, więc bez mignięcia).
// Wybór jasnego motywu zapamiętuje przeglądarka (localStorage) i stosuje go po starcie.
// Bez skryptu inline (CLAUDE.md: zakaz dangerouslySetInnerHTML) - koszt: przy pełnym
// przeładowaniu użytkownik jasnego motywu może przez chwilę zobaczyć ciemny.

const STORAGE_KEY = "av-theme";
const EVENT = "av-theme-change";

function isDark(): boolean {
  return document.documentElement.classList.contains("dark");
}

function apply(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}

export function ThemeToggle() {
  const t = useTranslations("Theme");
  const dark = useSyncExternalStore(subscribe, isDark, () => true);

  // Zapamiętany wybór (tylko DOM, bez setState w efekcie).
  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === "light") apply(false);
    } catch {
      // localStorage niedostępny (tryb prywatny itp.) - zostaje domyślny ciemny.
    }
  }, []);

  function toggle() {
    const next = !dark;
    apply(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "dark" : "light");
    } catch {
      // jw.
    }
  }

  return (
    <Button
      size="icon-sm"
      variant="ghost"
      onClick={toggle}
      aria-label={t("label")}
      title={dark ? t("light") : t("dark")}
    >
      {dark ? <SunIcon /> : <MoonIcon />}
    </Button>
  );
}
