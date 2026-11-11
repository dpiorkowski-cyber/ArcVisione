import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma CLI nie wczytuje .env samo; Node >= 21 robi to bez dodatkowej zależności.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? "file:./data/arcvisione.db",
  },
});
