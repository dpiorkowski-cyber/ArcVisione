import type { Prisma } from "@/generated/prisma/client";
import { cardRatingSchema, maxRating, type CardRating } from "@/lib/cards/rating";
import {
  canEditCard,
  canEditLorebook,
  lorebookFitsCard,
  lorebookRatingOptions,
  lorebookVisibleTo,
  publicLorebooksWhere,
  visibleCardsWhere,
  visibleLorebooksWhere,
  type Viewer,
} from "@/lib/cards/visibility";
import { db } from "@/lib/db";
import {
  entryFieldsSchema,
  LOREBOOK_LIMITS,
  lorebookVisibilitySchema,
  parseEntryCategory,
  parseJsonObject,
  parseKeyList,
  type EntryFields,
  type LorebookMeta,
  type LorebookVisibility,
} from "./schema";
import type { ExportableEntry } from "./st-format";

// Lorebooki (docs/OPEN-WORLD.md). Uprawnienia wyłącznie z visibility.ts; ten moduł niczego
// nie decyduje sam. Zapis tylko dla zalogowanych (lorebook zawsze ma właściciela).

/** Limit lorebooków na konto (ochrona bazy przed zalewem). */
export const LOREBOOKS_PER_USER = 200;
export const PUBLIC_PAGE_SIZE = 24;

export interface EntryView extends EntryFields {
  id: string;
  displayIndex: number;
  sourceEntryId: string | null;
  /** Pola ST spoza specu (round-trip), bez edycji w UI. */
  stExtra: Record<string, unknown>;
  editedByUser: boolean;
  /** Wersja modelu / źródła dla wpisu poprawionego ręcznie. */
  pending: EntryFields | null;
  sourceRemoved: boolean;
  uncertain: boolean;
}

export interface LorebookSummary {
  id: string;
  name: string;
  description: string;
  visibility: LorebookVisibility;
  rating: CardRating;
  entryCount: number;
  enabledCount: number;
  ownerName: string;
  isOwner: boolean;
  updatedAt: string;
  /** Źródło kopii - tylko gdy oglądający je widzi (inaczej `sourceUnavailable`). */
  source: { id: string; name: string; ownerName: string } | null;
  sourceUnavailable: boolean;
  sourceSyncedAt: string | null;
}

export interface LorebookView extends LorebookSummary {
  canEdit: boolean;
  entries: EntryView[];
  /** Karty, dla których to lorebook główny (tylko widoczne dla oglądającego). */
  cards: { id: string; name: string; kind: string }[];
}

const summaryInclude = {
  owner: { select: { username: true } },
  source: {
    select: {
      id: true,
      name: true,
      ownerId: true,
      status: true,
      visibility: true,
      rating: true,
      owner: { select: { username: true } },
    },
  },
  entries: { select: { enabled: true } },
} satisfies Prisma.LorebookInclude;

type SummaryRow = Prisma.LorebookGetPayload<{ include: typeof summaryInclude }>;

function ratingOf(value: string): CardRating {
  return cardRatingSchema.catch("SAFE").parse(value);
}

function toSummary(row: SummaryRow, viewer: Viewer): LorebookSummary {
  const src = row.source;
  const sourceVisible =
    src !== null && lorebookVisibleTo(viewer, { ...src, rating: ratingOf(src.rating) });
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visibility: lorebookVisibilitySchema.catch("PRIVATE").parse(row.visibility),
    rating: ratingOf(row.rating),
    entryCount: row.entries.length,
    enabledCount: row.entries.filter((e) => e.enabled).length,
    ownerName: row.owner.username,
    isOwner: viewer.kind === "user" && viewer.userId === row.ownerId,
    updatedAt: row.updatedAt.toISOString(),
    source: sourceVisible ? { id: src.id, name: src.name, ownerName: src.owner.username } : null,
    sourceUnavailable: row.sourceLorebookId !== null && !sourceVisible,
    sourceSyncedAt: row.sourceSyncedAt?.toISOString() ?? null,
  };
}

type EntryRow = Prisma.LorebookEntryGetPayload<object>;

