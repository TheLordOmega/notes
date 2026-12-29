// The pen engine: input, strokes, pages, selection, undo, and drawing. The toolbar and panels live in inkview.js.
import { getStroke } from '../vendor/perfect-freehand.js';
import { h, android, uid, clamp, debounce, dark } from './util.js';
import { put, del, watchNote, DEVICE, prefs } from './store.js';
import { rows, layout, equalsIn } from './rows.js';
import { pace } from './glass.js';
export { rows };

/* ---------- compact stroke encoding: zig-zag deltas, 5 bits a character ---------- */
const AB = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', BA = Object.fromEntries([...AB].map((c, i) => [c, i]));
export function pack(pts) { let o = '', px = 0, py = 0, pp = 0; const w = n => { n = n < 0 ? -n * 2 - 1 : n * 2; do { const d = n & 31; n = Math.floor(n / 32); o += AB[n ? d | 32 : d]; } while (n); }; for (const [x, y, p] of pts) { const a = Math.round(x * 10), b = Math.round(y * 10), c = Math.round((p ?? .5) * 50); w(a - px); w(b - py); w(c - pp); px = a; py = b; pp = c; } return o; }
export function unpack(s) { const out = [], v = [0, 0, 0]; let i = 0, j = 0; while (i < s.length) { let n = 0, m = 1, d; do { d = BA[s[i++]]; n += (d & 31) * m; m *= 32; } while (d & 32 && i < s.length); v[j] += n & 1 ? -(n + 1) / 2 : n / 2; if (++j === 3) { j = 0; out.push([v[0] / 10, v[1] / 10, v[2] / 50]); } } return out; }

export const PENS = {
  fountain: { name: 'Fountain pen', thin: .6, size: 1.7, w: 2.2 }, ball: { name: 'Ballpoint', thin: .12, size: 1.25, w: 1.8 }, pencil: { name: 'Pencil', thin: .35, size: 1.5, w: 2.4 },
  brush: { name: 'Brush', thin: .85, size: 3.2, w: 3 }, hi: { name: 'Highlighter', w: 18 },
};
const f2 = n => +n.toFixed(2);
/** SVG path for a stroke: a filled outline for pens, or a centre line (line:true) for highlighter, dashes and shapes. */
export function shapeOf(s) {
  const P = s.pts;
  if (s.k === 'shape') return { line: true, d: P.map(([x, y, p], i) => (i && p ? 'L' : 'M') + f2(x) + ' ' + f2(y)).join('') };
  if (s.k === 'hi' || s.ds) {
    if (P.length < 3) return { line: true, d: `M${f2(P[0][0])} ${f2(P[0][1])}L${f2(P.at(-1)[0] + .01)} ${f2(P.at(-1)[1])}` };
    let d = `M${f2(P[0][0])} ${f2(P[0][1])}`; for (let i = 1; i < P.length - 1; i++) d += `Q${f2(P[i][0])} ${f2(P[i][1])} ${f2((P[i][0] + P[i + 1][0]) / 2)} ${f2((P[i][1] + P[i + 1][1]) / 2)}`;
    return { line: true, d: d + `L${f2(P.at(-1)[0])} ${f2(P.at(-1)[1])}` };
  }
  const t = PENS[s.k] || PENS.ball;
  const o = getStroke(P, { size: s.w * t.size, thinning: t.thin, smoothing: .55, streamline: .3, simulatePressure: !s.pr, last: true });
  if (!o.length) return { d: '' };
  let d = `M${f2(o[0][0])} ${f2(o[0][1])}`; for (let i = 0; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length]; d += `Q${f2(a[0])} ${f2(a[1])} ${f2((a[0] + b[0]) / 2)} ${f2((a[1] + b[1]) / 2)}`; }
  return { d: d + 'Z' };
}
export const dashOf = s => s.ds === 1 ? [s.w * 3.5, s.w * 2.6] : s.ds === 2 ? [.01, s.w * 2.4] : [];
export function bbox(pts, pad = 0) { let a = 1 / 0, b = 1 / 0, c = -1 / 0, d = -1 / 0; for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; } return [a - pad, b - pad, c + pad, d + pad]; }
export const union = L => L.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [1 / 0, 1 / 0, -1 / 0, -1 / 0]);
const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const prep = s => { s.b = bbox(s.pts, s.w * (s.k === 'brush' ? 2 : 1) + 1); s.path = null; return s; };
const enc = s => [s.k, s.c, f2(s.w), s.ds || 0, s.t, s.dur || 0, pack(s.pts), s.pr ? 1 : 0];
const decStroke = (id, e, chunk) => prep({ id, k: e[0], c: e[1], w: e[2], ds: e[3], t: e[4], dur: e[5], pts: unpack(e[6]), pr: e[7], chunk });
let noise; const pencilFill = (ctx, col) => { if (!noise) { noise = document.createElement('canvas'); noise.width = noise.height = 96; } const n = noise.getContext('2d'); n.clearRect(0, 0, 96, 96); n.fillStyle = col; let r = 7; for (let i = 0; i < 9216; i++) { r = (r * 16807) % 2147483647; n.globalAlpha = .5 + (r % 100) / 200; if (r % 100 > 12) n.fillRect(i % 96, i / 96 | 0, 1, 1); } const p = ctx.createPattern(noise, 'repeat'); p.setTransform?.(new DOMMatrix().scale(.5)); return p; };
export const inkColor = (c, darkPage) => c === 'ink' ? (darkPage ? '#F5F5F7' : '#111113') : c;
export function paint(ctx, s, darkPage, alpha = 1) {
  if (!s.path) { const o = shapeOf(s); s.path = new Path2D(o.d); s.line = o.line; }
  const c = inkColor(s.c, darkPage); ctx.globalAlpha = alpha * (s.k === 'hi' ? .36 : 1);
  if (s.line) { ctx.strokeStyle = c; ctx.lineWidth = s.w; ctx.lineCap = s.k === 'hi' && !s.ds ? 'butt' : 'round'; ctx.lineJoin = 'round'; ctx.setLineDash(dashOf(s)); ctx.stroke(s.path); ctx.setLineDash([]); }
  else { ctx.fillStyle = s.k === 'pencil' ? pencilFill(ctx, c) : c; ctx.fill(s.path); }
  ctx.globalAlpha = 1;
}

/* ---------- paper ---------- */
export const PAPERS = [['blank', 'Blank'], ['ruled', 'Ruled'], ['narrow', 'Narrow ruled'], ['grid', 'Grid'], ['dots', 'Dotted'], ['graph', 'Graph paper'], ['cornell', 'Cornell'], ['iso', 'Isometric'], ['music', 'Music']];
export const TINTS = [['auto', 'White', '#fff'], ['cream', 'Cream', '#FBF6E9'], ['legal', 'Yellow', '#FFF9CF'], ['blue', 'Blue', '#EEF5FD'], ['dark', 'Black', '#1C1C1E']];
export const SIZES = { a4: [794, 1123, 'A4'], a4l: [1123, 794, 'A4 landscape'], letter: [816, 1056, 'Letter'], phone: [960, 1180, 'Wide page, grows as you write'], wide: [1400, 1400, 'Large canvas, grows as you write'], block: [740, 180] /* a piece of a typed page */ };
export const isDark = pg => pg.tint === 'dark' || ((pg.tint || 'auto') === 'auto' && !pg.bg && (pg.size === 'block' ? dark() : !!prefs.darkPaper));
export const paperColor = pg => isDark(pg) ? '#1C1C1E' : pg.bg ? '#fff' : (TINTS.find(t => t[0] === pg.tint) || TINTS[0])[2];
/** Ruling as line segments and dots, shared by the screen and the PDF export. */
export function ruling(pg) {
  const L = [], D = [], { w, h: H } = pg, add = (x1, y1, x2, y2, m) => L.push([x1, y1, x2, y2, m]);
  const g = { ruled: 32, narrow: 24, cornell: 28 }[pg.paper];
  if (g) { const top = pg.paper === 'cornell' ? 90 : g * 2.5; const foot = pg.paper === 'cornell' ? H - 190 : H - 10; for (let y = top; y < foot; y += g) add(pg.paper === 'cornell' ? w * .28 : 0, y, w, y); if (pg.paper === 'cornell') { add(0, 72, w, 72, 1); add(w * .28, 72, w * .28, H - 180, 1); add(0, H - 180, w, H - 180, 1); } else if (w > 600) add(80, 0, 80, H, 2); }
  if (pg.paper === 'grid') { for (let x = 26; x < w; x += 26) add(x, 0, x, H); for (let y = 26; y < H; y += 26) add(0, y, w, y); }
  if (pg.paper === 'graph') { const n = 7.6; for (let i = 1; i * n < w; i++) add(i * n, 0, i * n, H, i % 5 ? 3 : 1); for (let i = 1; i * n < H; i++) add(0, i * n, w, i * n, i % 5 ? 3 : 1); }
  if (pg.paper === 'dots') for (let y = 26; y < H; y += 26) for (let x = 26; x < w; x += 26) D.push([x, y]);
  if (pg.paper === 'iso') { const s = 30, t = Math.tan(Math.PI / 6); for (let y = -w * t; y < H; y += s) { add(0, y + w * t, w, y); add(0, y, w, y + w * t); } for (let x = s * .866; x < w; x += s * .866) add(x, 0, x, H); }
  if (pg.paper === 'music') for (let y = 80; y + 44 < H; y += 104) for (let i = 0; i < 5; i++) add(40, y + i * 11, w - 40, y + i * 11, 1);
  return { L, D };
}
export const ruleColor = (pg, m) => { const d = isDark(pg); return m === 2 ? (d ? 'rgba(255,105,97,.35)' : 'rgba(255,69,58,.35)') : d ? `rgba(235,235,245,${m === 1 ? .26 : m === 3 ? .06 : .13})` : `rgba(60,90,140,${m === 1 ? .32 : m === 3 ? .1 : .18})`; };

