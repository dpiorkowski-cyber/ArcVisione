import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { estimateTokens } from "@/lib/llm/tokens";
import {
  artStyleSchema,
  cardRatingSchema,
  cardSizeSchema,
  type ArtStyle,
  type CardRating,
  type CardSize,
} from "./rating";
import { filtersWhere, type CardFilters } from "./filters";
import { recipeLanguageSchema, type RecipeLanguage } from "@/lib/recipes/languages";
import { hasPersona, userPersonaSchema, type CardFields, type UserPersona } from "./schema";
import { sceneStyleOf, type SceneHeaderStyle } from "./scene-header";
import { cleanGreetings } from "./export";
import { parseCardKind, type CardKind } from "./kind";
import { readSnapshot, recordVersion } from "./versions";

/**
 * Pola zapisywane w karcie: dane dla SillyTavern + prompt obrazu (tylko w ArcVisione).
 * imagePrompt undefined = bez zmiany, "" = wyczyszczenie.
 */
export type StoredCardFields = CardFields & {
  imagePrompt?: string;
  /** Znacznik sceny od modelu (`scene-header.ts`); undefined = bez zmiany, null = brak. */
  sceneHeaderModel?: string | null;
  /** Propozycja persony usera (nie w eksporcie); undefined = bez zmiany, null = usunięcie. */
  userPersona?: UserPersona | null;
};

function userPersonaValue(fields: StoredCardFields): string | null | undefined {
  if (fields.userPersona === undefined) return undefined;
  const p = fields.userPersona;
  return hasPersona(p)
    ? JSON.stringify({ name: p.name.trim(), description: p.description.trim() })
    : null;
}

/** Persona z bazy (JSON) po walidacji; uszkodzona = brak. */
export function parseStoredPersona(raw: string | null): UserPersona | null {
  if (!raw) return null;
  try {
    const parsed = userPersonaSchema.safeParse(JSON.parse(raw));
    return parsed.success && hasPersona(parsed.data) ? parsed.data : null;
  } catch {
    return null;
  }
}

function imagePromptValue(fields: StoredCardFields): string | null | undefined {
  if (fields.imagePrompt === undefined) return undefined;
  return fields.imagePrompt.trim() || null;
}

function sceneHeaderValue(fields: StoredCardFields): string | null | undefined {
  if (fields.sceneHeaderModel === undefined) return undefined;
  return fields.sceneHeaderModel?.trim() || null;
}

/** `alternate_greetings` jako JSON; undefined = bez zmiany, pusta lista = null. */
function greetingsValue(fields: StoredCardFields): string | null | undefined {
  if (fields.alternateGreetings === undefined) return undefined;
  const list = cleanGreetings(fields.alternateGreetings);
  return list.length ? JSON.stringify(list) : null;
}

/** Pola narratora (karta świata); undefined = bez zmiany, pusty tekst = null. */
function optionalText(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  return value.trim() || null;
}

/** Warianty startu z bazy (JSON); uszkodzone = brak. */
export function parseStoredGreetings(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = z.array(z.string()).safeParse(JSON.parse(raw));
    return parsed.success ? cleanGreetings(parsed.data) : [];
  } catch {
    return [];
  }
}
import {
  canEditCard,
  cardSettingsPermissions,
  galleryCardsWhere,
  isAuthor,
  visibleCardsWhere,
  type Viewer,
} from "./visibility";

// Zapis i odczyt kart. Każdy odczyt przechodzi przez warunki z visibility.ts.

export const cardVisibilitySchema = z.enum(["PUBLIC", "PRIVATE"]);
export type CardVisibility = z.infer<typeof cardVisibilitySchema>;

export const GALLERY_PAGE_SIZE = 24;

export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const raw of tags) {
    const tag = raw.trim().toLowerCase().replace(/\s+/g, " ");
    if (tag) seen.add(tag);
  }
  return [...seen];
}

function tagsCreate(tags: readonly string[]) {
  return {
    create: normalizeTags(tags).map((name) => ({
      tag: { connectOrCreate: { where: { name }, create: { name } } },
    })),
  };
}

function searchable(name: string): string {
  return name.trim().toLowerCase();
}

const cardInclude = {
  tags: { include: { tag: true }, orderBy: { tag: { name: "asc" } } },
  owner: { select: { username: true } },
} satisfies Prisma.CardInclude;

