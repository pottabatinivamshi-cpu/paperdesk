import { useEffect, useRef, useState } from 'react';
import { useEditor } from './EditorContext.js';

// Type "[" in body text to cite: a list of references opens at the caret. Type to filter by
// number or words, ↑/↓ to choose, Enter or Tab (or a click) to insert "[n]", Esc to close and
// keep the plain "[".
const NOT_HERE = '.heading-text, .paper-title, .authors, .author, .ref-list, .ack-skip';
const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

export default function CitePicker() {
  const ed = useEditor();
  const refs = ed.paper.references || [];
  const [st, setSt] = useState(null); // { el, node, offset, x, y, query }
  const [sel, setSel] = useState(0);
  const stRef = useRef(null);
  stRef.current = st;

  const query = (st?.query || '').trim().toLowerCase();
  const matches = refs
    .map((r, i) => ({ n: i + 1, text: strip(r.text) }))
    .filter((r) => r.text || !query)
    .filter((r) => !query || (/^\d+$/.test(query) ? String(r.n).startsWith(query) : query.split(/\s+/).every((w) => r.text.toLowerCase().includes(w))))
    .slice(0, 8);
  const matchesRef = useRef(matches);
  matchesRef.current = matches;
  const selRef = useRef(sel);
  selRef.current = sel;

  const close = () => setSt(null);

  const pick = (n) => {
    const s = stRef.current;
    if (!s) return;
    const selection = window.getSelection();
    if (!selection.rangeCount) return close();
    const caret = selection.getRangeAt(0);
    const r = document.createRange();
    try {
      r.setStart(s.node, Math.max(0, s.offset - 1)); // include the "["
      r.setEnd(caret.endContainer, caret.endOffset);
    } catch {
      return close();
    }
    r.deleteContents();
    const t = document.createTextNode(`[${n}]`);
    r.insertNode(t);
    const after = document.createRange();
    after.setStartAfter(t);
    after.collapse(true);
    selection.removeAllRanges();
    selection.addRange(after);
    s.el.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  };

  // Open on "[" in body text.
  useEffect(() => {
    const onKey = (e) => {
      const s = stRef.current;
      if (s) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          const len = matchesRef.current.length || 1;
          setSel((v) => (v + (e.key === 'ArrowDown' ? 1 : len - 1)) % len);
        } else if ((e.key === 'Enter' || e.key === 'Tab') && matchesRef.current.length) {
          e.preventDefault();
          e.stopPropagation();
          pick(matchesRef.current[Math.min(selRef.current, matchesRef.current.length - 1)].n);
        } else if (e.key === 'Escape' || e.key === ']') {
          close();
        }
        return;
      }
      if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target.closest?.('.editable');
      if (!el || !el.isContentEditable || el.closest(NOT_HERE)) return;
      if (!(ed.paper.references || []).length) return;
      setTimeout(() => {
        const selection = window.getSelection();
        if (!selection.rangeCount) return;
        const r = selection.getRangeAt(0);
        const node = r.startContainer;
        if (node.nodeType !== 3 || node.data[r.startOffset - 1] !== '[') return;
        const rect = r.getClientRects()[0] || el.getBoundingClientRect();
        setSel(0);
        setSt({ el, node, offset: r.startOffset, x: rect.left, y: rect.bottom, query: '' });
      }, 0);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [ed.paper.references]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the typing after "[" and close when the caret leaves it.
  useEffect(() => {
    if (!st) return undefined;
    const onSel = () => {
      const s = stRef.current;
      const selection = window.getSelection();
      if (!s || !selection.rangeCount) return;
      const r = selection.getRangeAt(0);
      if (r.startContainer !== s.node || r.startOffset < s.offset || !s.node.isConnected) return close();
      const q = s.node.data.slice(s.offset, r.startOffset);
      if (q.includes(']') || q.length > 40) return close();
      if (q !== s.query) { setSel(0); setSt({ ...s, query: q }); }
    };
    const onDown = (e) => { if (!e.target.closest('.cite-pop')) close(); };
    document.addEventListener('selectionchange', onSel);
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('selectionchange', onSel);
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('scroll', close, true);
    };
  }, [st]);

  if (!st) return null;
  const left = Math.min(st.x, window.innerWidth - 440);
  const top = st.y + 6 + 300 > window.innerHeight ? Math.max(8, st.y - 312) : st.y + 6;
  return (
    <div className="popover cite-pop no-print" style={{ position: 'fixed', left, top }} role="listbox" onMouseDown={(e) => e.preventDefault()}>
      <div className="menu-label">Cite a reference {query && <span className="cite-q">“{st.query}”</span>}</div>
      {matches.length ? matches.map((m, i) => (
        <button key={m.n} className={`menu-item cite-item ${i === Math.min(sel, matches.length - 1) ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => pick(m.n)}>
          <span className="cite-n">[{m.n}]</span>
          <span className="cite-t">{m.text || 'Empty reference'}</span>
        </button>
      )) : <div className="cite-none">No reference matches. Esc to keep the “[”.</div>}
      <div className="cite-hint">↑↓ choose · Enter insert · Esc close</div>
    </div>
  );
}
