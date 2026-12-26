-- Replaying the backfill only touches unassigned studies. Existing installations
-- can still insert studies via the compatibility trigger installed in 008.
DO $$
DECLARE
  patient RECORD;
  last_id TEXT;
BEGIN
  FOR patient IN SELECT id, "accountId" FROM "PatientProfile" LOOP
    last_id := '';
    LOOP
      WITH batch AS (
        SELECT id FROM "Study" WHERE "accountId"=patient."accountId"
          AND "profileId" IS NULL AND id > last_id ORDER BY id LIMIT 500
      ), assigned AS (
        UPDATE "Study" s SET "profileId"=patient.id FROM batch
        WHERE s.id=batch.id AND s."profileId" IS NULL RETURNING s.id
      ) SELECT max(id) INTO last_id FROM assigned;
      EXIT WHEN last_id IS NULL;
    END LOOP;
  END LOOP;
  IF EXISTS (SELECT 1 FROM "Study" s LEFT JOIN "PatientProfile" p
    ON (s."profileId",s."accountId")=(p.id,p."accountId") WHERE p.id IS NULL)
    THEN RAISE EXCEPTION 'Unassigned study'; END IF;
END $$;
ALTER TABLE "Study" ALTER COLUMN "profileId" SET NOT NULL;
