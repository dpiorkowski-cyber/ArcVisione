import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/monogram/route";
import { cardDownloadResponse } from "@/lib/cards/download";
import { extractCharaJson, readChunks } from "@/lib/cards/png";
import { monogramHue, monogramInitials, monogramPng } from "@/lib/images/monogram";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));

describe("monogram karty bez obrazu", () => {
  it("inicjały z pierwszego i ostatniego słowa, polskie litery, bez znaków", () => {
    expect(monogramInitials("Lucia Delgado")).toBe("LD");
    expect(monogramInitials("łucja maria żak")).toBe("ŁŻ");
    expect(monogramInitials("Ariadne")).toBe("A");
    expect(monogramInitials('  "Juno" (Reyes) ')).toBe("JR");
    expect(monogramInitials("")).toBe("?");
    expect(monogramInitials("*** ---")).toBe("?");
    // Znaki markupu Pango nigdy nie trafiają do inicjałów.
    expect(monogramInitials("<b>&</b>")).toBe("BB");
    expect(monogramInitials("&amp;")).toBe("A");
  });

  it("kolor stały dla nazwy, bez względu na wielkość liter i spacje na brzegach", () => {
    expect(monogramHue("Lucia Delgado")).toBe(monogramHue("  lucia delgado "));
    expect(monogramHue("Lucia Delgado")).not.toBe(monogramHue("Juno Reyes"));
    const hue = monogramHue("Juno Reyes");
    expect(hue).toBeGreaterThanOrEqual(0);
    expect(hue).toBeLessThan(360);
  });

  it("PNG 512x768 bez metadanych", async () => {
    const png = await monogramPng("Łucja Żak");
    const meta = await sharp(png).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", 512, 768]);
    const types = readChunks(png).map((c) => c.type);
    expect(types).not.toContain("tEXt");
    expect(types).not.toContain("eXIf");
  });

  it("trasa /api/monogram zwraca PNG, za długa nazwa = 400", async () => {
    const ok = await GET(new Request("http://localhost/api/monogram?name=Juno%20Reyes"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Content-Type")).toBe("image/png");
    const tooLong = await GET(
      new Request(`http://localhost/api/monogram?name=${"a".repeat(2000)}`),
    );
    expect(tooLong.status).toBe(400);
  });

  it("eksport PNG karty bez obrazu: monogram z chunkiem chara", async () => {
    const res = await cardDownloadResponse(
      "png",
      { name: "Juno Reyes", description: "d", firstMessage: "f", tags: [] },
      null,
      { creator: "t", characterVersion: "1", recipe: null, recipeVersion: null },
    );
    const png = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(png).metadata();
    expect([meta.width, meta.height]).toEqual([512, 768]);
    expect(JSON.parse(extractCharaJson(png)!).data.name).toBe("Juno Reyes");
  });
});
