// Uruchamia Vitest z kanonicznej ścieżki projektu.
// Windows: katalog roboczy bywa zapisany jako "c:\..." zamiast "C:\..." (np. powłoka
// Claude Code w VS Code). Vitest ładuje się wtedy dwa razy i każdy plik testowy pada
// z "Vitest failed to find the runner". realpath ujednolica literę dysku.
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";

const root = realpathSync.native(path.join(import.meta.dirname, ".."));
const vitest = path.join(root, "node_modules", "vitest", "vitest.mjs");
const result = spawnSync(process.execPath, [vitest, ...process.argv.slice(2)], {
  cwd: root,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
