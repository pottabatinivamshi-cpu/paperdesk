import { useMemo, useRef, useState } from 'react';
import katex from 'katex';
import { ImagePlus, Rows3, Columns3, Trash2, Upload, Minus, Plus } from 'lucide-react';
import Editable from './Editable.jsx';
import { useEditor, useFocusFor } from './EditorContext.js';
import { splitAtCaret, caretAtStart } from '../lib/html.js';
import { api } from '../lib/api.js';

function Heading({ block }) {
  const ed = useEditor();
  const focus = useFocusFor(block.id);
  const label = ed.labels[block.id];
  const Tag = block.type === 'section' ? 'h2' : block.type === 'subsection' ? 'h3' : 'h4';
  return (
    <Tag className={`blk-heading ${block.type}`}>
      <span className="heading-num" contentEditable={false}>{label}</span>
      <Editable
        as="span"
        plain
        className="heading-text"
        value={block.text}
        placeholder={block.type === 'section' ? 'Section title' : block.type === 'subsection' ? 'Subsection title' : 'Sub-subsection title'}
        focusRequest={focus}
        onFocus={() => ed.setActive(block.id)}
        onChange={(text) => ed.update(block.id, { text }, `t:${block.id}`)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            ed.insertAfter(block.id, 'paragraph');
          } else if (e.key === 'Backspace' && window.getSelection()?.isCollapsed && caretAtStart(e.currentTarget)) {
            if (ed.backspaceAtStart(block.id)) e.preventDefault();
          }
        }}
      />
      {block.type === 'subsubsection' && ed.view === 'ieee' && <span className="runin-colon" contentEditable={false}>:</span>}
    </Tag>
  );
}

function Paragraph({ block }) {
  const ed = useEditor();
  const focus = useFocusFor(block.id);
  return (
    <Editable
      as="p"
      className="blk-paragraph"
      value={block.html}
      placeholder={ed.view === 'edit' ? 'Type here, or use + to add a heading, figure, table or equation' : ''}
      focusRequest={focus}
      onFocus={() => ed.setActive(block.id)}
      onChange={(html) => ed.update(block.id, { html }, `t:${block.id}`)}
      onKeyDown={(e, el) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (e.shiftKey) return;
          const parts = splitAtCaret(el);
          if (!parts) return;
          ed.split(block.id, parts[0], parts[1]);
        } else if (e.key === 'Backspace' && caretAtStart(el)) {
          if (ed.backspaceAtStart(block.id)) e.preventDefault();
        }
      }}
    />
  );
}

function ListBlock({ block }) {
  const ed = useEditor();
  const items = block.items || [''];
  const focusReq = ed.focus && ed.focus.id === block.id ? ed.focus : null;
  const Tag = block.ordered ? 'ol' : 'ul';
  const setItems = (next, focus) => ed.update(block.id, { items: next }, null, focus);
  return (
    <Tag className="blk-list">
      {items.map((it, i) => (
        <li key={i}>
          <Editable
            value={it}
            placeholder="List item"
            focusRequest={focusReq && focusReq.part === `item-${i}` ? focusReq : null}
            onFocus={() => ed.setActive(block.id)}
            onChange={(html) => {
              const next = [...items];
              next[i] = html;
              ed.update(block.id, { items: next }, `t:${block.id}:${i}`);
            }}
            onKeyDown={(e, el) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!it && i === items.length - 1 && items.length > 1) {
                  setItems(items.slice(0, -1));
                  ed.insertAfter(block.id, 'paragraph');
                  return;
                }
                const parts = splitAtCaret(el) || [it, ''];
                const next = [...items];
                next.splice(i, 1, parts[0], parts[1]);
                setItems(next, { id: block.id, part: `item-${i + 1}`, atEnd: false });
              } else if (e.key === 'Backspace' && caretAtStart(el)) {
                if (!it) {
                  e.preventDefault();
                  if (items.length === 1) ed.convert(block.id, 'paragraph');
                  else setItems(items.filter((_, j) => j !== i), { id: block.id, part: `item-${Math.max(0, i - 1)}` });
                } else if (i > 0) {
                  e.preventDefault();
                  const next = [...items];
                  next.splice(i - 1, 2, items[i - 1] + it);
                  setItems(next, { id: block.id, part: `item-${i - 1}` });
                }
              }
            }}
          />
        </li>
      ))}
    </Tag>
  );
}

