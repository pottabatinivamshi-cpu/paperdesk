import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, RotateCcw, Loader2 } from 'lucide-react';
import { Modal, useToast } from './ui.jsx';
import { api } from '../lib/api.js';
import { replaceInHtml } from '../lib/html.js';
import { timeAgo } from '../lib/paper.js';

export function VersionHistory({ docId, onClose, onRestored, flush }) {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(null);
  useEffect(() => {
    flush().then(() => api.revisions(docId)).then(setList).catch(() => setList([]));
  }, [docId]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title="Version history" onClose={onClose} wide>
      <p className="modal-text muted">A version is kept automatically every few minutes while you edit, and whenever you name one. Restoring keeps a copy of the current text too.</p>
      {!list ? (
        <div className="center-row"><Loader2 className="spin" size={18} /> Loading versions…</div>
      ) : !list.length ? (
        <p className="modal-text">No versions yet.</p>
      ) : (
        <ul className="versions">
          {list.map((r, i) => (
            <li key={r.id}>
              <div className="v-main">
                <div className="v-when">{new Date(r.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</div>
                <div className="v-sub">
                  {r.label ? <span className="v-label">{r.label}</span> : i === 0 ? <span className="v-label">Latest</span> : null}
                  <span>{r.words.toLocaleString()} words · {timeAgo(r.at)}</span>
                </div>
              </div>
              <button
                className="btn"
                disabled={!!busy}
                onClick={async () => {
                  setBusy(r.id);
                  const d = await api.restore(docId, r.id);
                  onRestored(d);
                }}
              >
                {busy === r.id ? <Loader2 className="spin" size={14} /> : <RotateCcw size={14} />} Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// Applies fn to every editable text field in the paper (not equations).
function mapText(p, fn) {
  return {
    ...p,
    title: fn(p.title),
    abstract: fn(p.abstract),
    keywords: fn(p.keywords),
    acknowledgment: fn(p.acknowledgment || ''),
    authors: p.authors.map((a) => ({ ...a, name: fn(a.name), dept: fn(a.dept), org: fn(a.org), city: fn(a.city), email: fn(a.email) })),
    blocks: p.blocks.map((b) => {
      const n = { ...b };
      if (n.text != null) n.text = fn(n.text);
      if (n.html != null) n.html = fn(n.html);
      if (n.caption != null) n.caption = fn(n.caption);
      if (n.items) n.items = n.items.map(fn);
      if (n.rows) n.rows = n.rows.map((r) => r.map(fn));
      return n;
    }),
    references: p.references.map((r) => ({ ...r, text: fn(r.text) })),
  };
}

export function FindReplace({ paper, setPaper, onClose }) {
  const toast = useToast();
  const [find, setFind] = useState('');
  const [repl, setRepl] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const count = useMemo(() => {
    if (!find) return 0;
    let c = 0;
    mapText(paper, (s) => {
      c += replaceInHtml(s || '', find, '', matchCase).count;
      return s;
    });
    return c;
  }, [paper, find, matchCase]);

  const replaceAll = () => {
    setPaper((p) => mapText(p, (s) => replaceInHtml(s || '', find, repl, matchCase).html));
    toast(`Replaced ${count} ${count === 1 ? 'match' : 'matches'}`, 'success');
  };

  return (
    <Modal
      title="Find and replace"
      onClose={onClose}
      footer={
        <>
          <span className="muted grow">{find ? `${count} ${count === 1 ? 'match' : 'matches'}` : ''}</span>
          <button className="btn" onClick={onClose}>Done</button>
          <button className="btn primary" disabled={!count} onClick={replaceAll}>Replace all</button>
        </>
      }
    >
      <label className="field"><span>Find</span><input autoFocus value={find} onChange={(e) => setFind(e.target.value)} /></label>
      <label className="field"><span>Replace with</span><input value={repl} onChange={(e) => setRepl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && count && replaceAll()} /></label>
      <label className="check"><input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> Match case</label>
      <p className="modal-text muted">Searches the title, authors, abstract, every block, captions, tables and references. Equations are left alone. Undo works if you change your mind.</p>
    </Modal>
  );
}

export function LatexSource({ docId, onClose }) {
  const toast = useToast();
  const [src, setSrc] = useState(null);
  useEffect(() => {
    api.latexSource(docId).then(setSrc).catch((e) => setSrc({ tex: `% ${e.message}`, engine: '' }));
  }, [docId]);
  return (
    <Modal
      title="LaTeX source (IEEEtran)"
      onClose={onClose}
      wide
      footer={
        <>
          <span className="muted grow">{src?.engine === 'xelatex' ? 'Compile with XeLaTeX (the paper has Hindi text).' : src ? 'Compiles with pdfLaTeX.' : ''}</span>
          <button className="btn" onClick={() => { window.location.href = `/api/docs/${docId}/latex`; }}><Download size={15} /> Download .zip</button>
          <button className="btn primary" disabled={!src} onClick={async () => { await navigator.clipboard.writeText(src.tex); toast('LaTeX copied', 'success'); }}><Copy size={15} /> Copy</button>
        </>
      }
    >
      {src ? <pre className="code">{src.tex}</pre> : <div className="center-row"><Loader2 className="spin" size={18} /> Building…</div>}
    </Modal>
  );
}

const KEYS = [
  ['Ctrl + S', 'Save now'],
  ['Ctrl + Z / Ctrl + Y', 'Undo / redo'],
  ['Ctrl + B / I / U', 'Bold / italic / underline'],
  ['Ctrl + H', 'Find and replace'],
  ['Ctrl + Shift + E', 'Switch between Edit and IEEE layout'],
  ['Ctrl + P', 'Print the IEEE layout or save it as PDF'],
  ['Enter', 'New paragraph (splits at the caret)'],
  ['Backspace at the start', 'Join with the paragraph above'],
  ['Ctrl + Enter', 'Finish editing an equation'],
];

export function Shortcuts({ onClose }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <table className="keys">
        <tbody>
          {KEYS.map(([k, v]) => (
            <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="modal-text muted">On a Mac, use Cmd instead of Ctrl.</p>
    </Modal>
  );
}

export function CompileError({ error, log, onZip, onClose }) {
  return (
    <Modal
      title="Couldn't build the PDF"
      onClose={onClose}
      wide={!!log}
      footer={
        <>
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn primary" onClick={() => { onClose(); onZip(); }}><Download size={15} /> Download LaTeX for Overleaf</button>
        </>
      }
    >
      <p className="modal-text">{error}</p>
      {log && <pre className="code small">{log}</pre>}
      {log && <p className="modal-text muted">Usually this is a typo in an equation. Open the equation, fix the LaTeX, and try again.</p>}
    </Modal>
  );
}