/** Pola wpisu z wiersza bazy (uszkodzone wartości -> bezpieczne domyślne). */
export function entryFieldsOf(row: EntryRow): EntryFields {
  return {
    name: row.name,
    category: parseEntryCategory(row.category),
    keys: parseKeyList(row.keys),
    secondaryKeys: parseKeyList(row.secondaryKeys),
    selective: row.selective,
    selectiveLogic: Math.min(Math.max(row.selectiveLogic, 0), 3),
    content: row.content,
    constant: row.constant,
    enabled: row.enabled,
    position: Math.min(Math.max(row.position, 0), 7),
    insertionOrder: row.insertionOrder,
    sticky: row.sticky,
    matchWholeWords: row.matchWholeWords,
  };
}

function parsePending(json: string | null): EntryFields | null {
  const obj = parseJsonObject(json);
  if (!obj) return null;
  const parsed = entryFieldsSchema.safeParse(obj);
  return parsed.success ? parsed.data : null;
}

export function toEntryView(row: EntryRow): EntryView {
  return {
    ...entryFieldsOf(row),
    id: row.id,
    displayIndex: row.displayIndex,
    sourceEntryId: row.sourceEntryId,
    stExtra: parseJsonObject(row.stExtra) ?? {},
    editedByUser: row.editedByUser,
    pending: parsePending(row.pending),
    sourceRemoved: row.sourceRemoved,
    uncertain: row.uncertain,
  };
}

/** Kolumny bazy z pól wpisu. */
export function entryData(fields: EntryFields) {
  return {
    name: fields.name,
    category: fields.category,
    keys: JSON.stringify(fields.keys),
    secondaryKeys: JSON.stringify(fields.secondaryKeys),
    selective: fields.selective,
    selectiveLogic: fields.selectiveLogic,
    content: fields.content,
    constant: fields.constant,
    enabled: fields.enabled,
    position: fields.position,
    insertionOrder: fields.insertionOrder,
    sticky: fields.sticky,
    matchWholeWords: fields.matchWholeWords,
  };
}

function sameFields(a: EntryFields, b: EntryFields): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ---------------------------------------------------------------------------
// Odczyt
// ---------------------------------------------------------------------------

export async function listMyLorebooks(viewer: Viewer): Promise<LorebookSummary[]> {
  if (viewer.kind !== "user") return [];
  const rows = await db.lorebook.findMany({
    where: { ownerId: viewer.userId, status: "ACTIVE" },
    include: summaryInclude,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: LOREBOOKS_PER_USER,
  });
  return rows.map((r) => toSummary(r, viewer));
}

export async function listPublicLorebooks(viewer: Viewer, query: { q?: string; page?: number }) {
  const q = query.q?.trim().toLowerCase().slice(0, 100);
  const where: Prisma.LorebookWhereInput = {
    AND: [publicLorebooksWhere(viewer), ...(q ? [{ searchName: { contains: q } }] : [])],
  };
  const total = await db.lorebook.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / PUBLIC_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(query.page ?? 1)), pageCount);
  const rows = await db.lorebook.findMany({
    where,
    include: summaryInclude,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PUBLIC_PAGE_SIZE,
    take: PUBLIC_PAGE_SIZE,
  });
  return { items: rows.map((r) => toSummary(r, viewer)), total, page, pageCount };
}

export async function getVisibleLorebook(viewer: Viewer, id: string): Promise<LorebookView | null> {
  const row = await db.lorebook.findFirst({
    where: { AND: [{ id }, visibleLorebooksWhere(viewer)] },
    include: summaryInclude,
  });
  if (!row) return null;
  const entries = await db.lorebookEntry.findMany({
    where: { lorebookId: id },
    orderBy: [{ displayIndex: "asc" }, { createdAt: "asc" }],
  });
  const cards = await db.card.findMany({
    where: { AND: [{ lorebookId: id }, visibleCardsWhere(viewer)] },
    select: { id: true, name: true, kind: true },
    orderBy: { updatedAt: "desc" },
    take: 50,
  });
  return {
    ...toSummary(row, viewer),
    canEdit: canEditLorebook(viewer, row),
    entries: entries.map(toEntryView),
    cards,
  };
}

/** Nazwa i liczba wpisów lorebooka widocznego dla oglądającego (strona karty), inaczej null. */
export async function visibleLorebookRef(
  viewer: Viewer,
  id: string,
): Promise<{ id: string; name: string; entryCount: number; rating: CardRating } | null> {
  const row = await db.lorebook.findFirst({
    where: { AND: [{ id }, visibleLorebooksWhere(viewer)] },
    select: { id: true, name: true, rating: true, _count: { select: { entries: true } } },
  });
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    entryCount: row._count.entries,
    rating: ratingOf(row.rating),
  };
}

