import { useEffect, useLayoutEffect, useRef } from 'react';
import { sanitize, textOnly, placeCaret, placeCaretAt } from '../lib/html.js';

/**
 * A contentEditable field bound to a string.
 * plain = text only (titles, names); otherwise bold/italic/sub/sup are kept.
 */
// Browsers collapse a trailing space (or a run of spaces) in editable text, so "the |" would
// lose its space when redrawn and the next letter would join the word. Typing keeps such
// spaces as non-breaking spaces; do the same when the text is set from outside. (Saved text
// still has plain spaces: sanitize turns them back.)
function keepSpaces(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  nodes.forEach((t, i) => {
    let v = t.nodeValue.replace(/ {2}/g, ' \u00a0');
    if (i === nodes.length - 1 && v.endsWith(' ')) v = `${v.slice(0, -1)}\u00a0`;
    if (i === 0 && v.startsWith(' ')) v = `\u00a0${v.slice(1)}`;
    if (v !== t.nodeValue) t.nodeValue = v;
  });
}

export default function Editable({
  value,
  onChange,
  as: Tag = 'div',
  plain = false,
  placeholder = '',
  className = '',
  onKeyDown,
  onFocus,
  focusRequest,
  readOnly = false,
  ...rest
}) {
  const ref = useRef(null);
  const clean = (h) => (plain ? textOnly(h) : sanitize(h));
  const current = () => (plain ? ref.current.textContent : sanitize(ref.current.innerHTML));

  // Only touch the DOM when the value really differs, so the caret never jumps while typing.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const v = value || '';
    if (current() !== v) {
      // A co-author's edit arrived while the caret is here: keep the caret on the same text.
      const sel = window.getSelection();
      const focused = document.activeElement === el && sel?.rangeCount && el.contains(sel.getRangeAt(0).startContainer);
      let caret = null;
      const before = el.textContent;
      if (focused) {
        const pre = document.createRange();
        pre.selectNodeContents(el);
        pre.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
        caret = pre.toString().length;
      }
      if (plain) el.textContent = v;
      else el.innerHTML = v;
      keepSpaces(el);
      if (caret != null) {
        // Text changed before the caret shifts it; text changed after it leaves it alone.
        const after = el.textContent;
        let same = 0;
        while (same < before.length && same < after.length && before[same] === after[same]) same++;
        const pos = caret <= same ? caret : Math.max(same, caret + after.length - before.length);
        placeCaretAt(el, Math.min(pos, after.length));
      }
    }
  });

  useEffect(() => {
    if (!focusRequest || !ref.current) return;
    if (focusRequest.offset != null) placeCaretAt(ref.current, focusRequest.offset);
    else placeCaret(ref.current, focusRequest.atEnd !== false);
  }, [focusRequest]);

  return (
    <Tag
      ref={ref}
      className={`editable ${className}`}
      contentEditable={!readOnly}
      suppressContentEditableWarning
      spellCheck
      data-placeholder={placeholder}
      onInput={() => onChange?.(clean(plain ? ref.current.textContent : ref.current.innerHTML))}
      onPaste={(e) => {
        e.preventDefault();
        // Keep bold, italic, sub and superscript from Word or Google Docs in rich fields;
        // anything bigger (headings, lists, tables, images) is handled by PasteDrop first.
        const html = !plain && e.clipboardData.getData('text/html');
        const rich = html ? sanitize(html).replace(/\s+/g, ' ').trim() : '';
        if (rich && /<(b|i|sub|sup|u)>/.test(rich)) document.execCommand('insertHTML', false, rich);
        else document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' '));
      }}
      onKeyDown={(e) => {
        if (plain && e.key === 'Enter') e.preventDefault();
        onKeyDown?.(e, ref.current);
      }}
      onFocus={onFocus}
      {...rest}
    />
  );
}
