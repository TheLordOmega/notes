// Everything mathematical that runs in the browser: evaluation, algebra, typesetting and graphs.
import { h, loadScript, loadCss, clamp, icon } from './util.js';

let M = null, N = null, K = null;
export async function loadMaths() {
  await Promise.all([loadScript('vendor/math.min.js'), loadScript('vendor/nerdamer.min.js'), loadKatex()]);
  if (!M) { M = window.math; N = window.nerdamer; M.import({ ln: x => M.log(x), arcsin: M.asin, arccos: M.acos, arctan: M.atan, sen: M.sin, nCr: M.combinations, nPr: M.permutations }, { override: false }); }
}
export const engines = () => ({ M, N });
export async function loadKatex() { loadCss('vendor/katex/katex.min.css'); await loadScript('vendor/katex/katex.min.js'); K = window.katex; }
export function tex(el, latex, display = false) { try { K.render(latex, el, { displayMode: display, throwOnError: false, output: 'html', strict: 'ignore' }); } catch { el.textContent = latex; } return el; }
/** Prose with $inline$ and $$display$$ maths, as a DOM fragment. */
export function mixed(s) {
  const f = document.createDocumentFragment();
  for (const p of String(s ?? '').split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/)) {
    if (/^\$\$/.test(p)) f.append(tex(h('div.mblock'), p.slice(2, -2), true)); else if (/^\$.+\$$/.test(p)) f.append(tex(h('span'), p.slice(1, -1))); else if (p) f.append(p);
  }
  return f;
}

