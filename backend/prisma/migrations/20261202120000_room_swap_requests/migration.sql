-- Two professors can exchange the rooms of two classes held at overlapping times. A swap is only a
-- request until the other professor accepts. Cancelling a class removes its requests with it.
CREATE TABLE IF NOT EXISTS "RoomSwapRequest" (
  "id" TEXT NOT NULL,
  "requesterId" TEXT NOT NULL,
  "targetTeacherId" TEXT NOT NULL,
  "requesterSessionId" TEXT NOT NULL,
  "targetSessionId" TEXT NOT NULL,
  "requesterRoomId" TEXT NOT NULL,
  "targetRoomId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "respondedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RoomSwapRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RoomSwapRequest_targetTeacherId_status_idx" ON "RoomSwapRequest" ("targetTeacherId", "status");
CREATE INDEX IF NOT EXISTS "RoomSwapRequest_requesterId_status_idx" ON "RoomSwapRequest" ("requesterId", "status");
CREATE INDEX IF NOT EXISTS "RoomSwapRequest_requesterSessionId_idx" ON "RoomSwapRequest" ("requesterSessionId");
CREATE INDEX IF NOT EXISTS "RoomSwapRequest_targetSessionId_idx" ON "RoomSwapRequest" ("targetSessionId");

DO $$ BEGIN
  ALTER TABLE "RoomSwapRequest" ADD CONSTRAINT "RoomSwapRequest_requesterId_fkey"
    FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RoomSwapRequest" ADD CONSTRAINT "RoomSwapRequest_targetTeacherId_fkey"
    FOREIGN KEY ("targetTeacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RoomSwapRequest" ADD CONSTRAINT "RoomSwapRequest_requesterSessionId_fkey"
    FOREIGN KEY ("requesterSessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RoomSwapRequest" ADD CONSTRAINT "RoomSwapRequest_targetSessionId_fkey"
    FOREIGN KEY ("targetSessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
