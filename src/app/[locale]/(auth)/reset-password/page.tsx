import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { Suspense, use } from "react";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import type { Locale } from "@/i18n/routing";

export default function ResetPasswordPage({ params }: PageProps<"/[locale]/reset-password">) {
  setRequestLocale(use(params).locale as Locale);
  const t = useTranslations("ResetPassword");

  return (
    <section className="mx-auto flex w-full max-w-sm flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </header>
      {/* Token z adresu jest znany dopiero w runtime. */}
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </section>
  );
}