type CardRow = Prisma.CardGetPayload<{ include: typeof cardInclude }>;

/** Dane karty dla UI (bez pól wewnętrznych). */
export interface CardView {
  id: string;
  name: string;
  description: string;
  firstMessage: string;
  tags: string[];
  /** Prompt do generatora obrazów (nie trafia do eksportu SillyTavern). */
  imagePrompt: string | null;
  /** Znacznik sceny od modelu (przełącznik model / stałe w edytorze). */
  sceneHeaderModel: string | null;
  /** Propozycja persony usera do roleplayu z tą postacią (nie trafia do eksportu). */
  userPersona: UserPersona | null;
  /** Typ karty: postać albo świat (Open World). */
  kind: CardKind;
  /** Lorebook główny (id; widoczność sprawdza strona / eksport przez visibility.ts). */
  lorebookId: string | null;
  alternateGreetings: string[];
  /** Karta świata: rola narratora i post-history (puste = brak). */
  systemPrompt: string;
  postHistory: string;
  imageKey: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  guestEditUntil: string | null;
  sourceRecipe: string | null;
  sourceRecipeVersion: string | null;
  canEdit: boolean;
  isAuthor: boolean;
  visibility: CardVisibility;
  rating: CardRating;
  artStyle: ArtStyle | null;
  cardSize: CardSize;
  /** Język treści karty albo null (nie określono). */
  language: RecipeLanguage | null;
  /** Nazwa autora (konto) albo null dla karty gościa. */
  ownerName: string | null;
  /** Co oglądający może zmienić poza treścią (visibility.ts: cardSettingsPermissions). */
  canChange: { visibility: boolean; rating: CardRating[] };
}

/** Kategorie z bazy (String) po walidacji; nieznana ocena = NSFW (bezpieczniej). */
function cardCategories(row: {
  rating: string;
  artStyle: string | null;
  cardSize: string;
  language: string | null;
}) {
  return {
    rating: cardRatingSchema.catch("NSFW").parse(row.rating),
    artStyle: artStyleSchema.nullable().catch(null).parse(row.artStyle),
    cardSize: cardSizeSchema.catch("BIG").parse(row.cardSize),
    language: recipeLanguageSchema.nullable().catch(null).parse(row.language),
  };
}

function toView(row: CardRow, viewer: Viewer, now: Date): CardView {
  return {
    visibility: cardVisibilitySchema.catch("PRIVATE").parse(row.visibility),
    ...cardCategories(row),
    ownerName: row.owner?.username ?? null,
    canChange: cardSettingsPermissions(viewer, row, now),
    id: row.id,
    name: row.name,
    description: row.description,
    firstMessage: row.firstMessage,
    tags: row.tags.map((t) => t.tag.name),
    imagePrompt: row.imagePrompt,
    sceneHeaderModel: row.sceneHeaderModel,
    userPersona: parseStoredPersona(row.userPersona),
    kind: parseCardKind(row.kind),
    lorebookId: row.lorebookId,
    alternateGreetings: parseStoredGreetings(row.alternateGreetings),
    systemPrompt: row.systemPrompt ?? "",
    postHistory: row.postHistory ?? "",
    imageKey: row.imageKey,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    guestEditUntil: row.guestEditUntil?.toISOString() ?? null,
    sourceRecipe: row.sourceRecipe,
    sourceRecipeVersion: row.sourceRecipeVer,
    canEdit: canEditCard(viewer, row, now),
    isAuthor: isAuthor(viewer, row),
  };
}

export interface SaveFromSession {
  sessionId: string;
  guestId: string;
  imageKey: string | null;
  recipeKey: string;
  recipeVersion: string;
  editHours: number;
}

/** Zapisuje kartę gościa z sesji kreatora (zawsze PUBLIC i SAFE) i zamyka sesję. */
export function saveGuestCard(
  source: SaveFromSession,
  fields: StoredCardFields,
  now = new Date(),
): Promise<string> {
  const { guestId, editHours, ...rest } = source;
  return saveSessionCard({ ...rest, owner: { kind: "guest", guestId, editHours } }, fields, now);
}

export type NewCardOwner =
  | { kind: "guest"; guestId: string; editHours: number }
  | { kind: "user"; userId: string; visibility: CardVisibility; rating: CardRating };

