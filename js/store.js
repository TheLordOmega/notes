// Local-first store. Every write lands in memory and IndexedDB first, then an outbox sends it to the
// signed-in person's private database, which pushes it to their other devices. Reads work the other way round.
import { uid, blobToB64, b64ToBytes, bytesToB64 } from './util.js';
import { cloud, config, libraryOf } from './cloud.js';

export const DEVICE = (() => { try { return localStorage.fsDevice ||= uid(5); } catch { return uid(5); } })();
const subs = new Set();
export const onChange = f => (subs.add(f), () => subs.delete(f));
let pend = new Set(), tick = 0;
function emit(what) { pend.add(what); if (!tick) tick = setTimeout(() => { tick = 0; const p = pend; pend = new Set(); subs.forEach(f => f(p)); }, 16); }

export const notes = new Map(), folders = new Map(), search = new Map(), files = new Map();
export const prefs = {};
const TOP = { notes, folders, search, files };
export const sync = { state: 'connecting', pending: 0, error: '' };
const setSync = s => { if (sync.state !== s) { sync.state = s; emit('sync'); } };

/* ---------- IndexedDB, with an in-memory stand-in when the browser refuses it ---------- */
let idb = null; const mem = { docs: new Map(), outbox: new Map(), blobs: new Map() };
const prom = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function openIdb(name) {
  try {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => ['docs', 'outbox', 'blobs'].forEach(s => r.result.createObjectStore(s));
    idb = await Promise.race([prom(r), new Promise((_, no) => setTimeout(no, 4000))]);
  } catch { idb = null; }
}
const os = (s, m = 'readonly') => idb.transaction(s, m).objectStore(s);
const local = {
  get: async (s, k) => idb ? prom(os(s).get(k)) : mem[s].get(k),
  put: (s, k, v) => idb ? prom(os(s, 'readwrite').put(v, k)).catch(e => { console.warn('local save', e); mem[s].set(k, v); }) : Promise.resolve(mem[s].set(k, v)),
  del: (s, k) => idb ? prom(os(s, 'readwrite').delete(k)).catch(() => {}) : Promise.resolve(mem[s].delete(k)),
  async range(s, prefix) {
    if (!idb) return [...mem[s]].filter(([k]) => k.startsWith(prefix));
    const r = IDBKeyRange.bound(prefix, prefix + '\uffff'), o = os(s);
    const [k, v] = await Promise.all([prom(o.getAllKeys(r)), prom(o.getAll(r))]); return k.map((x, i) => [x, v[i]]);
  },
};

/* ---------- lock: one passcode, AES-GCM on everything inside a locked note ---------- */
export const vault = {
  key: null,
  async derive(pass, salt) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  },
  async setup(pass) { const salt = crypto.getRandomValues(new Uint8Array(16)); this.key = await this.derive(pass, salt); setPref({ vault: { salt: bytesToB64(salt), check: await this.seal({ ok: 1 }) } }); },
  async unlock(pass) { try { const k = await this.derive(pass, b64ToBytes(prefs.vault.salt)); await this.open(prefs.vault.check, k); this.key = k; return true; } catch { return false; } },
  async seal(obj) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, new TextEncoder().encode(JSON.stringify(obj)))); const u = new Uint8Array(12 + ct.length); u.set(iv); u.set(ct, 12); return bytesToB64(u); },
  async open(s, key = this.key) { const u = b64ToBytes(s); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, key, u.subarray(12)))); },
};
const noteOf = rel => { const p = rel.split('/'); return p[0] === 'notes' && p.length > 2 ? p[1] : null; };
async function sealed(rel, data) { const n = noteOf(rel); return n && notes.get(n)?.locked && vault.key ? { enc: await vault.seal(data), _d: data._d, _r: data._r } : data; }
async function unsealed(d) { return d?.enc ? { ...(await vault.open(d.enc)), _d: d._d, _r: d._r } : d; }

