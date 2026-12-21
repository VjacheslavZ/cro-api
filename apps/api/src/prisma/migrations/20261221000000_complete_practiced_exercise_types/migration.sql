-- Data migration: one correct answer now completes an exercise type for a word.
-- Percents only grow on a correct answer, so any value above 0 means the user has
-- already answered correctly at least once: raise it to 100. Zeros stay as they are.
UPDATE "DictionaryWordProgress"
SET
  "wordToTranslatePercent" = CASE WHEN "wordToTranslatePercent" > 0 THEN 100 ELSE 0 END,
  "translateToWordPercent" = CASE WHEN "translateToWordPercent" > 0 THEN 100 ELSE 0 END,
  "letterPickPercent"      = CASE WHEN "letterPickPercent" > 0 THEN 100 ELSE 0 END,
  "matchingPercent"        = CASE WHEN "matchingPercent" > 0 THEN 100 ELSE 0 END
WHERE
  "wordToTranslatePercent" BETWEEN 1 AND 99
  OR "translateToWordPercent" BETWEEN 1 AND 99
  OR "letterPickPercent" BETWEEN 1 AND 99
  OR "matchingPercent" BETWEEN 1 AND 99;

-- Seed a new FSRS review card, due now, for every learned word that has none, the same
-- as DictionaryReviewService.seedIfLearned does. Existing cards are not changed.
INSERT INTO "DictionaryWordReview" ("userId", "wordId", "due")
SELECT "userId", "wordId", NOW() AT TIME ZONE 'UTC'
FROM "DictionaryWordProgress"
WHERE
  "wordToTranslatePercent" = 100
  AND "translateToWordPercent" = 100
  AND "letterPickPercent" = 100
  AND "matchingPercent" = 100
ON CONFLICT ("wordId") DO NOTHING;
