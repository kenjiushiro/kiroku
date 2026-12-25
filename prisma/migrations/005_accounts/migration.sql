BEGIN;
-- Reserve the original catalog even when Google approval has not happened yet.
CREATE TABLE "Account" ("id" SERIAL PRIMARY KEY);
INSERT INTO "Account" DEFAULT VALUES;
ALTER TABLE "Owner" DROP CONSTRAINT "Owner_id_check",
  ADD CONSTRAINT "Owner_id_fkey" FOREIGN KEY ("id") REFERENCES "Account"("id") ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Owner_subject_key" ON "Owner" ("subject");
CREATE UNIQUE INDEX "Owner_email_key" ON "Owner" ("email");
ALTER TABLE "Institution" ADD COLUMN "accountId" INTEGER NOT NULL DEFAULT 1
  REFERENCES "Account"("id") ON UPDATE CASCADE;
ALTER TABLE "Institution" ALTER COLUMN "accountId" DROP DEFAULT;
CREATE UNIQUE INDEX "Institution_accountId_name_key" ON "Institution"("accountId","name");
DROP INDEX "Institution_name_key";
CREATE UNIQUE INDEX "Institution_id_accountId_key" ON "Institution"("id","accountId");
ALTER TABLE "Physician" ADD COLUMN "accountId" INTEGER NOT NULL DEFAULT 1
  REFERENCES "Account"("id") ON UPDATE CASCADE;
ALTER TABLE "Physician" ALTER COLUMN "accountId" DROP DEFAULT;
CREATE UNIQUE INDEX "Physician_accountId_name_key" ON "Physician"("accountId","name");
DROP INDEX "Physician_name_key";
CREATE UNIQUE INDEX "Physician_id_accountId_key" ON "Physician"("id","accountId");
ALTER TABLE "AnatomicalRegion" ADD COLUMN "accountId" INTEGER NOT NULL DEFAULT 1
  REFERENCES "Account"("id") ON UPDATE CASCADE;
ALTER TABLE "AnatomicalRegion" ALTER COLUMN "accountId" DROP DEFAULT;
CREATE UNIQUE INDEX "AnatomicalRegion_accountId_name_key" ON "AnatomicalRegion"("accountId","name");
DROP INDEX "AnatomicalRegion_name_key";
CREATE UNIQUE INDEX "AnatomicalRegion_id_accountId_key" ON "AnatomicalRegion"("id","accountId");
ALTER TABLE "Study" ADD COLUMN "accountId" INTEGER NOT NULL DEFAULT 1
  REFERENCES "Account"("id") ON UPDATE CASCADE;
ALTER TABLE "Study" ALTER COLUMN "accountId" DROP DEFAULT;
CREATE UNIQUE INDEX "Study_accountId_dicomUid_key" ON "Study"("accountId","dicomUid");
DROP INDEX "Study_dicomUid_key";
CREATE UNIQUE INDEX "Study_id_accountId_key" ON "Study"("id","accountId");
ALTER TABLE "Attachment" ADD COLUMN "accountId" INTEGER NOT NULL DEFAULT 1
  REFERENCES "Account"("id") ON UPDATE CASCADE;
ALTER TABLE "Attachment" ALTER COLUMN "accountId" DROP DEFAULT;
CREATE UNIQUE INDEX "Attachment_accountId_sha256_key" ON "Attachment"("accountId","sha256");
DROP INDEX "Attachment_sha256_key";
ALTER TABLE "Series" ADD COLUMN "accountId" INTEGER NOT NULL DEFAULT 1
  REFERENCES "Account"("id") ON UPDATE CASCADE;
ALTER TABLE "Series" ALTER COLUMN "accountId" DROP DEFAULT;
CREATE UNIQUE INDEX "Series_accountId_uid_key" ON "Series"("accountId","uid");
DROP INDEX "Series_uid_key";
CREATE UNIQUE INDEX "Series_id_accountId_key" ON "Series"("id","accountId");
ALTER TABLE "DicomInstance" ADD COLUMN "accountId" INTEGER NOT NULL DEFAULT 1
  REFERENCES "Account"("id") ON UPDATE CASCADE;
ALTER TABLE "DicomInstance" ALTER COLUMN "accountId" DROP DEFAULT;
CREATE UNIQUE INDEX "DicomInstance_accountId_uid_key" ON "DicomInstance"("accountId","uid");
DROP INDEX "DicomInstance_uid_key";
CREATE UNIQUE INDEX "DicomInstance_accountId_sha256_key" ON "DicomInstance"("accountId","sha256");
DROP INDEX "DicomInstance_sha256_key";
ALTER TABLE "ShareGrant" ADD COLUMN "accountId" INTEGER NOT NULL DEFAULT 1
  REFERENCES "Account"("id") ON UPDATE CASCADE;
ALTER TABLE "ShareGrant" ALTER COLUMN "accountId" DROP DEFAULT;
ALTER TABLE "Study" DROP CONSTRAINT "Study_physicianId_fkey",
  ADD CONSTRAINT "Study_physicianId_accountId_fkey" FOREIGN KEY ("physicianId","accountId")
  REFERENCES "Physician"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Study" DROP CONSTRAINT "Study_institutionId_fkey",
  ADD CONSTRAINT "Study_institutionId_accountId_fkey" FOREIGN KEY ("institutionId","accountId")
  REFERENCES "Institution"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Study" DROP CONSTRAINT "Study_regionId_fkey",
  ADD CONSTRAINT "Study_regionId_accountId_fkey" FOREIGN KEY ("regionId","accountId")
  REFERENCES "AnatomicalRegion"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Series" DROP CONSTRAINT "Series_studyId_fkey",
  ADD CONSTRAINT "Series_studyId_accountId_fkey" FOREIGN KEY ("studyId","accountId")
  REFERENCES "Study"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Attachment" DROP CONSTRAINT "Attachment_studyId_fkey",
  ADD CONSTRAINT "Attachment_studyId_accountId_fkey" FOREIGN KEY ("studyId","accountId")
  REFERENCES "Study"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "DicomInstance" DROP CONSTRAINT "DicomInstance_seriesId_fkey",
  ADD CONSTRAINT "DicomInstance_seriesId_accountId_fkey" FOREIGN KEY ("seriesId","accountId")
  REFERENCES "Series"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;
DROP INDEX "Study_date_id_idx";
CREATE INDEX "Study_accountId_date_id_idx" ON "Study" ("accountId","date","id");
COMMIT;
