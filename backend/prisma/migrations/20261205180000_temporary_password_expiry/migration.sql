-- When a temporary password was handed out, so it can expire (super admin setting temporary_password_valid_hours).
-- A trigger keeps it right for every way a password is issued: it is stamped whenever a password is written with
-- "mustChangePassword" on, and cleared when that flag is turned off. Existing temporary passwords stay unstamped,
-- so nobody is locked out by this upgrade.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "temporaryPasswordIssuedAt" TIMESTAMP(3);

CREATE OR REPLACE FUNCTION polycheck_stamp_temporary_password() RETURNS trigger AS $$
BEGIN
  IF NEW."mustChangePassword" THEN
    IF TG_OP = 'INSERT'
      OR NEW."password" IS DISTINCT FROM OLD."password"
      OR NOT OLD."mustChangePassword" THEN
      NEW."temporaryPasswordIssuedAt" := CURRENT_TIMESTAMP;
    END IF;
  ELSE
    NEW."temporaryPasswordIssuedAt" := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "User_temporary_password_stamp" ON "User";
CREATE TRIGGER "User_temporary_password_stamp"
  BEFORE INSERT OR UPDATE OF "password", "mustChangePassword" ON "User"
  FOR EACH ROW EXECUTE FUNCTION polycheck_stamp_temporary_password();