/* ---------- writes ---------- */
const outbox = new Map(); // rel -> data | null (null = delete)
const flying = new Set(), mine = new Map(); let lastR = 0; // mine: the newest stamp this tab wrote to each path, so its own echoes are ignored
const stamp = () => lastR = Math.max(Date.now(), lastR + 1);
const mapFor = rel => { const [c, id, x] = rel.split('/'); return !x && TOP[c] ? [TOP[c], id] : null; };
function apply(rel, data) {
  const m = mapFor(rel);
  if (m) { data ? m[0].set(m[1], { id: m[1], ...data }) : m[0].delete(m[1]); emit(rel.split('/')[0]); }
  if (rel === 'prefs/main' && data) { Object.assign(prefs, data); emit('prefs'); }
}
export async function put(rel, data) {
  data = JSON.parse(JSON.stringify({ ...data, _d: DEVICE, _r: stamp() })); delete data.id; // the round trip drops undefined fields, which the database refuses
  mine.set(rel, data._r); apply(rel, data); outbox.set(rel, data); note();
  const s = await sealed(rel, data);
  if (outbox.get(rel) !== data) return;
  await Promise.all([local.put('docs', rel, s), local.put('outbox', rel, s)]);
  schedule();
}
export async function del(rel) { apply(rel, null); outbox.set(rel, null); note(); await Promise.all([local.del('docs', rel), local.put('outbox', rel, null)]); schedule(); }
export const patchNote = (id, p, touch = true) => { const n = notes.get(id); if (n) return put('notes/' + id, { ...n, ...p, ...(touch ? { updated: Date.now() } : {}) }); };
export const setPref = p => put('prefs/main', { ...prefs, ...p });
const note = () => { sync.pending = outbox.size; emit('sync'); };

let db = null, assets = null, base = '', timer = 0, wait = 500;
const ref = rel => db.doc(base + '/' + rel);
const schedule = (ms = 500) => { if (!timer) timer = setTimeout(() => { timer = 0; flush(); }, ms); };
export async function flush() {
  if (!db) return;
  const jobs = [...outbox].filter(([rel]) => !flying.has(rel)).slice(0, db.batch || 4);
  if (!jobs.length) { if (!outbox.size && db.fresh !== false) setSync('synced'); return; }
  setSync('saving');
  await Promise.all(jobs.map(async ([rel, data]) => {
    flying.add(rel);
    try {
      data === null ? await ref(rel).delete() : await ref(rel).set(await sealed(rel, data));
      if (outbox.get(rel) === data) { outbox.delete(rel); await local.del('outbox', rel); }
      wait = 500; sync.error = '';
    } catch (e) {
      const c = e?.code;
      if (c === 'quota_exceeded') { sync.error = 'Your notes storage is full. Delete some recordings or old notes to keep syncing.'; wait = 60000; setSync('full'); }
      else if (c === 'invalid_argument') { console.error('rejected', rel, e.message); sync.error = 'One change is too large to sync. It is kept on this device.'; outbox.delete(rel); setSync('error'); emit('sync'); }
      else if (c === 'auth') { wait = 60000; refused(); }
      else { wait = Math.min(wait * 2, 30000); setSync('offline'); }
    } finally { flying.delete(rel); }
  }));
  note(); if (outbox.size) schedule(wait); else if (!sync.error) setSync('synced');
}
const refused = () => { sync.error = 'GitHub did not accept this device\u2019s key. Set up sync again below. Your changes are kept here until then.'; setSync('error'); };
addEventListener('online', () => { wait = 500; schedule(0); });
addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('beforeunload', () => flush());

