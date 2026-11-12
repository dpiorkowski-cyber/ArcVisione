-- Faza 4.1: kategorie treści (SAFE / ADULT = +18 / NSFW), styl grafiki, rozmiar karty.
-- Dane: karty nsfw=1 -> NSFW, pozostałe SAFE; wszystkie istniejące karty BIG.
-- Użytkownicy: dotychczasowe 18+ -> tylko +18 (NSFW włącza się osobno), potwierdzenie wieku zachowane.

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Card" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT,
    "guestId" TEXT,
    "guestEditUntil" DATETIME,
    "visibility" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "name" TEXT NOT NULL,
    "searchName" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL,
    "firstMessage" TEXT NOT NULL,
    "imagePrompt" TEXT,
    "rating" TEXT NOT NULL DEFAULT 'SAFE',
    "artStyle" TEXT,
    "cardSize" TEXT NOT NULL DEFAULT 'BIG',
    "imageKey" TEXT,
    "tokenEstimate" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sourceRecipe" TEXT,
    "sourceRecipeVer" TEXT,
    "forkedFromId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Card_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Card_forkedFromId_fkey" FOREIGN KEY ("forkedFromId") REFERENCES "Card" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Card" ("createdAt", "description", "firstMessage", "forkedFromId", "guestEditUntil", "guestId", "id", "imageKey", "imagePrompt", "name", "ownerId", "searchName", "sourceRecipe", "sourceRecipeVer", "status", "tokenEstimate", "updatedAt", "version", "visibility", "rating", "cardSize") SELECT "createdAt", "description", "firstMessage", "forkedFromId", "guestEditUntil", "guestId", "id", "imageKey", "imagePrompt", "name", "ownerId", "searchName", "sourceRecipe", "sourceRecipeVer", "status", "tokenEstimate", "updatedAt", "version", "visibility", CASE WHEN "nsfw" THEN 'NSFW' ELSE 'SAFE' END, 'BIG' FROM "Card";
DROP TABLE "Card";
ALTER TABLE "new_Card" RENAME TO "Card";
CREATE INDEX "Card_visibility_status_rating_createdAt_idx" ON "Card"("visibility", "status", "rating", "createdAt");
CREATE INDEX "Card_searchName_idx" ON "Card"("searchName");
CREATE INDEX "Card_ownerId_idx" ON "Card"("ownerId");
CREATE INDEX "Card_guestId_idx" ON "Card"("guestId");
CREATE INDEX "Card_forkedFromId_idx" ON "Card"("forkedFromId");
CREATE TABLE "new_user" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'USER',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "showAdult" BOOLEAN NOT NULL DEFAULT false,
    "showNsfw" BOOLEAN NOT NULL DEFAULT false,
    "adultConfirmedAt" DATETIME,
    "locale" TEXT NOT NULL DEFAULT 'pl',
    "pendingGuestId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "name" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT
);
INSERT INTO "new_user" ("createdAt", "email", "emailVerified", "id", "image", "locale", "name", "pendingGuestId", "role", "showAdult", "showNsfw", "adultConfirmedAt", "status", "updatedAt", "username") SELECT "createdAt", "email", "emailVerified", "id", "image", "locale", "name", "pendingGuestId", "role", "showNsfw", false, "nsfwConfirmedAt", "status", "updatedAt", "username" FROM "user";
DROP TABLE "user";
ALTER TABLE "new_user" RENAME TO "user";
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");
CREATE UNIQUE INDEX "user_username_key" ON "user"("username");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
