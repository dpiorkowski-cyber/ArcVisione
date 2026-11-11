import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("NotFound");

  return (
    <section className="flex flex-col gap-3">
      <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      <Link href="/" className="text-sm underline underline-offset-4">
        {t("back")}
      </Link>
    </section>
  );
}
