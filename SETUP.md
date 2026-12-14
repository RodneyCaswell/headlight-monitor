# How Long Will My Light Last? · Cloudflare setup

The test page works on any static host. Posting to the rankings and the results page need
Cloudflare Pages with a D1 database, because they use the code in `functions/api/`.

## 1. Create the Pages project
1. Cloudflare dashboard > Workers & Pages > Create > Pages > Connect to Git.
2. Pick this repository. Framework preset: None. Build command: leave empty. Output directory: `/`.
3. Deploy. The site appears at `<project>.pages.dev`.

## 2. Create the database
1. Workers & Pages > D1 > Create database. Name it `lights`.
2. Open its Console tab and paste in `db/schema.sql`, then `db/seed.sql`, running each.

## 3. Connect the database and admin key to the site
Pages project > Settings > Bindings (Functions):
- Add a D1 binding: variable name `DB`, database `lights`.

Pages project > Settings > Variables and Secrets:
- Add a secret `ADMIN_TOKEN` with a long random value. Keep it private: it approves and removes entries.

Redeploy (Deployments > Retry deployment) so the bindings take effect.

## 4. Custom domain
Pages project > Custom domains > Set up a domain > `howlongwillmylightlast.com`.

## 5. Approving new brands and models
Brands and models typed under "Other" wait for approval. With your ADMIN_TOKEN:

```
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://howlongwillmylightlast.com/api/admin/pending
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \
     -d '{"type":"model","id":12}' https://howlongwillmylightlast.com/api/admin/approve
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \
     -d '{"type":"result","id":34}' https://howlongwillmylightlast.com/api/admin/reject
```

## Adding specs for a model
In the D1 console:

```sql
INSERT INTO models (brand_id, name) SELECT id, 'Lumina Micro 900' FROM brands WHERE name = 'NiteRider';
INSERT INTO model_modes (model_id, level, lumens, rated_minutes)
  SELECT id, 'Low', 200, 330 FROM models WHERE name = 'Lumina Micro 900';
```

(The numbers above show the format only. Use the maker's published specs.)

## Catalog update (December 2026)

- New database: run `db/schema.sql`, `db/seed.sql`, then `db/catalog-100.sql`.
- Database made before this update: run `db/migrate-002.sql` once, then `db/catalog-100.sql`, then `db/migrate-003.sql`.

`models` now has `msrp_cents` (typical price), `kind` (`head` or `tail`) and `photo_url`.
Photos show only when `photo_url` is a path on this site, such as `/photos/garmin-varia-rtl515.jpg`,
so pages never load images from another company's server.
