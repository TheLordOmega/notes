// Database formulas: prop("Price") * 2, if(prop("Done"), "Yes", "No"), dateBetween(now(), prop("Due"), "days").
// They are parsed and worked out here, never run as code.
const TOK = /\s*(?:(\d+(?:\.\d+)?)|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([A-Za-z_]\w*)|(==|!=|>=|<=|&&|\|\||[-+*\/%^<>!?:(),.\[\]]))/y;
const POW = { '||': 1, or: 1, '&&': 2, and: 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '^': 8 };
function parse(src) {
  const T = []; TOK.lastIndex = 0;
  while (src.slice(TOK.lastIndex).trim()) { const at = TOK.lastIndex, m = TOK.exec(src); if (!m) throw Error('Cannot read “' + src.slice(at).trim().slice(0, 12) + '”'); T.push(m[1] != null ? { v: +m[1] } : m[2] != null || m[3] != null ? { v: (m[2] ?? m[3]).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1') } : m[4] ? { n: m[4] } : { o: m[5] }); }
  let i = 0; const op = () => T[i]?.o || (/^(and|or)$/.test(T[i]?.n) ? T[i].n : ''), eat = o => { if (T[i]?.o !== o) throw Error(`Missing ${o}`); i++; };
  const args = end => { const A = []; if (T[i]?.o !== end) do A.push(expr(0)); while (T[i]?.o === ',' && ++i); eat(end); return A; };
  function atom() {
    const t = T[i++]; if (!t) throw Error('The formula stops too early'); let e;
    if ('v' in t) e = { v: t.v }; else if (t.o === '(') { e = expr(0); eat(')'); } else if (t.o === '[') e = { f: 'list', a: args(']') };
    else if (t.o === '-') return { f: 'neg', a: [expr(7)] }; else if (t.o === '!' || t.n === 'not' && T[i]?.o !== '(') return { f: 'not', a: [expr(7)] };
    else if (t.n === 'true' || t.n === 'false') e = { v: t.n === 'true' }; else if (t.n && T[i]?.o === '(') { i++; e = { f: t.n, a: args(')') }; } else if (t.n) e = { f: 'prop', a: [{ v: t.n }] }; else throw Error(`Unexpected ${t.o}`);
    while (T[i]?.o === '.') { i++; const n = T[i++]?.n; if (!n) throw Error('Missing a name after .'); eat('('); e = { f: n, a: [e, ...args(')')] }; } return e;
  }
  function expr(min) {
    let l = atom(); for (;;) { const o = op(); if (o === '?' && min === 0) { i++; const a = expr(0); eat(':'); l = { f: 'if', a: [l, a, expr(0)] }; continue; } const p = POW[o]; if (!p || p <= min && !(o === '^' && p === min)) return l; i++; l = { b: o, a: [l, expr(o === '^' ? p - 1 : p)] }; }
  }
  const e = expr(0); if (i < T.length) throw Error(`Unexpected ${T[i].o || T[i].n || T[i].v}`); return e;
}
const D = v => v instanceof Date ? v : new Date(typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? v + 'T00:00' : v), nums = a => a.flat(9).filter(v => v != null && v !== '').map(Number).filter(n => !Number.isNaN(n));
export const say = v => v == null ? '' : v instanceof Date ? (Number.isNaN(+v) ? '' : v.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })) : Array.isArray(v) ? v.map(say).join(', ') : typeof v === 'number' ? String(+v.toPrecision(12)) : v === true ? 'Yes' : v === false ? 'No' : String(v);
const none = v => v == null || v === '' || v === false || v === 0 || Array.isArray(v) && !v.length, MS = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5 };
const unit = u => String(u || 'days').toLowerCase().replace(/s$/, '');
function shift(d, n, u) { d = new Date(D(d)); u = unit(u); if (u === 'day' || u === 'week') d.setDate(d.getDate() + n * (u === 'week' ? 7 : 1)); else if (MS[u]) d.setTime(+d + n * MS[u]); else { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n * (u === 'year' ? 12 : u === 'quarter' ? 3 : 1)); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); } return d; }
function between(a, b, u) { a = D(a); b = D(b); u = unit(u); if (u === 'day' || u === 'week') { const f = x => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()); return Math.trunc((f(a) - f(b)) / MS[u]); } if (MS[u]) return Math.trunc((a - b) / MS[u]); let m = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth(); if (m > 0 && a.getDate() < b.getDate()) m--; if (m < 0 && a.getDate() > b.getDate()) m++; return Math.trunc(m / (u === 'year' ? 12 : u === 'quarter' ? 3 : 1)); }
export const FN = {
  neg: a => -a, not: a => none(a), empty: none, list: (...a) => a, length: a => a == null ? 0 : (Array.isArray(a) ? a : say(a)).length, format: say, toNumber: a => { const n = a instanceof Date ? +a : parseFloat(a === true ? 1 : a); return Number.isNaN(n) ? null : n; },
  concat: (...a) => a.some(Array.isArray) ? a.flat() : a.map(say).join(''), join: (a, s = ', ') => [a].flat().map(say).join(s), split: (a, s = ',') => say(a).split(s), lower: a => say(a).toLowerCase(), upper: a => say(a).toUpperCase(), contains: (a, b) => Array.isArray(a) ? a.map(say).includes(say(b)) : say(a).toLowerCase().includes(say(b).toLowerCase()), includes: (a, b) => FN.contains(a, b), replaceAll: (a, b, c) => say(a).split(say(b)).join(say(c)), replace: (a, b, c) => say(a).replace(say(b), () => say(c)), substring: (a, b, c) => say(a).slice(b, c), slice: (a, b, c) => (Array.isArray(a) ? a : say(a)).slice(b, c), repeat: (a, n) => say(a).repeat(Math.max(0, Math.min(200, n | 0))), trim: a => say(a).trim(),
  first: a => [a].flat()[0], last: a => [a].flat().at(-1), at: (a, i) => a?.[i], sort: a => [...a].sort((x, y) => x > y ? 1 : -1), unique: a => [...new Set(a)], reverse: a => [...a].reverse(),
  abs: Math.abs, floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt, exp: Math.exp, ln: Math.log, log10: Math.log10, sign: Math.sign, pow: Math.pow, round: (a, n = 0) => Math.round(a * 10 ** n) / 10 ** n, mod: (a, b) => a % b, min: (...a) => Math.min(...nums(a)), max: (...a) => Math.max(...nums(a)), sum: (...a) => nums(a).reduce((x, y) => x + y, 0), mean: (...a) => FN.sum(...a) / (nums(a).length || 1), pi: () => Math.PI, e: () => Math.E,
  now: () => new Date(), today: () => new Date(new Date().setHours(0, 0, 0, 0)), date: a => D(a).getDate(), day: a => D(a).getDay(), week: a => { const d = new Date(D(a)); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); const f = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - f) / 864e5 - 3 + (f.getDay() + 6) % 7) / 7); }, month: a => D(a).getMonth() + 1, year: a => D(a).getFullYear(), hour: a => D(a).getHours(), minute: a => D(a).getMinutes(), parseDate: D, dateAdd: (d, n, u) => d == null ? null : shift(d, n, u), dateSubtract: (d, n, u) => d == null ? null : shift(d, -n, u), dateBetween: (a, b, u) => a == null || b == null ? null : between(a, b, u),
  formatDate: (d, f = 'D MMM YYYY') => { if (d == null) return ''; d = D(d); const p = n => String(n).padStart(2, '0'); return f.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|mm/g, k => ({ YYYY: d.getFullYear(), YY: p(d.getFullYear() % 100), MMMM: d.toLocaleDateString([], { month: 'long' }), MMM: d.toLocaleDateString([], { month: 'short' }), MM: p(d.getMonth() + 1), M: d.getMonth() + 1, DD: p(d.getDate()), D: d.getDate(), dddd: d.toLocaleDateString([], { weekday: 'long' }), ddd: d.toLocaleDateString([], { weekday: 'short' }), HH: p(d.getHours()), H: d.getHours(), mm: p(d.getMinutes()) })[k]); },
};
const same = (a, b) => a instanceof Date || b instanceof Date ? a != null && b != null && +D(a) === +D(b) : Array.isArray(a) ? a.map(say).join() === say(b) : a === b || (a == null || a === '') && (b == null || b === '');
const less = (a, b) => a == null || b == null ? false : a instanceof Date || b instanceof Date ? D(a) < D(b) : a < b;
function run(e, get) {
  if ('v' in e) return e.v; const [x, y, z] = e.a;
  if (e.b) { const a = run(x, get); if (e.b === '&&' || e.b === 'and') return none(a) ? false : !none(run(y, get)); if (e.b === '||' || e.b === 'or') return none(a) ? !none(run(y, get)) : true; const b = run(y, get);
    switch (e.b) { case '==': return same(a, b); case '!=': return !same(a, b); case '<': return less(a, b); case '>': return less(b, a); case '<=': return less(a, b) || same(a, b); case '>=': return less(b, a) || same(a, b); case '+': return typeof a === 'string' || typeof b === 'string' || Array.isArray(a) ? say(a) + say(b) : (a ?? 0) + (b ?? 0); case '-': return a - b; case '*': return a * b; case '/': return b ? a / b : null; case '%': return a % b; default: return a ** b; } }
  if (e.f === 'if') return none(run(x, get)) ? z && run(z, get) : run(y, get); if (e.f === 'ifs') { for (let i = 0; i + 1 < e.a.length; i += 2) if (!none(run(e.a[i], get))) return run(e.a[i + 1], get); return e.a.length % 2 ? run(e.a.at(-1), get) : null; }
  if (e.f === 'prop') return get(say(run(x, get))); if (!Object.hasOwn(FN, e.f)) throw Error(`There is no function called ${e.f}`); return FN[e.f](...e.a.map(a => run(a, get)));
}
const cache = new Map();
/** Works a formula out for one row. get(name) returns the value of a property. Throws an Error that says what is wrong. */
export function formula(src, get) { if (!cache.has(src)) { let e; try { e = parse(src); } catch (x) { e = x; } cache.set(src, e); } const e = cache.get(src); if (e instanceof Error) throw e; const v = run(e, get); return typeof v === 'number' && !Number.isFinite(v) ? null : v; }