/**
 * Lorebook do eksportu (plik World Info albo `character_book` w karcie): tylko widoczny dla
 * oglądającego (visibility.ts), inaczej null.
 */
export async function getExportableLorebook(
  viewer: Viewer,
  id: string,
): Promise<{ name: string; description: string; entries: ExportableEntry[] } | null> {
  const row = await db.lorebook.findFirst({
    where: { AND: [{ id }, visibleLorebooksWhere(viewer)] },
    include: { entries: { orderBy: [{ displayIndex: "asc" }, { createdAt: "asc" }] } },
  });
  if (!row) return null;
  return {
    name: row.name,
    description: row.description,
    entries: row.entries.map((e) => ({
      ...entryFieldsOf(e),
      stExtra: parseJsonObject(e.stExtra) ?? {},
    })),
  };
}

/** Lorebook do edycji (właściciel / admin) albo null. */
async function editableBook(viewer: Viewer, id: string) {
  const row = await db.lorebook.findUnique({ where: { id } });
  if (!row || !canEditLorebook(viewer, row)) return null;
  return row;
}

// ---------------------------------------------------------------------------
// Zapis lorebooka
// ---------------------------------------------------------------------------

export type LorebookError =
  "unauthorized" | "not_found" | "limit" | "rating_not_allowed" | "source_unavailable";

export type Result<T> = { ok: true; value: T } | { ok: false; error: LorebookError };

/** Kategorie kart podpiętych do lorebooka (niezmiennik karta >= lorebook). */
async function linkedCardRatings(lorebookId: string): Promise<CardRating[]> {
  const cards = await db.card.findMany({
    where: { lorebookId, status: "ACTIVE" },
    select: { rating: true },
  });
  return cards.map((c) => ratingOf(c.rating));
}

async function ratingChangeAllowed(viewer: Viewer, lorebookId: string | null, rating: CardRating) {
  if (!lorebookRatingOptions(viewer).includes(rating)) return false;
  if (!lorebookId) return true;
  return (await linkedCardRatings(lorebookId)).every((c) => lorebookFitsCard(c, rating));
}

export async function createLorebook(
  viewer: Viewer,
  meta: LorebookMeta,
  entries: { fields: EntryFields; stExtra?: Record<string, unknown>; uncertain?: boolean }[] = [],
): Promise<Result<{ id: string }>> {
  if (viewer.kind !== "user") return { ok: false, error: "unauthorized" };
  if (!(await ratingChangeAllowed(viewer, null, meta.rating))) {
    return { ok: false, error: "rating_not_allowed" };
  }
  const count = await db.lorebook.count({ where: { ownerId: viewer.userId, status: "ACTIVE" } });
  if (count >= LOREBOOKS_PER_USER || entries.length > LOREBOOK_LIMITS.entries) {
    return { ok: false, error: "limit" };
  }
  const row = await db.lorebook.create({
    data: {
      ownerId: viewer.userId,
      name: meta.name,
      searchName: meta.name.toLowerCase(),
      description: meta.description,
      visibility: meta.visibility,
      rating: meta.rating,
      entries: {
        create: entries.map((e, i) => ({
          ...entryData(e.fields),
          displayIndex: i,
          stExtra: JSON.stringify(e.stExtra ?? {}),
          uncertain: e.uncertain ?? false,
        })),
      },
    },
  });
  return { ok: true, value: { id: row.id } };
}

export async function updateLorebookMeta(
  viewer: Viewer,
  id: string,
  meta: Partial<LorebookMeta>,
): Promise<Result<null>> {
  const book = await editableBook(viewer, id);
  if (!book) return { ok: false, error: "not_found" };
  if (meta.rating && meta.rating !== book.rating) {
    if (!(await ratingChangeAllowed(viewer, id, meta.rating))) {
      return { ok: false, error: "rating_not_allowed" };
    }
  }
  await db.lorebook.update({
    where: { id },
    data: {
      ...(meta.name !== undefined ? { name: meta.name, searchName: meta.name.toLowerCase() } : {}),
      ...(meta.description !== undefined ? { description: meta.description } : {}),
      ...(meta.visibility ? { visibility: meta.visibility } : {}),
      ...(meta.rating ? { rating: meta.rating } : {}),
    },
  });
  return { ok: true, value: null };
}

