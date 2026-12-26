BEGIN;
CREATE UNIQUE INDEX "Study_id_profileId_accountId_key" ON "Study" ("id","profileId","accountId");
CREATE TABLE "CareEvent" (
  "id" TEXT PRIMARY KEY,
  "accountId" INTEGER NOT NULL,
  "profileId" TEXT NOT NULL,
  "physicianId" TEXT,
  "institutionId" TEXT,
  "regionId" TEXT,
  "specialty" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "date" DATE,
  "details" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("id","profileId","accountId"),
  FOREIGN KEY ("profileId","accountId") REFERENCES "PatientProfile"("id","accountId") ON DELETE CASCADE ON UPDATE RESTRICT,
  FOREIGN KEY ("physicianId","accountId") REFERENCES "Physician"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("institutionId","accountId") REFERENCES "Institution"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("regionId","accountId") REFERENCES "AnatomicalRegion"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "CareEvent_profileId_date_kind_id_idx" ON "CareEvent" ("profileId","date","kind","id");
CREATE TABLE "EventStudy" (
  "id" TEXT PRIMARY KEY,
  "accountId" INTEGER NOT NULL,
  "profileId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "studyId" TEXT NOT NULL,
  UNIQUE ("eventId","studyId"),
  FOREIGN KEY ("eventId","profileId","accountId") REFERENCES "CareEvent"("id","profileId","accountId") ON DELETE CASCADE ON UPDATE RESTRICT,
  FOREIGN KEY ("studyId","profileId","accountId") REFERENCES "Study"("id","profileId","accountId") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX "EventStudy_studyId_idx" ON "EventStudy" ("studyId");
COMMIT;