interface NewCardSource {
  imageKey: string | null;
  /** Recipe kreatora albo „manual” / „import” (karta bez czatu). */
  recipeKey: string;
  recipeVersion: string | null;
  forkedFromId?: string | null;
  owner: NewCardOwner;
  artStyle?: ArtStyle | null;
  cardSize?: CardSize;
  language?: RecipeLanguage | null;
  /** Typ karty (domyślnie CHARACTER). */
  kind?: CardKind;
}

export interface SaveSessionCard extends NewCardSource {
  sessionId: string;
  recipeVersion: string;
  /** Dodatkowy zapis w tej samej transakcji (kreator świata: lorebook karty). */
  onCreated?: (tx: Prisma.TransactionClient, cardId: string) => Promise<void>;
}

/**
 * Dane nowej karty. Gość: zawsze PUBLIC i SAFE (wymuszone tutaj), edycja przez `editHours`.
 * Zalogowany: PUBLIC albo PRIVATE; kategorię ustala (i przycina do uprawnień) wywołujący.
 */
function newCardData(source: NewCardSource, fields: StoredCardFields, now: Date) {
  const { owner } = source;
  const ownership =
    owner.kind === "guest"
      ? {
          guestId: owner.guestId,
          guestEditUntil: new Date(now.getTime() + owner.editHours * 3_600_000),
          visibility: "PUBLIC",
          rating: "SAFE",
        }
      : { ownerId: owner.userId, visibility: owner.visibility, rating: owner.rating };
  return {
    ...ownership,
    name: fields.name.trim(),
    searchName: searchable(fields.name),
    description: fields.description.trim(),
    firstMessage: fields.firstMessage.trim(),
    imagePrompt: imagePromptValue(fields) ?? null,
    sceneHeaderModel: sceneHeaderValue(fields) ?? null,
    userPersona: userPersonaValue(fields) ?? null,
    kind: source.kind ?? "CHARACTER",
    alternateGreetings: greetingsValue(fields) ?? null,
    // Instrukcje narratora tylko w karcie świata (D3: wyjątek od reguły „karta bez instrukcji”).
    systemPrompt: source.kind === "WORLD" ? (optionalText(fields.systemPrompt) ?? null) : null,
    postHistory: source.kind === "WORLD" ? (optionalText(fields.postHistory) ?? null) : null,
    imageKey: source.imageKey,
    tokenEstimate: estimateTokens(fields.description),
    sourceRecipe: source.recipeKey,
    sourceRecipeVer: source.recipeVersion,
    forkedFromId: source.forkedFromId ?? null,
    artStyle: source.artStyle ?? null,
    cardSize: source.cardSize ?? "BIG",
    language: source.language ?? null,
    createdAt: now,
    tags: tagsCreate(fields.tags),
  } satisfies Prisma.CardUncheckedCreateInput;
}

/** Karta bez sesji kreatora: ręczny kreator albo import gotowej karty z SillyTavern. */
export async function createCard(
  source: NewCardSource,
  fields: StoredCardFields,
  now = new Date(),
): Promise<string> {
  const card = await db.card.create({
    data: newCardData(source, fields, now),
    select: { id: true },
  });
  return card.id;
}

/** Zapisuje kartę z sesji kreatora i zamyka sesję (reguły jak w `newCardData`). */
export async function saveSessionCard(
  source: SaveSessionCard,
  fields: StoredCardFields,
  now = new Date(),
): Promise<string> {
  return db.$transaction(async (tx) => {
    const card = await tx.card.create({
      data: newCardData(source, fields, now),
      select: { id: true },
    });
    if (source.onCreated) await source.onCreated(tx, card.id);
    await tx.creatorSession.update({
      where: { id: source.sessionId },
      data: { status: "FINISHED", cardId: card.id },
    });
    return card.id;
  });
}

/**
 * First Message Builder na własnej (edytowalnej) karcie: zapis do tej karty i zamknięcie
 * sesji. Uprawnienia sprawdza wywołujący (getEditableCard).
 */
