-- CreateTable
CREATE TABLE "Lorebook" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "searchName" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "visibility" TEXT NOT NULL DEFAULT 'PRIVATE',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "rating" TEXT NOT NULL DEFAULT 'SAFE',
    "sourceLorebookId" TEXT,
    "sourceSyncedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Lorebook_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Lorebook_sourceLorebookId_fkey" FOREIGN KEY ("sourceLorebookId") REFERENCES "Lorebook" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LorebookEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lorebookId" TEXT NOT NULL,
    "sourceEntryId" TEXT,
    "displayIndex" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT 'other',
    "keys" TEXT NOT NULL DEFAULT '[]',
    "secondaryKeys" TEXT NOT NULL DEFAULT '[]',
    "selective" BOOLEAN NOT NULL DEFAULT false,
    "selectiveLogic" INTEGER NOT NULL DEFAULT 0,
    "content" TEXT NOT NULL DEFAULT '',
    "constant" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "insertionOrder" INTEGER NOT NULL DEFAULT 100,
    "sticky" INTEGER,
    "matchWholeWords" BOOLEAN,
    "stExtra" TEXT NOT NULL DEFAULT '{}',
    "editedByUser" BOOLEAN NOT NULL DEFAULT false,
    "pending" TEXT,
    "sourceRemoved" BOOLEAN NOT NULL DEFAULT false,
    "uncertain" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LorebookEntry_lorebookId_fkey" FOREIGN KEY ("lorebookId") REFERENCES "Lorebook" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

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
    "sceneHeaderModel" TEXT,
    "imagePrompt" TEXT,
    "userPersona" TEXT,
    "rating" TEXT NOT NULL DEFAULT 'SAFE',
    "artStyle" TEXT,
    "cardSize" TEXT NOT NULL DEFAULT 'BIG',
    "language" TEXT,
    "imageKey" TEXT,
    "tokenEstimate" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sourceRecipe" TEXT,
    "sourceRecipeVer" TEXT,
    "forkedFromId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'CHARACTER',
    "lorebookId" TEXT,
    "systemPrompt" TEXT,
    "postHistory" TEXT,
    "alternateGreetings" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Card_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Card_forkedFromId_fkey" FOREIGN KEY ("forkedFromId") REFERENCES "Card" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Card_lorebookId_fkey" FOREIGN KEY ("lorebookId") REFERENCES "Lorebook" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Card" ("artStyle", "cardSize", "createdAt", "description", "firstMessage", "forkedFromId", "guestEditUntil", "guestId", "id", "imageKey", "imagePrompt", "language", "name", "ownerId", "rating", "sceneHeaderModel", "searchName", "sourceRecipe", "sourceRecipeVer", "status", "tokenEstimate", "updatedAt", "userPersona", "version", "visibility") SELECT "artStyle", "cardSize", "createdAt", "description", "firstMessage", "forkedFromId", "guestEditUntil", "guestId", "id", "imageKey", "imagePrompt", "language", "name", "ownerId", "rating", "sceneHeaderModel", "searchName", "sourceRecipe", "sourceRecipeVer", "status", "tokenEstimate", "updatedAt", "userPersona", "version", "visibility" FROM "Card";
DROP TABLE "Card";
ALTER TABLE "new_Card" RENAME TO "Card";
CREATE INDEX "Card_visibility_status_rating_createdAt_idx" ON "Card"("visibility", "status", "rating", "createdAt");
CREATE INDEX "Card_kind_visibility_status_rating_createdAt_idx" ON "Card"("kind", "visibility", "status", "rating", "createdAt");
CREATE INDEX "Card_searchName_idx" ON "Card"("searchName");
CREATE INDEX "Card_ownerId_idx" ON "Card"("ownerId");
CREATE INDEX "Card_guestId_idx" ON "Card"("guestId");
CREATE INDEX "Card_forkedFromId_idx" ON "Card"("forkedFromId");
CREATE INDEX "Card_lorebookId_idx" ON "Card"("lorebookId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Lorebook_ownerId_idx" ON "Lorebook"("ownerId");

-- CreateIndex
CREATE INDEX "Lorebook_visibility_status_rating_createdAt_idx" ON "Lorebook"("visibility", "status", "rating", "createdAt");

-- CreateIndex
CREATE INDEX "Lorebook_searchName_idx" ON "Lorebook"("searchName");

-- CreateIndex
CREATE INDEX "Lorebook_sourceLorebookId_idx" ON "Lorebook"("sourceLorebookId");

-- CreateIndex
CREATE INDEX "LorebookEntry_lorebookId_displayIndex_idx" ON "LorebookEntry"("lorebookId", "displayIndex");

-- CreateIndex
CREATE INDEX "LorebookEntry_sourceEntryId_idx" ON "LorebookEntry"("sourceEntryId");
