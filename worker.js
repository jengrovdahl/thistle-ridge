// Thistle Ridge Services: serves the app (public/) and stores its data in Cloudflare D1.
// The first device to open the app creates a private key. Every later request must carry it.
const CHUNK = 400000, MAX = 12e6;
let ready = false;
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const hash = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
async function schema(db) {
  if (ready) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS docs (k TEXT PRIMARY KEY, rev INTEGER NOT NULL, wid TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS chunks (wid TEXT, part INTEGER, data TEXT, PRIMARY KEY (wid, part))')
  ]);
  ready = true;
}
async function readDoc(db, k) {
  const { results } = await db.prepare('SELECT d.rev AS rev, c.data AS data FROM docs d JOIN chunks c ON c.wid=d.wid WHERE d.k=? ORDER BY c.part').bind(k).all();
  return results.length ? { rev: results[0].rev, data: JSON.parse(results.map(r => r.data).join('')) } : { rev: 0, data: null };
}
async function api(req, env, url) {
  const db = env.DB; await schema(db);
  const path = url.pathname, given = req.headers.get('X-Key') || '';
  const row = await db.prepare("SELECT v FROM meta WHERE k='key'").first();
  if (path === '/api/status') return J({ claimed: !!row, ok: !!row && !!given && (await hash(given)) === row.v });
  if (path === '/api/claim' && req.method === 'POST') {
    if (given.length < 24) return J({ error: 'bad key' }, 400);
    await db.prepare("INSERT OR IGNORE INTO meta (k,v) VALUES ('key',?)").bind(await hash(given)).run();
    const now = await db.prepare("SELECT v FROM meta WHERE k='key'").first();
    return now.v === await hash(given) ? J({ ok: true }) : J({ error: 'already claimed' }, 403);
  }
  if (!row || !given || (await hash(given)) !== row.v) return J({ error: 'no access' }, 401);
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
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await api(req, env, url); } catch (e) { console.error(e); return J({ error: 'server error' }, 500); }
  }
};