function Equation({ block }) {
  const ed = useEditor();
  const [editing, setEditing] = useState(false);
  const html = useMemo(() => {
    try {
      let tex = block.latex || '\\square';
      // A line break means a multi-line equation; align it the way LaTeX's split does.
      if (/\\\\/.test(tex) && !/\\begin\{/.test(tex)) tex = `\\begin{aligned}${tex}\\end{aligned}`;
      return katex.renderToString(tex, { displayMode: true, throwOnError: false, strict: false });
    } catch {
      return '<span class="eq-error">Check this equation</span>';
    }
  }, [block.latex]);
  return (
    <div className={`blk-equation ${editing ? 'editing' : ''}`}>
      <div className="eq-row" onClick={() => { setEditing(true); ed.setActive(block.id); }} title="Click to edit the LaTeX">
        <div className="eq-math" dangerouslySetInnerHTML={{ __html: html }} />
        <span className="eq-num">{ed.labels[block.id]}</span>
      </div>
      {editing && (
        <div className="eq-editor no-print">
          <textarea
            autoFocus
            spellCheck={false}
            value={block.latex}
            onChange={(e) => ed.update(block.id, { latex: e.target.value }, `t:${block.id}`)}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) setEditing(false);
            }}
            rows={Math.min(6, Math.max(2, (block.latex || '').split('\n').length + 1))}
          />
          <div className="eq-hint">
            LaTeX math. Use \\ to break a long equation over two lines. Ctrl+Enter to finish.
            <button className="tb-btn danger eq-del" onMouseDown={(e) => e.preventDefault()} onClick={() => ed.remove(block.id)}><Trash2 size={13} /> Delete</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Figure({ block }) {
  const ed = useEditor();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const active = ed.active === block.id;
  const focus = useFocusFor(block.id, 'caption');

  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    setErr('');
    try {
      const url = await api.upload(file);
      ed.update(block.id, { src: url });
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <figure className={`blk-figure ${block.wide ? 'wide' : ''}`} onMouseDown={() => ed.setActive(block.id)}>
      {block.src ? (
        <img src={block.src} alt={block.caption ? block.caption.replace(/<[^>]+>/g, '') : 'Figure'} style={{ width: `${block.width || 100}%` }} draggable={false} />
      ) : (
        <button
          className="fig-drop no-print"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files?.[0]); }}
        >
          <ImagePlus size={22} />
          <span>{busy ? 'Uploading…' : 'Click or drop an image here'}</span>
        </button>
      )}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => upload(e.target.files?.[0])} />
      <figcaption>
        <span className="cap-label" contentEditable={false}>{ed.labels[block.id]}</span>{' '}
        <Editable
          as="span"
          className="cap-text"
          value={block.caption}
          placeholder="Figure caption"
          focusRequest={focus}
          onFocus={() => ed.setActive(block.id)}
          onChange={(caption) => ed.update(block.id, { caption }, `t:${block.id}:c`)}
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        />
      </figcaption>
      {err && <div className="inline-error no-print">{err}</div>}
      {active && (
        <div className="obj-toolbar no-print" contentEditable={false}>
          <label className="tb-field" title="Image width">
            Width
            <input type="range" min="15" max="100" step="5" value={block.width || 100} onChange={(e) => ed.update(block.id, { width: Number(e.target.value) }, `w:${block.id}`)} />
            <span className="tb-val">{block.width || 100}%</span>
          </label>
          <label className="tb-check" title="In the IEEE layout, stretch across both columns">
            <input type="checkbox" checked={!!block.wide} onChange={(e) => ed.update(block.id, { wide: e.target.checked })} /> Both columns
          </label>
          <button className="tb-btn" onClick={() => fileRef.current?.click()}><Upload size={14} /> {block.src ? 'Replace' : 'Upload'}</button>
          <button className="tb-btn danger" title="Delete figure (or press Delete)" onClick={() => ed.remove(block.id)}><Trash2 size={14} /> Delete</button>
        </div>
      )}
    </figure>
  );
}

