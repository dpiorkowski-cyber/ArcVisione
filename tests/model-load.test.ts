import { beforeEach, describe, expect, it, vi } from "vitest";
import { env, llamacppArgsSchema, type Env } from "@/lib/env";
import { ensureLocalModelOptions, normalizeArgs, resetModelLoadState } from "@/lib/llm/model-load";

// Argumenty llama.cpp z panelu admina: przeładowanie modelu w Lemonade tylko przy zmianie.
// Bez prawdziwego Lemonade: fetch i konfiguracja wstrzykiwane.

const MODEL = "Test-Model-GGUF";
const LOADED =
  "--n-cpu-moe 12 --prio -1 --swa-full --temp 1.0 -b 1024 -ctk q4_0 -ctv q4_0 -fa on -np 1 -t 6 -ub 512";

const config = (over: Partial<Env>): Env => ({
  ...env(),
  LOCAL_LLM_MODE: "lemonade",
  LOCAL_LLM_BASE_URL: "http://localhost:13305/api/v1",
  LOCAL_LLM_MODEL: MODEL,
  LOCAL_LLM_LLAMACPP_ARGS: "",
  LOCAL_LLM_LOAD_CONTEXT: undefined,
  // Mniejszy od kontekstu załadowanego modelu: testy argumentów nie zmieniają kontekstu.
  LOCAL_LLM_CONTEXT: 16384,
  LEMONADE_ADMIN_API_KEY: undefined,
  ...over,
});

function lemonade(loadedArgs: string, loadStatus = 200, loadedCtx = 20370) {
  const calls: { url: string; body?: unknown; auth?: string }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url: String(url),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auth: headers.authorization,
    });
    if (String(url).endsWith("/health")) {
      return Response.json({
        all_models_loaded: [
          {
            model_name: MODEL,
            recipe_options: {
              ctx_size: loadedCtx,
              llamacpp_args: loadedArgs,
              llamacpp_backend: "vulkan",
            },
          },
        ],
      });
    }
    return Response.json({ status: "success" }, { status: loadStatus });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const quiet = () => {};