const GAP = 22, DPR = () => Math.min(devicePixelRatio || 1, 2.5);

export class Ink extends EventTarget {
  constructor(host, noteId, { renderPdf, renderObj, inline }) {
    super();
    Object.assign(this, { host, id: noteId, pages: [], chunks: new Map(), cam: { x: 0, y: 0, z: 1 }, tool: 'pen', undoStack: [], redoStack: [], sel: null, hidden: new Set(), renderPdf, renderObj, orphans: new Map(), locked: false, inline });
    this.bgC = h('canvas'); this.world = h('div.world'); this.inkC = h('canvas'); this.liveC = h('canvas'); this.over = h('div.over');
    this.addBtn = h('button.addpage', { type: 'button', onclick: () => this.addPage(this.pages.length) }, 'Add page');
    this.world.append(this.addBtn);
    host.classList.add('stage'); host.append(this.bgC, this.world, this.inkC, this.liveC, this.over);
    this.ctx = [this.bgC, this.inkC, this.liveC].map(c => c.getContext('2d'));
    this.saves = new Map(); this.bind();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
  }
  fire(t, detail) { this.dispatchEvent(new CustomEvent(t, { detail })); }

  /* ---------- load and save ---------- */
  async load() {
    this.un = [await watchNote(this.id, 'pages', (k, d, how) => this.onPage(k, d, how), () => { this.sure = true; }), await watchNote(this.id, 'ink', (k, d, how) => this.onChunk(k, d, how))];
    this.loaded = true; this.layout(); this.fit(); this.fire('pages');
  }
  onPage(id, d, how) {
    if (how === 'conflict') return;
    const i = this.pages.findIndex(p => p.id === id);
    if (!d) { if (i >= 0) { this.pages[i].el.remove(); this.pages.splice(i, 1); } }
    else { let pg = this.pages[i]; const { _d, _r, ...v } = d; if (!pg) { pg = { id, strokes: [], ver: 0, el: h('div.pgw') }; this.pages.push(pg); this.world.append(pg.el); (this.orphans.get(id) || []).forEach(s => pg.strokes.push(s)); this.orphans.delete(id); this.sort(pg); } for (const k of ['bg', 'mark', 'title', 'tint']) if (!(k in v)) delete pg[k]; Object.assign(pg, v); if (pg.size === 'phone' && pg.w === 480) pg.w = SIZES.phone[0]; /* these pages used to be half as wide */ pg.objs = { ...(v.objs || {}) }; pg.ver++; this.objects(pg); }
    if (this.loaded) { this.layout(); this.fire('pages'); }
  }
  onChunk(id, d, how) {
    if (how === 'conflict') { const mine = this.chunks.get(id); if (mine && d?.s) for (const k in d.s) if (!(k in mine.s) && !this.gone?.has(k)) { mine.s[k] = d.s[k]; this.place(decStroke(k, d.s[k], id), d.p); } this.draw(); return; }
    const old = this.chunks.get(id) || { s: {} }, busy = this.saves.has('c' + id), now = Object.fromEntries(Object.entries(d?.s || {}).filter(([k]) => !busy || !this.gone?.has(k)));
    for (const k in old.s) if (!(k in now) || JSON.stringify(now[k]) !== JSON.stringify(old.s[k])) { for (const pg of this.pages) { const i = pg.strokes.findIndex(s => s.id === k); if (i >= 0) { pg.strokes.splice(i, 1); pg.ver++; } } }
    for (const k in now) if (!(k in old.s) || JSON.stringify(now[k]) !== JSON.stringify(old.s[k])) this.place(decStroke(k, now[k], id), d.p);
    d ? this.chunks.set(id, { p: d.p, s: { ...now } }) : this.chunks.delete(id);
    if (this.loaded) { this.draw(); if (how) this.fire('remote'); }
  }
  place(s, pid) { const pg = this.pages.find(p => p.id === pid); if (pg) { pg.strokes.push(s); this.sort(pg); pg.ver++; } else { if (!this.orphans.has(pid)) this.orphans.set(pid, []); this.orphans.get(pid).push(s); } }
  sort(pg) { const hi = s => s.k === 'hi' ? 0 : 1; pg.strokes.sort((a, b) => hi(a) - hi(b) || a.t - b.t); }
  save(key, f, ms = 400) { if (!this.saves.has(key)) this.saves.set(key, Object.assign(debounce(() => { this.saves.delete(key); f(); }, ms), { now: () => { this.saves.get(key)?.cancel(); this.saves.delete(key); f(); } })); this.saves.get(key)(); }
  savePage(pg, ms) { this.save('p' + pg.id, () => { if (!this.pages.includes(pg)) return; const { id, strokes, ver, el, cache, pdf, x, y, big, ...d } = pg; put(`notes/${this.id}/pages/${id}`, d); }, ms); this.dirty(); }
  saveChunk(id) { this.save('c' + id, () => { const c = this.chunks.get(id); if (!c) return; Object.keys(c.s).length ? put(`notes/${this.id}/ink/${id}`, { p: c.p, s: c.s }) : (this.chunks.delete(id), del(`notes/${this.id}/ink/${id}`)); }); this.dirty(); }
  dirty() { this.fire('dirty'); }
  flush() { [...this.saves.values()].forEach(f => f.now()); }
  destroy() { this.flush(); this.un?.forEach(f => f()); this.ro.disconnect(); cancelAnimationFrame(this.raf); clearTimeout(this.settleT); removeEventListener('keydown', this.onKey); removeEventListener('keyup', this.onKey); document.removeEventListener('selectionchange', this.onSelect); this.host.replaceChildren(); this.dead = true; }

  /* ---------- low-level edits (undo wraps these) ---------- */
  _add(pg, list) {
    this.gone ||= new Set();
    for (const s of list) {
      this.gone.delete(s.id);
      let cid = this.open?.[pg.id], c = cid && this.chunks.get(cid);
      if (!c || c.n > 90 || c.size > 80000) { cid = `${pg.id}.${DEVICE}.${Date.now().toString(36)}${uid(2)}`; c = { p: pg.id, s: {}, n: 0, size: 0 }; this.chunks.set(cid, c); (this.open ||= {})[pg.id] = cid; }
      const e = enc(s); c.s[s.id] = e; c.n++; c.size += e[6].length + 60; s.chunk = cid; pg.strokes.push(s); this.saveChunk(cid);
    }
    this.sort(pg); pg.ver++;
  }
  _rem(pg, list) { this.gone ||= new Set(); const ids = new Set(list.map(s => s.id)); pg.strokes = pg.strokes.filter(s => !ids.has(s.id)); for (const s of list) { this.gone.add(s.id); const c = this.chunks.get(s.chunk); if (c) { delete c.s[s.id]; this.saveChunk(s.chunk); } } pg.ver++; const lost = Object.entries(pg.objs || {}).filter(([, o]) => o.eq?.some(k => ids.has(k))); if (lost.length) { lost.forEach(([k]) => delete pg.objs[k]); this.objects(pg); this.savePage(pg); } }
  commit(op, run = true) { if (run) op.redo(); this.undoStack.push(op); if (this.undoStack.length > 200) this.undoStack.shift(); this.redoStack = []; this.draw(); this.fire('history'); }
  undo() { const o = this.undoStack.pop(); if (!o) return; this.clearSel(); o.undo(); this.redoStack.push(o); this.draw(); this.fire('history'); }
  redo() { const o = this.redoStack.pop(); if (!o) return; this.clearSel(); o.redo(); this.undoStack.push(o); this.draw(); this.fire('history'); }
  swap(pg, out, into, run = true) { this.commit({ redo: () => { if (out.length) this._rem(pg, out); if (into.length) this._add(pg, into); }, undo: () => { if (into.length) this._rem(pg, into); if (out.length) this._add(pg, out); } }, run); }
  /** Change page fields or objects with undo. */
  edit(pg, f) { const snap = () => JSON.stringify({ paper: pg.paper, tint: pg.tint, w: pg.w, h: pg.h, objs: pg.objs, mark: pg.mark, title: pg.title }); const a = snap(); f(pg); const b = snap(); if (a === b) return; const set = s => { delete pg.mark; delete pg.title; Object.assign(pg, JSON.parse(s)); pg.ver++; this.objects(pg); this.layout(); this.savePage(pg); this.fire('pages'); }; this.commit({ redo: () => set(b), undo: () => set(a) }); }
  addObj(pg, o) { const id = 'o' + uid(7); this.edit(pg, p => { p.objs = { ...p.objs, [id]: { ...o, t0: Date.now() } }; }); return id; }

