import { useEffect, useLayoutEffect, useRef } from 'react';
import { sanitize, textOnly, placeCaret, placeCaretAt } from '../lib/html.js';

/**
 * A contentEditable field bound to a string.
 * plain = text only (titles, names); otherwise bold/italic/sub/sup are kept.
 */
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
      if (plain) el.textContent = v;
      else el.innerHTML = v;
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
