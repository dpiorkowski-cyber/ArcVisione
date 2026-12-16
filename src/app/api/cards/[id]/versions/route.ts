import { connection } from "next/server";
import { getEditableCard } from "@/lib/cards/store";
import { listCardVersions } from "@/lib/cards/versions";
import { apiError } from "@/lib/http/responses";
import { getViewer } from "@/lib/viewer";

// Historia zmian karty (M3): tylko dla tego, kto może kartę edytować (visibility.ts).
// Inni dostają 404, jak przy edycji.

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/cards/[id]/versions">,
): Promise<Response> {
  await connection();
  const { id } = await params;
  const card = await getEditableCard(await getViewer(), id);
  if (!card) return apiError("not_found", 404);
  return Response.json(
    { current: card.version, versions: await listCardVersions(id) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