const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9, '⁻': '-' };
const FN = 'sqrt|cbrt|asin|acos|atan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cot|ln|log10|log2|log|exp|abs|floor|ceil|round|sign|gcd|lcm|mod|min|max|mean|median|std|det|inv|transpose|integrate|defint|diff|limit|solve|factor|expand|simplify|sum|product|laplace|nCr|nPr|arcsin|arccos|arctan|factorial|cross|dot|norm|re|im|conj|arg';
/** Turn what people type (×, ÷, ², √9, 2πr) into what the engines read. */
export function norm(s) {
  return String(s).replace(/[×·⋅∙]/g, '*').replace(/÷/g, '/').replace(/[−–—]/g, '-').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, m => '^(' + [...m].map(c => SUP[c]).join('') + ')')
    .replace(/√\s*\(/g, 'sqrt(').replace(/√\s*([\w.]+)/g, 'sqrt($1)').replace(/π/g, ' pi ').replace(/∞/g, 'Infinity').replace(/θ/g, 'theta').replace(/°/g, ' deg').replace(/,(?=\d{3}(\D|$))(?<=\d,)/g, '')
    .replace(/(\d[\d.]*)\s*%\s*of\b/gi, '($1/100)*').replace(/(\d[\d.]*)\s*%(?!\s*[\d(a-z])/gi, '($1/100)').replace(/\|([^|]+)\|/g, 'abs($1)').replace(/\u00a0/g, ' ').trim();
}
const toTexExpr = s => { try { return M.parse(norm(s)).toTex({ parenthesis: 'auto', implicit: 'hide' }).replace(/~/g, '\\,').replace(/\\mathrm\{(\w)\}/g, '$1').replace(/:=/g, '=').replace(/(\d)\\cdot(?=\s*(\{\s*)?[a-z]|\\left\(|\\(sqrt|sin|cos|tan|ln|log|pi|theta)\b)/g, '$1'); } catch { return String(s).replace(/\*/g, '\\cdot '); } };
const CALLS = { integrate: (f, v = 'x') => `\\int ${f}\\,d${v}`, defint: (f, a, b, v = 'x') => `\\int_{${a}}^{${b}} ${f}\\,d${v}`, diff: (f, v = 'x') => `\\frac{d}{d${v}}\\left(${f}\\right)`, limit: (f, v, a) => `\\lim_{${v}\\to ${a}} ${f}`, solve: f => f, factor: f => f, expand: f => f, simplify: f => f };
const args = s => { const out = ['']; let d = 0; for (const c of s) { if ('([{'.includes(c)) d++; if (')]}'.includes(c)) d--; if (c === ',' && !d) out.push(''); else out[out.length - 1] += c; } return out.map(x => x.trim()); };
export const exprTex = s => { const c = s.trim().match(/^(\w+)\((.*)\)$/); if (c && CALLS[c[1]] && parses(s)) return CALLS[c[1]](...args(c[2]).map(exprTex)); const p = splitEq(norm(s)); return p.length > 1 ? p.map(toTexExpr).join(' = ') : toTexExpr(s); };
const splitEq = s => s.split(/(?<![<>!=])=(?!=)/).map(x => x.trim());
export function fmt(v) {
  if (v == null) return '';
  if (typeof v === 'number') { if (!isFinite(v)) return isNaN(v) ? 'undefined' : v > 0 ? '∞' : '−∞'; if (Math.abs(v) < 1e-12) return '0'; const r = Math.round(v); return Math.abs(v - r) < 1e-10 && Math.abs(v) < 1e15 ? String(r) : String(+v.toPrecision(8)); }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'function') return 'ƒ';
  return M.format(v, { precision: 7 });
}
/** Exact form for simple fractions and surds, shown next to the decimal. */
export function exact(v) {
  if (typeof v !== 'number' || !isFinite(v) || Math.abs(v - Math.round(v)) < 1e-10) return null;
  for (let d = 2; d <= 360; d++) { const n = v * d; if (Math.abs(n - Math.round(n)) < 1e-9 * d) return `\\frac{${Math.round(n)}}{${d}}`.replace(/\\frac\{-(\d+)\}/, '-\\frac{$1}'); }
  for (let d = 1; d <= 12; d++) { const q = v * v * d * d; if (q < 1e6 && Math.abs(q - Math.round(q)) < 1e-9 * Math.max(1, q)) { let r = Math.round(q), o = 1; for (let k = Math.floor(Math.sqrt(r)); k > 1; k--) if (r % (k * k) === 0) { r /= k * k; o = k; break; } const g = gcd(o, d), t = (o / g > 1 ? o / g : '') + `\\sqrt{${r}}`; return (v < 0 ? '-' : '') + (d / g > 1 ? `\\frac{${t}}{${d / g}}` : t); }
    const p = v / Math.PI * d; if (Math.abs(p - Math.round(p)) < 1e-10 && Math.abs(p) < 100) { const n = Math.round(p), a = Math.abs(n) === 1 ? '' : Math.abs(n); return (n < 0 ? '-' : '') + (d > 1 ? `\\frac{${a}\\pi}{${d}}` : `${a}\\pi`); } }
  return null;
}
const gcd = (a, b) => b ? gcd(b, a % b) : a;
const CAS = /\b(integrate|defint|diff|limit|solve|factor|expand|simplify|sum|product|laplace)\s*\(/;
const freeVars = s => { const out = new Set(); try { M.parse(s).traverse((n, path) => { if (n.isSymbolNode && !(path === 'fn') && !['pi', 'e', 'i', 'Infinity', 'deg', 'tau', 'phi'].includes(n.name) && !(n.name in M && typeof M[n.name] === 'function')) out.add(n.name); }); } catch { /* unparsable */ } return out; };
export const variables = s => { const v = new Set(); splitEq(norm(s)).forEach(p => freeVars(p).forEach(x => v.add(x))); return v; };
const subst = (s, scope) => s.replace(/[A-Za-z_]\w*/g, w => Object.hasOwn(scope, w) && typeof scope[w] === 'number' ? `(${scope[w]})` : w);

/** Evaluate one line. Returns {text, tex, value?, define?, eqs?} or null when it is not maths. */
export function evalLine(src, scope = {}, eqs = []) {
  let s = norm(src).replace(/[=?]\s*$/, '').trim(); if (!s) return null;
  try {
    if (CAS.test(s)) return casLine(s, scope);
    const def = s.match(/^([A-Za-z]\w*)\s*(\(([\w\s,]+)\))?\s*=\s*([^=]+)$/);
    if (def) {
      const rhs = def[4].trim(), v = freeVars(rhs); if (!def[2]) v.forEach(x => x in scope && v.delete(x));
      if (def[2]) { M.evaluate(`${def[1]}(${def[3]})=${rhs}`, scope); return { define: def[1], text: '', fn: rhs }; }
      if (!v.size) { const val = M.evaluate(rhs, scope); scope[def[1]] = val; return { define: def[1], value: val, text: /^-?[\d.]+$/.test(rhs) ? '' : fmt(val), tex: exact(val) }; }
      if (!v.has(def[1]) && v.size) return { eq: s, text: '' };
    }
    const parts = splitEq(s);
    if (parts.length === 2) { const vs = [...variables(s)].filter(x => !(x in scope)); if (!vs.length) { const [a, b] = parts.map(p => M.evaluate(p, scope)); return { text: Math.abs(a - b) < 1e-9 ? 'true' : 'false' }; } return { eq: s, solveFor: vs[0], ...(vs.length === 1 ? solveOne(subst(s, scope), vs[0]) : { text: '' }) }; }
    if (parts.length > 2) return null;
    if (/^[A-Za-z]$/.test(s) && !(s in scope) && eqs.length) { const r = solveSystem(eqs.map(e => subst(e, scope)), s); if (r) return r; }
    if (/\d\s*[a-z]+.*\b(to|in)\b\s*[a-z]/i.test(s)) { const u = M.evaluate(s.replace(/\bin\b/, 'to')); return { value: u, text: fmt(u) }; }
    const un = [...freeVars(s)].filter(x => !(x in scope));
    if (un.length) { if (/^[A-Za-z]{2,}$/.test(s)) return null; const r = N(subst(s, scope)); const t = r.toString(); return { text: pretty(t), tex: tidy(r), sym: t }; }
    const v = M.evaluate(s, scope); if (v === undefined || typeof v === 'function') return null;
    return { value: v, text: fmt(v), tex: typeof v === 'number' ? exact(v) : null };
  } catch { return null; }
}
const tidy = r => r.toTeX().replace(/\\mathrm\{log\}/g, '\\ln').replace(/\\mathrm\{a(sin|cos|tan)\}/g, '\\arc$1').replace(/\\mathrm\{(sin|cos|tan|sec|csc|cot|sinh|cosh|tanh)\}/g, '\\$1').replace(/(\d) \\cdot (?=[a-z\\])/g, '$1 ').replace(/ \\cdot (?=[a-z(\\])/g, '\\,').replace(/(e\^\{(?:[^{}]|\{[^{}]*\})*\}|\\(?:sin|cos|tan|ln)\\left\((?:[^()]|\([^()]*\))*\\right\))\\,([a-z](?:\^\{\d+\})?)(?![a-z{^])/g, '$2 $1');
const pretty = t => t.replace(/\*/g, '·').replace(/sqrt/g, '√');
function casLine(s, scope) {
  s = subst(s, scope);
  const inner = s.match(/^solve\((.*)\)$/);
  if (inner) { const i = inner[1].lastIndexOf(','); const body = i > 0 ? inner[1].slice(0, i) : inner[1], v = i > 0 ? inner[1].slice(i + 1).trim() : [...variables(body)][0]; return solveOne(/=/.test(body) ? body : body + '=0', v); }
  const r = N(s.replace(/\bln\(/g, 'log(')); let out = r.toString();
  if (/\b(integrate|defint|limit)\(/.test(out)) { const d = s.match(/^defint\((.*)\)$/); if (d) { const v = numInt(d[1]); if (v != null) return { text: fmt(v), value: v, approx: true }; } return null; }
  const dec = r.evaluate().text('decimals'), num = Number(dec);
  if (Number.isFinite(num)) return { value: num, text: fmt(num), tex: tidy(r).length < 60 ? tidy(r) : exact(num) };
  return { text: pretty(out), tex: tidy(r) + (/^(integrate)\(/.test(s) ? ' + C' : ''), sym: out };
}
function numInt(args) { try { const [f, a, b, v] = args.split(/,(?![^(]*\))/); const c = M.compile(f), n = 2000, A = M.evaluate(a), B = M.evaluate(b), w = (B - A) / n; let t = 0; for (let i = 0; i <= n; i++) t += c.evaluate({ [v.trim()]: A + i * w }) * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2); return isFinite(t) ? t * w / 3 : null; } catch { return null; } }
/** Solve one equation for one variable: exact roots first, then every real root a scan can find. */
export function solveOne(eq, v) {
  const [l, r] = splitEq(eq); const f = r === undefined ? l : `(${l})-(${r})`; let roots = [], exacts = [], complex = [], period = false;
  try { if (heavy(f)) throw 0; const sol = N.solve(f.replace(/\bln\(/g, 'log('), v); sol.each ? sol.each(x => push(x)) : [].concat(sol.symbol?.elements || sol).forEach(push); } catch { /* fall through to the scan */ }
  function push(x) { const t = x.toString(); const e = N(t); let n = NaN; try { const d = e.evaluate().text('decimals'); n = /i/.test(d.replace(/sin|pi/g, '')) ? NaN : Number(d); if (isNaN(n)) complex.push(tidy(e)); } catch { return; } if (!isNaN(n)) { roots.push(n); exacts.push(tidy(e)); } else if ([...freeVars(t)].filter(q => q !== 'i').length) exacts.push(tidy(e)); }
  const only = [...freeVars(f)]; const poly = !/[a-z]{2,}\(|\/.*\b/i.test(f);
  if (only.length === 1) {
    const g = (() => { try { const c = M.compile(f); return x => { const y = c.evaluate({ [v]: x }); return typeof y === 'number' ? y : NaN; }; } catch { return null; } })();
    if (g) {
      const good = roots.map((x, i) => [x, exacts[i]]).filter(([x]) => Math.abs(g(x)) < 1e-6 * Math.max(1, Math.abs(x) ** 2)); // the algebra engine can return stray numeric roots
      const found = scan(g, poly ? 100 : 20);
      const add = found.filter(x => !good.some(([y]) => Math.abs(x - y) < 1e-6));
      if (!poly || !good.length || add.length) add.slice(0, 8).forEach(x => good.push([x, exact(x) || fmt(x)]));
      good.sort((a, b) => a[0] - b[0]); for (let i = good.length - 1; i > 0; i--) if (Math.abs(good[i][0] - good[i - 1][0]) < 1e-7 * Math.max(1, Math.abs(good[i][0]))) good.splice(i, 1); roots = good.map(x => x[0]);
      exacts = good.map(([x, t]) => String(t).length > 42 || /\d{7,}/.test(t) ? exact(x) || fmt(x) : t);
      const [q0, q1, qm, q2, q3] = [0, 1, -1, 2, 3].map(g), A = (q1 + qm) / 2 - q0, B = (q1 - qm) / 2, D = B * B - 4 * A * q0; complex = [];
      if (!roots.length && Math.abs(A) > 1e-12 && D < 0 && [[2, q2], [3, q3]].every(([x, y]) => Math.abs(A * x * x + B * x + q0 - y) < 1e-8)) { const re = -B / (2 * A), im = Math.sqrt(-D) / Math.abs(2 * A), t = x => exact(x) || fmt(x), z = im === 1 ? '' : t(im); return { text: `${v} = ${re ? fmt(re) : ''} ± ${fmt(im)}i`, tex: `${v} = ${re ? t(re) : ''} \\pm ${z}i`, roots: [] }; }
      if (roots.length === 2 && Math.abs(A) > 1e-12 && [A, B, q0].every(x => Math.abs(x - Math.round(x)) < 1e-9 && Math.abs(x) < 1e5) && [[2, q2], [3, q3]].every(([x, y]) => Math.abs(A * x * x + B * x + q0 - y) < 1e-8) && Math.round(Math.sqrt(D)) ** 2 !== Math.round(D)) exacts = surds(Math.round(A), Math.round(B), Math.round(D));
      if (/\b(sin|cos|tan)\(/.test(f) && roots.length > 3) { const keep = good.map((x, i) => i).filter(i => roots[i] > -1e-9 && roots[i] < 2 * Math.PI); if (keep.length) { roots = keep.map(i => roots[i]); exacts = keep.map(i => exacts[i]); period = true; } }
    }
  }
  if (!exacts.length && complex.length) return { text: `${v}: complex roots`, tex: complex.filter(c => c.length < 90).map(c => `${v} = ${c}`).join(',\\; ') || '\\text{complex roots}', roots: [] };
  if (!exacts.length) return { text: 'no real solution', tex: '\\text{no real solution}', roots: [] };
  return { text: roots.length ? roots.map(x => `${v} = ${fmt(x)}`).join(' or ') : exacts.map(x => `${v} = ${x}`).join(' or '), tex: exacts.map(x => `${v} = ${x}`).join(',\\quad ') + (period ? '\\quad (0 \\le ' + v + ' < 2\\pi)' : ''), roots, approx: roots.some(x => !Number.isInteger(+fmt(x))) };
}
/** Both roots of a quadratic as (p ± k√r)/q, smaller root first. */
function surds(A, B, D) { let k = 1, r = D; for (let d = Math.floor(Math.sqrt(D)); d > 1; d--) if (r % (d * d) === 0) { k = d; r /= d * d; break; } let p = -B, q = 2 * A; if (q < 0) { p = -p; q = -q; } const g = gcd(gcd(Math.abs(p), k), q); p /= g; k /= g; q /= g; return ['-', '+'].map(s => { const t = (p || '') + (p || s === '-' ? s : '') + (k === 1 ? '' : k) + `\\sqrt{${r}}`; return q === 1 ? t : `\\frac{${t}}{${q}}`; }); }
function scan(g, R) { const out = [], n = 4000; let px = -R - 1e-3, py = g(px); for (let i = 1; i <= n; i++) { const x = -R - 1e-3 + 2 * R * i / n + 7e-7, y = g(x); if (isFinite(py) && isFinite(y) && py * y <= 0) { let a = px, b = x, fa = py; for (let k = 0; k < 70; k++) { const m = (a + b) / 2, fm = g(m); if (fa * fm <= 0) b = m; else { a = m; fa = fm; } } if (Math.abs(g(a)) < 1e-5 * Math.max(1, Math.abs(py) + Math.abs(y))) { const z = Math.abs(a - Math.round(a)) < 1e-9 ? Math.round(a) : a; if (!out.some(o => Math.abs(o - z) < 1e-7)) out.push(z); } } px = x; py = y; } return out; }
export function solveSystem(eqs, want) {
  const vs = new Set(); eqs.forEach(e => variables(e).forEach(v => vs.add(v)));
  if (eqs.length === 1) return want && !vs.has(want) ? null : solveOne(eqs[0], want || [...vs][0]);
  try {
    const use = eqs.slice(-vs.size); const r = N.solveEquations(use.map(e => e.replace(/\bln\(/g, 'log('))), all = (Array.isArray(r[0]) ? r : [r]).flatMap(x => Array.isArray(x) && x.length === 2 ? [x] : []);
    const pick = want ? all.filter(([k]) => k === want) : all; if (!pick.length) return null;
    const L = pick.map(([k, v]) => [k, Number(N(String(v)).evaluate().text('decimals'))]);
    return { text: L.map(([k, v]) => `${k} = ${fmt(v)}`).join(', '), tex: L.map(([k, v]) => `${k} = ${exact(v) || fmt(v)}`).join(',\\quad '), value: L.length === 1 ? L[0][1] : undefined };
  } catch { return null; }
}
/** Brackets to a big power multiply out to thousands of terms and would freeze the page. */
const heavy = s => [...s.matchAll(/\(([^()]*)\)\^\(?(\d+)/g)].some(([, t, n]) => { let c = 1; const k = (t.match(/[+-]/g) || []).length; for (let i = 1; i <= k; i++) c *= (+n + i) / i; return c > 200; });
/** Named operations for the maths panel. */
export function operate(op, src, v = 'x') {
  const s = norm(src), parts = splitEq(s), one = parts.length > 1 ? `(${parts[0]})-(${parts[1]})` : s; if (heavy(s)) return null;
  try {
    if (op === 'solve') { const list = s.split(/[;\n]| and /).map(x => x.trim()).filter(Boolean); return list.length > 1 ? solveSystem(list) : solveOne(parts.length > 1 ? s : s + '=0', v); }
    if (op === 'evaluate') return evalLine(s, {});
    const fn = { simplify: `simplify(${one})`, factor: `factor(${one})`, expand: `expand(${one})`, diff: `diff(${one},${v})`, integrate: `integrate(${one},${v})` }[op];
    const r = N(fn.replace(/\bln\(/g, 'log(')); const t = r.toString();
    if (t.startsWith(op + '(')) return null;
    return { text: pretty(t), sym: t, tex: tidy(r) + (op === 'integrate' ? ' + C' : '') };
  } catch { return null; }
}
/** False when an answer only repeats the question, as for 3x + 5 =. */
const bare = s => s.replace(/[\s*·]/g, '');
export const worth = (e, r) => typeof r.value === 'number' || r.roots?.length > 0 || !/^[a-z]\w*$/i.test(r.text) && /\d|\[/.test(r.text) && !/[a-z]/i.test(r.text.replace(/\b(pi|sqrt|e|i)\b/g, '')) || /\b[a-z]{3,}\(/i.test(e) || /\(/.test(e) && bare(r.text).length < bare(e).length || r.value?.units;
export const parses = s => { try { const p = splitEq(norm(s)); p.forEach(x => M.parse(x)); return true; } catch { return false; } };

/* ---------- graphs ---------- */
export const GCOL = ['#0A84FF', '#FF453A', '#30B158', '#BF5AF2', '#FF9F0A', '#40C8E0'];
/** Classify a row: y=f(x), x=c, implicit, polar r(theta), parametric (x(t), y(t)), a point list, or a surface z=f(x,y). */
function compileRow(src) {
  const s = norm(src); if (!s) return null;
  const par = s.match(/^\(\s*(.+?)\s*,\s*([^,]+)\s*\)$/);
  if (par) { const a = M.compile(par[1]), b = M.compile(par[2]), v = new Set([...freeVars(par[1]), ...freeVars(par[2])]); return v.has('t') ? { t: 'par', vars: [...v].filter(x => x !== 't'), f: (t, k) => [num(a, { ...k, t }), num(b, { ...k, t })] } : { t: 'pt', vars: [...v], f: k => [num(a, k), num(b, k)] }; }
  const p = splitEq(s), ineq = s.match(/^(.+?)(<=|>=|<|>)(.+)$/);
  if (ineq) { const c = M.compile(`(${ineq[1]})-(${ineq[3]})`), v = freeVars(`(${ineq[1]})-(${ineq[3]})`), g = ineq[2][0] === '<' ? -1 : 1; return { t: 'ineq', vars: [...v].filter(x => x !== 'x' && x !== 'y'), f: (x, y, k) => g * num(c, { ...k, x, y }) }; }
  let body = p.length > 1 ? null : p[0];
  if (p.length === 2) { if (/^(y|f\(x\)|g\(x\)|h\(x\))$/.test(p[0].replace(/\s/g, ''))) body = p[1]; else if (/^(y)$/.test(p[1])) body = p[0]; }
  if (p[0] === 'z' && p[1]) { const c = M.compile(p[1]); return { t: 'surf', vars: [...freeVars(p[1])].filter(x => x !== 'x' && x !== 'y'), f: (x, y, k) => num(c, { ...k, x, y }) }; }
  if (/^r$/.test(p[0]) && p[1]) { const c = M.compile(p[1]); return { t: 'polar', vars: [...freeVars(p[1])].filter(x => x !== 'theta' && x !== 't'), f: (t, k) => { const r = num(c, { ...k, theta: t, t }); return [r * Math.cos(t), r * Math.sin(t)]; } }; }
  if (body && !freeVars(body).has('y')) { const c = M.compile(body); return { t: 'fn', vars: [...freeVars(body)].filter(x => x !== 'x'), f: (x, k) => num(c, { ...k, x }) }; }
  const e = p.length === 2 ? `(${p[0]})-(${p[1]})` : p[0], c = M.compile(e);
  return { t: 'imp', vars: [...freeVars(e)].filter(x => x !== 'x' && x !== 'y'), f: (x, y, k) => num(c, { ...k, x, y }) };
}
const num = (c, s) => { try { const v = c.evaluate(s); return typeof v === 'number' ? v : NaN; } catch { return NaN; } };
/** Interactive graph. spec = {rows:[{s,c,off?}], k:{a:1}, v:[cx,cy,span], rot:[az,el]}; onchange fires when the person edits it. */
export function graph(spec, { onchange, compact } = {}) {
  spec.rows ||= []; spec.k ||= {}; spec.v ||= [0, 0, 20]; spec.rot ||= [0.7, 0.55];
  const cv = h('canvas'), info = h('div.gtip', { hidden: true }), rowsEl = h('div.grows'), slid = h('div.gslid');
  const plot = h('div.gplot', {}, cv, info, h('div.gzoom', {}, h('button', { type: 'button', 'aria-label': 'Zoom in', onclick: () => zoom(0.6) }, icon('plus', 16)), h('button', { type: 'button', 'aria-label': 'Zoom out', onclick: () => zoom(1 / 0.6) }, icon('minus', 16))));
  const el = h('div.graph' + (compact ? '.compact' : ''), {}, plot, !compact && h('div.gside', {}, rowsEl, slid));
  let comp = [], W = 0, H = 0, trace = null;
  const save = () => onchange?.(spec);
  const zoom = f => { spec.v[2] = clamp(spec.v[2] * f, 1e-4, 1e6); draw(); save(); };
  function recompile() {
    comp = spec.rows.map(r => { try { return r.s.trim() ? compileRow(r.s) : null; } catch { return { bad: true }; } });
    const need = new Set(comp.flatMap(c => c?.vars || [])); for (const v of need) spec.k[v] ??= 1; for (const v of Object.keys(spec.k)) if (!need.has(v)) delete spec.k[v];
    if (compact) return;
    slid.replaceChildren(...Object.keys(spec.k).map(v => { const out = h('output', {}, fmt(spec.k[v])); return h('label.gk', {}, h('i', {}, v), h('input', { type: 'range', min: Math.min(-10, spec.k[v]), max: Math.max(10, spec.k[v]), step: 0.1, value: spec.k[v], 'aria-label': 'Value of ' + v, oninput: e => { spec.k[v] = +e.target.value; out.textContent = fmt(spec.k[v]); draw(); }, onchange: save }), out); }));
  }
  function rows() {
    if (compact) return;
    rowsEl.replaceChildren(...spec.rows.map((r, i) => { const inp = h('input', { value: r.s, placeholder: 'y = x^2', 'aria-label': 'Equation ' + (i + 1), autocapitalize: 'off', autocomplete: 'off', spellcheck: false, oninput: e => { r.s = e.target.value; recompile(); inp.classList.toggle('bad', !!comp[i]?.bad); draw(); }, onchange: save, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); add(); } } });
      return h('div.grow', {}, h('button.gdot', { type: 'button', 'aria-label': r.off ? 'Show' : 'Hide', style: { '--c': r.c }, onclick: e => { r.off = !r.off; e.currentTarget.classList.toggle('off', r.off); draw(); save(); } }), inp, h('button.gx', { type: 'button', 'aria-label': 'Remove equation', onclick: () => { spec.rows.splice(i, 1); rows(); recompile(); draw(); save(); } }, icon('close', 14))); }),
      h('button.gadd', { type: 'button', onclick: add }, icon('plus', 16), 'Add equation'));
  }
  function add() { spec.rows.push({ s: '', c: GCOL[spec.rows.length % GCOL.length] }); rows(); recompile(); rowsEl.querySelectorAll('input')[spec.rows.length - 1].focus(); }
  function draw() {
    if (!W) return;
    const d = Math.min(devicePixelRatio || 1, 2), css = getComputedStyle(el); cv.width = W * d; cv.height = H * d; const c = cv.getContext('2d'); c.scale(d, d);
    const ink = css.getPropertyValue('--gink') || '#333', gridc = css.getPropertyValue('--ggrid') || '#e5e5ea', bg = css.getPropertyValue('--gbg') || '#fff';
    if (comp.some((r, i) => r?.t === 'surf' && !spec.rows[i].off)) return draw3(c, ink, gridc);
    const [cx, cy, sp] = spec.v, u = W / sp, X = x => W / 2 + (x - cx) * u, Y = y => H / 2 - (y - cy) * u, x0 = cx - sp / 2, x1 = cx + sp / 2, y0 = cy - H / 2 / u, y1 = cy + H / 2 / u;
    const raw = sp / (W / 70), mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw);
    c.font = '11px -apple-system, Inter, system-ui, sans-serif'; c.lineWidth = 1; c.strokeStyle = gridc; c.beginPath();
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { c.moveTo(X(x), 0); c.lineTo(X(x), H); } for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { c.moveTo(0, Y(y)); c.lineTo(W, Y(y)); } c.stroke();
    c.strokeStyle = ink; c.globalAlpha = .7; c.beginPath(); c.moveTo(X(0), 0); c.lineTo(X(0), H); c.moveTo(0, Y(0)); c.lineTo(W, Y(0)); c.stroke(); c.globalAlpha = 1;
    c.fillStyle = ink; c.strokeStyle = bg; c.lineWidth = 3; c.lineJoin = 'round'; const lab = (t, x, y) => { c.strokeText(t, x, y); c.fillText(t, x, y); };
    const ax = clamp(X(0), 4, W - 30), ay = clamp(Y(0), 0, H - 16);
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) if (Math.abs(x) > step / 2) { c.textAlign = 'center'; lab(fmt(+x.toPrecision(10)), X(x), ay + 13); } c.textAlign = 'left';
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) if (Math.abs(y) > step / 2) lab(fmt(+y.toPrecision(10)), ax + 4, Y(y) + 4);
    comp.forEach((r, i) => {
      if (!r || r.bad || spec.rows[i].off) return; const k = spec.k; c.strokeStyle = c.fillStyle = spec.rows[i].c; c.lineWidth = 2.4; c.lineJoin = c.lineCap = 'round'; c.beginPath();
      if (r.t === 'fn') { let pen = false, py = 0; for (let px = 0; px <= W; px += 1) { const y = r.f(x0 + px / u, k), Yp = Y(y); if (!isFinite(y) || Math.abs(Yp) > 1e5) { pen = false; continue; } if (pen && Math.abs(Yp - py) > H * 1.5) pen = false; pen ? c.lineTo(px, Yp) : c.moveTo(px, Yp); pen = true; py = Yp; } c.stroke(); }
      else if (r.t === 'polar' || r.t === 'par') { const T = r.t === 'polar' ? 12 * Math.PI : 4 * Math.PI, a = r.t === 'polar' ? 0 : -T / 2, n = 2400; let pen = false; for (let j = 0; j <= n; j++) { const [x, y] = r.f(a + T * j / n, k); if (!isFinite(x + y)) { pen = false; continue; } pen ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)); pen = true; } c.stroke(); }
      else if (r.t === 'pt') { const [x, y] = r.f(k); c.arc(X(x), Y(y), 5, 0, 7); c.fill(); }
      else { const g = r.t === 'ineq' ? 5 : 4, nx = Math.ceil(W / g) + 1, ny = Math.ceil(H / g) + 1, F = new Float64Array(nx * ny); for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) F[b * nx + a] = r.f(x0 + a * g / u, y1 - b * g / u, k);
        if (r.t === 'ineq') { c.globalAlpha = .22; for (let b = 0; b < ny; b++) { let s = -1; for (let a = 0; a <= nx; a++) { const on = a < nx && F[b * nx + a] > 0; if (on && s < 0) s = a; if (!on && s >= 0) { c.fillRect(s * g - g / 2, b * g - g / 2, (a - s) * g, g); s = -1; } } } c.globalAlpha = 1; }
        for (let b = 0; b < ny - 1; b++) for (let a = 0; a < nx - 1; a++) { const q = [F[b * nx + a], F[b * nx + a + 1], F[(b + 1) * nx + a + 1], F[(b + 1) * nx + a]], P = []; const L = (m, n) => q[m] / (q[m] - q[n]); if (q[0] * q[1] < 0) P.push([(a + L(0, 1)) * g, b * g]); if (q[1] * q[2] < 0) P.push([(a + 1) * g, (b + L(1, 2)) * g]); if (q[3] * q[2] < 0) P.push([(a + L(3, 2)) * g, (b + 1) * g]); if (q[0] * q[3] < 0) P.push([a * g, (b + L(0, 3)) * g]); if (P.length >= 2 && Math.max(...q.map(Math.abs)) < 1e6) { c.moveTo(...P[0]); c.lineTo(...P[1]); } } c.stroke(); }
    });
    if (trace) { const r = comp[trace.i]; if (r?.t === 'fn') { const y = r.f(trace.x, spec.k); if (isFinite(y)) { c.fillStyle = spec.rows[trace.i].c; c.beginPath(); c.arc(X(trace.x), Y(y), 5.5, 0, 7); c.fill(); c.strokeStyle = bg; c.lineWidth = 2; c.stroke(); info.hidden = false; info.textContent = `${trace.tag ? trace.tag + ' ' : ''}(${fmt(+trace.x.toPrecision(5))}, ${fmt(+y.toPrecision(5))})`; info.style.transform = `translate(${clamp(X(trace.x) + 10, 4, W - 150)}px, ${clamp(Y(y) - 32, 4, H - 30)}px)`; } } } else info.hidden = true;
  }
  function draw3(c, ink, gridc) {
    const n = 30, sp = spec.v[2], [az, elv] = spec.rot, ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(elv), se = Math.sin(elv), S = Math.min(W, H) / sp * 0.62;
    const pr = (x, y, z) => { const a = x * ca - y * sa, b = x * sa + y * ca; return [W / 2 + a * S, H / 2 - (z * ce + b * se * 0.9) * S + 0, b * ce - z * se]; };
    c.strokeStyle = ink; c.globalAlpha = .55; c.fillStyle = ink; c.font = '12px Inter, sans-serif'; [[1, 0, 0, 'x'], [0, 1, 0, 'y'], [0, 0, 1, 'z']].forEach(([x, y, z, t]) => { const a = pr(-x * sp / 2, -y * sp / 2, -z * sp / 2), b = pr(x * sp / 2, y * sp / 2, z * sp / 2); c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.fillText(t, b[0] + 5, b[1]); }); c.globalAlpha = 1;
    comp.forEach((r, i) => { if (r?.t !== 'surf' || spec.rows[i].off) return; const V = [], q = []; let lo = 1 / 0, hi = -1 / 0; for (let a = 0; a <= n; a++) for (let b = 0; b <= n; b++) { const x = (a / n - .5) * sp, y = (b / n - .5) * sp, z = r.f(x, y, spec.k); if (Math.abs(z) < sp) { lo = Math.min(lo, z); hi = Math.max(hi, z); } V.push([z, ...pr(x, y, clamp(z, -sp, sp))]); }
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const p = [V[a * (n + 1) + b], V[(a + 1) * (n + 1) + b], V[(a + 1) * (n + 1) + b + 1], V[a * (n + 1) + b + 1]]; if (p.every(v => isFinite(v[0]) && Math.abs(v[0]) <= sp)) q.push([p.reduce((s, v) => s + v[3], 0), p]); }
      q.sort((a, b) => b[0] - a[0]); for (const [, p] of q) { const t = clamp((p[0][0] - lo) / (hi - lo || 1), 0, 1); c.fillStyle = `hsl(${220 - 190 * t} 80% ${48 + 10 * t}%)`; c.strokeStyle = 'rgba(0,0,0,.18)'; c.lineWidth = .6; c.beginPath(); p.forEach((v, j) => j ? c.lineTo(v[1], v[2]) : c.moveTo(v[1], v[2])); c.closePath(); c.fill(); c.stroke(); } });
    info.hidden = true;
  }
  const is3 = () => comp.some((r, i) => r?.t === 'surf' && !spec.rows[i].off);
  const pts = new Map(); let last = null, moved = false;
  plot.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; e.stopPropagation(); plot.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.offsetX, e.offsetY]); last = null; moved = false; });
  const local = e => { const r = plot.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  plot.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse') hover(...local(e)); return; }
    e.stopPropagation(); pts.set(e.pointerId, local(e)); const P = [...pts.values()], m = [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length], D = P.length > 1 ? Math.hypot(P[0][0] - P[1][0], P[0][1] - P[1][1]) : 0;
    if (last && last.n === P.length) { const dx = m[0] - last.m[0], dy = m[1] - last.m[1]; if (Math.hypot(dx, dy) > 1) moved = true; if (is3()) { spec.rot[0] += dx * .01; spec.rot[1] = clamp(spec.rot[1] + dy * .01, -1.5, 1.5); } else { spec.v[0] -= dx * spec.v[2] / W; spec.v[1] += dy * spec.v[2] / W; } if (D && last.D) spec.v[2] = clamp(spec.v[2] * last.D / D, 1e-4, 1e6); draw(); }
    last = { m, D, n: P.length };
  });
  const up = e => { if (!pts.delete(e.pointerId)) return; e.stopPropagation(); last = null; if (!moved && e.type === 'pointerup') hover(...local(e)); else if (moved) save(); };
  plot.addEventListener('pointerup', up); plot.addEventListener('pointercancel', up); plot.addEventListener('pointerleave', () => { if (!pts.size) { trace = null; draw(); } });
  plot.addEventListener('wheel', e => { e.preventDefault(); e.stopPropagation(); const [mx, my] = local(e), f = Math.exp(clamp(e.deltaY, -60, 60) * .004), u = spec.v[2] / W; if (!is3()) { spec.v[0] += (mx - W / 2) * u * (1 - f); spec.v[1] -= (my - H / 2) * u * (1 - f); } spec.v[2] *= f; draw(); saveSoon(); }, { passive: false });
  let st; const saveSoon = () => { clearTimeout(st); st = setTimeout(save, 400); };
  function hover(px, py) { // nearest curve; snaps to intercepts, crossings and turning points
    const [cx, cy, sp] = spec.v, u = W / sp, x = cx + (px - W / 2) / u, y = cy - (py - H / 2) / u; let best = null;
    comp.forEach((r, i) => { if (r?.t !== 'fn' || spec.rows[i].off) return; const d = Math.abs(r.f(x, spec.k) - y) * u; if (d < 40 && (!best || d < best.d)) best = { d, i, x }; });
    if (best) { const f = z => comp[best.i].f(z, spec.k), w = 9 / u; const near = (g, tag) => { let a = x - w, b = x + w, fa = g(a), fb = g(b); if (!(fa * fb < 0)) return; for (let j = 0; j < 50; j++) { const m = (a + b) / 2; g(a) * g(m) <= 0 ? b = m : a = m; } best.x = Math.abs(a) < 1e-9 ? 0 : a; best.tag = tag; }; if (Math.abs(x) < w) { best.x = 0; best.tag = 'y-intercept'; } const e = 1e-4 * sp / 20; near(z => (f(z + e) - f(z - e)) / (2 * e), 'Turning point'); near(f, 'Root'); comp.forEach((r, j) => { if (j !== best.i && r?.t === 'fn') near(z => f(z) - r.f(z, spec.k), 'Crossing'); }); }
    trace = best; draw();
  }
  const ro = new ResizeObserver(() => { const w = plot.clientWidth, hh = plot.clientHeight; if (w && hh && (w !== W || hh !== H)) { W = w; H = hh; draw(); } }); ro.observe(plot);
  loadMaths().then(() => { recompile(); rows(); draw(); });
  return { el, draw, spec, destroy: () => ro.disconnect(), refresh: () => { recompile(); rows(); draw(); }, image: () => cv };
}
