import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { TestProject } from "vitest/node";

// Świeża baza testowa z migracji przed każdym uruchomieniem testów.
export default function setup(project: TestProject) {
  const url = project.config.env.DATABASE_URL as string;
  const file = url.replace(/^file:/, "");
  rmSync(path.dirname(file), { recursive: true, force: true });
  mkdirSync(path.dirname(file), { recursive: true });
  execFileSync(
    process.execPath,
    [path.join("node_modules", "prisma", "build", "index.js"), "migrate", "deploy"],
    { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" },
  );
  // WAL raz, przed startem równoległych procesów testowych: zmiana trybu wymaga
  // wyłącznej blokady pliku, a bez WAL zapisy blokują odczyty innych procesów.
  const conn = new Database(file);
  try {
    conn.pragma("journal_mode = WAL");
  } finally {
    conn.close();
  }
}
