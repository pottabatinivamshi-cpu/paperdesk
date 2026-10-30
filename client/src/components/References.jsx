import { Plus, X, ChevronUp, ChevronDown } from 'lucide-react';
import Editable from './Editable.jsx';
import { useEditor } from './EditorContext.js';
import { uid } from '../lib/paper.js';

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
        {refs.slice(from, end).map((r, k) => { const i = from + k; return (
          <li key={r.id}>
            <span className="ref-num" contentEditable={false}>[{i + 1}]</span>
            <Editable
              className="ref-text"
              value={r.text}
              placeholder="A. Author, “Title,” Journal, vol. 1, pp. 1–10, 2024."
              onChange={(text) => ed.setPaper((x) => ({ ...x, references: x.references.map((y) => (y.id === r.id ? { ...y, text } : y)) }), `r:${r.id}`)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  set((x) => { const n = [...x]; n.splice(i + 1, 0, { id: uid(), text: '' }); return n; });
                }
              }}
            />
            <span className="ref-tools no-print" contentEditable={false}>
              <button title="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp size={13} /></button>
              <button title="Move down" disabled={i === refs.length - 1} onClick={() => move(i, 1)}><ChevronDown size={13} /></button>
              <button title="Remove reference" onClick={() => set((x) => x.filter((y) => y.id !== r.id))}><X size={13} /></button>
            </span>
          </li>
        ); })}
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
