BEGIN;
CREATE TABLE "PatientProfile" (
  "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "accountId" INTEGER NOT NULL UNIQUE REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  "identity" JSONB NOT NULL DEFAULT '{}',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("id","accountId")
);
CREATE TABLE "ClinicalEntry" (
  "id" TEXT PRIMARY KEY,
  "accountId" INTEGER NOT NULL,
  "profileId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "date" DATE,
  "source" TEXT NOT NULL,
  "data" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("profileId","accountId") REFERENCES "PatientProfile"("id","accountId") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX "ClinicalEntry_profileId_kind_date_idx" ON "ClinicalEntry"("profileId","kind","date");

-- Both schemas are deployed independently. Resolve compatibility writes in the
-- triggering table's schema, even if a client uses a different search_path.
CREATE FUNCTION create_primary_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('INSERT INTO %I."PatientProfile" ("accountId") VALUES ($1)', TG_TABLE_SCHEMA) USING NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER primary_profile AFTER INSERT ON "Account"
FOR EACH ROW EXECUTE FUNCTION create_primary_profile();

INSERT INTO "PatientProfile" ("accountId") SELECT id FROM "Account"
ON CONFLICT ("accountId") DO NOTHING;

ALTER TABLE "Study" ADD COLUMN "profileId" TEXT,
  ADD CONSTRAINT "Study_profileId_accountId_fkey" FOREIGN KEY ("profileId","accountId")
  REFERENCES "PatientProfile"("id","accountId") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE FUNCTION assign_primary_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('SELECT id FROM %I."PatientProfile" WHERE "accountId"=$1', TG_TABLE_SCHEMA)
    INTO STRICT NEW."profileId" USING NEW."accountId";
  RETURN NEW;
END $$;
CREATE TRIGGER study_primary_profile BEFORE INSERT ON "Study"
FOR EACH ROW WHEN (NEW."profileId" IS NULL) EXECUTE FUNCTION assign_primary_profile();
COMMIT;
