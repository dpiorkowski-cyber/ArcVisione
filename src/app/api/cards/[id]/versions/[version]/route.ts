import { connection } from "next/server";
import { z } from "zod";
import { getEditableCard, updateCard } from "@/lib/cards/store";
import { getCardVersion } from "@/lib/cards/versions";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { getViewer } from "@/lib/viewer";

// Jedna wersja karty: GET = podgląd, POST = przywrócenie (M3). Tylko edytujący kartę
// (visibility.ts). Przywrócenie zapisuje treść wersji jako nową wersję (historia zostaje);
// obraz, kategoria i widoczność bez zmian.

const versionSchema = z.coerce.number().int().min(1).max(1_000_000);

async function load(id: string, rawVersion: string) {
  const version = versionSchema.safeParse(rawVersion);
  if (!version.success) return null;
  const card = await getEditableCard(await getViewer(), id);
  if (!card) return null;
  const snapshot = await getCardVersion(id, version.data);
  return snapshot ? { card, snapshot } : null;
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/cards/[id]/versions/[version]">,
): Promise<Response> {
  await connection();
  const { id, version } = await params;
  const found = await load(id, version);
  if (!found) return apiError("not_found", 404);
  return Response.json(found.snapshot, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/cards/[id]/versions/[version]">,
): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;
  const { id, version } = await params;
  const found = await load(id, version);
  if (!found) return apiError("not_found", 404);
  const { card, snapshot } = found;
  await updateCard(
    id,
    {
      name: snapshot.name,
      description: snapshot.description,
      firstMessage: snapshot.firstMessage,
      tags: snapshot.tags,
      imagePrompt: snapshot.imagePrompt ?? "",
      sceneHeaderModel: snapshot.sceneHeaderModel,
      userPersona: snapshot.userPersona,
      alternateGreetings: snapshot.alternateGreetings,
      systemPrompt: snapshot.systemPrompt,
      postHistory: snapshot.postHistory,
    },
    card.kind,
  );
  return new Response(null, { status: 204 });
}