/**
 * Usunięcie: miękkie (status DELETED), żeby kopie zachowały atrybucję („źródło niedostępne”).
 * Karty tracą powiązanie od razu.
 */
export async function deleteLorebook(viewer: Viewer, id: string): Promise<boolean> {
  const book = await editableBook(viewer, id);
  if (!book) return false;
  await db.$transaction([
    db.card.updateMany({ where: { lorebookId: id }, data: { lorebookId: null } }),
    db.lorebook.update({ where: { id }, data: { status: "DELETED" } }),
  ]);
  return true;
}

// ---------------------------------------------------------------------------
// Wpisy
// ---------------------------------------------------------------------------

export async function createEntry(
  viewer: Viewer,
  lorebookId: string,
  fields: EntryFields,
  origin: "user" | "model" = "user",
  uncertain = false,
): Promise<Result<EntryView>> {
  const book = await editableBook(viewer, lorebookId);
  if (!book) return { ok: false, error: "not_found" };
  const count = await db.lorebookEntry.count({ where: { lorebookId } });
  if (count >= LOREBOOK_LIMITS.entries) return { ok: false, error: "limit" };
  const last = await db.lorebookEntry.findFirst({
    where: { lorebookId },
    orderBy: { displayIndex: "desc" },
    select: { displayIndex: true },
  });
  const row = await db.lorebookEntry.create({
    data: {
      ...entryData(fields),
      lorebookId,
      displayIndex: (last?.displayIndex ?? -1) + 1,
      editedByUser: origin === "user",
      uncertain,
    },
  });
  await touch(lorebookId);
  return { ok: true, value: toEntryView(row) };
}

export type EntryAction = "accept_pending" | "dismiss_pending";

/**
 * Edycja ręczna wpisu (oznacza `editedByUser`, model / źródło już go nie nadpisze) albo
 * rozstrzygnięcie wersji `pending` („Użyj wersji modelu” / „Zostaw moją”).
 */
export async function updateEntry(
  viewer: Viewer,
  lorebookId: string,
  entryId: string,
  change: { fields?: EntryFields; displayIndex?: number; action?: EntryAction },
): Promise<Result<EntryView>> {
  const book = await editableBook(viewer, lorebookId);
  if (!book) return { ok: false, error: "not_found" };
  const row = await db.lorebookEntry.findFirst({ where: { id: entryId, lorebookId } });
  if (!row) return { ok: false, error: "not_found" };

  let data: Prisma.LorebookEntryUpdateInput = {};
  if (change.action === "accept_pending") {
    const pending = parsePending(row.pending);
    if (pending) data = { ...entryData(pending), pending: null, editedByUser: false };
  } else if (change.action === "dismiss_pending") {
    data = { pending: null };
  }
  if (change.fields) {
    data = { ...data, ...entryData(change.fields), editedByUser: true, uncertain: false };
  }
  if (change.displayIndex !== undefined) data = { ...data, displayIndex: change.displayIndex };

  const updated = await db.lorebookEntry.update({ where: { id: entryId }, data });
  await touch(lorebookId);
  return { ok: true, value: toEntryView(updated) };
}

/**
 * Propozycja modelu dla istniejącego wpisu (generator „popraw zaznaczone”, D10g): wpis
 * nieedytowany ręcznie jest nadpisywany, edytowany dostaje `pending`.
 */
export async function proposeEntryVersion(
  viewer: Viewer,
  lorebookId: string,
  entryId: string,
  fields: EntryFields,
  /** Generator „popraw zaznaczone” (D10g): wynik zawsze do `pending`, decyduje użytkownik. */
  options: { alwaysPending?: boolean } = {},
): Promise<Result<EntryView>> {
  const book = await editableBook(viewer, lorebookId);
  if (!book) return { ok: false, error: "not_found" };
  const row = await db.lorebookEntry.findFirst({ where: { id: entryId, lorebookId } });
  if (!row) return { ok: false, error: "not_found" };
  const data =
    row.editedByUser || options.alwaysPending
      ? { pending: JSON.stringify(fields) }
      : { ...entryData(fields), pending: null };
  const updated = await db.lorebookEntry.update({ where: { id: entryId }, data });
  await touch(lorebookId);
  return { ok: true, value: toEntryView(updated) };
}

