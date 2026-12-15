// How Long Will My Light Last? API (Cloudflare Pages Functions + D1)
// Bindings: DB (D1 database), ADMIN_TOKEN (secret, for the approval queue)
//
//   GET  /api/catalog                 approved brands, models and rated modes
//   GET  /api/name                    a free display name to offer
//   POST /api/rider                   { name, secret } -> { name, code }   new rider; code is this device's posting key
//   POST /api/rider/login             { name, secret } -> { name, code }   same rider on another device
//   POST /api/rider/recover           { code } -> display name   (older generated recovery codes)
//   POST /api/results                 post a finished test
//   GET  /api/results?model=ID        approved results for one model
//   GET  /api/results/ID              one result with its readings
//   GET  /api/top?by=&kind=           tested lights ranked: by lumenhours | lumensperdollar | tests; kind all | head | tail
//   GET  /api/admin/pending           brands/models waiting for approval  (Bearer ADMIN_TOKEN)
//   POST /api/admin/approve           { type: 'brand'|'model', id }
//   POST /api/admin/reject            { type: 'brand'|'model'|'result', id }

const LEVELS = ['Eco', 'Low', 'Medium', 'High', 'Max', 'Boost'];
const TEMPS = ['<32', '32-50', '50-70', '70-85', '>85'];
const PLACES = ['indoors', 'outdoors'];
const AGES = ['new', '<1y', '1-2y', '2y+'];
const DEVICES = ['phone', 'tablet', 'computer'];
const CHECKS = [10, 60, 300, 900];
const MAX_MINUTES = 72 * 60;          // longest test accepted: 72 hours
const MAX_POSTS_PER_DAY = 20;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 .&'+\/()-]{1,59}$/;   // brand/model names typed under "Other"

const ADJ = ['Amber','Bright','Canal','Coastal','Copper','Dawn','Dusk','Ember','Gravel','Harbor','Lunar','Midnight',
  'Misty','Night','Polar','Quiet','Ridge','River','Silver','Solar','Starlit','Steady','Swift','Trail','Valley','Wild'];
const NOUN = ['Beam','Cadence','Comet','Crank','Falcon','Fox','Glow','Heron','Lantern','Lark','Owl','Pedal','Rider',
  'Rover','Spark','Spoke','Sprocket','Torch','Wheel','Wren'];

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const bad = (msg, status = 400) => json({ error: msg }, status);
const now = () => new Date().toISOString();

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// 16 characters of Crockford base32 (80 bits), shown as XXXX-XXXX-XXXX-XXXX
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = ''; for (const b of bytes) s += B32[b & 31];
  return s.match(/.{4}/g).join('-');
}
const normCode = c => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '')
  .replace(/O/g, '0').replace(/[IL]/g, '1');

async function riderFromCode(env, code) {
  const n = normCode(code);
  if (n.length !== 16) return null;
  const h = await sha256(n);
  return env.DB.prepare(`SELECT id, name FROM riders WHERE key_hash = ?1
    UNION SELECT r.id, r.name FROM rider_tokens t JOIN riders r ON r.id = t.rider_id WHERE t.key_hash = ?1 LIMIT 1`).bind(h).first();
}

// The rider's own secret code is stored only as a salted, slow PBKDF2 fingerprint.
const PBKDF2_ROUNDS = 20000;
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function secretHash(secret, saltHex) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ROUNDS }, key, 256));
}
function sameText(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
const RIDER_NAME_RE = new RegExp('^(' + ADJ.join('|') + ') (' + NOUN.join('|') + ') [1-9][0-9]{2,3}$');
const randomName = () => ADJ[Math.random() * ADJ.length | 0] + ' ' + NOUN[Math.random() * NOUN.length | 0] + ' ' +
  (100 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9900));
function checkSecret(s) {
  if (typeof s !== 'string' || s.length < 8) throw new Error('Your secret code needs at least 8 characters');
  if (s.length > 128) throw new Error('Your secret code can be up to 128 characters');
  return s;
}

function int(v, lo, hi) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error('out of range');
  return Math.round(n);
}
const pick = (v, list) => {
  if (v === null || v === undefined || v === '') return null;
  if (!list.includes(v)) throw new Error('bad choice');
  return v;
};

