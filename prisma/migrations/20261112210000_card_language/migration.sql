-- Faza 4.1 (poprawki autora): język treści karty (filtr w galerii).
-- AlterTable
ALTER TABLE "Card" ADD COLUMN "language" TEXT;

-- Istniejące karty: język z parametru card_language sesji kreatora, z której powstały
-- (karty ręczne / importowane bez sesji zostają bez języka - autor ustawi go na stronie karty).
UPDATE "Card"
SET "language" = (
    SELECT json_extract(s."params", '$.card_language')
    FROM "CreatorSession" s
    WHERE s."cardId" = "Card"."id"
      AND json_extract(s."params", '$.card_language') IN ('Polish', 'English')
    ORDER BY s."updatedAt" DESC
    LIMIT 1
)
WHERE "language" IS NULL;
