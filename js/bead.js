// A bead of glass that marks what is chosen and flows over to the next choice. It stretches with its speed, swells while it moves and can be dragged along the row.
import { h, clamp, layer } from './util.js';
const still = matchMedia('(prefers-reduced-motion:reduce)');
/** `box(target)` may correct the place [x, y, w, h]; `pick(target)` makes a row draggable: it is called for each choice the bead is dragged over. */
export function bead(host, { on = '.on', box = (t, b) => b, row, pick } = {}) {
  const el = h('i.bead', { 'aria-hidden': 'true' }), v = [0, 0, 0, 0]; let at = null, to = null, raf = 0, t0 = 0, held = null; host.append(el);
  const place = t => { let x = 0, y = 0; for (let n = t; n && n !== host; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return box(t, [x, y, t.offsetWidth, t.offsetHeight]); };
  const paint = () => { const go = Math.min(1, Math.hypot(v[0], v[1]) / 900), big = 1 + .1 * Math.max(go, held ? .8 : 0), long = Math.abs(v[0]) >= Math.abs(v[1]) ? 1 : -1; el.style.width = Math.max(0, at[2]) + 'px'; el.style.height = Math.max(0, at[3]) + 'px'; el.style.transform = `translate(${at[0]}px,${at[1]}px) scale(${big * (1 + .22 * go * long)},${big * (1 - .1 * go * long)})`; el.classList.toggle('go', go > .04 || !!held); };
  const step = t => { let dt = Math.min(48, t - t0) / 1000; t0 = t; const k = held ? 900 : 340, c = held ? 52 : 25; for (; dt > 0; dt -= .004) for (let i = 0; i < 4; i++) { v[i] += ((to[i] - at[i]) * k - v[i] * c) * .004; at[i] += v[i] * .004; } const calm = !held && at.every((a, i) => Math.abs(a - to[i]) < .3 && Math.abs(v[i]) < 8); if (calm) { at = to.slice(); v.fill(0); } paint(); raf = calm || !el.isConnected ? 0 : requestAnimationFrame(step); };
  const run = () => { if (!raf) { t0 = performance.now(); raf = requestAnimationFrame(step); } };
  const sync = jump => { if (held) return; const t = host.querySelector(on); el.classList.toggle('none', !t); if (!t || !t.offsetWidth) return; to = place(t); if (!at || jump === true || still.matches) { cancelAnimationFrame(raf); raf = 0; at = to.slice(); v.fill(0); paint(); } else if (at.some((a, i) => a !== to[i])) run(); };
  new MutationObserver(M => { if (M.some(m => m.target !== el)) sync(); }).observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }); new ResizeObserver(() => sync(true)).observe(host); sync(true);
  if (!pick) return;
  let x0 = null; const mid = t => { const r = t.getBoundingClientRect(); return r.left + r.width / 2; };
  row.addEventListener('pointerdown', e => { if (!e.button) x0 = e.clientX; });
  row.addEventListener('pointermove', e => {
    if (x0 === null || !at) return; if (!held) { if (Math.abs(e.clientX - x0) < 9) return; held = true; row.setPointerCapture(e.pointerId); }
    const near = [...row.children].reduce((a, b) => Math.abs(mid(b) - e.clientX) < Math.abs(mid(a) - e.clientX) ? b : a), a = place(row.firstChild), z = place(row.lastChild); to = place(near); to[0] = clamp(e.clientX - host.getBoundingClientRect().left - to[2] / 2, a[0], z[0]); if (still.matches) at = to.slice(); run(); if (!near.matches(on)) pick(near);
  });
  const end = () => { x0 = null; if (held) { held = null; sync(); run(); } }; row.addEventListener('pointerup', end); row.addEventListener('pointercancel', end); row.addEventListener('lostpointercapture', e => e.target === row && end()); // a finger's first capture, on the button, ends when the row takes over
}
/** Every either-or switch in a sheet or menu gets one. */
new MutationObserver(M => { for (const m of M) for (const n of m.addedNodes) if (n.nodeType === 1) for (const s of n.matches('.seg.txt') ? [n] : n.querySelectorAll('.seg.txt')) if (!s.querySelector('.bead')) bead(s); }).observe(layer(), { childList: true, subtree: true });
