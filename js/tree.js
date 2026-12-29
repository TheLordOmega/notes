// How pages sit inside each other. A page can be inside another page (up) or be a row of a database (db). A drawing belongs to its page (parent).
import { h, $, $$, uid } from './util.js';
import { notes, search, put, patchNote, createNote, readNote, destroyNote } from './store.js';
import { clean, plain } from './md.js';

export const titleOf = n => n?.title || (n?.kind === 'ink' ? 'Untitled page' : n?.kind === 'db' ? 'Untitled database' : 'New page');
export const ART = { ink: 'pen', db: 'table', text: 'note' };
export const upOf = n => notes.get(n.up || n.db);
/** The pages above one, nearest last. Stops at a loop, which two devices could make together. */
export function above(n) { const L = []; let p = n && upOf(n); while (p && !L.includes(p) && p !== n) { L.unshift(p); p = upOf(p); } return L; }
export const gone = n => !!n.trashed || above(n).some(p => p.trashed);
export const alive = () => [...notes.values()].filter(n => !n.parent && !n.tpl && !gone(n));
export const templates = () => [...notes.values()].filter(n => n.tpl && !n.parent && !gone(n));
export const isTop = n => !upOf(n);
export const under = id => [...notes.values()].filter(n => n.up === id && !n.trashed && !n.tpl).sort((a, b) => a.created - b.created);
export const rowsOf = id => [...notes.values()].filter(n => n.db === id && !n.trashed && !n.tpl);
/** Everything that leaves together with a page. */
export function inside(id, out = []) { for (const n of notes.values()) if ((n.up === id || n.db === id || n.parent === id) && !out.includes(n.id)) { out.push(n.id); inside(n.id, out); } return out; }
export async function purge(id) { for (const i of inside(id).reverse()) await destroyNote(i); await destroyNote(id); }

/** Searchable text of a note, with the handwriting that sits inside it. */
let kid = null, kidN = -1;
export function textOf(n) { if (n.locked) return ''; if (kidN !== search.size) { kidN = search.size; kid = new Map(); for (const k of search.keys()) { const p = notes.get(k)?.parent; if (p) kid.set(p, [...(kid.get(p) || []), k]); } } return [n.id, ...(kid.get(n.id) || [])].map(k => search.get(k)?.t || '').join('\n') || n.pre || ''; }
export const linksTo = id => alive().filter(n => n.id !== id && n.links?.includes(id));

