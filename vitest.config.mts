import path from "node:path";
import { defineConfig } from "vitest/config";

// Testy integracyjne używają osobnej, tymczasowej bazy SQLite (tworzonej od zera
// z migracji w tests/setup/db.ts), nigdy data/arcvisione.db. Katalog w projekcie
// (data/ jest w .gitignore), nie w systemowym temp.
const testDir = path.join(import.meta.dirname, "data", "tmp", "test");

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/setup/db.ts"],
    // Jedna baza SQLite = jeden zapisujący naraz; równoległe pliki testowe powodowały
    // sporadyczne "Operation has timed out". Testy i tak trwają kilka sekund.
    fileParallelism: false,
    // next-intl (ESM) importuje "next/server" bez rozszerzenia - Node tego nie rozwiąże,
    // więc pakiet przechodzi przez Vite (test proxy w locale-routing.test.ts).
    server: { deps: { inline: ["next-intl"] } },
    env: {
      DATABASE_URL: `file:${path.join(testDir, "test.db").replaceAll("\\", "/")}`,
      STORAGE_DIR: path.join(testDir, "images"),
      BETTER_AUTH_SECRET: "test-secret-0123456789",
      LOCAL_LLM_MODEL: "test-model",
      APP_ORIGINS: "http://localhost:3000",
      // Testowy klucz szyfrowania (32 bajty base64), nie do użytku poza testami.
      APP_ENCRYPTION_KEY: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
    },
  },
});
