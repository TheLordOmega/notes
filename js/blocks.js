// Structure edits for contenteditable text. The browser's own formatBlock and list commands nest lists in
// paragraphs, merge neighbouring lists of different kinds and leave inline font styles behind, so these do it directly.
import { h, $$ } from './util.js';

const BLOCK = 'li,p,h1,h2,h3,blockquote,pre,td,th,div', LIST = /^(UL|OL)$/, NESTED = /^(P|H[1-6]|UL|OL|TABLE|FIGURE|PRE|BLOCKQUOTE|HR|DIV)$/;
export const blockOf = n => { n = n?.nodeType === 3 ? n.parentNode : n; return n?.closest?.(BLOCK); };
const listOf = kind => kind === 'ol' ? h('ol') : h('ul' + (kind === 'ck' ? '.ck' : ''));
const kindOf = l => l.tagName === 'OL' ? 'ol' : l.classList.contains('ck') ? 'ck' : 'ul';
const own = li => [...li.childNodes].filter(c => !LIST.test(c.tagName));
const filled = b => { if (!b.textContent && !b.querySelector('br,.mx,.ans')) b.prepend(h('br')); return b; };

/** Run an edit that moves text nodes around, and put the selection back on the same characters. */
function keeping(root, f) {
  const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0) : null, a = r && [r.startContainer, r.startOffset, r.endContainer, r.endOffset], map = new Map(); f(map);
  if (!a) return; const at = (n, o) => { n = map.get(n) || n; if (!root.contains(n)) return [root, 0]; return [n, Math.min(o, n.nodeType === 3 ? n.length : n.childNodes.length)]; };
  const R = document.createRange(); R.setStart(...at(a[0], a[1])); R.setEnd(...at(a[2], a[3])); s.removeAllRanges(); s.addRange(R);
}
function picked(root) {
  const s = getSelection(); if (!s.rangeCount) return []; const r = s.getRangeAt(0);
  const L = r.collapsed ? [blockOf(r.startContainer)] : $$(BLOCK, root).filter(b => b.tagName === 'LI' ? own(b).some(c => r.intersectsNode(c)) : r.intersectsNode(b) && !b.querySelector(BLOCK));
  return L.filter(b => b && root.contains(b) && !b.closest('figure')).map(b => { if (b !== root && !/^(TD|TH|DIV)$/.test(b.tagName)) return b; const p = h('p'); p.append(...b.childNodes); b.append(filled(p)); return p; });
}
/** Take one item out of its list as a plain block, leaving the items around it as lists. */
function lift(li, tag, map) {
  const list = li.parentNode, b = h(tag), rest = list.cloneNode(false), sub = [...li.childNodes].filter(c => LIST.test(c.tagName)); b.append(...own(li)); filled(b);
  while (li.nextSibling) rest.append(li.nextSibling); li.remove(); map.set(li, b);
  if (list.parentNode.tagName === 'LI' || LIST.test(list.parentNode.tagName)) { const top = topList(list); top.after(b, ...sub, ...(rest.firstChild ? [rest] : [])); } else list.after(b, ...sub, ...(rest.firstChild ? [rest] : []));
  let l = list; while (l && LIST.test(l.tagName) && !l.children.length) { const up = l.parentNode; l.remove(); l = up; } return b;
}
const topList = l => { while (l.parentNode.closest('ul,ol')) l = l.parentNode.closest('ul,ol'); return l; };
export function setBlock(root, tag) {
  keeping(root, map => { for (let b of picked(root)) {
    if (b.parentNode.tagName === 'BLOCKQUOTE') b.parentNode.replaceWith(...b.parentNode.childNodes);
    if (b.tagName === 'LI') { lift(b, tag, map); continue; } if (b.tagName.toLowerCase() === tag) continue;
    const n = h(tag); n.append(...b.childNodes); filled(n); map.set(b, n); b.replaceWith(n);
  } });
}
export const inList = (root, kind) => { const li = blockOf(getSelection().anchorNode)?.closest('li'); return !!li && root.contains(li) && kindOf(li.parentNode) === kind; };
export function setList(root, kind) {
  keeping(root, map => {
    const B = picked(root), off = B.length && B.every(b => b.tagName === 'LI' && kindOf(b.parentNode) === kind);
    for (const b of B) {
      if (off) { lift(b, 'p', map); continue; }
      if (b.tagName === 'LI') { const l = b.parentNode; if (kindOf(l) !== kind) { const n = listOf(kind); n.append(...l.childNodes); l.replaceWith(n); } continue; }
      if (b.parentNode.tagName === 'BLOCKQUOTE') b.parentNode.replaceWith(...b.parentNode.childNodes);
      const li = h('li'); li.append(...b.childNodes); filled(li); map.set(b, li); const p = b.previousElementSibling, n = b.nextElementSibling;
      if (p && LIST.test(p.tagName) && kindOf(p) === kind) { p.append(li); b.remove(); if (n && LIST.test(n.tagName) && kindOf(n) === kind) { p.append(...n.childNodes); n.remove(); } }
      else if (n && LIST.test(n.tagName) && kindOf(n) === kind) { n.prepend(li); b.remove(); } else { const l = listOf(kind); l.append(li); b.replaceWith(l); }
    }
  });
}
/** Insert clean HTML at the caret: phrases go inline, blocks split the paragraph they land in. */
export function insertAt(root, html) {
  const s = getSelection(), t = h('div'); t.innerHTML = html; if (!s.rangeCount || !root.contains(s.anchorNode)) return; let r = s.getRangeAt(0); r.deleteContents();
  const kids = [...t.childNodes].filter(n => n.nodeType !== 3 || n.data.trim() || t.childNodes.length === 1 || !t.querySelector('p,li')); if (!kids.length) return;
  const one = kids.length === 1 && kids[0].tagName === 'P' ? [...kids[0].childNodes] : kids, b = blockOf(r.startContainer); let last;
  if (!one.some(n => NESTED.test(n.tagName)) || !b || b === root) { const f = document.createDocumentFragment(); f.append(...one); last = f.lastChild; if (b?.childNodes.length === 1 && b.firstChild.tagName === 'BR') { b.firstChild.remove(); r = document.createRange(); r.setStart(b, 0); } r.insertNode(f); }
  else if (b.closest('td,th,pre') || b.tagName === 'LI' && !(kids.length === 1 && LIST.test(kids[0].tagName))) { const f = document.createDocumentFragment(); kids.forEach((k, i) => { if (i) f.append(h('br')); f.append(k.textContent); }); last = f.lastChild; r.insertNode(f); }
  else if (b.tagName === 'LI') { const L = [...kids[0].children]; b.after(...L); last = L.at(-1); if (!b.textContent.trim()) b.remove(); }
  else { const tail = document.createRange(); tail.selectNodeContents(b); tail.setStart(r.startContainer, r.startOffset); const f = tail.extractContents(), at = b.parentNode.tagName === 'BLOCKQUOTE' ? b.parentNode : b; at.after(...kids.map(k => { if (k.nodeType === 1 && NESTED.test(k.tagName)) return k; const p = h('p'); p.append(k); return p; })); last = at === b || at ? kids.at(-1) : null; last = last.parentNode === t ? at : last; if (f.textContent.trim()) { const p = h('p'); p.append(f); (last.closest ? last : last.parentNode).after(p); } if (!b.textContent.trim() && !b.querySelector('.mx')) b.remove(); }
  const R = document.createRange(); if (last.nodeType === 1 && /^(HR|FIGURE|TABLE)$/.test(last.tagName)) { if (!last.nextSibling) last.after(h('p', {}, h('br'))); R.setStart(last.nextSibling, 0); } else if (last.nodeType === 3) R.setStart(last, last.length); else if (NESTED.test(last.tagName) || last.tagName === 'LI') { R.selectNodeContents(last); R.collapse(false); } else { const z = document.createTextNode('\u200b'); last.after(z); R.setStart(z, 1); }
  R.collapse(true); s.removeAllRanges(); s.addRange(R);
}
/** Undo what browsers leave behind: loose text at the top level, lists inside paragraphs, inline font sizes. */
export function tidy(root) {
  const bad = $$('[style]', root).filter(e => !e.closest('figure,.mx,.ans') && /font-size|letter-spacing|line-height|font-family|white-space|caret-color/.test(e.getAttribute('style')));
  const loose = [...root.childNodes].filter(n => n.nodeType === 3 ? n.data.trim() : n.nodeType === 1 && !NESTED.test(n.tagName)), nest = $$('p>ul,p>ol,p>p,p>table,p>figure,h1>p,h2>p,h3>p', root);
  if (!bad.length && !loose.length && !nest.length && root.firstChild) return;
  keeping(root, map => {
    if (!root.firstChild) root.append(h('p', {}, h('br')));
    for (const e of bad) { ['font-size', 'letter-spacing', 'line-height', 'font-family', 'white-space', 'caret-color', 'font-optical-sizing'].forEach(k => e.style.removeProperty(k)); if (!e.getAttribute('style')) { e.removeAttribute('style'); if (e.tagName === 'SPAN' && !e.className) { map.set(e, e.parentNode); e.replaceWith(...e.childNodes); } } }
    for (const n of loose) { if (n.parentNode !== root) continue; const p = h('p'); n.before(p); let x = p.nextSibling; while (x && (x.nodeType === 3 || !NESTED.test(x.tagName))) { const y = x.nextSibling; p.append(x); x = y; } }
    for (const n of nest) { const p = n.parentNode; if (!p || !/^(P|H[123])$/.test(p.tagName)) continue; p.after(...[...p.childNodes].slice([...p.childNodes].indexOf(n))); if (!p.textContent && !p.querySelector('.mx')) p.remove(); }
  });
}
