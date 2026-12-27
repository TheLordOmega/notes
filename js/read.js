// Handwriting to text and maths without leaving the device. Talks to read-worker.js and decides what is prose and what is maths.
import { latexToExpr } from './latex.js';
import { toast, h, layer } from './util.js';

const V = 1, MB = 1048576;
const RT = [['vendor/ort/ort-wasm-simd-threaded.wasm', V, 14848852]];
const FILES = { words: [['models/words-enc.bin', 1, 26471490], ['models/words-cross.bin', 1, 1346934], ['models/words-dec.bin', 1, 27193853], ['models/words-vocab.json', 1, 734550]], maths: [['models/maths-enc.bin', 3, 6585393], ['models/maths-dec.bin', 3, 3871553], ['models/maths-vocab.json', 3, 2024]] };
let w = null, n = 0, tip = null; const wait = new Map(), ready = new Set();
export const isReady = (...sets) => sets.every(s => ready.has(s));

function worker() {
  if (w) return w; w = new Worker(new URL('read-worker.js' + (localStorage.fsOne ? '?one' : ''), import.meta.url), { type: 'module' });
  w.onmessage = ({ data: d }) => { if (d.progress !== undefined) return progress(d.set, d.progress); const q = wait.get(d.id); wait.delete(d.id); if (d.error && self.crossOriginIsolated && !ready.size && !/download|fetch|network/i.test(d.error)) { localStorage.fsOne = 1; w.terminate(); w = null; } /* some phones refuse several cores: the next try uses one */ if (q) d.error ? q[1](new ReadError(d.error)) : q[0](d.r); };
  w.onerror = e => { const Q = [...wait.values()]; wait.clear(); for (const q of Q) q[1](new ReadError(e.message || 'worker')); w.terminate(); w = null; ready.clear(); }; return w;
}
class ReadError extends Error {}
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
/** One line of ink as the word reader wants it: dark on white, squeezed into a 384 square. */
function picture(S) {
  const b = box(S), H = Math.max(24, b[3] - b[1]), k = 104 / H, m = 9, W = Math.max(40, Math.min(3000, (b[2] - b[0]) * k + 2 * m)), a = document.createElement('canvas'); a.width = Math.ceil(W); a.height = 104 + 2 * m; const c = a.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, a.width, a.height); c.strokeStyle = c.fillStyle = '#1a1a1a'; c.lineWidth = 4.2; c.lineCap = c.lineJoin = 'round';
  const top = m + (104 - (b[3] - b[1]) * k) / 2; for (const s of S) { c.beginPath(); s.pts.forEach((p, i) => { const x = (p[0] - b[0]) * k + m, y = (p[1] - b[1]) * k + top; i ? c.lineTo(x, y) : c.moveTo(x, y); }); if (s.pts.length < 2 || s.b[2] - s.b[0] + s.b[3] - s.b[1] < 2) { const p = s.pts[0]; c.beginPath(); c.arc((p[0] - b[0]) * k + m, (p[1] - b[1]) * k + top, 3, 0, 7); c.fill(); } else c.stroke(); }
  const q = document.createElement('canvas'); q.width = q.height = 384; const d = q.getContext('2d', { willReadFrequently: true }); d.imageSmoothingQuality = 'high'; d.drawImage(a, 0, 0, 384, 384); const px = d.getImageData(0, 0, 384, 384).data, o = new Uint8Array(384 * 384); for (let i = 0; i < o.length; i++) o[i] = px[i * 4]; return { px: o, max: Math.min(80, 10 + Math.round(W / 22)) };
}
/** The training text spaces out punctuation and marks crossed-out words with #. */
export const tidyWords = t => t.replace(/#/g, ' ').replace(/\s+([.,;:!?)\]}%])/g, '$1').replace(/([([{£$€])\s+/g, '$1').replace(/(\w)\s*'\s*(s|t|re|ve|ll|d|m)\b/g, "$1'$2").replace(/"\s*([^"]*?)\s*"/g, '"$1"').replace(/(\d)\s*([-/])\s*(?=\d)/g, '$1$2').replace(/\s+/g, ' ').trim();
const asWords = async S => { const p = picture(S), r = await send('words', p, [p.px.buffer]); return { kind: 'words', text: tidyWords(r.text), conf: r.conf }; };
const cache = new Map(); // a line that has not changed is not read twice
const asMaths = async S => { const key = S.map(s => s.id + (s.b?.[0] | 0)).join(); if (cache.has(key)) return cache.get(key); const r = await send('maths', { strokes: byTime(S).map(s => s.pts.map(p => [p[0], p[1]])) }); const o = { kind: 'maths', prose: r.prose, latex: r.latex, conf: r.conf, expr: r.prose ? null : latexToExpr(r.latex) }; if (cache.size > 400) cache.clear(); cache.set(key, o); return o; };
/* ---------- a line: prose, maths, or prose that ends in maths ---------- */
const MATHS_OK = -.55;
const isEquals = (a, b) => { const f = s => s.b[2] - s.b[0] > 2 * Math.max(3, s.b[3] - s.b[1]), w = s => s.b[2] - s.b[0]; return f(a) && f(b) && Math.min(w(a), w(b)) > .5 * Math.max(w(a), w(b)) && Math.min(a.b[2], b.b[2]) - Math.max(a.b[0], b.b[0]) > .5 * Math.min(w(a), w(b)) && Math.abs(a.b[1] - b.b[1]) < Math.max(w(a), w(b)); };
/** Strokes split where the writer left a word-sized gap. */
function chunks(S, H) { const L = [...S].sort((a, b) => a.b[0] - b.b[0]), o = [[L[0]]]; let r = L[0].b[2]; for (const s of L.slice(1)) { if (s.b[0] - r > H * .55) o.push([]); o.at(-1).push(s); r = Math.max(r, s.b[2]); } return o; }
const plain = x => /^[\d.,%\s]+$/.test(x);
async function readLine(l) {
  const m = await asMaths(l.s);
  if (!m.prose && m.conf > MATHS_OK && !/^\\?[a-zA-Z\s.,]*$/.test(m.latex)) return plain(m.latex) ? [{ kind: 'words', text: m.latex.replace(/\s/g, ''), conf: m.conf }] : [m];
  const eq = l.s.find(a => l.s.some(b => a !== b && isEquals(a, b)));
  if (eq) { // "Let x = 5": the longest run of words around the equals sign that reads as maths
    const C = chunks(l.s, l.h), at = C.findIndex(c => c.includes(eq)), core = await asMaths(C.slice(Math.max(0, at - 1), at + 2).flat());
    // shortcut: looks at most 4 words left and 5 right of the sign, widen if long sums inside sentences are missed
    if (!core.prose && core.conf > MATHS_OK * 1.5) for (let i = Math.max(0, at - 4); i <= at; i++) for (let j = Math.min(C.length, at + 6); j > at; j--) {
      if (!i && j === C.length) continue;
      const r = await asMaths(C.slice(i, j).flat()); if (r.prose || r.conf < MATHS_OK * .7 || !/=/.test(r.latex)) continue;
      const a = C.slice(0, i).flat(), z = C.slice(j).flat(); return [a.length && await asWords(a), r, z.length && await asWords(z)].filter(Boolean);
    }
  }
  return [await asWords(l.s)];
}
const mdLine = P => P.map(p => p.kind === 'words' ? p.text : `$${p.latex}$`).join(' ').trim();

/** Lines of ink (from rows() in ink.js) -> Markdown, with paragraphs, bullets and underlined titles. */
export async function readInk(lines, { onLine, signal } = {}) {
  const out = [], right = Math.max(...lines.map(l => l.b[2])), left = Math.min(...lines.map(l => l.b[0])); let prev = null;
  for (const [i, l] of lines.entries()) {
    if (signal?.aborted) return '';
    if (l.s.length === 1 && l.b[3] - l.b[1] < l.h * .5 && l.b[2] - l.b[0] > l.h * 3) { // a rule under a line makes it a title
      if (prev && l.b[2] - l.b[0] > .6 * (prev.b[2] - prev.b[0]) && !/^[#$]/.test(out.at(-1) || '')) out[out.length - 1] = '## ' + out.at(-1).replace(/^- /, ''); prev = null; continue;
    }
    let S = l.s, head = ''; const first = [...S].sort((a, b) => a.b[0] - b.b[0])[0], rest = S.filter(s => s !== first), w = first.b[2] - first.b[0], hh = first.b[3] - first.b[1];
    if (rest.length > 1 && hh < l.h * .4 && w < l.h * 1.1 && Math.min(...rest.map(s => s.b[0])) - first.b[2] > l.h * .35 && !isEquals(first, rest[0])) { const m = await asMaths(rest); if (m.prose || w < l.h * .4) { head = '- '; S = rest; } }
    const P = await readLine({ ...l, s: S }), t = mdLine(P); onLine?.(i + 1, lines.length); if (!t) continue; const words = P[0].kind === 'words', gap = prev ? l.b[1] - prev.b[3] : 0;
    if (P.length === 1 && !words) out.push('$$' + P[0].latex + '$$');
    else if (prev?.words && !head && words && gap < l.h * 1.4 && prev.b[2] > left + .75 * (right - left) && !/[.:!?]$/.test(out.at(-1)) && !/^#/.test(out.at(-1))) out[out.length - 1] += ' ' + t;
    else out.push(head + t.replace(/^(#|[-+*] )/, '\\$1'));
    prev = { b: l.b, words };
  }
  try { localStorage.fsReader = 1; } catch { /* private mode */ } return out.join('\n\n').replace(/\n\n(?=- )/g, '\n');
}
/** Has this device already fetched the readers? Background reading waits for that. */
export const onDevice = () => { try { return !!localStorage.fsReader; } catch { return false; } };

/** Each written line as maths, for solving and checking: {latex, expr, conf, words}. */
export async function readMaths(lines) {
  const o = []; for (const l of lines) { const P = await readLine(l), m = P.find(p => p.kind === 'maths'); o.push(m ? { ...m, sure: m.conf > -.3 } : { words: true, text: P[0]?.text || '', latex: '', expr: null, conf: P[0]?.conf || 0 }); } return o;
}
const names = s => new Set((s.match(/[A-Za-z_]\w*/g) || []).filter(x => !/^(a?sin|a?cos|a?tan|ln|log\d*|sqrt|pi|e|abs|deg|diff|integrate|defint|limit|sum|product)$/.test(x)));
/** The sum before an equals sign, plus whatever written above it that the sum needs. */
export async function readSum(strokes, above) {
  const m = await asMaths(strokes); if (m.prose || m.conf < MATHS_OK || !m.latex) return null;
  const latex = m.latex.replace(/=\s*$/, '').trim(), expr = latexToExpr(latex); if (!expr || /=/.test(expr)) return null;
  const need = names(expr), given = [], L = []; if (!need.size) return { expr, latex, given };
  for (const l of above) { const r = await asMaths(l.s); if (!r.prose && r.conf > -.4 && r.expr && /=/.test(r.expr)) L.push(r.expr); }
  for (let more = true; more;) { more = false; for (const e of L) if (!given.includes(e) && [...names(e)].some(x => need.has(x))) { given.push(e); names(e).forEach(x => need.add(x)); more = true; } }
  return { expr, latex, given: given.sort((a, b) => L.indexOf(a) - L.indexOf(b)) };
}
