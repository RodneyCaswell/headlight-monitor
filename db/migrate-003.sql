-- Migration 003: no more 'set' type. Each boxed set now has a (Head) and a (Tail) entry in catalog-100.sql.
-- Run catalog-100.sql first, then this.
DELETE FROM models WHERE kind = 'set' AND id NOT IN (SELECT model_id FROM results);
