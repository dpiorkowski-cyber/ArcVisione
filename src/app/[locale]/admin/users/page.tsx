import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { UserActions } from "@/components/admin/user-actions";
import { Badge } from "@/components/ui/badge";
import type { Locale } from "@/i18n/routing";
import { listUsersForAdmin } from "@/lib/auth/admin";
import { accountStatusSchema } from "@/lib/auth/account";
import { getCurrentUser } from "@/lib/viewer";

export default async function AdminUsersPage({ params }: PageProps<"/[locale]/admin/users">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("AdminUsers");

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </header>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}>
        <UserTable />
      </Suspense>
    </section>
  );
}

async function UserTable() {
  const me = await getCurrentUser();
  // Ukrycie w UI to nie zabezpieczenie: endpointy /api/admin/* też sprawdzają rolę.
  if (!me || me.role !== "ADMIN") notFound();

  const [users, t, format] = await Promise.all([
    listUsersForAdmin(),
    getTranslations("AdminUsers"),
    getFormatter(),
  ]);
  const pending = users.filter((u) => u.status === "PENDING").length;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t("pendingCount", { count: pending })}</p>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="p-2 font-medium">{t("username")}</th>
              <th className="p-2 font-medium">{t("email")}</th>
              <th className="p-2 font-medium">{t("created")}</th>
              <th className="p-2 font-medium">{t("status")}</th>
              <th className="p-2 font-medium">{t("actions")}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const status = accountStatusSchema.catch("BLOCKED").parse(u.status);
              return (
                <tr key={u.id} className="border-t align-top">
                  <td className="p-2">
                    {u.username}
                    {u.role === "ADMIN" && (
                      <Badge variant="secondary" className="ml-2">
                        {t("adminRole")}
                      </Badge>
                    )}
                  </td>
                  <td className="p-2 break-all">{u.email}</td>
                  <td className="p-2 whitespace-nowrap">
                    {format.dateTime(u.createdAt, { dateStyle: "medium" })}
                  </td>
                  <td className="p-2">
                    <Badge variant={status === "PENDING" ? "default" : "outline"}>
                      {t(`statuses.${status}`)}
                    </Badge>
                  </td>
                  <td className="p-2">
                    <UserActions
                      userId={u.id}
                      status={status}
                      editable={u.id !== me.id && u.role !== "ADMIN"}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
