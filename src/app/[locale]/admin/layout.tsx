import { Suspense } from "react";
import { AdminTabs } from "@/components/admin/admin-tabs";

// Panel admina: poziome podmenu (Użytkownicy | Recipes i prompty | Model AI). Uprawnienia
// sprawdza każda strona i każdy endpoint /api/admin/* (ukrycie w UI to nie zabezpieczenie).
export default function AdminLayout({ children }: LayoutProps<"/[locale]/admin">) {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<div className="h-10" />}>
        <AdminTabs />
      </Suspense>
      {children}
    </div>
  );
}
