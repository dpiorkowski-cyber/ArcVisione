import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { AuthForm } from "@/components/auth/auth-form";
import type { Locale } from "@/i18n/routing";

export default function RegisterPage({ params }: PageProps<"/[locale]/register">) {
  setRequestLocale(use(params).locale as Locale);
  const t = useTranslations("Auth");

  return (
    <section className="mx-auto flex w-full max-w-sm flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold">{t("registerTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("registerSubtitle")}</p>
      </header>
      <AuthForm mode="register" />
    </section>
  );
}
