import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

/**
 * Osobna, pusta baza dla pliku testów, który potrzebuje stanu "zero użytkowników"
 * (np. pierwsze konto = ADMIN). Wywołać na początku pliku, przed importem `@/lib/db`.
 */
export function createIsolatedDatabase(name: string): string {
  // W projekcie (data/ jest w .gitignore), nie w systemowym temp.
  const dir = path.join(process.cwd(), "data", "tmp", "test", `isolated-${name}-${process.pid}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const url = `file:${path.join(dir, "test.db").replaceAll("\\", "/")}`;
  execFileSync(
    process.execPath,
    [path.join("node_modules", "prisma", "build", "index.js"), "migrate", "deploy"],
    { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" },
  );
  process.env.DATABASE_URL = url;
  return url;
}
