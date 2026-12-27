// The typed-note editor: styles, checklists, tables, live maths, drawings, and the handwriting pad.
import { h, $, $$, icon, btn, menu, popover, toast, dialog, debounce, uid, pick, closePop, clamp, dark, sheet, phone } from './util.js';
import { put, watchNote, readNote, notes, blobs, patchNote, createNote, setPref, prefs, DEVICE } from './store.js';
import { clean, adopt, hydrateMaths, htmlToMd, mdToHtml, rich, plain } from './md.js';
import { loadMaths, evalLine, graph, tex, exprTex, fmt, exact, variables, parses, norm, loadKatex, GCOL, worth } from './maths.js';
import { paint, prep, rows } from './ink.js';
import { blockOf, setBlock, setList, inList, insertAt, tidy } from './blocks.js';
import { readInk, readError, warm } from './read.js';
import { workSteps, stepsMd } from './work.js';

const cmd = (c, v) => document.execCommand(c, false, v);
const caretNode = () => { const s = getSelection(); return s.rangeCount ? s.getRangeAt(0).startContainer : null; };
let lastRange = null;
document.addEventListener('selectionchange', () => { const s = getSelection(); if (s.rangeCount && s.anchorNode?.parentElement?.closest('[contenteditable=true]')) lastRange = s.getRangeAt(0).cloneRange(); });
/** Put the caret back where it was before a menu took the focus. */
export function refocus(root) { root.focus({ preventScroll: true }); if (lastRange && root.contains(lastRange.startContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(lastRange); } else { const s = getSelection(); s.selectAllChildren(root); s.collapseToEnd(); } }
export const insertHtml = (root, html) => { refocus(root); insertAt(root, html); };

export const HIGHS = [['Yellow', '#FFE066'], ['Green', '#B5EFC0'], ['Blue', '#B3DBFF'], ['Pink', '#FFC2DA'], ['Purple', '#DCC8FF']];
export const INKS = [['Default', ''], ['Red', '#E5352B'], ['Orange', '#D96B00'], ['Green', '#1F8F45'], ['Blue', '#0A6CFF'], ['Purple', '#8A46D6'], ['Grey', '#8E8E93']];
/** Formatting popover, shared by typed notes and text boxes on pages. */
export function formatPop(anchor, root) {
  const run = (c, v) => { refocus(root); if (c === 'formatBlock') setBlock(root, v); else if (/^insert(Un)?[oO]rderedList$/.test(c)) setList(root, c === 'insertOrderedList' ? 'ol' : 'ul'); else { cmd('styleWithCSS', c === 'hiliteColor' || c === 'foreColor'); cmd(c, v); } root.dispatchEvent(new Event('input')); paintState(); };
  const seg = (L) => h('div.seg', {}, L.map(([ic, t, c, v]) => h('button', { type: 'button', title: t, 'aria-label': t, 'data-c': c, onclick: () => run(c, v) }, icon(ic, 20))));
  const styles = h('div.styles', {}, [['Title', 'h1'], ['Heading', 'h2'], ['Subheading', 'h3'], ['Body', 'p'], ['Quote', 'blockquote'], ['Monospaced', 'pre']].map(([t, b]) => h('button.s-' + b, { type: 'button', 'data-b': b, onclick: () => run('formatBlock', b) }, t)));
  const el = h('div.fmt', {}, styles, h('div.frow', {}, seg([['bold', 'Bold', 'bold'], ['italic', 'Italic', 'italic'], ['underline', 'Underline', 'underline'], ['strike', 'Strikethrough', 'strikeThrough']])),
    h('div.frow', {}, seg([['bullets', 'Bulleted list', 'insertUnorderedList'], ['numbers', 'Numbered list', 'insertOrderedList']]), seg([['outdent', 'Decrease indent', 'outdent'], ['indent', 'Increase indent', 'indent']])),
    h('div.frow', {}, seg([['alignl', 'Align left', 'justifyLeft'], ['alignc', 'Centre', 'justifyCenter'], ['alignr', 'Align right', 'justifyRight']]), h('button.tx', { type: 'button', onclick: () => { run('removeFormat'); } }, 'Clear style')),
    h('div.sw', { role: 'group', 'aria-label': 'Highlight' }, h('small', {}, 'Highlight'), HIGHS.map(([n, c]) => h('button.hi', { type: 'button', title: n, 'aria-label': 'Highlight ' + n, style: { '--c': c }, onclick: () => run('hiliteColor', c) })), h('button.none', { type: 'button', title: 'No highlight', 'aria-label': 'Remove highlight', onclick: () => run('hiliteColor', 'transparent') })),
    h('div.sw', { role: 'group', 'aria-label': 'Text colour' }, h('small', {}, 'Colour'), INKS.map(([n, c]) => h('button' + (c ? '' : '.none'), { type: 'button', title: n, 'aria-label': n + ' text', style: { '--c': c || 'transparent' }, onclick: () => run('foreColor', c || getComputedStyle(root).color) }))));
  const paintState = () => { const b = (blockOf(caretNode())?.tagName || 'P').toLowerCase().replace(/^(li|td|div)$/, 'p'); $$('[data-b]', el).forEach(x => x.classList.toggle('on', x.dataset.b === b)); $$('[data-c]', el).forEach(x => { try { x.classList.toggle('on', x.dataset.c === 'insertUnorderedList' ? inList(root, 'ul') : document.queryCommandState(x.dataset.c)); } catch { /* unsupported state */ } }); };
  el.addEventListener('pointerdown', e => e.preventDefault()); popover(anchor, el, { cls: '.noblur' }); refocus(root); paintState();
}

const ZW = '\u200b';
/** Live answers inside editable text: "12*4=" gains its result, and results follow their variables. */
export function liveMaths(root) {
  loadMaths().then(() => { up = true; scan(); });
  const extract = s => { s = s.replaceAll(ZW, '').replace(/\u00a0/g, ' '); const m = s.match(/=\s*$/); if (!m) return null; let e = s.slice(0, m.index); if (/[=<>!:]$/.test(e)) return null; const words = e.split(/(?<=[:;,?])\s+|\s{2,}/); e = words.at(-1).trim(); for (let i = 0; i < 12 && e; i++) { if (parses(e) && evalAny(e)) return e; const k = e.search(/\s/); if (k < 0) return null; e = e.slice(k + 1).trim(); } return null; };
  /** A symbolic result earns its place only when it says something new, so "a=" stays quiet while you define a. */
  let ctx = { sc: {}, eq: [] }; const evalAny = e => { const r = evalLine(e, { ...ctx.sc }, ctx.eq); return r?.text && worth(e, r) ? r : null; };
  const lines = () => $$('p,li,h2,h3,td,blockquote,div', root).filter(b => !b.closest('figure') && !b.querySelector('p,li,div'));
  function gather(upto) { ctx = { sc: {}, eq: [] }; for (const b of lines()) { if (b === upto) break; learn(b); } }
  function learn(b) { if (b.querySelector('.ans')) return; const t = b.textContent.replaceAll(ZW, '').trim(); if (!/=/.test(t) || t.length > 120) return; const r = evalLine(t, ctx.sc, ctx.eq); if (r?.eq) ctx.eq.push(r.eq); }
  function show(a, r) { a.dataset.v = r.text; a.replaceChildren(); if (r.tex && !r.value?.units) { loadKatex().then(() => tex(a, r.tex)); } else a.textContent = r.text; a.title = 'Tap for options'; a.contentEditable = 'false'; }
  let up = false; function scan() { if (!up) return; ctx = { sc: {}, eq: [] }; for (const b of lines()) { const A = $$('.ans', b); for (const a of A) { let s = '', n = a.previousSibling; while (n && !n.classList?.contains('ans')) { s = n.textContent + s; n = n.previousSibling; } const e = extract(s); const r = e && evalAny(e); if (!r?.text) { a.remove(); continue; } a.dataset.x = e; if (a.dataset.v !== r.text || !a.firstChild) show(a, r); } if (!A.length) learn(b); } }
  const typed = () => { if (!window.math || !window.nerdamer) return; const n = caretNode(); if (n?.nodeType !== 3) return; const off = getSelection().anchorOffset; if (n.previousSibling?.classList?.contains('ans') && /^\u200b?[\p{L}\d]$/u.test(n.data.slice(0, off))) { n.previousSibling.remove(); return; } if (n.data[off - 1] !== '=') return; const b = blockOf(n); if (!b || b.closest('pre')) return; let s = n.data.slice(0, off), p = n.previousSibling; while (p && !p.classList?.contains('ans')) { s = p.textContent + s; p = p.previousSibling; } gather(b); const e = extract(s), r = e && evalAny(e); if (!r?.text) return; const a = h('span.ans', { 'data-x': e }); show(a, r); const rest = n.splitText(off); if (rest.previousSibling?.data && rest.nextSibling?.classList?.contains?.('ans')) return; n.after(a); if (!rest.data) rest.data = ZW; const R = document.createRange(); R.setStart(rest, rest.data === ZW ? 1 : 0); R.collapse(true); const S = getSelection(); S.removeAllRanges(); S.addRange(R); };
  const later = debounce(() => { if (root.isConnected && $('.ans', root)) scan(); }, 250);
  root.addEventListener('input', () => { typed(); later(); });
  root.addEventListener('click', e => { const a = e.target.closest('.ans'); if (a) answerMenu(a, { x: a.dataset.x, onremove: () => { a.remove(); root.dispatchEvent(new Event('input')); }, vars: null }); });
  return { scan };
}
/** Menu behind an answer, typed or handwritten. */
export function answerMenu(anchor, { x, latex, given = [], onremove, onedit, ongraph }) {
  loadMaths().then(() => {
    const sc = {}, eq = []; for (const g of given) { const r = evalLine(g, sc, eq); if (r?.eq) eq.push(r.eq); } const vars = Object.keys(sc).filter(k => typeof sc[k] === 'number');
    const out = h('div.aout'); const show = () => { const r = evalLine(x, { ...sc }, eq); out.replaceChildren(tex(h('div'), (latex && !vars.length ? latex : exprTex(x)) + (r ? ` = ${r.tex || r.text}` : ''), true)); if (r?.tex && typeof r.value === 'number') out.append(h('small', {}, '≈ ' + fmt(r.value))); return r; }; const r = show();
    const slide = vars.map(v => h('label.gk', {}, h('i', {}, v), h('input', { type: 'range', min: Math.min(0, sc[v] * 2 || -10), max: Math.max(10, sc[v] * 2), step: 'any', value: sc[v], 'aria-label': 'What if ' + v, oninput: e => { sc[v] = +(+e.target.value).toPrecision(3); e.target.nextSibling.textContent = fmt(sc[v]); show(); } }), h('output', {}, fmt(sc[v]))));
    const row = (ic, t, f, d) => h('button' + (d ? '.danger' : ''), { type: 'button', onclick: () => { closePop(); f(); } }, h('span.ml', {}, t), icon(ic, 19));
    popover(anchor, h('div.amenu', {}, out, slide, h('div.menu', {}, row('copy', 'Copy answer', () => copy(r?.text || '')), row('sum', 'Copy as LaTeX', () => copy((latex || exprTex(x)) + ' = ' + (r?.tex || r?.text || ''))), row('list', 'Show the steps', () => stepsSheet(`$$${exprTex(x)}$$` + (given.length ? '\nGiven: ' + given.map(g => `$${exprTex(g)}$`).join(', ') : ''), known(x, given))), ongraph && variables(x).size && row('graph', 'Graph it', ongraph), onedit && row('pen', 'Fix what was read', onedit), onremove && row('trash', 'Remove answer', onremove, true))));
  });
}
export async function copy(t, what = 'Copied') { try { await navigator.clipboard.writeText(t); toast(what); } catch { const a = h('textarea', { value: t, readOnly: true, rows: 6 }); sheet({ title: 'Copy this text', body: a }); a.select(); } }
/** What the steps start from: the sum with known values put in, or the equations that fix its unknown. */
const known = (x, given) => { const sc = {}; given.forEach(g => evalLine(g, sc)); const e = x.replace(/[A-Za-z_]\w*/g, w => typeof sc[w] === 'number' ? `(${sc[w]})` : w); return given.length && /^[A-Za-z]\w*$/.test(e) ? given : [e]; };
/** Worked steps, from the rules in work.js. */
export async function stepsSheet(problem, exprs = [], onfix) {
  await loadMaths(); const r = workSteps(exprs); let md;
  if (r) md = stepsMd(r); else { const a = exprs.length === 1 && evalLine(exprs[0], {}); md = (/\$/.test(problem) ? problem : `$$${problem}$$`) + (a?.text ? `\n\n**Answer:** $${a.tex || a.text}$\n\nThere are no worked steps for this kind of problem yet.` : '\n\nThe built-in maths could not work this one out. Check that it was read correctly.'); }
  const pill = (t, f) => h('button.pill', { type: 'button', onclick: f }, t);
  const s = sheet({ title: 'Steps', wide: true, body: h('div', {}, rich(md), h('div.rowbtn', {}, pill('Copy', () => copy(md)), onfix && pill('Fix what was read', () => { s.close(); onfix(); }))) });
}

/** The browser's own dictation, in the shape dictate() expects. */
function speech() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R) return null; const r = new R(); r.continuous = true; r.lang = navigator.language; const on = {};
  r.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) on.final({ text: e.results[i][0].transcript.trim() }); }; r.onerror = e => { if (!/no-speech|aborted/.test(e.error)) toast('Dictation is not available here.') }; r.onend = () => on.state({ state: 'idle' });
  return { onFinal: f => { on.final = f; }, onState: f => { on.state = f; }, start: async () => r.start(), stop: () => r.stop() };
}

