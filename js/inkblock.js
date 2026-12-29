// Handwriting as a block in a typed page: it sits between the paragraphs, grows as you write, and the page scrolls past it.
import { h, $, btn, menu, toast, uid, onBack, clamp } from './util.js';
import { notes, put, createNote, patchNote, prefs, setPref } from './store.js';
import { InkNote, setOf } from './inkview.js';
import { PENS, PAPERS, SIZES, paint, prep } from './ink.js';
import { readInk } from './read.js';
import { clean, mdToHtml } from './md.js';
import { unitOf } from './edit.js';

const W = SIZES.block[0];
export async function newInk(T, height = SIZES.block[1]) { const id = await createNote({ kind: 'ink', parent: T.id, size: 'block', title: 'Handwriting', bh: height, folder: notes.get(T.id)?.folder || '' }); await put(`notes/${id}/pages/p${uid(8)}`, { o: 1, size: 'block', w: W, h: height, paper: 'blank', tint: 'auto', objs: {} }); return id; }

export class InkBlock {
  constructor(f, id, T, tools) {
    Object.assign(this, { f, id, T }); this.box = h('div.ibx', { style: { 'aspect-ratio': `${W}/${notes.get(id)?.bh || SIZES.block[1]}` } }); this.tools = tools(h('button.tx', { type: 'button', onclick: () => this.toText() }, 'To text'), btn('expand', 'Open on a full page', () => T.api.openNote(id, { back: T.id })), btn('more', 'Handwriting options', e => this.more(e.currentTarget))); f.replaceChildren(this.box, this.tools); f.classList.add('inkf');
    f.addEventListener('pointerdown', e => { if (e.target.closest('.ftools')) return; if (e.pointerType !== 'touch') { if (!this.on && this.V?.ink) this.V.ink.opened = true; this.focus(); } }, true); f.addEventListener('click', e => { if (!e.target.closest('.ftools')) this.focus(); });
    this.io = new IntersectionObserver(E => { const on = E.at(-1).isIntersecting; if (on) this.mount(); else if (!this.on && this.V && !this.V.busy) this.unmount(); }, { root: T.wrap, rootMargin: '500px 0px' }); this.io.observe(f);
  }
  /** The live page. Far away blocks give their canvases back. */
  mount() {
    return this.going ||= (async () => { const host = h('div.ihost'); this.box.append(host); const V = this.V = new InkNote(host, this.id, { ...this.T.api, id: this.id, dock: this.T.host, history: () => this.T.api.history(), waiting: () => true }); await V.open(); if (this.V !== V) return; V.tray.hidden = !this.on; V.ink.awake = this.on; V.ink.resize(); this.box.style.aspectRatio = ''; if (this.on) this.T.api.history(); return V; })();
  }
  async unmount() { const V = this.V; if (!V) return; this.V = null; this.going = null; this.box.style.aspectRatio = `${W}/${this.measure(V) || SIZES.block[1]}`; await V.close(); }
  measure(V = this.V) { const p = V?.ink?.pages[0]; if (p && notes.get(this.id) && notes.get(this.id).bh !== p.h) patchNote(this.id, { bh: p.h }, false); return p?.h; }
  async focus() { if (this.on) return; this.T.inkOn?.blur(); this.on = true; this.T.inkOn = this; this.T.host.classList.add('inkon'); this.f.classList.add('sel'); this.T.tb?.remove(); if (this.T.ed.contains(document.activeElement)) document.activeElement.blur(); this.back = onBack(() => { this.back = null; this.blur(); }); await this.mount(); if (this.V && this.on) { this.V.tray.hidden = false; this.V.ink.awake = true; this.T.api.history(); } }
  blur() {
    if (!this.on) return; this.on = false; this.back?.(); this.T.inkOn = null; this.T.host.classList.remove('inkon'); this.f.classList.remove('sel'); this.T.api.history(); const V = this.V, p = V?.ink?.pages[0]; if (!p) return; V.deactivate(); V.ink.clearSel(); V.ink.awake = false; V.tray.hidden = true;
    const low = Math.max(0, ...p.strokes.map(s => s.b[3]), ...Object.values(p.objs || {}).map(o => o.y + (o.h || 30))); if (!low && !this.T.dead) { const e = h('p', {}, h('br')); this.f.replaceWith(e); this.T.save(); return this.close(); } const H = clamp(Math.ceil(low + 24), 60, 1e5); if (Math.abs(H - p.h) > 6) { p.h = H; V.ink.layout(); V.ink.savePage(p, 0); } this.measure(); if (V.changed) this.T.stamp();
  }
  empty() { const p = this.V?.ink?.pages[0]; return !!p && !p.strokes.length && !Object.keys(p.objs || {}).length; }
  more(a) { const p = () => this.V?.ink.pages[0]; menu(a, [{ label: 'Turn into text', icon: 'textread', act: () => this.toText() }, { label: 'Add the text below', icon: 'textread', act: () => this.toText(true) }, { label: 'Lines', icon: 'note', sub: PAPERS.filter(x => /blank|ruled|grid|dots|graph/.test(x[0])).map(([k, n]) => ({ label: n, checked: (p()?.paper || 'blank') === k, act: async () => { const V = await this.mount() || this.V; V.ink.edit(p(), q => { q.paper = k; }); } })) }, { label: 'Check my working', icon: 'exam', act: async () => { await this.mount(); this.V.check(); } }, { label: 'Save as image', icon: 'photo', act: async () => { await this.mount(); const io = await import('./io.js'); io.save('Handwriting.png', (await io.inkPng(this.V.ink))[0]); } }, '-', { label: 'Remove', icon: 'trash', danger: true, act: () => this.remove() }]); }
  remove() { this.T.settle(); this.blur(); this.f.remove(); this.close(); this.T.B.clear(); this.T.save(); toast('Handwriting removed', { action: 'Undo', act: () => this.T.undo() }); }
  async toText(keep) {
    await this.mount(); const V = this.V, p = V.ink.pages[0]; if (!p?.strokes.length) return toast('Write something here first.'); const md = await V.work('Reading your writing', t => readInk(V.ink.parts(p), { ...V.counted(t, 'Reading'), answers: V.answers(p) })); if (md == null) return; if (!md) return toast('No writing found here. Try writing a little larger.');
    this.T.settle(); this.blur(); const d = h('div'); d.innerHTML = clean(mdToHtml(md)); const last = d.lastElementChild; this.f.after(...d.childNodes); if (!keep) { this.f.remove(); this.close(); } this.T.hydrate(); this.T.live.scan(); this.T.saveNow(); toast('Turned into text', { action: 'Undo', act: () => this.T.undo() }); last?.scrollIntoView({ block: 'nearest' });
  }
  /** A small picture for exports, black on white whatever the theme. */
  async picture() { const V = await this.mount() || this.V, p = V.ink.pages[0], k = 2, c = h('canvas'); c.width = p.w * k; c.height = p.h * k; const g = c.getContext('2d'); g.scale(k, k); g.fillStyle = '#fff'; g.fillRect(0, 0, p.w, p.h); for (const s of p.strokes) paint(g, s, false); const { paintDom } = await import('./io.js'), r = p.el.getBoundingClientRect(); g.setTransform(1, 0, 0, 1, 0, 0); for (const o of p.el.querySelectorAll('.obj')) paintDom(g, o, r, c.width / r.width); return c; }
  close() { if (this.dead) return; this.dead = true; this.io.disconnect(); if (this.T.inkOn === this) { this.on = false; this.back?.(); this.T.inkOn = null; this.T.host.classList.remove('inkon'); } return this.unmount(); }
}

