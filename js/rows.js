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
/** Written lines, top to bottom: [{s: strokes, b: box, h: usual stroke height}]. */
export function rows(strokes, joins = score) {
  const S = strokes.filter(s => s.k !== 'hi'); if (!S.length) return []; const { L, H } = bands(S);
  for (; L.length > 1;) {
    let k = -1, m = 0; for (let i = 0; i + 1 < L.length; i++) { const v = joins(features(L[i], L[i + 1], H), L[i], L[i + 1]); if (v > m) { m = v; k = i; } }
    if (k < 0) break; const b = L.splice(k + 1, 1)[0]; L[k] = { s: [...L[k].s, ...b.s], b: union([L[k].b, b.b]) };
  }
  return L.map(l => ({ ...l, h: H }));
}
