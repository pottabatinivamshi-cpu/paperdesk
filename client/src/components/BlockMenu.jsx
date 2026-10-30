import { useEffect, useRef, useState } from 'react';
import { Plus, ChevronUp, ChevronDown, MoreHorizontal, Copy, Trash2, Type, Heading1, Heading2, Heading3, List, ListOrdered, Sigma, Image, Table } from 'lucide-react';
import { useEditor } from './EditorContext.js';

export const TYPE_ICONS = {
  paragraph: Type, section: Heading1, subsection: Heading2, subsubsection: Heading3,
  list: List, olist: ListOrdered, equation: Sigma, figure: Image, table: Table,
};

export const INSERT_ITEMS = [
  ['paragraph', 'Paragraph'],
  ['section', 'Section'],
  ['subsection', 'Subsection'],
  ['subsubsection', 'Sub-subsection'],
  ['list', 'Bulleted list'],
  ['olist', 'Numbered list'],
  ['equation', 'Equation'],
  ['figure', 'Figure'],
  ['table', 'Table'],
];

const TURN_INTO = ['paragraph', 'section', 'subsection', 'subsubsection', 'list', 'olist'];

export function Popover({ open, onClose, children, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    const k = (e) => e.key === 'Escape' && onClose();
    setTimeout(() => document.addEventListener('mousedown', h));
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div ref={ref} className={`popover ${className}`} role="menu">
      {children}
    </div>
  );
}

export function InsertList({ onPick }) {
  return INSERT_ITEMS.map(([k, label]) => {
    const Icon = TYPE_ICONS[k];
    return (
      <button key={k} className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(k)}>
        <Icon size={15} /> {label}
      </button>
    );
  });
}

// The hover controls beside every block.
export default function BlockMenu({ block, index, total }) {
  const ed = useEditor();
  const [menu, setMenu] = useState(null);
  const close = () => setMenu(null);
  const kind = block.type === 'list' && block.ordered ? 'olist' : block.type;

  return (
    <div className="block-gutter no-print" contentEditable={false}>
      <button className="gutter-btn" title="Insert below" onClick={() => setMenu(menu === 'add' ? null : 'add')}>
        <Plus size={15} />
      </button>
      <button className="gutter-btn" title="More" onClick={() => setMenu(menu === 'more' ? null : 'more')}>
        <MoreHorizontal size={15} />
      </button>
      <Popover open={menu === 'add'} onClose={close} className="gutter-pop">
        <div className="menu-label">Insert below</div>
        <InsertList onPick={(k) => { ed.insertAfter(block.id, k); close(); }} />
      </Popover>
      <Popover open={menu === 'more'} onClose={close} className="gutter-pop">
        {TURN_INTO.includes(kind) && (
          <>
            <div className="menu-label">Turn into</div>
            {TURN_INTO.filter((k) => k !== kind).map((k) => {
              const Icon = TYPE_ICONS[k];
              const label = INSERT_ITEMS.find((x) => x[0] === k)[1];
              return (
                <button key={k} className="menu-item" onClick={() => { ed.convert(block.id, k); close(); }}>
                  <Icon size={15} /> {label}
                </button>
              );
            })}
            <div className="menu-sep" />
          </>
        )}
        <button className="menu-item" disabled={index === 0} onClick={() => { ed.move(block.id, -1); close(); }}>
          <ChevronUp size={15} /> Move up
        </button>
        <button className="menu-item" disabled={index === total - 1} onClick={() => { ed.move(block.id, 1); close(); }}>
          <ChevronDown size={15} /> Move down
        </button>
        <button className="menu-item" onClick={() => { ed.duplicate(block.id); close(); }}>
          <Copy size={15} /> Duplicate
        </button>
        <button className="menu-item danger" onClick={() => { ed.remove(block.id); close(); }}>
          <Trash2 size={15} /> Delete
        </button>
      </Popover>
    </div>
  );
}