export async function deleteEntry(
  viewer: Viewer,
  lorebookId: string,
  entryId: string,
): Promise<boolean> {
  const book = await editableBook(viewer, lorebookId);
  if (!book) return false;
  const { count } = await db.lorebookEntry.deleteMany({ where: { id: entryId, lorebookId } });
  if (count > 0) await touch(lorebookId);
  return count > 0;
}

async function touch(lorebookId: string) {
  await db.lorebook.update({ where: { id: lorebookId }, data: { updatedAt: new Date() } });
}

// ---------------------------------------------------------------------------
// Kopia z atrybucją i „Pobierz zmiany ze źródła” (D2b)
// ---------------------------------------------------------------------------

export async function copyLorebook(
  viewer: Viewer,
  sourceId: string,
): Promise<Result<{ id: string }>> {
  if (viewer.kind !== "user") return { ok: false, error: "unauthorized" };
  const source = await db.lorebook.findFirst({
    where: { AND: [{ id: sourceId }, visibleLorebooksWhere(viewer)] },
    include: { entries: { orderBy: [{ displayIndex: "asc" }, { createdAt: "asc" }] } },
  });
  if (!source) return { ok: false, error: "not_found" };
  const rating = ratingOf(source.rating);
  if (!lorebookRatingOptions(viewer).includes(rating)) {
    return { ok: false, error: "rating_not_allowed" };
  }
  const count = await db.lorebook.count({ where: { ownerId: viewer.userId, status: "ACTIVE" } });
  if (count >= LOREBOOKS_PER_USER) return { ok: false, error: "limit" };
  const row = await db.lorebook.create({
    data: {
      ownerId: viewer.userId,
      name: source.name,
      searchName: source.searchName,
      description: source.description,
      visibility: "PRIVATE",
      rating,
      sourceLorebookId: source.id,
      sourceSyncedAt: new Date(),
      entries: {
        create: source.entries.map((e, i) => ({
          ...entryData(entryFieldsOf(e)),
          displayIndex: i,
          sourceEntryId: e.id,
          stExtra: e.stExtra,
          uncertain: e.uncertain,
        })),
      },
    },
  });
  return { ok: true, value: { id: row.id } };
}

export interface SyncSummary {
  added: number;
  updated: number;
  pending: number;
  removed: number;
}

/**
 * Pobierz zmiany ze źródła: nowe wpisy dochodzą, zmienione nadpisują wpisy nieedytowane
 * lokalnie, przy edytowanych wersja źródła trafia do `pending`, usunięte w źródle są oznaczane.
 * Kategoria źródła ponad uprawnienia lub ponad kategorię podpiętych kart = rating_not_allowed.
 */
