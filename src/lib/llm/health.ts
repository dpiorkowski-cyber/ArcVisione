import { env } from "@/lib/env";
import { ensureSettings } from "@/lib/settings";
import { localQueue } from "./gateway";
import { isMockMode } from "./mock";

// Status lokalnego modelu: GET /models na Lemonade, wynik pamiętany 30 s.

export type LlmStatus = "online" | "offline" | "busy";

export interface LlmStatusReport {
  status: LlmStatus;
  /** Liczba generacji czekających w kolejce. */
  queue: number;
  /** Czy skonfigurowany model jest na liście Lemonade (gdy online). */
  modelAvailable: boolean;
  /** Tryb mock (fixture'y zamiast Lemonade) - UI pokazuje widoczny znacznik. */
  mock: boolean;
  checkedAt: string;
}

const TTL_MS = 30_000;
const PROBE_TIMEOUT_MS = 3_000;

let last: { at: number; online: boolean; modelAvailable: boolean } | undefined;
let inflight: Promise<void> | undefined;

async function probe(): Promise<void> {
  const { LOCAL_LLM_BASE_URL, LOCAL_LLM_MODEL } = env();
  try {
    const res = await fetch(`${LOCAL_LLM_BASE_URL}/models`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { data?: { id?: string }[] };
    const ids = (body.data ?? []).map((m) => m.id);
    last = { at: Date.now(), online: true, modelAvailable: ids.includes(LOCAL_LLM_MODEL) };
  } catch {
    last = { at: Date.now(), online: false, modelAvailable: false };
  }
}

export async function getLlmStatus(): Promise<LlmStatusReport> {
  // Model mógł zostać zmieniony w panelu admina.
  await ensureSettings();
  if (isMockMode()) {
    const queue = localQueue();
    return {
      status: queue.pending > 0 ? "busy" : "online",
      queue: queue.pending,
      modelAvailable: true,
      mock: true,
      checkedAt: new Date().toISOString(),
    };
  }
  if (!last || Date.now() - last.at > TTL_MS) {
    inflight ??= probe().finally(() => {
      inflight = undefined;
    });
    await inflight;
  }
  const state = last ?? { at: Date.now(), online: false, modelAvailable: false };
  const queue = localQueue();
  const status: LlmStatus = !state.online ? "offline" : queue.pending > 0 ? "busy" : "online";
  return {
    status,
    queue: queue.pending,
    modelAvailable: state.modelAvailable,
    mock: false,
    checkedAt: new Date(state.at).toISOString(),
  };
}
