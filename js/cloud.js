// Sync through a private GitHub repository, for the copy of the app that lives on its own web address.
// One JSON file per document, one commit per batch of changes. store.js sees the same small database it uses elsewhere.
import { blobToB64 } from './util.js';

const API = 'https://api.github.com', REPO = 'notes-sync', OLD = /\/foolscap-notes$/; // its name until 29 Dec 2026
const fail = (code, message = code) => Object.assign(new Error(message), { code }), nap = ms => new Promise(r => setTimeout(r, ms));
export const config = () => { try { return JSON.parse(localStorage.fsSync || 'null'); } catch { return null; } };
export const setConfig = c => { c ? localStorage.fsSync = JSON.stringify(c) : delete localStorage.fsSync; };
/** One library whatever the repository was called when this device joined: the name decides which notes on the device belong to it. */
export const libraryOf = id => id?.replace(OLD, '/' + REPO);
/** Moves this device to the new name once the repository really has it. Notes are not touched. */
export async function follow() { const c = config(); if (!c || !OLD.test(c.repo)) return; const repo = libraryOf(c.repo); try { await call(c.token, '/repos/' + repo); } catch { return; } setConfig({ ...c, repo }); }
/** GitHub's form for a key, filled in as far as a link can. The repository is picked by hand. */
export const KEY_URL = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({ name: 'Notes app', description: 'Lets the Notes app keep notes in ' + REPO, expires_in: 'none', contents: 'write' });
export const inviteUrl = () => { const c = config(); return location.origin + location.pathname + '#sync=' + btoa(JSON.stringify([c.repo, c.token, c.branch])).replace(/=+$/, ''); };
export const readInvite = hash => { try { const [repo, token, branch = 'main'] = JSON.parse(atob(hash.match(/^#sync=([\w+/]+)$/)[1])); return /^[\w.-]+\/[\w.-]+$/.test(repo) && /^\w{20,300}$/.test(token) && /^[\w./-]+$/.test(branch) ? { repo, token, branch } : null; } catch { return null; } };

async function call(token, path, { method = 'GET', body, etag, raw } = {}) {
  let r; try { r = await fetch(API + path, { method, cache: 'no-store', headers: { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(etag && { 'If-None-Match': etag }) }, body: body && JSON.stringify(body) }); } catch { throw fail('unavailable'); }
  if (r.status === 304) return null; if (r.ok) return raw ? r : r.json().then(d => (Object.defineProperty(d, 'etag', { value: r.headers.get('etag') }), d));
  const m = (await r.json().catch(() => ({}))).message || ''; if (r.status === 401 || r.status === 404 || (r.status === 403 && !/rate limit|abuse/i.test(m))) throw fail('auth', m); throw fail(r.status === 409 ? 'empty' : r.status === 422 ? 'stale' : 'unavailable', m);
}
/** Check a pasted key and find the repository it opens. */
export async function checkKey(token, repo) {
  token = token.trim(); if (!/^\w{20,300}$/.test(token)) throw fail('auth'); if (!repo) repo = (await call(token, '/user')).login + '/' + REPO;
  const r = await call(token, '/repos/' + repo); if (!r.private) throw fail('public'); if (r.permissions && !r.permissions.push) throw fail('auth'); return { repo: r.full_name, token, branch: r.default_branch || 'main' };
}

const sha1 = async text => { const b = new TextEncoder().encode(text), h = new TextEncoder().encode(`blob ${b.length}\0`), u = new Uint8Array(h.length + b.length); u.set(h); u.set(b, h.length); return [...new Uint8Array(await crypto.subtle.digest('SHA-1', u))].map(x => x.toString(16).padStart(2, '0')).join(''); };
const MAXB = 6e6, inside = (p, coll) => p.startsWith(coll + '/') && !p.slice(coll.length + 1).includes('/');

/** hooks: load(rel) and keep(rel, data|null) reach this device's copy, index() and saveIndex(o) remember what it holds, state(s) reports 'ok', 'offline' or 'auth'. */
export function cloud({ repo, token, branch = 'main' }, hooks) {
  const api = (p, o) => call(token, `/repos/${repo}${p}`, o), REF = '/git/ref/heads/' + branch;
  let head = null, etag = '', remote = new Map(), have = null, stopped = false; const files = new Set(), past = new Set(), subs = new Set(), queue = new Map();
  let turn = Promise.resolve(); const alone = f => (turn = turn.then(f, f)); // pulls and commits never overlap

  async function look() { // where the repository stands now
    let r; try { r = await api(REF, { etag }); } catch (e) { if (e.code !== 'empty' && e.code !== 'auth') throw e; if (e.code === 'auth') await api(''); // a fresh repository has no branch yet: tell that apart from a bad key
      await api('/contents/README.md', { method: 'PUT', body: { message: 'Start', content: btoa('Kept by the Notes app. It reads and writes these files.\n') } }); r = await api(REF); }
    if (!r) return false; etag = r.etag || ''; const sha = r.object.sha; if (sha === head?.commit || past.has(sha)) return false; // GitHub can answer with an earlier state for a moment after a write
    const c = await api('/git/commits/' + sha), t = await api(`/git/trees/${c.tree.sha}?recursive=1`); // shortcut: one listing holds about 60,000 documents, fetch subtrees if notes ever outgrow it
    if (t.truncated) throw fail('unavailable', 'too many files'); remote = new Map(); files.clear(); for (const f of t.tree) if (f.type === 'blob') { if (f.path.startsWith('home/') && f.path.endsWith('.json')) remote.set(f.path.slice(0, -5), f.sha); else if (f.path.startsWith('files/')) files.add(f.path.slice(6)); }
    if (head) past.add(head.commit); head = { commit: sha, tree: c.tree.sha }; return true;
  }
  const missing = () => [...remote].filter(([p, s]) => have.get(p) !== s).map(([p]) => p);
  const save = () => hooks.saveIndex(Object.fromEntries(have));
  const snap = (coll, ch) => { const D = [...remote.keys()].filter(p => inside(p, coll)); return { docs: D.map(p => ({ id: p.split('/').pop() })), metadata: { fromCache: false }, docChanges: () => ch.map(([type, p, d]) => ({ type, doc: { id: p.split('/').pop(), data: () => d } })) }; };
  const held = async coll => (await Promise.all([...remote.keys()].filter(p => inside(p, coll)).map(async p => [p, await hooks.load(p)]))).filter(x => x[1]);
  async function tell(changes) { for (const s of subs) { if (!s.on) { if (missing().some(p => inside(p, s.coll))) continue; s.on = true; const all = await held(s.coll); if (subs.has(s)) s.cb(snap(s.coll, all.map(([p, d]) => ['added', p, d]))); continue; } const c = changes.filter(([, p]) => inside(p, s.coll)); if (c.length) s.cb(snap(s.coll, c)); } }
  async function pull() {
    have ??= new Map(Object.entries(await hooks.index() || {})); await look();
    const gone = [...have.keys()].filter(p => !remote.has(p)); for (const p of gone) { await hooks.keep(p, null); have.delete(p); } if (gone.length) { await save(); await tell(gone.map(p => ['removed', p, null])); }
    for (let M; (M = missing()).length;) { // what is on screen comes first, then the lists, then everything else for reading offline
      const rank = p => [...subs].some(s => inside(p, s.coll)) ? 0 : p.split('/').length; const now = M.sort((a, b) => rank(a) - rank(b)).slice(0, 24), got = [];
      await Promise.all(now.map(async p => { const s = remote.get(p), d = await (await api('/git/blobs/' + s, { raw: true })).json(); await hooks.keep(p, d); got.push([have.has(p) ? 'modified' : 'added', p, d]); have.set(p, s); })); await save(); await tell(got);
    }
    db.fresh = true; await tell([]); hooks.state('ok');
  }
  async function commit() {
    if (!queue.size) return; if (!head || !have) await pull(); const jobs = []; let size = 0; for (const [p, j] of queue) { if (jobs.length && size + j.size > MAXB) break; jobs.push([p, j]); size += j.size; if (jobs.length > 400) break; } for (const [p] of jobs) queue.delete(p);
    try {
      for (let tries = 0; ; tries++) {
        const tree = jobs.filter(([p, j]) => j.text !== null || j.sha || (p.startsWith('files/') ? files.has(p.slice(6)) : remote.has(p))).map(([p, j]) => ({ path: p.startsWith('files/') ? p : p + '.json', mode: '100644', type: 'blob', ...(j.text === null ? { sha: j.sha || null } : { content: j.text }) }));
        if (!tree.length) break;
        const t = await api('/git/trees', { method: 'POST', body: { base_tree: head.tree, tree } }); if (t.sha === head.tree) break;
        const c = await api('/git/commits', { method: 'POST', body: { message: 'Update notes', tree: t.sha, parents: [head.commit] } });
        try { await api(REF.replace('ref', 'refs'), { method: 'PATCH', body: { sha: c.sha } }); past.add(head.commit); head = { commit: c.sha, tree: t.sha }; break; } catch (e) { if (e.code !== 'stale' || tries > 4) throw e; await nap(200 + Math.random() * 800); etag = ''; await pull(); } // another device got there first
      }
      for (const [p, j] of jobs) if (p.startsWith('files/')) j.sha ? files.add(p.slice(6)) : files.delete(p.slice(6)); else if (j.text === null) { remote.delete(p); have.delete(p); } else { const s = await sha1(j.text); remote.set(p, s); have.set(p, s); }
      await save(); for (const [, j] of jobs) j.ok();
    } catch (e) { for (const [, j] of jobs) j.no(e); throw e; }
    if (queue.size) await commit();
  }
  /* GitHub allows 500 writes an hour and a commit takes three, so long writing sessions are sent in wider steps. */
  let due = 0, sent = []; const push = now => { clearTimeout(due); sent = sent.filter(t => t > Date.now() - 36e5); const gap = sent.length < 60 ? 0 : 30000, w = now || document.hidden ? 0 : Math.max(1200, (sent.at(-1) || 0) + gap - Date.now()); due = setTimeout(() => { sent.push(Date.now()); alone(commit).catch(e => { for (const [, j] of queue) j.no(e); queue.clear(); oops(e); }); }, w); };
  const enqueue = (p, j) => new Promise((ok, no) => { queue.get(p)?.ok(); queue.set(p, { ...j, ok, no }); push(); });
  const oops = e => { if (e.code === 'auth') { stopped = true; hooks.state('auth'); } else hooks.state('offline'); if (e.code !== 'unavailable') console.warn('sync', e.code, e.message); };
  let last = 0; const poll = () => { if (stopped || document.hidden || Date.now() - last < 3000) return; last = Date.now(); alone(pull).catch(oops); };
  const seen = () => { if (document.hidden) { if (queue.size) push(true); } else { last = 0; poll(); } }; const timer = setInterval(poll, 5000); document.addEventListener('visibilitychange', seen); addEventListener('online', seen); setTimeout(poll);
  const settle = async coll => { if (!head) await alone(pull); if (missing().some(p => inside(p, coll))) await alone(pull); };

  const db = {
    fresh: false, batch: 200, stop() { stopped = true; clearInterval(timer); clearTimeout(due); },
    doc: p => ({ set: d => { const text = JSON.stringify(d); return enqueue(p, { text, size: text.length }); }, delete: () => enqueue(p, { text: null, size: 0 }) }),
    collection: coll => ({
      get: async () => { await settle(coll); return { docs: (await held(coll)).map(([p, d]) => ({ id: p.split('/').pop(), data: () => d })) }; },
      onSnapshot(cb) { const s = { coll, cb, on: false }; subs.add(s); if (head && db.fresh) tell([]); return () => subs.delete(s); },
    }),
  };
  const assets = {
    async upload(blob) { const { sha } = await api('/git/blobs', { method: 'POST', body: { content: await blobToB64(blob), encoding: 'base64' } }); await enqueue('files/' + sha, { text: null, sha, size: 0 }); return { id: sha }; },
    get: async id => (await api('/git/blobs/' + id, { raw: true })).arrayBuffer(),
    delete: id => enqueue('files/' + id, { text: null, size: 0 }), list: async () => null,
  };
  return { id: libraryOf('gh:' + repo), db, assets };
}