/* ---------- subscriptions ---------- */
/** Mirror one collection. cb(rel, data|null, remote) runs for each doc, first from this device, then from the network. */
async function watch(coll, cb, sure) {
  let dead = false, un = null; const seen = new Map();
  const give = async (rel, raw, remote) => { let d = raw; try { d = await unsealed(raw); } catch { return; } if (!dead) cb(rel, d, remote); };
  for (const [k, v] of await local.range('docs', coll + '/')) {
    if (k.split('/').length !== coll.split('/').length + 1) continue;
    seen.set(k, v._r); await give(k, v, false);
  }
  const attach = () => {
    if (dead || un) return;
    un = db.collection(base + '/' + coll).onSnapshot(async snap => {
      for (const ch of snap.docChanges()) {
        const rel = coll + '/' + ch.doc.id;
        if (outbox.has(rel)) { if (ch.type !== 'removed' && ch.doc.data()._d !== DEVICE && outbox.get(rel)) give(rel, ch.doc.data(), 'conflict'); continue; }
        if (ch.type === 'removed') { if (snap.metadata.fromCache) continue; seen.delete(rel); await local.del('docs', rel); give(rel, null, true); continue; }
        const d = ch.doc.data(); if ((mine.get(rel) || 0) >= (d._r || 0) && d._r) { seen.set(rel, d._r); continue; }
        if (seen.has(rel) && (d._r || 0) <= seen.get(rel)) continue;
        seen.set(rel, d._r || 0); await local.put('docs', rel, d); give(rel, d, true);
      }
      if (!snap.metadata.fromCache) { // definitive: anything we hold that the server no longer has was deleted elsewhere
        const live = new Set(snap.docs.map(d => coll + '/' + d.id));
        for (const k of [...seen.keys()]) if (!live.has(k) && !outbox.has(k) && !flying.has(k)) { seen.delete(k); await local.del('docs', k); give(k, null, true); }
        sure?.(); if (coll === 'notes') { ready.remote = true; emit('ready'); }
      }
    }, e => { console.warn('subscription ended', coll, e.code); un = null; if (e.code === 'unavailable') setTimeout(() => db && attach(), 5000); else setSync('offline'); });
  };
  if (db) attach(); else attachers.add(attach);
  return () => { dead = true; attachers.delete(attach); un?.(); };
}
const attachers = new Set();
export const ready = { local: false, remote: false };
/** Everything inside one note: pages, ink, body, audio, versions. */
export const watchNote = (id, coll, cb, sure) => watch(`notes/${id}/${coll}`, (rel, d, how) => cb(rel.split('/').pop(), d, how), sure);
export async function readNote(id, coll) {
  const out = new Map();
  for (const [k, v] of await local.range('docs', `notes/${id}/${coll}/`)) out.set(k.split('/').pop(), await unsealed(v).catch(() => null));
  if (db) try { const s = await db.collection(`${base}/notes/${id}/${coll}`).get(); for (const d of s.docs) { const rel = `notes/${id}/${coll}/${d.id}`; if (outbox.has(rel)) continue; const v = await unsealed(d.data()).catch(() => null); if (v && (v._r || 0) >= (out.get(d.id)?._r || 0)) out.set(d.id, v); } } catch { /* offline: the local copy stands */ }
  return out;
}

/* ---------- attachments (PDF, images) ---------- */
export const blobs = {
  async add(blob, name = '') {
    const id = 'f' + uid(12);
    await local.put('blobs', id, blob);
    await put('files/' + id, { type: blob.type, size: blob.size, name });
    pushFiles(); return id;
  },
  async get(id) {
    const b = await local.get('blobs', id).catch(() => null); if (b) return b;
    const f = files.get(id); if (!f?.asset) return null;
    let buf; if (assets?.get) buf = await assets.get(f.asset).catch(() => null); else { const r = await fetch('/_blob/' + f.asset); if (r.ok) buf = await r.arrayBuffer(); } if (!buf) return null;
    const blob = new Blob([buf], { type: f.type }); local.put('blobs', id, blob); return blob;
  },
  async drop(id) { const f = files.get(id); await local.del('blobs', id); await del('files/' + id); if (f?.asset && assets) assets.delete(f.asset).catch(() => {}); },
};
let pushing = false;
async function pushFiles() {
  if (!assets || pushing) return; pushing = true;
  for (const f of [...files.values()]) {
    if (f.asset || f.local) continue;
    const b = await local.get('blobs', f.id).catch(() => null); if (!b) continue;
    if (b.size > 32 * 1048576) { await put('files/' + f.id, { ...f, local: true }); sync.error = `“${f.name}” is over 32 MB, so it stays on this device only.`; emit('sync'); continue; }
    try { const r = await assets.upload(b, { type: b.type }); await put('files/' + f.id, { ...files.get(f.id), asset: r.id }); }
    catch (e) { console.warn('upload', e.code, e.message); if (e.code === 'quota_or_state') { sync.error = 'File storage is full. New PDFs and images stay on this device.'; emit('sync'); break; } if (e.code !== 'rate_limited' && e.code !== 'store_unavailable') await put('files/' + f.id, { ...f, local: true }); else { setTimeout(pushFiles, 15000); break; } }
  }
  pushing = false;
}

/* ---------- the GitHub copy reaches this device's store through these ---------- */
const rel = p => p.slice(5); // drops 'home/'
const hooks = {
  load: p => local.get('docs', rel(p)), keep: (p, d) => outbox.has(rel(p)) ? null : d ? local.put('docs', rel(p), d) : local.del('docs', rel(p)),
  index: () => local.get('docs', '~index'), saveIndex: o => local.put('docs', '~index', o),
  state: s => { if (s === 'auth') refused(); else if (s === 'offline') setSync('offline'); else if (!outbox.size) { sync.error = ''; setSync('synced'); } },
};

