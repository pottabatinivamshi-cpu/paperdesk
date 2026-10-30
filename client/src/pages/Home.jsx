import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, MoreVertical, Star, Copy, Pencil, Trash2, ExternalLink, FileText, Loader2, LogOut } from 'lucide-react';
import { api } from '../lib/api.js';
import { useTheme } from '../lib/theme.js';
import { blankPaper, ieeeTemplatePaper, timeAgo } from '../lib/paper.js';
import { Popover } from '../components/BlockMenu.jsx';
import { PromptModal, ConfirmModal, ThemeButton, Logo, useToast } from '../components/ui.jsx';

function Thumb({ title, words }) {
  // A small sketch of an IEEE first page.
  return (
    <div className="thumb" aria-hidden="true">
      <div className="thumb-title">{title || 'Untitled'}</div>
      <div className="thumb-authors"><i /><i /><i /></div>
      <div className="thumb-cols">
        {[0, 1].map((c) => (
          <div key={c} className="thumb-col">
            {Array.from({ length: 11 }, (_, i) => <span key={i} style={{ width: `${70 + ((i * 37 + c * 13) % 30)}%` }} />)}
          </div>
        ))}
      </div>
      <div className="thumb-words">{words.toLocaleString()} words</div>
    </div>
  );
}

export default function Home({ signedIn = false }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [theme, toggleTheme] = useTheme();
  const [docs, setDocs] = useState(null);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [creating, setCreating] = useState(false);

  const load = () => api.listDocs().then(setDocs).catch(() => setDocs([]));
  useEffect(() => {
    document.title = 'PaperDesk';
    load();
  }, []);

  const create = async (kind) => {
    setCreating(true);
    try {
      const d = kind === 'ieee'
        ? await api.createDoc('Untitled IEEE paper', ieeeTemplatePaper())
        : await api.createDoc('Untitled document', blankPaper());
      navigate(`/d/${d.id}`);
    } finally {
      setCreating(false);
    }
  };

  const shown = (docs || []).filter((d) => {
    const s = q.trim().toLowerCase();
    return !s || d.name.toLowerCase().includes(s) || d.paperTitle.toLowerCase().includes(s);
  });

  return (
    <div className="home">
      <header className="home-top">
        <div className="brand"><Logo /> <span>PaperDesk</span></div>
        <label className="search">
          <Search size={17} />
          <input placeholder="Search documents" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search documents" />
        </label>
        <ThemeButton theme={theme} toggle={toggleTheme} />
        {signedIn && (
          <button className="icon-btn" title="Sign out" aria-label="Sign out" onClick={async () => { await api.logout(); window.location.reload(); }}>
            <LogOut size={18} />
          </button>
        )}
      </header>

      <section className="start">
        <div className="start-inner">
          <h2>Start a new document</h2>
          <div className="templates">
            <button className="template" onClick={() => create('blank')} disabled={creating}>
              <div className="tpl-page blank"><span className="plus">+</span></div>
              <span>Blank document</span>
            </button>
            <button className="template" onClick={() => create('ieee')} disabled={creating}>
              <div className="tpl-page"><Thumb title="Conference Paper Title" words={0} /></div>
              <span>IEEE conference paper</span>
            </button>
          </div>
        </div>
      </section>

      <section className="doc-list">
        <div className="list-head">
          <h2>{q ? `Results for “${q}”` : 'Documents'}</h2>
        </div>
        {!docs ? (
          <div className="center-row"><Loader2 className="spin" size={18} /> Loading…</div>
        ) : !shown.length ? (
          <p className="empty">{q ? 'No documents match that search.' : 'No documents yet. Start one above.'}</p>
        ) : (
          <div className="grid">
            {shown.map((d) => (
              <div key={d.id} className="card" onClick={() => navigate(`/d/${d.id}`)} role="link" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(`/d/${d.id}`)}>
                <div className="card-thumb"><Thumb title={d.paperTitle} words={d.words} /></div>
                <div className="card-info">
                  <div className="card-name">
                    <FileText size={15} className="doc-ico" />
                    <span title={d.name}>{d.name}</span>
                    {d.starred && <Star size={13} className="star-on" fill="currentColor" />}
                  </div>
                  <div className="card-sub">Edited {timeAgo(d.updatedAt)}</div>
                </div>
                <div className="card-menu" onClick={(e) => e.stopPropagation()}>
                  <button className="icon-btn" aria-label="Document options" onClick={() => setMenu(menu === d.id ? null : d.id)}><MoreVertical size={17} /></button>
                  <Popover open={menu === d.id} onClose={() => setMenu(null)} className="card-pop">
                    <button className="menu-item" onClick={() => window.open(`/d/${d.id}`, '_blank')}><ExternalLink size={15} /> Open in new tab</button>
                    <button className="menu-item" onClick={() => { setMenu(null); setDialog({ type: 'rename', doc: d }); }}><Pencil size={15} /> Rename</button>
                    <button className="menu-item" onClick={() => { setMenu(null); setDialog({ type: 'copy', doc: d }); }}><Copy size={15} /> Make a copy</button>
                    <button className="menu-item" onClick={async () => { setMenu(null); await api.starDoc(d.id, !d.starred); load(); }}><Star size={15} /> {d.starred ? 'Unstar' : 'Star'}</button>
                    <div className="menu-sep" />
                    <button className="menu-item danger" onClick={() => { setMenu(null); setDialog({ type: 'delete', doc: d }); }}><Trash2 size={15} /> Delete</button>
                  </Popover>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {dialog?.type === 'rename' && (
        <PromptModal title="Rename document" label="Name" initial={dialog.doc.name} onClose={() => setDialog(null)}
          onSubmit={async (n) => { setDialog(null); await api.renameDoc(dialog.doc.id, n); toast('Renamed'); load(); }} />
      )}
      {dialog?.type === 'copy' && (
        <PromptModal title="Make a copy" label="Name of the copy" initial={`Copy of ${dialog.doc.name}`} confirm="Make a copy" onClose={() => setDialog(null)}
          onSubmit={async (n) => { setDialog(null); await api.copyDoc(dialog.doc.id, n); toast('Copy made', 'success'); load(); }} />
      )}
      {dialog?.type === 'delete' && (
        <ConfirmModal title="Delete this document?" message={`"${dialog.doc.name}" will be deleted for everyone who uses this site. This can't be undone.`}
          onClose={() => setDialog(null)} onConfirm={async () => { setDialog(null); await api.deleteDoc(dialog.doc.id); toast('Document deleted'); load(); }} />
      )}
    </div>
  );
}
