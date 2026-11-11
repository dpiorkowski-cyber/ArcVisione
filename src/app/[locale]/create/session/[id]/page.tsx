import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { CreatorScreen } from "@/components/creator/creator-screen";
import type { Locale } from "@/i18n/routing";
import { readGuestId } from "@/lib/guest";
import { loadSession, toSessionView } from "@/lib/sessions/store";

// Ekran kreatora. Dane sesji zależą od cookie gościa, więc renderowane dynamicznie.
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

  const guestId = await readGuestId();
  if (!guestId) notFound();
  const session = await loadSession(id, { guestId });
  if (!session) notFound();

  return <CreatorScreen key={session.id} session={toSessionView(session)} />;
}