export async function syncFromSource(viewer: Viewer, id: string): Promise<Result<SyncSummary>> {
  const book = await editableBook(viewer, id);
  if (!book) return { ok: false, error: "not_found" };
  if (!book.sourceLorebookId) return { ok: false, error: "source_unavailable" };
  const source = await db.lorebook.findFirst({
    where: { AND: [{ id: book.sourceLorebookId }, visibleLorebooksWhere(viewer)] },
    include: { entries: true },
  });
  if (!source) return { ok: false, error: "source_unavailable" };

  const rating = maxRating(ratingOf(book.rating), ratingOf(source.rating));
  if (rating !== book.rating && !(await ratingChangeAllowed(viewer, id, rating))) {
    return { ok: false, error: "rating_not_allowed" };
  }

  const local = await db.lorebookEntry.findMany({ where: { lorebookId: id } });
  const bySource = new Map(local.filter((e) => e.sourceEntryId).map((e) => [e.sourceEntryId!, e]));
  const sourceIds = new Set(source.entries.map((e) => e.id));
  const summary: SyncSummary = { added: 0, updated: 0, pending: 0, removed: 0 };
  let nextIndex = local.reduce((m, e) => Math.max(m, e.displayIndex), -1) + 1;
  const ops: Prisma.PrismaPromise<unknown>[] = [];

  for (const src of source.entries) {
    const fields = entryFieldsOf(src);
    const mine = bySource.get(src.id);
    if (!mine) {
      if (local.length + summary.added >= LOREBOOK_LIMITS.entries) continue;
      summary.added++;
      ops.push(
        db.lorebookEntry.create({
          data: {
            ...entryData(fields),
            lorebookId: id,
            sourceEntryId: src.id,
            displayIndex: nextIndex++,
            stExtra: src.stExtra,
            uncertain: src.uncertain,
          },
        }),
      );
      continue;
    }
    const restored = mine.sourceRemoved ? { sourceRemoved: false } : {};
    if (sameFields(entryFieldsOf(mine), fields)) {
      if (mine.sourceRemoved)
        ops.push(db.lorebookEntry.update({ where: { id: mine.id }, data: restored }));
      continue;
    }
    if (mine.editedByUser) {
      summary.pending++;
      ops.push(
        db.lorebookEntry.update({
          where: { id: mine.id },
          data: { pending: JSON.stringify(fields), ...restored },
        }),
      );
    } else {
      summary.updated++;
      ops.push(
        db.lorebookEntry.update({
          where: { id: mine.id },
          data: { ...entryData(fields), stExtra: src.stExtra, pending: null, ...restored },
        }),
      );
    }
  }
  for (const mine of local) {
    if (mine.sourceEntryId && !sourceIds.has(mine.sourceEntryId) && !mine.sourceRemoved) {
      summary.removed++;
      ops.push(db.lorebookEntry.update({ where: { id: mine.id }, data: { sourceRemoved: true } }));
    }
  }
  ops.push(db.lorebook.update({ where: { id }, data: { rating, sourceSyncedAt: new Date() } }));
  await db.$transaction(ops);
  return { ok: true, value: summary };
}

// ---------------------------------------------------------------------------
// Powiązanie z kartą
// ---------------------------------------------------------------------------

/**
 * Lorebook główny karty: karta edytowalna przez oglądającego i należąca do konta, lorebook
 * edytowalny przez oglądającego (własny; cudzy najpierw kopia), kategoria karty >= lorebooka.
 */
export async function setCardLorebook(
  viewer: Viewer,
  cardId: string,
  lorebookId: string | null,
): Promise<Result<null>> {
  if (viewer.kind !== "user") return { ok: false, error: "unauthorized" };
  const card = await db.card.findUnique({ where: { id: cardId } });
  if (!card || card.ownerId === null || !canEditCard(viewer, card)) {
    return { ok: false, error: "not_found" };
  }
  if (lorebookId) {
    const book = await editableBook(viewer, lorebookId);
    if (!book) return { ok: false, error: "not_found" };
    if (!lorebookFitsCard(ratingOf(card.rating), ratingOf(book.rating))) {
      return { ok: false, error: "rating_not_allowed" };
    }
  }
  await db.card.update({ where: { id: cardId }, data: { lorebookId } });
  return { ok: true, value: null };
}

/** Czy karta może przyjąć kategorię `rating` przy swoim lorebooku (zmiana kategorii karty). */
export async function cardRatingFitsLorebook(cardId: string, rating: CardRating): Promise<boolean> {
  const card = await db.card.findUnique({
    where: { id: cardId },
    select: { lorebook: { select: { rating: true, status: true } } },
  });
  const book = card?.lorebook;
  if (!book || book.status !== "ACTIVE") return true;
  return lorebookFitsCard(rating, ratingOf(book.rating));
}

// ---------------------------------------------------------------------------
// Kreator świata (K9): lorebook zapisywany razem z kartą
// ---------------------------------------------------------------------------

export interface WorldLorebookEntry {
  /** Wpis lorebooka startowego (serwer pilnuje, że pochodzi z bieżącego szkicu). */
  entryId: string | null;
  fields: EntryFields;
  stExtra: Record<string, unknown>;
  edited: boolean;
  pending: EntryFields | null;
  uncertain: boolean;
}

export type WorldLorebookPlan =
  | { kind: "none" }
  | { kind: "update"; lorebookId: string; entries: WorldLorebookEntry[] }
  | {
      kind: "create";
      ownerId: string;
      name: string;
      visibility: LorebookVisibility;
      rating: CardRating;
      entries: WorldLorebookEntry[];
    };

