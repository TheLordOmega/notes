// Lecture recording that plays back in step with the ink. Sound is stored in small pieces inside the note, so it syncs too.
import { h, icon, btn, toast, uid, blobToB64, b64ToBytes, sheet, clamp } from './util.js';
import { put, del, watchNote } from './store.js';
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export class Recorder {
  constructor(noteId, bar, { onTime } = {}) { Object.assign(this, { id: noteId, bar, onTime, recs: new Map(), parts: new Map() }); watchNote(noteId, 'audio', (k, d) => { const m = k.includes('.') ? this.parts : this.recs; d ? m.set(k, d) : m.delete(k); this.onlist?.(); }).then(u => this.dead ? u() : this.un = u); }
  keep(map, k, d) { map.set(k, d); return put(`notes/${this.id}/audio/${k}`, d); }
  get list() { return [...this.recs].map(([id, r]) => ({ id, ...r })).sort((a, b) => a.t0 - b.t0); }
  async start() {
    if (this.mr) return this.stop(); this.pausePlay();
    let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: false } }); } catch (e) { toast(e.name === 'NotFoundError' ? 'No microphone found.' : 'The microphone is not available here. If you just allowed it, tap New recording again. Inside another app it may be blocked, so open the link in your browser.'); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', ''].find(m => !m || MediaRecorder.isTypeSupported(m)), rid = 'r' + uid(7), t0 = Date.now(); let n = 0, chain = Promise.resolve();
    const mr = this.mr = new MediaRecorder(st, { mimeType: mime || undefined, audioBitsPerSecond: 20000 });
    mr.ondataavailable = e => { if (e.data.size) { const i = n++; chain = chain.then(async () => { const s = await blobToB64(e.data); for (let k = 0; k * 200000 < s.length; k++) await this.keep(this.parts, `${rid}.${String(i).padStart(5, '0')}${k || ''}`, { d: s.slice(k * 200000, k * 200000 + 200000) }); }); } };
    mr.onstop = async () => { st.getTracks().forEach(t => t.stop()); await chain; await this.keep(this.recs, rid, { t0, dur: (Date.now() - t0) / 1000, mime: mr.mimeType, name: 'Recording ' + (this.recs.size + 1) }); toast('Recording saved'); this.ui(); };
    mr.start(20000); const time = h('span.t', {}, '0:00'); this.bar.replaceChildren(h('div.rec', {}, h('i.live'), time, h('button.tx', { type: 'button', onclick: () => this.stop() }, 'Stop'))); this.bar.hidden = false; this.tick = setInterval(() => time.textContent = mmss((Date.now() - t0) / 1000), 500);
  }
  stop() { clearInterval(this.tick); const m = this.mr; this.mr = null; if (m?.state !== 'inactive') m?.stop(); this.bar.hidden = true; this.bar.replaceChildren(); }
  pausePlay() { this.audio?.pause(); }
  async play(r) {
    const P = [...this.parts].filter(([k]) => k.startsWith(r.id + '.')).sort(([a], [b]) => a < b ? -1 : 1); if (!P.length) return toast('This recording is still syncing.');
    // Slices of one source blob were base64 split at multiples of 4, so each piece decodes on its own.
    const url = URL.createObjectURL(new Blob(P.map(([, d]) => b64ToBytes(d.d)), { type: r.mime })); this.audio?.pause(); const a = this.audio = new Audio(url);
    const seek = h('input', { type: 'range', min: 0, max: r.dur, step: .1, value: 0, 'aria-label': 'Position' }), time = h('span.t', {}, mmss(0)), pp = btn('pause', 'Pause', () => a.paused ? a.play() : a.pause()), sp = h('button.tx', { type: 'button', onclick: () => { a.playbackRate = { 1: 1.5, 1.5: 2, 2: 1 }[a.playbackRate]; sp.textContent = a.playbackRate + '×'; } }, '1×');
    const up = () => { time.textContent = mmss(a.currentTime); seek.value = a.currentTime; seek.style.setProperty('--p', a.currentTime / r.dur * 100 + '%'); this.onTime?.(r.t0 + a.currentTime * 1000, r); };
    seek.oninput = () => { a.currentTime = +seek.value; up(); }; a.onplay = a.onpause = () => pp.replaceChildren(icon(a.paused ? 'play' : 'pause')); let raf; const loop = () => { up(); if (!a.paused) raf = setTimeout(loop, 200); }; a.addEventListener('play', loop);
    const close = () => { a.pause(); clearTimeout(raf); URL.revokeObjectURL(url); this.bar.hidden = true; this.bar.replaceChildren(); this.onTime?.(null); }; a.onended = () => this.onTime?.(null);
    this.bar.replaceChildren(h('div.player', {}, pp, time, seek, sp, btn('close', 'Close player', close))); this.bar.hidden = false; this.close = close; a.play().catch(() => pp.replaceChildren(icon('play')));
  }
  ui() { this.onlist?.(); }
  open() {
    const L = h('div.group'), draw = () => L.replaceChildren(...(this.list.length ? this.list.map(r => h('div.row', {}, btn('play', 'Play', () => { s.close(); this.play(r); }), h('span.grow1', {}, h('b', {}, r.name), h('small', {}, `${new Date(r.t0).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}, ${mmss(r.dur)}`)), btn('trash', 'Delete recording', async () => { for (const k of [...this.parts.keys()].filter(k => k.startsWith(r.id + '.'))) await del(`notes/${this.id}/audio/${k}`); await del(`notes/${this.id}/audio/${r.id}`); this.recs.delete(r.id); draw(); }))) : [h('p.empty', {}, 'Record a lecture while you write. On playback, your handwriting appears at the moment you wrote it.')]));
    this.onlist = draw; draw(); const s = sheet({ title: 'Recordings', body: [L, h('button.big', { type: 'button', onclick: () => { s.close(); this.start(); } }, icon('mic'), 'New recording')], onclose: () => this.onlist = null });
  }
  destroy() { this.dead = true; if (this.mr) this.stop(); this.audio?.pause(); this.un?.(); }
}