  /* ---------- pages ---------- */
  newPage(over = {}) { const l = this.pages.at(-1), like = l && !l.bg ? l : null; const [w, H] = SIZES[like?.size || over.size || 'a4']; return { id: 'p' + uid(8), o: 0, size: 'a4', w, h: H, paper: 'blank', tint: 'auto', ...(like && { size: like.size, w: like.w, h: SIZES[like.size]?.[1] || like.h, paper: like.paper, tint: like.tint }), objs: {}, ...over }; }
  _ins(pg, strokes) { if (!this.pages.includes(pg)) { this.pages.push(pg); this.world.append(pg.el); } this.pages.sort((a, b) => a.o - b.o); pg.ver++; if (strokes?.length) this._add(pg, strokes); this.objects(pg); this.savePage(pg, 0); this.layout(); this.fire('pages'); }
  _out(pg) { this.saves.get('p' + pg.id)?.cancel(); this.saves.delete('p' + pg.id); const s = pg.strokes.slice(); this._rem(pg, s); this.pages = this.pages.filter(p => p !== pg); pg.el.remove(); del(`notes/${this.id}/pages/${pg.id}`); this.layout(); this.fire('pages'); return s; }
  addPage(at, over = {}, go = true) { const a = this.pages[at - 1]?.o ?? (this.pages[0]?.o ?? 1) - 1, b = this.pages[at]?.o ?? a + 2; const pg = { ...this.newPage(over), o: (a + b) / 2, strokes: [], ver: 0, el: h('div.pgw') }; this.commit({ redo: () => this._ins(pg), undo: () => this._out(pg) }); if (go) this.goto(this.pages.indexOf(pg)); return pg; }
  removePage(pg) { let s = pg.strokes.slice(); const only = this.pages.length === 1; this.commit({ redo: () => { s = this._out(pg); if (only && !this.pages.length) this._ins({ ...this.newPage(), o: 1, strokes: [], ver: 0, el: h('div.pgw') }); }, undo: () => this._ins(pg, s) }); }
  duplicatePage(pg) { const i = this.pages.indexOf(pg), c = this.addPage(i + 1, { size: pg.size, w: pg.w, h: pg.h, paper: pg.paper, tint: pg.tint, bg: pg.bg, objs: JSON.parse(JSON.stringify(pg.objs || {})) }); this._add(c, pg.strokes.map(s => ({ ...s, id: uid(9), path: null }))); this.draw(); }
  movePage(pg, to) { const rest = this.pages.filter(p => p !== pg), a = rest[to - 1]?.o ?? (rest[0]?.o ?? 1) - 2, b = rest[to]?.o ?? a + 2, was = pg.o, now = (a + b) / 2; const set = o => { pg.o = o; this.pages.sort((x, y) => x.o - y.o); this.layout(); this.savePage(pg); this.fire('pages'); }; this.commit({ redo: () => set(now), undo: () => set(was) }); }
  layout() { this.pages.sort((a, b) => a.o - b.o || (a.id < b.id ? -1 : 1)); let y = 0; for (const p of this.pages) { p.x = -p.w / 2; p.y = y; p.el.style.cssText = `left:${p.x}px;top:${y}px;width:${p.w}px;height:${p.h}px`; y += p.h + GAP; } this.H = y; this.addBtn.style.top = y + 'px'; this.addBtn.hidden = this.locked || this.inline || !this.pages.length; if (this.inline) this.seat(); this.draw(); }
  /** Inside a typed page the paper is as wide as the text and as tall as its ink. */
  seat() { const p = this.pages[0]; if (!p || !this.ww) return; const z = this.cam.z = this.ww / p.w; this.cam.x = p.x; this.cam.y = 0; this.host.style.height = Math.round(p.h * z) + 'px'; }
  objects(pg) { this.renderObj?.(pg); }
  pageAt(x, y) { return this.pages.find(p => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h); }
  current() { const y = this.cam.y + this.hh / this.cam.z * .4; return this.pages.find(p => y < p.y + p.h + GAP) || this.pages.at(-1); }
  /** Glides to a page. A far one starts just over a screen away, so the glide stays readable. A touch stops it. */
  goto(i) {
    const p = this.pages[i]; if (!p) return; cancelAnimationFrame(this.fling); const from = this.cam.y; this.cam.y = p.y - this.pad() / this.cam.z; this.clampCam(); const end = this.cam.y, far = 1.3 * this.hh / this.cam.z, d = clamp(from - end, -far, far), t0 = performance.now();
    const go = t => { const q = Math.min(1, Math.max(0, t - t0) / 620); this.cam.y = end + d * (1 - q) ** 4; this.draw(); this.settle(); if (q < 1) this.fling = requestAnimationFrame(go); }; if (Math.abs(d) * this.cam.z < 2 || matchMedia('(prefers-reduced-motion:reduce)').matches) { this.draw(); this.settle(); } else go(t0);
  }
  pad() { return this.topPad ?? 64; }

