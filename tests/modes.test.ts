import { describe, expect, it } from "vitest";
import { creatorModes, modeGroups } from "@/lib/recipes/schema";

describe("Pracownia: grupy trybów", () => {
  it("każdy tryb kreatora jest dokładnie w jednej grupie", () => {
    const grouped = Object.values(modeGroups).flat();
    expect([...grouped].sort()).toEqual([...creatorModes].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });
});
