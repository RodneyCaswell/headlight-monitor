-- Starter catalog. Add models and specs from each maker's own spec page.
-- Run once: npx wrangler d1 execute <db-name> --remote --file=db/seed.sql

INSERT OR IGNORE INTO brands (name) VALUES
 ('Blackburn'),('Bontrager'),('Cygolite'),('Exposure'),('Gaciron'),('Garmin'),
 ('Knog'),('Kryptonite'),('Lezyne'),('Light & Motion'),('Magicshine'),('Nitecore'),('NiteRider'),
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

-- Light & Motion Urban 1000 (published specs: High 1000 lm 1.5 h, Medium 500 lm 3 h, Low 250 lm 6 h)
INSERT OR IGNORE INTO models (brand_id, name)
 SELECT id, 'Urban 1000' FROM brands WHERE name = 'Light & Motion';
INSERT OR IGNORE INTO model_modes (model_id, level, lumens, rated_minutes)
 SELECT m.id, v.level, v.lumens, v.mins
 FROM models m JOIN brands b ON b.id = m.brand_id
 JOIN (SELECT 'Low' AS level, 250 AS lumens, 360 AS mins
       UNION ALL SELECT 'Medium', 500, 180
       UNION ALL SELECT 'High', 1000, 90) v
 WHERE b.name = 'Light & Motion' AND m.name = 'Urban 1000';

-- Nitecore NU20 Classic headlamp (Turbo 360 lm 2 h, High 200 lm 5 h, Mid 38 lm 7 h, Ultralow 1 lm 97 h)
-- Turbo is stored as Max and Ultralow as Low
INSERT OR IGNORE INTO models (brand_id, name)
 SELECT id, 'NU20 Classic' FROM brands WHERE name = 'Nitecore';
INSERT OR IGNORE INTO model_modes (model_id, level, lumens, rated_minutes)
 SELECT m.id, v.level, v.lumens, v.mins
 FROM models m JOIN brands b ON b.id = m.brand_id
 JOIN (SELECT 'Low' AS level, 1 AS lumens, 5820 AS mins
       UNION ALL SELECT 'Medium', 38, 420
       UNION ALL SELECT 'High', 200, 300
       UNION ALL SELECT 'Max', 360, 120) v
 WHERE b.name = 'Nitecore' AND m.name = 'NU20 Classic';
