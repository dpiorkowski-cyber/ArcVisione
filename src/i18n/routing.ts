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
});
