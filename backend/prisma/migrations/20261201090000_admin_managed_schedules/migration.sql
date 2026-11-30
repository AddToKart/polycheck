-- The office uploads class schedules. A professor may then teach one subject to two courses that
-- use the same section name (BSIT 4-1 and BSCS 4-1), so the course is part of what makes a class
-- unique. The schedule switch starts off: nothing changes until the administrator turns it on.
DROP INDEX IF EXISTS "Section_subjectId_section_semester_teacherId_key";

CREATE UNIQUE INDEX IF NOT EXISTS "Section_subjectId_section_semester_teacherId_course_key"
  ON "Section" ("subjectId", "section", "semester", "teacherId", "course");

-- The database treats every blank course as different, so sections without one need their own
-- rule to stay unique. Prisma cannot describe a partial index, so it is only here.
CREATE UNIQUE INDEX IF NOT EXISTS "Section_subjectId_section_semester_teacherId_no_course_key"
  ON "Section" ("subjectId", "section", "semester", "teacherId")
  WHERE "course" IS NULL;

INSERT INTO "InstitutionSetting" ("key", "value", "updatedBy", "updatedAt")
VALUES ('admin_managed_schedules', 'false', 'system', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
