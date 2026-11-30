-- Self sign-up was removed. The owner chose to delete the saved requests (names, emails, student numbers and
-- the password hashes of requests still waiting). Accounts that were approved are ordinary users and stay.
DROP TABLE IF EXISTS "RegistrationRequest";
DROP TYPE IF EXISTS "RegistrationStatus";
DELETE FROM "InstitutionSetting" WHERE "key" = 'registration_enabled';
