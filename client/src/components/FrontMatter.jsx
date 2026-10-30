import { Plus, X, ChevronLeft, ChevronRight } from 'lucide-react';
import Editable from './Editable.jsx';
import { useEditor } from './EditorContext.js';

const ORD = ['1st', '2nd', '3rd'];
const ord = (i) => ORD[i] || `${i + 1}th`;

const FIELDS = [
  ['dept', 'Department', true],
  ['org', 'Organization', true],
  ['city', 'City, Country', false],
  ['email', 'Email or ORCID', false],
];

export function TitleBlock() {
  const ed = useEditor();
  const p = ed.paper;
  return (
    <Editable
      as="h1"
      plain
      className="paper-title"
      value={p.title}
      placeholder="Paper title"
      onFocus={() => ed.setActive('title')}
      onChange={(title) => ed.setPaper((x) => ({ ...x, title }), 'title')}
    />
  );
}

export function Authors() {
  const ed = useEditor();
  const authors = ed.paper.authors || [];
  const setAuthors = (fn) => ed.setPaper((x) => ({ ...x, authors: fn(x.authors || []) }));
  const edit = (i, key, v) => ed.setPaper((x) => ({ ...x, authors: x.authors.map((a, j) => (j === i ? { ...a, [key]: v } : a)) }), `a:${i}:${key}`);
  const move = (i, d) => setAuthors((a) => {
    const n = [...a];
    const [x] = n.splice(i, 1);
    n.splice(i + d, 0, x);
    return n;
  });

  return (
    <div className="authors">
      {authors.map((a, i) => (
        <div className="author" key={i}>
          <div className="author-tools no-print" contentEditable={false}>
            <button title="Move left" disabled={i === 0} onClick={() => move(i, -1)}><ChevronLeft size={13} /></button>
            <button title="Move right" disabled={i === authors.length - 1} onClick={() => move(i, 1)}><ChevronRight size={13} /></button>
            <button title="Remove author" onClick={() => setAuthors((x) => x.filter((_, j) => j !== i))}><X size={13} /></button>
          </div>
          <div className="author-name">
            <span contentEditable={false} className="ord">{i + 1}<sup>{ord(i).slice(String(i + 1).length)}</sup> </span>
            <Editable as="span" plain value={a.name} placeholder="Author name" onChange={(v) => edit(i, 'name', v)} />
          </div>
          {FIELDS.map(([k, ph, ital]) => (
            <Editable key={k} plain className={`author-line ${ital ? 'ital' : ''} ${k}`} value={a[k]} placeholder={ph} onChange={(v) => edit(i, k, v)} />
          ))}
        </div>
      ))}
      <button
        className="add-author no-print"
        onClick={() => setAuthors((x) => [...x, { name: '', dept: x[0]?.dept || '', org: x[0]?.org || '', city: x[0]?.city || '', email: '' }])}
      >
        <Plus size={15} /> Add author
      </button>
    </div>
  );
}

export function Abstract() {
  const ed = useEditor();
  const p = ed.paper;
  return (
    <div className="front-abstract">
      <p className="abstract">
        <span className="run-label" contentEditable={false}>{ed.view === 'ieee' ? 'Abstract—' : 'Abstract'}</span>
        <Editable as="span" value={p.abstract} placeholder="Write the abstract" onFocus={() => ed.setActive('abstract')} onChange={(abstract) => ed.setPaper((x) => ({ ...x, abstract }), 'abstract')} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
      </p>
      <p className="keywords">
        <span className="run-label" contentEditable={false}>{ed.view === 'ieee' ? 'Index Terms—' : 'Index Terms'}</span>
        <Editable as="span" value={p.keywords} placeholder="keyword, keyword, keyword" onFocus={() => ed.setActive('keywords')} onChange={(keywords) => ed.setPaper((x) => ({ ...x, keywords }), 'keywords')} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
      </p>
    </div>
  );
}
