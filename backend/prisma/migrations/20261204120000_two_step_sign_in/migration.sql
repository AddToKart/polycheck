-- Two-step sign-in (authenticator app + backup codes, email code as a fallback) for staff accounts.
-- Super administrators must enroll; professors may, and the institution can require it for them.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "mfaEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "UserMfa" (
  "userId" TEXT NOT NULL,
  "secret" TEXT,
  "pendingSecret" TEXT,
  "pendingCreatedAt" TIMESTAMP(3),
  "enabledAt" TIMESTAMP(3),
  "lastUsedStep" INTEGER,
  "backupCodeHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "version" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "UserMfa_pkey" PRIMARY KEY ("userId")
);

DO $$ BEGIN
  ALTER TABLE "UserMfa" ADD CONSTRAINT "UserMfa_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

INSERT INTO "InstitutionSetting" ("key", "value", "updatedBy", "updatedAt")
VALUES ('mfa_required_professors', 'false', 'system', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