export async function saveSessionToCard(
  sessionId: string,
  cardId: string,
  fields: StoredCardFields,
  /** Obraz ze szkicu (undefined = bez zmiany). Zwraca poprzedni obraz, jeśli się zmienił. */
  imageKey?: string | null,
): Promise<string | null> {
  await updateCard(cardId, fields);
  let previous: string | null = null;
  if (imageKey) {
    const current = await db.card.findUniqueOrThrow({
      where: { id: cardId },
      select: { imageKey: true },
    });
    if (current.imageKey !== imageKey) {
      await db.card.update({ where: { id: cardId }, data: { imageKey } });
      previous = current.imageKey;
    }
  }
  await db.creatorSession.update({
    where: { id: sessionId },
    data: { status: "FINISHED", cardId },
  });
  return previous;
}

/** Maks. liczba forków na konto na dobę (M4). */
export const FORKS_PER_DAY = 30;

/**
 * Fork karty (M4): prywatna kopia widocznej karty dla zalogowanego, z atrybucją
 * (`forkedFromId`). Kopiuje treść, kategorię, styl, rozmiar, język, typ i obraz (wspólny klucz -
 * `imageInUse` chroni go przed usunięciem). Lorebook kopiuje wywołujący (`copyLorebook`).
 * Null = karta niewidoczna dla oglądającego (visibility.ts).
 */
export async function forkCard(
  viewer: Viewer & { kind: "user" },
  sourceId: string,
  now = new Date(),
): Promise<{ id: string; lorebookId: string | null } | null> {
  const source = await db.card.findFirst({
    where: { AND: [{ id: sourceId }, visibleCardsWhere(viewer)] },
    include: cardInclude,
  });
  if (!source) return null;
  const view = toView(source, viewer, now);
  const id = await createCard(
    {
      imageKey: source.imageKey,
      recipeKey: source.sourceRecipe ?? "manual",
      recipeVersion: source.sourceRecipeVer,
      forkedFromId: source.id,
      owner: {
        kind: "user",
        userId: viewer.userId,
        visibility: "PRIVATE",
        rating: view.rating,
      },
      artStyle: view.artStyle,
      cardSize: view.cardSize,
      language: view.language,
      kind: view.kind,
    },
    {
      name: view.name,
      description: view.description,
      firstMessage: view.firstMessage,
      tags: view.tags,
      imagePrompt: view.imagePrompt ?? "",
      sceneHeaderModel: view.sceneHeaderModel,
      userPersona: view.userPersona,
      alternateGreetings: view.alternateGreetings,
      systemPrompt: view.systemPrompt,
      postHistory: view.postHistory,
    },
    now,
  );
  return { id, lorebookId: source.lorebookId };
}

/**
 * Atrybucja na stronie karty (M4): karta źródłowa tylko, gdy oglądający ją widzi, i liczba
 * forków widocznych dla oglądającego.
 */
export async function cardLineage(
  viewer: Viewer,
  card: { id: string },
): Promise<{ source: { id: string; name: string } | null; forkCount: number }> {
  const row = await db.card.findUnique({ where: { id: card.id }, select: { forkedFromId: true } });
  const source = row?.forkedFromId
    ? await db.card.findFirst({
        where: { AND: [{ id: row.forkedFromId }, visibleCardsWhere(viewer)] },
        select: { id: true, name: true },
      })
    : null;
  const forkCount = await db.card.count({
    where: { AND: [{ forkedFromId: card.id }, visibleCardsWhere(viewer)] },
  });
  return { source, forkCount };
}

/**
 * Kategoria, rozmiar i styl karty źródłowej niezależnie od widoczności (fork dziedziczy
 * kategorię i styl; rozmiar - gdy recipe nie ma własnego). Brak karty = SAFE / BIG.
 */
export async function sourceCardFacts(id: string): Promise<{
  rating: CardRating;
  artStyle: ArtStyle | null;
  cardSize: CardSize;
  language: RecipeLanguage | null;
}> {
  const row = await db.card.findUnique({
    where: { id },
    select: { rating: true, artStyle: true, cardSize: true, language: true },
  });
  return cardCategories(row ?? { rating: "SAFE", artStyle: null, cardSize: "BIG", language: null });
}

export async function getVisibleCard(
  viewer: Viewer,
  id: string,
  now = new Date(),
): Promise<CardView | null> {
  const row = await db.card.findFirst({
    where: { AND: [{ id }, visibleCardsWhere(viewer)] },
    include: cardInclude,
  });
  return row ? toView(row, viewer, now) : null;
}

