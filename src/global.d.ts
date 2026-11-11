import type { routing } from "@/i18n/routing";
import type messages from "../messages/pl.json";

// Typowane klucze tłumaczeń i języki w next-intl.
declare module "next-intl" {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: typeof messages;
  }
}