/**
 * Co zrobić z lorebookiem przy zapisie karty świata (sprawdzenia przed transakcją):
 * lorebook startowy edytowalny przez oglądającego jest aktualizowany (kategoria karty >= jego
 * kategorii, inaczej 403 - nigdy ciche obniżenie); bez niego powstaje nowy lorebook z kategorią
 * i widocznością karty. Wpisy bez treści są pomijane.
 */
export async function planWorldLorebook(
  viewer: Viewer,
  input: {
    baseLorebookId: string | null;
    cardName: string;
    cardRating: CardRating;
    visibility: LorebookVisibility;
    entries: WorldLorebookEntry[];
  },
): Promise<Result<WorldLorebookPlan>> {
  if (viewer.kind !== "user") return { ok: false, error: "unauthorized" };
  const entries = input.entries
    .filter((e) => e.fields.content.trim())
    .slice(0, LOREBOOK_LIMITS.entries);
  if (input.baseLorebookId) {
    const book = await editableBook(viewer, input.baseLorebookId);
    if (book) {
      if (!lorebookFitsCard(input.cardRating, ratingOf(book.rating))) {
        return { ok: false, error: "rating_not_allowed" };
      }
      return { ok: true, value: { kind: "update", lorebookId: book.id, entries } };
    }
  }
  if (entries.length === 0) return { ok: true, value: { kind: "none" } };
  if (!lorebookRatingOptions(viewer).includes(input.cardRating)) {
    return { ok: false, error: "rating_not_allowed" };
  }
  const count = await db.lorebook.count({ where: { ownerId: viewer.userId, status: "ACTIVE" } });
  if (count >= LOREBOOKS_PER_USER) return { ok: false, error: "limit" };
  return {
    ok: true,
    value: {
      kind: "create",
      ownerId: viewer.userId,
      name: input.cardName.trim().slice(0, LOREBOOK_LIMITS.name) || "World",
      visibility: input.visibility,
      rating: input.cardRating,
      // Lorebook startowy niedostępny: wpisy idą do nowego lorebooka.
      entries: entries.map((e) => ({ ...e, entryId: null })),
    },
  };
}

function worldEntryData(entry: WorldLorebookEntry, displayIndex: number) {
  return {
    ...entryData(entry.fields),
    displayIndex,
    stExtra: JSON.stringify(entry.stExtra),
    editedByUser: entry.edited,
    pending: entry.pending ? JSON.stringify(entry.pending) : null,
    uncertain: entry.uncertain,
  };
}

/** Zapis lorebooka karty świata w transakcji zapisu karty i podpięcie go do karty. */
export async function writeWorldLorebook(
  tx: Prisma.TransactionClient,
  cardId: string,
  plan: WorldLorebookPlan,
): Promise<void> {
  if (plan.kind === "none") return;
  let lorebookId: string;
  if (plan.kind === "create") {
    const row = await tx.lorebook.create({
      data: {
        ownerId: plan.ownerId,
        name: plan.name,
        searchName: plan.name.toLowerCase(),
        description: "",
        visibility: plan.visibility,
        rating: plan.rating,
        entries: { create: plan.entries.map((e, i) => worldEntryData(e, i)) },
      },
      select: { id: true },
    });
    lorebookId = row.id;
  } else {
    lorebookId = plan.lorebookId;
    const existing = await tx.lorebookEntry.findMany({
      where: { lorebookId },
      select: { id: true },
    });
    const existingIds = new Set(existing.map((e) => e.id));
    const kept = new Set<string>();
    for (const [i, entry] of plan.entries.entries()) {
      const data = worldEntryData(entry, i);
      if (entry.entryId && existingIds.has(entry.entryId)) {
        kept.add(entry.entryId);
        await tx.lorebookEntry.update({ where: { id: entry.entryId }, data });
      } else {
        await tx.lorebookEntry.create({ data: { ...data, lorebookId } });
      }
    }
    // Wpisy usunięte w kreatorze znikają z lorebooka startowego.
    const removed = [...existingIds].filter((id) => !kept.has(id));
    if (removed.length > 0) {
      await tx.lorebookEntry.deleteMany({ where: { lorebookId, id: { in: removed } } });
    }
    await tx.lorebook.update({ where: { id: lorebookId }, data: { updatedAt: new Date() } });
  }
  await tx.card.update({ where: { id: cardId }, data: { lorebookId } });
}
