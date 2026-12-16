import { z } from "zod";
import { visibleCardsWhere, type Viewer } from "@/lib/cards/visibility";
import { PERSONA_LIMITS } from "@/lib/cards/schema";
import { db } from "@/lib/db";

// „Moje persony”: persony użytkownika (postać, którą gra w SillyTavern). Tylko zalogowany,
// zawsze w zakresie właściciela. Link do karty tylko, gdy karta jest dla niego widoczna
// (visibility.ts) - persona nie zdradza nazwy karty, która stała się prywatna / NSFW.

export const personaInputSchema = z.object({
  name: z.string().trim().min(1).max(PERSONA_LIMITS.name),
  description: z.string().trim().min(1).max(PERSONA_LIMITS.description),
});

export type PersonaInput = z.infer<typeof personaInputSchema>;

export interface PersonaView {
  id: string;
  name: string;
  description: string;
  /** Karta, do której persona powstała - tylko widoczna dla właściciela persony. */
  card: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

/** Limit person na konto (ochrona bazy przed zalewem). */
export const PERSONAS_PER_USER = 500;

type Row = {
  id: string;
  name: string;
  description: string;
  cardId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

async function toViews(viewer: Viewer, rows: Row[]): Promise<PersonaView[]> {
  const cardIds = [...new Set(rows.flatMap((r) => (r.cardId ? [r.cardId] : [])))];
  const cards = cardIds.length
    ? await db.card.findMany({
        where: { AND: [{ id: { in: cardIds } }, visibleCardsWhere(viewer)] },
        select: { id: true, name: true },
      })
    : [];
  const byId = new Map(cards.map((c) => [c.id, c]));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    card: (r.cardId && byId.get(r.cardId)) || null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

function userViewer(viewer: Viewer): string | null {
  return viewer.kind === "user" ? viewer.userId : null;
}

export async function listMyPersonas(viewer: Viewer): Promise<PersonaView[]> {
  const ownerId = userViewer(viewer);
  if (!ownerId) return [];
  const rows = await db.persona.findMany({
    where: { ownerId },
    orderBy: { updatedAt: "desc" },
  });
  return toViews(viewer, rows);
}

export type CreatePersonaResult =
  | { ok: true; persona: PersonaView }
  | { ok: false; error: "unauthorized" | "not_found" | "limit" };

/** Nowa persona; `cardId` tylko karty widocznej dla użytkownika (inaczej not_found). */
export async function createPersona(
  viewer: Viewer,
  input: PersonaInput,
  cardId?: string,
): Promise<CreatePersonaResult> {
  const ownerId = userViewer(viewer);
  if (!ownerId) return { ok: false, error: "unauthorized" };
  if (cardId) {
    const card = await db.card.findFirst({
      where: { AND: [{ id: cardId }, visibleCardsWhere(viewer)] },
      select: { id: true },
    });
    if (!card) return { ok: false, error: "not_found" };
  }
  if ((await db.persona.count({ where: { ownerId } })) >= PERSONAS_PER_USER) {
    return { ok: false, error: "limit" };
  }
  const row = await db.persona.create({
    data: { ownerId, name: input.name, description: input.description, cardId: cardId ?? null },
  });
  const [persona] = await toViews(viewer, [row]);
  return { ok: true, persona: persona! };
}

export async function updatePersona(
  viewer: Viewer,
  id: string,
  input: PersonaInput,
): Promise<PersonaView | null> {
  const ownerId = userViewer(viewer);
  if (!ownerId) return null;
  const { count } = await db.persona.updateMany({
    where: { id, ownerId },
    data: { name: input.name, description: input.description },
  });
  if (count === 0) return null;
  const row = await db.persona.findFirst({ where: { id, ownerId } });
  return row ? ((await toViews(viewer, [row]))[0] ?? null) : null;
}

export async function deletePersona(viewer: Viewer, id: string): Promise<boolean> {
  const ownerId = userViewer(viewer);
  if (!ownerId) return false;
  const { count } = await db.persona.deleteMany({ where: { id, ownerId } });
  return count > 0;
}