/** A pen on the empty part of a typed page just writes: the block for it appears under the stroke. */
export function penArea(T) {
  const { wrap, ed } = T, cv = h('canvas.pencv.noprint'), c = cv.getContext('2d'); let a = null, hold = false;
  const free = t => { if (t === wrap || t === ed) return true; const u = ed.contains(t) && unitOf(t); return u && u.tagName === 'P' && !u.textContent.trim() && !u.querySelector('.mx,.nl,.dt,figure') ? u : false; };
  const draw = () => { const d = Math.min(devicePixelRatio || 1, 2.5), w = T.host.clientWidth, H = T.host.clientHeight; if (cv.width !== Math.round(w * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(w * d); cv.height = Math.round(H * d); } c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, H); if (!a) return; const r = T.host.getBoundingClientRect(); c.translate(-r.left, -r.top); a.s.path = null; paint(c, a.s, getComputedStyle(ed).colorScheme === 'dark' || matchMedia('(prefers-color-scheme:dark)').matches && document.documentElement.dataset.theme !== 'light'); };
  wrap.addEventListener('pointerdown', e => {
    hold = false; if (e.pointerType !== 'pen' || !e.pressure || e.buttons & 34 || T.locked) return; const u = free(e.target); if (!u) return; hold = true; e.stopPropagation(); e.preventDefault(); T.inkOn?.blur(); T.host.append(cv); wrap.setPointerCapture(e.pointerId); const t = PENS[prefs.tool] ? prefs.tool : 'fountain', S = setOf(t), z = ed.clientWidth / W; a = { id: e.pointerId, u: u === true ? null : u, z, s: { id: uid(9), k: t, c: S.c, w: S.w * z, ds: S.ds || 0, t: Date.now(), pr: true, pts: [[e.clientX, e.clientY, e.pressure]] } }; draw();
  }, true);
  wrap.addEventListener('touchstart', e => { if (hold && e.cancelable) e.preventDefault(); }, { passive: false });
  wrap.addEventListener('pointermove', e => { if (a?.id !== e.pointerId || a.up) return; const L = e.getCoalescedEvents?.(); for (const q of L?.length ? L : [e]) a.s.pts.push([q.clientX, q.clientY, q.pressure || .5]); draw(); });
  const up = async e => {
    if (a?.id !== e.pointerId || a.up) return; a.up = true; const { s, z, u } = a, P = s.pts, X = P.map(p => p[0]), Y = P.map(p => p[1]), y0 = Math.min(...Y), y1 = Math.max(...Y); if (e.type === 'pointercancel' || Math.hypot(Math.max(...X) - Math.min(...X), y1 - y0) < 4) { a = null; draw(); cv.remove(); if (e.type !== 'pointercancel') { if (u) { ed.focus({ preventScroll: true }); getSelection().collapse(u, 0); } else T.atEnd(); } return; }
    if (!prefs.penSeen) setPref({ penSeen: true }); T.settle(); let f = u; if (!f) { const K = [...ed.children].filter(k => k.getBoundingClientRect().top < y0); f = K.at(-1) || ed.firstElementChild; } let near = f?.matches?.('figure') ? f : f?.previousElementSibling?.matches('figure') && u ? f.previousElementSibling : null; if (near && !(near.live instanceof InkBlock && y0 - near.getBoundingClientRect().bottom < 170)) near = null;
    let B = near?.live; if (!B) { const top = u ? u.getBoundingClientRect().top : f.getBoundingClientRect().bottom + 6, id = await newInk(T, Math.max(SIZES.block[1], Math.ceil((y1 - top) / z + 120))), g = h('figure', { 'data-sk': id }); u ? u.replaceWith(g) : f.after(g); if (!g.nextElementSibling) g.after(h('p', {}, h('br'))); T.hydrate(); B = g.live; }
    B.focus(); const V = await B.mount() || B.V, p = V.ink.pages[0]; if (!p) { a = null; draw(); return; } const r = V.ink.host.getBoundingClientRect(); s.pts = P.map(([x, y, q]) => [(x - r.left) / z, (y - r.top) / z, q]); s.w /= z; s.dur = Date.now() - s.t; prep(s); V.ink.swap(p, [], [s]); V.ink.grow(p, s.b); V.ink.frame(); V.wrote({ pg: p, s }); a = null; draw(); cv.remove(); T.save();
  }; wrap.addEventListener('pointerup', up); wrap.addEventListener('pointercancel', up);
}
