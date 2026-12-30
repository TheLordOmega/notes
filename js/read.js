// Handwriting to text and maths without leaving the device. Talks to read-worker.js and decides what is prose and what is maths.
import { latexToExpr } from './latex.js';
import { toast, h, layer } from './util.js';

const V = 1, MB = 1048576;
const RT = [['vendor/ort/ort-wasm-simd-threaded.wasm', V, 14848852]];
const FILES = { words: [['models/words-enc.bin', 2, 24035642], ['models/words-dec.bin', 2, 16289465], ['models/words-vocab.json', 2, 248581]], maths: [['models/maths-enc.bin', 6, 6522878], ['models/maths-dec.bin', 6, 2959438], ['models/maths-vocab.json', 6, 2024]] };
let w = null, n = 0, tip = null; const wait = new Map(), ready = new Set();
export const isReady = (...sets) => sets.every(s => ready.has(s));

function worker() {
  if (w) return w; w = new Worker(new URL('read-worker.js' + (localStorage.fsOne ? '?one' : ''), import.meta.url), { type: 'module' });
  w.onmessage = ({ data: d }) => { if (d.progress !== undefined) return progress(d.set, d.progress); const q = wait.get(d.id); wait.delete(d.id); if (d.error && self.crossOriginIsolated && !ready.size && !/download|fetch|network/i.test(d.error)) { localStorage.fsOne = 1; w.terminate(); w = null; } /* some phones refuse several cores: the next try uses one */ if (q) d.error ? q[1](new ReadError(d.error)) : q[0](d.r); };
  w.onerror = e => { const Q = [...wait.values()]; wait.clear(); for (const q of Q) q[1](new ReadError(e.message || 'worker')); w.terminate(); w = null; ready.clear(); }; return w;
}
class ReadError extends Error {}
/* The reader holds a few hundred megabytes. Giving them back when the app is out of sight makes the phone less likely to close it. */
let rest = 0, had = []; document.addEventListener('visibilitychange', () => { clearTimeout(rest); if (document.hidden) rest = setTimeout(() => { if (w && !wait.size) { had = [...ready]; w.terminate(); w = null; ready.clear(); } }, 20000); else if (had.length) warm(...had.splice(0)); });
const send = (set, o, move) => new Promise((ok, no) => { const id = ++n; wait.set(id, [r => { ready.add(set); done(); ok(r); }, e => { done(); no(e); }]); worker().postMessage({ id, set, files: FILES[set], runtime: RT, ...o }, move || []); });
/** Fetch the models ahead of time. */
export const prepare = (...sets) => Promise.all(sets.map(s => send(s, { op: 'load' }))).then(() => { try { localStorage.fsReader = 1; } catch { /* private mode */ } });
/** Start the readers in the background, but only when they are already on this device. */
export const warm = (...sets) => { if (onDevice()) prepare(...sets).catch(() => {}); };
const size = set => Math.round([...RT, ...FILES[set]].reduce((s, f) => s + f[2], 0) / MB);
export const SIZE = Math.round([...RT, ...FILES.words, ...FILES.maths].reduce((t, f) => t + f[2], 0) / MB);
let shown = 0; function progress(set, p) { if (ready.has(set)) return; if (!tip) { shown = Date.now(); tip = h('div.reading.dl', { role: 'status', hidden: true }, h('i'), h('span')); } if (tip.parentNode !== layer()) layer().append(tip); if (p < 1 && Date.now() - shown > 600) tip.hidden = false; tip.lastChild.textContent = p < 1 ? `Getting the ${set === 'words' ? 'handwriting' : 'maths'} reader ready, one time only. ${Math.round(p * size(set))} of ${size(set)} MB` : 'Starting the reader'; }
function done() { if (tip && !wait.size) { tip.remove(); tip = null; } }
export function readError(e, quiet) { console.warn('read', e?.message); if (!quiet) toast(/download|fetch|network/i.test(e?.message || '') ? 'The handwriting reader could not be downloaded. Check your connection and try again.' : 'The handwriting could not be read on this device. Reload the page and try again.'); }

