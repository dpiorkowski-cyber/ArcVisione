import { defineRouting } from "next-intl/routing";

export const locales = ["pl", "en"] as const;
export type Locale = (typeof locales)[number];

function isLocale(value: string | undefined): value is Locale {
  return locales.includes(value as Locale);
}

// DEFAULT_LOCALE jest czytane po stronie serwera (proxy, request config).
// W bundlu klienta zmienna jest niedostępna, ale przy `localePrefix: "always"`
// klient nie potrzebuje domyślnego języka do budowania linków.
const envLocale = process.env.DEFAULT_LOCALE;

export const routing = defineRouting({
  locales,
  defaultLocale: isLocale(envLocale) ? envLocale : "pl",
  localePrefix: "always",
  // Wybór języka (przełącznik w menu) pamiętany rok, także dla gościa. Bez ciasteczka
  // język z nagłówka Accept-Language przeglądarki, potem DEFAULT_LOCALE.
  localeDetection: true,
  localeCookie: { maxAge: 60 * 60 * 24 * 365 },
});
