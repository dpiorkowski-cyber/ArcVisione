import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { hasPersona, userPersonaSchema, type UserPersona } from "./schema";

// Historia zmian treści karty (Faza 5.2, M3). `updateCard` zapisuje migawkę treści sprzed
// zmiany (w tej samej transakcji). Przywrócenie = zwykły `updateCard` z polami migawki, więc
// powstaje nowa wersja, a historia się nie urywa. Obraz, kategoria i widoczność nie są
// wersjonowane. Dostęp (lista, podgląd, przywrócenie) wyłącznie dla tego, kto może kartę
// edytować (`getEditableCard` -> visibility.ts).

/** Maks. liczba zapamiętanych wersji na kartę (najstarsze są usuwane). */
export const MAX_CARD_VERSIONS = 50;

/** Treść karty w migawce: surowe wartości kolumn (JSON-y jako tekst). */
export const versionSnapshotSchema = z.object({
  name: z.string(),
  description: z.string(),
  firstMessage: z.string(),
  tags: z.array(z.string()),
  imagePrompt: z.string().nullable(),
  sceneHeaderModel: z.string().nullable(),
  userPersona: z.string().nullable(),
  alternateGreetings: z.string().nullable(),
  systemPrompt: z.string().nullable(),
  postHistory: z.string().nullable(),
});
export type VersionSnapshot = z.infer<typeof versionSnapshotSchema>;

const snapshotSelect = {
  name: true,
  description: true,
  firstMessage: true,
  imagePrompt: true,
  sceneHeaderModel: true,
  userPersona: true,
  alternateGreetings: true,
  systemPrompt: true,
  postHistory: true,
  version: true,
  updatedAt: true,
  tags: { select: { tag: { select: { name: true } } } },
} satisfies Prisma.CardSelect;

type SnapshotRow = Prisma.CardGetPayload<{ select: typeof snapshotSelect }>;

function toSnapshot(row: SnapshotRow): VersionSnapshot {
  return {
    name: row.name,
    description: row.description,
    firstMessage: row.firstMessage,
    tags: row.tags.map((t) => t.tag.name).sort(),
    imagePrompt: row.imagePrompt,
    sceneHeaderModel: row.sceneHeaderModel,
    userPersona: row.userPersona,
    alternateGreetings: row.alternateGreetings,
    systemPrompt: row.systemPrompt,
    postHistory: row.postHistory,
  };
}

/** Stan karty przed zmianą (do porównania i migawki). */
export async function readSnapshot(
  tx: Prisma.TransactionClient,
  cardId: string,
): Promise<{ snapshot: VersionSnapshot; version: number; savedAt: Date }> {
  const row = await tx.card.findUniqueOrThrow({ where: { id: cardId }, select: snapshotSelect });
  return { snapshot: toSnapshot(row), version: row.version, savedAt: row.updatedAt };
}

/**
 * Zapisuje migawkę sprzed zmiany, gdy treść po zmianie jest inna (zapis bez zmian nie tworzy
 * wersji). Wołane przez `updateCard` po zapisie, w tej samej transakcji.
 */
export async function recordVersion(
  tx: Prisma.TransactionClient,
  cardId: string,
  before: { snapshot: VersionSnapshot; version: number; savedAt: Date },
): Promise<void> {
  const after = (await readSnapshot(tx, cardId)).snapshot;
  if (JSON.stringify(after) === JSON.stringify(before.snapshot)) return;
  await tx.cardVersion.upsert({
    where: { cardId_version: { cardId, version: before.version } },
    create: {
      cardId,
      version: before.version,
      snapshot: JSON.stringify(before.snapshot),
      savedAt: before.savedAt,
    },
    update: { snapshot: JSON.stringify(before.snapshot), savedAt: before.savedAt },
  });
  const stale = await tx.cardVersion.findMany({
    where: { cardId },
    orderBy: { version: "desc" },
    skip: MAX_CARD_VERSIONS,
    select: { id: true },
  });
  if (stale.length) {
    await tx.cardVersion.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
  }
}

export interface CardVersionSummary {
  version: number;
  savedAt: string;
  name: string;
}

export interface CardVersionView extends CardVersionSummary {
  description: string;
  firstMessage: string;
  tags: string[];
  imagePrompt: string | null;
  sceneHeaderModel: string | null;
  alternateGreetings: string[];
  userPersona: UserPersona | null;
  systemPrompt: string;
  postHistory: string;
}

function parseSnapshot(raw: string): VersionSnapshot | null {
  try {
    const parsed = versionSnapshotSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function parseGreetings(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = z.array(z.string()).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.map((g) => g.trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function parsePersona(raw: string | null): UserPersona | null {
  if (!raw) return null;
  try {
    const parsed = userPersonaSchema.safeParse(JSON.parse(raw));
    return parsed.success && hasPersona(parsed.data) ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Lista wersji (najnowsze najpierw). Dostęp sprawdza wywołujący. */
export async function listCardVersions(cardId: string): Promise<CardVersionSummary[]> {
  const rows = await db.cardVersion.findMany({
    where: { cardId },
    orderBy: { version: "desc" },
    select: { version: true, savedAt: true, snapshot: true },
  });
  return rows.flatMap((row) => {
    const snapshot = parseSnapshot(row.snapshot);
    return snapshot
      ? [{ version: row.version, savedAt: row.savedAt.toISOString(), name: snapshot.name }]
      : [];
  });
}

/** Jedna wersja do podglądu / przywrócenia. Null = brak (albo uszkodzona migawka). */
export async function getCardVersion(
  cardId: string,
  version: number,
): Promise<CardVersionView | null> {
  const row = await db.cardVersion.findUnique({
    where: { cardId_version: { cardId, version } },
  });
  const snapshot = row ? parseSnapshot(row.snapshot) : null;
  if (!row || !snapshot) return null;
  return {
    version: row.version,
    savedAt: row.savedAt.toISOString(),
    name: snapshot.name,
    description: snapshot.description,
    firstMessage: snapshot.firstMessage,
    tags: snapshot.tags,
    imagePrompt: snapshot.imagePrompt,
    sceneHeaderModel: snapshot.sceneHeaderModel,
    alternateGreetings: parseGreetings(snapshot.alternateGreetings),
    userPersona: parsePersona(snapshot.userPersona),
    systemPrompt: snapshot.systemPrompt ?? "",
    postHistory: snapshot.postHistory ?? "",
  };
}