async function readBody(request) {
  const text = await request.text();
  if (text.length > 200000) throw new Error('too large');
  return JSON.parse(text || '{}');
}

// ---------- handlers ----------

async function catalog(env) {
  const [b, m, modes] = await Promise.all([
    env.DB.prepare('SELECT id, name FROM brands WHERE approved = 1 ORDER BY name').all(),
    env.DB.prepare('SELECT m.id, m.brand_id, m.name, m.msrp_cents, m.kind, m.photo_url, (SELECT COUNT(*) FROM results r WHERE r.model_id = m.id AND r.approved = 1) AS results FROM models m WHERE m.approved = 1 ORDER BY m.name').all(),
    env.DB.prepare('SELECT model_id, level, lumens, rated_minutes FROM model_modes').all(),
  ]);
  return json({ brands: b.results, models: m.results, modes: modes.results, levels: LEVELS });
}

async function suggestName(env) {
  for (let i = 0; i < 20; i++) {
    const name = randomName();
    if (!await env.DB.prepare('SELECT 1 FROM riders WHERE name = ?').bind(name).first()) return json({ name });
  }
  return bad('Could not find a free name, please try again', 503);
}

async function newRider(env, request) {
  const b = await readBody(request);
  const name = String(b.name || '');
  if (!RIDER_NAME_RE.test(name)) return bad('Please use a display name from the New name button');
  let secret; try { secret = checkSecret(b.secret); } catch (e) { return bad(e.message); }
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const code = newCode();
  try {
    await env.DB.prepare('INSERT INTO riders (name, key_hash, created_at, secret_salt, secret_hash) VALUES (?, ?, ?, ?, ?)')
      .bind(name, await sha256(normCode(code)), now(), salt, await secretHash(secret, salt)).run();
  } catch (e) { return bad('That name was just taken. Tap New name for another.', 409); }
  return json({ name, code });
}

// Sign in on another device: display name plus the rider's own secret code. Ten wrong tries an hour per name.
async function login(env, request) {
  const b = await readBody(request);
  const name = String(b.name || '').trim().replace(/\s+/g, ' ');
  const secret = String(b.secret || '');
  const hourAgo = new Date(Date.now() - 3600e3).toISOString();
  const fails = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_fails WHERE name = ? COLLATE NOCASE AND at > ?').bind(name, hourAgo).first();
  if (fails.n >= 10) return bad('Too many tries for this name. Please wait an hour.', 429);
  const r = await env.DB.prepare('SELECT id, name, secret_salt, secret_hash FROM riders WHERE name = ? COLLATE NOCASE').bind(name).first();
  if (!r || !r.secret_hash || !sameText(await secretHash(secret, r.secret_salt), r.secret_hash)) {
    await env.DB.prepare('INSERT INTO login_fails (name, at) VALUES (?, ?)').bind(name, now()).run();
    return bad('That name and secret code do not match', 403);
  }
  const code = newCode();
  await env.DB.prepare('INSERT INTO rider_tokens (rider_id, key_hash, created_at) VALUES (?, ?, ?)').bind(r.id, await sha256(normCode(code)), now()).run();
  return json({ name: r.name, code });
}

async function recover(env, request) {
  const body = await readBody(request);
  const r = await riderFromCode(env, body.code);
  return r ? json({ name: r.name }) : bad('That code does not match a rider', 404);
}