/** The title is the first line of a typed page, so a new name is written there too. */
export async function setTitle(id, title) {
  const n = notes.get(id); title = title.trim().slice(0, 120); if (!n || n.title === title) return;
  await patchNote(id, { title }); if (n.kind !== 'text') return;
  const b = (await readNote(id, 'body')).get('main'); if (!b) return; const d = h('div'); d.innerHTML = clean(b.html);
  const f = d.firstElementChild; if (f && /^(H[1-3]|P)$/.test(f.tagName)) f.textContent = title; else d.prepend(h('h1', {}, title)); await put(`notes/${id}/body/main`, { html: d.innerHTML });
}
/** The note fields that come from what a page says. */
export function facts(root, locked) {
  const t = plain(root), L = t.split('\n').map(s => s.trim()).filter(Boolean), ck = $$('.ck li', root), own = li => { const c = li.cloneNode(true); $$('ul,ol', c).forEach(x => x.remove()); return c.textContent.trim(); };
  return { title: (L[0] || '').slice(0, 120), pre: locked ? '' : L.slice(1).join(' ').slice(0, 160), auto: locked ? [] : [...new Set((t.match(/(^|\s)#[\p{L}][\p{L}\d_-]*/gu) || []).map(s => s.trim().slice(1).toLowerCase()))].slice(0, 20), files: $$('[data-f]', root).map(f => f.dataset.f), todo: ck.length ? [ck.filter(x => x.classList.contains('done')).length, ck.length] : null,
    tasks: locked ? [] : ck.filter(x => !x.classList.contains('done')).map(own).filter(Boolean).slice(0, 6).map(s => s.slice(0, 120)), links: [...new Set([...$$('a[href^="#n"]', root).map(a => a.getAttribute('href').slice(1)), ...$$('figure[data-n]', root).map(f => f.dataset.n), ...$$('figure[data-db]', root).map(f => f.dataset.db)])], words: locked ? 0 : (t.match(/[\p{L}\p{N}'’]+/gu) || []).length };
}
/** Write a whole typed page at once: imports, templates, and to-dos ticked from Home. */
export async function writePage(id, html) { const d = h('div'); d.innerHTML = clean(html); const f = facts(d, false); await put(`notes/${id}/body/main`, { html: d.innerHTML }); await patchNote(id, f, false); await put('search/' + id, { t: plain(d).slice(0, 60000) }); }

const FID = /\b(n[a-z2-9]{11})\b/g;
/** A full copy of a page: its drawings, the pages inside it and its rows, all pointing at each other instead of at the old ones. */
export async function clonePage(id, patch = {}, fill = s => s) {
  const ids = [id, ...inside(id).filter(i => !notes.get(i).trashed)], map = new Map(ids.map(i => [i, 'n' + uid(11)])), swap = o => JSON.parse(fill(JSON.stringify(o)).replace(FID, (m, i) => map.get(i) || i)), t = Date.now();
  for (const i of ids) {
    const { id: _, _d, _r, ...n } = notes.get(i), nid = map.get(i), pg = new Map();
    for (const [k, d] of await readNote(i, 'pages')) if (d) { pg.set(k, 'p' + uid(8)); await put(`notes/${nid}/pages/${pg.get(k)}`, swap(d)); }
    for (const [k, d] of await readNote(i, 'ink')) if (d) await put(`notes/${nid}/ink/${k.replace(d.p, pg.get(d.p) || d.p)}`, { ...d, p: pg.get(d.p) || d.p });
    for (const [k, d] of await readNote(i, 'body')) if (d) await put(`notes/${nid}/body/${k}`, swap(d));
    if (search.has(i)) { const { id: _i, ...s } = search.get(i); await put('search/' + nid, swap(s)); }
    await put('notes/' + nid, { ...swap(n), pinned: false, fav: false, locked: false, created: t, updated: t, ...(i === id ? patch : { tpl: undefined }) });
  } return map.get(id);
}
export const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayName = d => new Date(d + 'T00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fullDate = d => { const D = new Date((d || iso()).slice(0, 10) + 'T00:00'); return isNaN(D) ? '' : D.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }); };
/** 12 June, or Today when it is close. */
export function sayDate(s) { if (!s) return ''; const [d, t] = s.split('T'), n = Math.round((new Date(d + 'T00:00') - new Date(iso() + 'T00:00')) / 864e5), D = new Date(d + 'T00:00'); return ({ 0: 'Today', 1: 'Tomorrow', '-1': 'Yesterday' }[n] || D.toLocaleDateString([], { day: 'numeric', month: 'short', year: D.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })) + (t ? ', ' + new Date(s).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''); }
export const sayRange = v => !v?.s ? '' : sayDate(v.s) + (v.e ? ' → ' + sayDate(v.e) : '');
/** "today", "next monday", "12 jan", "in 3 days" to a date. */
export function readDate(q) {
  q = q.trim().toLowerCase(); if (!q) return null; const d = new Date(), add = n => { d.setDate(d.getDate() + n); return iso(d); }, W = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], M = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']; let m;
  if (q.length > 1) for (const [w, n] of [['today', 0], ['tomorrow', 1], ['yesterday', -1]]) if (w.startsWith(q)) return add(n);
  if (m = q.match(/^in (\d+) (day|week)s?$/)) return add(m[1] * (m[2] === 'week' ? 7 : 1)); if (m = q.match(/^(next )?([a-z]{3,})$/)) { const i = W.findIndex(w => w.startsWith(m[2])); if (i >= 0) return add((i - d.getDay() + 7) % 7 || 7); }
  if (/^\d{4}-\d\d?-\d\d?$/.test(q)) { const x = new Date(q + 'T00:00'); return isNaN(x) ? null : iso(x); }
  if ((m = q.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,})(?: (\d{4}))?$/)) || (m = q.match(/^([a-z]{3,}) (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/)) && (m = [0, m[2], m[1], m[3]])) { const i = M.indexOf(m[2].slice(0, 3)); if (i < 0 || m[1] < 1 || m[1] > 31) return null; return iso(new Date(m[3] || d.getFullYear(), i, m[1])); } return null;
}
