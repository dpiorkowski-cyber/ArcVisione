"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin/users", key: "users" },
  { href: "/admin/recipes", key: "recipes" },
  { href: "/admin/model", key: "model" },
] as const;

/** Poziome podmenu panelu admina. Wymaga <Suspense> (usePathname przy cacheComponents). */
export function AdminTabs() {
  const t = useTranslations("Admin");
  const pathname = usePathname();
  return (
    <nav aria-label={t("nav")} className="flex flex-wrap gap-1 border-b pb-2">
      {TABS.map((tab) => {
        const active = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm",
              active ? "bg-secondary font-medium" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {t(`tabs.${tab.key}`)}
          </Link>
        );
      })}
    </nav>
  );
}