/* ---------- handwriting pad ---------- */
export class Pad {
  constructor(host, { insert, back, before, close }) {
    warm('maths', 'words'); this.S = []; const cv = this.cv = h('canvas', { 'aria-label': 'Write here' }), hint = this.hint = h('span.ph', {}, 'Write here'), stat = this.stat = h('span.st'); this.insert = insert; this.before = before;
    const key = (t, f, l) => h('button.key', { type: 'button', onclick: f, 'aria-label': l || t }, t); this.el = h('div.pad.noink', {}, h('div.area', {}, cv, hint, stat), h('div.keys', {}, h('button.key', { type: 'button', 'aria-label': 'Undo stroke', onclick: () => { this.S.pop(); this.draw(); this.wait(); } }, icon('undo', 19)), key('space', () => insert(' ')), h('button.key', { type: 'button', 'aria-label': 'Delete backwards', onclick: back }, '⌫'), h('button.key', { type: 'button', 'aria-label': 'New line', onclick: () => insert('\n') }, '⏎'), h('button.key.go', { type: 'button', onclick: () => this.read() }, 'Convert'), h('button.key', { type: 'button', 'aria-label': 'Close the pad', onclick: close }, icon('down', 19)))); host.append(this.el);
    this.el.addEventListener('pointerdown', e => { if (!e.target.closest('canvas')) e.preventDefault(); });
    let cur = null; const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, e.pointerType === 'pen' ? e.pressure || .5 : .5]; };
    cv.addEventListener('pointerdown', e => { e.preventDefault(); if (cur) return; cv.setPointerCapture(e.pointerId); clearTimeout(this.t); cur = { id: uid(5), k: 'ball', c: 'ink', w: 3, ds: 0, t: Date.now(), pts: [at(e)], pr: e.pointerType === 'pen', pid: e.pointerId }; hint.hidden = true; });
    cv.addEventListener('pointermove', e => { if (cur?.pid !== e.pointerId) return; for (const q of e.getCoalescedEvents?.() || [e]) cur.pts.push(at(q)); cur.path = null; this.draw(cur); });
    const up = e => { if (cur?.pid !== e.pointerId) return; this.S.push(prep(cur)); cur = null; this.draw(); this.wait(); }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    this.ro = new ResizeObserver(() => this.draw()); this.ro.observe(cv);
  }
  wait() { clearTimeout(this.t); this.hint.hidden = !!this.S.length; if (this.S.length) this.t = setTimeout(() => this.read(), 1300); }
  draw(cur) { const d = Math.min(devicePixelRatio || 1, 2.5), w = this.cv.clientWidth, H = this.cv.clientHeight; if (this.cv.width !== Math.round(w * d) || this.cv.height !== Math.round(H * d)) { this.cv.width = Math.round(w * d); this.cv.height = Math.round(H * d); } const c = this.cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, H); c.strokeStyle = dark() ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.12)'; c.beginPath(); c.moveTo(16, H * .72); c.lineTo(w - 16, H * .72); c.stroke(); for (const s of cur ? [...this.S, cur] : this.S) paint(c, s, dark()); }
  async read() {
    clearTimeout(this.t); if (!this.S.length || this.busy) return; const S = this.S; this.S = []; this.busy = true; this.stat.textContent = 'Reading'; this.el.classList.add('busy'); this.draw();
    try { const t = (await readInk(rows(S))).replace(/\$\$/g, '$').replace(/\n+/g, ' ').replace(/^(##|-) /, ''); if (t) this.insert(t + ' ', true); else toast('Nothing readable there. Try writing a little larger.'); } catch (e) { this.S = [...S, ...this.S]; this.draw(); readError(e); }
    this.busy = false; this.stat.textContent = ''; this.el.classList.remove('busy'); if (this.S.length) this.wait(); else this.hint.hidden = !!this.S.length;
  }
  destroy() { clearTimeout(this.t); this.ro.disconnect(); this.el.remove(); }
}

/* ---------- the editor ---------- */
export class TextNote {
  constructor(host, id, api) { Object.assign(this, { host, id, api, urls: [], graphs: [] }); }
  async open() {
    const ed = this.ed = h('div.ed', { contentEditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note', spellcheck: true }); this.wrap = h('div.edwrap', {}, ed); this.bar = h('div.tbar.noink', { role: 'toolbar', 'aria-label': 'Formatting' }); this.padHost = h('div'); this.host.append(this.wrap, this.bar, this.padHost); cmd('defaultParagraphSeparator', 'p'); this.hist = []; this.fut = [];
    this.un = await watchNote(this.id, 'body', (k, d, how) => { if (k !== 'main') return; if (how === 'conflict') { put(`notes/${this.id}/vers/v${Date.now()}`, { html: d.html, t: Date.now(), from: 'Another device' }); toast('Another device edited this note too. Its version is in Version history.'); return; } if (!d) return; if (!this.set) this.fill(d.html); else if (d.html !== this.last) { if (this.saving) return; this.remote(d.html); } });
    if (!this.set) this.fill(''); this.toolbar();
    ed.addEventListener('input', () => { this.fix(); this.save(); }); ed.addEventListener('beforeinput', e => { if (/^history/.test(e.inputType)) { e.preventDefault(); e.inputType === 'historyUndo' ? this.undo() : this.redo(); } }); ed.addEventListener('keydown', e => this.keys(e)); ed.addEventListener('paste', e => this.paste(e)); ed.addEventListener('click', e => this.click(e)); ed.addEventListener('drop', e => { const f = [...(e.dataTransfer?.files || [])]; if (f.length) { e.preventDefault(); e.stopPropagation(); this.files(f); } });
    this.live = liveMaths(ed); this.wrap.addEventListener('pointerdown', e => { if (e.target === this.wrap) { e.preventDefault(); ed.focus(); const l = ed.lastElementChild; if (!l || l.matches('figure,table,ul,ol') || l.textContent) { if (l && !l.matches('p') || l?.textContent) { ed.append(h('p', {}, h('br'))); } } getSelection().selectAllChildren(ed); getSelection().collapseToEnd(); } });
    if (!notes.get(this.id)?.title && !ed.textContent.trim()) { ed.focus({ preventScroll: true }); }
  }
  fill(html) { this.set = true; this.last = html; this.snap = { html, off: 0 }; this.ed.innerHTML = clean(html) || '<h1><br></h1>'; this.hydrate(); }
  caret() { if (!lastRange || !this.ed.contains(lastRange.startContainer)) return 0; const r = document.createRange(); r.selectNodeContents(this.ed); r.setEnd(lastRange.startContainer, lastRange.startOffset); return r.toString().length; }
  caretTo(off) { const w = document.createTreeWalker(this.ed, 4); let n; while (n = w.nextNode()) { if (off <= n.length && !n.parentElement.closest('.mx,.ans')) return getSelection().collapse(n, off); off = Math.max(0, off - n.length); } }
  remote(html) { const top = this.wrap.scrollTop, had = this.ed.contains(document.activeElement), off = had ? this.caret() : 0; this.fill(html); this.live.scan(); this.wrap.scrollTop = top; if (had) this.caretTo(off); }
  /** Undo works on saved states, because live answers and typeset maths change the page behind the browser's own history. */
  settle() { const html = this.html(); if (html === this.snap.html) return; this.hist.push(this.snap); if (this.hist.length > 120) this.hist.shift(); this.fut = []; this.snap = { html, off: this.caret() }; }
  step(from, to) { this.settle(); const s = from.pop(); if (!s) return; to.push(this.snap); const top = this.wrap.scrollTop, last = this.last; this.fill(s.html); this.last = last; this.snap = s; this.ed.focus({ preventScroll: true }); this.caretTo(s.off); this.wrap.scrollTop = top; this.live.scan(); this.save(); }
  undo() { this.step(this.hist, this.fut); }
  redo() { const f = this.fut; this.settle(); if (this.fut === f) this.step(f, this.hist); }
  html() { const c = this.ed.cloneNode(true); $$('.mx,.ans', c).forEach(e => { if (e.classList.contains('ans')) e.textContent = e.dataset.v || ''; else e.replaceChildren(); e.removeAttribute('contenteditable'); e.removeAttribute('title'); }); $$('figure', c).forEach(f => { f.replaceChildren(); f.removeAttribute('contenteditable'); f.classList.remove('sel'); }); return clean(c.innerHTML).replaceAll(' style=""', ''); }
  save = debounce(() => this.saveNow(), 400);
  saveNow(touch = true) {
    if (!this.set || this.dead) return; this.settle(); const html = this.html(); if (html === this.last) return; this.version(); this.last = html; if (html.length > 250000) { toast('This note is too long to sync. Split it into two notes.'); return; }
    put(`notes/${this.id}/body/main`, { html }); const t = plain(this.ed), L = t.split('\n').map(s => s.trim()).filter(Boolean), used = $$('[data-f]', this.ed).map(f => f.dataset.f), locked = notes.get(this.id)?.locked;
    const ck = $$('.ck li', this.ed); patchNote(this.id, { title: (L[0] || '').slice(0, 120), pre: locked ? '' : L.slice(1).join(' ').slice(0, 160), auto: locked ? [] : [...new Set((t.match(/(^|\s)#[\p{L}][\p{L}\d_-]*/gu) || []).map(s => s.trim().slice(1).toLowerCase()))].slice(0, 20), files: used, todo: ck.length ? [ck.filter(x => x.classList.contains('done')).length, ck.length] : null }, touch);
    if (!locked) put('search/' + this.id, { t: t.slice(0, 60000) });
  }
  version() { const now = Date.now(); if (!this.last || now - (this.verAt || 0) < 10 * 60000) return; const first = !this.verAt; this.verAt = now; if (this.last.length > 40) { put(`notes/${this.id}/vers/v${now}`, { html: this.last, t: first ? notes.get(this.id)?.updated || now : now }); readNote(this.id, 'vers').then(m => [...m.keys()].sort().slice(0, -20).forEach(k => import('./store.js').then(s => s.del(`notes/${this.id}/vers/${k}`)))); } }
  async history() {
    this.saveNow(false); const V = [...await readNote(this.id, 'vers')].filter(([, d]) => d).sort((a, b) => b[1].t - a[1].t); const view = h('div.vview'), L = h('div.group', {}, V.map(([, d]) => h('button.row', { type: 'button', onclick: e => { $$('.row', L).forEach(r => r.classList.remove('on')); e.currentTarget.classList.add('on'); const b = h('div.ed.small'); b.innerHTML = clean(d.html); hydrateMaths(b); view.replaceChildren(b, h('button.big', { type: 'button', onclick: () => { this.verAt = 0; this.version(); this.fill(d.html); this.last = null; this.saveNow(); s.close(); toast('Restored'); } }, 'Restore this version')); } }, h('span.grow1', {}, h('b', {}, new Date(d.t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })), d.from && h('small', {}, d.from)), icon('fwd', 16))));
    const s = sheet({ title: 'Version history', wide: true, body: V.length ? h('div.vers', {}, L, view) : h('p.empty', {}, 'Earlier versions appear here as you edit.') });
  }
  hydrate() { this.graphs.forEach(g => g.destroy()); this.graphs = []; hydrateMaths(this.ed); $$('figure', this.ed).forEach(f => this.figure(f)); }
  async figure(f) {
    if (f.firstChild) return; f.contentEditable = 'false'; const tools = (...b) => h('div.ftools', {}, b, btn('trash', 'Remove', () => { f.remove(); this.save(); }));
    if (f.dataset.f) { const b = await blobs.get(f.dataset.f); if (!b) { f.append(h('div.miss', {}, 'Image is still syncing')); setTimeout(() => { if (f.isConnected) { f.replaceChildren(); this.figure(f); } }, 6000); return; } const u = URL.createObjectURL(b); this.urls.push(u); f.replaceChildren(h('img', { src: u, alt: 'Attached image' }), tools(btn('minus', 'Smaller', () => size(-20)), btn('plus', 'Larger', () => size(20)))); const size = d => { f.style.width = clamp((parseFloat(f.style.width) || 100) + d, 20, 100) + '%'; this.save(); }; }
    else if (f.dataset.sk) { const n = notes.get(f.dataset.sk); f.replaceChildren(n?.thumb ? h('img', { src: n.thumb, alt: 'Drawing' }) : h('div.miss', {}, 'Tap to draw'), tools(btn('pen', 'Edit drawing', () => this.api.openSketch(f.dataset.sk)))); }
    else if (f.dataset.g) { let sp; try { sp = JSON.parse(f.dataset.g); } catch { return f.remove(); } const g = graph(sp, { onchange: s => { f.dataset.g = JSON.stringify(s); this.save(); } }); this.graphs.push(g); f.replaceChildren(g.el, tools()); }
    else f.remove();
  }
  insertBlock(html) { refocus(this.ed); const b = blockOf(caretNode()), t = h('div'); t.innerHTML = html; const nodes = [...t.childNodes]; const top = b && this.ed.contains(b) ? (() => { let x = b; while (x.parentNode !== this.ed && x.parentNode) x = x.parentNode; return x; })() : null; if (top) { top.after(...nodes); if (!top.textContent.trim() && top.matches('p') && !top.querySelector('figure')) top.remove(); } else this.ed.append(...nodes); let last = nodes.at(-1); if (!last.nextSibling) last.after(h('p', {}, h('br'))); getSelection().collapse(nodes[0].querySelector?.('td') || last.nextSibling, 0); this.hydrate(); this.save(); nodes[0].scrollIntoView({ block: 'nearest' }); return nodes[0]; }
  fix() { tidy(this.ed); $$('ul.ck li, ul li', this.ed).forEach(li => { if (!li.parentNode.classList.contains('ck')) li.classList.remove('done'); }); $$('ul ul,ol ul', this.ed).forEach(u => { if (u.parentNode.closest('ul')?.classList.contains('ck')) u.classList.add('ck'); }); }
  checklist() { refocus(this.ed); setList(this.ed, 'ck'); this.save(); }
  keys(e) {
    const mod = e.metaKey || e.ctrlKey, n = caretNode(), b = blockOf(n);
    if (mod && /^[zy]$/i.test(e.key)) { e.preventDefault(); e.shiftKey || e.key.toLowerCase() === 'y' ? this.redo() : this.undo(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); this.checklist(); } if (mod && e.altKey && /[0-3]/.test(e.key)) { e.preventDefault(); setBlock(this.ed, ['p', 'h1', 'h2', 'h3'][+e.key]); this.save(); }
    if (e.key === 'Tab') { const td = b?.closest('td,th'); e.preventDefault(); if (td) { const C = $$('td,th', td.closest('table')), i = C.indexOf(td) + (e.shiftKey ? -1 : 1); if (i >= C.length) { this.row(td, 1); getSelection().collapse(td.closest('tr').nextSibling.cells[0], 0); } else if (i >= 0) getSelection().selectAllChildren(C[i]); } else if (b?.closest('li')) cmd(e.shiftKey ? 'outdent' : 'indent'); else cmd('insertText', '\t'); }
    if (e.key === 'Enter' && !e.shiftKey && b) { if (/^H[123]$|BLOCKQUOTE/.test(b.tagName) || b.closest('blockquote')) { const s = getSelection(), r = s.getRangeAt(0).cloneRange(); r.selectNodeContents(b); r.setStart(s.focusNode, s.focusOffset); if (!r.toString().trim()) { e.preventDefault(); const p = h('p', {}, h('br')); (b.closest('blockquote') || b).after(p); s.collapse(p, 0); this.save(); return; } } setTimeout(() => { const li = blockOf(caretNode())?.closest('li'); if (li) { li.classList.remove('done'); } }); }
    if (e.key === ' ' && n?.nodeType === 3 && b && !b.closest('pre')) { const s = n.data.slice(0, getSelection().anchorOffset), m = !n.previousSibling && s.replaceAll(ZW, '').match(/^(#{1,3}|[-*]|1[.)]|\[\s?\]|>|---)$/); if (m) { e.preventDefault(); n.data = n.data.slice(s.length); if (!b.firstChild || !b.textContent) b.innerHTML = '<br>'; getSelection().collapse(b, 0); const k = m[1]; if (k[0] === '#') setBlock(this.ed, 'h' + k.length); else if (k === '>') setBlock(this.ed, 'blockquote'); else if (k === '---') this.insertBlock('<hr>'); else setList(this.ed, k[0] === '[' ? 'ck' : k[0] === '1' ? 'ol' : 'ul'); this.save(); } }
    if (e.key === '$' && n?.nodeType === 3) { const s = n.data.slice(0, getSelection().anchorOffset), i = s.lastIndexOf('$'); if (i >= 0 && s.length - i > 1 && !/^\s/.test(s.slice(i + 1))) { e.preventDefault(); const t = s.slice(i + 1), r = document.createRange(); r.setStart(n, i); r.setEnd(n, s.length); getSelection().removeAllRanges(); getSelection().addRange(r); insertAt(this.ed, `<span class="mx" data-tex="${t.replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`)}"></span>`); hydrateMaths(this.ed); this.save(); } }
  }
  async paste(e) {
    const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); return this.files(f); }
    const html = e.clipboardData.getData('text/html'), text = e.clipboardData.getData('text/plain'); e.preventDefault(); const md = /(^|\n)(#{1,3} |[-*] |\d+\. |```|\|.+\|)|\$[^$\n]+\$/.test(text); if (md && (!html || !/<(h\d|li|table|b|strong)\b/i.test(html))) insertAt(this.ed, clean(mdToHtml(text))); else if (html) insertAt(this.ed, adopt(html)); else if (/^https?:\/\/\S+$/.test(text)) insertAt(this.ed, `<a href="${text.replace(/["<>]/g, '')}">${text.replace(/[<>&]/g, '')}</a>`); else cmd('insertText', text); hydrateMaths(this.ed); $$('img', this.ed).filter(i => !i.closest('figure')).forEach(async i => { if (!i.src.startsWith('data:')) return i.remove(); const b = await (await import('./io.js')).dataBlob(i.src); const id = await blobs.add(b, 'image'); const g = h('figure', { 'data-f': id }); i.replaceWith(g); this.figure(g); this.save(); }); this.save();
  }
  async files(F) { const io = await import('./io.js'); for (const f of F) { if (f.type.startsWith('image/')) { const id = await blobs.add(await io.shrink(f), f.name); this.insertBlock(`<figure data-f="${id}"></figure>`); } else { const n = await io.importFile(f, notes.get(this.id)?.folder); if (n) this.link(n); } } }
  link(id) { insertHtml(this.ed, `<a class="nl" href="#${id}">${(notes.get(id)?.title || 'Untitled note').replace(/[<>&]/g, '')}</a>${ZW} `); this.save(); }
  click(e) {
    const li = e.target.closest('.ck li'); if (li && e.clientX < li.getBoundingClientRect().left + 4) { li.classList.toggle('done'); navigator.vibrate?.(5); this.save(); getSelection().removeAllRanges(); return; }
    const a = e.target.closest('a'); if (a) { e.preventDefault(); const n = a.getAttribute('href')?.slice(1); if (a.getAttribute('href')?.startsWith('#') && notes.has(n)) this.api.openNote(n); else menu(a, [{ label: 'Open link', icon: 'link', act: () => { const x = h('a', { href: a.href, target: '_blank', rel: 'noopener' }); document.body.append(x); x.click(); x.remove(); } }, { label: 'Copy link', icon: 'copy', act: () => copy(a.href) }, { label: 'Remove link', icon: 'close', act: () => { a.replaceWith(...a.childNodes); this.save(); } }]); return; }
    const m = e.target.closest('.mx'); if (m) { this.mathSheet(m); return; } const f = e.target.closest('figure'); $$('figure.sel', this.ed).forEach(x => x !== f && x.classList.remove('sel')); if (f) { if (f.dataset.sk && !e.target.closest('button')) return this.api.openSketch(f.dataset.sk); f.classList.add('sel'); }
    const hd = e.target.closest('h2,h3'); if (hd && e.clientX < hd.getBoundingClientRect().left) { const on = hd.toggleAttribute('data-shut'); const lv = +hd.tagName[1]; for (let n = hd.nextElementSibling; n && !(/^H[123]$/.test(n.tagName) && +n.tagName[1] <= lv); n = n.nextElementSibling) n.toggleAttribute('data-hid', on); this.save(); }
    const td = e.target.closest('td,th'); if (td && e.detail === 1) this.tableBar(td); else this.tb?.remove();
  }
  row(td, d) { const tr = td.closest('tr'), n = h('tr', {}, [...tr.cells].map(() => h('td', {}, h('br')))); d > 0 ? tr.after(n) : tr.remove(); this.save(); }
  tableBar(td) { this.tb?.remove(); const t = td.closest('table'), i = td.cellIndex; const col = d => { [...t.rows].forEach(r => d > 0 ? r.cells[i].after(h(r.cells[i].tagName.toLowerCase(), {}, h('br'))) : r.cells[i].remove()); if (!t.rows[0]?.cells.length) t.remove(); this.save(); }; const b = (l, f) => h('button', { type: 'button', onclick: () => { f(); this.tb.remove(); } }, l); this.tb = h('div.tb', { contentEditable: 'false' }, b('Add row', () => this.row(td, 1)), b('Add column', () => col(1)), b('Delete row', () => { this.row(td, -1); if (!t.rows.length) t.remove(); }), b('Delete column', () => col(-1)), b('Delete table', () => { t.remove(); this.save(); })); this.wrap.append(this.tb); const r = t.getBoundingClientRect(), w = this.wrap.getBoundingClientRect(); this.tb.style.top = Math.max(4, r.top - w.top + this.wrap.scrollTop - 44) + 'px'; this.tb.style.left = clamp(r.left - w.left, 8, Math.max(8, w.width - this.tb.offsetWidth - 8)) + 'px'; }
  mathSheet(el) { this.api.mathPanel({ tex: el?.dataset.tex, insert: (t, graphSpec) => { if (graphSpec) this.insertBlock(`<figure data-g='${JSON.stringify(graphSpec).replace(/'/g, '&#39;').replace(/</g, '&lt;')}'></figure>`); else if (el) { el.dataset.tex = t; el.replaceChildren(); hydrateMaths(this.ed); this.save(); } else { insertHtml(this.ed, `<span class="mx" data-tex="${t.replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`)}"></span>${ZW} `); hydrateMaths(this.ed); this.save(); } } }); }
  async sketch() { const id = await createNote({ kind: 'ink', parent: this.id, title: 'Drawing', folder: notes.get(this.id)?.folder || '' }); this.insertBlock(`<figure data-sk="${id}"></figure>`); this.saveNow(); this.api.openSketch(id); }
  pad() { if (this.p) { this.p.destroy(); this.p = null; this.host.classList.remove('padon'); return; } this.host.classList.add('padon'); const ins = t => { refocus(this.ed); if (t === '\n') cmd('insertParagraph'); else if (/\$|\[ \]|^#/.test(t)) { insertAt(this.ed, clean(mdToHtml(t.trim()))); cmd('insertText', ' '); hydrateMaths(this.ed); } else cmd('insertText', t); this.save(); getSelection().anchorNode?.parentElement?.scrollIntoView?.({ block: 'nearest' }); }; this.p = new Pad(this.padHost, { insert: ins, back: () => { refocus(this.ed); cmd('delete'); }, before: () => { const n = lastRange?.startContainer; return n?.nodeType === 3 ? n.data.slice(0, lastRange.startOffset) : ''; }, close: () => this.pad() }); this.ed.inputMode = 'none'; }
  async dictate(b) { const d = window.claude ? await window.claude.use('dictation').catch(() => null) : speech(); if (!d) return toast('Dictation works in Chrome or Edge on a computer. On a phone, use the microphone on your keyboard.'); if (this.dict) { d.stop(); return; } this.dict = true; b.classList.add('on'); refocus(this.ed); d.onFinal(({ text }) => { refocus(this.ed); cmd('insertText', text + ' '); this.save(); }); d.onState(({ state }) => { if (state === 'idle') { this.dict = false; b.classList.remove('on'); } }); d.start().catch(e => { this.dict = false; b.classList.remove('on'); if (e.code !== 'dismissed') toast('Dictation is not available here.'); }); }
  toolbar() {
    const keep = f => e => { f(e.currentTarget); }; const B = (ic, l, f, c) => btn(ic, l, keep(f), c);
    this.bar.replaceChildren(B('aa', 'Text style', b => formatPop(b, this.ed)), B('checklist', 'Checklist', () => this.checklist()), B('table', 'Table', () => this.insertBlock('<table><tbody>' + '<tr><td><br></td><td><br></td><td><br></td></tr>'.repeat(3) + '</tbody></table>')), B('pen', 'Handwriting to text', () => this.pad(), '.acc'), B('sum', 'Maths', () => this.mathSheet()), B('plus', 'Insert', b => menu(b, [{ label: 'Drawing', icon: 'lasso', act: () => this.sketch() }, { label: 'Photo or image', icon: 'photo', act: async () => this.files(await pick('image/*', { multiple: true })) }, { label: 'Take photo', icon: 'camera', act: async () => this.files(await pick('image/*', { capture: 'environment' })) }, { label: 'Scan document', icon: 'scan', act: async () => { const s = await import('./io.js').then(m => m.scan()); if (s) this.files([s]); } }, { label: 'PDF or document', icon: 'pdf', act: async () => this.files(await pick('.pdf,.docx,.md,.txt,.html', { multiple: true })) }, { label: 'Graph', icon: 'graph', act: () => this.insertBlock(`<figure data-g='{"rows":[{"s":"y = x^2","c":"${GCOL[0]}"}]}'></figure>`) }, '-', { label: 'Web link', icon: 'link', act: async () => { const s = getSelection().toString(), r = await dialog({ title: 'Add link', fields: [{ id: 'u', label: 'Address', placeholder: 'https://', inputMode: 'url' }, { id: 't', label: 'Text', value: s }], ok: 'Add' }); if (r?.u) { const u = /^\w+:/.test(r.u) ? r.u : 'https://' + r.u; insertHtml(this.ed, clean(`<a href="${u.replace(/"/g, '%22')}">${(r.t || u).replace(/[<>&]/g, '')}</a>`) + ' '); this.save(); } } }, { label: 'Link to a note', icon: 'note', act: () => this.api.pickNote(n => this.link(n)) }, { label: 'Dividing line', icon: 'minus', act: () => this.insertBlock('<hr>') }])), B('mic', 'Dictate', b => this.dictate(b), '.wide'));
    this.bar.addEventListener('pointerdown', e => e.preventDefault());
  }
  outline() { return $$('h1,h2,h3', this.ed).filter(x => x.textContent.trim()).map(x => ({ t: x.textContent, l: +x.tagName[1], go: () => x.scrollIntoView({ behavior: 'smooth', block: 'start' }) })); }
  find(q) { const w = document.createTreeWalker(this.ed, 4), R = []; let n; const s = q.toLowerCase(); while (n = w.nextNode()) { let i = -1; const d = n.data.toLowerCase(); while (s && (i = d.indexOf(s, i + 1)) >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + s.length); R.push(r); } } if (window.Highlight && CSS.highlights) CSS.highlights.set('find', new Highlight(...R)); return { n: R.length, go: i => { const r = R[i]; if (r) { CSS.highlights?.set('findnow', new Highlight(r)); r.startContainer.parentElement.scrollIntoView({ block: 'center' }); } } }; }
  text() { return plain(this.ed); } md() { return htmlToMd(this.ed); }
  append(md) { const t = h('div'); t.innerHTML = clean(mdToHtml(md)); this.ed.append(...t.childNodes); this.hydrate(); this.save(); this.wrap.scrollTo({ top: 1e9, behavior: 'smooth' }); }
  replace(md) { this.verAt = 0; this.version(); this.fill(clean(mdToHtml(md))); this.last = null; this.saveNow(); }
  close() { this.save.cancel(); this.saveNow(); this.dead = true; this.un?.(); this.p?.destroy(); this.graphs.forEach(g => g.destroy()); this.urls.forEach(u => URL.revokeObjectURL(u)); CSS.highlights?.clear(); }
}
