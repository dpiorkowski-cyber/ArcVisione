import { z } from "zod";
import {
  artStyleSchema,
  cardRatingSchema,
  cardSizeSchema,
  ratingAllowed,
} from "@/lib/cards/rating";
import { MAX_IMPORT_BYTES } from "@/lib/cards/import";
import { cardKindSchema } from "@/lib/cards/kind";
import { entryFieldsSchema, LOREBOOK_LIMITS } from "@/lib/lorebooks/schema";
import { createLorebook, setCardLorebook } from "@/lib/lorebooks/store";
import { getViewer } from "@/lib/viewer";
import { storedFieldsSchema } from "@/lib/cards/schema";
import { recipeLanguageSchema } from "@/lib/recipes/languages";
import { cardVisibilitySchema, createCard } from "@/lib/cards/store";
import { env } from "@/lib/env";
import { apiError, rejectForeignOrigin } from "@/lib/http/responses";
import { ImageError, MAX_UPLOAD_BYTES, processCardImage } from "@/lib/images/process";
import { imageStorage, newImageKey } from "@/lib/images/storage";
import { consumeRateLimit } from "@/lib/ratelimit";
import { ensureOwner, ownerSubject } from "@/lib/sessions/access";
import { ownerMaxRating } from "@/lib/sessions/store";

// Nowa karta bez czatu (Faza 4.1, krok 8): ręczny kreator albo import gotowej karty
// z SillyTavern (pola odczytane wcześniej przez /api/cards/import). multipart/form-data:
// `card` (JSON) + opcjonalny `image` (zawsze przez sharp: PNG bez metadanych, bez `chara`).
// Gość: PUBLIC i SAFE, limit zapisów jak w kreatorze. Kategoria ponad uprawnienia (gość / bez +18:
// tylko Safe, bez NSFW: najwyżej +18) = 403 `rating_not_allowed`, bez cichego obniżania.

const bodySchema = z.object({
  card: storedFieldsSchema,
  source: z.enum(["manual", "import"]).default("manual"),
  visibility: cardVisibilitySchema.default("PUBLIC"),
  rating: cardRatingSchema.default("SAFE"),
  artStyle: artStyleSchema.nullable().default(null),
  cardSize: cardSizeSchema.default("BIG"),
  language: recipeLanguageSchema.nullable().default(null),
  kind: cardKindSchema.default("CHARACTER"),
  /** Lorebook z importowanej karty (`character_book`): nowy lorebook podpięty do karty. */
  lorebook: z
    .object({
      name: z.string().max(LOREBOOK_LIMITS.name).default(""),
      description: z.string().max(LOREBOOK_LIMITS.description).default(""),
      entries: z
        .array(
          z.object({
            fields: entryFieldsSchema,
            stExtra: z.record(z.string(), z.unknown()).default({}),
          }),
        )
        .min(1)
        .max(LOREBOOK_LIMITS.entries),
    })
    .optional(),
});

export async function POST(request: Request): Promise<Response> {
  const forbidden = rejectForeignOrigin(request);
  if (forbidden) return forbidden;

  const declared = Number(request.headers.get("content-length") ?? 0);
  // Obraz + karta (z lorebookiem z importu najwyżej rozmiaru pliku importu).
  if (declared > MAX_UPLOAD_BYTES + MAX_IMPORT_BYTES + 256 * 1024) return imageError("too_large");
  const form = await request.formData().catch(() => null);
  if (!form) return apiError("invalid_input", 400);

  const rawCard = form.get("card");
  let json: unknown = null;
  try {
    json = typeof rawCard === "string" ? JSON.parse(rawCard) : null;
  } catch {
    json = null;
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return apiError("invalid_input", 400);
  const { card, source, visibility, rating, artStyle, cardSize, language, kind, lorebook } =
    parsed.data;
  if (!card.name.trim() || !card.description.trim()) return apiError("invalid_input", 400);

  const image = form.get("image");
  if (image !== null && !(image instanceof File)) return apiError("invalid_input", 400);
  if (image && image.size > MAX_UPLOAD_BYTES) return imageError("too_large");

  const owner = await ensureOwner();
  if (!ratingAllowed(rating, ownerMaxRating(owner))) return apiError("rating_not_allowed", 403);
  // Lorebook zawsze ma konto właściciela (D11a).
  if (lorebook && owner.kind !== "user") return apiError("unauthorized", 401);
  const config = env();
  if (owner.kind === "guest") {
    const allowed = await consumeRateLimit(
      ownerSubject(owner),
      "card_save",
      config.GUEST_CARD_SAVES_PER_DAY,
    );
    if (!allowed) return apiError("rate_limited", 429);
  }

  let imageKey: string | null = null;
  if (image && image.size > 0) {
    let png: Buffer;
    try {
      png = await processCardImage(Buffer.from(await image.arrayBuffer()));
    } catch (error) {
      if (error instanceof ImageError) return imageError(error.code);
      throw error;
    }
    imageKey = newImageKey();
    await imageStorage().put(imageKey, png);
  }

  const id = await createCard(
    {
      imageKey,
      recipeKey: source,
      recipeVersion: null,
      artStyle,
      cardSize,
      language,
      kind,
      owner:
        owner.kind === "guest"
          ? { kind: "guest", guestId: owner.guestId, editHours: config.GUEST_EDIT_HOURS }
          : {
              kind: "user",
              userId: owner.userId,
              visibility,
              rating,
            },
    },
    card,
  );
  if (lorebook) {
    // Ta sama widoczność i kategoria co karta: karta świata w galerii wymaga widocznego lorebooka.
    const viewer = await getViewer();
    const book = await createLorebook(
      viewer,
      {
        name: lorebook.name.trim() || card.name.trim(),
        description: lorebook.description,
        visibility,
        rating,
      },
      lorebook.entries,
    );
    if (book.ok) await setCardLorebook(viewer, id, book.value.id);
  }
  return Response.json({ id }, { status: 201 });
}

function imageError(code: ImageError["code"]): Response {
  return Response.json({ error: `image_${code}` }, { status: code === "too_large" ? 413 : 415 });
}
