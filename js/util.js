// Small DOM helpers, icons, and the shared surfaces: menu, sheet, dialog, toast.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = (n = 10) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b & 31] || 'x').join('');
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const debounce = (f, ms) => { let t; const g = (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; g.cancel = () => clearTimeout(t); return g; };
export const coarse = () => matchMedia('(pointer: coarse)').matches;
/** Folding phones and tablets may ask for desktop sites and then call themselves plain Linux. */
export const android = /Android/.test(navigator.userAgent) || /Linux/.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
export const phone = () => innerWidth < 700;

/** h('button.cls', {onclick, title}, 'text', node, …). Strings always become text, never markup. */
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, q] of Object.entries(v)) el.style.setProperty(p, q);
    else if (k in el && k !== 'list' && !k.startsWith('aria')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(k => k != null && k !== false));
  return el;
}

const P = {
  back: 'M15 5l-7 7 7 7', fwd: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  more: 'M6 12h.01M12 12h.01M18 12h.01', search: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.3 15.3L20 20',
  compose: 'M19 12.5V18a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2h5.5M9.5 14.5l.6-2.9L18.4 3.300a1.6 1.6 0 012.300 2.300l-8.300 8.300z',
  pen: 'M4 20l1.300-4.800L16.200 4.300a2.200 2.200 0 013.100 0l.4.4a2.200 2.200 0 010 3.100L8.800 18.700zM14.200 6.300l3.500 3.500', folder: 'M3.500 18V6.500a2 2 0 012-2h3.700l2.200 2.300h7.100a2 2 0 012 2V18a2 2 0 01-2 2h-13a2 2 0 01-2-2zM3.500 10h17',
  folderplus: 'M3.500 18V6.500a2 2 0 012-2h3.700l2.200 2.300h7.100a2 2 0 012 2V18a2 2 0 01-2 2h-13a2 2 0 01-2-2zM12 10.500v5.500M9.250 13.250h5.500',
  trash: 'M4.500 6.500h15M9 6.500V5a1.500 1.500 0 011.500-1.500h3A1.500 1.500 0 0115 5v1.500M6.300 6.500l.9 12a2 2 0 002 1.900h5.600a2 2 0 002-1.900l.9-12M10 10.500v6M14 10.500v6',
  pin: 'M9 3.500h6l-.7 6.200 3.200 3.300v1.500h-11V13l3.200-3.300zM12 14.500V21', tray: 'M4 13l2.300-7a2 2 0 011.900-1.400h7.600A2 2 0 0117.700 6L20 13v4.500a2 2 0 01-2 2H6a2 2 0 01-2-2zM4 13h4.500l1.200 2.400h4.600l1.200-2.400H20',
  note: 'M6.500 3.500h7.500l4.500 4.500v10.500a2 2 0 01-2 2h-10a2 2 0 01-2-2v-13a2 2 0 012-2zM8.500 11h7M8.500 14.500h7M14 3.500V8h4.500', hash: 'M9.500 4l-2 16M16.500 4l-2 16M4.500 9h16M3.500 15h16',
  lock: 'M7 10.500h10a1.800 1.800 0 011.800 1.800v6a1.800 1.800 0 01-1.800 1.800H7a1.800 1.800 0 01-1.800-1.800v-6A1.800 1.800 0 017 10.500zM8 10.500V8a4 4 0 018 0v2.500', unlock: 'M7 10.500h10a1.800 1.800 0 011.800 1.800v6a1.800 1.800 0 01-1.800 1.800H7a1.800 1.800 0 01-1.800-1.800v-6A1.800 1.800 0 017 10.500zM8 10.500V7.500a4 4 0 017.700-1.500',
  undo: 'M8.500 14.500L4 10l4.500-4.500M4.500 10h9.500a5.500 5.500 0 010 11h-3', redo: 'M15.500 14.500L20 10l-4.500-4.500M19.500 10H10a5.500 5.500 0 000 11h3', share: 'M12 15V3.500M8 7.200l4-4 4 4M7.500 10.500H6a1.800 1.800 0 00-1.800 1.800v6.400A1.800 1.800 0 006 20.500h12a1.800 1.800 0 001.800-1.800v-6.400a1.800 1.800 0 00-1.800-1.800h-1.500',
  sidebar: 'M5.500 4.500h13a2 2 0 012 2v11a2 2 0 01-2 2h-13a2 2 0 01-2-2v-11a2 2 0 012-2zM9.500 4.500v15M5.700 8h1.600M5.700 11h1.600', grid: 'M5 4h4.500v4.500H5zM14.500 4H19v4.500h-4.500zM5 14.500h4.500V19H5zM14.500 14.500H19V19h-4.500z', list: 'M9 6.500h11M9 12h11M9 17.500h11M4.500 6.500h.01M4.500 12h.01M4.500 17.500h.01',
  photo: 'M5.500 4.500h13a2 2 0 012 2v11a2 2 0 01-2 2h-13a2 2 0 01-2-2v-11a2 2 0 012-2zM3.700 16.500l4.500-4.300 4 3.800 3-2.700 5 4.500M15.800 9.300h.01', camera: 'M4.800 7.500h2.700L9 5h6l1.500 2.500h2.700a1.800 1.800 0 011.800 1.800v8.400a1.800 1.800 0 01-1.800 1.800H4.800A1.800 1.800 0 013 17.700V9.300a1.800 1.800 0 011.800-1.800zM12 9.700a3.600 3.600 0 100 7.200 3.600 3.600 0 000-7.200z',
  scan: 'M4 8.500V6a2 2 0 012-2h2.500M15.500 4H18a2 2 0 012 2v2.500M20 15.500V18a2 2 0 01-2 2h-2.500M8.500 20H6a2 2 0 01-2-2v-2.500M7.500 12h9', pdf: 'M6.500 3.500h7.500l4.500 4.500v10.500a2 2 0 01-2 2h-10a2 2 0 01-2-2v-13a2 2 0 012-2zM14 3.500V8h4.500M8.500 16.500c3-1 4.500-4 4-6-.6-1-1.500 0-.5 2 .8 1.700 2.500 3 4 2.700 1-.5-.5-1.500-3-1-2 .3-3.700 1-4.500 2.300z',
  mic: 'M12 3.500a3 3 0 013 3V11a3 3 0 01-6 0V6.500a3 3 0 013-3zM5.800 11a6.200 6.200 0 0012.400 0M12 17.200v3.300', wave: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10.500v3', play: 'M8 5.500v13l10.500-6.500z', pause: 'M9 5.500v13M15 5.500v13', stop: 'M7 7h10v10H7z',
  sum: 'M17.500 7.500V4.500h-11l6 7.500-6 7.500h11v-3', graph: 'M4 4v16h16M6.500 16.500c3 0 3.500-9 6.500-9s2.500 6 6.500 6',
  textread: 'M4 6.500V4.500h9v2M8.500 4.500v9M6.800 13.500h3.400M12.500 19.500h8M16.500 10.500l4 9M16.500 10.500l-4 9M13.800 17h5.400', aa: 'M3 18l4.500-12L12 18M4.500 14.200h6M20.500 11v7M20.500 14.500a3 3 0 11-6 0 3 3 0 016 0z', checklist: 'M4 6.500l1.500 1.500L8 5.200M4 13l1.500 1.500L8 11.700M11.500 7H20M11.500 13.500H20M11.500 19.500H20M5 19.500h1.500',
  table: 'M5.500 4.500h13a2 2 0 012 2v11a2 2 0 01-2 2h-13a2 2 0 01-2-2v-11a2 2 0 012-2zM3.500 9.500h17M3.500 14.500h17M10 4.500v15', link: 'M10 14a4 4 0 005.700 0l3-3A4 4 0 0013 5.300l-1 1M14 10a4 4 0 00-5.700 0l-3 3A4 4 0 0011 18.700l1-1', clip: 'M18.500 11.500l-7 7a4 4 0 01-5.700-5.700l8-8a2.700 2.700 0 013.800 3.800l-7.600 7.600a1.300 1.300 0 01-1.900-1.900l6.700-6.700',
  copy: 'M9 8.500h9a1.500 1.500 0 011.500 1.500v9a1.500 1.500 0 01-1.500 1.500H9A1.500 1.500 0 017.500 19v-9A1.500 1.500 0 019 8.500zM5 15.500a1.500 1.500 0 01-1.500-1.500V5A1.500 1.500 0 015 3.500h9A1.500 1.500 0 0115.500 5', dup: 'M10 8.500h8a2 2 0 012 2v8a2 2 0 01-2 2h-8a2 2 0 01-2-2v-8a2 2 0 012-2zM5 15.500a1.500 1.500 0 01-1.500-1.500V5A1.500 1.500 0 015 3.500h9M14 11.500v6M11 14.500h6',
  clock: 'M12 3.500a8.500 8.500 0 100 17 8.500 8.500 0 000-17zM12 7.500V12l3 2', gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12l2-1.300-1.900-3.300-2.200 1a7 7 0 00-1.700-1L15 5h-3.800l-.3 2.400a7 7 0 00-1.700 1l-2.200-1L5.100 10.700 7 12l-1.900 1.300L7 16.600l2.200-1a7 7 0 001.700 1l.3 2.400H15l.2-2.400a7 7 0 001.700-1l2.200 1 1.900-3.300z',
  moon: 'M19.500 14.300A8 8 0 019.700 4.500a8 8 0 109.800 9.800z', phone: 'M8 3.500h8a1.500 1.500 0 011.500 1.500v14a1.500 1.500 0 01-1.500 1.500h-8a1.500 1.500 0 01-1.500-1.500v-14a1.500 1.500 0 011.500-1.500zM11 17.800h2', cloud: 'M7 18.500a4 4 0 01-.6-7.900 5.600 5.600 0 0110.900 1A3.500 3.500 0 0117 18.500z', cloudoff: 'M7 18.500a4 4 0 01-.6-7.900 5.600 5.600 0 0110.900 1A3.500 3.500 0 0117 18.500zM4 4l16 17', cloudup: 'M7 18.500a4 4 0 01-.6-7.900 5.600 5.600 0 0110.900 1A3.500 3.500 0 0117 18.500zM12 16v-5M10 12.700l2-2 2 2',
  pages: 'M8 6.500h9.500A1.500 1.500 0 0119 8v11a1.500 1.500 0 01-1.500 1.500H8A1.500 1.500 0 016.500 19V8A1.500 1.500 0 018 6.500zM9 3.500h11a2 2 0 012 2v11', bookmark: 'M7 4h10a1 1 0 011 1v15.500l-6-4.300-6 4.300V5a1 1 0 011-1z', shapes: 'M9 4l5 8.500H4zM13.500 13h7v7h-7zM7 15a3 3 0 100 6 3 3 0 000-6z',
  hand: 'M8 12.500V6.300a1.400 1.400 0 012.800 0V11M10.800 11V4.800a1.400 1.400 0 012.800 0V11M13.600 11V6a1.400 1.400 0 012.800 0v6M16.400 9a1.400 1.400 0 012.800 0v5.500c0 4-2.700 6.500-6.200 6.500-2.900 0-4.300-1.200-5.600-3.300l-2.600-4.300c-.8-1.500 1.200-2.700 2.200-1.400L8 13.500',
  bold: 'M7.500 5h5.500a3.400 3.400 0 010 6.800H7.500zM7.500 11.800h6.300a3.600 3.600 0 010 7.200H7.500z', italic: 'M10.500 5h6M7.500 19h6M14 5l-4 14', underline: 'M7 4.500V11a5 5 0 0010 0V4.500M6 20h12', strike: 'M17 7.500C16.500 5.700 14.700 4.700 12 4.700c-3 0-5 1.400-5 3.600 0 4.700 10.300 2.700 10.300 7.300 0 2.300-2.200 3.700-5.300 3.700-2.900 0-4.900-1.200-5.400-3.300M4 12h16',
  indent: 'M4 5h16M11 10h9M11 14.500h9M4 19.500h16M4 9.500l3.200 2.700L4 15', outdent: 'M4 5h16M11 10h9M11 14.500h9M4 19.500h16M7.200 9.500L4 12.200 7.200 15', bullets: 'M9 6.500h11M9 12h11M9 17.500h11M4.500 6.500h.01M4.500 12h.01M4.500 17.500h.01', numbers: 'M10 6.500h10M10 12h10M10 17.500h10M4 5l1.300-.7v4.200M4 15.700c1.500-1.200 2.700 0 1.800 1.200L4 19h2.300', quote: 'M5 5v14M9.500 8H20M9.500 12.500H20M9.500 17H16',
  alignl: 'M4 6h16M4 10.500h10M4 15h16M4 19.500h10', alignc: 'M4 6h16M7 10.500h10M4 15h16M7 19.500h10', alignr: 'M4 6h16M10 10.500h10M4 15h16M10 19.500h10', highlight: 'M9 15.500l-3-3L15.500 3.500l5 5L11.500 17.500l-2.500-.3zM6 12.500l-1 4.500 4.500-1M4 21h16',
  drag: 'M8 7h.01M8 12h.01M8 17h.01M14 7h.01M14 12h.01M14 17h.01', tag: 'M12.500 4H19a1 1 0 011 1v6.500L11.500 20a1.500 1.500 0 01-2.100 0L4 14.600a1.500 1.500 0 010-2.100zM16 8h.01', rotate: 'M19 12a7 7 0 11-2.300-5.200M17 3v4h-4', sort: 'M8 5v14M5 16l3 3 3-3M16 19V5M13 8l3-3 3 3', import: 'M12 3.500V15M8 11.300l4 4 4-4M4.200 14v4.700A1.800 1.800 0 006 20.500h12a1.800 1.800 0 001.800-1.800V14',
  keyboard: 'M4.500 6h15A1.500 1.500 0 0121 7.500v9a1.500 1.500 0 01-1.500 1.500h-15A1.500 1.500 0 013 16.500v-9A1.500 1.500 0 014.500 6zM7 10h.01M10.300 10h.01M13.700 10h.01M17 10h.01M8 14h8', outline: 'M4 6h16M8 12h12M8 18h12', sticky: 'M5.500 4.500h13a1 1 0 011 1v9l-5 5h-9a1 1 0 01-1-1v-13a1 1 0 011-1zM19.500 14.500h-4a1 1 0 00-1 1v4', chat: 'M12 4c5 0 8.500 3 8.500 7s-3.500 7-8.500 7c-.9 0-1.800-.1-2.600-.3L5 20l.8-3.800C4.300 15 3.500 13 3.500 11c0-4 3.500-7 8.500-7z',
  exam: 'M8 5H6.500a2 2 0 00-2 2v11.500a2 2 0 002 2h11a2 2 0 002-2V7a2 2 0 00-2-2H16M9 3.500h6V7H9zM8.500 13.500l2.200 2.200 4.800-4.700', lasso: 'M12 4c5 0 8.500 2.300 8.500 5.500S17 15 12 15c-1.500 0-3-.2-4.200-.6M7.800 14.400C5.200 13.500 3.500 11.700 3.500 9.500 3.500 6.300 7 4 12 4M7.800 14.400a1.900 1.900 0 11-2 1.900c0-1.200 1-1.900 2-1.900zM7 18c.2 1.500-.8 2.700-2.500 3', flag: 'M6 21V4.500c4-2 7 2 12 0v9c-5 2-8-2-12 0', recent: 'M4 12a8 8 0 108-8 8 8 0 00-6.500 3.300M5 3.500v4h4M12 8v4.300l2.800 1.700',
  home: 'M4 11l8-7 8 7M6 9.500V19a1 1 0 001 1h3.500v-5.500h3V20H17a1 1 0 001-1V9.500', star: 'M12 4l2.400 5 5.500.7-4 3.800 1 5.500-4.900-2.700L7.100 19l1-5.500-4-3.800 5.500-.7z', calendar: 'M5.500 5.500h13a1.500 1.500 0 011.500 1.500v11.500a1.500 1.500 0 01-1.500 1.500h-13A1.500 1.500 0 014 18.500V7a1.500 1.500 0 011.500-1.500zM4 10h16M8 3.500v4M16 3.500v4', board: 'M4.500 4.500h4v15h-4zM10 4.500h4v9h-4zM15.500 4.500h4v12h-4z', timeline: 'M4 6.500h8M8 12h9M12 17.500h8', toggle: 'M5 6l5 3.500L5 13zM13 9.500h7M5 18h15', callout: 'M5 5h14a1.500 1.500 0 011.500 1.500v11A1.500 1.500 0 0119 19H5a1.500 1.500 0 01-1.500-1.500v-11A1.500 1.500 0 015 5zM7.500 9v.01M7.500 12v3M11 10h6M11 14h4', columns: 'M4.500 5h6v14h-6zM13.500 5h6v14h-6z', code: 'M8.500 7L3.500 12l5 5M15.500 7l5 5-5 5', smile: 'M12 3.500a8.500 8.500 0 100 17 8.500 8.500 0 000-17zM8.500 14c.8 1.300 2 2 3.500 2s2.700-.7 3.500-2M9 9.500h.01M15 9.500h.01', filter: 'M4 6h16M7 12h10M10 18h4', at: 'M15.500 12a3.500 3.500 0 11-7 0 3.500 3.500 0 017 0zM15.500 8.500V13a2.500 2.500 0 005 0v-1a8.500 8.500 0 10-3.300 6.700', map: 'M6 8.500a2 2 0 100-4 2 2 0 000 4zM18 11a2 2 0 100-4 2 2 0 000 4zM10 19.500a2 2 0 100-4 2 2 0 000 4zM7.900 7l8.200 1.500M7 8.300l2.300 7.300M16.700 10.600l-5.300 5.500', template: 'M4.500 4.500h15v4h-15zM4.500 12h6v7.500h-6zM14 12h5.500v7.500H14z', up: 'M12 19V5M6 11l6-6 6 6', dn: 'M12 5v14M6 13l6 6 6-6', film: 'M5 5h14a1.500 1.500 0 011.500 1.500v11A1.500 1.500 0 0119 19H5a1.500 1.500 0 01-1.500-1.500v-11A1.500 1.500 0 015 5zM10 9v6l5-3z', file: 'M6.500 3.500h7.500l4.500 4.500v10.500a2 2 0 01-2 2h-10a2 2 0 01-2-2v-13a2 2 0 012-2zM14 3.500V8h4.500', check1: 'M6.500 4.500h11a2 2 0 012 2v11a2 2 0 01-2 2h-11a2 2 0 01-2-2v-11a2 2 0 012-2zM8.500 12l2.500 2.500 4.500-5', cover: 'M5.500 4.500h13a2 2 0 012 2v11a2 2 0 01-2 2h-13a2 2 0 01-2-2v-11a2 2 0 012-2zM3.500 12.500h17M7 16h6', shuffle: 'M4 7h3c5 0 5 10 10 10h3M4 17h3c1.500 0 2.500-.8 3.300-2M20 7h-3c-1.500 0-2.500.8-3.300 2M17.500 4.500L20 7l-2.500 2.500M17.500 14.500L20 17l-2.500 2.500',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.200a2.800 2.800 0 100 5.600 2.800 2.800 0 000-5.600z', expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
};
export function icon(name, size = 22) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'more' || name === 'drag' ? 2.6 : 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', P[name] || P.note); s.append(p);
  return s;
}
export const btn = (ic, label, onclick, cls = '') => h('button.ib' + cls, { type: 'button', title: label, 'aria-label': label, onclick }, icon(ic));

