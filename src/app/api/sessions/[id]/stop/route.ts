import { sessionFromRequest } from "@/lib/sessions/access";
import { stopGeneration } from "@/lib/sessions/generations";

// Przycisk Stop: przerywa trwającą generację odpowiedzi w sesji właściciela.
// Strumień w POST .../messages kończy się zdarzeniem `stopped` z zapisanym fragmentem.

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/sessions/[id]/stop">,
): Promise<Response> {
  const { id } = await params;
  const result = await sessionFromRequest(request, id);
  if ("error" in result) return result.error;

  const stopped = stopGeneration(result.session.id);
  return Response.json({ stopped });
}
