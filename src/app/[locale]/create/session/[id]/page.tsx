import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { CreatorScreen } from "@/components/creator/creator-screen";
import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { listConnections } from "@/lib/providers/store";
import { currentOwner } from "@/lib/sessions/access";
import { finishedSessionCardId, loadSession, toSessionView } from "@/lib/sessions/store";

// Ekran kreatora. Dane sesji zależą od sesji / cookie gościa, więc renderowane dynamicznie.
export default function SessionPage({ params }: PageProps<"/[locale]/create/session/[id]">) {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}>
      <SessionContent params={params} />
    </Suspense>
  );
}

async function SessionContent({
  params,
}: Pick<PageProps<"/[locale]/create/session/[id]">, "params">) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);

  const owner = await currentOwner();
  if (!owner) notFound();
  const session = await loadSession(id, owner);
  if (!session) {
    // Sesja zakończona zapisem karty: stary link kreatora prowadzi do karty.
    const cardId = await finishedSessionCardId(id, owner);
    if (cardId) redirect({ href: `/cards/${cardId}`, locale: locale as Locale });
    notFound();
  }

  // Własne połączenia (bez klucza): przełączenie modelu po błędzie (Faza 5).
  const providerOptions =
    owner.kind === "user"
      ? (await listConnections(owner.userId)).map(({ id, label, model, type }) => ({
          id,
          label,
          model,
          localLike: type === "TAILNET",
        }))
      : [];

  return (
    <CreatorScreen
      key={session.id}
      session={toSessionView(session)}
      providerOptions={providerOptions}
    />
  );
}