async function postResult(env, request) {
  let b;
  try { b = await readBody(request); } catch { return bad('Could not read the result'); }
  const rider = await riderFromCode(env, b.code);
  if (!rider) return bad('Your rider code was not recognized', 403);

  const today = new Date(Date.now() - 864e5).toISOString();
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM results WHERE rider_id = ? AND created_at > ?')
    .bind(rider.id, today).first();
  if (recent.n >= MAX_POSTS_PER_DAY) return bad('Daily posting limit reached', 429);

  try {
    // Light: an approved model by id, or a new brand/model typed under "Other" (held for approval)
    let modelId, approved = 1;
    if (b.model_id) {
      const m = await env.DB.prepare('SELECT m.id FROM models m JOIN brands br ON br.id = m.brand_id WHERE m.id = ? AND m.approved = 1 AND br.approved = 1')
        .bind(int(b.model_id, 1, 1e9)).first();
      if (!m) return bad('Unknown light model');
      modelId = m.id;
    } else {
      let brandId;
      if (b.brand_id) {
        const br = await env.DB.prepare('SELECT id FROM brands WHERE id = ? AND approved = 1').bind(int(b.brand_id, 1, 1e9)).first();
        if (!br) return bad('Unknown brand');
        brandId = br.id;
      } else {
        const bn = String(b.brand_other || '').trim().replace(/\s+/g, ' ');
        if (!NAME_RE.test(bn)) return bad('Brand name has characters that are not allowed');
        await env.DB.prepare('INSERT OR IGNORE INTO brands (name, approved) VALUES (?, 0)').bind(bn).run();
        brandId = (await env.DB.prepare('SELECT id FROM brands WHERE name = ?').bind(bn).first()).id;
      }
      const mn = String(b.model_other || '').trim().replace(/\s+/g, ' ');
      if (!NAME_RE.test(mn)) return bad('Model name has characters that are not allowed');
      await env.DB.prepare('INSERT OR IGNORE INTO models (brand_id, name, approved) VALUES (?, ?, 0)').bind(brandId, mn).run();
      const m = await env.DB.prepare('SELECT m.id, m.approved, br.approved AS ba FROM models m JOIN brands br ON br.id = m.brand_id WHERE m.brand_id = ? AND m.name = ?').bind(brandId, mn).first();
      modelId = m.id; approved = m.approved && m.ba ? 1 : 0;
    }

    // Setting
    const st = pick(b.setting_type, ['level', 'percent', 'lumens']);
    if (!st) return bad('Choose how the light was set');
    let sv;
    if (st === 'level') sv = pick(b.setting_value, LEVELS);
    else if (st === 'percent') sv = String(int(b.setting_value, 1, 100));
    else sv = String(int(b.setting_value, 1, 10000));
    if (!sv || sv === 'null') return bad('Enter the setting');

    // Test data: numbers only
    const status = pick(b.status, ['out', 'stopped']);
    if (!status) return bad('Missing test status');
    const check = int(b.check_seconds, 10, 900);
    if (!CHECKS.includes(check)) return bad('Unexpected check interval');
    const started = new Date(b.started_at);
    if (isNaN(started) || started > new Date(Date.now() + 864e5) || started < new Date('2026-01-01')) return bad('Bad start time');

    const rd = b.readings;
    if (!Array.isArray(rd) || rd.length < 2 || rd.length > 5000) return bad('Readings are missing');
    let prev = -1;
    const readings = rd.map(p => {
      if (!Array.isArray(p) || p.length !== 2) throw new Error('bad reading');
      const t = Number(p[0]), v = Number(p[1]);
      if (!Number.isFinite(t) || !Number.isFinite(v) || t < prev || t > MAX_MINUTES || v < 0 || v > 100) throw new Error('bad reading');
      prev = t;
      return [Math.round(t * 10) / 10, Math.round(v * 10) / 10];
    });
    const last = readings[readings.length - 1][0];
    const rmin = Number(b.runtime_min), rmax = b.runtime_max == null ? null : Number(b.runtime_max);
    if (!Number.isFinite(rmin) || rmin < 0 || rmin > last + 0.5) return bad('Runtime does not match the readings');
    if (status === 'out' && (!Number.isFinite(rmax) || rmax < rmin || rmax > last + 0.5)) return bad('Runtime does not match the readings');

    const res = await env.DB.prepare(`INSERT INTO results (rider_id, model_id, setting_type, setting_value, flashing,
        rated_lumens, est_lumens, temp_band, place, battery_age, price_cents, device, status, started_at, check_seconds,
        runtime_min, runtime_max, readings, approved, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
      rider.id, modelId, st, sv, b.flashing ? 1 : 0,
      int(b.rated_lumens, 1, 10000), int(b.est_lumens, 1, 10000),
      pick(b.temp_band, TEMPS), pick(b.place, PLACES), pick(b.battery_age, AGES),
      b.price == null || b.price === '' ? null : int(Number(b.price) * 100, 0, 200000),
      pick(b.device, DEVICES), status, started.toISOString(), check,
      Math.round(rmin * 10) / 10, rmax == null ? null : Math.round(rmax * 10) / 10,
      JSON.stringify(readings), approved, now()).run();

    return json({ id: res.meta.last_row_id, approved: !!approved, rider: rider.name });
  } catch (e) {
    return bad('Some details were not valid');
  }
}

const SUMMARY_COLS = `r.id, r.setting_type, r.setting_value, r.flashing, r.rated_lumens, r.est_lumens, r.temp_band, r.place,
  r.battery_age, r.price_cents, r.device, r.status, r.started_at, r.check_seconds, r.runtime_min, r.runtime_max, r.created_at,
  rd.name AS rider, m.name AS model, br.name AS brand`;

async function listResults(env, url) {
  const model = Number(url.searchParams.get('model'));
  if (!Number.isInteger(model) || model < 1) return bad('Choose a model');
  const r = await env.DB.prepare(`SELECT ${SUMMARY_COLS}, r.readings FROM results r JOIN riders rd ON rd.id = r.rider_id
     JOIN models m ON m.id = r.model_id JOIN brands br ON br.id = m.brand_id
     WHERE r.model_id = ? AND r.approved = 1 ORDER BY r.created_at DESC LIMIT 200`).bind(model).all();
  return json({ results: r.results.map(x => ({ ...x, readings: JSON.parse(x.readings) })) });
}

const KINDS = ['head', 'tail'];
const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

// Rank tested lights. Lumen-hours: rated lumens x hours the light ran, for steady tests that ran
// until the light went out (the middle of the window between the last "on" and first "off" check).
// Lumens per dollar: the brightest rated setting anyone tested, over the typical price
// (or, when the catalog has none, the median price riders paid).
async function topLights(env, url) {
  const by = url.searchParams.get('by') || 'lumenhours';
  const kind = url.searchParams.get('kind') || 'all';
  if (!['lumenhours', 'lumensperdollar', 'tests'].includes(by)) return bad('Unknown ranking');
  if (kind !== 'all' && !KINDS.includes(kind)) return bad('Unknown type');
  const r = await env.DB.prepare(`SELECT r.model_id, r.flashing, r.status, r.rated_lumens, r.est_lumens, r.price_cents, r.runtime_min, r.runtime_max,
      m.name AS model, m.kind, m.msrp_cents, m.photo_url, br.name AS brand
     FROM results r JOIN models m ON m.id = r.model_id JOIN brands br ON br.id = m.brand_id
     WHERE r.approved = 1 AND m.approved = 1 AND br.approved = 1 ${kind === 'all' ? '' : 'AND m.kind = ?'} LIMIT 20000`)
    .bind(...(kind === 'all' ? [] : [kind])).all();
  const g = new Map();
  for (const x of r.results) {
    let e = g.get(x.model_id);
    if (!e) g.set(x.model_id, e = { model_id: x.model_id, brand: x.brand, model: x.model, kind: x.kind, photo_url: x.photo_url, msrp_cents: x.msrp_cents, tests: 0, lh: [], lm: 0, paid: [] });
    e.tests++;
    const lm = x.rated_lumens || x.est_lumens;
    if (lm) e.lm = Math.max(e.lm, lm);
    if (x.price_cents) e.paid.push(x.price_cents);
    if (lm && !x.flashing && x.status === 'out' && x.runtime_max != null) e.lh.push(lm * (x.runtime_min + x.runtime_max) / 2 / 60);
  }
  let list = [...g.values()].map(e => {
    const price = e.msrp_cents || median(e.paid);
    const lh = median(e.lh);
    return { model_id: e.model_id, brand: e.brand, model: e.model, kind: e.kind, photo_url: e.photo_url, tests: e.tests,
      price_cents: price || null, lumens: e.lm || null,
      lumen_hours: lh == null ? null : Math.round(lh),
      lumens_per_dollar: e.lm && price ? Math.round(e.lm / (price / 100) * 10) / 10 : null };
  });
  const key = { lumenhours: 'lumen_hours', lumensperdollar: 'lumens_per_dollar', tests: 'tests' }[by];
  list = list.filter(x => x[key] != null).sort((a, b) => b[key] - a[key] || b.tests - a.tests).slice(0, 25);
  return json({ by, kind, lights: list });
}

async function oneResult(env, id) {
  const r = await env.DB.prepare(`SELECT ${SUMMARY_COLS}, r.readings FROM results r JOIN riders rd ON rd.id = r.rider_id
     JOIN models m ON m.id = r.model_id JOIN brands br ON br.id = m.brand_id WHERE r.id = ? AND r.approved = 1`).bind(id).first();
  return r ? json({ ...r, readings: JSON.parse(r.readings) }) : bad('Not found', 404);
}

async function admin(env, request, action) {
  const auth = request.headers.get('authorization') || '';
  if (!env.ADMIN_TOKEN || auth !== 'Bearer ' + env.ADMIN_TOKEN) return bad('Not allowed', 401);
  if (action === 'pending' && request.method === 'GET') {
    const brands = await env.DB.prepare('SELECT id, name FROM brands WHERE approved = 0').all();
    const models = await env.DB.prepare('SELECT m.id, m.name, br.name AS brand, br.approved AS brand_approved, (SELECT COUNT(*) FROM results r WHERE r.model_id = m.id) AS results FROM models m JOIN brands br ON br.id = m.brand_id WHERE m.approved = 0').all();
    return json({ brands: brands.results, models: models.results });
  }
  if (request.method !== 'POST') return bad('Not found', 404);
  const b = await readBody(request);
  const id = Number(b.id);
  if (!Number.isInteger(id)) return bad('Missing id');
  if (action === 'approve') {
    if (b.type === 'brand') await env.DB.prepare('UPDATE brands SET approved = 1 WHERE id = ?').bind(id).run();
    else if (b.type === 'model') await env.DB.prepare('UPDATE models SET approved = 1 WHERE id = ?').bind(id).run();
    else return bad('Unknown type');
    // Release results whose brand and model are now both approved
    await env.DB.prepare(`UPDATE results SET approved = 1 WHERE approved = 0 AND model_id IN
      (SELECT m.id FROM models m JOIN brands br ON br.id = m.brand_id WHERE m.approved = 1 AND br.approved = 1)`).run();
    return json({ ok: true });
  }
  if (action === 'reject') {
    const table = { brand: 'brands', model: 'models', result: 'results' }[b.type];
    if (!table) return bad('Unknown type');
    if (b.type === 'brand') await env.DB.prepare('DELETE FROM results WHERE model_id IN (SELECT id FROM models WHERE brand_id = ?)').bind(id).run();
    if (b.type === 'brand') await env.DB.prepare('DELETE FROM models WHERE brand_id = ?').bind(id).run();
    if (b.type === 'model') await env.DB.prepare('DELETE FROM results WHERE model_id = ?').bind(id).run();
    await env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id).run();
    return json({ ok: true });
  }
  return bad('Not found', 404);
}

export async function onRequest({ request, env, params }) {
  const url = new URL(request.url);
  const route = params.route || [];
  const [a, b] = route;
  try {
    if (a === 'catalog' && request.method === 'GET') return await catalog(env);
    if (a === 'name' && request.method === 'GET') return await suggestName(env);
    if (a === 'rider' && !b && request.method === 'POST') return await newRider(env, request);
    if (a === 'rider' && b === 'login' && request.method === 'POST') return await login(env, request);
    if (a === 'rider' && b === 'recover' && request.method === 'POST') return await recover(env, request);
    if (a === 'results' && !b && request.method === 'POST') return await postResult(env, request);
    if (a === 'results' && !b && request.method === 'GET') return await listResults(env, url);
    if (a === 'results' && b && request.method === 'GET') return await oneResult(env, Number(b));
    if (a === 'top' && request.method === 'GET') return await topLights(env, url);
    if (a === 'admin') return await admin(env, request, b);
    return bad('Not found', 404);
  } catch (e) {
    return bad('Server error', 500);
  }
}
