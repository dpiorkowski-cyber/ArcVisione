import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";

// Jedyne miejsce zależne od SQLite. W Fazie 8 (PostgreSQL) podmieniany jest
// tylko adapter, reszta kodu korzysta z `db` przez Prismę.

const DEFAULT_DATABASE_URL = "file:./data/arcvisione.db";

function sqliteFilePath(url: string): string {
  return path.resolve(url.replace(/^file:/, ""));
}

/**
 * Tryb WAL jest trwałą właściwością pliku bazy, więc wystarczy ustawić go raz
 * przy starcie. Robimy to przez better-sqlite3, a nie przez surowy SQL w Prismie.
 */
function prepareSqlite(filePath: string): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  // timeout = busy_timeout: przy równoległym otwarciu (kilka procesów, testy) czekamy
  // na zwolnienie blokady zamiast od razu zgłaszać "database is locked".
  const conn = new Database(filePath, { timeout: 5000 });
  try {
    if (conn.pragma("journal_mode", { simple: true }) !== "wal") {
      try {
        conn.pragma("journal_mode = WAL");
      } catch (error) {
        // Nowa baza otwierana naraz przez kilka procesów (np. workery `next build`):
        // przełączenie wymaga wyłącznej blokady, więc wygrywa jeden proces, reszta
        // dostaje SQLITE_BUSY. Wystarczy, że baza jest już w trybie WAL.
        if (conn.pragma("journal_mode", { simple: true }) !== "wal") throw error;
      }
    }
  } finally {
    conn.close();
  }
}

function createClient(): PrismaClient {
  const filePath = sqliteFilePath(process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL);
  prepareSqlite(filePath);
  const adapter = new PrismaBetterSqlite3({ url: filePath, timeout: 5000 });
  return new PrismaClient({ adapter });
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db: PrismaClient = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
