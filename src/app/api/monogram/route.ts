import { connection } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/http/responses";
import { monogramPng } from "@/lib/images/monogram";
import { MONOGRAM_NAME_MAX } from "@/lib/images/monogram-url";

// Monogram karty bez obrazu (inicjały z `name`). Obraz zależy wyłącznie od podanego tekstu,
// nie od danych w bazie, więc bez kontroli dostępu.

const querySchema = z.string().max(MONOGRAM_NAME_MAX * 4);

export async function GET(request: Request): Promise<Response> {
  await connection();
  const parsed = querySchema.safeParse(new URL(request.url).searchParams.get("name") ?? "");
  if (!parsed.success) return apiError("invalid_input", 400);
  const png = await monogramPng(parsed.data);
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
