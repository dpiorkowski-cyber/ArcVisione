// ArcVisione - kiedy ostatnio zmieniono dane w bazie (tylko odczyt).
// Dla kazdej tabeli z kolumna czasu pokazuje najnowszy znacznik, od najswiezszego.
// Uzycie: node SKRYPTY/db-last-change.mjs [sciezka-do-bazy]
import path from "node:path";
import Database from "better-sqlite3";

const dbPath = process.argv[2] ?? path.join(import.meta.dirname, "..", "data", "arcvisione.db");
const db = new Database(dbPath, { readonly: true, fileMustExist: true });

const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
  .all();
const rows = [];
for (const { name } of tables) {
  const cols = db
    .prepare(`PRAGMA table_info("${name}")`)
    .all()
    .map((c) => c.name);
  const col = ["updatedAt", "createdAt", "finished_at", "started_at"].find((c) => cols.includes(c));
  if (!col) continue;
  const { m } = db.prepare(`SELECT MAX("${col}") AS m FROM "${name}"`).get();
  if (m == null) continue;
  const date = new Date(m);
  rows.push({ table: name, column: col, date, local: date.toLocaleString() });
}
db.close();

rows.sort((a, b) => b.date - a.date);
console.log(`Baza: ${dbPath}`);
console.table(rows.map(({ table, column, local }) => ({ table, column, local })));