/* ---------- floating surfaces ---------- */
export const layer = () => $('#layer');
let openPop = null;
/** While something is open, Android's Back closes it before anything else. Returns the function that ends that.
 *  shortcut: without CloseWatcher (Safari, old Firefox) Back only closes menus and sheets, through the history in main.js, upgrade if someone uses those on Android. */
export function onBack(close) { if (!window.CloseWatcher) return () => {}; const w = new CloseWatcher(); w.onclose = close; return () => w.destroy(); }
/** Closes the topmost menu or sheet. False when nothing is open. */
export function closeTop() { const f = openPop || stack.at(-1); f?.(); return !!f; }
export function closePop() { openPop?.(); }
/** Anchored popover. Grows from its trigger. */
export function popover(anchor, content, { cls = '', onclose } = {}) {
  closePop();
  const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y, width: 0, height: 0 };
  const el = h('div.pop' + cls, { role: 'dialog', tabIndex: -1 }, content);
  const shade = h('div.popshade', { onpointerdown: e => { e.preventDefault(); close(); } });
  layer().append(shade, el);
  const place = () => {
    const w = el.offsetWidth, ht = el.offsetHeight, m = 8;
    const left = clamp(r.left + r.width / 2 - w / 2, m, innerWidth - w - m);
    const below = r.bottom + 6 + ht < innerHeight - m || r.top - ht - 6 < m;
    const top = below ? clamp(r.bottom + 6, m, Math.max(m, innerHeight - ht - m)) : r.top - ht - 6;
    el.style.left = left + 'px'; el.style.top = top + 'px';
    el.style.transformOrigin = `${clamp(r.left + r.width / 2 - left, 0, w)}px ${below ? 0 : ht}px`;
  };
  place(); requestAnimationFrame(() => el.classList.add('in'));
  const back = document.activeElement;
  function close() {
    if (openPop !== close) return;
    openPop = null; unback(); shade.remove(); el.classList.remove('in'); el.classList.add('out');
    setTimeout(() => el.remove(), 170); onclose?.();
    if (el.contains(document.activeElement)) back?.focus?.({ preventScroll: true });
  }
  openPop = close; const unback = onBack(close);
  return { el, close, place };
}
/** items: {label, icon, act, danger, checked, sub, disabled} | '-' | {title} */
export function menu(anchor, items, opt) {
  let p;
  const build = its => h('div.menu', { role: 'menu' }, its.filter(Boolean).map(i => i === '-' ? h('hr') : i.title ? h('div.mtitle', {}, i.title) :
    h('button' + (i.danger ? '.danger' : ''), { type: 'button', role: 'menuitem', disabled: i.disabled, onclick: () => {
      if (i.sub) { p.el.replaceChildren(build([{ label: i.label, icon: 'back', act: null, sub: its, isBack: true }, '-', ...i.sub])); p.place(); return; }
      p.close(); i.act?.();
    } }, h('span.mk', {}, i.checked ? icon('check', 17) : ''), h('span.ml', {}, i.label, i.note ? h('small', {}, i.note) : ''), i.dot ? h('i.dot', { style: { background: i.dot } }) : i.icon ? icon(i.icon, 19) : i.sub ? icon('fwd', 15) : '')));
  p = popover(anchor, build(items), opt);
  p.el.addEventListener('keydown', e => {
    const b = $$('button:not(:disabled)', p.el), n = b.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { b[(n + 1) % b.length]?.focus(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { b[(n - 1 + b.length) % b.length]?.focus(); e.preventDefault(); }
  });
  return p;
}
/** Bottom sheet on phones, centred card on larger screens. Drag the grabber down to dismiss. */
export function sheet({ title, body, right, left, cls = '', onclose, wide }) {
  closePop(); if (toastEl && !toastEl.querySelector('button')) toastEl.remove();
  const back = document.activeElement;
  const card = h('div.sheet' + cls + (wide ? '.wide' : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabIndex: -1 },
    h('div.grab', {}, h('i')),
    h('header', {}, h('div.sl', {}, left || h('button.tx', { type: 'button', onclick: () => close() }, 'Close')), h('h2', {}, title), h('div.sr', {}, right || '')),
    h('div.sbody', {}, body));
  const shade = h('div.shade', { onclick: e => e.target === shade && close() }, card);
  layer().append(shade); requestAnimationFrame(() => { shade.classList.add('in'); card.focus({ preventScroll: true }); });
  let done = false;
  function close() { if (done) return; done = true; unback(); stack.splice(stack.indexOf(close), 1); shade.classList.remove('in'); card.style.transform = ''; setTimeout(() => shade.remove(), 310); onclose?.(); back?.focus?.({ preventScroll: true }); }
  stack.push(close); const unback = onBack(close);
  const g = $('.grab', card); let y0 = null, dy = 0, t0 = 0;
  const drag = [g, $('header', card)];
  drag.forEach(d => {
    d.addEventListener('pointerdown', e => { if (e.target.closest('button') || !phone()) return; y0 = e.clientY; dy = 0; t0 = e.timeStamp; d.setPointerCapture(e.pointerId); card.style.transition = 'none'; });
    d.addEventListener('pointermove', e => { if (y0 == null) return; dy = e.clientY - y0; card.style.transform = `translateY(${dy > 0 ? dy : dy / 6}px)`; });
    const up = e => { if (y0 == null) return; y0 = null; card.style.transition = ''; if (dy > 140 || (dy > 24 && dy / (e.timeStamp - t0) > 0.5)) close(); else card.style.transform = ''; };
    d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
  });
  return { el: card, body: $('.sbody', card), close };
}
const stack = [];
addEventListener('keydown', e => { if (e.key === 'Escape' && closeTop()) { e.preventDefault(); e.stopImmediatePropagation(); /* or the browser closes the next one too */ } }, true);
export const sheetOpen = () => stack.length > 0;

/** Alert-style dialog. fields: [{id, label, value, type, placeholder}]. Resolves to values, or null if cancelled. */
export function dialog({ title, text, fields = [], ok = 'OK', cancel = 'Cancel', danger }) {
  closePop();
  return new Promise(res => {
    const inputs = fields.map(f => h('input', { id: 'dlg-' + f.id, type: f.type || 'text', value: f.value || '', placeholder: f.placeholder || f.label, 'aria-label': f.label, autocomplete: f.type === 'password' ? 'off' : 'on', inputMode: f.inputMode }));
    const form = h('form.alert', { role: 'alertdialog', 'aria-label': title, onsubmit: e => { e.preventDefault(); end(Object.fromEntries(fields.map((f, i) => [f.id, inputs[i].value]))); } },
      h('div.atxt', {}, h('h2', {}, title), text && h('p', {}, text), inputs),
      h('div.abtn', {}, cancel && h('button', { type: 'button', onclick: () => end(null) }, cancel), h('button.prime' + (danger ? '.danger' : ''), { type: 'submit' }, ok)));
    const shade = h('div.shade.al', {}, form); layer().append(shade);
    requestAnimationFrame(() => { shade.classList.add('in'); (inputs[0] || $('button.prime', form)).focus(); inputs[0]?.select?.(); });
    const esc = () => end(null), unback = onBack(esc); stack.push(esc);
    function end(v) { const i = stack.indexOf(esc); if (i < 0) return; unback(); stack.splice(i, 1); shade.classList.remove('in'); setTimeout(() => shade.remove(), 200); res(v); }
  });
}
let toastEl;
export function toast(msg, { action, act, ms = 3200 } = {}) {
  toastEl?.remove();
  const t = toastEl = h('div.toast', { role: 'status' }, h('span', {}, msg), action && h('button', { type: 'button', onclick: () => { t.remove(); act(); } }, action));
  layer().append(t); requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, action ? 6000 : ms);
  return t;
}
export function pick(accept, { multiple = false, capture } = {}) {
  return new Promise(res => { const i = h('input', { type: 'file', accept, multiple, capture, style: { display: 'none' } }); i.onchange = () => { res([...i.files]); i.remove(); }; i.oncancel = () => { res([]); i.remove(); }; document.body.append(i); i.click(); });
}
const scripts = {};
export const loadScript = src => scripts[src] ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete scripts[src]; no(new Error('Could not load ' + src)); }; document.head.append(s); });
export const loadCss = href => $(`link[href="${href}"]`) || document.head.append(h('link', { rel: 'stylesheet', href }));

