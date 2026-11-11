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
    "nsfw" BOOLEAN NOT NULL DEFAULT false,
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
INSERT INTO "new_Card" ("createdAt", "description", "firstMessage", "forkedFromId", "guestEditUntil", "guestId", "id", "imageKey", "name", "nsfw", "ownerId", "sourceRecipe", "sourceRecipeVer", "status", "tokenEstimate", "updatedAt", "version", "visibility") SELECT "createdAt", "description", "firstMessage", "forkedFromId", "guestEditUntil", "guestId", "id", "imageKey", "name", "nsfw", "ownerId", "sourceRecipe", "sourceRecipeVer", "status", "tokenEstimate", "updatedAt", "version", "visibility" FROM "Card";
DROP TABLE "Card";
ALTER TABLE "new_Card" RENAME TO "Card";
CREATE INDEX "Card_visibility_status_nsfw_createdAt_idx" ON "Card"("visibility", "status", "nsfw", "createdAt");
CREATE INDEX "Card_searchName_idx" ON "Card"("searchName");
CREATE INDEX "Card_ownerId_idx" ON "Card"("ownerId");
CREATE INDEX "Card_guestId_idx" ON "Card"("guestId");
CREATE INDEX "Card_forkedFromId_idx" ON "Card"("forkedFromId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
