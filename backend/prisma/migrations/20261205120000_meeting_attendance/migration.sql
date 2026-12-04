-- Meeting attendance from Google Meet and Microsoft Teams: a report beside an online class, never a mark.
CREATE TABLE IF NOT EXISTS "MeetingAttendanceReport" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "fileName" TEXT,
    "meetingTitle" TEXT,
    "meetingStart" TIMESTAMP(3),
    "meetingEnd" TIMESTAMP(3),
    "participants" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MeetingAttendanceReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "MeetingAttendanceReport_sessionId_createdAt_idx" ON "MeetingAttendanceReport"("sessionId", "createdAt");

CREATE TABLE IF NOT EXISTS "MeetingConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "accountEmail" TEXT,
    "refreshToken" TEXT NOT NULL,
    "scope" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MeetingConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "MeetingConnection_userId_provider_key" ON "MeetingConnection"("userId", "provider");

DO $$ BEGIN
  ALTER TABLE "MeetingAttendanceReport" ADD CONSTRAINT "MeetingAttendanceReport_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MeetingConnection" ADD CONSTRAINT "MeetingConnection_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
