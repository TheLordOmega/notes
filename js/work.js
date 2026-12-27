// Worked steps and line-by-line checking, done by rules in the browser. Every answer is tested numerically before it is shown.
import { evalLine, solveOne, solveSystem, operate, exprTex, exact, fmt, norm, variables, engines } from './maths.js';

const T = s => exprTex(String(s)), sides = s => norm(s).split(/(?<![<>!=])=(?!=)/).map(x => x.trim());
const N = () => engines().N, M = () => engines().M, ln = s => s.replace(/\bln\(/g, 'log(');
const nstr = s => N()(ln(s)).toString(), clean = s => operate('expand', s)?.sym ?? s;
const num = (s, sc = {}) => { try { const v = M().evaluate(norm(s), sc); return typeof v === 'number' ? v : NaN; } catch { return NaN; } };
const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const PTS = [.37, 1.21, 2.6, -0.83, 3.4, .71];
/** Do two expressions agree at sample points? null when they cannot be compared. */
export function same(a, b) { let n = 0; const V = [...new Set([...variables(a), ...variables(b)])]; for (let k = 0; k < PTS.length; k++) { const sc = Object.fromEntries(V.map((v, j) => [v, PTS[(k + j * 2) % PTS.length] + j * .13])), x = num(a, sc), y = num(b, sc); if (!isFinite(x) || !isFinite(y)) continue; if (!near(x, y)) return false; n++; if (!V.length) return true; } return n > 1 ? true : null; }
const frac = v => exact(v) || fmt(v), sgn = (v, first) => (v < 0 ? '-' : first ? '' : '+'), coefT = (c, v) => (Math.abs(c) === 1 ? '' : frac(Math.abs(c))) + v;
const polyT = (C, v) => { let o = ''; for (let i = C.length - 1; i >= 0; i--) if (C[i]) o += sgn(C[i], !o) + (i ? coefT(C[i], i > 1 ? `${v}^{${i}}` : v) : frac(Math.abs(C[i]))); return o || '0'; };
/** Coefficients [c0, c1, …] of a polynomial in v with numeric coefficients, else null. */
export function poly(s, v) { try { if (new RegExp(`(sin|cos|tan|log|ln|abs|exp)\\(|\\^\\(?[^)]*\\b${v}\\b|/\\s*\\(?[^)+-]*\\b${v}\\b`).test(s)) { if ([...variables(s)].length !== 1) return null; } if ([...variables(s)].some(x => x !== v)) return null; const f = x => num(s, { [v]: x }), n = 7, X = [...Array(n)].map((_, i) => i - 3), Y = X.map(f); if (Y.some(y => !isFinite(y))) return null; const A = X.map((x, i) => [...Array(n)].map((_, j) => x ** j).concat(Y[i])); for (let c = 0; c < n; c++) { let p = c; for (let r = c; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; for (let r = 0; r < n; r++) if (r !== c) { const k = A[r][c] / A[c][c]; for (let j = c; j <= n; j++) A[r][j] -= k * A[c][j]; } } const C = A.map((r, i) => { const x = r[n] / r[i], q = Math.round(x * 5040) / 5040; return Math.abs(x - q) < 1e-8 ? q : +x.toPrecision(10); }); while (C.length > 1 && !C.at(-1)) C.pop(); const g = x => C.reduce((s, c, i) => s + c * x ** i, 0); return [.4321, 5.7, -4.4].every(x => near(f(x), g(x))) ? C : null; } catch { return null; } }
const gcd = (a, b) => b ? gcd(b, a % b) : Math.abs(a);
const den = v => { for (let d = 1; d <= 5040; d++) if (Math.abs(v * d - Math.round(v * d)) < 1e-9) return d; return 1; };
const lcm = (a, b) => a * b / gcd(a, b);

/** @returns {{steps:[string,string][], answer:string, note?:string}|null} sentence and LaTeX for each step */
export function solveSteps(eq, v = [...variables(eq)][0]) {
  const [l, r = '0'] = sides(eq); if (!v) return null; const L = poly(l, v), R = poly(r, v), S = [], add = (t, x) => { if (x !== S.at(-1)?.[1]) S.push([t, x]); }; add('Start with the equation.', `${T(l)} = ${T(r)}`); const sol = solveOne(`${l}=${r}`, v);
  if (L && R) {
    let a = L.slice(), b = R.slice(); const d = [...a, ...b].map(den).reduce(lcm, 1), show = () => `${polyT(a, v)} = ${polyT(b, v)}`;
    if (/\([^()]*[+-][^()]*\)/.test(l + r) || [[l, a], [r, b]].some(([s, p]) => terms(M().parse(s)).length > Math.max(1, p.filter(Boolean).length))) add('Multiply out any brackets and collect like terms on each side.', show());
    if (d > 1 && d <= 360 && /\/|\./.test(l + r)) { a = a.map(x => Math.round(x * d * 1e6) / 1e6); b = b.map(x => Math.round(x * d * 1e6) / 1e6); add(`Multiply both sides by ${d} to clear the ${/\./.test(l + r) && !/\//.test(l + r) ? 'decimals' : 'fractions'}.`, show()); }
    const deg = Math.max(...[...Array(Math.max(a.length, b.length))].map((_, i) => near(a[i] || 0, b[i] || 0) ? 0 : i));
    if (deg === 0) { const yes = near(a[0] || 0, b[0] || 0); return { steps: S.concat([[`The ${v} terms cancel, which leaves a statement that is ${yes ? 'always' : 'never'} true.`, `${frac((a[0] || 0) - (b[0] || 0))} = 0`]]), answer: yes ? `\\text{true for every } ${v}` : '\\text{no solution}' }; }
    if (deg === 1) {
      const op = (c, x) => c < 0 ? `Add ${x} to both sides` : `Subtract ${x} from both sides`, m = c => `$${coefT(c, v)}$`; if ((a[1] || 0) === 0) [a, b] = [b, a], add('Swap the sides so the unknown is on the left.', show());
      while (a.length > 2) { b[a.length - 1] = 0; a.pop(); } b = b.slice(0, 2);
      if (b[1]) { const c = b[1]; a[1] -= c; b = [b[0]]; add(`${op(c, m(c))}, so ${v} appears on one side only.`, show()); } if (a[0]) { const c = a[0]; b[0] = (b[0] || 0) - c; a[0] = 0; add(`${op(c, `$${frac(Math.abs(c))}$`)}.`, show()); }
      if (a[1] !== 1) { const c = a[1], q = b[0]; a = [0, 1]; b = [q / c]; add(c === -1 ? 'Multiply both sides by $-1$.' : Math.abs(c) < 1 ? `Multiply both sides by $${frac(1 / c)}$.` : `Divide both sides by $${frac(c)}$.`, show()); }
      const x = b[0]; add('Check by putting it back in: both sides are equal.', `${frac(num(l, { [v]: x }))} = ${frac(num(r, { [v]: x }))}`); return near(num(l, { [v]: x }), num(r, { [v]: x })) ? { steps: S, answer: `${v} = ${frac(x)}` } : null;
    }
    let C = [...Array(deg + 1)].map((_, i) => (a[i] || 0) - (b[i] || 0)); const flip = C.at(-1) < 0, Z = c => `${polyT(c, v)} = 0`; if (flip) C = C.map(c => -c); if (b.some(Boolean)) add('Move everything to one side so the other side is 0.', Z(C)); else if (flip) add('Multiply every term by $-1$ so the first term is positive.', Z(C));
    const g = C.every(Number.isInteger) ? C.reduce(gcd) : 1; if (g > 1) { C = C.map(c => c / g); add(`Divide every term by ${g}.`, Z(C)); }
    if (deg === 2) {
      const [c, bb, A] = C, D = bb * bb - 4 * A * c;
      if (!bb) { const q = -c / A; if (S.length > 1 && /^Move/.test(S.at(-1)[0])) S.pop(); if (A !== 1 || !b[0]) add(`Get $${v}^2$ on its own.`, `${v}^{2} = ${frac(q)}`); if (q < 0) return { steps: S.concat([['A square is never negative, so there is no real solution. With complex numbers there are two.', sol.tex]]), answer: sol.tex }; add('Take the square root of both sides. Remember both signs.', `${v} = \\pm ${frac(Math.sqrt(q)) === fmt(Math.sqrt(q)) && !Number.isInteger(Math.sqrt(q)) ? `\\sqrt{${frac(q)}}` : frac(Math.sqrt(q))}`); return { steps: S, answer: sol.tex }; }
      if (!c) { add(`Take out the common factor $${v}$.`, `${v}\\left(${polyT([bb, A], v)}\\right) = 0`); add('A product is 0 when one of its factors is 0.', `${v} = 0 \\quad\\text{or}\\quad ${polyT([bb, A], v)} = 0`); return { steps: S, answer: sol.tex }; }
      const q = Math.sqrt(D); if (D >= 0 && Number.isInteger(q) && Number.isInteger(A)) {
        const F = [(-bb + q) / (2 * A), (-bb - q) / (2 * A)].map(x => { const d = den(x); return [Math.round(-x * d), d]; }), k = A / (F[0][1] * F[1][1]), fac = F.map(f => `\\left(${polyT(f, v)}\\right)`).join(''); if (A === 1) add(`Look for two numbers that multiply to $${c}$ and add to $${bb}$: they are $${F[0][0]}$ and $${F[1][0]}$.`, `${F[0][0]} \\times ${F[1][0] < 0 ? `(${F[1][0]})` : F[1][0]} = ${c},\\quad ${F[0][0]} + ${F[1][0] < 0 ? `(${F[1][0]})` : F[1][0]} = ${bb}`); add('Factorise.', `${k === 1 ? '' : frac(k)}${D ? fac : `\\left(${polyT(F[0], v)}\\right)^{2}`} = 0`); add('A product is 0 when one of its factors is 0.', D ? F.map(f => `${polyT(f, v)} = 0`).join(' \\quad\\text{or}\\quad ') : `${polyT(F[0], v)} = 0`); return { steps: S, answer: sol.tex };
      }
      add('It does not factorise neatly, so use the quadratic formula.', `${v} = \\frac{-b \\pm \\sqrt{b^{2} - 4ac}}{2a}`); const p = x => x < 0 ? `(${frac(x)})` : frac(x); add(`Put in $a = ${frac(A)}$, $b = ${frac(bb)}$, $c = ${frac(c)}$.`, `${v} = \\frac{${frac(-bb)} \\pm \\sqrt{${p(bb)}^{2} - 4 \\times ${p(A)} \\times ${p(c)}}}{2 \\times ${p(A)}}`); add('Work out the part under the root, called the discriminant.', `${v} = \\frac{${frac(-bb)} \\pm \\sqrt{${frac(D)}}}{${frac(2 * A)}}`); if (D < 0) add('It is negative, so there are no real solutions. The two solutions are complex.', sol.tex); return { steps: S, answer: sol.tex };
    }
    const f = operate('factor', polyStr(C, v)); if (f && /\*|\^/.test(f.sym) && sol.roots?.length) { add('Factorise.', `${f.tex} = 0`); add('A product is 0 when one of its factors is 0. Solve each factor in turn.', sol.tex); return { steps: S, answer: sol.tex }; }
    return null;
  }
  const u = undo(l, r, v); if (u && sol.roots?.length && u.steps.length) { const good = sol.roots.every(x => near(num(l, { [v]: x }), num(r, { [v]: x }))); const end = u.steps.at(-1)[1]; return good ? { steps: [...S, ...u.steps], answer: sol.roots.length === 1 && /ln|sqrt|\^/.test(end) && near(num(u.r), sol.roots[0]) ? `${end} \\approx ${fmt(sol.roots[0])}` : sol.tex } : null; }
  return null;
}
const polyStr = (C, v) => C.map((c, i) => `(${c})*${v}^${i}`).join('+');
/** The unknown appears once: peel off one operation at a time. */
function undo(l, r, v) {
  const count = s => (norm(s).match(new RegExp(`(?<![A-Za-z_])${v}(?![A-Za-z_0-9])`, 'g')) || []).length; if (count(r)) [l, r] = [r, l]; if (count(l) !== 1 || count(r)) return null;
  const S = [], has = q => { let f = false; q.traverse(x => { if (x.isSymbolNode && x.name === v) f = true; }); return f; }, str = q => q.toString({ parenthesis: 'auto' }); let n = M().parse(norm(l));
  const go = (t, next, nr) => { n = next; while (n.isParenthesisNode) n = n.content; const x = num(nr); r = Number.isInteger(Math.round(x * 1e9) / 1e9) ? fmt(x) : isFinite(x) && /^\\frac/.test(exact(x) || '') ? fracStr(x) : nr; S.push([t, `${T(str(n))} = ${T(r)}`]); };
  while (n.isParenthesisNode) n = n.content;
  for (let k = 0; k < 12 && !n.isSymbolNode; k++) {
    const A = n.args || []; if (n.isFunctionNode && A.length === 1) {
      const f = n.fn.name, I = { sin: 'asin', cos: 'acos', tan: 'atan', asin: 'sin', acos: 'cos', atan: 'tan', ln: 'e^', exp: 'ln', log: 'e^' }[f];
      if (f === 'sqrt') go('Square both sides.', A[0], `(${r})^2`); else if (f === 'log10') go('Undo the logarithm: raise 10 to each side.', A[0], `10^(${r})`); else if (I === 'e^') go('Undo the logarithm: raise $e$ to each side.', A[0], `e^(${r})`); else if (I) go(I === 'ln' ? 'Take the natural logarithm of both sides.' : `Use the inverse function, $${T(I + '(x)').replace(/\\left\(.*|x$/, '')}$. Other angles can work too, so all of them are found below.`, A[0], `${I}(${r})`); else return null; continue;
    }
    if (!n.isOperatorNode) return null; if (A.length === 1) { if (n.op !== '-') return null; go('Multiply both sides by $-1$.', A[0], `-(${r})`); continue; }
    const left = has(A[0]), x = left ? A[0] : A[1], o = str(left ? A[1] : A[0]), q = `$${T(o)}$`, p = `(${o})`;
    if (n.op === '+') go(`Subtract ${q} from both sides.`, x, `(${r})-${p}`); else if (n.op === '-' && left) go(`Add ${q} to both sides.`, x, `(${r})+${p}`); else if (n.op === '-') go(`Swap the unknown and the other side: take $${T(r)}$ away from ${q}.`, x, `${p}-(${r})`);
    else if (n.op === '*') go(`Divide both sides by ${q}.`, x, `(${r})/${p}`); else if (n.op === '/' && left) go(`Multiply both sides by ${q}.`, x, `(${r})*${p}`); else if (n.op === '/') go(`Multiply both sides by the bottom, then divide by $${T(r)}$.`, x, `${p}/(${r})`);
    else if (n.op === '^' && left) { const e = num(o); if (!e) return null; const even = e % 2 === 0; if (even && num(r) < 0) return null; go(e === 2 ? 'Take the square root of both sides. The negative root counts too, and it is included below.' : `Take the ${T(o)}th root of both sides.${even ? ' The negative root counts too, and it is included below.' : ''}`, x, e === 2 ? `sqrt(${r})` : `(${r})^(1/${p})`); }
    else if (n.op === '^') go(o === 'e' ? 'Take the natural logarithm of both sides.' : `Take logarithms with base ${q}.`, x, o === 'e' ? `ln(${r})` : `ln(${r})/ln(${o})`); else return null;
  }
  return n.isSymbolNode && n.name === v ? { steps: S, r } : null;
}
const fracStr = x => { const d = den(x); return d === 1 ? fmt(x) : `${Math.round(x * d)}/${d}`; };

export function systemSteps(eqs) {
  const V = [...new Set(eqs.flatMap(e => [...variables(e)]))], sol = solveSystem(eqs); if (!sol || eqs.length !== 2 || V.length !== 2) return sol ? { steps: [['Solve the equations together.', eqs.map(e => T(e)).join(',\\quad ')]], answer: sol.tex } : null;
  const [x, y] = V, row = e => { const [l, r = '0'] = sides(e), f = (a, b) => num(`(${l})-(${r})`, { [x]: a, [y]: b }), c = f(0, 0), a = f(1, 0) - c, b = f(0, 1) - c; return near(f(2, 3), 2 * a + 3 * b + c) && near(f(-1, 4), -a + 4 * b + c) ? [a, b, -c] : null; }, A = eqs.map(row); if (A.some(r => !r)) return { steps: [['Solve the equations together.', eqs.map(e => T(e)).join(',\\quad ')]], answer: sol.tex };
  const line = ([a, b, c]) => `${[[a, x], [b, y]].filter(t => t[0]).map(([k, n], i) => sgn(k, !i) + coefT(k, n)).join('') || '0'} = ${frac(c)}`, S = [['Write both equations with the unknowns on the left. Call them (1) and (2).', `${line(A[0])} \\quad (1) \\\\ ${line(A[1])} \\quad (2)`]]; let [P, Q] = A; const D = P[0] * Q[1] - P[1] * Q[0]; if (near(D, 0)) return null;
  const k = [[0, x, y], [1, y, x]].map(([i, gone, keep]) => { const a = Math.abs(P[i]), b = Math.abs(Q[i]); return !a || !b ? { i, gone, keep, m: 1, n: a ? 0 : 1, triv: true, c: 0 } : (() => { const L = Number.isInteger(a) && Number.isInteger(b) ? lcm(a, b) : a * b; return { i, gone, keep, m: L / a, n: L / b, c: L / a + L / b }; })(); }).sort((a, b) => a.c - b.c)[0];
  const j = 1 - k.i; let E; if (k.triv) E = P[k.i] ? Q : P; else { const p = P.map(t => t * k.m), q = Q.map(t => t * k.n), s = Math.sign(p[k.i]) === Math.sign(q[k.i]) ? -1 : 1; if (k.m !== 1 || k.n !== 1) S.push([`Make the ${k.gone} terms match: ${[k.m !== 1 && `multiply (1) by ${frac(k.m)}`, k.n !== 1 && `multiply (2) by ${frac(k.n)}`].filter(Boolean).join(' and ')}.`, `${line(p)} \\\\ ${line(q)}`]); E = p.map((t, i) => t + s * q[i]); if (E[j] < 0) E = E.map(t => -t); S.push([`${s < 0 ? 'Subtract' : 'Add'} the equations so that ${k.gone} cancels.`, line(E)]); }
  const kv = E[2] / E[j]; if (E[j] !== 1) S.push([`Divide by $${frac(E[j])}$.`, `${k.keep} = ${frac(kv)}`]); const U = P[k.i] ? P : Q, gv = (U[2] - U[j] * kv) / U[k.i]; S.push([`Put $${k.keep} = ${frac(kv)}$ back into (${U === P ? 1 : 2}) and solve for ${k.gone}.`, `${k.gone} = ${frac(gv)}`]);
  const at = { [k.keep]: kv, [k.gone]: gv }; return eqs.every(e => { const [l, r = '0'] = sides(e); return near(num(l, at), num(r, at)); }) ? { steps: S, answer: `${x} = ${frac(at[x])},\\quad ${y} = ${frac(at[y])}` } : null;
}

/* ---------- calculus ---------- */
const st = q => q.toString({ parenthesis: 'auto' }), strip = n => { while (n.isParenthesisNode) n = n.content; return n; }, dep = (n, v) => { let f = false; n.traverse(x => { if (x.isSymbolNode && x.name === v) f = true; }); return f; };
const terms = (n, s = 1) => { n = strip(n); if (n.isOperatorNode && n.args.length === 2 && (n.op === '+' || n.op === '-')) return [...terms(n.args[0], s), ...terms(n.args[1], n.op === '-' ? -s : s)]; if (n.isOperatorNode && n.op === '-' && n.args.length === 1) return terms(n.args[0], -s); return [[s, n]]; };
const D = (f, v) => operate('diff', f, v)?.sym, TD = (f, v) => operate('diff', f, v)?.tex;
export function diffSteps(f, v = 'x') {
  const root = M().parse(norm(f)), S = [['Differentiate each part in turn.', `\\frac{d}{d${v}}\\left(${T(f)}\\right)`]], P = terms(root); let hard = 0;
  const rule = n => {
    n = strip(n); if (!dep(n, v)) return S.push([`$${T(st(n))}$ is a constant, so its derivative is 0.`, `\\frac{d}{d${v}}\\left(${T(st(n))}\\right) = 0`]); if (hard++ > 8) return; const say = t => S.push([t, `\\frac{d}{d${v}}\\left(${T(st(n))}\\right) = ${TD(st(n), v)}`]), A = (n.args || []).map(strip);
    if (n.isSymbolNode) return say(`The derivative of $${v}$ is 1.`); if (n.isFunctionNode && A.length === 1) { const g = T(n.fn.name + '(u)'), d = TD(n.fn.name + '(u)', 'u'); if (A[0].isSymbolNode) return say('This is a standard derivative.'); return say(`Chain rule with $u = ${T(st(A[0]))}$: the derivative of $${g}$ is $${d}$, then multiply by $\\frac{du}{d${v}} = ${TD(st(A[0]), v)}$.`); }
    if (n.op === '*' || n.op === '/' && !dep(A[1], v)) { const [a, b] = A; if (!dep(a, v)) { if (strip(b).isSymbolNode || (b.op === '^' && b.args[0].isSymbolNode && !dep(b.args[1], v))) return say(`Keep the constant $${T(st(a))}$ and use the power rule.`); rule(b); return say(`Multiply by the constant $${T(st(a))}$.`); } if (!dep(b, v)) { rule(a); return say(n.op === '/' ? `Divide by the constant $${T(st(b))}$.` : `Multiply by the constant $${T(st(b))}$.`); } return say(`Product rule, $(uw)' = u'w + uw'$, with $u = ${T(st(a))}$, $w = ${T(st(b))}$, so $u' = ${TD(st(a), v)}$ and $w' = ${TD(st(b), v)}$.`); }
    if (n.op === '/') { const [a, b] = A; return say(`Quotient rule, $\\left(\\frac{u}{w}\\right)' = \\frac{u'w - uw'}{w^{2}}$, with $u = ${T(st(a))}$, $w = ${T(st(b))}$, so $u' = ${TD(st(a), v)}$ and $w' = ${TD(st(b), v)}$.`); }
    if (n.op === '^') { const [a, b] = A; if (!dep(b, v)) return a.isSymbolNode ? say(`Power rule: bring the power $${T(st(b))}$ down and take 1 off it.`) : say(`Chain rule: bring the power $${T(st(b))}$ down, take 1 off it, then multiply by the derivative of the inside, $${TD(st(a), v)}$.`); if (!dep(a, v)) return say(`Exponential: it stays the same and is multiplied by the derivative of the power, $${TD(st(b), v)}$${st(a) === 'e' ? '' : `, and by $\\ln ${T(st(a))}$`}.`); return say('Write it as $e$ to a logarithm first, then use the chain rule.'); }
    terms(n).length > 1 ? terms(n).forEach(t => rule(t[1])) : say('Differentiate this part.');
  };
  P.forEach(([, n]) => rule(n)); const r = operate('diff', f, v); if (!r) return null; const g = x => num(f, { [v]: x }), h = 1e-5, ok = PTS.filter(x => isFinite(g(x)) && isFinite(num(r.sym, { [v]: x }))); if (!ok.length || !ok.every(x => Math.abs((g(x + h) - g(x - h)) / (2 * h) - num(r.sym, { [v]: x })) < 1e-3 * Math.max(1, Math.abs(num(r.sym, { [v]: x }))))) return null;
  if (P.length > 1) S.push(['Put the parts together.', r.tex]); return { steps: S, answer: r.tex, sym: r.sym };
}
const lin = (n, v) => { const p = poly(st(n), v); return p?.length === 2 ? p : null; };
export function integrateSteps(f, v = 'x', a, b) {
  let root; const ex = clean(f); root = M().parse(norm(f)); let P = terms(root); const S = [[a === undefined ? 'Integrate each part in turn.' : 'Find the integral without limits first, one part at a time.', a === undefined ? `\\int ${T(f)}\\,d${v}` : `\\int_{${T(a)}}^{${T(b)}} ${T(f)}\\,d${v}`]]; if (/\)\s*\^|\)\s*\*?\s*\(|\*\s*\(/.test(norm(f)) && poly(f, v) && ex) { S.push(['Multiply out first, so that every part is a simple power.', T(ex)]); P = terms(M().parse(norm(ex))); }
  const part = n => {
    n = strip(n); const s = st(n), I = operate('integrate', s, v); if (!I) return false; const out = `\\int ${T(s)}\\,d${v} = ${I.tex.replace(/ \+ C$/, '')}`, say = t => (S.push([t, out]), true); if (!dep(n, v)) return say('A constant picks up a factor of $' + v + '$.'); const p = poly(s, v); if (p && p.filter(Boolean).length === 1) return say(`Power rule: add 1 to the power, then divide by the new power${p.at(-1) !== 1 ? `. The constant $${frac(p.at(-1))}$ stays` : ''}.`);
    const A = (n.args || []).map(strip), [x, y] = A; if (n.op === '*' && (!dep(x, v) || !dep(y, v))) { const c = dep(x, v) ? y : x, g = dep(x, v) ? x : y; return part(g) && say(`Multiply by the constant $${T(st(c))}$.`); } if (n.op === '/' && !dep(y, v)) return part(x) && say(`Divide by the constant $${T(st(y))}$.`);
    const inner = n.isFunctionNode ? x : n.op === '^' ? (dep(y, v) ? y : x) : n.op === '/' ? y : null, L = inner && lin(inner, v); if (n.op === '/' && dep(x, v)) { const d = D(st(y), v), k = PTS.map(q => num(st(x), { [v]: q }) / num(d, { [v]: q })).filter(isFinite); if (k.length > 2 && k.every(q => near(q, k[0]))) return say(`The top is ${near(k[0], 1) ? '' : `$${frac(k[0])}$ times `}the derivative of the bottom, so this is a logarithm.`); }
    if (n.op === '/' && dep(x, v)) return say('Split or rearrange the fraction, then integrate.'); if (L) return say(L[1] === 1 && !L[0] ? 'This is a standard integral.' : `This is a standard integral with $u = ${T(st(inner))}$ inside. Divide by $\\frac{du}{d${v}} = ${frac(L[1])}$.`);
    if (n.op === '*') { const pa = poly(st(x), v), pb = poly(st(y), v), log = q => /\b(ln|log|asin|acos|atan)\(/.test(st(q)); const u = log(x) ? x : log(y) ? y : pa ? x : pb ? y : null, w = u === x ? y : x; if (u && D(st(u), v)) return say(`Integrate by parts, $\\int u\\,dw = uw - \\int w\\,du$, with $u = ${T(st(u))}$ and $dw = ${T(st(w))}\\,d${v}$.`); }
    if (n.isFunctionNode && n.fn.name === 'ln') return say('Integrate by parts with $u = ' + T(s) + `$ and $dw = d${v}$.`); return say('Integrate this part.');
  };
  if (!P.every(t => part(t[1]))) return null; const I = operate('integrate', f, v); if (!I) return null; const d = D(I.sym, v); if (!d || same(d, f) !== true) return null; if (P.length > 1) S.push(['Put the parts together.', I.tex]); if (a === undefined) { S.push(['Check: differentiating this gives back what you started with. $C$ stands for any constant.', I.tex]); return { steps: S, answer: I.tex, sym: I.sym }; }
  const F = I.tex.replace(/ \+ C$/, ''), at = x => num(I.sym, { [v]: num(x) }), val = evalLine(`defint(${f},${a},${b},${v})`, {}); if (!val || !near(val.value, at(b) - at(a))) return null; S.push(['Put in the top limit, then take away the value at the bottom limit.', `\\left[${F}\\right]_{${T(a)}}^{${T(b)}} = ${frac(at(b))} - ${at(a) < 0 ? `(${frac(at(a))})` : frac(at(a))}`]); return { steps: S, answer: val.tex || val.text };
}

/* ---------- arithmetic ---------- */
export function sumSteps(x) {
  const math = M(), S = [['Start here.', T(x)]]; let n; try { n = math.parse(norm(x)); } catch { return null; } const goal = num(x); if (!isFinite(goal)) return null; const NAME = { '^': 'Work out the power.', '*': 'Multiply.', '/': 'Divide.', '+': 'Add.', '-': 'Subtract.', '!': 'Work out the factorial.' }, RANK = { '!': 0, '^': 1, '*': 2, '/': 2, '+': 3, '-': 3 };
  const val = q => { q = strip(q); if (q.isConstantNode) return q.value; if (q.isOperatorNode && q.op === '-' && q.args.length === 1) { const v = val(q.args[0]); return v === null ? null : -v; } if (q.isOperatorNode && q.op === '/') { const a = val(q.args[0]), b = val(q.args[1]); return Number.isInteger(a) && Number.isInteger(b) && b > 1 && gcd(a, b) === 1 ? a / b : null; } return null; };
  const lit = v => { const t = fracStr(+v.toPrecision(12)); return math.parse(v < 0 ? `(${t})` : t); };
  for (let k = 0; k < 24; k++) {
    if (val(n) !== null) break; let best = null; const walk = (q, depth, path) => { if (val(q) !== null) return; const A = q.isParenthesisNode ? [q.content] : q.args || []; A.forEach((c, i) => walk(c, depth + (q.isParenthesisNode || q.isFunctionNode ? 1 : 0), [...path, i])); if (A.length && !q.isParenthesisNode && A.every(c => val(c) !== null)) { const r = [-depth, q.isFunctionNode ? 0 : RANK[q.op] ?? 9]; if (!best || r[0] < best.r[0] || r[0] === best.r[0] && r[1] < best.r[1]) best = { q, r, depth }; } }; walk(n, 0, []);
    if (!best) return null; const v = num(st(best.q)); if (!isFinite(v)) return null; const t = best.q, both = !t.isFunctionNode && t.args.length === 2 && /[+-]/.test(t.op) && t.args.some(c => !Number.isInteger(val(c))) && t.args.every(c => den(val(c)) < 400 && !/\./.test(fmt(val(c)) + '') === false || true) ? t.args.map(c => den(val(c))).reduce(lcm, 1) : 1;
    const nice = both > 1 && both < 1000 && /\//.test(t.toString()); const next = n.transform(q => q === t ? lit(v) : q); if (nice) { const [a, b] = t.args.map(c => Math.round(val(c) * both)); S.push([`Use the common denominator ${both}, then ${t.op === '+' ? 'add' : 'subtract'}.`, `\\frac{${a}}{${both}} ${t.op} \\frac{${b}}{${both}} = ${frac(v)}`]); } n = next.transform(q => q.isParenthesisNode && val(q) !== null && val(q) >= 0 ? strip(q) : q); const shown = T(st(n)); if (nice && val(n) !== null) break; S.push([t.isFunctionNode ? `Work out $${T(st(t))}$.` : best.depth ? `Brackets first: $${T(st(t))} = ${frac(v)}$.` : NAME[t.op] || 'Work this out.', shown]);
  }
  const e = val(n); if (e === null || !near(e, goal)) return null; const f = frac(goal); return { steps: S, answer: f + (f.includes('\\') ? ` \\approx ${fmt(goal)}` : '') };
}

/** Steps for whatever was written: expressions in calculator syntax, one per line. */
export function workSteps(exprs) {
  const X = exprs.map(e => norm(e).replace(/=\s*$/, '')).filter(Boolean); if (!X.length) return null;
  try {
    if (X.length > 1 && X.every(e => /=/.test(e))) return systemSteps(X); const x = X.at(-1); let m = x.match(/^(diff|integrate|defint|limit)\((.*)\)$/); if (m) { const A = split(m[2]); return m[1] === 'diff' ? diffSteps(...A) : m[1] === 'integrate' ? integrateSteps(...A) : m[1] === 'defint' ? integrateSteps(A[0], A[3], A[1], A[2]) : limitSteps(...A); }
    if (/(?<![<>])=/.test(x)) return solveSteps(x); if (!variables(x).size) return sumSteps(x); const r = evalLine(x, {}); return r?.tex && r.tex !== T(x) ? { steps: [['Collect like terms and simplify.', `${T(x)} = ${r.tex}`]], answer: r.tex } : null;
  } catch (e) { console.warn('steps', e); return null; }
}
const split = s => { const o = ['']; let d = 0; for (const c of s) { if ('([{'.includes(c)) d++; if (')]}'.includes(c)) d--; if (c === ',' && !d) o.push(''); else o[o.length - 1] += c; } return o.map(x => x.trim()); };
function limitSteps(f, v, a) {
  const r = evalLine(`limit(${f},${v},${a})`, {}), S = [['Start here.', `\\lim_{${v}\\to ${T(a)}} ${T(f)}`]], here = num(f, { [v]: num(a) }); if (!r) return null; const ans = r.tex || r.text; if (isFinite(here)) return { steps: [...S, [`Nothing goes wrong at $${v} = ${T(a)}$, so put it straight in.`, ans]], answer: ans };
  let n = strip(M().parse(norm(f))); for (let k = 0; k < 4 && n.op === '/'; k++) { const [p, q] = n.args.map(st), P = num(p, { [v]: num(a) }), Q = num(q, { [v]: num(a) }); if (!(P === 0 && Q === 0 || !isFinite(P) && !isFinite(Q))) break; const dp = D(p, v), dq = D(q, v); if (!dp || !dq) return null; S.push([`Putting $${v} = ${T(a)}$ in gives $${P === 0 ? '\\frac{0}{0}' : '\\frac{\\infty}{\\infty}'}$, so use L'Hôpital's rule: differentiate the top and the bottom separately.`, `\\lim_{${v}\\to ${T(a)}} \\frac{${T(dp)}}{${T(dq)}}`]); n = strip(M().parse(`(${dp})/(${dq})`)); }
  return S.length > 1 ? { steps: [...S, [`Now put $${v} = ${T(a)}$ in.`, ans]], answer: ans } : null;
}
export const stepsMd = r => r.steps.map(([t, x], i) => `${i + 1}. ${t}\n\n$$${x}$$`).join('\n\n') + `\n\n**Answer:** $${r.answer}$`;

/* ---------- checking ---------- */
/** @param lines [{expr, latex, sure}] in reading order. Returns a verdict for each: ok, wrong, unsure or skip. */
export function checkLines(lines) {
  let prev = null; const defs = {}, known = []; return lines.map((ln0, i) => {
    const out = (verdict, why, hint, fix) => ({ n: i + 1, verdict, why, hint, fix }); if (ln0.words) return out('skip'); if (!ln0.expr) return out('unsure'); let e = norm(ln0.expr), cont = /^=/.test(e); e = e.replace(/^=|=$/g, ''); const parts = e.split(/(?<![<>!])=/).map(s => s.trim()).filter(Boolean); const keep = p => { prev = { ...p, wrong: false }; }; if (/(^|[^\]}\w])\[(?!\\begin)/.test(ln0.latex || '')) { if (!cont && /=/.test(e)) keep({ v: parts[0] }); return out('unsure'); } if (/[<>]/.test(e)) { prev = null; return out('unsure'); }
    try {
      const val = s => { const m = s.match(/^(integrate|diff|defint|limit|sum|product)\(/); if (!m) return s; const r = evalLine(s, {}); return r?.sym ?? (r?.value !== undefined ? String(r.value) : null); }, vC = s => s.replace(/\+\s*[cCkK]\b\s*$/, ''), eqv = (a, b) => { const A = val(a), B = val(b); if (A === null || B === null) return null; if (/^integrate\(/.test(a) || /^integrate\(/.test(b) || a !== vC(a) || b !== vC(b)) { const v = (a + b).match(/integrate\(.*?,\s*(\w)\)/)?.[1] || [...variables(vC(A))][0] || 'x', p = D(vC(A), v), q = D(vC(B), v); return p && q ? same(p, q) : null; } return same(A, B); };
      const bad = (a, b) => { const A = val(a), n = num(A ?? a), t = isFinite(n) && !variables(a).size; return out('wrong', t ? `$${T(a)}$ is not equal to $${T(b)}$.` : `$${T(b)}$ is not the same as $${T(a)}$ for every value.`, t ? 'Work it out again, one operation at a time.' : hintFor(A, b) || 'Try a simple number in both, such as 1 or 2, and compare.', t ? `${T(a)} = ${frac(n)}` : A && (operate('expand', A)?.tex ?? T(A)) + (/^integrate\(/.test(a) ? ' + C' : '')); };
      if (parts.some(p => !p)) return out('unsure');
      // dy/dx = … after y = …
      const dd = parts[0].match(/^d([a-zA-Z])d([a-zA-Z])$/); if (dd && parts[1]) { const f = defs[dd[1]]; if (!f) { prev = null; return out('skip'); } const g = D(f, dd[2]); prev = { v: parts.at(-1) }; if (!g) return out('unsure'); const s = same(g, parts[1]); return s === false ? out('wrong', `The derivative of $${T(f)}$ is not $${T(parts[1])}$.`, 'Differentiate one term at a time.', `\\frac{d${dd[1]}}{d${dd[2]}} = ${operate('diff', f, dd[2]).tex}`) : out(s ? 'ok' : 'unsure'); }
      const single = /^[a-zA-Z](_\w+)?$/.test(parts[0]), many = split(e).filter(x => /=/.test(x)), isEq = (parts.length === 2 || many.length > 1 && many.every(x => sides(x).length === 2)) && !cont && !CALLS.test(e) && variables(e).size > 0 && !(prev?.v !== undefined && eqv(parts[0], parts[1]) === true);
      if (single && parts.length === 2 && !variables(parts[1]).has(parts[0])) defs[parts[0]] = parts[1];
      if (isEq) {
        const eqs = many, P0 = prev?.eq, id = eqs.length === 1 && same(parts[0], parts[1]); if (id === true) { keep({ v: parts[1] }); return out('ok'); }
        const V = new Set([...known, ...eqs].flatMap(q => [...variables(q)])); if (V.size > 1 && known.length >= V.size && eqs.length === 1) { const got = solvePoint(known.slice(0, V.size), [...V]); if (got) { const [a, b] = sides(eqs[0]), x = num(a, got), y = num(b, got); keep({ eq: eqs }); if (isFinite(x) && isFinite(y)) return near5(x, y) ? out('ok') : out('wrong', `This does not agree with the equations above, which give ${Object.entries(got).map(([k, v]) => `$${k} = ${frac(v)}$`).join(' and ')}.`, 'Check the step where you added, subtracted or substituted.'); } }
        if (!P0) { keep({ eq: eqs }); known.push(...eqs); return out('skip'); }
        const r = sameRoots(P0, eqs); const was = prev; keep({ eq: r?.less && single ? was.eq : eqs }); if (r === null) return out(variables(P0.join()).size > 1 || P0.length > 1 ? 'ok' : 'unsure'); if (r.ok) return out('ok'); if (V.size > 1 && known.length < V.size && !(single && variables(parts[1]).size)) { known.push(...eqs); return out('skip'); } if (r.less && single) return out('ok');
        if (r.less) return out('wrong', `This line loses a solution: ${r.gone.map(x => `$${r.v} = ${frac(x)}$`).join(' and ')} also fits the line before.`, `Check whether you divided by something that could be 0, or took a root and left out the negative one.`, solveOne(P0[0], r.v)?.tex); return out('wrong', `The line before gives $${r.a}$, but this line gives $${r.b}$.`, hintFor(P0[0], eqs[0]) || 'Do exactly the same thing to both sides, one step at a time.', r.a);
      }
      const start = cont && prev?.v !== undefined ? [prev.v, ...parts] : parts; for (let k = 1; k < start.length; k++) { const s = eqv(start[k - 1], start[k]); if (s === false) { keep({ v: start.at(-1) }); return bad(start[k - 1], start[k]); } if (s === null) { keep({ v: start.at(-1) }); return out('unsure'); } }
      if (parts.length === 1 && !cont) { const s = prev?.v !== undefined ? eqv(prev.v, parts[0]) : true; keep({ v: parts[0] }); return out(s === true ? 'ok' : 'unsure'); } keep({ v: start.at(-1) }); return out('ok');
    } catch { prev = null; return out('unsure'); }
  });
}
/** The one point where the equations meet, checked in all of them. */
function solvePoint(eqs, V) { const t = solveSystem(eqs); if (!t) return null; const o = {}; t.text.split(', ').forEach(p => { const [k, v] = p.split(' = '); o[k] = +v; }); return V.every(v => isFinite(o[v])) && eqs.every(e => { const [l, r = '0'] = sides(e); return near5(num(l, o), num(r, o)); }) ? o : null; }
const CALLS = /\b(integrate|diff|defint|limit|sum|product)\(/;
function sameRoots(A, B) {
  if (A.length > 1 && B.length === 1) A = [A.find(a => same2(a, B[0])) || A[0]]; const V = [...variables(B[0])], W = variables(A[0]), v = V.find(x => W.has(x)); if (!v || A.length > 1) return null; const rest = [...new Set([...V, ...W])].filter(x => x !== v); let less = null;
  for (let k = 0; k < (rest.length ? 3 : 1); k++) { const sub = s => rest.reduce((t, x, j) => t.replace(new RegExp(`(?<![A-Za-z_])${x}(?![A-Za-z_0-9(])`, 'g'), `(${[1.3, 2.7, -1.6][k] + j * .37})`), norm(s)), full = a => /=/.test(a) ? a : a + '=0', ra = solveOne(sub(full(A[0])), v), rb = B.map(b => solveOne(sub(full(b)), v)), x = ra.roots, y = rb.flatMap(r => r.roots || []); if (!x || !y.length && !x.length) return x?.length === y.length ? { ok: true } : null; const inX = y.every(q => x.some(p => near5(p, q))), gone = x.filter(p => !y.some(q => near5(p, q))); if (!inX) return { v, a: rest.length ? T(A[0]) : ra.tex, b: rest.length ? T(B[0]) : rb.map(r => r.tex).join(',\\ ') }; if (gone.length) less = gone; }
  return less ? { v, less: true, gone: less, a: '', b: '' } : { ok: true };
}
const near5 = (a, b) => Math.abs(a - b) < 6e-3 * Math.max(1, Math.abs(a)), same2 = (a, b) => { const [p, q = '0'] = sides(a), [r, s = '0'] = sides(b); return same(`(${p})-(${q})`, `(${r})-(${s})`) === true; };
/** Does flipping the sign of one term, or doubling or halving it, explain the mistake? */
function hintFor(a, b) {
  try { const eq = /=/.test(b), L = eq ? sides(b).map(s => terms(M().parse(s))) : [terms(M().parse(norm(b)))], join = X => X.map(t => t.map(([s, n]) => `${s < 0 ? '-' : '+'}(${st(n)})`).join('')).join('='); const ok = s => eq ? sameRoots([a], [s])?.ok : same(a, s) === true; for (let i = 0; i < L.length; i++) for (let j = 0; j < L[i].length; j++) { const [s, n] = L[i][j], X = L.map(t => t.slice()); X[i][j] = [-s, n]; if (st(n) !== '0' && ok(join(X))) return `Check the sign of $${T(st(n))}$.`; for (const k of [2, .5]) { X[i][j] = [s, M().parse(`${k}*(${st(n)})`)]; if (st(n) !== '0' && ok(join(X))) return `Check the number in front of $${T(st(n))}$.`; } } } catch { /* no hint */ } return '';
}
