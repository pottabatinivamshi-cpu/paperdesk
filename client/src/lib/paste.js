import { sanitize, textOnly } from './html.js';
import { uid } from './paper.js';

// Turns HTML copied from Word, Google Docs or a web page into PaperDesk blocks:
// headings, paragraphs (bold/italic/sub/sup kept), bulleted and numbered lists, tables and
// images (as figures; a "Fig. 2. ..." line right after an image becomes its caption, and a
// "TABLE I ..." line right before a table becomes its title). Empty lines are dropped.

const BLOCKY = /^(P|DIV|H[1-6]|UL|OL|TABLE|IMG|FIGURE|BLOCKQUOTE|PRE|SECTION|ARTICLE|HEADER|FOOTER|MAIN|LI|HR|CENTER)$/;
const HEADING = { H1: 'section', H2: 'subsection', H3: 'subsubsection', H4: 'subsubsection', H5: 'subsubsection', H6: 'subsubsection' };
// Numbering the paper adds itself: "I. ", "IV. ", "A. ", "1) ", "2.3 ".
const stripNumber = (t) => t.replace(/^\s*(?:[IVXLC]+\.|[A-Z]\.|\d+\)|\d+(?:\.\d+)*\.?)\s+(?=\S)/, '').trim();
const clean = (t) => t.replace(/\s+/g, ' ').trim();
// The paper's own numbering says the level: "IV." section, "B." subsection, "2)" sub-subsection.
const levelHint = (t) => (/^\s*[IVXLC]+\.\s/.test(t) ? 'section' : /^\s*[A-Z]\.\s/.test(t) ? 'subsection' : /^\s*\d+\)\s/.test(t) ? 'subsubsection' : null);
const LEVELS = ['section', 'subsection', 'subsubsection'];

function hasBlockChild(el) {
  for (const c of el.children) if (BLOCKY.test(c.nodeName) || hasBlockChild(c)) return true;
  return false;
}

// Word marks list paragraphs with mso-list and puts the bullet in a mso-list:Ignore span.
function wordListItem(el) {
  const style = el.getAttribute('style') || '';
  const cls = el.getAttribute('class') || '';
  if (!/mso-list/i.test(style) && !/MsoListParagraph/i.test(cls)) return null;
  let marker = '';
  el.querySelectorAll('span').forEach((s) => {
    if (/mso-list:\s*Ignore/i.test(s.getAttribute('style') || '')) { marker += s.textContent; s.remove(); }
  });
  return { ordered: /\d|^[a-z][.)]/i.test(marker.trim()), html: sanitize(el.innerHTML).trim() };
}

export function parsePaste(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('style, script, meta, title, link, o\\:p').forEach((n) => n.remove());
  const blocks = [];
  let list = null; // the list being built from Word list paragraphs
  const endList = () => { list = null; };
  const pushPara = (h) => {
    const html2 = sanitize(h).trim();
    if (!clean(textOnly(html2))) return;
    endList();
    blocks.push({ id: uid(), type: 'paragraph', html: html2 });
  };
  const pushImg = (img) => {
    const src = img.getAttribute('src') || '';
    if (!src || src.startsWith('file:')) return;
    endList();
    blocks.push({ id: uid(), type: 'figure', src, caption: '', width: 100, wide: false, _pending: true });
  };

  const visit = (el) => {
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 3) { if (n.nodeValue.trim()) pushPara(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.nodeName;
      if (HEADING[tag]) {
        const raw = clean(n.textContent);
        const t = stripNumber(raw);
        if (t) { endList(); blocks.push({ id: uid(), type: 'section', text: t, _level: Number(tag[1]), _hint: levelHint(raw) }); }
        n.querySelectorAll('img').forEach(pushImg);
      } else if (tag === 'UL' || tag === 'OL') {
        endList();
        const items = [...n.querySelectorAll('li')].map((li) => {
          const c = li.cloneNode(true);
          c.querySelectorAll('ul, ol').forEach((x) => x.remove());
          return sanitize(c.innerHTML).trim();
        }).filter((x) => clean(textOnly(x)));
        if (items.length) blocks.push({ id: uid(), type: 'list', ordered: tag === 'OL', items });
      } else if (tag === 'TABLE') {
        endList();
        const rows = [...n.querySelectorAll('tr')].map((tr) => [...tr.children].filter((c) => /^T[DH]$/.test(c.nodeName)).map((c) => sanitize(c.innerHTML).trim()));
        const width = Math.max(0, ...rows.map((r) => r.length));
        const full = rows.filter((r) => r.some((c) => clean(textOnly(c)))).map((r) => [...r, ...Array(width - r.length).fill('')]);
        if (full.length) {
          // A "TABLE I ..." line just before the table is its title.
          let caption = '';
          const prev = blocks[blocks.length - 1];
          const m = prev?.type === 'paragraph' && clean(textOnly(prev.html)).match(/^Table\s+([IVXLC]+|\d+)\s*[.:—-]?\s*(.*)$/i);
          if (m) { blocks.pop(); caption = m[2]; }
          blocks.push({ id: uid(), type: 'table', caption, header: true, wide: false, rows: full });
        }
      } else if (tag === 'IMG') {
        pushImg(n);
      } else if (tag === 'HR' || tag === 'BR') {
        endList();
      } else if (tag === 'P' || ((tag === 'DIV' || tag === 'BLOCKQUOTE' || tag === 'PRE' || tag === 'LI' || tag === 'CENTER') && !hasBlockChild(n))) {
        const li = tag === 'P' ? wordListItem(n) : null;
        const imgs = [...n.querySelectorAll('img')];
        imgs.forEach((i) => i.remove());
        if (li) {
          if (clean(textOnly(li.html))) {
            if (!list || list.ordered !== li.ordered) {
              list = { id: uid(), type: 'list', ordered: li.ordered, items: [] };
              blocks.push(list);
            }
            list.items.push(li.html);
          }
        } else {
          const h = sanitize(n.innerHTML).trim();
          const t = clean(textOnly(h));
          // "Fig. 2. Caption" right after an image becomes that figure's caption.
          const prev = blocks[blocks.length - 1];
          const cap = t.match(/^Fig(?:ure)?\.?\s*\d+\s*[.:—-]\s*(.+)$/i);
          if (cap && prev?.type === 'figure' && !prev.caption) prev.caption = cap[1];
          else if (t) pushPara(h);
        }
        imgs.forEach(pushImg);
      } else {
        // Wrappers (Google Docs' <b id="docs-internal-guid">, spans, sections): look inside.
        if (hasBlockChild(n)) visit(n);
        else if (clean(n.textContent)) pushPara(n.outerHTML);
        else n.querySelectorAll?.('img').forEach(pushImg);
      }
    }
  };
  visit(doc.body);
  // Headings without a numbering hint: the highest level in the paste is a section,
  // the next a subsection, anything deeper a sub-subsection.
  const levels = [...new Set(blocks.filter((b) => b._level).map((b) => b._level))].sort();
  for (const b of blocks) {
    if (!b._level) continue;
    b.type = b._hint || LEVELS[Math.min(2, levels.indexOf(b._level))];
    delete b._level;
    delete b._hint;
  }
  return blocks;
}

// Pasted plain text with several lines, for the reference list: one reference per line,
// without the "[3]" or "3." numbering the source had.
export function splitReferences(text) {
  return text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/, '').trim()).filter(Boolean);
}
