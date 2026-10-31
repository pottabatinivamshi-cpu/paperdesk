// Keeps inline formatting (bold, italic, sub, sup, underline) and drops everything else.
const KEEP = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', SUB: 'sub', SUP: 'sup', U: 'u' };

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function walk(node) {
  let out = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) out += esc(n.nodeValue.replace(/ /g, ' '));
    else if (n.nodeType === 1) {
      if (/^(STYLE|SCRIPT|META|TITLE|HEAD|XML)$/.test(n.nodeName) || n.nodeName.includes(':')) continue;
      const st = n.style || {};
      let tag = KEEP[n.nodeName];
      // Google Docs wraps copied text in <b style="font-weight:normal">: not bold.
      if (tag === 'b' && (st.fontWeight === 'normal' || Number(st.fontWeight) > 0 && Number(st.fontWeight) < 600)) tag = undefined;
      // Browsers, Word and Google Docs style text with spans; map them back to tags.
      const span = n.nodeName === 'SPAN';
      const bold = span && (st.fontWeight === 'bold' || Number(st.fontWeight) >= 600);
      const ital = span && st.fontStyle === 'italic';
      const sup = span && st.verticalAlign === 'super';
      const sub = span && st.verticalAlign === 'sub';
      let inner = walk(n);
      if (n.nodeName === 'BR' || n.nodeName === 'DIV' || n.nodeName === 'P' || n.nodeName === 'LI') inner = inner && ` ${inner}`;
      if (bold) inner = `<b>${inner}</b>`;
      if (ital) inner = `<i>${inner}</i>`;
      if (sup) inner = `<sup>${inner}</sup>`;
      if (sub) inner = `<sub>${inner}</sub>`;
      out += tag && inner ? `<${tag}>${inner}</${tag}>` : inner;
    }
  }
  return out;
}

export function sanitize(html) {
  const t = document.createElement('template');
  t.innerHTML = html || '';
  return walk(t.content)
    .replace(/<(b|i|sub|sup|u)><\/\1>/g, '')
    .replace(/<\/(b|i|sub|sup|u)><\1>/g, '');
}

export function textOnly(html) {
  const t = document.createElement('template');
  t.innerHTML = html || '';
  return (t.content.textContent || '').replace(/ /g, ' ');
}

// Splits an element's HTML at the caret: [before, after].
export function splitAtCaret(el) {
  const sel = window.getSelection();
  if (!sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.startContainer)) return null;
  const before = document.createRange();
  before.selectNodeContents(el);
  before.setEnd(r.startContainer, r.startOffset);
  const after = document.createRange();
  after.selectNodeContents(el);
  after.setStart(r.endContainer, r.endOffset);
  const html = (range) => {
    const d = document.createElement('div');
    d.appendChild(range.cloneContents());
    return sanitize(d.innerHTML);
  };
  return [html(before), html(after)];
}

export function caretAtStart(el) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return false;
  const r = sel.getRangeAt(0);
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  return pre.toString().length === 0;
}

export function placeCaret(el, atEnd = true) {
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(!atEnd);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

// Caret after the given number of visible characters (falls back to the end).
export function placeCaretAt(el, offset) {
  el.focus();
  let left = offset;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (left <= node.length) {
      const r = document.createRange();
      r.setStart(node, left);
      r.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      return;
    }
    left -= node.length;
  }
  placeCaret(el, true);
}

// Find/replace on visible text only, never inside tags.
export function replaceInHtml(html, find, repl, matchCase) {
  if (!find) return { html, count: 0 };
  const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'g' : 'gi');
  let count = 0;
  const out = String(html).replace(/(<[^>]+>)|([^<]+)/g, (m, tag, text) => {
    if (tag) return tag;
    return text.replace(re, () => {
      count++;
      return esc(repl);
    });
  });
  return { html: out, count };
}