  /* ---------- camera ---------- */
  resize() { const r = this.host.getBoundingClientRect(); if (!r.width) return; const first = !this.ww; const old = this.ww; this.ww = r.width; this.hh = r.height; const d = DPR(); for (const c of [this.bgC, this.inkC, this.liveC]) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); } if (this.inline) { this.seat(); return this.frame(); } if (first) this.fit(); else if (old !== this.ww && this.fitted) this.fit(true); this.draw(); this.settle(); }
  fit(keep) { if (!this.pages.length || !this.ww) return; if (this.inline) { this.seat(); return this.draw(); } const p = this.current() || this.pages[0], m = this.ww < 700 ? 0 : 28, z = clamp((this.ww - m * 2) / p.w, .2, this.ww < 700 ? 3 : 1.35), rel = keep ? (this.cam.y - p.y) : null; this.cam.z = z; this.cam.x = p.x - (this.ww / z - p.w) / 2; this.cam.y = keep ? p.y + rel : p.y - this.pad() / z; this.fitted = true; this.clampCam(); this.draw(); this.settle(); }
  clampCam() { if (this.inline) return this.seat(); const c = this.cam, W = Math.max(...this.pages.map(p => p.w), 1), vw = this.ww / c.z, vh = this.hh / c.z; c.x = vw >= W ? -vw / 2 : clamp(c.x, -W / 2 - 20 / c.z, W / 2 - vw + 20 / c.z); const top = -this.pad() / c.z, bot = Math.max(top, (this.H || 0) + 150 / c.z - vh + 60 / c.z); c.y = clamp(c.y, top, bot); }
  zoomAt(z, sx, sy) { if (this.inline) return; const c = this.cam; z = clamp(z, .15, 10); const wx = c.x + sx / c.z, wy = c.y + sy / c.z; c.z = z; c.x = wx - sx / z; c.y = wy - sy / z; this.fitted = false; this.clampCam(); this.draw(); this.settle(); this.fire('zoom'); }
  toWorld(e) { const r = this.host.getBoundingClientRect(); return [this.cam.x + (e.clientX - r.left) / this.cam.z, this.cam.y + (e.clientY - r.top) / this.cam.z]; }

  /* ---------- drawing ---------- */
  draw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; if (!this.dead) this.frame(); }); }
  settle() { this.moving = true; clearTimeout(this.settleT); this.settleT = setTimeout(() => { this.moving = false; this.draw(); }, 130); }
  frame() {
    if (!this.ww) return;
    const d = DPR(), { x, y, z } = this.cam, [B, I] = this.ctx, k = z * d;
    this.world.style.transform = `translate(${-x * z}px,${-y * z}px) scale(${z})`;
    for (const c of [B, I]) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); }
    const view = [x, y, x + this.ww / z, y + this.hh / z];
    for (const p of this.pages) {
      const near = p.y < view[3] + this.hh / z && p.y + p.h > view[1] - this.hh / z; if (!near) { p.cache = null; p.pdf = p.pdf && Math.abs(p.y - view[1]) > 4 * this.hh / z + 3000 ? null : p.pdf; p.el.style.visibility = 'hidden'; continue; }
      p.el.style.visibility = ''; const vis = hit([p.x, p.y, p.x + p.w, p.y + p.h], view); const ox = (p.x - x) * k, oy = (p.y - y) * k, dk = isDark(p); p.el.classList.toggle('dk', dk);
      if (p.bg && (vis || !this.moving)) this.renderPdf?.(p, k, this.moving);
      if (!vis) continue;
      B.setTransform(k, 0, 0, k, ox, oy); if (this.inline && !p.bg) { if (p.paper !== 'blank') this.rules(B, p, z, [0, 0, p.w, p.h]); } else { B.shadowColor = dk ? 'rgba(0,0,0,.6)' : 'rgba(0,0,0,.16)'; B.shadowBlur = 14 * d; B.shadowOffsetY = 3 * d; B.fillStyle = paperColor(p); B.fillRect(0, 0, p.w, p.h); B.shadowColor = 'transparent';
      if (p.pdf) B.drawImage(p.pdf.cv, 0, 0, p.w, p.h); else if (p.paper && p.paper !== 'blank') this.rules(B, p, z, [view[0] - p.x, view[1] - p.y, view[2] - p.x, view[3] - p.y]); }
      const local = [view[0] - p.x, view[1] - p.y, view[2] - p.x, view[3] - p.y], fits = k * k * p.w * p.h < 6e6;
      const vector = () => { I.save(); I.setTransform(k, 0, 0, k, ox, oy); I.beginPath(); I.rect(0, 0, p.w, p.h); I.clip(); for (const s of p.strokes) if (!this.hidden.has(s.id) && hit(s.b, local)) paint(I, s, dk, this.reveal && s.t > this.reveal ? .16 : 1); I.restore(); };
      if (this.reveal || this.hidden.size) { vector(); continue; }
      const c = p.cache, fresh = c && c.ver === p.ver && c.dk === dk;
      if (fresh && (c.k === k || this.moving)) { I.setTransform(1, 0, 0, 1, 0, 0); I.drawImage(c.cv, ox, oy, p.w * k, p.h * k); }
      else if (fits && !this.moving) { const cv = c?.k === k && c.cv || document.createElement('canvas'); cv.width = Math.ceil(p.w * k); cv.height = Math.ceil(p.h * k); const g = cv.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); for (const s of p.strokes) paint(g, s, dk); p.cache = { cv, k, ver: p.ver, dk }; I.setTransform(1, 0, 0, 1, 0, 0); I.drawImage(cv, ox, oy); }
      else vector();
    }
    this.selBox(); this.fire('frame');
  }
  rules(c, p, z, v) {
    const key = `${p.paper}|${p.w}|${p.h}`; if (p.big?.key !== key) p.big = { key, ...ruling(p) };
    const by = {}; for (const l of p.big.L) if (Math.min(l[1], l[3]) < v[3] && Math.max(l[1], l[3]) > v[1] && (l[4] !== 3 || z > .5)) (by[l[4] || 0] ||= []).push(l);
    for (const m in by) { c.strokeStyle = ruleColor(p, +m); c.lineWidth = Math.max(1, .8 / z) * (m === '3' ? .8 : 1) * (z > 1 ? 1 / z * 1.1 : 1); c.beginPath(); for (const l of by[m]) { c.moveTo(l[0], l[1]); c.lineTo(l[2], l[3]); } c.stroke(); }
    c.fillStyle = ruleColor(p, 1); for (const [a, b] of p.big.D) if (a > v[0] && a < v[2] && b > v[1] && b < v[3]) c.fillRect(a - 1, b - 1, 2, 2);
  }
  live(f) { const L = this.ctx[2], d = DPR(); L.setTransform(1, 0, 0, 1, 0, 0); L.clearRect(0, 0, L.canvas.width, L.canvas.height); if (!f) return; const k = this.cam.z * d; f(L, k, (pg) => L.setTransform(k, 0, 0, k, ((pg?.x || 0) - this.cam.x) * k, ((pg?.y || 0) - this.cam.y) * k)); }

  /* ---------- input ---------- */
  setting() { return this.getTool(); }
  fingerDraws() { return prefs.finger ?? !prefs.penSeen; }
  writes(e) { return this.tool !== 'hand' && (e.pointerType !== 'touch' || this.fingerDraws() && !!this.awake); }
  bind() {
    const H = this.host, T = this.touches = new Map(); let g = null, tap = null, vel = [0, 0];
    const ptr = e => { const r = H.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const stop = () => cancelAnimationFrame(this.fling);
    const pinch0 = () => { const P = [...T.values()].slice(0, 2); g = { d: P[1] ? Math.hypot(P[0][0] - P[1][0], P[0][1] - P[1][1]) : 0, c: P[1] ? [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2] : P[0].slice(), z: this.cam.z, n: P.length }; };
    /* Android drops the side button from the events of a pen that touches the screen, and reports it as a plain press while the pen hovers. So what the hovering pen last said decides whether the stroke erases. */
    const side = (e, on) => { if (this.side && !on && !this.act && this.tool !== 'eraser') this.live(); this.side = on; this.sideAt = e.timeStamp; if (on && !this.act) this.ring(e); };
    /* Chrome on Android keeps a touch made with the side button held to itself and selects text with it: the page gets no pointer events at all. So while the pen hovers, invisible text covers the page, and where the selection ends is where the pen is. */
    const net = h('div.pennet', { 'aria-hidden': 'true' }); let netW = 0, idle = 0, away = 0;
    const cast = on => { on &&= android && !this.locked; if (on && netW !== this.ww + this.hh * 1e4) { netW = this.ww + this.hh * 1e4; if (!net.isConnected) H.append(net); net.textContent = ('a '.repeat(Math.ceil(this.ww / 9)) + '\n').repeat(Math.ceil(this.hh / 8)); } net.classList.toggle('on', !!on); clearTimeout(away); if (on) away = setTimeout(() => this.netting || cast(false), 1500); };
    const lift = () => { clearTimeout(idle); if (this.netting) { this.netting = false; if (this.act) this.end({}); getSelection().removeAllRanges(); } };
    this.onSelect = () => {
      const s = getSelection(), n = s.focusNode; if (!s.rangeCount || !n || !net.contains(n) || !net.classList.contains('on')) return; const R = document.createRange(), at = (node, o) => { if (node.nodeType !== 3) { node = net.firstChild; o = Math.min(o, 1) * node.length; } R.setStart(node, o); R.collapse(true); const b = R.getBoundingClientRect(); return b.height ? { clientX: b.left, clientY: (b.top + b.bottom) / 2, target: H, pointerType: 'pen', pressure: .5 } : null; }, z = at(n, s.focusOffset); if (!z) return;
      if (!this.netting) { if (this.act) return; stop(); this.netting = true; this.fire('pen'); this.begin(at(s.anchorNode, s.anchorOffset) || z, 'eraser'); if (this.act?.t !== 'erase') return; } if (this.act) this.move([z]); clearTimeout(idle); idle = setTimeout(lift, 900);
    };
    document.addEventListener('selectionchange', this.onSelect);
    /* In a typed page a finger scrolls the page past the ink, so only a pen, or a finger that draws, may hold the page still. */
    if (this.inline) { let hold = false; H.addEventListener('pointerdown', e => { hold = this.writes(e); }, true); H.addEventListener('touchstart', e => { if (hold && e.cancelable && !e.target.closest('.obj:not(.cover),.noink')) e.preventDefault(); }, { passive: false }); }
    H.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'pen' || e.pressure) { lift(); cast(false); }
      if (this.inline && !this.writes(e)) { if (this.tool === 'hand' && e.target.closest('.obj')) this.fire('objtap', e.target.closest('.obj')); return; }
      if (e.target.closest('.obj:not(.cover), .addpage, .selbar, .hnd, .noink')) return;
      if (e.pointerType === 'pen' && !e.pressure) return side(e, true); // a click of the side button in the air
      stop(); const p = ptr(e); if (e.pointerType === 'pen') { this.penAt = e.timeStamp; this.fire('pen'); }
      if (document.activeElement?.isContentEditable) document.activeElement.blur();
      if (e.pointerType === 'touch') {
        if (this.penDown || e.timeStamp - (this.penAt || -1e9) < 350) return; // palm
        T.set(e.pointerId, p); H.setPointerCapture(e.pointerId);
        if (T.size === 1) tap = { t: e.timeStamp, n: 1, moved: 0 }; else if (tap) tap.n = Math.max(tap.n, T.size);
        if (T.size > 1) { if (this.act) this.cancel(); if (this.inline) return; pinch0(); vel = [0, 0]; return; }
        if (!this.fingerDraws() || this.tool === 'hand') { if (e.target.closest('.obj') && this.tool === 'hand') { this.fire('objtap', e.target.closest('.obj')); } pinch0(); vel = [0, 0]; g.pan = true; return; }
      } else if (e.pointerType === 'mouse' && (e.button === 1 || this.space || this.tool === 'hand')) { if (e.target.closest('.obj') && this.tool === 'hand') this.fire('objtap', e.target.closest('.obj')); T.set(e.pointerId, p); H.setPointerCapture(e.pointerId); pinch0(); g.pan = true; vel = [0, 0]; return; }
      else if (e.button === 2 && e.pointerType === 'mouse') return;
      if (this.locked) return;
      e.preventDefault(); H.setPointerCapture(e.pointerId); this.pid = e.pointerId; this.penDown = e.pointerType === 'pen';
      this.begin(e, e.pointerType === 'pen' && (e.buttons & 34 || e.button === 5 || this.side && e.timeStamp - this.sideAt < 2000) ? 'eraser' : null);
    });
    H.addEventListener('pointermove', e => {
      if (e.pointerType === 'pen' && !e.pressure && e.pointerId !== this.pid) { this.hoverAt = e.timeStamp; lift(); side(e, (e.buttons & 35) > 0); cast(this.side || !/lasso|hand|text/.test(this.tool) && !document.elementsFromPoint(e.clientX, e.clientY).some(x => x.closest('.obj, .addpage, .selbar, .hnd, .noink'))); }
      if (T.has(e.pointerId)) {
        const p = ptr(e), was = T.get(e.pointerId); T.set(e.pointerId, p); if (tap) tap.moved = Math.max(tap.moved, tap.moved + Math.hypot(p[0] - was[0], p[1] - was[1]));
        if (g) { const P = [...T.values()].slice(0, 2); if (P.length !== g.n) { pinch0(); return; } const c = P[1] ? [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2] : P[0]; const dx = c[0] - g.c[0], dy = c[1] - g.c[1]; this.cam.x -= dx / this.cam.z; this.cam.y -= dy / this.cam.z; g.c = c.slice(); const dt = Math.max(1, e.timeStamp - (g.t || e.timeStamp - 16)); g.t = e.timeStamp; vel = [vel[0] * .6 + dx / dt * .4, vel[1] * .6 + dy / dt * .4]; if (P[1]) { const D = Math.hypot(P[0][0] - P[1][0], P[0][1] - P[1][1]); if (g.d > 20) this.zoomAt(g.z * D / g.d, c[0], c[1]); } this.clampCam(); this.draw(); this.settle(); return; }
      }
      if (e.pointerId === this.pid && this.act) { const E = e.getCoalescedEvents?.() || []; this.move(E.length ? E : [e]); }
      else if (e.pointerType !== 'touch' && this.tool === 'eraser' && !this.act) this.ring(e);
    });
    const up = e => {
      if (T.delete(e.pointerId)) {
        if (tap && !T.size && e.type === 'pointerup' && e.timeStamp - tap.t < 320 && tap.moved < 14 && tap.n > 1) { tap.n === 2 ? this.undo() : this.redo(); this.fire('gesture', tap.n === 2 ? 'Undo' : 'Redo'); tap = null; g = null; return; }
        if (g && !T.size) { if (Math.hypot(...vel) > .12 && e.timeStamp - (g.t || 0) < 60) { let t = performance.now(); const go = n => { const dt = Math.min(40, n - t); t = n; this.cam.x -= vel[0] * dt / this.cam.z; this.cam.y -= vel[1] * dt / this.cam.z; vel = vel.map(v => v * .997 ** dt); this.clampCam(); this.draw(); this.settle(); if (Math.hypot(...vel) > .02) this.fling = requestAnimationFrame(go); }; this.fling = requestAnimationFrame(go); } g = null; }
        else if (g) pinch0();
      }
      if (e.pointerId === this.pid && this.act) { e.type === 'pointercancel' ? this.cancel() : this.end(e); }
      if (e.pointerId === this.pid) { this.pid = null; this.penDown = false; if (e.pointerType === 'pen') this.penAt = e.timeStamp; }
    };
    H.addEventListener('pointerup', up); H.addEventListener('pointercancel', up);
    H.addEventListener('pointerleave', () => { if (!this.act) this.live(); });
    H.addEventListener('contextmenu', e => { if (!e.target.closest('[contenteditable]')) { e.preventDefault(); if (e.timeStamp - (this.hoverAt || -1e9) < 1000) return side(e, true); if (e.pointerType === 'mouse' || !e.pointerType) this.fire('ctx', e); } });
    H.addEventListener('wheel', e => { if (this.inline || e.target.closest('.graph')) return; e.preventDefault(); stop(); const p = ptr(e), m = e.deltaMode ? 24 : 1; if (e.ctrlKey || e.metaKey) this.zoomAt(this.cam.z * Math.exp(-clamp(e.deltaY * m, -60, 60) * .008), ...p); else { this.cam.x += (e.shiftKey ? e.deltaY : e.deltaX) * m / this.cam.z; this.cam.y += (e.shiftKey ? 0 : e.deltaY) * m / this.cam.z; this.clampCam(); this.draw(); this.settle(); } }, { passive: false });
    this.onKey = e => { if (e.code === 'Space' && !e.target.closest?.('input,textarea,[contenteditable]')) { this.space = e.type === 'keydown'; H.classList.toggle('grab', this.space); if (e.type === 'keydown') e.preventDefault(); } };
    addEventListener('keydown', this.onKey); addEventListener('keyup', this.onKey);
  }
  begin(e, force) {
    const [x, y] = this.toWorld(e), tool = force || this.tool, pg = this.pageAt(x, y), S = this.getTool(tool);
    this.start = [x, y]; clearTimeout(this.eqT);
    if (this.sel && tool !== 'eraser' && !force) { const b = this.sel.b, q = this.sel.pg, m = 6 / this.cam.z; if (x > q.x + b[0] - m && x < q.x + b[2] + m && y > q.y + b[1] - m && y < q.y + b[3] + m) { this.act = { t: 'move', x, y }; this.lift(); return; } this.clearSel(); if (tool !== 'lasso') this.draw(); }
    if (!pg) { this.act = null; return; }
    if (tool === 'text') { this.act = { t: 'text', pg, x, y }; return; }
    if (tool === 'lasso') { const el = e.target.closest?.('.obj'); this.act = { t: 'lasso', pg, el, pts: [[x - pg.x, y - pg.y]], rect: S.rect }; return; }
    if (tool === 'eraser') { this.act = { t: 'erase', pg, r: S.w / 2, whole: S.whole !== false, out: new Map(), add: [], last: [x - pg.x, y - pg.y] }; this.rub([x - pg.x, y - pg.y]); this.ring(e); return; }
    if (tool === 'shape') { this.act = { t: 'shape', pg, kind: S.kind || 'line', S, a: [x - pg.x, y - pg.y] }; return; }
    const pr = e.pointerType === 'pen' && e.pressure > 0;
    this.act = { t: 'pen', pg, sm: S.smooth ?? prefs.smooth ?? .2, s: { id: uid(9), k: S.k, c: S.c, w: S.w, ds: S.ds || 0, t: Date.now(), pts: [[x - pg.x, y - pg.y, pr ? e.pressure : .5]], pr } };
    this.still(); this.liveStroke();
  }
  still() { clearTimeout(this.holdT); const a = this.act; if (prefs.snap === false) return; this.holdT = setTimeout(() => { if (this.act !== a || a.snapped || a.s.pts.length < 6) return; const sh = recognise(a.s.pts); if (sh) { a.snapped = { ...a.s, k: 'shape', pts: sh, path: null }; navigator.vibrate?.(8); this.liveStroke(); } }, 480); }
  move(E) {
    const a = this.act, last = E.at(-1);
    if (a.t === 'pen') {
      if (a.snapped) return; let added = false; const P = a.s.pts;
      for (const e of E) { let [x, y] = this.toWorld(e); x -= a.pg.x; y -= a.pg.y; const l = P.at(-1), f = 1 - a.sm * .85; if (a.sm) { x = l[0] + (x - l[0]) * f; y = l[1] + (y - l[1]) * f; } if (Math.hypot(x - l[0], y - l[1]) < .45) { l[2] = Math.max(l[2], a.s.pr ? e.pressure : .5); continue; } P.push([x, y, a.s.pr ? e.pressure : .5]); added = true; }
      if (added) { if (!a.h || Math.hypot(last.clientX - a.h[0], last.clientY - a.h[1]) > 5) { a.h = [last.clientX, last.clientY]; this.still(); } this.liveStroke(); } return;
    }
    const [x, y] = this.toWorld(last);
    if (a.t === 'erase') { for (const e of E) { const [u, v] = this.toWorld(e); this.rub([u - a.pg.x, v - a.pg.y]); } this.ring(last); }
    if (a.t === 'lasso') { a.pts.push([x - a.pg.x, y - a.pg.y]); this.live((c, k, on) => { on(a.pg); c.strokeStyle = '#0A84FF'; c.lineWidth = 1.6 / this.cam.z; c.setLineDash([6 / this.cam.z, 5 / this.cam.z]); c.fillStyle = 'rgba(10,132,255,.07)'; c.beginPath(); if (a.rect) { const s = a.pts[0]; c.rect(s[0], s[1], x - a.pg.x - s[0], y - a.pg.y - s[1]); } else a.pts.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.fill(); c.stroke(); c.setLineDash([]); }); }
    if (a.t === 'shape') { a.b = [x - a.pg.x, y - a.pg.y]; const s = { k: 'shape', c: a.S.c, w: a.S.w, ds: a.S.ds, pts: makeShape(a.kind, a.a, a.b, last.shiftKey) }; a.s = s; this.live((c, k, on) => { on(a.pg); paint(c, s, isDark(a.pg)); }); }
    if (a.t === 'move') { a.dx = x - a.x; a.dy = y - a.y; this.liveSel([1, 0, 0, 1, a.dx, a.dy]); }
    if (a.t === 'scale') { const b = this.sel.b, q = this.sel.pg; const s = clamp(Math.max((x - q.x - b[0]) / (b[2] - b[0]), (y - q.y - b[1]) / (b[3] - b[1])), .1, 12); a.s = s; this.liveSel([s, 0, 0, s, b[0] * (1 - s), b[1] * (1 - s)]); }
  }
  liveStroke() { if (this.liveRaf) return; this.liveRaf = requestAnimationFrame(t => { this.liveRaf = 0; pace(t); const a = this.act; if (a?.t !== 'pen') return; const s = a.snapped || a.s; if (!a.snapped) s.path = null; this.live((c, k, on) => { on(a.pg); c.beginPath(); c.rect(0, 0, a.pg.w, a.pg.h); c.save(); c.clip(); paint(c, s, isDark(a.pg)); c.restore(); }); }); }
  ring(e) { const [x, y] = this.toWorld(e), r = this.getTool('eraser').w / 2; this.live((c, k, on) => { on(); c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = 'rgba(142,142,147,.18)'; c.fill(); c.lineWidth = 1.2 / this.cam.z; c.strokeStyle = 'rgba(142,142,147,.9)'; c.stroke(); }); }
  rub(p) {
    const a = this.act, q = a.last; a.last = p; const box = bbox([p, q], a.r + 2);
    const near = (x, y) => { const vx = p[0] - q[0], vy = p[1] - q[1], L = vx * vx + vy * vy, t = L ? clamp(((x - q[0]) * vx + (y - q[1]) * vy) / L, 0, 1) : 0; return Math.hypot(x - q[0] - t * vx, y - q[1] - t * vy); };
    let ch = false;
    for (const s of a.pg.strokes.slice()) {
      if (!hit(s.b, box)) continue; const R = a.r + s.w / 2; const fine = dense(s.pts, s.k === 'shape'); const inside = fine.map(z => near(z[0], z[1]) < R); if (!inside.some(Boolean)) continue; ch = true;
      const orig = a.out.get(s.id) || s; this._remQuiet(a.pg, s);
      const mine = a.add.indexOf(s); if (mine >= 0) a.add.splice(mine, 1); else a.out.set(s.id, orig);
      if (!a.whole) { let run = []; const cut = () => { if (run.length > 1) { const n = prep({ ...s, id: uid(9), pts: run }); if (s.k === 'shape') n.pts[0][2] = 0; a.pg.strokes.push(n); a.add.push(n); } run = []; }; fine.forEach((z, i) => { if (inside[i]) cut(); else { if (s.k === 'shape' && !z[2] && run.length) cut(); run.push(z.slice()); } }); cut(); }
    }
    if (ch) { this.sort(a.pg); a.pg.ver++; this.draw(); }
  }
  _remQuiet(pg, s) { const i = pg.strokes.indexOf(s); if (i >= 0) pg.strokes.splice(i, 1); }
  cancel() { const a = this.act; this.act = null; clearTimeout(this.holdT); this.live(); if (a?.t === 'erase') { a.add.forEach(s => this._remQuiet(a.pg, s)); a.out.forEach(s => a.pg.strokes.push(s)); this.sort(a.pg); a.pg.ver++; } this.hidden.clear(); this.draw(); }
  end(e) {
    const a = this.act; this.act = null; clearTimeout(this.holdT); cancelAnimationFrame(this.liveRaf); this.liveRaf = 0;
    if (a.t === 'pen') { const opened = this.opened; this.opened = false; if (opened && a.s.pts.every(q => Math.hypot(q[0] - a.s.pts[0][0], q[1] - a.s.pts[0][1]) < 6)) { this.live(); return; } // the tap that opened a block is not a dot
      let s = a.snapped || a.s; s.dur = Date.now() - s.t; if (!a.snapped) s.pts = thin(s.pts); prep(s);
      if (!a.snapped && prefs.scratch !== false && s.k !== 'hi') { const dead = scratched(s, a.pg.strokes); if (dead.length) { this.live(); this.swap(a.pg, dead, []); return; } }
      this.fast(a.pg, s); this.live(); this.grow(a.pg, s.b); this.fire('stroke', { pg: a.pg, s });
    } else if (a.t === 'erase') { this.live(); const out = [...a.out.values()], add = a.add; add.forEach(s => this._remQuiet(a.pg, s)); out.forEach(s => a.pg.strokes.push(s)); if (out.length) this.swap(a.pg, out, add); }
    else if (a.t === 'shape') { this.live(); if (a.s && a.s.pts.length > 1) { const s = prep({ ...a.s, id: uid(9), t: Date.now(), dur: 0 }); this.swap(a.pg, [], [s]); this.grow(a.pg, s.b); } }
    else if (a.t === 'text') this.fire('text', { pg: a.pg, x: a.x - a.pg.x, y: a.y - a.pg.y, e });
    else if (a.t === 'lasso') { this.live(); this.pick(a, e); }
    else if (a.t === 'move' || a.t === 'scale') this.drop(a);
  }
  /** Commit a finished pen stroke straight into the page bitmap, so writing never waits for a full redraw. */
  fast(pg, s) { const c = pg.cache, ok = c && c.ver === pg.ver && s.k !== 'hi'; this.swap(pg, [], [s]); if (ok) { paint(c.cv.getContext('2d'), s, c.dk); c.ver = pg.ver; } }
  grow(pg, b) { if (pg.size === 'block') { if (b[3] > pg.h - 60) { pg.h = Math.ceil(b[3] + 130); pg.ver++; this.layout(); this.savePage(pg); } } else if (/phone|wide/.test(pg.size) && b[3] > pg.h - 220) { pg.h = Math.ceil(b[3] + 700); pg.ver++; this.layout(); this.savePage(pg); } else if (pg === this.pages.at(-1) && !/phone|wide/.test(pg.size) && !pg.bg && pg.strokes.length === 3) { const n = { ...this.newPage(), o: pg.o + 1, strokes: [], ver: 0, el: h('div.pgw') }; this._ins(n); } }

  /* ---------- selection ---------- */
  pick(a, e) {
    const pg = a.pg, P = a.pts, bb = bbox(P); let S = [], O = [];
    if (bb[2] - bb[0] < 7 / this.cam.z && bb[3] - bb[1] < 7 / this.cam.z) { const [x, y] = P[0]; if (a.el) { this.fire('objtap', a.el); return; } const r = 9 / this.cam.z; const s = pg.strokes.findLast(s => hit(s.b, [x - r, y - r, x + r, y + r]) && dense(s.pts, s.k === 'shape').some(q => Math.hypot(q[0] - x, q[1] - y) < r + s.w / 2)); if (s) S = [s]; else { this.fire('emptytap', { pg, x, y, e }); return; } }
    else { const poly = a.rect ? [[P[0][0], P[0][1]], [P.at(-1)[0], P[0][1]], [P.at(-1)[0], P.at(-1)[1]], [P[0][0], P.at(-1)[1]]] : P; const inP = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > y) !== (poly[j][1] > y) && x < (poly[j][0] - poly[i][0]) * (y - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c; return c; };
      S = pg.strokes.filter(s => hit(s.b, bb) && s.pts.filter(p => inP(p[0], p[1])).length >= s.pts.length * .6); O = Object.entries(pg.objs || {}).filter(([, o]) => inP(o.x + (o.w || 60) / 2, o.y + (o.h || 30) / 2)).map(([k]) => k); }
    if (S.length || O.length) this.select(pg, S, O);
  }
  select(pg, S, O = []) { const b = union([...S.map(s => s.b), ...O.map(k => { const o = pg.objs[k]; return [o.x, o.y, o.x + (o.w || 60), o.y + (o.h || 30)]; })]); this.sel = { pg, s: S, o: O, b }; this.draw(); this.fire('select'); }
  clearSel() { if (!this.sel) return; this.sel = null; this.hidden.clear(); this.live(); this.over.replaceChildren(); this.fire('select'); }
  lift() { this.hidden = new Set(this.sel.s.map(s => s.id)); this.over.classList.add('busy'); this.draw(); this.liveSel([1, 0, 0, 1, 0, 0]); }
  liveSel(m) { const { pg, s, o } = this.sel; this.selM = m; this.live((c, k, on) => { on(pg); c.transform(...m); for (const x of s) paint(c, x, isDark(pg)); }); for (const id of o) { const el = pg.el.querySelector(`[data-o="${id}"]`); if (el) el.style.transform = `translate(${m[4]}px,${m[5]}px)`; } this.selBox(); }
  drop(a) {
    const { pg, s, o } = this.sel, m = this.selM || [1, 0, 0, 1, 0, 0]; this.selM = null; this.hidden.clear(); this.over.classList.remove('busy'); this.live();
    if ((a.t === 'move' && Math.hypot(a.dx || 0, a.dy || 0) < 1) || (a.t === 'scale' && !a.s)) { this.draw(); return; }
    let to = pg; if (a.t === 'move') { const c = [(this.sel.b[0] + this.sel.b[2]) / 2 + m[4] + pg.x, (this.sel.b[1] + this.sel.b[3]) / 2 + m[5] + pg.y]; to = this.pageAt(...c) || pg; }
    const off = [pg.x - to.x, pg.y - to.y]; const S2 = s.map(x => prep({ ...x, id: uid(9), w: x.w * m[0], pts: x.pts.map(([u, v, p]) => [u * m[0] + m[4] + off[0], v * m[3] + m[5] + off[1], p]) }));
    const objs = o.map(k => [k, pg.objs[k]]), objs2 = objs.map(([k, v]) => [k, { ...v, x: v.x * m[0] + m[4] + off[0], y: v.y * m[3] + m[5] + off[1], ...(a.t === 'scale' && { w: v.w && v.w * m[0], h: v.h && v.h * m[0], fs: v.fs && v.fs * m[0] }) }]);
    const put2 = (p, rem, add) => { p.objs = { ...p.objs }; rem.forEach(([k]) => delete p.objs[k]); add.forEach(([k, v]) => p.objs[k] = v); this.objects(p); this.savePage(p); };
    this.commit({ redo: () => { if (s.length) { this._rem(pg, s); this._add(to, S2); } if (o.length) { if (to !== pg) put2(pg, objs, []); put2(to, [], objs2); } }, undo: () => { if (s.length) { this._rem(to, S2); this._add(pg, s); } if (o.length) { if (to !== pg) put2(to, objs2, []); put2(pg, [], objs); } } });
    this.select(to, S2, o);
  }
  selBox() {
    const S = this.sel; if (!S) { if (this.over.childElementCount) this.over.replaceChildren(); return; }
    const m = this.selM || [1, 0, 0, 1, 0, 0], z = this.cam.z, X = v => (v + S.pg.x - this.cam.x) * z, Y = v => (v + S.pg.y - this.cam.y) * z; const [a, b, c, d] = [S.b[0] * m[0] + m[4], S.b[1] * m[3] + m[5], S.b[2] * m[0] + m[4], S.b[3] * m[3] + m[5]];
    let el = this.over.querySelector('.selbox'); if (!el) { const hnd = h('div.hnd', { onpointerdown: e => { e.stopPropagation(); this.host.setPointerCapture(e.pointerId); this.pid = e.pointerId; this.act = { t: 'scale' }; this.lift(); } }); el = h('div.selbox', {}, hnd); this.over.append(el); }
    el.style.cssText = `transform:translate(${X(a) - 5}px,${Y(b) - 5}px);width:${(c - a) * z + 10}px;height:${(d - b) * z + 10}px`; S.screen = [X(a) - 5, Y(b) - 5, X(c) + 5, Y(d) + 5]; this.fire('selmove');
  }
  deleteSel() { const S = this.sel; if (!S) return; this.clearSel(); const objs = S.o.map(k => [k, S.pg.objs[k]]); const ob = add => { S.pg.objs = { ...S.pg.objs }; objs.forEach(([k, v]) => add ? S.pg.objs[k] = v : delete S.pg.objs[k]); if (objs.length) { this.objects(S.pg); this.savePage(S.pg); } }; this.commit({ redo: () => { this._rem(S.pg, S.s); ob(false); }, undo: () => { this._add(S.pg, S.s); ob(true); } }); }
  restyle(p) { const S = this.sel; if (!S?.s.length) return; const n = S.s.map(s => prep({ ...s, ...p, id: uid(9) })); this.swap(S.pg, S.s, n); this.select(S.pg, n, S.o); }
  copySel() { const S = this.sel; return S && { b: S.b, s: S.s.map(enc), o: S.o.map(k => S.pg.objs[k]) }; }
  paste(clip, pg = this.current(), at) { const w = clip.b[2] - clip.b[0]; const cx = at ? at[0] : clamp((this.cam.x + this.ww / 2 / this.cam.z) - pg.x, w / 2, pg.w - w / 2), cy = at ? at[1] : clamp((this.cam.y + this.hh / 2 / this.cam.z) - pg.y, 40, pg.h - 40), dx = cx - (clip.b[0] + clip.b[2]) / 2, dy = cy - (clip.b[1] + clip.b[3]) / 2, t = Date.now(); const S = clip.s.map((e, i) => { const s = decStroke(uid(9), e); s.t = t + i; s.pts.forEach(p => { p[0] += dx; p[1] += dy; }); return prep(s); }); if (S.length) this.swap(pg, [], S); const ids = clip.o.map(o => this.addObj(pg, { ...o, x: o.x + dx, y: o.y + dy, eq: undefined })); this.select(pg, S, ids); }

  /* ---------- pictures of ink ---------- */
  /** Black-on-white bitmap of strokes, for reading. labels: [{y, n}] numbers lines in the margin. */
  async snapshot(strokes, b, { max = 1500, labels, page, minScale = 1 } = {}) {
    const pad = 18, left = labels ? 64 : pad, w = b[2] - b[0] + left + pad, H = b[3] - b[1] + pad * 2, k = clamp(Math.min(max / w, max / H, 3), .3, Math.max(minScale, 3)); const cv = document.createElement('canvas'); cv.width = Math.ceil(w * k); cv.height = Math.ceil(H * k); const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.setTransform(k, 0, 0, k, (left - b[0]) * k, (pad - b[1]) * k); if (page?.pdf) c.drawImage(page.pdf.cv, 0, 0, page.w, page.h);
    for (const s of strokes) if (s.k !== 'hi' || page) paint(c, page ? s : { ...s, c: '#000', k: s.k === 'pencil' ? 'ball' : s.k, path: null }, false);
    if (labels) { c.font = '600 22px sans-serif'; c.fillStyle = '#E0115F'; for (const l of labels) c.fillText(l.n, b[0] - 52, l.y + 8); }
    return new Promise(r => cv.toBlob(r, 'image/png'));
  }
  /** Group a page's ink into written lines, top to bottom. */
  lines(pg) { return rows(pg.strokes); }
  /** The page as it reads: lines, and tables with an upright line. */
  parts(pg) { return layout(pg.strokes); }
  /** After what may be an equals sign: the strokes of the expression it ends, or null. `sure` when it is two plain lines. */
  equalsAt(pg, s) {
    const all = pg.strokes.filter(x => x.k !== 'hi' && x.k !== 'shape'), wide = x => x.b[2] - x.b[0] - x.w, tall = x => Math.max(0, x.b[3] - x.b[1] - x.w), ov = (x, y) => Math.min(x.b[2], y.b[2]) - Math.max(x.b[0], y.b[0]); if (wide(s) < 1.15 * tall(s) || wide(s) < 5) return null;
    const mate = x => x !== s && wide(x) > 1.1 * tall(x) && Math.min(wide(x), wide(s)) > .4 * Math.max(wide(x), wide(s)) && ov(x, s) > .3 * Math.min(wide(x), wide(s)) && Math.abs(x.b[1] + x.b[3] - s.b[1] - s.b[3]) / 2 < Math.max(wide(x), wide(s)) * 1.1;
    const tail = [s, ...all.filter(mate)], flat = x => wide(x) > 2.2 * Math.max(3, tall(x)), sure = tail.slice(1).some(t => flat(s) && flat(t) && Math.abs(s.b[1] + s.b[3] - t.b[1] - t.b[3]) > 5);
    const eq = union(tail.map(x => x.b)), rest = all.filter(x => !tail.includes(x)), near = rest.filter(x => x.b[2] < eq[2] && x.b[2] > eq[0] - 260 && x.b[1] < eq[3] + 30 && x.b[3] > eq[1] - 30); if (!near.length) return null;
    const hs = near.map(x => x.b[3] - x.b[1]).sort((a, b) => a - b), H = Math.max(16, hs[Math.floor(hs.length * .7)]); if (rest.some(x => x.b[0] > eq[2] - 2 && x.b[0] < eq[2] + H * 2 && (x.b[1] + x.b[3]) / 2 > eq[1] - H * .7 && (x.b[1] + x.b[3]) / 2 < eq[3] + H * .7)) return null; // something already follows it
    const got = new Set(tail); let front = [{ b: [eq[0], eq[1] - H * .15, eq[2], eq[3] + H * .15] }];
    while (front.length) { const next = []; for (const x of rest) if (!got.has(x) && x.b[0] < eq[0] + 4 && front.some(f => Math.max(f.b[0] - x.b[2], x.b[0] - f.b[2]) < H * 1.5 && Math.max(f.b[1] - x.b[3], x.b[1] - f.b[3]) < H * .22)) { got.add(x); next.push(x); } front = next; }
    for (const l of rows(all.filter(x => x.b[3] > eq[1] - 400 && x.b[1] < eq[3] + 200))) if (!l.s.includes(s) && l.s.some(x => got.has(x)) && equalsIn(l.s, l.h)) l.s.forEach(x => tail.includes(x) || got.delete(x)); // a line close above with its own = is not part of this sum
    if (got.size <= tail.length) return null; const strokes = [...got]; return { eq, tail, sure, ids: tail.map(x => x.id), strokes, b: union(strokes.map(x => x.b)), h: H };
  }
  thumb(w = 220) { const p = this.pages[0]; if (!p || p.bg && !p.pdf) return ''; // a PDF page that is not drawn yet keeps its old thumbnail
    const cv = document.createElement('canvas'), k = w / p.w; cv.width = w; cv.height = Math.min(Math.round(p.h * k), Math.round(w * 1.3)); const c = cv.getContext('2d'); c.scale(k, k); c.fillStyle = p.tint === 'dark' ? '#1C1C1E' : p.bg ? '#fff' : (TINTS.find(t => t[0] === p.tint) || TINTS[0])[2]; c.fillRect(0, 0, p.w, p.h); if (p.pdf) c.drawImage(p.pdf.cv, 0, 0, p.w, p.h); for (const s of p.strokes) paint(c, s, p.tint === 'dark'); return cv.toDataURL('image/webp', .5); }
}