/** Karta do edycji: widoczna i edytowalna przez oglądającego, inaczej null. */
export async function getEditableCard(viewer: Viewer, id: string, now = new Date()) {
  const card = await getVisibleCard(viewer, id, now);
  return card?.canEdit ? card : null;
}

/**
 * Zmiana treści karty. Pola narratora (`systemPrompt`, `postHistory`) tylko dla `kind = WORLD`;
 * bez `kind` (np. FM Builder) zostają bez zmian.
 */
export async function updateCard(
  id: string,
  fields: StoredCardFields,
  kind?: CardKind,
): Promise<void> {
  const narrator = kind === "WORLD";
  await db.$transaction(async (tx) => {
    // Historia zmian (M3): stan sprzed zmiany, zapisany jako wersja, jeśli treść się zmieni.
    const before = await readSnapshot(tx, id);
    await tx.cardTag.deleteMany({ where: { cardId: id } });
    await tx.card.update({
      where: { id },
      data: {
        name: fields.name.trim(),
        searchName: searchable(fields.name),
        description: fields.description.trim(),
        firstMessage: fields.firstMessage.trim(),
        imagePrompt: imagePromptValue(fields),
        sceneHeaderModel: sceneHeaderValue(fields),
        userPersona: userPersonaValue(fields),
        alternateGreetings: greetingsValue(fields),
        systemPrompt: narrator ? optionalText(fields.systemPrompt) : undefined,
        postHistory: narrator ? optionalText(fields.postHistory) : undefined,
        tokenEstimate: estimateTokens(fields.description),
        version: { increment: 1 },
        tags: tagsCreate(fields.tags),
      },
    });
    await recordVersion(tx, id, before);
  });
}

export interface CardSettings {
  visibility?: CardVisibility;
  rating?: CardRating;
  /** null = usunięcie stylu. */
  artStyle?: ArtStyle | null;
  /** null = nie określono. */
  language?: RecipeLanguage | null;
}

/** Zmiana widoczności / kategorii / stylu. Uprawnienia sprawdza wywołujący (cardSettingsPermissions). */
export async function updateCardSettings(id: string, settings: CardSettings): Promise<void> {
  await db.card.update({
    where: { id },
    data: {
      ...(settings.visibility ? { visibility: settings.visibility } : {}),
      ...(settings.rating ? { rating: settings.rating } : {}),
      ...(settings.artStyle !== undefined ? { artStyle: settings.artStyle } : {}),
      ...(settings.language !== undefined ? { language: settings.language } : {}),
    },
  });
}

export async function setCardImage(id: string, imageKey: string): Promise<string | null> {
  return db.$transaction(async (tx) => {
    const { imageKey: previous } = await tx.card.findUniqueOrThrow({
      where: { id },
      select: { imageKey: true },
    });
    await tx.card.update({ where: { id }, data: { imageKey, version: { increment: 1 } } });
    return previous;
  });
}

/** Czy jakakolwiek karta (poza wskazaną) albo sesja nadal używa obrazu. */
export async function imageInUse(imageKey: string, exceptCardId?: string): Promise<boolean> {
  const cards = await db.card.count({
    where: { imageKey, ...(exceptCardId ? { NOT: { id: exceptCardId } } : {}) },
  });
  if (cards > 0) return true;
  const sessions = await db.creatorSession.count({
    where: { status: "ACTIVE", draft: { contains: `"imageKey":"${imageKey}"` } },
  });
  return sessions > 0;
}

export async function softDeleteCard(id: string): Promise<void> {
  await db.card.update({ where: { id }, data: { status: "DELETED" } });
}

/** Czy obraz należy do karty widocznej dla oglądającego (kontrola dostępu do obrazów). */
export async function imageVisibleTo(viewer: Viewer, imageKey: string): Promise<boolean> {
  const count = await db.card.count({ where: { AND: [{ imageKey }, visibleCardsWhere(viewer)] } });
  return count > 0;
}

export interface GalleryQuery {
  q?: string;
  /** Tag z listy proponowanych (link). */
  tag?: string;
  /** Tagi wpisane ręcznie (pole „Tagi”): karta musi mieć wszystkie. */
  tags?: readonly string[];
  page?: number;
  /** Panel filtrów: tylko zawęża warunek z galleryCardsWhere. */
  filters?: CardFilters;
  /** Galeria główna = CHARACTER, galeria Open World = WORLD (D1a). */
  kind?: CardKind;
}