const box = S => S.reduce((b, s) => [Math.min(b[0], s.b[0]), Math.min(b[1], s.b[1]), Math.max(b[2], s.b[2]), Math.max(b[3], s.b[3])], [1e9, 1e9, -1e9, -1e9]);
const byTime = S => [...S].sort((a, b) => (a.t || 0) - (b.t || 0));
/** The same around the points alone, without the width of the pen, as the training pictures were made. */
const tight = S => { const b = [1e9, 1e9, -1e9, -1e9]; for (const s of S) for (const [x, y] of s.pts) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; } return b; };
/** One line of ink as the word reader wants it: dark on white, squeezed when it is long. Same steps as draw.py, which drew the training pictures. */
function picture(S) {
  const b = tight(S), H = Math.max(1, b[3] - b[1]), k = 104 / H, m = 9, W = Math.ceil(Math.max(40, Math.min(3000, (b[2] - b[0]) * k + 2 * m))), kx = Math.min(k, (3000 - 2 * m) / Math.max(1, b[2] - b[0])), a = document.createElement('canvas'); a.width = W; a.height = 122; const c = a.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#fff'; c.fillRect(0, 0, W, 122); c.strokeStyle = c.fillStyle = '#1a1a1a'; c.lineWidth = 4.2; c.lineCap = c.lineJoin = 'round';
  for (const s of S) { const X = p => (p[0] - b[0]) * kx + m, Y = p => (p[1] - b[1]) * k + m; c.beginPath(); if (s.pts.length < 2 || (s.b[2] - s.b[0]) * k < 1.5 && (s.b[3] - s.b[1]) * k < 1.5) { c.arc(X(s.pts[0]), Y(s.pts[0]), 3, 0, 7); c.fill(); continue; } s.pts.forEach((p, i) => i ? c.lineTo(X(p), Y(p)) : c.moveTo(X(p), Y(p))); c.stroke(); }
  // shaped by hand, because every browser's own way looks different: averaging when it shrinks, blending when it grows. The line fills the middle two thirds of a 384 square
  const N = 384, HI = 256, w = Math.round(Math.min(N, Math.max(64, W * .75 * HI / 122))), src = c.getImageData(0, 0, W, 122).data, mid = new Float32Array(w * 122), o = new Uint8Array(N * N).fill(255), near = (n, to, i) => { const f = Math.max(0, Math.min(n - 1, (i + .5) * n / to - .5)), j = Math.min(n - 2, Math.floor(f)); return [j, f - j]; };
  for (let x = 0; x < w; x++) { const p = x * W / w, q = (x + 1) * W / w, [j, f] = near(W, w, x); for (let y = 0; y < 122; y++) { const at = i => src[(y * W + i) * 4]; let t = 0; if (W > w) { for (let i = Math.floor(p); i < q; i++) t += at(i) * (Math.min(q, i + 1) - Math.max(p, i)); t /= q - p; } else t = at(j) * (1 - f) + at(j + 1) * f; mid[y * w + x] = t; } }
  for (let y = 0; y < HI; y++) { const [j, f] = near(122, HI, y); for (let x = 0; x < w; x++) o[(y + (N - HI) / 2) * N + x] = Math.round(mid[j * w + x] * (1 - f) + mid[(j + 1) * w + x] * f); }
  // as 24 by 24 squares, and which of them have ink: the reader soon stops looking at the empty ones
  const px = new Uint8Array(N * N), ink = new Uint8Array(576); for (let k = 0; k < 576; k++) for (let i = 0; i < 256; i++) if ((px[k * 256 + i] = o[((k / 24 | 0) * 16 + (i >> 4)) * N + k % 24 * 16 + (i & 15)]) < 224) ink[k] = 1;
  return { px, ink, max: Math.min(80, 10 + Math.round(W / 22)) };
}
/** The training text spaces out punctuation and marks crossed-out words with #. */
export const tidyWords = t => t.replace(/#/g, ' ').replace(/\s+([.,;:!?)\]}%])/g, '$1').replace(/([([{£$€])\s+/g, '$1').replace(/(\w)\s*'\s*(s|t|re|ve|ll|d|m)\b/g, "$1'$2").replace(/"\s*([^"]*?)\s*"/g, '"$1"').replace(/(\d)\s*([-/])\s*(?=\d)/g, '$1$2').replace(/\s+/g, ' ').trim();
/** Every reading is kept by its strokes, also while it is still being made: a line read ahead is not read again, and one asked for twice is read once. */
const cache = new Map(), once = (k, S, f) => { k += S.map(s => s.id + (s.b?.[0] | 0)).join(); let p = cache.get(k); if (!p) { if (cache.size > 1500) cache.delete(cache.keys().next().value); cache.set(k, p = f()); p.catch(() => cache.delete(k)); } return p; };
/** A long line in pieces, cut at its widest gaps near the middle: less squeezed, so read better, and while someone writes only the last piece is new. */
function pieces(S) {
  const b = tight(S), H = b[3] - b[1], w = b[2] - b[0]; if (w <= 10 * H || S.length < 4) return [S]; const L = S.map(s => [tight([s]), s]).sort((p, q) => p[0][0] - q[0][0]); let r = L[0][0][2], best = 0, at = 0;
  for (let i = 1; i < L.length; i++) { const x = L[i][0][0], g = x - r, v = g * (1 - 1.2 * Math.abs((x + r) / 2 - (b[0] + b[2]) / 2) / w); if (g > .12 * H && v > best) { best = v; at = i; } r = Math.max(r, L[i][0][2]); }
  return at ? [L.slice(0, at), L.slice(at)].flatMap(l => pieces(l.map(x => x[1]))) : [S];
}
const look = async (S, k = 0) => { const p = picture(k ? S.map(s => ({ ...s, pts: s.pts.map(([x, y]) => [x - y * k, y]) })) : S), r = await send('words', p, [p.px.buffer]); return { text: r.text, conf: r.conf, n: r.text.length + 1 }; };
const glance = S => once('w', S, () => look(S));
/** A doubtful piece is looked at twice more, slanted a little each way, and the surest reading counts: one mistake in fifteen fewer. */
const asPiece = S => once('W', S, async () => { let o = await glance(S); if (o.conf < -.3) for (const q of await Promise.all([look(S, .13), look(S, -.13)])) if (q.conf > o.conf) o = q; return o; });
const asWords = async (S, quick) => { const P = await Promise.all(pieces(S).map(quick ? glance : asPiece)), n = P.reduce((t, p) => t + p.n, 0); return { kind: 'words', text: tidyWords(P.map(p => p.text).join(' ')), conf: P.reduce((t, p) => t + p.conf * p.n, 0) / n }; };
const names = s => new Set((s.match(/[A-Za-z_]\w*/g) || []).filter(x => !/^(a?sin|a?cos|a?tan|sinh|cosh|tanh|sec|csc|cot|exp|ln|log\d*|sqrt|pi|e|abs|deg|diff|integrate|defint|limit|sum|product)$/.test(x)));
const asMaths = S => once('m', S, async () => {
  const P = byTime(S).map(s => s.pts), look = async (k, w) => { const r = await send('maths', { strokes: P.map(s => s.map(p => [p[0] * w - p[1] * k, p[1]])) }), t = r.latex.replace(/\\equiv\s*$/, '='); return { kind: 'maths', prose: r.prose, latex: t, conf: r.conf, expr: r.prose ? null : latexToExpr(t) }; };
  let o = await look(0, 1); if (!o.prose && (o.conf < -.22 || !o.expr) || o.prose && o.conf < -.45) for (const [k, w] of [[.13, 1], [-.13, 1.1]]) { const q = await look(k, w), v = x => x.conf + (x.prose || x.expr ? 0 : -.35); if (v(q) > v(o)) o = q; } // a doubtful line is looked at again, slanted a little each way
  return o;
});
const odd = t => (/(?<![\d.])0[a-z(\\]/.test(t) ? .15 : 0) + (/(\d)\1{5}/.test(t) ? .3 : 0) + (/\\frac \{(.+?)\}\{\1\}/.test(t) ? .15 : 0) + (/(?<![a-z\\])i(?![a-z])/.test(t) && !/sum/.test(t) ? .3 : 0); // 0x, 1111111, 5/5 and a lone i are nearly always misread
/** The likeliest readings of ink that is known to be a sum, using only what a sum can contain and only those that can be worked out. */
const asSum = S => once('s', S, async () => {
  const o = new Map(), P = byTime(S).map(s => s.pts);
  for (const [k, w] of [[0, 1], [.13, 1], [-.13, 1.1]]) {
    const r = await send('maths', { sum: true, strokes: P.map(s => s.map(p => [p[0] * w - p[1] * k, p[1]])) });
    for (const x of [r, ...r.others]) { x.conf -= odd(x.latex); const expr = latexToExpr(x.latex); if (expr && (!o.has(x.latex) || o.get(x.latex).conf < x.conf)) o.set(x.latex, { kind: 'maths', prose: false, latex: x.latex, conf: x.conf, expr }); }
    if (r.conf > -.12 && o.size) break;
  }
  return [...o.values()].sort((a, b) => b.conf - a.conf);
});
/* ---------- a line: prose, maths, or prose that ends in maths ---------- */
const MATHS_OK = -.55, SUM_OK = -.5;
const isEquals = (a, b) => { const f = s => s.b[2] - s.b[0] > 2 * Math.max(3, s.b[3] - s.b[1]), w = s => s.b[2] - s.b[0]; return f(a) && f(b) && Math.min(w(a), w(b)) > .5 * Math.max(w(a), w(b)) && Math.min(a.b[2], b.b[2]) - Math.max(a.b[0], b.b[0]) > .5 * Math.min(w(a), w(b)) && Math.abs(a.b[1] - b.b[1]) < Math.max(w(a), w(b)); };
/** Strokes split where the writer left a word-sized gap. */
function chunks(S, H) { const L = [...S].sort((a, b) => a.b[0] - b.b[0]), o = [[L[0]]]; let r = L[0].b[2]; for (const s of L.slice(1)) { if (s.b[0] - r > H * .55) o.push([]); o.at(-1).push(s); r = Math.max(r, s.b[2]); } return o; }
const plain = x => /^[\d.,%\s]+$/.test(x);
async function readLine(l, quick) {
  const m = await asMaths(l.s);
  if (!m.prose && m.conf > MATHS_OK && !/^\\?[a-zA-Z\s.,]*$/.test(m.latex)) return plain(m.latex) ? [{ kind: 'words', text: m.latex.replace(/\s/g, ''), conf: m.conf }] : [m];
  const eq = l.s.find(a => l.s.some(b => a !== b && isEquals(a, b))), sum = async min => l.s.length < 24 && (await asSum(l.s)).find(m => m.conf > min && /=/.test(m.latex) && /\d|=$/.test(m.latex)); // the word reader has no idea of sums, so a line with an = gets a second look as one
  if (eq) { // "Let x = 5": the longest run of words around the equals sign that reads as maths
    const C = chunks(l.s, l.h), at = C.findIndex(c => c.includes(eq)), core = await asMaths(C.slice(Math.max(0, at - 1), at + 2).flat());
    // shortcut: looks at most 4 words left and 5 right of the sign, widen if long sums inside sentences are missed
    if (!core.prose && core.conf > MATHS_OK * 1.5) for (let i = Math.max(0, at - 4); i <= at; i++) for (let j = Math.min(C.length, at + 6); j > at; j--) {
      if (!i && j === C.length) continue;
      const r = await asMaths(C.slice(i, j).flat()); if (r.prose || r.conf < MATHS_OK * .7 || !/=/.test(r.latex)) continue;
      const a = C.slice(0, i).flat(), z = C.slice(j).flat(); return [a.length && await asWords(a, quick), r, z.length && await asWords(z, quick)].filter(Boolean);
    }
  }
  const q = eq && await sum(SUM_OK); if (q) return [q]; const w = await asWords(l.s, quick), z = !eq && w.conf < -.45 && await sum(-.35); return [z || w];
}
/** Function names upright and room before dx, for showing. */
const nice = t => t.replace(/(?<![a-zA-Z\\])(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|sec|cot|log|ln|exp)(?![a-z]{2})/g, '\\$1 ').replace(/(\\int.*[^\\\s,])\s*d([a-z])(?![a-z])/, '$1\\,d$2');
const mdLine = P => P.map(p => p.kind === 'words' ? p.text : `$${nice(p.latex)}$`).join(' ').trim();

/** Lines of ink (from rows() in ink.js) -> Markdown, with paragraphs, bullets and underlined titles. `quick` is for showing it while the pen still moves: no second look at doubtful words. */
export async function readInk(lines, { onLine, signal, answers, quick } = {}) {
  const out = [], right = Math.max(...lines.map(l => l.b[2])), left = Math.min(...lines.map(l => l.b[0])); let prev = null;
  for (const [i, l] of lines.entries()) {
    if (signal?.aborted) return '';
    if (l.cells) { const R = []; for (const r of l.cells) { const c = []; for (const L of r) c.push(L.length ? (await readInk(L, { signal, answers, quick })).replace(/\$\$/g, '$').replace(/^(#+|-) /gm, '').replace(/\s*\n+\s*/g, ' ').replace(/\|/g, '\\vert ') : ''); R.push('| ' + c.join(' | ') + ' |'); } R.splice(1, 0, '|' + ' --- |'.repeat(l.cells[0].length)); out.push(R.join('\n')); prev = null; onLine?.(i + 1, lines.length); continue; }
    if (l.s.length === 1 && l.b[3] - l.b[1] < l.h * .5 && l.b[2] - l.b[0] > l.h * 3) { // a rule under a line makes it a title
      if (prev && l.b[2] - l.b[0] > .6 * (prev.b[2] - prev.b[0]) && !/^[#$]/.test(out.at(-1) || '')) out[out.length - 1] = '## ' + out.at(-1).replace(/^- /, ''); prev = null; continue;
    }
    let S = l.s, head = ''; const first = [...S].sort((a, b) => a.b[0] - b.b[0])[0], rest = S.filter(s => s !== first), w = first.b[2] - first.b[0], hh = first.b[3] - first.b[1];
    if (rest.length > 1 && hh < l.h * .4 && w < l.h * 1.1 && Math.min(...rest.map(s => s.b[0])) - first.b[2] > l.h * .35 && !isEquals(first, rest[0])) { const m = await asMaths(rest); if (m.prose || w < l.h * .4) { head = '- '; S = rest; } }
    const ans = S.map(s => answers?.get(s.id)).find(Boolean), P = ans && S.filter(s => answers.get(s.id) === ans).length >= .7 * S.length ? [{ kind: 'maths', latex: ans }] : await readLine({ ...l, s: S }, quick), t = mdLine(P); onLine?.(i + 1, lines.length); if (!t) continue; const words = P[0].kind === 'words', gap = prev ? l.b[1] - prev.b[3] : 0;
    if (P.length === 1 && !words) out.push('$$' + nice(P[0].latex) + '$$');
    else if (prev?.words && !head && words && gap < l.h * 1.4 && prev.b[2] > left + .75 * (right - left) && !/[.:!?]$/.test(out.at(-1)) && !/^#/.test(out.at(-1))) out[out.length - 1] += ' ' + t;
    else out.push(head + t.replace(/^(#|[-+*] )/, '\\$1'));
    if (l.under && words && !/^#/.test(out.at(-1))) out[out.length - 1] = '## ' + out.at(-1).replace(/^- /, '');
    prev = l.under ? null : { b: l.b, words };
  }
  try { localStorage.fsReader = 1; } catch { /* private mode */ } return out.join('\n\n').replace(/\n\n(?=- )/g, '\n');
}
/** Read these lines quietly while the pen rests, so that the text is there when it is asked for. A newer call replaces an older one between lines. */
let next = null, going = false;
export function ahead(lines, o) { if (!onDevice() || !lines.length) return; next = [lines, o]; if (going) return; going = true; (async () => { while (next) { const [l, o] = next; next = null; await readInk(l, { ...o, signal: { get aborted() { return !!next; } } }).catch(e => readError(e, true)); } going = false; })(); }
/** Has this device already fetched the readers? Background reading waits for that. */
export const onDevice = () => { try { return !!localStorage.fsReader; } catch { return false; } };

/** Each written line as maths, for solving and checking: {latex, expr, conf, words}. */
export async function readMaths(lines) {
  const o = []; for (const l of lines) { const P = await readLine(l), m = P.find(p => p.kind === 'maths'); o.push(m ? { ...m, sure: m.conf > -.3 } : { words: true, text: P[0]?.text || '', latex: '', expr: null, conf: P[0]?.conf || 0 }); } return o;
}
/** The sum before an equals sign, plus whatever written above it that the sum needs. */
export async function readSum(strokes, above, tail, sure) {
  const all = await asSum(strokes), ends = m => /=$/.test(m.latex.trim()); let L0 = all.filter(ends); if (!sure && (!L0.length || L0[0] !== all[0])) return null; // only the reader can tell a joined-up = from a minus
  if (sure && !(L0[0]?.conf > -.3)) L0.push(...await asSum(strokes.filter(s => !tail.includes(s))));
  L0 = L0.filter(m => m.conf > SUM_OK - (strokes.length < 6 ? .35 : 0)).map(m => { const latex = m.latex.replace(/=\s*$/, '').trim(); return { latex, expr: latexToExpr(latex), conf: m.conf }; }).filter(m => m.expr && !/=/.test(m.expr)); if (!L0.length) return null;
  const L = [], given = []; if (L0.some(m => names(m.expr).size)) for (const l of above) { let r = await asMaths(l.s); if (r.prose || !r.expr || r.conf < -.2) r = (await asSum(l.s)).find(m => /[^=]=[^=]/.test(m.expr)) || r; if (!r.prose && r.conf > -.4 && r.expr && /.=./.test(r.expr)) L.push(r.expr); }
  const known = new Set(L.flatMap(e => [...names(e)])), score = m => m.conf - [...names(m.expr)].reduce((t, x) => t + (known.has(x) ? -.05 : x.length > 1 ? .4 : .15), 0); // letters that appear above are likelier than ones that do not
  const raw = Math.max(...L0.map(m => m.conf)), { latex, expr, conf } = L0.sort((a, b) => score(b) - score(a))[0]; if (raw - conf > .2) return null; // no answer is better than a guess
  const need = names(expr); if ([...need].some(x => x.length > 1 && !known.has(x))) return null;
  for (let more = need.size > 0; more;) { more = false; for (const e of L) if (!given.includes(e) && [...names(e)].some(x => need.has(x))) { given.push(e); names(e).forEach(x => need.add(x)); more = true; } }
  return { expr, latex, given: given.sort((a, b) => L.indexOf(a) - L.indexOf(b)) };
}
