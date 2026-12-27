// Turns the LaTeX that the handwriting reader writes into the calculator syntax the maths engine reads.
const TOK = /\\begin\{matrix\}|\\end\{matrix\}|\\\\|\\mathbb\{\w\}|\\[a-zA-Z]+|\\.|\d+(?:\.\d+)?|\.\d+|\S/g;
const FN = ['arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'sin', 'cos', 'tan', 'sec', 'csc', 'cosec', 'cot', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'gcd'].sort((a, b) => b.length - a.length);
const INV = { sin: 'asin', cos: 'acos', tan: 'atan' }, NAME = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', cosec: 'csc' };
const REL = { '=': '=', '<': '<', '>': '>', '\\le': '<=', '\\ge': '>=', '\\leq': '<=', '\\geq': '>=', '\\approx': '=', '\\equiv': '=' };
const GREEK = /^\\(alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|rho|sigma|tau|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Sigma|Phi|Psi|Omega)$/;
class Bad extends Error {}

/** LaTeX for one line -> calculator syntax, or null when the line is not something the engine can work with. */
export function latexToExpr(src) {
  let s = String(src || '').replace(/\\(left|right|big|Big|displaystyle|quad|qquad|,|;|!|:)(?![a-zA-Z])/g, ' ').replace(/\\mathrm|\\operatorname|\\text/g, '').replace(/−/g, '-');
  s = s.replace(/(\d)\s+(?=[\d.])/g, '$1').replace(/(\.)\s+(?=\d)/g, '$1');
  if ((s.match(/x/gi) || []).length && !/x(?!\s*\d)|(?<!\d\s*)x/i.test(s)) s = s.replace(/x/gi, '\\times '); // 3x4 with no other x on the line is a multiplication sign
  const T = s.match(TOK) || []; let i = 0;
  const peek = k => T[i + (k || 0)], eat = t => { if (T[i] !== t) throw new Bad('wanted ' + t); i++; };
  const group = () => { if (peek() === '{') { i++; const r = line('}'); eat('}'); return r; } const t = T[i++]; if (t === undefined) throw new Bad('end'); return /^[\d.]+$|^[a-z]$/i.test(t) ? t : GREEK.test(t) ? t.slice(1) : t === '\\pi' ? 'pi' : t === '\\infty' ? 'Infinity' : (() => { throw new Bad(t); })(); };
  const raw = () => { eat('{'); const a = i; let d = 1; while (i < T.length && d) { if (T[i] === '{') d++; if (T[i] === '}') d--; i++; } return T.slice(a, i - 1).join(''); };
  const fnAt = () => { let w = ''; for (let k = 0; k < 6 && /^[a-z]$/.test(T[i + k] || ''); k++) w += T[i + k]; const c = (T[i] || '').match(/^\\([a-z]+)$/)?.[1]; if (c && FN.includes(c)) return [c, 1]; const f = FN.find(f => w.startsWith(f)); return f ? [f, f.length] : null; };
  const stop = t => t === undefined || /^[+\-,;})\]]$/.test(t) || t === '\\}' || t === '\\\\' || t === '&' || t === '\\end{matrix}' || t in REL || t === '\\pm';
  const isMul = t => t === '*' || t === '\\cdot' || t === '\\times' || t === '\\ast' || t === '\\bullet', isDiv = t => t === '/' || t === '\\div';
  let bars = 0;
  function line(end) { // sums, commas and relations
    let o = ''; while (i < T.length && T[i] !== end) { const t = T[i]; if (t in REL) { o += REL[t]; i++; } else if (t === ',' || t === ';') { o += t; i++; } else if (/^[\\&]$|^\\\\$|^\\end/.test(t)) break; else { const at = i; o += sum(end); if (i === at) throw new Bad(t); } } return o;
  }
  function sum(end) { let o = ''; while (i < T.length) { const t = T[i]; if (t === '+' || t === '-') { o += t; i++; continue; } if (t === '|' && bars) break; if (t === end || stop(t)) break; o += term(); } return o; }
  function term() { let o = factor(); for (;;) { const t = peek(); if (isMul(t)) { i++; o += '*' + signed(); } else if (isDiv(t)) { i++; o += '/' + signed(); } else if (stop(t) || (t === '|' && bars)) return o; else { const f = factor(); o += '*' + f; } } }
  const signed = () => peek() === '-' ? (i++, '(-' + factor() + ')') : factor();
  function factor() { let b = base(); for (;;) { const t = peek(); if (t === '^') { i++; if (peek() === '{' && peek(1) === '\\circ' && peek(2) === '}') { i += 3; b = `(${b} deg)`; continue; } if (peek() === '\\circ') { i++; b = `(${b} deg)`; continue; } if (peek() === '{' && peek(1) === '\\prime') throw new Bad('prime'); b += '^(' + group() + ')'; } else if (t === '!') { i++; b += '!'; } else return b; } }
  const until = stopAt => { let o = ''; const n = T.length; while (i < n && !stopAt()) { const t = T[i]; if (t === '+' || t === '-') { o += t; i++; } else if (stop(t)) break; else { let q = factor(); while (i < n && !stopAt() && !stop(peek())) { if (isMul(peek())) { i++; q += '*' + signed(); } else if (isDiv(peek())) { i++; q += '/' + signed(); } else q += '*' + factor(); } o += q; } } return o; };
  const limits = () => { let a, b; for (let k = 0; k < 2; k++) { if (peek() === '_') { i++; a = group(); } else if (peek() === '^') { i++; b = group(); } } return [a, b]; };
  function base() {
    const t = T[i]; if (t === undefined) throw new Bad('end');
    if (/^[\d.]+$/.test(t)) { i++; return t; }
    if (t === '(' || t === '[' || t === '\\{') { i++; const c = { '(': ')', '[': ']', '\\{': '\\}' }[t], sv = bars; bars = 0; const r = line(c); eat(c); bars = sv; return /^\[.*\]$/.test(r) ? r : '(' + r + ')'; }
    if (t === '{') return '(' + group() + ')';
    if (t === '|' || t === '\\vert') { i++; bars++; const r = sum('|'); bars--; if (T[i] !== '|' && T[i] !== '\\vert') throw new Bad('|'); i++; return 'abs(' + r + ')'; }
    if (t === '\\begin{matrix}') { i++; const R = [[]]; while (peek() !== '\\end{matrix}') { if (i >= T.length) throw new Bad('matrix'); if (peek() === '&') { i++; continue; } if (peek() === '\\\\') { i++; R.push([]); continue; } const a = i; R.at(-1).push(line('&')); if (i === a) throw new Bad('matrix'); } i++; return '[' + R.map(r => r.join(',')).join(';') + ']'; }
    if (t === '\\frac') {
      i++; const save = i, a = raw(), b = raw(), dv = b.match(/^d(\\?[a-zA-Z]+)$/); if (dv && a === 'd') { const v = dv[1].replace('\\', ''), f = until(() => false); return `diff(${f.replace(/^\((.*)\)$/, (m, x) => balanced(x) ? x : m)},${v})`; }
      if (dv && /^d[a-zA-Z]$/.test(a)) return a + b; // dy/dx is kept as one name: dydx
      i = save; return `((${group()})/(${group()}))`;
    }
    if (t === '\\sqrt') { i++; let n = null; if (peek() === '[') { i++; n = line(']'); eat(']'); } const x = group(); return n ? `(${x})^(1/${n})` : `sqrt(${x})`; }
    if (t === '\\int' || t === '\\smallint') { i++; const [a, b] = limits(); const f = until(() => T[i] === 'd' && /^[a-zA-Z]$|^\\[a-z]+$/.test(T[i + 1] || '')); if (T[i] !== 'd') throw new Bad('dx'); const v = T[i + 1].replace('\\', ''); i += 2; return a !== undefined && b !== undefined ? `defint(${f || 1},${a},${b},${v})` : `integrate(${f || 1},${v})`; }
    if (t === '\\sum' || t === '\\prod') { i++; const [a, b] = limits(), m = (a || '').match(/^([a-zA-Z])=(.+)$/); if (!m || b === undefined) throw new Bad('sum'); const f = until(() => false); return `${t === '\\sum' ? 'sum' : 'product'}(${f},${m[1]},${m[2]},${b})`; }
    const fn = fnAt();
    if (fn) {
      let [f, n] = fn; i += n; if (f === 'lim') { if (peek() !== '_') throw new Bad('lim'); i++; const m = raw().match(/^(\\?[a-zA-Z]+?)\\(?:rightarrow|to|longrightarrow)(.+)$/); if (!m) throw new Bad('lim'); const at = latexToExpr(m[2].replace(/\^\{?[+-]\}?$/, '')); return `limit(${until(() => false)},${m[1].replace('\\', '')},${at})`; }
      f = NAME[f] || f; let pow = null, bs = null; for (let k = 0; k < 2; k++) { if (peek() === '^') { i++; pow = group(); } else if (peek() === '_') { i++; bs = group(); } }
      if (/^\(?-1\)?$/.test(pow || '') && INV[f]) { f = INV[f]; pow = null; } let a; if (peek() === '(') { i++; a = line(')'); eat(')'); } else { a = signed(); while (!stop(peek()) && !fnAt() && !isDiv(peek()) && !isMul(peek()) && !(peek() === '|' && bars) && peek() !== '(' && !(peek() === 'd' && /^[a-z]$/.test(peek(1) || '') && T.includes('\\int'))) a += '*' + factor(); }
      const r = f === 'log' ? (bs === 'e' ? `ln(${a})` : bs ? `log(${a},${bs})` : `log10(${a})`) : `${f}(${a})`; return pow ? `(${r})^(${pow})` : r;
    }
    i++; let name = /^[a-zA-Z]$/.test(t) ? t : t === '\\pi' ? 'pi' : t === '\\infty' ? 'Infinity' : GREEK.test(t) ? t.slice(1).replace('varphi', 'phi') : null; if (!name) throw new Bad(t);
    if (peek() === '_') { i++; const sub = peek() === '{' ? raw() : T[i++]; if (!/^[\w]+$/.test(sub)) throw new Bad('sub'); name += '_' + sub; }
    if (/^[fgh]$/.test(name) && peek() === '(') { i++; const a = line(')'); eat(')'); return `${name}(${a})`; }
    return name;
  }
  try { const o = line(); if (i < T.length || !o) return null; return o.replace(/\(\((\d+|[a-z])\)\/\((\d+|[a-z])\)\)/g, '($1/$2)').replace(/\^\((\d+|[a-z])\)/g, '^$1'); } catch (e) { if (e instanceof Bad) return null; throw e; }
}
const balanced = s => { let d = 0; for (const c of s) { if (c === '(') d++; if (c === ')' && --d < 0) return false; } return d === 0; };
