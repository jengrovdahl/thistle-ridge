// Thistle Ridge Services: stores the app's data in Cloudflare D1. The app itself is in docs/, served by GitHub Pages.
// Open by address, no sign-in, by the owner's choice.
const CHUNK = 400000, MAX = 12e6;
let ready = false;
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
async function schema(db) {
  if (ready) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS docs (k TEXT PRIMARY KEY, rev INTEGER NOT NULL, wid TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS chunks (wid TEXT, part INTEGER, data TEXT, PRIMARY KEY (wid, part))')
  ]);
  ready = true;
}
async function readDoc(db, k) {
  const { results } = await db.prepare('SELECT d.rev AS rev, c.data AS data FROM docs d JOIN chunks c ON c.wid=d.wid WHERE d.k=? ORDER BY c.part').bind(k).all();
  return results.length ? { rev: results[0].rev, data: JSON.parse(results.map(r => r.data).join('')) } : { rev: 0, data: null };
}
// Reads a receipt or invoice photo. The key is a Cloudflare secret named ANTHROPIC_API_KEY and never reaches the browser.
const CATS = 'Advertising; Building, Equipment & Tools; Car & Truck; Contract Labor; Cost of Goods Sold; Insurance; Interest; Meals & Entertainment; Membership & Dues; Office Supplies; Rent / Lease; Repairs & Maintenance; Subscriptions; Supplies; Taxes & Licenses; Utilities; Wages; Other';
const DAILY = 100;
const FOR = { thistle: 'a drywall and painting contractor', henhouse: 'a cottage food and homestead business' };
const PROMPT = (m, who) => `This is ${m === 'invoice' ? 'an invoice' : 'a receipt or expense document'} for ${FOR[who] || FOR.thistle}. Extract the following as JSON only, no other text: {"date":"YYYY-MM-DD, or empty if not found","vendor":"store or supplier name","amount":"total as a number, including tax","sales_tax":"total sales tax charged as a number (add up multiple tax lines); 0 if none or not shown","store_location":"city and state of the store if printed, else empty string","description":"brief description of what was bought","category":"best match from: ${who === 'henhouse' ? CATS.replace('Meals &', 'Livestock; Meals &') : CATS}"${m === 'invoice' ? ',"invoice_number":"invoice number or empty","due_date":"YYYY-MM-DD or empty"' : ''}}`;
async function scan(req, env, db) {
  const from = req.headers.get('Origin');
  if (from !== SITE && !(env.DEV_ORIGIN && from === env.DEV_ORIGIN)) return J({ error: 'Not allowed' }, 403);
  if (!env.ANTHROPIC_API_KEY) return J({ error: 'Scanning is not turned on yet' }, 503);
  const text = await req.text(); if (text.length > 8e6) return J({ error: 'That photo is too big' }, 413);
  let b; try { b = JSON.parse(text); } catch { return J({ error: 'Bad request' }, 400); }
  if (typeof b.image !== 'string' || !/^[A-Za-z0-9+/=]{100,}$/.test(b.image)) return J({ error: 'That is not a photo' }, 400);
  // A daily limit, so nobody can run up the bill.
  const day = 'scan_' + new Date().toISOString().slice(0, 10);
  await db.prepare('CREATE TABLE IF NOT EXISTS usage (k TEXT PRIMARY KEY, n INTEGER NOT NULL)').run();
  const u = await db.prepare('INSERT INTO usage (k,n) VALUES (?,1) ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n').bind(day).first();
  if (u.n > DAILY) return J({ error: 'The daily limit of ' + DAILY + ' scans was reached' }, 429);
  const r = await fetch((env.ANTHROPIC_URL || 'https://api.anthropic.com') + '/v1/messages', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 2000, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: ['image/png', 'image/webp', 'image/gif'].includes(b.type) ? b.type : 'image/jpeg', data: b.image } }, { type: 'text', text: PROMPT(b.mode, b.app) }] }] }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { console.error('scan', r.status, d.error && d.error.message); return J({ error: r.status === 401 ? 'The scanning key was not accepted' : /credit/i.test((d.error || {}).message || '') ? 'The Anthropic account is out of credit' : 'The scanner is busy. Try again in a minute' }, 502); }
  const t = (d.content || []).filter(x => x.type === 'text').map(x => x.text).join('\n'), a = t.indexOf('{'), z = t.lastIndexOf('}');
  try { return J({ result: JSON.parse(t.slice(a, z + 1)) }); } catch { return J({ error: 'Could not read that photo' }, 422); }
}
async function api(req, env, url) {
  const db = env.DB; await schema(db);
  const path = url.pathname;
  if (path === '/api/status') return J({ ok: true });
  if (path === '/api/scan') return req.method === 'POST' ? scan(req, env, db) : J({ ready: !!env.ANTHROPIC_API_KEY });
  if (path === '/api/revs') {
    const { results } = await db.prepare("SELECT k, rev FROM docs WHERE k NOT LIKE 'rcpt%'").all();
    return J(Object.fromEntries(results.map(r => [r.k, r.rev])));
  }
  if (path === '/api/doc') {
    const k = url.searchParams.get('k') || '';
    if (!/^[a-z0-9_]{1,80}$/i.test(k)) return J({ error: 'bad name' }, 400);
    if (req.method === 'GET') return J(await readDoc(db, k));
    if (req.method === 'PUT') {
      const text = await req.text(); if (text.length > MAX) return J({ error: 'too big' }, 413);
      let body; try { body = JSON.parse(text); } catch { return J({ error: 'bad json' }, 400); }
      if (body.data === undefined) return J({ error: 'no data' }, 400);
      const base = body.base | 0, s = JSON.stringify(body.data), wid = crypto.randomUUID(), parts = [];
      for (let i = 0; i < s.length; i += CHUNK) parts.push(s.slice(i, i + CHUNK));
      const ins = db.prepare('INSERT INTO chunks (wid,part,data) VALUES (?,?,?)');
      for (let i = 0; i < parts.length; i++) await ins.bind(wid, i, parts[i]).run();
      const old = await db.prepare('SELECT wid FROM docs WHERE k=?').bind(k).first();
      // Only saves if nobody else saved since this device last looked.
      const r = base === 0
        ? await db.prepare('INSERT OR IGNORE INTO docs (k,rev,wid) VALUES (?,1,?)').bind(k, wid).run()
        : await db.prepare('UPDATE docs SET rev=rev+1, wid=? WHERE k=? AND rev=?').bind(wid, k, base).run();
      if (!r.meta.changes) { await db.prepare('DELETE FROM chunks WHERE wid=?').bind(wid).run(); return J(await readDoc(db, k), 409); }
      if (old) await db.prepare('DELETE FROM chunks WHERE wid=?').bind(old.wid).run();
      return J({ rev: base + 1 });
    }
  }
  return J({ error: 'not found' }, 404);
}
const SITE = 'https://jengrovdahl.github.io', APP = SITE + '/thistle-ridge/';
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return Response.redirect(APP, 302);
    const from = req.headers.get('Origin'), ok = from === SITE || (env.DEV_ORIGIN && from === env.DEV_ORIGIN);
    const cors = ok ? { 'Access-Control-Allow-Origin': from, 'Access-Control-Allow-Methods': 'GET, PUT, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let r; try { r = await api(req, env, url); } catch (e) { console.error(e); r = J({ error: 'server error' }, 500); }
    for (const k in cors) r.headers.set(k, cors[k]);
    return r;
  }
};
