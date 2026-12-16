import { z } from "zod";
import { requireUserRequest } from "@/lib/auth/require";
import { minRating } from "@/lib/cards/rating";
import { apiError } from "@/lib/http/responses";
import { keepAlive } from "@/lib/http/sse";
import { GatewayError, streamChat, type GatewayEvent } from "@/lib/llm/gateway";
import { LOCAL_PROVIDER_REF, isLocalLikeProvider, resolveProvider } from "@/lib/llm/providers";
import {
  applyRevision,
  GENERATOR_MAX_ENTRIES,
  generatorPrompt,
  generatorWorld,
  parseGenerated,
} from "@/lib/lorebooks/generator";
import { idSchema } from "@/lib/lorebooks/http";
import { entryCategorySchema } from "@/lib/lorebooks/schema";
import { getVisibleLorebook } from "@/lib/lorebooks/store";
import { ConnectionKeyError, getConnection } from "@/lib/providers/store";
import { recipeLanguageSchema } from "@/lib/recipes/languages";
import { ensureRuntimeConfig } from "@/lib/recipes/loader";
import { currentOwner } from "@/lib/sessions/access";
import { beginGeneration, endGeneration } from "@/lib/sessions/generations";
import { ownerMaxRating } from "@/lib/sessions/store";
import type { StreamErrorCode } from "@/lib/sessions/types";
import { getViewer } from "@/lib/viewer";

// Generator wpisów lorebooka (K11, D10). Tylko zalogowany i tylko lorebook, który może edytować
// (cudzy = najpierw kopia). Strumień SSE jak w kreatorze; na końcu `done` z propozycjami
// wpisów („new”, niezapisane - dodaje je użytkownik) albo id wpisów z nową wersją w `pending`
// („revise”). Kategoria dla modelu = min(kategoria lorebooka, uprawnienia i model).

const bodySchema = z
  .object({
    task: z.enum(["new", "revise"]),
    entryType: z.union([entryCategorySchema, z.literal("any")]).default("any"),
    count: z.number().int().min(1).max(GENERATOR_MAX_ENTRIES).default(3),
    request: z.string().trim().max(2000).optional(),
    selectedIds: z.array(z.string().min(1).max(64)).max(GENERATOR_MAX_ENTRIES).default([]),
    chatLanguage: recipeLanguageSchema.default("English"),
    cardLanguage: recipeLanguageSchema.default("English"),
    previous: z.string().max(40_000).optional(),
    providerRef: z.string().min(1).max(64).optional(),
  })
  .refine((b) => b.task === "new" || b.selectedIds.length > 0);

type GeneratorEvent =
  | GatewayEvent
  | {
      type: "done";
      text: string;
      truncated: boolean;
      entries: { fields: unknown; uncertain: boolean }[];
      revised: string[];
    }
  | { type: "error"; code: StreamErrorCode };

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-store, no-transform",
  "X-Accel-Buffering": "no",
};

function single(event: GeneratorEvent): Response {
  return new Response(`data: ${JSON.stringify(event)}\n\n`, { headers: SSE_HEADERS });
}

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/lorebooks/[id]/generate">,
): Promise<Response> {
  const auth = await requireUserRequest(request);
  if ("error" in auth) return auth.error;
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return apiError("not_found", 404);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("invalid_input", 400);
  const body = parsed.data;

  const viewer = await getViewer();
  const owner = await currentOwner();
  const book = await getVisibleLorebook(viewer, id.data);
  if (!book || !book.canEdit || owner?.kind !== "user") return apiError("not_found", 404);
  const known = new Set(book.entries.map((e) => e.id));
  if (body.selectedIds.some((s) => !known.has(s))) return apiError("invalid_input", 400);

  const providerRef = body.providerRef ?? LOCAL_PROVIDER_REF;
  if (providerRef !== LOCAL_PROVIDER_REF && !(await getConnection(owner.userId, providerRef))) {
    return apiError("not_found", 404);
  }

  // Jeden generator na lorebook naraz (jak jedna odpowiedź na sesję kreatora).
  const generation = beginGeneration(`lorebook:${book.id}`);
  if (!generation) return apiError("busy", 409);
  let provider;
  try {
    provider = await resolveProvider(providerRef, owner.userId);
  } catch (error) {
    endGeneration(`lorebook:${book.id}`, generation);
    if (error instanceof ConnectionKeyError) return single({ type: "error", code: "provider_key" });
    throw error;
  }
  if (!provider) {
    endGeneration(`lorebook:${book.id}`, generation);
    return single({ type: "error", code: "provider_missing" });
  }

  await ensureRuntimeConfig();
  // NSFW: model lokalny albo serwer w tailnecie (M7).
  const maxRating = minRating(book.rating, ownerMaxRating(owner, isLocalLikeProvider(provider)));
  const { system, messages } = generatorPrompt(
    book,
    body,
    await generatorWorld(viewer, book),
    maxRating,
  );
  const signal = AbortSignal.any([request.signal, generation.signal]);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: GeneratorEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // Klient już się rozłączył.
        }
      };
      const stopPing = keepAlive(controller);
      try {
        const { text, truncated } = await streamChat({
          provider,
          recipeKey: "lorebook-generator",
          mockScenario: body.task === "revise" ? "revise" : "happy",
          system,
          messages,
          signal,
          onEvent: send,
        });
        const entries = parseGenerated(text, body.previous);
        const revised =
          body.task === "revise" && !truncated
            ? await applyRevision(viewer, book, body.selectedIds, entries)
            : [];
        send({
          type: "done",
          text,
          truncated,
          entries: body.task === "new" ? entries : [],
          revised,
        });
      } catch (error) {
        if (!signal.aborted) {
          send({ type: "error", code: error instanceof GatewayError ? error.code : "internal" });
          if (!(error instanceof GatewayError)) console.error("[lorebooks/generate]", error);
        }
      } finally {
        stopPing();
        endGeneration(`lorebook:${book.id}`, generation);
        try {
          controller.close();
        } catch {
          // Strumień już zamknięty.
        }
      }
    },
  });
  return new Response(stream, { headers: SSE_HEADERS });
}