function TableBlock({ block }) {
  const ed = useEditor();
  const [cell, setCell] = useState([0, 0]);
  const rows = block.rows?.length ? block.rows : [['']];
  const cols = Math.max(...rows.map((r) => r.length));
  const active = ed.active === block.id;
  const focusCap = useFocusFor(block.id, 'caption');

  const set = (next) => ed.update(block.id, { rows: next });
  const addRow = () => {
    const next = rows.map((r) => [...r]);
    next.splice(cell[0] + 1, 0, Array(cols).fill(''));
    set(next);
  };
  const addCol = () => set(rows.map((r) => { const n = [...r]; while (n.length < cols) n.push(''); n.splice(cell[1] + 1, 0, ''); return n; }));
  const delRow = () => rows.length > 1 && set(rows.filter((_, i) => i !== cell[0]));
  const delCol = () => cols > 1 && set(rows.map((r) => r.filter((_, j) => j !== cell[1])));

  return (
    <div className={`blk-table ${block.wide ? 'wide' : ''}`}>
      <div className="tab-caption">
        <div className="tab-label" contentEditable={false}>{ed.labels[block.id]}</div>
        <Editable
          className="tab-title"
          value={block.caption}
          placeholder="Table caption"
          focusRequest={focusCap}
          onFocus={() => ed.setActive(block.id)}
          onChange={(caption) => ed.update(block.id, { caption }, `t:${block.id}:c`)}
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        />
      </div>
      <div className="tab-scroll">
        <table>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={i === 0 && block.header !== false ? 'head' : ''}>
                {Array.from({ length: cols }, (_, j) => (
                  <td key={j} className={active && cell[0] === i && cell[1] === j ? 'cur' : ''}>
                    <Editable
                      value={r[j] || ''}
                      onFocus={() => { ed.setActive(block.id); setCell([i, j]); }}
                      onChange={(html) => {
                        const next = rows.map((x) => [...x]);
                        while (next[i].length < cols) next[i].push('');
                        next[i][j] = html;
                        ed.update(block.id, { rows: next }, `t:${block.id}:${i}:${j}`);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.preventDefault();
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {active && (
        <div className="obj-toolbar no-print" contentEditable={false}>
          <button className="tb-btn" onClick={addRow} title="Add a row below the selected cell"><Plus size={13} /><Rows3 size={14} /> Row</button>
          <button className="tb-btn" onClick={addCol} title="Add a column right of the selected cell"><Plus size={13} /><Columns3 size={14} /> Column</button>
          <button className="tb-btn" onClick={delRow} disabled={rows.length < 2}><Minus size={13} /><Rows3 size={14} /> Row</button>
          <button className="tb-btn" onClick={delCol} disabled={cols < 2}><Minus size={13} /><Columns3 size={14} /> Column</button>
          <label className="tb-check"><input type="checkbox" checked={block.header !== false} onChange={(e) => ed.update(block.id, { header: e.target.checked })} /> Header row</label>
          <label className="tb-check" title="In the IEEE layout, stretch across both columns"><input type="checkbox" checked={!!block.wide} onChange={(e) => ed.update(block.id, { wide: e.target.checked })} /> Both columns</label>
          <button className="tb-btn danger" title="Delete table" onClick={() => ed.remove(block.id)}><Trash2 size={14} /> Delete table</button>
        </div>
      )}
    </div>
  );
}

const RENDER = {
  section: Heading,
  subsection: Heading,
  subsubsection: Heading,
  paragraph: Paragraph,
  list: ListBlock,
  equation: Equation,
  figure: Figure,
  table: TableBlock,
};

export default function Block({ block, index, total }) {
  const ed = useEditor();
  const C = RENDER[block.type] || Paragraph;
  const wide = (block.type === 'figure' || block.type === 'table') && block.wide;
  // Co-authors editing this block right now.
  const here = ed.peerBlocks?.[block.id];
  return (
    <div
      className={`block b-${block.type} ${ed.active === block.id ? 'is-active' : ''} ${wide ? 'span-all' : ''} ${here ? 'peer-here' : ''}`}
      data-block={block.id}
      style={here ? { '--peer': here[0].color } : undefined}
    >
      {here && <div className="peer-flag no-print" contentEditable={false} style={{ background: here[0].color }}>{here.map((x) => x.name).join(', ')}</div>}
      <C block={block} />
    </div>
  );
}
