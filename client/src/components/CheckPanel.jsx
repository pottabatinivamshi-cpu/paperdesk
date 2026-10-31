import { useMemo } from 'react';
import { X, AlertCircle, AlertTriangle, Lightbulb, CheckCircle2, Wand2 } from 'lucide-react';
import { checkPaper } from '../lib/check.js';

const ICON = { error: AlertCircle, warn: AlertTriangle, tip: Lightbulb };
const WORD = { error: 'Must fix', warn: 'Should fix', tip: 'Tidy-up' };

// Side panel listing problems to fix before submitting. It re-checks as you edit.
export default function CheckPanel({ paper, setPaper, labels, pageCount, onGo, onClose }) {
  const issues = useMemo(() => checkPaper(paper, { labels, pageCount }), [paper, labels, pageCount]);
  const counts = issues.reduce((c, i) => ({ ...c, [i.level]: (c[i.level] || 0) + 1 }), {});
  const fixable = issues.filter((i) => i.fix && i.level === 'tip');

  return (
    <aside className="check-panel no-print" aria-label="Check paper">
      <div className="check-head">
        <h3>Check paper</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className="check-summary">
        {issues.length ? (
          ['error', 'warn', 'tip'].filter((l) => counts[l]).map((l) => {
            const I = ICON[l];
            return <span key={l} className={`chip ${l}`}><I size={13} /> {counts[l]} {WORD[l].toLowerCase()}</span>;
          })
        ) : (
          <span className="chip ok"><CheckCircle2 size={13} /> Nothing to fix</span>
        )}
      </div>
      <label className="check-limit">
        Page limit
        <input
          type="number" min="1" max="50" placeholder="none"
          value={paper.pageLimit || ''}
          onChange={(e) => setPaper((p) => ({ ...p, pageLimit: e.target.value ? Math.max(1, Number(e.target.value)) : null }), 'pageLimit')}
        />
        <span className="muted">{pageCount ? `now about ${pageCount} page${pageCount === 1 ? '' : 's'}` : 'count shows after the IEEE view opens'}</span>
      </label>
      {fixable.length > 1 && (
        <button className="btn small check-fixall" onClick={() => setPaper((p) => fixable.reduce((q, i) => i.fix(q), p))}>
          <Wand2 size={14} /> Fix all {fixable.length} tidy-ups
        </button>
      )}
      <ul className="check-list">
        {issues.map((i, k) => {
          const I = ICON[i.level];
          return (
            <li key={`${i.title}-${k}`} className={`check-item ${i.level}`}>
              <I size={16} className="check-icon" />
              <div className="check-body">
                <div className="check-title">{i.title}</div>
                {i.detail && <div className="check-detail">{i.detail}</div>}
                <div className="check-actions">
                  {i.target && <button className="link-btn" onClick={() => onGo(i.target)}>Go to</button>}
                  {i.fix && <button className="link-btn strong" onClick={() => setPaper(i.fix)}>{i.fixLabel || 'Fix'}</button>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="check-foot muted">Fixes can be undone with Ctrl+Z.</p>
    </aside>
  );
}
