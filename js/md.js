// Markdown in and out, safe HTML, and turning stored note markup into live elements.
import { h, $$ } from './util.js';
import { loadKatex, tex } from './maths.js';
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mx = (t, block) => `<span class="mx${block ? ' big' : ''}" data-tex="${esc(t.trim())}"></span>`;
function inline(s) {
  const keep = []; const hold = x => `\u0001${keep.push(x) - 1}\u0001`;
  s = s.replace(/`([^`]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`)).replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => hold(mx(t, 1))).replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => hold(mx(t, 1))).replace(/\\\((.+?)\\\)/g, (_, t) => hold(mx(t))).replace(/(?<![\\$\w])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g, (_, t) => hold(mx(t)));
  s = esc(s).replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\[([^\]]+)\]\((#n[a-z2-9]{11})\)/g, '<a class="nl" href="$2">$1</a>').replace(/\*\*(.+?)\*\*|__(.+?)__/g, '<b>$1$2</b>').replace(/(?<![\w*])\*(?!\s)(.+?)\*(?!\w)|(?<!\w)_(?!\s)(.+?)_(?!\w)/g, '<i>$1$2</i>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/==(.+?)==/g, '<mark>$1</mark>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => keep[i]);
}
const CALL = { note: ['📝', 'blue'], info: ['ℹ️', 'blue'], tip: ['💡', 'green'], hint: ['💡', 'green'], important: ['📌', 'purple'], warning: ['⚠️', 'orange'], caution: ['⚠️', 'red'], danger: ['⚠️', 'red'], bug: ['🐛', 'red'], example: ['✏️', 'purple'], quote: ['💬', 'grey'], question: ['❓', 'yellow'], success: ['✅', 'green'], abstract: ['📋', 'blue'], summary: ['📋', 'blue'], todo: ['☑️', 'blue'] };
export function mdToHtml(md) {
  const L = String(md).replace(/\r/g, '').split('\n'), out = []; let i = 0, para = [];
  const flush = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  while (i < L.length) {
    const l = L[i]; let m;
    if (/^```/.test(l)) { flush(); const g = l.slice(3).trim().toLowerCase().replace(/[^\w+#]/g, ''), b = []; while (++i < L.length && !/^\s*```/.test(L[i])) b.push(L[i]); out.push(`<pre${g ? ` data-l="${{ js: 'javascript', ts: 'typescript', py: 'python', cpp: 'c++', sh: 'bash', shell: 'bash', plaintext: 'plain', text: 'plain' }[g] || g}"` : ''}>${esc(b.join('\n'))}</pre>`); i++; continue; }
    if (/^\s*(\$\$|\\\[)/.test(l)) { flush(); let b = l.trim(), end = /^\s*\$\$/.test(l) ? '$$' : '\\]'; while (!(b.length > 3 && b.endsWith(end)) && i + 1 < L.length) b += '\n' + L[++i].trimEnd(); out.push(`<p>${inline(b)}</p>`); i++; continue; }
    if (m = l.match(/^\s*<(aside|details)>\s*(?:<summary>(.*?)<\/summary>)?\s*$/)) { flush(); const b = [], T = m[1]; let sum = m[2], d = 1; while (++i < L.length) { if (L[i].trim() === `</${T}>` && !--d) break; if (L[i].trim().startsWith(`<${T}>`)) d++; const s = sum == null && T === 'details' && L[i].match(/^\s*<summary>(.*?)<\/summary>\s*$/); if (s) sum = s[1]; else b.push(L[i]); } i++; const t = b.join('\n').trim(); if (T === 'details') out.push(`<div class="tgl" data-shut="true"><p>${inline(sum || '') || '<br>'}</p>${mdToHtml(t)}</div>`); else { const e = t.match(/^(\p{Extended_Pictographic}[\u200d\ufe0f\p{Extended_Pictographic}\p{Emoji_Modifier}]*)\s*/u); out.push(`<div class="co" data-i="${e ? e[1] : '💡'}" data-c="grey">${mdToHtml(e ? t.slice(e[0].length) : t) || '<p><br></p>'}</div>`); } continue; }
    if (m = l.match(/^(#{1,6})\s+(.*)/)) { flush(); const n = Math.min(3, m[1].length); out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push('<hr>'); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(L[i + 1] || '')) { flush(); const row = s => s.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim()); const hd = row(l); i += 2; const rows = []; while (i < L.length && /\|/.test(L[i])) rows.push(row(L[i++])); out.push(`<table><tbody><tr>${hd.map(c => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map(r => `<tr>${hd.map((_, k) => `<td>${inline(r[k] || '') || '<br>'}</td>`).join('')}</tr>`).join('')}</tbody></table>`); continue; }
    if (/^\s*>\s?/.test(l)) { flush(); const b = []; while (i < L.length && /^\s*>\s?/.test(L[i])) b.push(L[i++].replace(/^\s*>\s?/, '')); const q = b[0].match(/^\[!([\w-]+)\][+-]?\s*(.*)/); if (q) { const [e, c] = CALL[q[1].toLowerCase()] || ['💡', 'grey']; out.push(`<div class="co" data-i="${e}" data-c="${c}">${mdToHtml((q[2] ? `**${q[2]}**\n\n` : '') + b.slice(1).join('\n')) || '<p><br></p>'}</div>`); continue; } out.push(`<blockquote>${mdToHtml(b.join('\n'))}</blockquote>`); continue; }
    if (/^\s*([-*+•]|\d+[.)])\s+/.test(l)) {
      flush(); const items = []; while (i < L.length && (m = L[i].match(/^(\s*)([-*+•]|\d+[.)])\s+(.*)/) || (items.length && /^\s{2,}\S/.test(L[i]) && ['+', 0, '', L[i].trim()]))) { if (m[0] === '+') items.at(-1).t += '\n' + m[3]; else items.push({ d: Math.floor(m[1].replace(/\t/g, '  ').length / 2), o: /\d/.test(m[2]), n: parseInt(m[2]), t: m[3] }); i++; }
      const kind = x => x.o ? 'o' : /^\[[ xX]\]\s/.test(x.t) ? 'c' : 'u', head = x => x.o ? (x.n > 1 ? `<ol start="${x.n}">` : '<ol>') : kind(x) === 'c' ? '<ul class="ck">' : '<ul>', shut = q => q === 'o' ? '</ol>' : '</ul>'; const build = (k, d) => { let q = kind(items[k]), s = head(items[k]); while (k < items.length && items[k].d >= d) { if (items[k].d > d) { const [sub, n] = build(k, items[k].d); s = s.replace(/<\/li>$/, '') + sub + '</li>'; k = n; continue; } if (kind(items[k]) !== q) { s += shut(q) + head(items[k]); q = kind(items[k]); } const c = items[k].t.match(/^\[([ xX])\]\s+([\s\S]*)/); s += `<li${c && c[1] !== ' ' ? ' class="done"' : ''}>${(c ? c[2] : items[k].t).split('\n').map(inline).join('<br>')}</li>`; k++; } return [s + shut(q), k]; };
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
  $$('*', d).forEach(e => { const s = e.style, b = /^(bold|[6-9]00)$/.test(s.fontWeight), it = s.fontStyle === 'italic'; e.removeAttribute('style'); if (!/^(mx( big)?|ck|done|nl( pg)?|ans|dt|cm|co|tgl|cols?)$/.test(e.className.trim())) e.removeAttribute('class'); e.removeAttribute('color'); if (/^(FONT|SPAN)$/.test(e.tagName) && !e.className) { const w = b ? h('b') : it ? h('i') : null; if (w) { w.append(...e.childNodes); e.replaceWith(w); } else e.replaceWith(...e.childNodes); } });
  $$('h4,h5,h6', d).forEach(e => { const n = h('h3'); n.append(...e.childNodes); e.replaceWith(n); }); $$('img', d).forEach(e => { if (!e.src.startsWith('data:')) e.remove(); });
  $$('figure', d).forEach(e => { if (Object.keys(e.dataset).some(k => /^(f|sk|g|db|n|u|toc)$/.test(k))) e.replaceChildren(); else e.replaceWith(...e.childNodes); });
  $$('article,section,main,div', d).reverse().forEach(e => { if (/^(co|tgl|cols?)$/.test(e.className)) return; if (!e.querySelector('p,div,ul,ol,table,h1,h2,h3,pre,blockquote')) { const p = h('p'); p.append(...e.childNodes); e.replaceWith(p); } else e.replaceWith(...e.childNodes); });
  return d.innerHTML;
}
export function hydrateMaths(root) { const L = $$('.mx', root).filter(e => !e.firstChild); if (!L.length) return; L.forEach(e => { e.contentEditable = 'false'; e.textContent = e.dataset.tex; }); loadKatex().then(() => L.forEach(e => tex(e, e.dataset.tex, e.classList.contains('big')))); }
export function rich(md, cls = '') { const d = h('div.rich' + cls); d.innerHTML = clean(mdToHtml(md)); hydrateMaths(d); return d; }
export function htmlToMd(root, name = () => 'image') {
  const kids = n => [...n.childNodes].map(c => conv(c)).join('');
  const conv = (n, depth = 0) => {
    if (n.nodeType === 3) return n.data.replace(/\u00a0/g, ' ').replace(/\u200b/g, ''); if (n.nodeType !== 1) return ''; const t = n.tagName, c = n.classList;
    if (c.contains('mx')) return c.contains('big') ? `$$${n.dataset.tex}$$` : `$${n.dataset.tex}$`; if (c.contains('ans')) return n.dataset.v || n.textContent; if (c.contains('nl') || c.contains('dt')) return plain(n); if (c.contains('ftools')) return '';
    if (c.contains('tgl')) { const [a, ...r] = n.children; return `<details><summary>${a ? conv(a).replace(/^#+ /, '').trim() : ''}</summary>\n\n${r.map(x => conv(x)).join('').trim()}\n\n</details>\n\n`; } if (c.contains('co')) return `<aside>\n${n.dataset.i || ''} ${kids(n).trim()}\n</aside>\n\n`; if (n.dataset?.u) return `[${n.dataset.name || n.dataset.u}](${n.dataset.u})\n\n`; if (t === 'FIGURE' && (n.dataset.db || n.dataset.n || n.dataset.toc)) return '';
    if (n.dataset?.f) return `![${name(n.dataset.f)}](${name(n.dataset.f)})\n\n`; if (n.dataset?.g || n.dataset?.sk) return n.dataset.sk ? '[Drawing]\n\n' : '[Graph]\n\n';
    switch (t) {
      case 'H1': return `# ${kids(n)}\n\n`; case 'H2': return `## ${kids(n)}\n\n`; case 'H3': return `### ${kids(n)}\n\n`; case 'BR': return '\n'; case 'HR': return '---\n\n'; case 'B': case 'STRONG': return `**${kids(n)}**`; case 'I': case 'EM': return `*${kids(n)}*`; case 'S': case 'STRIKE': case 'DEL': return `~~${kids(n)}~~`; case 'MARK': return `==${kids(n)}==`; case 'CODE': return '`' + n.textContent + '`'; case 'A': return n.href.startsWith('http') ? `[${kids(n)}](${n.href})` : kids(n);
      case 'PRE': return '```' + (n.dataset.l && n.dataset.l !== 'plain' ? n.dataset.l : '') + '\n' + n.innerText + '\n```\n\n'; case 'BLOCKQUOTE': return kids(n).trim().split('\n').map(l => '> ' + l).join('\n') + '\n\n';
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
  if (/\b(fi|emo)\b/.test(n.className)) return ''; if (n.classList.contains('mx')) return untex(n.dataset.tex || ''); if (n.classList.contains('ans')) return n.dataset.v || '';
  const t = [...n.childNodes].map(plain).join(''); return /^(P|H[1-6]|LI|PRE|BLOCKQUOTE|DIV|TR|UL|OL)$/.test(n.tagName) ? t + '\n' : /^T[DH]$/.test(n.tagName) ? t + ' ' : t;
}
