-- Class Monitoring Form and monthly Faculty Attendance Monitoring Form. Only adds optional columns.
-- The name as it is printed on forms, for example "Prof. Juan A. Dela Cruz, CPA".
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "printedName" TEXT;

-- The section's usual online meeting, used by its online classes.
ALTER TABLE "Section" ADD COLUMN IF NOT EXISTS "onlinePlatform" TEXT;
ALTER TABLE "Section" ADD COLUMN IF NOT EXISTS "meetingLink" TEXT;

-- What the professor wrote about one class. None of it is attendance data.
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "onlinePlatform" TEXT;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "meetingLink" TEXT;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "activities" TEXT;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "teachingStrategy" TEXT;
