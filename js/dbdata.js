// What a database holds: its properties, how a value is read, sorted, filtered and worked out. No screens here.
import { uid } from './util.js';
import { notes, files, patchNote, createNote } from './store.js';
import { formula, say } from './formula.js';
import { titleOf, rowsOf, iso, sayDate, sayRange, readDate } from './tree.js';

export const COLOURS = ['grey', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
export const TYPES = { text: ['Text', 'textread'], number: ['Number', 'hash'], select: ['Select', 'down'], multi: ['Multi-select', 'tag'], status: ['Status', 'flag'], date: ['Date', 'calendar'], check: ['Checkbox', 'check1'], url: ['Web link', 'link'], email: ['Email', 'at'], phone: ['Phone', 'phone'], files: ['Files and photos', 'clip'], relation: ['Relation', 'map'], rollup: ['Rollup', 'search'], formula: ['Formula', 'sum'], created: ['Created', 'clock'], edited: ['Last edited', 'recent'] };
export const FIXED = /^(formula|rollup|created|edited)$/;
export const TITLE = { id: 'title', name: 'Name', type: 'title' };
export const propsOf = id => notes.get(id)?.schema || [];
export const propOf = (id, pid) => pid === 'title' ? { ...TITLE, name: notes.get(id)?.tname || 'Name' } : propsOf(id).find(p => p.id === pid);
export const optOf = (p, id) => p.opts?.find(o => o.id === id);
export const STATUS = () => [['Not started', 'grey', 0], ['In progress', 'blue', 1], ['Done', 'green', 2]].map(([n, c, g]) => ({ id: uid(5), n, c, g }));
const stamp = t => { const d = new Date(t); return iso(d) + 'T' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
/** The stored value, or the worked out one. */
export function val(db, p, row, depth = 0) {
  if (!p || !row) return null; if (p.type === 'title') return titleOf(row); if (p.type === 'created') return { s: stamp(row.created) }; if (p.type === 'edited') return { s: stamp(row.updated) };
  if (depth > 6) return null; if (p.type === 'formula') { try { return p.f ? formula(p.f, name => { const q = [propOf(db, 'title'), ...propsOf(db)].find(x => x.name.toLowerCase() === name.toLowerCase()); if (!q) throw Error(`There is no property called ${name}`); return human(db, q, row, depth + 1); }) : null; } catch (e) { return e; } }
  if (p.type === 'rollup') return roll(db, p, row, depth); return row.props?.[p.id] ?? null;
}
export const ROLL = { show: 'Show the values', count: 'Count', sum: 'Sum', mean: 'Average', min: 'Smallest', max: 'Largest', done: 'Percent done', unique: 'Show unique values' };
function roll(db, p, row, depth) {
  const r = propOf(db, p.rel), of = r && propOf(r.db, p.of || 'title'); if (!of) return null; const R = (row.props?.[r.id] || []).map(i => notes.get(i)).filter(n => n && !n.trashed), V = R.map(x => human(r.db, of, x, depth + 1)).flat().filter(v => v != null && v !== ''), N = V.map(v => +v).filter(n => !Number.isNaN(n));
  if (p.fn === 'count') return R.length; if (p.fn === 'done') return R.length ? Math.round(R.filter(x => finished(r.db, of, x)).length / R.length * 100) / 100 : null; if (p.fn === 'unique') return [...new Set(V.map(say))]; if (/sum|mean|min|max/.test(p.fn || '')) { if (!N.length) return null; const x = p.fn === 'sum' ? N.reduce((a, b) => a + b, 0) : p.fn === 'mean' ? N.reduce((a, b) => a + b, 0) / N.length : Math[p.fn](...N); return V[0] instanceof Date ? new Date(x) : x; } return V;
}
const finished = (db, p, row) => { const v = row.props?.[p.id]; return p.type === 'check' ? !!v : p.type === 'status' ? optOf(p, v)?.g === 2 : v != null && v !== ''; };
/** The value the way a formula sees it: names instead of ids, dates as dates. */
export function human(db, p, row, depth = 0) {
  const v = val(db, p, row, depth); if (v instanceof Error) return null;
  switch (p.type) { case 'select': case 'status': return optOf(p, v)?.n ?? null; case 'multi': return (v || []).map(i => optOf(p, i)?.n).filter(Boolean); case 'date': case 'created': case 'edited': return v?.s ? new Date(v.s.includes('T') ? v.s : v.s + 'T00:00') : null; case 'check': return !!v; case 'relation': return (v || []).map(i => notes.get(i)).filter(Boolean).map(titleOf); case 'files': return (v || []).map(i => files.get(i)?.name || 'File'); default: return v; }
}
export const FORMATS = { plain: 'Plain', comma: 'With commas', percent: 'Percent', euro: 'Euro', pound: 'Pound', dollar: 'Dollar', bar: 'Bar', ring: 'Ring' };
export function sayNumber(v, f) { if (v == null || v === '' || Number.isNaN(+v)) return ''; v = +(+v).toPrecision(12); const cur = { euro: 'EUR', pound: 'GBP', dollar: 'USD' }[f]; return cur ? v.toLocaleString([], { style: 'currency', currency: cur, minimumFractionDigits: Number.isInteger(v) ? 0 : 2 }) : f === 'percent' || f === 'bar' || f === 'ring' ? +(v * 100).toFixed(1) + '%' : f === 'comma' ? v.toLocaleString() : String(v); }
/** As plain text, for search, sorting by name, copies and CSV. */
export function text(db, p, row) { const v = val(db, p, row); if (v == null || v instanceof Error) return ''; if (/^(date|created|edited)$/.test(p.type)) return sayRange(v); if (p.type === 'number') return sayNumber(v, p.fmt); if (p.type === 'rollup' && p.fn === 'done') return sayNumber(v, 'percent'); if (p.type === 'formula' || p.type === 'rollup') return typeof v === 'number' ? sayNumber(v, p.fmt) : say(v); return say(human(db, p, row)); }

/** A typed or imported word becomes a value of this property. New choices are added to p.opts. */
export function read(p, s) {
  s = String(s ?? '').trim(); if (!s) return null; const pick = n => { p.opts ||= []; let o = p.opts.find(o => o.n.toLowerCase() === n.toLowerCase()); const g = p.type === 'status' && (/^(done|complete|finished)/i.test(n) ? 2 : /progress|doing|started/i.test(n) && !/not/i.test(n) ? 1 : 0); if (!o) p.opts.push(o = { id: uid(5), n: n.slice(0, 80), c: g === false ? COLOURS[(p.opts.length * 4 + 5) % 9] : ['grey', 'blue', 'green'][g], ...(g !== false && { g }) }); return o.id; };
  switch (p.type) {
    case 'number': { const pc = /%\s*$/.test(s), n = parseFloat(s.replace(/[^\d.eE+-]/g, '')); return Number.isNaN(n) ? null : pc ? n / 100 : n; } case 'select': case 'status': return pick(s); case 'multi': return [...new Set(s.split(/\s*,\s*/).filter(Boolean).map(pick))];
    case 'check': return /^(yes|true|x|1|done|✓|checked)$/i.test(s); case 'date': { const [a, b] = s.split(/\s*(?:→|->)\s*/).map(anyDate); return a ? { s: a, ...(b && { e: b }) } : null; } default: return s;
  }
}
function anyDate(s) { const d = readDate(s || ''); if (d) return d; const x = new Date(s); if (!s || Number.isNaN(+x) || !/\d{4}/.test(s)) return null; return /\d:\d\d/.test(s) ? stamp(x) : iso(x); }
/** What a column of words most likely is. */
export function guess(name, V) { V = V.map(s => s.trim()).filter(Boolean); if (!V.length) return 'text'; const all = f => V.every(f), few = new Set(V).size; if (all(s => /^(yes|no|true|false)$/i.test(s))) return 'check'; if (all(s => /^[-+€£$]?\d[\d,]*(\.\d+)?%?$/.test(s))) return 'number'; if (all(s => /[a-z/-]/i.test(s) && anyDate(s.split('→')[0].trim()))) return 'date'; if (all(s => /^https?:\/\//.test(s))) return 'url'; if (all(s => /^\S+@\S+\.\w+$/.test(s))) return 'email'; if (/^status$/i.test(name)) return 'status'; if (/^(tags?|topics?)$/i.test(name)) return 'multi'; if (all(s => s.length < 32) && (few <= Math.max(3, V.length * .6) || /^(type|priority|course|module|subject|category|stage|area)$/i.test(name))) return 'select'; if (V.some(s => /^[^,.]{1,24}(, [^,.]{1,24})+$/.test(s)) && all(s => s.length < 90)) return 'multi'; return 'text'; }

/* ---------- order, filters ---------- */
export const place = n => n.pos ?? n.created;
export function compare(db, p, a, b) { const x = val(db, p, a), y = val(db, p, b), no = v => v == null || v === '' || v instanceof Error || Array.isArray(v) && !v.length; if (no(x) || no(y)) return no(x) && no(y) ? 0 : no(x) ? 2 : -2; if (/^(select|status)$/.test(p.type)) { const i = v => p.opts.findIndex(o => o.id === v); return Math.sign(i(x) - i(y)); } if (x.s) return x.s < y.s ? -1 : x.s > y.s ? 1 : 0; if (typeof x === 'number' && typeof y === 'number') return Math.sign(x - y); if (x instanceof Date) return Math.sign(x - y); if (typeof x === 'boolean') return x - y; return Math.sign(text(db, p, a).localeCompare(text(db, p, b), undefined, { numeric: true, sensitivity: 'base' })); }
const EMPTY = [['empty', 'is empty'], ['some', 'is not empty']];
export function opsOf(p) { switch (p.type) { case 'number': return [['=', '='], ['!=', '≠'], ['>', '>'], ['<', '<'], ['>=', '≥'], ['<=', '≤'], ...EMPTY]; case 'select': case 'status': return [['is', 'is'], ['not', 'is not'], ...EMPTY]; case 'multi': case 'relation': return [['has', 'contains'], ['hasnot', 'does not contain'], ...EMPTY]; case 'date': case 'created': case 'edited': return [['within', 'is'], ['on', 'is on'], ['before', 'is before'], ['after', 'is after'], ...EMPTY]; case 'check': return [['yes', 'is ticked'], ['no', 'is not ticked']]; case 'files': return EMPTY; default: return [['has', 'contains'], ['hasnot', 'does not contain'], ['is', 'is'], ['not', 'is not'], ...(/formula|rollup/.test(p.type) ? [['>', '>'], ['<', '<']] : []), ...EMPTY]; } }
export const SPANS = { today: 'today', tomorrow: 'tomorrow', yesterday: 'yesterday', week: 'this week', next7: 'in the next 7 days', past7: 'in the past 7 days', month: 'this month', next30: 'in the next 30 days', past: 'in the past' };
function span(k) { const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return iso(x); }, w = (new Date().getDay() + 6) % 7, t = new Date(); return ({ today: [d(0), d(0)], tomorrow: [d(1), d(1)], yesterday: [d(-1), d(-1)], week: [d(-w), d(6 - w)], next7: [d(0), d(7)], past7: [d(-7), d(0)], month: [iso(new Date(t.getFullYear(), t.getMonth(), 1)), iso(new Date(t.getFullYear(), t.getMonth() + 1, 0))], next30: [d(0), d(30)], past: ['', d(-1)] })[k] || ['', '9']; }
export const ready = r => /^(empty|some|yes|no)$/.test(r.op) || r.v != null && r.v !== '';
function passes(db, r, row) {
  const p = propOf(db, r.p); if (!p || !ready(r)) return true; const v = val(db, p, row), no = v == null || v === '' || v instanceof Error || v === false || Array.isArray(v) && !v.length; if (r.op === 'empty') return no; if (r.op === 'some') return !no; if (r.op === 'yes') return !!v; if (r.op === 'no') return !v;
  if (/^(date|created|edited)$/.test(p.type)) { if (!v?.s) return false; const a = v.s.slice(0, 10), b = (v.e || v.s).slice(0, 10); if (r.op === 'within') { const [x, y] = span(r.v); return b >= x && a <= y; } return r.op === 'on' ? a <= r.v && b >= r.v : r.op === 'before' ? a < r.v : a > r.v; }
  if (/^(select|status)$/.test(p.type)) return (v === r.v) === (r.op === 'is'); if (/^(multi|relation)$/.test(p.type)) return (v || []).includes(r.v) === (r.op === 'has');
  if (p.type === 'number' || /^[<>]$/.test(r.op)) { const n = v instanceof Date ? +v : +v, m = +r.v; if (no && v !== 0) return r.op === '!='; return { '=': n === m, '!=': n !== m, '>': n > m, '<': n < m, '>=': n >= m, '<=': n <= m }[r.op]; }
  const a = text(db, p, row).toLowerCase(), b = String(r.v).toLowerCase(); return { has: a.includes(b), hasnot: !a.includes(b), is: a === b, not: a !== b }[r.op];
}
export function rows(db, view, q = '') {
  const F = view.filter?.rules || [], any = view.filter?.any; let R = rowsOf(db); const on = F.filter(r => propOf(db, r.p) && ready(r)); if (on.length) R = R.filter(n => any ? on.some(r => passes(db, r, n)) : on.every(r => passes(db, r, n)));
  if (q = q.trim().toLowerCase()) { const P = [propOf(db, 'title'), ...propsOf(db)]; R = R.filter(n => P.some(p => text(db, p, n).toLowerCase().includes(q))); }
  const S = (view.sorts || []).map(s => [propOf(db, s.p), s.d]).filter(s => s[0]); return R.sort((a, b) => { for (const [p, d] of S) { const c = compare(db, p, a, b); if (c) return Math.abs(c) === 2 ? c : d === 'desc' ? -c : c; } return place(a) - place(b); });
}
/** What a new row needs so that it shows in a filtered view. */
export function presets(db, view) { const o = {}; for (const r of view.filter?.any ? [] : view.filter?.rules || []) { const p = propOf(db, r.p); if (!p || !ready(r)) continue; if (/^(select|status)$/.test(p.type) && r.op === 'is') o[p.id] = r.v; if (/^(multi|relation)$/.test(p.type) && r.op === 'has') o[p.id] = [r.v]; if (p.type === 'check' && r.op === 'yes') o[p.id] = true; if (p.type === 'date' && r.op === 'on') o[p.id] = { s: r.v }; if (p.type === 'date' && r.op === 'within' && r.v !== 'past') o[p.id] = { s: r.v === 'tomorrow' ? span('tomorrow')[0] : r.v === 'yesterday' ? span('yesterday')[0] : iso() }; if (p.type === 'number' && r.op === '=') o[p.id] = +r.v; } return o; }

/* ---------- groups ---------- */
export function groups(db, p, R, empties = true) {
  const none = { id: '', name: 'No ' + p.name, rows: [] }; let G;
  if (/^(select|status|multi)$/.test(p.type)) G = (p.opts || []).map(o => ({ id: o.id, name: o.n, c: o.c, rows: [] })); else if (p.type === 'check') G = [{ id: '1', name: 'Ticked', c: 'green', rows: [] }]; else G = []; if (p.type === 'check') none.name = 'Not ticked';
  for (const n of R) { const v = val(db, p, n), K = /^(select|status)$/.test(p.type) ? [v] : Array.isArray(v) ? v : p.type === 'check' ? [v ? '1' : ''] : v?.s ? [v.s.slice(0, 7)] : [text(db, p, n)]; let hit = false; for (const k of K) { if (!k) continue; let g = G.find(g => g.id === k); if (!g && !/^(select|status|multi)$/.test(p.type)) G.push(g = { id: k, name: p.type === 'relation' ? titleOf(notes.get(k)) : v?.s ? new Date(k + '-01T00:00').toLocaleDateString([], { month: 'long', year: 'numeric' }) : k, rows: [] }); if (g) { g.rows.push(n); hit = true; } } if (!hit) none.rows.push(n); }
  if (!/^(select|status|multi|check)$/.test(p.type)) G.sort((a, b) => a.id < b.id ? -1 : 1); return [...(p.type === 'check' ? [none, ...G] : [...(none.rows.length || empties ? [none] : []), ...G])].filter(g => empties || g.rows.length);
}
export const canGroup = p => /^(select|status|multi|check|date|relation|text|created|edited)$/.test(p.type);
/** The value a card takes when it is moved into a group. */
export function regroup(p, row, to, from) { if (/^(select|status)$/.test(p.type)) return to || null; if (p.type === 'check') return !!to; if (/^(multi|relation)$/.test(p.type)) return [...(row.props?.[p.id] || []).filter(x => x !== from && x !== to), ...(to ? [to] : [])]; if (p.type === 'text') return to || null; return undefined; }

/* ---------- totals ---------- */
export const TOTALS = { count: 'Count all', filled: 'Filled in', empty: 'Empty', unique: 'Unique', done: 'Percent done', sum: 'Sum', mean: 'Average', median: 'Middle value', min: 'Smallest', max: 'Largest' };
export const totalsFor = p => ['count', 'filled', 'empty', 'unique', ...(/^(check|status)$/.test(p.type) ? ['done'] : []), ...(/^(number|formula|rollup)$/.test(p.type) ? ['sum', 'mean', 'median', 'min', 'max'] : /^(date|created|edited)$/.test(p.type) ? ['min', 'max'] : [])];
export function total(db, p, R, k) {
  const V = R.map(n => human(db, p, n)).filter(v => v != null && v !== '' && v !== false && !(Array.isArray(v) && !v.length)); if (k === 'count') return String(R.length); if (k === 'filled') return String(V.length); if (k === 'empty') return String(R.length - V.length); if (k === 'unique') return String(new Set(V.flat().map(say)).size); if (k === 'done') return R.length ? Math.round(R.filter(n => finished(db, p, n)).length / R.length * 100) + '%' : '0%';
  const N = V.map(v => +v).filter(n => !Number.isNaN(n)).sort((a, b) => a - b); if (!N.length) return ''; const x = k === 'sum' ? N.reduce((a, b) => a + b, 0) : k === 'mean' ? N.reduce((a, b) => a + b, 0) / N.length : k === 'median' ? (N[(N.length - 1) >> 1] + N[N.length >> 1]) / 2 : k === 'min' ? N[0] : N.at(-1); return V[0] instanceof Date ? sayDate(iso(new Date(x))) : sayNumber(+x.toFixed(4), p.fmt);
}

/* ---------- making and changing ---------- */
export const newView = (type, name, more) => ({ id: uid(6), type, name, ...more });
export async function createDb({ title = '', schema, views, ...n } = {}) { schema ||= [{ id: uid(5), name: 'Tags', type: 'multi', opts: [] }]; return createNote({ kind: 'db', title, schema, views: views || [newView('table', 'Table')], ...n }); }
/** Ready-made databases for the / menu. */
export function starter(kind) {
  const s = { id: uid(5), name: 'Status', type: 'status', opts: STATUS() }, d = { id: uid(5), name: 'Date', type: 'date' }, t = { id: uid(5), name: 'Tags', type: 'multi', opts: [] };
  return { table: { schema: [t], views: [newView('table', 'Table')] }, board: { schema: [s, t], views: [newView('board', 'Board', { group: s.id }), newView('table', 'Table')] }, calendar: { schema: [d, t], views: [newView('calendar', 'Calendar', { date: d.id }), newView('table', 'Table')] }, timeline: { schema: [{ ...d, name: 'Dates' }, s], views: [newView('timeline', 'Timeline', { date: d.id }), newView('table', 'Table')] }, gallery: { schema: [t], views: [newView('gallery', 'Gallery'), newView('table', 'Table')] }, list: { schema: [d, t], views: [newView('list', 'List'), newView('table', 'Table')] } }[kind];
}
/** Another type keeps what it can: words become choices, numbers or dates where they read as one. */
export async function retype(db, pid, type) {
  const schema = structuredClone(propsOf(db)), p = schema.find(x => x.id === pid), old = structuredClone(p), R = rowsOf(db), T = R.map(n => [n, text(db, old, n)]), choice = /^(select|multi|status)$/; p.type = type; if (choice.test(type) && !choice.test(old.type)) p.opts = type === 'status' ? STATUS() : []; if (type === 'status' && choice.test(old.type)) p.opts = p.opts.map(o => ({ ...o, g: o.g ?? 0 })); if (FIXED.test(type)) { await patchNote(db, { schema }); return; }
  for (const [n, s] of T) { const v = n.props?.[pid], x = choice.test(type) && choice.test(old.type) ? (type === 'multi' ? [v].flat().filter(Boolean) : [v].flat()[0] ?? null) : type === 'relation' || type === 'files' ? null : read(p, s); await patchNote(n.id, { props: { ...notes.get(n.id).props, [pid]: x } }, false); } await patchNote(db, { schema });
}
/** A relation shows on both sides. */
export async function relate(p, row, ids) { const was = row.props?.[p.id] || []; await patchNote(row.id, { props: { ...row.props, [p.id]: ids } }); if (!p.back) return; for (const i of new Set([...was, ...ids])) { const o = notes.get(i); if (!o) continue; const L = o.props?.[p.back] || [], on = ids.includes(i); if (on !== L.includes(row.id)) await patchNote(i, { props: { ...o.props, [p.back]: on ? [...L, row.id] : L.filter(x => x !== row.id) } }, false); } }

/* ---------- CSV ---------- */
export function parseCsv(s) { const R = [[]]; let c = '', q = false; s = s.replace(/^\uFEFF/, ''); for (let i = 0; i < s.length; i++) { const x = s[i]; if (q) { if (x === '"') { if (s[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"' && !c) q = true; else if (x === ',' ) { R.at(-1).push(c); c = ''; } else if (x === '\n' || x === '\r') { if (x === '\r' && s[i + 1] === '\n') i++; R.at(-1).push(c); c = ''; R.push([]); } else c += x; } R.at(-1).push(c); return R.filter(r => r.some(x => x.trim())); }
export function toCsv(db, R) { const P = [propOf(db, 'title'), ...propsOf(db)], e = s => /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; return '\uFEFF' + [P.map(p => e(p.name)), ...R.map(n => P.map(p => e(p.type === 'date' ? [val(db, p, n)?.s, val(db, p, n)?.e].filter(Boolean).join(' → ') : text(db, p, n))))].map(r => r.join(',')).join('\r\n'); }
/** Rows of words become a database. make(row, props) may supply a page that is already there. */
export async function fromTable(table, { title, make, ...n } = {}) {
  const [head, ...body] = table, schema = head.slice(1).map((name, i) => ({ id: uid(5), name: name.trim() || `Column ${i + 2}`, type: guess(name, body.map(r => r[i + 1] || '')) })); for (const p of schema) if (/^(select|multi|status)$/.test(p.type)) p.opts = [];
  const P = body.map(r => Object.fromEntries(schema.map((p, i) => [p.id, read(p, r[i + 1])]).filter(([, v]) => v != null))); const id = await createDb({ title, tname: head[0]?.trim() || 'Name', schema, ...n }), t = Date.now(); let i = 0; for (const r of body) { const o = { db: id, title: (r[0] || '').trim().slice(0, 120), props: P[i], pos: t + i }; if (!await make?.(r, o)) await createNote(o); i++; } return id;
}
