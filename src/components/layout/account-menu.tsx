import { getTranslations } from "next-intl/server";
import { LogoutButton } from "@/components/auth/logout-button";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/viewer";

/** Część nagłówka zależna od sesji (dane dynamiczne: renderowane w <Suspense>). */
export async function AccountMenu() {
  const t = await getTranslations("Header");
  const user = await getCurrentUser();

  if (!user) {
    return (
      <>
        <Link href="/login" className="hover:underline">
          {t("login")}
        </Link>
        <Link href="/register" className="hover:underline">
          {t("register")}
        </Link>
      </>
    );
  }

  return (
    <>
      <Link href="/me/cards" className="hover:underline">
        {t("myCards")}
      </Link>
      <Link href="/me/personas" className="hover:underline">
        {t("myPersonas")}
      </Link>
      {user.role === "ADMIN" && (
        <Link href="/admin/users" className="hover:underline">
          {t("admin")}
        </Link>
      )}
      <Link href="/settings" className="hover:underline" title={user.email}>
        {user.username}
      </Link>
      <LogoutButton />
    </>
  );
}