/* ---------- geometry ---------- */
const dense = (P, shape) => { const o = []; for (let i = 0; i < P.length; i++) { if (i && !(shape && !P[i][2])) { const a = P[i - 1], b = P[i], n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3); for (let j = 1; j < n; j++) o.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n, b[2]]); } o.push(P[i]); } return o; };
function rdp(P, eps) { if (P.length < 3) return P; const [a, b] = [P[0], P.at(-1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); let m = 0, k = 0; for (let i = 1; i < P.length - 1; i++) { const d = L ? Math.abs((b[0] - a[0]) * (a[1] - P[i][1]) - (a[0] - P[i][0]) * (b[1] - a[1])) / L : Math.hypot(P[i][0] - a[0], P[i][1] - a[1]); if (d > m) { m = d; k = i; } } return m <= eps ? [a, b] : [...rdp(P.slice(0, k + 1), eps).slice(0, -1), ...rdp(P.slice(k), eps)]; }
const thin = P => P.length < 4 ? P : rdp(P, .12);
export function recognise(P) {
  const b = bbox(P), diag = Math.hypot(b[2] - b[0], b[3] - b[1]); if (diag < 22) return null;
  const len = P.reduce((s, p, i) => i ? s + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0, 0), [a, z] = [P[0], P.at(-1)], gap = Math.hypot(a[0] - z[0], a[1] - z[1]);
  const line = L => L.map(([x, y], i) => [x, y, i ? 1 : 0]);
  if (gap > .3 * diag) { let c = rdp(P, diag * .07); if (len / gap < 1.12) c = [a, z]; if (c.length === 2) { const [p, q] = c.map(x => x.slice(0, 2)); if (Math.abs(p[1] - q[1]) < gap * .05) q[1] = p[1]; if (Math.abs(p[0] - q[0]) < gap * .05) q[0] = p[0]; return line([p, q]); } return c.length <= 5 ? line(c) : null; }
  let far = 0, fi = 0; P.forEach((p, i) => { const d = Math.hypot(p[0] - a[0], p[1] - a[1]); if (d > far) { far = d; fi = i; } }); let c = [...rdp(P.slice(0, fi + 1), diag * .09).slice(0, -1), ...rdp(P.slice(fi), diag * .09).slice(0, -1)];
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, rx = (b[2] - b[0]) / 2, ry = (b[3] - b[1]) / 2; const err = P.reduce((s, p) => s + Math.abs(Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry) - 1), 0) / P.length;
  if (err < .11) return ellipse(cx, cy, Math.abs(rx - ry) < .14 * Math.max(rx, ry) ? (rx + ry) / 2 : rx, Math.abs(rx - ry) < .14 * Math.max(rx, ry) ? (rx + ry) / 2 : ry);
  c = c.filter((p, i) => { const u = c[(i - 1 + c.length) % c.length], v = c[(i + 1) % c.length]; const t = Math.abs(Math.atan2((p[0] - u[0]) * (v[1] - p[1]) - (p[1] - u[1]) * (v[0] - p[0]), (p[0] - u[0]) * (v[0] - p[0]) + (p[1] - u[1]) * (v[1] - p[1]))); return t > .45; });
  if (c.length === 4) { const flat = c.every((p, i) => { const q = c[(i + 1) % 4], t = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0])) % (Math.PI / 2); return Math.min(t, Math.PI / 2 - t) < .22; }); return flat ? makeShape('rect', [b[0], b[1]], [b[2], b[3]]) : line([...c, c[0]]); }
  if (c.length === 3) return line([...c, c[0]]);
  return err < .2 ? ellipse(cx, cy, rx, ry) : null;
}
const ellipse = (cx, cy, rx, ry) => Array.from({ length: 73 }, (_, i) => [cx + rx * Math.cos(i * Math.PI / 36), cy + ry * Math.sin(i * Math.PI / 36), i ? 1 : 0]);
export const SHAPES = [['line', 'Line'], ['arrow', 'Arrow'], ['double', 'Two-way arrow'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['tri', 'Triangle'], ['axes', 'Axes'], ['curve', 'Curve']];
export function makeShape(kind, a, b, square) {
  let [x1, y1] = a, [x2, y2] = b; if (square && kind !== 'line' && kind !== 'arrow') { const d = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)); x2 = x1 + Math.sign(x2 - x1 || 1) * d; y2 = y1 + Math.sign(y2 - y1 || 1) * d; }
  const L = Math.hypot(x2 - x1, y2 - y1), t = Math.atan2(y2 - y1, x2 - x1); if (/line|arrow|double/.test(kind)) { const s = Math.PI / 12, r = Math.round(t / s) * s; if (square || Math.abs(t - r) < .035) { x2 = x1 + L * Math.cos(r); y2 = y1 + L * Math.sin(r); } }
  const head = (x, y, ang) => { const n = Math.min(16, L * .35); return [[x - n * Math.cos(ang - .45), y - n * Math.sin(ang - .45), 0], [x, y, 1], [x - n * Math.cos(ang + .45), y - n * Math.sin(ang + .45), 1]]; }; const q = Math.atan2(y2 - y1, x2 - x1);
  switch (kind) {
    case 'arrow': return [[x1, y1, 0], [x2, y2, 1], ...head(x2, y2, q)];
    case 'double': return [[x1, y1, 0], [x2, y2, 1], ...head(x2, y2, q), ...head(x1, y1, q + Math.PI)];
    case 'rect': return [[x1, y1, 0], [x2, y1, 1], [x2, y2, 1], [x1, y2, 1], [x1, y1, 1]];
    case 'ellipse': return ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2);
    case 'tri': return [[(x1 + x2) / 2, y1, 0], [x2, y2, 1], [x1, y2, 1], [(x1 + x2) / 2, y1, 1]];
    case 'axes': { const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, l = Math.min(x1, x2), r = Math.max(x1, x2), u = Math.min(y1, y2), d = Math.max(y1, y2); return [[l, cy, 0], [r, cy, 1], ...head(r, cy, 0), [cx, d, 0], [cx, u, 1], ...head(cx, u, -Math.PI / 2)]; }
    case 'curve': return Array.from({ length: 41 }, (_, i) => { const s = i / 40; return [x1 + (x2 - x1) * s, y1 + (y2 - y1) * (s * s * (3 - 2 * s)), i ? 1 : 0]; });
    default: return [[x1, y1, 0], [x2, y2, 1]];
  }
}
/** A tight zig-zag over existing ink means "rub this out". Returns the strokes it covers. */
function scratched(s, all) {
  const P = s.pts, b = bbox(P), w = b[2] - b[0], H = b[3] - b[1]; if (P.length < 14 || w < 14) return []; let turns = 0, dir = 0, len = 0; const ax = w >= H ? 0 : 1; let ref = P[0][ax];
  for (let i = 1; i < P.length; i++) { len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); const d = P[i][ax] - ref; if (Math.abs(d) > Math.max(w, H) * .22) { const g = Math.sign(d); if (g !== dir) { if (dir) turns++; dir = g; } ref = P[i][ax]; } else if (Math.sign(d) === dir) ref = P[i][ax]; }
  if (turns < 5 || len < 4.5 * Math.max(w, H)) return [];
  const m = 5; return all.filter(x => x !== s && s.t - x.t > 700 && hit(x.b, b) && x.pts.filter(p => p[0] > b[0] - m && p[0] < b[2] + m && p[1] > b[1] - m && p[1] < b[3] + m).length > x.pts.length * .7);
}
export { prep, dense, decStroke };
