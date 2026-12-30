// Handwriting recognition on this device. Two small neural networks: one reads words from a picture of the line, one reads maths from the pen strokes.
import * as ort from '../vendor/ort/ort.wasm.min.mjs';

const at = p => new URL('../' + p, import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated && !location.search ? Math.min(4, navigator.hardwareConcurrency || 1) : 1; ort.env.logLevel = 'error';

/* ---------- files: kept in IndexedDB so they are downloaded once ---------- */
const db = new Promise(r => { try { const q = indexedDB.open('foolscap-models', 1); q.onupgradeneeded = () => q.result.createObjectStore('f'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch { r(null); } });
const idb = async (mode, f) => { const d = await db; if (!d) return; return new Promise(r => { try { const q = f(d.transaction('f', mode).objectStore('f')); q.onsuccess = () => r(q.result); q.onerror = () => r(); } catch { r(); } }); };
const b64 = Uint8Array.fromBase64 ? s => Uint8Array.fromBase64(s) : s => { const t = atob(s), o = new Uint8Array(t.length); for (let i = 0; i < o.length; i++) o[i] = t.charCodeAt(i); return o; };
async function get(url, out, step) { // fills out from the file, whatever length it has
  const res = await fetch(at(url)); if (!res.ok) throw new Error('download ' + res.status); const rd = res.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; out(value); step(value.length); }
}
async function file([name, ver, size, parts], step) {
  const key = name + '@' + ver, had = await idb('readonly', s => s.get(key)); if (had?.byteLength === size) { step(size); return had; }
  const out = new Uint8Array(size); let n = 0; const add = v => { if (n + v.length > size) throw new Error('download size'); out.set(v, n); n += v.length; };
  if (!parts) await get(name, add, step);
  else for (let i = 1; i <= parts; i++) { const d = new TextDecoder(); let t = ''; await get(`${name}.${i}.json`, v => t += d.decode(v, { stream: true }), k => step(k * .75)); for (const s of JSON.parse(t)) add(b64(s)); } // pages are served JSON but not raw model files
  if (n !== size) throw new Error('download incomplete');
  const old = await idb('readonly', s => s.getAllKeys()) || []; for (const k of old) if (k.startsWith(name + '@')) await idb('readwrite', s => s.delete(k)); await idb('readwrite', s => s.put(out.buffer, key)); return out.buffer;
}
let runtime; const sets = {};
const load = (set, files, rt) => sets[set] ??= (async () => {
  const all = [...rt, ...files], total = all.reduce((s, f) => s + f[2], 0); let got = 0, last = 0; const step = n => { got += n; if (got - last > 4e5) { last = got; postMessage({ progress: Math.min(1, got / total), set }); } };
  runtime ??= file(rt[0], step).then(b => { ort.env.wasm.wasmBinary = b; ort.env.wasm.wasmPaths = { mjs: at('vendor/ort/ort-wasm-simd-threaded.mjs') }; }); await runtime; const buf = await Promise.all(files.map(f => file(f, step))); if (set === 'words') idb('readonly', s => s.getAllKeys()).then(K => { for (const k of K || []) if (k.startsWith('models/words-cross')) idb('readwrite', s => s.delete(k)); }); /* a file only the first word reader had */
  const S = {}; for (let i = 0; i < files.length; i++) { const k = files[i][0].match(/-(\w+)(\.\w+)?$/)[1]; S[k] = /json$/.test(files[i][0]) ? JSON.parse(new TextDecoder().decode(buf[i])) : await ort.InferenceSession.create(new Uint8Array(buf[i]), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); } return S;
})().catch(e => { delete sets[set]; runtime = undefined; throw e; });

const F = (d, s) => new ort.Tensor('float32', d, s), I = (t, s = [t.length]) => new ort.Tensor('int64', BigInt64Array.from(t, BigInt), s);
/** One symbol further for every reading at once. pick says which earlier reading each one goes on from. */
const step = async (S, m, y, pick, k) => { const r = await S.dec.run({ y: I(y, [y.length, 1]), p: I([k]), pick: I(pick), past: m.past, cross: m.cross }); m.past = r.present; return r.logits.data; };
const memory = (cross, heads, size) => ({ cross, past: F(new Float32Array(0), [cross.dims[0], 1, heads, 0, size]) });

/* ---------- words ---------- */
async function words(S, px, ink, max) {
  const x = new Float32Array(px.length); for (let i = 0; i < x.length; i++) x[i] = px[i] / 127.5 - 1;
  const m = memory((await S.enc.run({ x: F(x, [1, 576, 256]), ink: F(Float32Array.from(ink), [1, 576]) })).cross, 8, 32); let t = 2, lp = 0, o = []; // one reading at a time: three side by side were no better on real handwriting
  while (o.length < max) { const l = await step(S, m, [t], [0], o.length); let b = 1; for (let j = 2; j < l.length; j++) if (l[j] > l[b]) b = j; let z = 0; for (let j = 1; j < l.length; j++) z += Math.exp(l[j] - l[b]); lp -= Math.log(z); if (b === 2) break; o.push(t = b); if (o.length > 6 && o.slice(-6).every((v, i, a) => v === a[i % 2])) { o = o.slice(0, -5); break; } } // a short loop means it lost the line
  return { text: o.map(i => S.vocab[i] || '').join('').replace(/▁/g, ' ').trim(), conf: lp / (o.length + 1) };
}

/* ---------- maths ---------- */
const SP = .11, MAXP = 1400;
/** Same steps as the training data: scale by the typical stroke, then points at even spacing along each stroke. */
export function feats(strokes) {
  const ext = strokes.map(s => { const X = s.map(p => p[0]), Y = s.map(p => p[1]); return Math.max(Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y)); }), mx = Math.max(...ext), big = ext.filter(e => e > mx * .12).sort((a, b) => a - b), md = big.length ? (big[(big.length - 1) >> 1] + big[big.length >> 1]) / 2 : 1, u = md > 0 ? md : 1;
  const all = strokes.flat(), ox = Math.min(...all.map(p => p[0])), oy = (Math.min(...all.map(p => p[1])) + Math.max(...all.map(p => p[1]))) / 2, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]); const tot = strokes.reduce((t, s) => t + s.reduce((q, p, i) => i ? q + dist(p, s[i - 1]) : q, 0), 0) / u, sp = Math.max(SP, tot / MAXP), out = [];
  for (const s of strokes) { const P = s.map(p => [(p[0] - ox) / u, (p[1] - oy) / u]), c = [0]; for (let i = 1; i < P.length; i++) c.push(c[i - 1] + dist(P[i], P[i - 1])); const L = c.at(-1), n = Math.max(2, Math.floor(L / sp) + 1); let j = 0; for (let k = 0; k < n; k++) { const d = L * k / (n - 1); while (j < P.length - 2 && c[j + 1] < d) j++; const a = P[j], b = P[j + 1] || a, w = c[j + 1] > c[j] ? Math.min(1, (d - c[j]) / (c[j + 1] - c[j])) : 0; out.push(a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, k === 0 ? 1 : 0, k === n - 1 ? 1 : 0); } }
  while (out.length % 16) out.push(0, 0, 0, 0); return Float32Array.from(out);
}
/** What a sum can be made of. Everything else (hats, script letters, arrows) is left out when the line is known to be a sum. */
const SUM = /^([\w(){}[\]=+\-,.|/*!&]|\}\{|\^\{|\\\\|<\/s>|\\(frac|sqrt|int|sum|pi|theta|infty|cdot|times|div|rightarrow|begin\{matrix\}|end\{matrix\}|%))$/, LOW = /\\int|\\sum|log|lim/;
async function maths(S, strokes, sum) {
  const W = sum ? 4 : 2, no = sum ? S.no ??= S.vocab.flatMap((t, i) => SUM.test(t) ? [] : [i]) : []; // readings kept side by side; symbols ruled out
  const x = feats(strokes), mem = memory((await S.enc.run({ x: F(x, [1, x.length / 4, 4]) })).cross, 4, 64), V = S.vocab.length; let beams = [{ y: [1], lp: 0, from: 0 }]; const done = [];
  for (let k = 0; k < 90 && beams.length; k++) {
    const next = [], all = await step(S, mem, beams.map(b => b.y.at(-1)), beams.map(b => b.from), k); for (const [from, b] of beams.entries()) { const l = all.subarray(from * V, from * V + V); for (const j of no) if (S.vocab[j] !== '_{' || !LOW.test(b.y.map(t => S.vocab[t]).join(''))) l[j] = -1e9; let m = -1e9; for (const v of l) if (v > m) m = v; let z = 0; for (const v of l) z += Math.exp(v - m); const lz = m + Math.log(z); const c = []; for (let j = 0; j < l.length; j++) if (l[j] > m - 5) c.push([j, l[j] - lz]); c.sort((a, b) => b[1] - a[1]); for (const [j, p] of c.slice(0, W)) (j === 2 ? done : next).push({ y: [...b.y, j], lp: b.lp + p, from }); }
    next.sort((a, b) => b.lp - a.lp); beams = next.slice(0, W); if (k > 9 && !done.length && beams[0]?.lp / (k + 1) < -1.1) break; /* lost: not maths */ done.sort((a, b) => b.lp / b.y.length - a.lp / a.y.length); if (done.length && (!beams.length || done[0].lp >= beams[0].lp + (sum ? 2.5 : 0))) break;
  }
  const show = b => ({ prose: b.y[1] === 3, latex: b.y.slice(1).filter(t => t !== 2).map(t => S.vocab[t]).map(t => /^\\[a-zA-Z]+$/.test(t) ? t + ' ' : t).join('').trim(), conf: done.length ? b.lp / (b.y.length - 1) : -9 });
  return { ...show(done[0] || beams[0]), ...(sum && { others: done.slice(1, 8).map(show) }) };
}

/* ---------- the queue ---------- */
const first = { words: S => words(S, new Uint8Array(576 * 256), Array.from({ length: 576 }, (_, i) => +(i > 380)), 2), maths: S => maths(S, [[[0, 0], [9, 9]]]) }; // the very first run is the slow one, so nobody waits for it
let chain = Promise.resolve();
self.onmessage = ({ data: d }) => { chain = chain.then(async () => { try { const fresh = !sets[d.set], S = await load(d.set, d.files, d.runtime); if (fresh) await first[d.set](S); postMessage({ id: d.id, r: d.op === 'load' ? true : d.set === 'words' ? await words(S, d.px, d.ink, d.max) : await maths(S, d.strokes, d.sum) }); } catch (e) { postMessage({ id: d.id, error: String(e?.message || e) }); } }); };