export function ago(ts) {
  const d = new Date(ts), n = new Date(), day = new Date(n.getFullYear(), n.getMonth(), n.getDate());
  if (d >= day) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d >= day - 864e5) return 'Yesterday';
  if (d >= day - 6 * 864e5) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' });
}
export const dark = () => getComputedStyle(document.documentElement).colorScheme === 'dark' || (getComputedStyle(document.documentElement).colorScheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
export const blobToB64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(b); });
export const b64ToBytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const bytesToB64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

/** Drags blocks, rows and cards with mouse, pen or finger. A finger holds still for a moment first, so a swipe still scrolls.
 *  pick(e) returns what is dragged or null, over(x, y, item) shows where it would land, drop(item) puts it there. */
export function draggable(root, { pick, over, drop, end, ghost = x => x }) {
  root.addEventListener('pointerdown', e => {
    if (e.button || e.isPrimary === false) return; const item = pick(e); if (!item) return;
    const touch = e.pointerType === 'touch', x0 = e.clientX, y0 = e.clientY; let on = false, g = null, dx, dy, x = x0, y = y0, raf = 0, moved = false;
    const begin = () => { on = true; const el = ghost(item), r = el.getBoundingClientRect(); dx = x0 - r.left; dy = y0 - r.top; g = h('div.ghost', { style: { width: r.width + 'px' } }, el.cloneNode(true)); layer().append(g); item.classList?.add('dragging'); document.body.classList.add('grabbing'); if (touch) navigator.vibrate?.(8); place(); tick(); };
    const place = () => { g.style.transform = `translate(${x - dx}px,${y - dy}px)`; };
    const tick = () => { raf = requestAnimationFrame(tick); let s = document.elementFromPoint(x, y); while (s && !(s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; if (!s) return; const r = s.getBoundingClientRect(), v = y < r.top + 60 ? y - r.top - 60 : y > r.bottom - 60 ? y - r.bottom + 60 : 0; if (v) { s.scrollTop += v / 5; over(x, y, item); } };
    const hold = touch ? setTimeout(begin, 280) : 0;
    const move = v => { if (v.pointerId !== e.pointerId) return; x = v.clientX; y = v.clientY; if (!on) { if (Math.hypot(x - x0, y - y0) < 5) return; if (touch) return stop(); begin(); } moved = true; place(); over(x, y, item); };
    const block = v => { if (on) v.preventDefault(); }; const up = v => { if (v.pointerId !== e.pointerId) return; const did = on && moved && v.type === 'pointerup'; stop(); if (did) { const eat = c => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', eat, true); setTimeout(() => removeEventListener('click', eat, true)); drop(item); } };
    const stop = () => { clearTimeout(hold); cancelAnimationFrame(raf); g?.remove(); item.classList?.remove('dragging'); document.body.classList.remove('grabbing'); removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true); root.removeEventListener('touchmove', block); end?.(); };
    addEventListener('pointermove', move, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true); root.addEventListener('touchmove', block, { passive: false });
  });
}
