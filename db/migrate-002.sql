-- Migration 002 for a database made from the first schema.sql: adds price, light type and photo columns.
-- Then run catalog-100.sql.
ALTER TABLE models ADD COLUMN msrp_cents INTEGER;
ALTER TABLE models ADD COLUMN kind TEXT;  -- 'head', 'tail' or 'set'
ALTER TABLE models ADD COLUMN photo_url TEXT;
UPDATE models SET kind = 'head' WHERE kind IS NULL;
