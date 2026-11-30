-- Room reservations, "held online" for past classes, and approval of professor-created subjects.
-- Only adds columns; safe to run again.

ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "roomReserved" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "roomReleasedAt" TIMESTAMP(3);
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "roomReleasedById" TEXT;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "heldOnline" BOOLEAN NOT NULL DEFAULT false;

-- Face-to-face classes from today on that use a catalog room keep it reserved, as they were protected
-- before. Where two already overlap in a room, only the one made first is reserved.
UPDATE "Session" AS s
SET "roomReserved" = true
WHERE s."mode" = 'in_person'
  AND s."roomId" IS NOT NULL
  AND s."date" >= to_char(now() AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD')
  AND s."roomReleasedAt" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "Session" AS o
    WHERE o."roomId" = s."roomId"
      AND o."date" = s."date"
      AND o."mode" = 'in_person'
      AND o."sectionId" <> s."sectionId"
      AND o."startTime" < s."endTime"
      AND s."startTime" < o."endTime"
      AND (o."createdAt", o."id") < (s."createdAt", s."id")
  );

-- Subjects that already exist stay visible to everyone. Only subjects professors create from now on wait
-- for approval. The backfill runs only when the column is first added.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'Subject' AND column_name = 'approvedAt'
  ) THEN
    ALTER TABLE "Subject" ADD COLUMN "approvedAt" TIMESTAMP(3);
    UPDATE "Subject" SET "approvedAt" = "createdAt";
  END IF;
END $$;

ALTER TABLE "Subject" ADD COLUMN IF NOT EXISTS "approvedById" TEXT;
