-- AlterTable
ALTER TABLE "DictionaryPracticeSession" ADD COLUMN "isSpeedQuiz" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "DictionaryWordProgress" ADD COLUMN "speedQuizPassed" BOOLEAN NOT NULL DEFAULT false;
