-- Importing a professor's own attendance sheet. Additive only: nothing existing is rewritten.
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "importId" TEXT;
ALTER TABLE "AttendanceRecord" ADD COLUMN IF NOT EXISTS "importId" TEXT;

CREATE TABLE IF NOT EXISTS "AttendanceImport" (
  "id" TEXT NOT NULL,
  "sectionId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "fileSha256" TEXT,
  "source" TEXT NOT NULL,
  "aiModel" TEXT,
  "createdRecords" INTEGER NOT NULL DEFAULT 0,
  "updatedRecords" INTEGER NOT NULL DEFAULT 0,
  "createdSessions" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "undoneAt" TIMESTAMP(3),
  "undoneById" TEXT,
  CONSTRAINT "AttendanceImport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AttendanceImport_sectionId_fkey" FOREIGN KEY ("sectionId")
    REFERENCES "Section"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AttendanceImport_sectionId_createdAt_idx"
  ON "AttendanceImport"("sectionId", "createdAt");

CREATE TABLE IF NOT EXISTS "AttendanceImportChange" (
  "id" TEXT NOT NULL,
  "importId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "recordId" TEXT,
  "studentId" TEXT,
  "previousStatus" TEXT,
  "newStatus" TEXT,
  "previousManuallySet" BOOLEAN,
  "previousImportId" TEXT,
  CONSTRAINT "AttendanceImportChange_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AttendanceImportChange_importId_fkey" FOREIGN KEY ("importId")
    REFERENCES "AttendanceImport"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AttendanceImportChange_importId_idx" ON "AttendanceImportChange"("importId");

-- AI reading of scanned or photographed sheets stays off until an administrator turns it on.
INSERT INTO "InstitutionSetting" ("key", "value", "updatedBy", "updatedAt")
VALUES ('ai_sheet_reading_enabled', 'false', 'system', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
