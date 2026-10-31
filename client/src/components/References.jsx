import { Plus, X, ChevronUp, ChevronDown } from 'lucide-react';
import Editable from './Editable.jsx';
import { useEditor, useFocusFor } from './EditorContext.js';
import { uid } from '../lib/paper.js';
import { splitAtCaret, caretAtStart } from '../lib/html.js';

// One reference line. Enter splits it at the cursor like Google Docs (the rest moves to a new
// reference below and the cursor follows); Backspace at the start joins it to the one above.
function RefLine({ r, i, count, set, move }) {
  const ed = useEditor();
  const focus = useFocusFor(r.id);
  return (
    <li>
      <span className="ref-num" contentEditable={false}>[{i + 1}]</span>
      <Editable
        className="ref-text"
        value={r.text}
        focusRequest={focus}
        placeholder="A. Author, “Title,” Journal, vol. 1, pp. 1–10, 2024."
        onChange={(text) => ed.setPaper((x) => ({ ...x, references: x.references.map((y) => (y.id === r.id ? { ...y, text } : y)) }), `r:${r.id}`)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            const parts = splitAtCaret(e.currentTarget) || [r.text, ''];
            const id = uid();
            set((x) => {
              const n = x.map((y) => (y.id === r.id ? { ...y, text: parts[0] } : y));
              n.splice(n.findIndex((y) => y.id === r.id) + 1, 0, { id, text: parts[1] });
              return n;
            });
            ed.requestFocus({ id, part: 'main', atEnd: false });
          } else if (e.key === 'Enter') {
            e.preventDefault(); // references are one entry each; no line breaks inside
          } else if (e.key === 'Backspace' && i > 0 && caretAtStart(e.currentTarget) && window.getSelection()?.isCollapsed) {
            e.preventDefault();
            const prevId = (ed.paper.references || [])[i - 1]?.id;
            set((x) => {
              const k = x.findIndex((y) => y.id === r.id);
              if (k < 1) return x;
              const n = [...x];
              n[k - 1] = { ...n[k - 1], text: (n[k - 1].text || '') + (n[k].text || '') };
              n.splice(k, 1);
              return n;
            });
            const prevText = (ed.paper.references || [])[i - 1]?.text || '';
            const d = document.createElement('div');
            d.innerHTML = prevText;
            if (prevId) ed.requestFocus({ id: prevId, part: 'main', atEnd: true, offset: d.textContent.length });
          }
        }}
      />
      <span className="ref-tools no-print" contentEditable={false}>
        <button title="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp size={13} /></button>
        <button title="Move down" disabled={i === count - 1} onClick={() => move(i, 1)}><ChevronDown size={13} /></button>
        <button title="Remove reference" onClick={() => set((x) => x.filter((y) => y.id !== r.id))}><X size={13} /></button>
      </span>
    </li>
  );
}

export function Acknowledgment() {
  const ed = useEditor();
  const text = ed.paper.acknowledgment || '';
  if (ed.view === 'ieee' && !text.trim()) return null;
  return (
    <div className="ack">
      <h2 className="blk-heading section unnumbered">Acknowledgment</h2>
      <Editable
        as="p"
        className="blk-paragraph"
        value={text}
        placeholder="Optional. Thank people or funders, or state how AI tools were used. Leave empty to leave it out."
        onChange={(acknowledgment) => ed.setPaper((x) => ({ ...x, acknowledgment }), 'ack')}
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      />
    </div>
  );
}

// In the IEEE view each entry is laid out on its own so the list can start mid-column and
// carry on across columns and pages; `from`/`to` pick the slice, `first`/`last` the extras.
export default function References({ from = 0, to, first = true, last = true }) {
  const ed = useEditor();
  const refs = ed.paper.references || [];
  const end = to ?? refs.length;
  const set = (fn) => ed.setPaper((x) => ({ ...x, references: fn(x.references || []) }));
  const move = (i, d) => set((r) => {
    const n = [...r];
    const [x] = n.splice(i, 1);
    n.splice(i + d, 0, x);
    return n;
  });

  return (
    <div className="references">
      {first && <h2 className="blk-heading section unnumbered">References</h2>}
      <ol className="ref-list">
        {refs.slice(from, end).map((r, k) => <RefLine key={r.id} r={r} i={from + k} count={refs.length} set={set} move={move} />)}
      </ol>
      {last && <>
      <button className="add-ref no-print" onClick={() => set((x) => [...x, { id: uid(), text: '' }])}>
        <Plus size={15} /> Add reference
      </button>
      <p className="ref-hint no-print">Cite in the text as [1], [2]. Moving a reference changes its number, so check the citations after reordering.</p>
      </>}
    </div>
  );
}