describe("argumenty llama.cpp dla ArcVisione", () => {
  beforeEach(() => resetModelLoadState());

  it("kolejność flag bez znaczenia, „-1” to wartość", () => {
    expect(normalizeArgs("-fa on -np 1 --prio -1")).toBe(normalizeArgs("--prio -1 -np 1 -fa on"));
    expect(normalizeArgs("-ctk q4_0")).not.toBe(normalizeArgs("-ctk q8_0"));
  });

  it("walidacja: flagi Lemonade i znaki powłoki odrzucone", () => {
    expect(llamacppArgsSchema.safeParse("-ctk q8_0 -ctv q8_0 -fa on").success).toBe(true);
    expect(llamacppArgsSchema.safeParse("--ctx-size 8192").success).toBe(false);
    expect(llamacppArgsSchema.safeParse("-m model.gguf").success).toBe(false);
    expect(llamacppArgsSchema.safeParse("-t 6; rm -rf /").success).toBe(false);
  });

  it("tryb mock: bez zapytań do Lemonade", async () => {
    const { fetchImpl, calls } = lemonade(LOADED);
    const mock = config({ LOCAL_LLM_MODE: "mock", LOCAL_LLM_LLAMACPP_ARGS: "-ctk q8_0" });
    expect(await ensureLocalModelOptions({ fetchImpl, log: quiet, config: mock })).toBe("off");
    expect(calls).toHaveLength(0);
  });

  it("bez własnych argumentów, kontekst >= LOCAL_LLM_CONTEXT: tylko /health", async () => {
    const { fetchImpl, calls } = lemonade(LOADED, 200, 32768);
    const cfg = config({ LOCAL_LLM_CONTEXT: 32768 });
    expect(await ensureLocalModelOptions({ fetchImpl, log: quiet, config: cfg })).toBe("unchanged");
    expect(calls.map((c) => c.url.split("/").at(-1))).toEqual(["health"]);
    // Większy kontekst załadowanego modelu zostaje.
    const big = lemonade(LOADED, 200, 65536);
    expect(
      await ensureLocalModelOptions({ fetchImpl: big.fetchImpl, log: quiet, config: cfg }),
    ).toBe("unchanged");
  });

  it("bez własnych argumentów, kontekst za mały: przeładowanie z LOCAL_LLM_CONTEXT i argumentami modelu", async () => {
    const { fetchImpl, calls } = lemonade(LOADED, 200, 20370);
    const cfg = config({ LOCAL_LLM_CONTEXT: 32768 });
    expect(await ensureLocalModelOptions({ fetchImpl, log: quiet, config: cfg })).toBe("reloaded");
    expect(calls.find((c) => c.url.endsWith("/load"))!.body).toEqual({
      model_name: MODEL,
      llamacpp_args: LOADED,
      ctx_size: 32768,
      llamacpp_backend: "vulkan",
    });
  });

  it("model niezaładowany i bez własnych argumentów: nic nie ruszamy", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ all_models_loaded: [] }),
    ) as unknown as typeof fetch;
    expect(await ensureLocalModelOptions({ fetchImpl, log: quiet, config: config({}) })).toBe(
      "off",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("te same argumenty (inna kolejność): bez przeładowania", async () => {
    const { fetchImpl, calls } = lemonade(LOADED);
    const cfg = config({
      LOCAL_LLM_LLAMACPP_ARGS:
        "-fa on -np 1 -ctk q4_0 -ctv q4_0 --n-cpu-moe 12 -t 6 --prio -1 -b 1024 -ub 512 --swa-full --temp 1.0",
    });
    expect(await ensureLocalModelOptions({ fetchImpl, log: quiet, config: cfg })).toBe("unchanged");
    expect(calls.map((c) => c.url.split("/").at(-1))).toEqual(["health"]);
  });

  it("inne argumenty: POST /load z args, kontekstem i backendem załadowanego modelu", async () => {
    const { fetchImpl, calls } = lemonade(LOADED);
    const cfg = config({ LOCAL_LLM_LLAMACPP_ARGS: "-ctk q8_0 -ctv q8_0 -fa on" });
    expect(await ensureLocalModelOptions({ fetchImpl, log: quiet, config: cfg })).toBe("reloaded");
    const load = calls.find((c) => c.url.endsWith("/load"))!;
    expect(load.body).toEqual({
      model_name: MODEL,
      llamacpp_args: "-ctk q8_0 -ctv q8_0 -fa on",
      ctx_size: 20370,
      llamacpp_backend: "vulkan",
    });
    expect(load.auth).toBeUndefined();
  });

  it("kontekst z ustawień różny od załadowanego = przeładowanie z nowym ctx_size", async () => {
    const { fetchImpl, calls } = lemonade(LOADED);
    const cfg = config({ LOCAL_LLM_LLAMACPP_ARGS: LOADED, LOCAL_LLM_LOAD_CONTEXT: 32768 });
    expect(await ensureLocalModelOptions({ fetchImpl, log: quiet, config: cfg })).toBe("reloaded");
    expect(calls.find((c) => c.url.endsWith("/load"))!.body).toMatchObject({ ctx_size: 32768 });
  });

  it("403 z kluczem admina: Bearer w żądaniu, w logu podpowiedź bez klucza", async () => {
    const { fetchImpl, calls } = lemonade(LOADED, 403);
    const cfg = config({
      LOCAL_LLM_LLAMACPP_ARGS: "-ctk q8_0",
      LEMONADE_ADMIN_API_KEY: "sekretny-klucz-admina",
    });
    const logs: string[] = [];
    const outcome = await ensureLocalModelOptions({
      fetchImpl,
      log: (m) => logs.push(m),
      config: cfg,
    });
    expect(outcome).toBe("failed");
    expect(calls.find((c) => c.url.endsWith("/load"))!.auth).toBe("Bearer sekretny-klucz-admina");
    expect(logs.join("\n")).toContain("LEMONADE_ADMIN_API_KEY");
    expect(logs.join("\n")).not.toContain("sekretny-klucz-admina");
  });
});
