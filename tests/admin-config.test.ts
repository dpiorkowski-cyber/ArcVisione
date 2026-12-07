import { afterAll, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/viewer";

// Panel admina: recipe nadpisywane w bazie (plik zostaje bazą) i ustawienia modelu AI.

const ORIGIN = "http://localhost:3000";
let user: CurrentUser | null = null;

vi.mock("@/lib/viewer", () => ({ getCurrentUser: async () => user }));

const admin: CurrentUser = {
  id: "admin-1",
  username: "admin",
  email: "admin@test.local",
  role: "ADMIN",
  showAdult: true,
  showNsfw: false,
  locale: "pl",
};

const req = (url: string, method = "GET", body?: unknown) =>
  new Request(`${ORIGIN}${url}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

afterAll(async () => {
  const { db } = await import("@/lib/db");
  await db.recipeOverride.deleteMany();
  await db.appSetting.deleteMany();
  const { reloadRecipeOverrides } = await import("@/lib/recipes/loader");
  const { reloadSettings } = await import("@/lib/settings");
  await reloadRecipeOverrides();
  await reloadSettings();
});

describe("admin: recipes", () => {
  it("bez roli ADMIN: 404", async () => {
    user = { ...admin, role: "USER" };
    const { GET } = await import("@/app/api/admin/recipes/route");
    expect((await GET(req("/api/admin/recipes"))).status).toBe(404);
    const route = await import("@/app/api/admin/recipes/[key]/route");
    const res = await route.PUT(
      req("/api/admin/recipes/quick", "PUT", { yaml: "x" }),
      ctx({ key: "quick" }),
    );
    expect(res.status).toBe(404);
  });

  it("zapis nadpisania zmienia getRecipe, przywrócenie wraca do pliku", async () => {
    user = admin;
    const route = await import("@/app/api/admin/recipes/[key]/route");
    const { getRecipe, fileRecipeSource } = await import("@/lib/recipes/loader");
    const original = fileRecipeSource("quick");
    const changed = original
      .replace(/^version: .*$/m, "version: 9.9.9")
      .replace("Talk to the user in", "ADMIN EDIT. Talk to the user in");

    const saved = await route.PUT(
      req("/api/admin/recipes/quick", "PUT", { yaml: changed }),
      ctx({ key: "quick" }),
    );
    expect(saved.status).toBe(200);
    expect(getRecipe("quick").version).toBe("9.9.9");
    expect(getRecipe("quick").instructions).toContain("ADMIN EDIT.");

    const { GET } = await import("@/app/api/admin/recipes/route");
    const list = (await (await GET(req("/api/admin/recipes"))).json()) as {
      recipes: { key: string; overridden: boolean; fileVersion: string }[];
    };
    // Nadpisanie nowsze niż plik: bez ostrzeżenia.
    expect(list.recipes.find((r) => r.key === "quick")).toMatchObject({
      overridden: true,
      fileNewer: false,
    });

    // Nadpisanie starsze niż plik (aktualizacja aplikacji przyniosła nowy plik): ostrzeżenie.
    await route.PUT(
      req("/api/admin/recipes/quick", "PUT", {
        yaml: changed.replace(/^version: .*$/m, "version: 0.0.1"),
      }),
      ctx({ key: "quick" }),
    );
    const stale = (await (await GET(req("/api/admin/recipes"))).json()) as {
      recipes: { key: string; fileNewer: boolean }[];
    };
    expect(stale.recipes.find((r) => r.key === "quick")?.fileNewer).toBe(true);
    expect(stale.recipes.find((r) => r.key === "builder")?.fileNewer).toBe(false);
    await route.PUT(req("/api/admin/recipes/quick", "PUT", { yaml: changed }), ctx({ key: "quick" }));

    const exported = await (
      await import("@/app/api/admin/recipes/[key]/export/route")
    ).GET(req("/api/admin/recipes/quick/export"), ctx({ key: "quick" }));
    expect(exported.headers.get("content-disposition")).toContain(
      "sillytavern-character-card-quick.yaml",
    );
    expect(await exported.text()).toContain("version: 9.9.9");

    const reset = await route.DELETE(
      req("/api/admin/recipes/quick", "DELETE"),
      ctx({ key: "quick" }),
    );
    expect(reset.status).toBe(200);
    expect(getRecipe("quick").instructions).not.toContain("ADMIN EDIT.");
  });

  it("niepoprawny YAML albo brak parametru z pliku: 400, recipe bez zmian", async () => {
    user = admin;
    const route = await import("@/app/api/admin/recipes/[key]/route");
    const { getRecipe, fileRecipeSource } = await import("@/lib/recipes/loader");
    const before = getRecipe("quick").version;

    const broken = await route.PUT(
      req("/api/admin/recipes/quick", "PUT", { yaml: "version: [unclosed" }),
      ctx({ key: "quick" }),
    );
    expect(broken.status).toBe(400);

    const noConcept = fileRecipeSource("quick").replace("- key: concept", "- key: idea");
    const missing = await route.PUT(
      req("/api/admin/recipes/quick", "PUT", { yaml: noConcept }),
      ctx({ key: "quick" }),
    );
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { detail: string }).detail).toContain("concept");
    expect(getRecipe("quick").version).toBe(before);

    const unknown = await route.GET(req("/api/admin/recipes/nope"), ctx({ key: "nope" }));
    expect(unknown.status).toBe(404);
  });
});

describe("admin: ustawienia modelu", () => {
  it("zapis nadpisuje env(), null wraca do .env, zła wartość = 400", async () => {
    user = admin;
    const { GET, PUT } = await import("@/app/api/admin/settings/route");
    const { env, baseEnv } = await import("@/lib/env");

    const ok = await PUT(
      req("/api/admin/settings", "PUT", {
        values: { LOCAL_LLM_MAX_TOKENS: "3000", LOCAL_LLM_THINKING: "on" },
      }),
    );
    expect(ok.status).toBe(200);
    expect(env().LOCAL_LLM_MAX_TOKENS).toBe(3000);
    expect(env().LOCAL_LLM_THINKING).toBe("on");

    const bad = await PUT(
      req("/api/admin/settings", "PUT", { values: { LOCAL_LLM_TIMEOUT_MS: "1" } }),
    );
    expect(bad.status).toBe(400);
    const unknownKey = await PUT(
      req("/api/admin/settings", "PUT", { values: { LOCAL_LLM_BASE_URL: "http://evil" } }),
    );
    expect(unknownKey.status).toBe(400);

    const back = await PUT(
      req("/api/admin/settings", "PUT", {
        values: { LOCAL_LLM_MAX_TOKENS: null, LOCAL_LLM_THINKING: "" },
      }),
    );
    expect(back.status).toBe(200);
    expect(env().LOCAL_LLM_MAX_TOKENS).toBe(baseEnv().LOCAL_LLM_MAX_TOKENS);
    expect(env().LOCAL_LLM_THINKING).toBe(baseEnv().LOCAL_LLM_THINKING);

    const list = (await (await GET(req("/api/admin/settings"))).json()) as {
      settings: { key: string; value: string | null }[];
    };
    expect(list.settings.every((s) => s.value === null)).toBe(true);
  });
});