/** Tag z linku i tagi z pola „Tagi” razem: małe litery, bez duplikatów, maks. 10. */
function queryTags(query: Pick<GalleryQuery, "tag" | "tags">): string[] {
  const all = [query.tag ?? "", ...(query.tags ?? [])]
    .map((t) => t.trim().toLowerCase().slice(0, 40))
    .filter(Boolean);
  return [...new Set(all)].slice(0, 10);
}

export interface GalleryItem {
  id: string;
  name: string;
  tags: string[];
  imageKey: string | null;
  createdAt: string;
  isAuthor: boolean;
  visibility: CardVisibility;
  rating: CardRating;
  artStyle: ArtStyle | null;
  cardSize: CardSize;
  /** Język treści karty albo null (nie określono). */
  language: RecipeLanguage | null;
  /** Nazwa autora (konto) albo null dla karty gościa. */
  ownerName: string | null;
  /** Styl znacznika sceny w First Message (domyślny styl w modyfikatorze / FM Builderze). */
  sceneStyle: SceneHeaderStyle;
  kind: CardKind;
}

function toGalleryItem(row: CardRow, viewer: Viewer): GalleryItem {
  return {
    sceneStyle: sceneStyleOf(row.firstMessage),
    id: row.id,
    name: row.name,
    tags: row.tags.map((t) => t.tag.name),
    imageKey: row.imageKey,
    createdAt: row.createdAt.toISOString(),
    isAuthor: isAuthor(viewer, row),
    visibility: cardVisibilitySchema.catch("PRIVATE").parse(row.visibility),
    ...cardCategories(row),
    ownerName: row.owner?.username ?? null,
    kind: parseCardKind(row.kind),
  };
}

export async function listGallery(viewer: Viewer, query: GalleryQuery) {
  const q = query.q?.trim().toLowerCase().slice(0, 100);
  const where: Prisma.CardWhereInput = {
    AND: [
      galleryCardsWhere(viewer, query.kind ?? "CHARACTER"),
      ...(q ? [{ searchName: { contains: q } }] : []),
      ...queryTags(query).map((name) => ({ tags: { some: { tag: { name } } } })),
      ...(query.filters ? filtersWhere(query.filters) : []),
    ],
  };
  const total = await db.card.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / GALLERY_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(query.page ?? 1)), pageCount);
  const rows = await db.card.findMany({
    where,
    include: cardInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * GALLERY_PAGE_SIZE,
    take: GALLERY_PAGE_SIZE,
  });
  const items = rows.map((row) => toGalleryItem(row, viewer));
  return { items, total, page, pageCount };
}

/** "Moje karty": aktywne karty zalogowanego użytkownika (publiczne, prywatne, każdej kategorii). */
export async function listMyCards(
  viewer: Viewer,
  filters?: CardFilters,
  take = 200,
): Promise<GalleryItem[]> {
  if (viewer.kind !== "user") return [];
  const rows = await db.card.findMany({
    where: {
      AND: [
        visibleCardsWhere(viewer),
        { ownerId: viewer.userId },
        ...(filters ? filtersWhere(filters) : []),
      ],
    },
    include: cardInclude,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take,
  });
  return rows.map((row) => toGalleryItem(row, viewer));
}

/**
 * Najczęstsze tagi wśród kart widocznych w galerii I pasujących do filtrów panelu
 * (np. przy filtrze tylko Safe nie pokazujemy tagów, które mają wyłącznie karty NSFW).
 */
export async function popularTags(
  viewer: Viewer,
  filters?: CardFilters,
  take = 20,
  kind: CardKind = "CHARACTER",
): Promise<string[]> {
  const card: Prisma.CardWhereInput = {
    AND: [galleryCardsWhere(viewer, kind), ...(filters ? filtersWhere(filters) : [])],
  };
  const tags = await db.tag.findMany({
    where: { cards: { some: { card } } },
    orderBy: [{ cards: { _count: "desc" } }, { name: "asc" }],
    take,
    select: { name: true },
  });
  return tags.map((t) => t.name);
}