/* ---------- start ---------- */
let unTop = [];
async function mirrorTop() {
  unTop.forEach(f => f()); unTop = [];
  for (const [k, v] of await local.range('outbox', '')) outbox.set(k, v === null ? null : v.enc ? (await unsealed(v).catch(() => v)) : v);
  for (const c of ['notes', 'folders', 'search', 'files', 'prefs']) unTop.push(await watch(c, (rel, d, how) => { if (how !== 'conflict') { apply(rel, d); if (c === 'files' && how) pushFiles(); } }));
  for (const [k, v] of outbox) if (k.split('/').length === 2) apply(k, v);
  note();
}
export async function start() {
  let known = {}; try { known = JSON.parse(localStorage.fsDb || '{}'); } catch { /* first visit */ }
  /* this name is older than the app's. The notes on every device are in it, so it stays. */
  await openIdb(known.name || 'foolscap-1'); await mirrorTop(); ready.local = true; emit('ready');
  const use = n => window.claude.use(n).catch(() => null); let d, a, id;
  if (window.claude?.use) { let u; [d, u, a] = await Promise.all([use('db'), use('user'), use('assets')]); id = d && u ? await u.id().catch(() => null) : null; }
  else if (config()) ({ id, db: d, assets: a } = cloud(config(), hooks));
  if (!d || !id) { setSync('local'); ready.remote = true; emit('ready'); return; }
  if (known.uid && libraryOf(known.uid) !== id) { // a different person signed in on this browser: never mix libraries
    idb?.close(); Object.values(TOP).forEach(m => m.clear()); outbox.clear(); known = { uid: id, name: 'notes-' + uid(6) };
    try { localStorage.fsDb = JSON.stringify(known); } catch { /* private mode */ }
    await openIdb(known.name); await mirrorTop();
  } else try { localStorage.fsDb = JSON.stringify({ uid: id, name: known.name || 'foolscap-1' }); } catch { /* private mode */ }
  db = d; assets = a; base = d.fresh === undefined ? `data/users/${id}/home` : 'home';
  attachers.forEach(f => f()); attachers.clear(); flush(); pushFiles(); setTimeout(() => { if (!ready.remote) { setSync('offline'); ready.remote = true; emit('ready'); } }, 12000);
}

/* ---------- note helpers ---------- */
export async function createNote(p = {}) {
  const id = 'n' + uid(11), t = Date.now();
  await put('notes/' + id, { kind: 'text', title: '', pre: '', folder: '', tags: [], created: t, updated: t, ...p }); return id;
}
const PARTS = ['body', 'pages', 'ink', 'audio', 'vers'];
export async function destroyNote(id) {
  const used = new Set();
  for (const c of PARTS) for (const [k, d] of await readNote(id, c)) { JSON.stringify(d || {}).replace(/"(f[a-z2-9]{12})"/g, (_, f) => used.add(f)); await del(`notes/${id}/${c}/${k}`); }
  await del('search/' + id); await del('notes/' + id);
  // An attachment can be shared with a duplicate, so remove only files no other note lists.
  const kept = new Set([...notes.values()].flatMap(n => n.files || [])); for (const f of used) if (files.has(f) && !kept.has(f)) await blobs.drop(f);
}
export async function duplicateNote(id) {
  const n = notes.get(id), nid = await createNote({ ...n, title: (n.title || 'Untitled') + ' copy', pinned: false, locked: false, updated: Date.now(), created: Date.now() });
  const map = new Map();
  for (const [k, d] of await readNote(id, 'pages')) { map.set(k, 'p' + uid(8)); await put(`notes/${nid}/pages/${map.get(k)}`, d); }
  for (const [k, d] of await readNote(id, 'ink')) await put(`notes/${nid}/ink/${k.replace(d.p, map.get(d.p) || d.p)}`, { ...d, p: map.get(d.p) || d.p });
  for (const [k, d] of await readNote(id, 'body')) await put(`notes/${nid}/body/${k}`, d);
  if (search.has(id)) await put('search/' + nid, search.get(id));
  return nid;
}
export async function setLocked(id, on) {
  const all = []; for (const c of PARTS) for (const [k, d] of await readNote(id, c)) all.push([`notes/${id}/${c}/${k}`, d]);
  if (all.some(([, d]) => !d)) throw new Error('Could not read the whole note');
  await patchNote(id, { locked: on, ...(on ? { pre: '', thumb: '', tags: [] } : {}) }, false);
  if (on) await del('search/' + id);
  for (const [rel, d] of all) await put(rel, d);
}
export async function usage() { let docs = 0, ink = 0; for (const [, v] of await local.range('docs', '')) { if (!v._r) continue; docs++; ink += JSON.stringify(v).length; } const a = assets ? await assets.list().catch(() => null) : null; return { docs, bytes: ink, files: a?.usage }; }
export { blobToB64 };
