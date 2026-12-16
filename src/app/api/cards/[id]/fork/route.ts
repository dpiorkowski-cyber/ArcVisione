import { FORKS_PER_DAY, forkCard } from "@/lib/cards/store";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { copyLorebook, setCardLorebook } from "@/lib/lorebooks/store";
import { consumeRateLimit } from "@/lib/ratelimit";
import { getViewer } from "@/lib/viewer";

// „Zrób własną wersję” (M4): prywatna kopia karty widocznej dla zalogowanego, z atrybucją.
// Karta niewidoczna (visibility.ts) = 404; gość = 401. Lorebook karty kopiowany jak przy
// „Kopiuj” lorebooka (tylko widoczny; limit / kategoria = fork bez lorebooka, `lorebook: skipped`).

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/cards/[id]/fork">,
): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;
  const { id } = await params;
  const viewer = await getViewer();
  if (viewer.kind !== "user") return apiError("unauthorized", 401);
  if (!(await consumeRateLimit(`user:${viewer.userId}`, "card_fork", FORKS_PER_DAY))) {
    return apiError("rate_limited", 429);
  }

  const fork = await forkCard(viewer, id);
  if (!fork) return apiError("not_found", 404);

  let lorebook: "copied" | "skipped" | null = null;
  if (fork.lorebookId) {
    const copied = await copyLorebook(viewer, fork.lorebookId);
    const attached = copied.ok ? await setCardLorebook(viewer, fork.id, copied.value.id) : copied;
    lorebook = attached.ok ? "copied" : "skipped";
  }
  return Response.json({ id: fork.id, lorebook }, { status: 201 });
}
