-- Room catalog + availability (plan/subject-catalog-rooms-plan.md, W2).
-- Idempotent: safe on fresh volumes, existing volumes, and re-runs.

CREATE TABLE IF NOT EXISTS "Room" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT,
    "building" TEXT,
    "capacity" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Room_code_key" ON "Room"("code");
-- Case-insensitive uniqueness: "CCIS Lab 3" and "ccis lab 3" are one room.
CREATE UNIQUE INDEX IF NOT EXISTS "Room_code_lower_key" ON "Room"(lower("code"));

ALTER TABLE "Section" ADD COLUMN IF NOT EXISTS "roomId" TEXT;
ALTER TABLE "ScheduleDay" ADD COLUMN IF NOT EXISTS "roomId" TEXT;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "roomId" TEXT;

CREATE INDEX IF NOT EXISTS "Section_roomId_idx" ON "Section"("roomId");
CREATE INDEX IF NOT EXISTS "ScheduleDay_roomId_idx" ON "ScheduleDay"("roomId");
CREATE INDEX IF NOT EXISTS "Session_roomId_date_idx" ON "Session"("roomId", "date");

DO $$ BEGIN
    ALTER TABLE "Section" ADD CONSTRAINT "Section_roomId_fkey"
        FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "ScheduleDay" ADD CONSTRAINT "ScheduleDay_roomId_fkey"
        FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "Session" ADD CONSTRAINT "Session_roomId_fkey"
        FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Backfill: every distinct room string becomes a catalog room so the
-- availability engine works on day one; the super admin curates the list.
-- The GROUP BY lower(code) matters: a plain NOT EXISTS only sees rooms already
-- in the table, not the other rows of this same INSERT, so two source strings
-- that differ only in case ("CS Lab 1" / "cs lab 1") would both be inserted and
-- the second would violate the case-insensitive unique index below.
INSERT INTO "Room" ("id", "code", "name", "isActive", "createdAt", "updatedAt")
SELECT 'rm-' || substr(md5(g.lc), 1, 24), g.code, g.code, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
    SELECT lower(v.code) AS lc, min(v.code) AS code
    FROM (
        SELECT DISTINCT btrim("room") AS code FROM "Section" WHERE "room" IS NOT NULL AND btrim("room") <> ''
        UNION
        SELECT DISTINCT btrim("room") FROM "ScheduleDay" WHERE "room" IS NOT NULL AND btrim("room") <> ''
        UNION
        SELECT DISTINCT btrim("room") FROM "Session" WHERE "room" IS NOT NULL AND btrim("room") <> ''
    ) AS v
    GROUP BY lower(v.code)
) AS g
WHERE NOT EXISTS (SELECT 1 FROM "Room" r WHERE lower(r."code") = g.lc);

-- Link existing rows by case-insensitive exact code match.
UPDATE "Section" s SET "roomId" = r.id
FROM "Room" r
WHERE s."roomId" IS NULL AND lower(btrim(s."room")) = lower(r."code");

UPDATE "ScheduleDay" sd SET "roomId" = r.id
FROM "Room" r
WHERE sd."roomId" IS NULL AND sd."room" IS NOT NULL AND lower(btrim(sd."room")) = lower(r."code");

UPDATE "Session" se SET "roomId" = r.id
FROM "Room" r
WHERE se."roomId" IS NULL AND se."room" IS NOT NULL AND lower(btrim(se."room")) = lower(r."code");
