// Markdown in and out, safe HTML, and turning stored note markup into live elements.
import { h, $$ } from './util.js';
import { loadKatex, tex } from './maths.js';
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mx = (t, block) => `<span class="mx${block ? ' big' : ''}" data-tex="${esc(t.trim())}"></span>`;
function inline(s) {
  const keep = []; const hold = x => `\u0001${keep.push(x) - 1}\u0001`;
  s = s.replace(/`([^`]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`)).replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => hold(mx(t, 1))).replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => hold(mx(t, 1))).replace(/\\\((.+?)\\\)/g, (_, t) => hold(mx(t))).replace(/(?<![\\$\w])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g, (_, t) => hold(mx(t)));
  s = esc(s).replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\*\*(.+?)\*\*|__(.+?)__/g, '<b>$1$2</b>').replace(/(?<![\w*])\*(?!\s)(.+?)\*(?!\w)|(?<!\w)_(?!\s)(.+?)_(?!\w)/g, '<i>$1$2</i>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/==(.+?)==/g, '<mark>$1</mark>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => keep[i]);
}
export function mdToHtml(md) {
  const L = String(md).replace(/\r/g, '').split('\n'), out = []; let i = 0, para = [];
  const flush = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  while (i < L.length) {
    const l = L[i]; let m;
    if (/^```/.test(l)) { flush(); const b = []; while (++i < L.length && !/^```/.test(L[i])) b.push(L[i]); out.push(`<pre>${esc(b.join('\n'))}</pre>`); i++; continue; }
    if (/^\s*(\$\$|\\\[)/.test(l)) { flush(); let b = l.trim(), end = /^\s*\$\$/.test(l) ? '$$' : '\\]'; while (!(b.length > 3 && b.endsWith(end)) && i + 1 < L.length) b += '\n' + L[++i].trimEnd(); out.push(`<p>${inline(b)}</p>`); i++; continue; }
    if (m = l.match(/^(#{1,6})\s+(.*)/)) { flush(); const n = Math.min(3, m[1].length); out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push('<hr>'); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(L[i + 1] || '')) { flush(); const row = s => s.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim()); const hd = row(l); i += 2; const rows = []; while (i < L.length && /\|/.test(L[i])) rows.push(row(L[i++])); out.push(`<table><tbody><tr>${hd.map(c => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map(r => `<tr>${hd.map((_, k) => `<td>${inline(r[k] || '') || '<br>'}</td>`).join('')}</tr>`).join('')}</tbody></table>`); continue; }
    if (/^\s*>\s?/.test(l)) { flush(); const b = []; while (i < L.length && /^\s*>\s?/.test(L[i])) b.push(L[i++].replace(/^\s*>\s?/, '')); out.push(`<blockquote>${mdToHtml(b.join('\n'))}</blockquote>`); continue; }
    if (/^\s*([-*+•]|\d+[.)])\s+/.test(l)) {
      flush(); const items = []; while (i < L.length && (m = L[i].match(/^(\s*)([-*+•]|\d+[.)])\s+(.*)/) || (items.length && /^\s{2,}\S/.test(L[i]) && ['+', 0, '', L[i].trim()]))) { if (m[0] === '+') items.at(-1).t += '\n' + m[3]; else items.push({ d: Math.floor(m[1].replace(/\t/g, '  ').length / 2), o: /\d/.test(m[2]), n: parseInt(m[2]), t: m[3] }); i++; }
      const build = (k, d) => { let s = '', o = items[k].o, ck = /^\[[ xX]\]\s/.test(items[k].t); s += o ? (items[k].n > 1 ? `<ol start="${items[k].n}">` : '<ol>') : ck ? '<ul class="ck">' : '<ul>'; while (k < items.length && items[k].d >= d) { if (items[k].d > d) { const [sub, n] = build(k, items[k].d); s = s.replace(/<\/li>$/, '') + sub + '</li>'; k = n; continue; } const c = items[k].t.match(/^\[([ xX])\]\s+([\s\S]*)/); s += `<li${c && c[1] !== ' ' ? ' class="done"' : ''}>${(c ? c[2] : items[k].t).split('\n').map(inline).join('<br>')}</li>`; k++; } return [s + (o ? '</ol>' : '</ul>'), k]; };
      let k = 0; while (k < items.length) { const [s, n] = build(k, items[k].d); out.push(s); k = n; } continue;
    }
    if (!l.trim()) { flush(); i++; continue; }
    para.push(l); i++;
  }
  flush(); return out.join('');
}
const PURE = { FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'video', 'audio', 'svg', 'math', 'script'], FORBID_ATTR: ['id', 'bgcolor'], ADD_ATTR: ['start'], ADD_URI_SAFE_ATTR: ['start'], ALLOWED_URI_REGEXP: /^(https?:|mailto:|tel:|#)/i };
export const clean = html => window.DOMPurify.sanitize(html, PURE);
/** Clean outside HTML (paste, Word, web) down to this app's own styles. */
export function adopt(html) {
  const d = new DOMParser().parseFromString(clean(html), 'text/html').body;
  $$('*', d).forEach(e => { const s = e.style, b = /^(bold|[6-9]00)$/.test(s.fontWeight), it = s.fontStyle === 'italic'; e.removeAttribute('style'); if (!/mx|ck|done|nl|ans/.test(e.className)) e.removeAttribute('class'); e.removeAttribute('color'); if (/^(FONT|SPAN)$/.test(e.tagName) && !e.className) { const w = b ? h('b') : it ? h('i') : null; if (w) { w.append(...e.childNodes); e.replaceWith(w); } else e.replaceWith(...e.childNodes); } });
  $$('h4,h5,h6', d).forEach(e => { const n = h('h3'); n.append(...e.childNodes); e.replaceWith(n); }); $$('img', d).forEach(e => { if (!e.src.startsWith('data:')) e.remove(); });
  $$('article,section,main,div', d).reverse().forEach(e => { if (!e.querySelector('p,div,ul,ol,table,h1,h2,h3,pre,blockquote')) { const p = h('p'); p.append(...e.childNodes); e.replaceWith(p); } else e.replaceWith(...e.childNodes); });
  return d.innerHTML;
}
export function hydrateMaths(root) { const L = $$('.mx', root).filter(e => !e.firstChild); if (!L.length) return; L.forEach(e => { e.contentEditable = 'false'; e.textContent = e.dataset.tex; }); loadKatex().then(() => L.forEach(e => tex(e, e.dataset.tex, e.classList.contains('big')))); }
export function rich(md, cls = '') { const d = h('div.rich' + cls); d.innerHTML = clean(mdToHtml(md)); hydrateMaths(d); return d; }
export function htmlToMd(root, name = () => 'image') {
  const kids = n => [...n.childNodes].map(c => conv(c)).join('');
  const conv = (n, depth = 0) => {
    if (n.nodeType === 3) return n.data.replace(/\u00a0/g, ' ').replace(/\u200b/g, ''); if (n.nodeType !== 1) return ''; const t = n.tagName, c = n.classList;
    if (c.contains('mx')) return c.contains('big') ? `$$${n.dataset.tex}$$` : `$${n.dataset.tex}$`; if (c.contains('ans')) return n.dataset.v || n.textContent;
    if (n.dataset?.f) return `![${name(n.dataset.f)}](${name(n.dataset.f)})\n\n`; if (n.dataset?.g || n.dataset?.sk) return n.dataset.sk ? '[Drawing]\n\n' : '[Graph]\n\n';
    switch (t) {
      case 'H1': return `# ${kids(n)}\n\n`; case 'H2': return `## ${kids(n)}\n\n`; case 'H3': return `### ${kids(n)}\n\n`; case 'BR': return '\n'; case 'HR': return '---\n\n'; case 'B': case 'STRONG': return `**${kids(n)}**`; case 'I': case 'EM': return `*${kids(n)}*`; case 'S': case 'STRIKE': case 'DEL': return `~~${kids(n)}~~`; case 'MARK': return `==${kids(n)}==`; case 'CODE': return '`' + n.textContent + '`'; case 'A': return n.href.startsWith('http') ? `[${kids(n)}](${n.href})` : kids(n);
      case 'PRE': return '```\n' + n.innerText + '\n```\n\n'; case 'BLOCKQUOTE': return kids(n).trim().split('\n').map(l => '> ' + l).join('\n') + '\n\n';
      case 'UL': case 'OL': return [...n.children].map((li, i) => /^(UL|OL)$/.test(li.tagName) ? conv(li, depth + 1) : '  '.repeat(depth) + (t === 'OL' ? `${i + 1}. ` : c.contains('ck') ? (li.classList.contains('done') ? '- [x] ' : '- [ ] ') : '- ') + [...li.childNodes].map(x => /^(UL|OL)$/.test(x.tagName) ? '\n' + conv(x, depth + 1).trimEnd() : conv(x)).join('').trim()).join('\n') + (depth ? '\n' : '\n\n');
      case 'TABLE': { const R = $$('tr', n).map(r => '| ' + [...r.children].map(x => kids(x).trim().replace(/\n/g, ' ').replace(/\|/g, '\\|')).join(' | ') + ' |'); if (R.length) R.splice(1, 0, '|' + ' --- |'.repeat(n.rows[0].cells.length)); return R.join('\n') + '\n\n'; }
      case 'P': case 'DIV': return kids(n).trimEnd() + '\n\n'; default: return kids(n);
    }
  };
  return kids(root).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
const untex = t => t.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2').replace(/\\(left|right|,|;|!|quad)/g, '').replace(/\\([a-zA-Z]+)/g, '$1').replace(/[{}]/g, '');
/** Plain reading of a note, for titles, previews and search. */
export function plain(n) {
  if (n.nodeType === 3) return n.data.replace(/\u200b/g, '').replace(/\u00a0/g, ' '); if (n.nodeType !== 1 || n.tagName === 'FIGURE') return ''; if (n.tagName === 'BR') return '\n';
  if (n.classList.contains('mx')) return untex(n.dataset.tex || ''); if (n.classList.contains('ans')) return n.dataset.v || '';
  const t = [...n.childNodes].map(plain).join(''); return /^(P|H[1-6]|LI|PRE|BLOCKQUOTE|DIV|TR|UL|OL)$/.test(n.tagName) ? t + '\n' : /^T[DH]$/.test(n.tagName) ? t + ' ' : t;
}
