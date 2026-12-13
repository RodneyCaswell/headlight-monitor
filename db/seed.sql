-- Starter catalog. Add models and specs from each maker's own spec page.
-- Run once: npx wrangler d1 execute <db-name> --remote --file=db/seed.sql

INSERT OR IGNORE INTO brands (name) VALUES
 ('Blackburn'),('Bontrager'),('Cygolite'),('Exposure'),('Gaciron'),('Garmin'),
 ('Knog'),('Kryptonite'),('Lezyne'),('Light & Motion'),('Magicshine'),('NiteRider'),
 ('Olight'),('Outbound Lighting'),('Ravemen'),('Rockbros');

INSERT OR IGNORE INTO models (brand_id, name)
 SELECT id, 'HORI 1300S' FROM brands WHERE name = 'Magicshine';

-- Magicshine's published HORI 1300S specs (magicshine.com product page)
INSERT OR IGNORE INTO model_modes (model_id, level, lumens, rated_minutes)
 SELECT m.id, v.level, v.lumens, v.mins
 FROM models m JOIN brands b ON b.id = m.brand_id
 JOIN (SELECT 'Low' AS level, 200 AS lumens, 390 AS mins
       UNION ALL SELECT 'Medium', 400, 210
       UNION ALL SELECT 'High', 900, 150
       UNION ALL SELECT 'Boost', 1300, 120) v
 WHERE b.name = 'Magicshine' AND m.name = 'HORI 1300S';
