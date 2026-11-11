import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Testy integracyjne używają osobnej, tymczasowej bazy SQLite (tworzonej od zera
// z migracji w tests/setup/db.ts), nigdy data/arcvisione.db.
const testDir = path.join(tmpdir(), "arcvisione-test");

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/setup/db.ts"],
    env: {
      DATABASE_URL: `file:${path.join(testDir, "test.db").replaceAll("\\", "/")}`,
      STORAGE_DIR: path.join(testDir, "images"),
      BETTER_AUTH_SECRET: "test-secret-0123456789",
      LOCAL_LLM_MODEL: "test-model",
      APP_ORIGINS: "http://localhost:3000",
    },
  },
});
