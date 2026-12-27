// Floating bars that bend what lies behind their edges, like a slab of glass. Only Chromium can bend a backdrop; other browsers keep the plain blur in app.css.
const SEL = '.tray,.nh .nl,.glass,.fabs,.tbar,.obar,.pagechip,.k-ink .nt,.bead', NS = 'http://www.w3.org/2000/svg';
const can = /Chrome\/\d+/.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#a)') && !matchMedia('(prefers-reduced-transparency:reduce)').matches && (navigator.deviceMemory || 8) >= 4;
let plain = false; try { plain = !!localStorage.fsPlain; } catch { /* private mode */ }
let defs = null; const made = new Map();
const mk = (n, a, ...k) => { const e = document.createElementNS(NS, n); for (const i in a) e.setAttribute(i, a[i]); e.append(...k); return e; };
/** Which way, and how far, light bends at each point: red across, green down, grey is straight through. */
function bendMap(w, H, r) {
  const k = .5, W = Math.ceil(w * k), h = Math.ceil(H * k), c = document.createElement('canvas'); c.width = W; c.height = h; const g = c.getContext('2d'), I = g.createImageData(W, h), d = I.data, R = Math.min(r, w / 2, H / 2), rim = Math.min(20, H * .42);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) {
    const px = (x + .5) / k - w / 2, py = (y + .5) / k - H / 2, qx = Math.abs(px) - (w / 2 - R), qy = Math.abs(py) - (H / 2 - R); let nx, ny, inside; // distance to the rounded edge, and the direction out
    if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; inside = R - l; nx = qx / l * Math.sign(px); ny = qy / l * Math.sign(py); } else if (qx > qy) { inside = R - qx; nx = Math.sign(px); ny = 0; } else { inside = R - qy; nx = 0; ny = Math.sign(py); }
    const t = Math.max(0, 1 - Math.max(0, inside) / rim), m = t * t * t, i = (y * W + x) * 4; d[i] = 128 - nx * m * 127; d[i + 1] = 128 - ny * m * 127; d[i + 2] = 128; d[i + 3] = 255;
  }
  g.putImageData(I, 0, 0); return c.toDataURL();
}
function lens(el) {
  const w = Math.round(el.offsetWidth / 4) * 4, H = Math.round(el.offsetHeight / 2) * 2; if (w < 24 || H < 24 || w > 1600) return; const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, H / 2), small = el.classList.contains('bead'), id = `lens-${w}-${H}-${r | 0}${small ? 's' : ''}`;
  if (!made.has(id)) {
    if (!defs) { defs = mk('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }); document.body.append(defs); } if (made.size > 40) { made.forEach(f => f.remove()); made.clear(); }
    const f = mk('filter', { id, x: 0, y: 0, width: w, height: H, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' }, mk('feImage', { href: bendMap(w, H, r), x: 0, y: 0, width: w, height: H, preserveAspectRatio: 'none', result: 'm' }), mk('feDisplacementMap', { in: 'SourceGraphic', in2: 'm', scale: small ? 15 : Math.min(46, H * .8), xChannelSelector: 'R', yChannelSelector: 'G' })); defs.append(f); made.set(id, f);
  }
  el.style.setProperty('--lens', `url(#${id})`);
}
const seen = new WeakSet(), size = new ResizeObserver(E => { for (const e of E) lens(e.target); });
const watch = n => { if (n.nodeType !== 1) return; for (const e of n.matches(SEL) ? [n, ...n.querySelectorAll(SEL)] : n.querySelectorAll(SEL)) if (!seen.has(e)) { seen.add(e); size.observe(e); } };
if (can && !plain) { document.documentElement.classList.add('lens'); new MutationObserver(M => { for (const m of M) m.addedNodes.forEach(watch); }).observe(document.body, { childList: true, subtree: true }); watch(document.body); }
/** Writing comes first: when frames take too long while the pen moves, this device keeps plain glass from then on. */
let slow = 0, n = 0, prev = 0; export function pace(t) { if (!can || plain) return; if (t - prev < 200 && prev) { n++; if (t - prev > 26) slow++; } prev = t; if (n >= 240) { if (slow > 80) { plain = true; document.documentElement.classList.remove('lens'); try { localStorage.fsPlain = 1; } catch { /* private mode */ } } n = slow = 0; } }
