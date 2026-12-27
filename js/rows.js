// Groups pen strokes into written lines. Fraction parts, limits, powers and accents have to stay with their line, so a small
// scorer (trained on real handwriting, training/rowfit.py) decides whether two neighbouring bands of ink are one line.
import W from './rows-w.js';
const union = B => [Math.min(...B.map(b => b[0])), Math.min(...B.map(b => b[1])), Math.max(...B.map(b => b[2])), Math.max(...B.map(b => b[3]))], cl = (v, a, b) => Math.min(b, Math.max(a, v));
/** Bands of strokes that overlap vertically, top to bottom, and the usual stroke height. */
export function bands(S) {
  const hs = S.map(s => s.b[3] - s.b[1]).filter(v => v > 5).sort((a, b) => a - b), H = hs[hs.length >> 1] || 20, L = [];
  for (const s of [...S].sort((a, b) => a.b[1] - b.b[1])) {
    const cy = (s.b[1] + s.b[3]) / 2, l = L.find(l => { const ov = Math.min(l.b[3], s.b[3]) - Math.max(l.b[1], s.b[1]); return ov > .35 * Math.min(l.b[3] - l.b[1], s.b[3] - s.b[1]) || (cy > l.b[1] - H * .15 && cy < l.b[3] + H * .15); });
    if (l) { l.s.push(s); l.b = union([l.b, s.b]); } else L.push({ s: [s], b: s.b.slice() });
  }
  return { L: L.sort((a, b) => a.b[1] - b.b[1]), H };
}
/** What the scorer sees for a band `a` above a band `b`. */
export function features(a, b, H) {
  const w = b => b[2] - b[0], h = b => b[3] - b[1], A = a.b, B = b.b, ov = (p, q) => Math.min(p[2], q[2]) - Math.max(p[0], q[0]), gap = B[1] - A[3], wide = Math.max(w(A), w(B), 1), thin = Math.max(Math.min(w(A), w(B)), 1);
  const bar = b => w(b) > H * .9 && h(b) < w(b) * .22 && h(b) < H * .5, tall = b => h(b) > H * 1.35 && w(b) < h(b) * 1.6, near = (l, o) => l.s.filter(s => ov(s.b, o) > -H * .5);
  const na = near(a, B), nb = near(b, A), low = na.length ? Math.max(...na.map(s => s.b[3])) : A[1], top = nb.length ? Math.min(...nb.map(s => s.b[1])) : B[3];
  const barA = na.find(s => bar(s.b) && s.b[3] > low - H * .5), barB = nb.find(s => bar(s.b) && s.b[1] < top + H * .5), fit = (s, o) => s ? cl(w(o) / Math.max(w(s.b), 1), 0, 3) : -1;
  return [cl(gap / H, -1, 4), cl((top - low) / H, -1, 5), cl(h(A) / H, 0, 5), cl(h(B) / H, 0, 5), cl(Math.log(w(A) / Math.max(w(B), 1) + .05), -4, 4), cl((B[0] - A[0]) / H, -6, 6), cl((B[0] - A[0]) / wide, -1, 1), cl((B[2] - A[2]) / wide, -1, 1),
    cl(ov(A, B) / thin, -1, 1), Math.log(a.s.length), Math.log(b.s.length), fit(barA, B), fit(barB, A), +na.some(s => tall(s.b)), +nb.some(s => tall(s.b)), cl(wide / H / 10, 0, 3)];
}
const score = x => { let v = x.map((q, i) => (q - W.m[i]) / W.s[i]); W.l.forEach(([w, b], k) => { v = w.map((r, i) => r.reduce((s, q, j) => s + q * v[j], b[i])); if (k < W.l.length - 1) v = v.map(Math.tanh); }); return v[0]; };
const W_ = b => b[2] - b[0], H_ = b => b[3] - b[1], usual = S => { const h = S.map(s => H_(s.b)).filter(v => v > 5).sort((a, b) => a - b); return h[h.length >> 1] || 20; };
/** How far a stroke strays from the straight line between its ends, as a share of its length. */
const bend = s => { const [a, z] = [s.pts[0], s.pts.at(-1)], L = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1; return Math.max(...s.pts.map(p => Math.abs((z[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (z[1] - a[1])) / L)) / L; };
const shut = s => Math.hypot(s.pts[0][0] - s.pts.at(-1)[0], s.pts[0][1] - s.pts.at(-1)[1]) < .3 * Math.max(W_(s.b), H_(s.b)), inside = (x, s) => { const cx = (x.b[0] + x.b[2]) / 2, cy = (x.b[1] + x.b[3]) / 2; return cx > s.b[0] && cx < s.b[2] && cy > s.b[1] && cy < s.b[3]; };
const flat = (s, H) => W_(s.b) > 3 * H && H_(s.b) < Math.min(.22 * W_(s.b), Math.max(1.1 * H, .08 * W_(s.b))) && bend(s) < .12;
/** The corners of a stroke, ends included. */
const corners = (P, e) => { const [a, z] = [P[0], P.at(-1)], L = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1; let k = 0, m = e; for (let i = 1; i < P.length - 1; i++) { const d = Math.hypot(z[0] - a[0], z[1] - a[1]) < e ? Math.hypot(P[i][0] - a[0], P[i][1] - a[1]) : Math.abs((z[0] - a[0]) * (a[1] - P[i][1]) - (a[0] - P[i][0]) * (z[1] - a[1])) / L; if (d > m) { m = d; k = i; } } return k ? [...corners(P.slice(0, k + 1), e).slice(0, -1), ...corners(P.slice(k), e)] : [a, z]; };
/** Shapes drawn side by side: long straight strokes, a corner or two at most, where every end meets another stroke. Letters such as Π and F have loose ends. */
function sides(S, H) {
  let E = S.filter(s => Math.max(W_(s.b), H_(s.b)) > 2.4 * H && !flat(s, H)).map(s => ({ s, c: corners(s.pts, .06 * Math.max(W_(s.b), H_(s.b))) })).filter(e => e.c.length < 5 && e.c.every((p, i) => !i || Math.hypot(p[0] - e.c[i - 1][0], p[1] - e.c[i - 1][1]) > .4 * H));
  for (let n = -1; n !== E.length;) { n = E.length; E = E.filter(e => [e.c[0], e.c.at(-1)].every(p => E.some(o => o !== e && o.c.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < .6 * H)))); } return new Set(E.map(e => e.s));
}
/** Ink that is writing: highlighter, shapes, big drawings and long upright lines are left out. */
export function writing(strokes) {
  const S = strokes.filter(s => s.k !== 'hi'), H = usual(S.filter(s => s.k !== 'shape')), D = sides(S, H);
  return S.filter(s => !D.has(s) && (s.k === 'shape' ? s.pts.length === 2 && W_(s.b) > 4 * H_(s.b) : flat(s, H) || !(H_(s.b) > 3.2 * H && (shut(s) && W_(s.b) > .5 * H_(s.b) || W_(s.b) > 1.3 * H_(s.b)) && S.filter(x => x !== s && inside(x, s)).length < 2) && !(H_(s.b) > 3 * H && bend(s) < .035)));
}
/** Written lines, top to bottom: [{s: strokes, b: box, h: usual stroke height, under: true when it is underlined}]. */
export function rows(strokes, joins = score) {
  const S = writing(strokes); if (!S.length) return []; const H = usual(S);
  const L = group(S, joins); for (const l of L) { // a long rule with everything above it underlines the line
    const u = l.s.find(s => flat(s, H) && l.s.length > 4 && l.s.every(x => x === s || (x.b[1] + x.b[3]) / 2 < s.b[3] && x.b[1] < s.b[1])); if (u && W_(u.b) > .6 * W_(l.b)) { l.s = l.s.filter(s => s !== u); l.b = union(l.s.map(s => s.b)); l.under = true; }
  }
  return L;
}
/** The page in reading order: written lines, and tables drawn with an upright line: {cells: rows of columns of lines, b}. */
export function layout(strokes) {
  const S = strokes.filter(s => s.k !== 'hi'), T = writing(S), H = usual(T), mid = s => (s.b[1] + s.b[3]) / 2, cx = s => (s.b[0] + s.b[2]) / 2, out = []; let left = T;
  const V = S.filter(s => H_(s.b) > 4 * H && W_(s.b) < .14 * H_(s.b) && bend(s) < .1).filter(v => { const n = T.filter(s => s !== v && mid(s) > v.b[1] - H * .3 && mid(s) < v.b[3] && !flat(s, H)); return n.filter(s => s.b[2] < cx(v) + H * .3).length > 1 && n.filter(s => s.b[0] > cx(v) - H * .3).length > 1; }).sort((a, b) => a.b[1] - b.b[1]);
  while (V.length) {
    const g = [V.shift()]; let top = g[0].b[1], end = g[0].b[3]; for (let i = 0; i < V.length;) if (V[i].b[1] < end) { end = Math.max(end, V[i].b[3]); g.push(V.splice(i, 1)[0]); } else i++;
    g.sort((a, b) => cx(a) - cx(b)); const all = left.filter(s => !g.includes(s) && mid(s) > top - H * .3 && mid(s) < end), R = all.filter(s => flat(s, H) && g.some(v => s.b[0] < cx(v) && s.b[2] > cx(v))).sort((a, b) => mid(a) - mid(b)), body = all.filter(s => !R.includes(s));
    left = left.filter(s => !all.includes(s) && !g.includes(s)); const col = s => g.filter(v => cx(v) < cx(s)).length, row = s => R.filter(r => (r.b[1] + r.b[3]) / 2 < Math.min(mid(s), s.b[1] + H * .5)).length; let cells = [];
    for (const s of body) (((cells[row(s)] ||= [])[col(s)]) ||= []).push(s); cells = cells.filter(Boolean).map(r => Array.from({ length: g.length + 1 }, (_, i) => rows(r[i] || [])));
    if (R.length < 2) { const h = R.length ? [cells.shift()] : [], n = Math.max(0, ...(cells[0] || []).map(c => c.length)); cells = [...h, ...Array.from({ length: n }, (_, i) => cells[0].map(c => c[i] ? [c[i]] : []))]; } // no lines between the rows: the written lines are the rows
    if (cells.length) out.push({ cells, b: union(all.map(s => s.b)) });
  }
  return [...rows(left), ...out].sort((a, b) => a.b[1] - b.b[1]);
}
/** Where a band's equals sign is: 'end' when nothing follows it, 'mid' when something does. */
export const equalsIn = (S, H) => {
  const w = s => W_(s.b) - (s.w || 0), t = s => Math.max(0, H_(s.b) - (s.w || 0)), F = S.filter(s => w(s) > .3 * H && t(s) < .65 * w(s) && t(s) < .6 * H), ov = (a, b) => Math.min(a.b[2], b.b[2]) - Math.max(a.b[0], b.b[0]);
  for (const a of F) for (const b of F) { const m = Math.max(w(a), w(b)), g = (b.b[1] + b.b[3] - a.b[1] - a.b[3]) / 2; if (a !== b && g > 1 && g < 1.4 * m && m < 3 * H && Math.min(w(a), w(b)) > .4 * m && ov(a, b) > .5 * Math.min(w(a), w(b)) && !S.some(s => s !== a && s !== b && ov(s, a) > .85 * w(a) && s.b[3] > a.b[1] - H * .5 && s.b[1] < b.b[3] + H * .5)) return S.some(s => s.b[0] > Math.max(a.b[2], b.b[2]) - m * .2) ? 'mid' : 'end'; }
};
function group(S, joins) {
  if (!S.length) return []; const { L, H } = bands(S);
  for (; L.length > 1;) {
    let k = -1, m = 0; for (let i = 0; i + 1 < L.length; i++) { const p = equalsIn(L[i].s, H), q = p && equalsIn(L[i + 1].s, H), v = q && (p === 'end' || q === 'end') ? -1 : joins(features(L[i], L[i + 1], H), L[i], L[i + 1]); // two sums under each other, one still open, are two lines
      if (v > m) { m = v; k = i; } }
    if (k < 0) break; const b = L.splice(k + 1, 1)[0]; L[k] = { s: [...L[k].s, ...b.s], b: union([L[k].b, b.b]) };
  }
  return L.map(l => ({ ...l, h: H }));
}
