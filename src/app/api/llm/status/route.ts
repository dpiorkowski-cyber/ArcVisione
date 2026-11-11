import { connection } from "next/server";
import { getLlmStatus } from "@/lib/llm/health";

export async function GET(): Promise<Response> {
  await connection();
  return Response.json(await getLlmStatus(), { headers: { "Cache-Control": "no-store" } });
}
