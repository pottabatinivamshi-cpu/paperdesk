import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Undo2, Redo2, Bold, Italic, Underline, Subscript, Superscript, RemoveFormatting, Plus, Star,
  Share2, FileText, Columns2, Cloud, CloudOff, Loader2, AlertTriangle, ChevronDown, ListChecks,
} from 'lucide-react';
import Block from '../components/Blocks.jsx';
import { TitleBlock, Authors, Abstract } from '../components/FrontMatter.jsx';
import References, { Acknowledgment } from '../components/References.jsx';
import IeeePages from '../components/IeeePages.jsx';
import { EditorContext } from '../components/EditorContext.js';
import { InsertList, Popover } from '../components/BlockMenu.jsx';
import { PromptModal, ConfirmModal, ThemeButton, Logo, useToast } from '../components/ui.jsx';
import { VersionHistory, FindReplace, LatexSource, Shortcuts, CompileError } from '../components/Dialogs.jsx';
import { api } from '../lib/api.js';
import { useTheme } from '../lib/theme.js';
import CitePicker from '../components/CitePicker.jsx';
import CheckPanel from '../components/CheckPanel.jsx';
import PasteDrop from '../components/PasteDrop.jsx';
import { withCitationsKept, sortByFirstCitation } from '../lib/cite.js';
import { useLive, applyEdits, colorFor } from '../lib/useLive.js';
import { newBlock, convertBlock, numberBlocks, paperWords, uid, blankPaper, timeAgo } from '../lib/paper.js';

// ── Undo history ─────────────────────────────────────────
const MAX_HISTORY = 200;
function historyReducer(state, action) {
  switch (action.type) {
    case 'load':
      return { paper: action.paper, past: [], future: [], key: null, at: 0, dirty: false };
    case 'set': {
      // Citations follow their references when the list changes (add, delete, reorder).
      const next = withCitationsKept(state.paper, action.fn(state.paper));
      if (next === state.paper) return state;
      const now = Date.now();
      const coalesce = action.key && action.key === state.key && now - state.at < 1500;
      return {
        paper: next,
        past: coalesce ? state.past : [...state.past, state.paper].slice(-MAX_HISTORY),
        future: [],
        key: action.key || null,
        at: now,
        dirty: true,
      };
    }
    // Someone else's edits: applied to the paper and to the undo history, so undo only ever
    // takes back your own changes. Not marked dirty: the live server already has them.
    case 'remote': {
      const f = (p) => applyEdits(p, action.edits);
      return { ...state, paper: f(state.paper), past: state.past.map(f), future: state.future.map(f), key: null };
    }
    // The server's paper on (re)connect or after a version restore.
    case 'replace':
      return { ...state, paper: action.paper, past: action.keepHistory ? state.past : [], future: action.keepHistory ? state.future : [], key: null };
    case 'undo': {
      if (!state.past.length) return state;
      const prev = state.past[state.past.length - 1];
      return { ...state, paper: prev, past: state.past.slice(0, -1), future: [state.paper, ...state.future], key: null, dirty: true };
    }
    case 'redo': {
      if (!state.future.length) return state;
      const [next, ...rest] = state.future;
      return { ...state, paper: next, past: [...state.past, state.paper], future: rest, key: null, dirty: true };
    }
    default:
      return state;
  }
}

const exec = (cmd) => document.execCommand(cmd, false, null);

function MenuBar({ menus }) {
  const [open, setOpen] = useState(null);
  return (
    <nav className="menubar" onMouseLeave={() => {}}>
      {menus.map((m) => (
        <div key={m.label} className="menu-root">
          <button
            className={`menu-top ${open === m.label ? 'open' : ''}`}
            onClick={() => setOpen(open === m.label ? null : m.label)}
            onMouseEnter={() => open && setOpen(m.label)}
          >
            {m.label}
          </button>
          <Popover open={open === m.label} onClose={() => setOpen(null)} className="menu-pop">
            {m.items.map((it, i) =>
              it === '-' ? (
                <div key={i} className="menu-sep" />
              ) : (
                <button
                  key={it.label}
                  className={`menu-item ${it.danger ? 'danger' : ''}`}
                  disabled={it.disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { setOpen(null); it.run(); }}
                >
                  {it.icon && <it.icon size={15} />}
                  <span className="mi-label">{it.label}</span>
                  {it.check !== undefined && <span className="mi-check">{it.check ? '✓' : ''}</span>}
                  {it.keys && <span className="mi-keys">{it.keys}</span>}
                </button>
              ),
            )}
          </Popover>
        </div>
      ))}
    </nav>
  );
}

export default function Editor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [theme, toggleTheme] = useTheme();

  const [doc, setDoc] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [state, dispatch] = useReducer(historyReducer, { paper: null, past: [], future: [], key: null, at: 0, dirty: false });
  const paper = state.paper;
  const [view, setView] = useState(() => localStorage.getItem('paperdesk-view') || 'edit');
  const [active, setActive] = useState(null);
  const [focus, setFocus] = useState(null);
  const [saveState, setSaveState] = useState('saved');
  const [conflict, setConflict] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [checkOpen, setCheckOpen] = useState(false);
  const [myName, setMyName] = useState(() => { try { return localStorage.getItem('paperdesk-name') || ''; } catch { return ''; } });
  const [pageCount, setPageCount] = useState(null); // from the IEEE view's last layout
  const [insertOpen, setInsertOpen] = useState(false);
  const [name, setName] = useState('');
  const revRef = useRef(null);
  const savingRef = useRef(false);
  const firstLoad = useRef(true);

  useEffect(() => {
    try { localStorage.setItem('paperdesk-view', view); } catch { /* ignore */ }
  }, [view]);

  // ── Load ───────────────────────────────────────────────
  useEffect(() => {
    let live = true;
    firstLoad.current = true;
    api.getDoc(id)
      .then((d) => {
        if (!live) return;
        setDoc(d);
        setName(d.name);
        revRef.current = d.rev;
        dispatch({ type: 'load', paper: d.paper });
        document.title = `${d.name} · PaperDesk`;
      })
      .catch((e) => live && setLoadError(e.status === 404 ? 'This document does not exist or was deleted.' : e.message));
    return () => { live = false; };
  }, [id]);

  // ── Live editing ───────────────────────────────────────
  const live = useLive({ id, paper, ready: !!doc, dispatch, name: myName, active });
  const isLive = live.status === 'live' || live.status === 'offline' || live.status === 'connecting';
  const peerBlocks = useMemo(() => {
    const m = {};
    for (const pr of live.peers) if (pr.block) (m[pr.block] ||= []).push(pr);
    return m;
  }, [live.peers]);
  const saveName = (n) => {
    const clean = n.trim().slice(0, 40);
    if (!clean) return;
    try { localStorage.setItem('paperdesk-name', clean); } catch { /* ignore */ }
    setMyName(clean);
  };

  // ── Autosave ───────────────────────────────────────────
  const save = useCallback(async (force = false) => {
    if (!paper || savingRef.current) return false;
    savingRef.current = true;
    setSaveState('saving');
    try {
      const r = await api.saveDoc(id, paper, force ? null : revRef.current);
      revRef.current = r.rev;
      setSaveState('saved');
      setDoc((d) => d && { ...d, updatedAt: r.updatedAt });
      return true;
    } catch (e) {
      if (e.status === 409) {
        setConflict(e.data.doc);
        setSaveState('conflict');
      } else {
        setSaveState('error');
      }
      return false;
    } finally {
      savingRef.current = false;
    }
  }, [id, paper]);

  useEffect(() => {
    if (!paper) return;
    if (firstLoad.current) { firstLoad.current = false; return; }
    if (!state.dirty || conflict) return;
    if (live.status !== 'unavailable') return; // live editing saves through the server
    setSaveState('unsaved');
    const t = setTimeout(() => save(), 1000);
    return () => clearTimeout(t);
  }, [paper]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const warn = (e) => {
      const pending = live.status === 'unavailable' ? saveState === 'unsaved' || saveState === 'saving' : live.saved === 'saving' || live.status === 'offline';
      if (pending) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saveState, live.saved, live.status]);

  // ── Paper operations ───────────────────────────────────
  const setPaper = useCallback((fn, key) => dispatch({ type: 'set', fn, key }), []);
  const requestFocus = (f) => setFocus({ ...f, n: Date.now() });
  // Visible characters in a piece of block HTML (what a caret offset counts).
  const textOf = (html) => { const d = document.createElement('div'); d.innerHTML = html || ''; return d.textContent; };
  const textLength = (html) => textOf(html).length;
  const escapeHtml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const blocksOf = (p) => p.blocks;
  const mapBlocks = (fn) => setPaper((p) => ({ ...p, blocks: fn(p.blocks) }));

  const focusPartFor = (b, atEnd = true) => {
    if (b.type === 'list') return { id: b.id, part: `item-${atEnd ? b.items.length - 1 : 0}`, atEnd };
    if (b.type === 'figure' || b.type === 'table') return { id: b.id, part: 'caption', atEnd };
    if (b.type === 'equation') return null;
    return { id: b.id, part: 'main', atEnd };
  };

  const ed = {
    view,
    paper,
    active,
    setActive,
    focus,
    requestFocus,
    reportPages: setPageCount,
    peerBlocks,
    labels: useMemo(() => (paper ? numberBlocks(paper.blocks) : {}), [paper]),
    setPaper,
    // Text edits pass a key so typing in one field merges into one undo step.
    update(bid, patch, key, f) {
      setPaper((p) => ({ ...p, blocks: p.blocks.map((b) => (b.id === bid ? { ...b, ...patch } : b)) }), key);
      if (f) requestFocus(f);
    },
    insertAfter(bid, kind) {
      const nb = typeof kind === 'string' ? newBlock(kind) : kind;
      mapBlocks((bs) => {
        const i = bid ? bs.findIndex((b) => b.id === bid) : bs.length - 1;
        const n = [...bs];
        n.splice(i + 1, 0, nb);
        return n;
      });
      setActive(nb.id);
      const f = focusPartFor(nb, false);
      if (f) requestFocus(f);
      return nb;
    },
    // Put several blocks after bid (or at the end) and move the caret to the last one.
    insertBlocksAfter(bid, nbs) {
      if (!nbs.length) return;
      mapBlocks((bs) => {
        const i = bid ? bs.findIndex((b) => b.id === bid) : bs.length - 1;
        const n = [...bs];
        n.splice((i < 0 ? bs.length - 1 : i) + 1, 0, ...nbs);
        return n;
      });
      const last = nbs[nbs.length - 1];
      const f = focusPartFor(last, true);
      if (f) requestFocus(f);
      else { document.activeElement?.blur?.(); setActive(last.id); }
    },
    // Pasted blocks go in at the caret of paragraph bid: the text before the caret joins the
    // first pasted paragraph, the text after it joins the last one, as in Google Docs.
    pasteBlocks(bid, nbs, before, after) {
      const list = nbs.map((b) => ({ ...b }));
      let head = before || '';
      if (list[0]?.type === 'paragraph') head += list.shift().html;
      const last = list[list.length - 1];
      let focus = null;
      if (last?.type === 'paragraph') {
        focus = { id: last.id, part: 'main', atEnd: true, offset: textLength(last.html) };
        last.html += after || '';
      } else if (!list.length) {
        focus = { id: bid, part: 'main', atEnd: true, offset: textLength(head) };
        head += after || '';
      } else if (textOf(after || '').trim()) {
        const tail = { id: uid(), type: 'paragraph', html: after };
        list.push(tail);
        focus = { id: tail.id, part: 'main', atEnd: false, offset: 0 };
      }
      const keepHead = !!textOf(head).trim() || !list.length;
      mapBlocks((bs) => bs.flatMap((b) => (b.id === bid ? [...(keepHead ? [{ ...b, html: head }] : []), ...list] : [b])));
      const f = focus || focusPartFor(list[list.length - 1], true);
      if (f) requestFocus(f);
      else { document.activeElement?.blur?.(); setActive(list[list.length - 1].id); }
    },
    // Several pasted lines into reference rid: one reference per line.
    pasteReferences(rid, lines, before, after) {
      const made = lines.map((t, k) => ({ id: k === 0 ? rid : uid(), text: t }));
      made[0].text = (before || '') + made[0].text;
      const lastText = made[made.length - 1].text;
      made[made.length - 1].text += after || '';
      setPaper((p) => ({ ...p, references: p.references.flatMap((r) => (r.id === rid ? made : [r])) }));
      requestFocus({ id: made[made.length - 1].id, part: 'main', atEnd: true, offset: textLength(lastText) });
    },
    split(bid, before, after) {
      const nb = { id: uid(), type: 'paragraph', html: after };
      mapBlocks((bs) => {
        const i = bs.findIndex((b) => b.id === bid);
        const n = bs.map((b) => (b.id === bid ? { ...b, html: before } : b));
        n.splice(i + 1, 0, nb);
        return n;
      });
      requestFocus({ id: nb.id, part: 'main', atEnd: false });
    },
    // Backspace with the caret at the very start of a block, as in Google Docs:
    // an empty block disappears; otherwise its text joins the block above (paragraph, heading
    // or the last list item) with the caret at the join. Above a figure, table or equation it
    // selects that object, so a second Backspace deletes it. A heading at the very top just
    // turns into normal text.
    backspaceAtStart(bid) {
      const bs = blocksOf(paper);
      const i = bs.findIndex((b) => b.id === bid);
      const cur = bs[i];
      const prev = bs[i - 1];
      const isHeading = (b) => ['section', 'subsection', 'subsubsection'].includes(b.type);
      const curHtml = isHeading(cur) ? escapeHtml(cur.text || '') : cur.html || '';
      const empty = !curHtml.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
      if (!prev) {
        if (isHeading(cur)) { this.convert(bid, 'paragraph'); return true; }
        return false;
      }
      if (empty) {
        mapBlocks((x) => x.filter((b) => b.id !== bid));
        const f = focusPartFor(prev, true);
        if (f) requestFocus(f);
        else { document.activeElement?.blur?.(); setActive(prev.id); }
        return true;
      }
      if (prev.type === 'paragraph') {
        const joinAt = textLength(prev.html);
        mapBlocks((x) => x.filter((b) => b.id !== bid).map((b) => (b.id === prev.id ? { ...b, html: (b.html || '') + curHtml } : b)));
        requestFocus({ id: prev.id, part: 'main', atEnd: true, offset: joinAt });
        return true;
      }
      if (isHeading(prev)) {
        const joinAt = (prev.text || '').length;
        const add = textOf(curHtml);
        mapBlocks((x) => x.filter((b) => b.id !== bid).map((b) => (b.id === prev.id ? { ...b, text: (b.text || '') + add } : b)));
        requestFocus({ id: prev.id, part: 'main', atEnd: true, offset: joinAt });
        return true;
      }
      if (prev.type === 'list' && prev.items?.length) {
        const k = prev.items.length - 1;
        const joinAt = textLength(prev.items[k]);
        mapBlocks((x) => x.filter((b) => b.id !== bid).map((b) => (b.id === prev.id ? { ...b, items: b.items.map((it, j) => (j === k ? it + curHtml : it)) } : b)));
        requestFocus({ id: prev.id, part: `item-${k}`, atEnd: true, offset: joinAt });
        return true;
      }
      // Figure, table or equation above: select it.
      document.activeElement?.blur?.();
      setActive(prev.id);
      return true;
    },
    remove(bid) {
      mapBlocks((bs) => {
        const n = bs.filter((b) => b.id !== bid);
        return n.length ? n : [newBlock('paragraph')];
      });
      setActive(null);
    },
    move(bid, d) {
      mapBlocks((bs) => {
        const i = bs.findIndex((b) => b.id === bid);
        const j = i + d;
        if (j < 0 || j >= bs.length) return bs;
        const n = [...bs];
        [n[i], n[j]] = [n[j], n[i]];
        return n;
      });
    },
    duplicate(bid) {
      mapBlocks((bs) => {
        const i = bs.findIndex((b) => b.id === bid);
        const n = [...bs];
        n.splice(i + 1, 0, { ...structuredClone(bs[i]), id: uid() });
        return n;
      });
    },
    convert(bid, kind) {
      mapBlocks((bs) => bs.map((b) => (b.id === bid ? convertBlock(b, kind) : b)));
      requestFocus({ id: bid, part: kind === 'list' || kind === 'olist' ? 'item-0' : 'main', atEnd: true });
    },
  };

  const activeBlock = paper?.blocks.find((b) => b.id === active);
  const words = useMemo(() => (paper ? paperWords(paper) : 0), [paper]);

  // ── Document actions ───────────────────────────────────
  const flush = async () => {
    if (saveState === 'saved') return true;
    return save();
  };
  const rename = async (n) => {
    const clean = n.trim() || 'Untitled document';
    setName(clean);
    if (clean === doc.name) return;
    await api.renameDoc(id, clean);
    setDoc((d) => ({ ...d, name: clean }));
    document.title = `${clean} · PaperDesk`;
    toast('Renamed');
  };
  const makeCopy = async (n) => {
    await flush();
    const c = await api.copyDoc(id, n);
    toast(`Opened "${c.name}"`);
    navigate(`/d/${c.id}`);
  };
  const newDoc = async () => {
    const d = await api.createDoc('Untitled document', blankPaper());
    window.open(`/d/${d.id}`, '_blank');
  };
  const downloadZip = async () => {
    await flush();
    window.location.href = `/api/docs/${id}/latex`;
    toast('Downloading the LaTeX project for Overleaf');
  };
  const downloadPdf = async () => {
    await flush();
    const done = toast('Compiling with the IEEE template… this takes about 20 seconds', 'info', 0);
    try {
      const res = await fetch(`/api/docs/${id}/pdf`);
      done();
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setDialog({ type: 'compileError', error: data.error, log: data.log });
        return;
      }
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(doc.name || 'paper').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '_')}_IEEE.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast('PDF downloaded', 'success');
    } catch (e) {
      done();
      setDialog({ type: 'compileError', error: e.message });
    }
  };
  // Print only once the IEEE pages are fully laid out: no measuring pass in progress, every
  // image loaded, and the page count steady for a moment. Printing a half-built layout is
  // what produced broken PDFs.
  const printIeee = () => {
    setView('ieee');
    setActive(null);
    document.activeElement?.blur?.();
    const started = Date.now();
    let last = '';
    let steady = 0;
    const check = () => {
      const pages = document.querySelectorAll('.ieee-pages .page.ieee:not(.pool)');
      const busy = document.querySelector('.page.measuring, .page.pool') || [...document.querySelectorAll('.ieee-pages img')].some((im) => !im.complete);
      const sig = `${pages.length}:${document.querySelectorAll('.ieee-pages .piece').length}`;
      steady = !busy && pages.length && sig === last ? steady + 1 : 0;
      last = sig;
      if (steady >= 3 || Date.now() - started > 8000) window.print();
      else setTimeout(check, 150);
    };
    setTimeout(check, 200);
  };
  // Scroll to something the checker found and flash it.
  const goTo = (target) => {
    if (target === 'ieee') { setView('ieee'); return; }
    const sel = {
      title: '.paper-title', abstract: '.front-abstract, [data-item="abstract"]', refs: '.references', ack: '.ack',
    }[target] || `[data-block="${CSS.escape(target)}"]`;
    const el = document.querySelector(`.canvas ${sel.split(', ').join(', .canvas ')}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (paper.blocks.some((b) => b.id === target)) setActive(target);
    // An animation, not a class: selecting the block re-renders its className.
    el.animate?.([
      { boxShadow: '0 0 0 4px rgba(255,196,0,.7)', backgroundColor: 'rgba(255,220,80,.28)' },
      { boxShadow: '0 0 0 4px rgba(255,196,0,.7)', backgroundColor: 'rgba(255,220,80,.28)', offset: 0.35 },
      { boxShadow: '0 0 0 4px rgba(255,196,0,0)', backgroundColor: 'rgba(255,220,80,0)' },
    ], { duration: 1600, easing: 'ease-out' });
  };
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast('Link copied. Anyone who can open this site can edit the document.', 'success');
    } catch {
      toast(window.location.href);
    }
  };
  const toggleStar = async () => {
    const s = !doc.starred;
    setDoc((d) => ({ ...d, starred: s }));
    await api.starDoc(id, s);
  };
  // Latest values for the window key handler below, which is registered once.
  const activeRef = useRef(null);
  const removeRef = useRef(null);
  const moveRef = useRef(null);
  activeRef.current = activeBlock || null;
  removeRef.current = ed.remove;
  moveRef.current = ed.move;
  const insertBlock = (kind) => ed.insertAfter(active && paper.blocks.some((b) => b.id === active) ? active : null, kind);

  // ── Keyboard shortcuts ─────────────────────────────────
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const inField = e.target.isContentEditable || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT';
      const sel = activeRef.current;
      // A selected figure, table or equation: Delete or Backspace removes it, as in Google Docs.
      if (!mod && !inField && (e.key === 'Delete' || e.key === 'Backspace') && sel && ['figure', 'table', 'equation'].includes(sel.type)) {
        e.preventDefault();
        removeRef.current(sel.id);
        return;
      }
      // Alt+Shift+Up/Down moves the current block.
      if (e.altKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && sel) {
        e.preventDefault();
        moveRef.current(sel.id, e.key === 'ArrowUp' ? -1 : 1);
        return;
      }
      if (!mod) return;
      const inTextarea = e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT';
      const k = e.key.toLowerCase();
      if (k === 'z' && !inTextarea) { e.preventDefault(); dispatch({ type: e.shiftKey ? 'redo' : 'undo' }); }
      else if (k === 'y' && !inTextarea) { e.preventDefault(); dispatch({ type: 'redo' }); }
      else if (k === 's') { e.preventDefault(); save(); }
      else if (k === 'p') { e.preventDefault(); printIeee(); }
      else if (k === 'k' && e.altKey) { e.preventDefault(); setCheckOpen((o) => !o); }
      else if (k === 'h' || (k === 'f' && e.shiftKey)) { e.preventDefault(); setDialog({ type: 'find' }); }
      else if (k === 'e' && e.shiftKey) { e.preventDefault(); setView((v) => (v === 'edit' ? 'ieee' : 'edit')); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (loadError) {
    return (
      <div className="center-msg">
        <AlertTriangle size={28} />
        <p>{loadError}</p>
        <Link className="btn primary" to="/">Back to documents</Link>
      </div>
    );
  }
  if (!paper || !doc) return <div className="center-msg"><Loader2 className="spin" size={26} /><p>Opening document…</p></div>;

  // What the save indicator shows: live editing state, or ordinary saving as a fallback.
  const shown = live.status === 'unavailable' ? saveState
    : live.status === 'offline' ? 'offline'
      : live.status === 'connecting' ? 'connecting'
        : live.saved === 'saved' ? 'saved' : 'saving';
  const status = {
    offline: [CloudOff, 'Offline. Reconnecting; your changes will sync'],
    connecting: [Loader2, 'Connecting…'],
    saved: [Cloud, live.status === 'live' ? 'Saved' : `Saved ${timeAgo(doc.updatedAt)}`],
    unsaved: [Cloud, 'Unsaved changes'],
    saving: [Loader2, 'Saving…'],
    error: [CloudOff, 'Could not save. Retrying when you edit again'],
    conflict: [AlertTriangle, 'Changed elsewhere'],
  }[shown];

  const menus = [
    {
      label: 'File',
      items: [
        { label: 'New document', run: newDoc },
        { label: 'Open documents', run: () => navigate('/') },
        { label: 'Make a copy', run: () => setDialog({ type: 'copy' }) },
        { label: 'Rename', run: () => setDialog({ type: 'rename' }) },
        '-',
        { label: 'Version history', run: () => setDialog({ type: 'history' }) },
        { label: 'Name current version', run: () => setDialog({ type: 'nameVersion' }) },
        '-',
        { label: 'Download IEEE PDF (compiled)', run: downloadPdf },
        { label: 'Download LaTeX project (.zip)', run: downloadZip },
        { label: 'View LaTeX source', run: () => flush().then(() => setDialog({ type: 'latex' })) },
        { label: 'Print / save as PDF (browser)', keys: 'Ctrl+P', run: printIeee },
        '-',
        { label: 'Delete document', danger: true, run: () => setDialog({ type: 'delete' }) },
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: 'Undo', keys: 'Ctrl+Z', disabled: !state.past.length, run: () => dispatch({ type: 'undo' }) },
        { label: 'Redo', keys: 'Ctrl+Y', disabled: !state.future.length, run: () => dispatch({ type: 'redo' }) },
        '-',
        { label: 'Find and replace', keys: 'Ctrl+H', run: () => setDialog({ type: 'find' }) },
        { label: 'Save now', keys: 'Ctrl+S', run: () => save() },
        '-',
        { label: 'Move block up', keys: 'Alt+Shift+↑', disabled: !activeBlock, run: () => ed.move(active, -1) },
        { label: 'Move block down', keys: 'Alt+Shift+↓', disabled: !activeBlock, run: () => ed.move(active, 1) },
        { label: 'Duplicate block', disabled: !activeBlock, run: () => ed.duplicate(active) },
        { label: 'Delete block', disabled: !activeBlock, danger: true, run: () => ed.remove(active) },
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'Edit layout (one column)', check: view === 'edit', run: () => setView('edit') },
        { label: 'IEEE layout (two columns)', check: view === 'ieee', run: () => setView('ieee') },
        '-',
        { label: theme === 'dark' ? 'Light mode' : 'Dark mode', run: toggleTheme },
      ],
    },
    {
      label: 'Insert',
      items: [
        ['paragraph', 'Paragraph'], ['section', 'Section'], ['subsection', 'Subsection'], ['subsubsection', 'Sub-subsection'],
        ['list', 'Bulleted list'], ['olist', 'Numbered list'], ['equation', 'Equation'], ['figure', 'Figure'], ['table', 'Table'],
      ].map(([k, label]) => ({ label, run: () => insertBlock(k) }))
        .concat(['-', {
          label: 'Reference',
          run: () => setPaper((p) => ({ ...p, references: [...p.references, { id: uid(), text: '' }] })),
        }]),
    },
    {
      label: 'Tools',
      items: [
        { label: 'Check paper', keys: 'Ctrl+Alt+K', check: checkOpen, run: () => setCheckOpen((o) => !o) },
        { label: 'Number references in citation order', run: () => setPaper((p) => sortByFirstCitation(p)) },
      ],
    },
    {
      label: 'Help',
      items: [{ label: 'Keyboard shortcuts', run: () => setDialog({ type: 'keys' }) }],
    },
  ];

  const StatusIcon = status[0];
  const turnInto = activeBlock && ['paragraph', 'section', 'subsection', 'subsubsection', 'list'].includes(activeBlock.type)
    ? (activeBlock.type === 'list' && activeBlock.ordered ? 'olist' : activeBlock.type)
    : '';

  return (
    <EditorContext.Provider value={ed}>
      <div className={`editor-shell view-${view} ${checkOpen ? 'with-panel' : ''}`}>
        <header className="topbar no-print">
          <Link to="/" className="home-link" title="All documents"><Logo /></Link>
          <div className="doc-meta">
            <div className="doc-name-row">
              <input
                className="doc-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => rename(name)}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                aria-label="Document name"
                size={Math.max(8, Math.min(48, name.length + 1))}
              />
              <button className={`icon-btn star ${doc.starred ? 'on' : ''}`} onClick={toggleStar} title={doc.starred ? 'Unstar' : 'Star'}>
                <Star size={16} fill={doc.starred ? 'currentColor' : 'none'} />
              </button>
              <span className={`save-state ${shown}`} title={status[1]}>
                <StatusIcon size={14} className={shown === 'saving' || shown === 'connecting' ? 'spin' : ''} /> <span className="save-text">{status[1]}</span>
              </span>
            </div>
            <MenuBar menus={menus} />
          </div>
          <div className="top-actions">
            {live.status === 'live' && (
              <div className="peers" title={live.peers.length ? `Also here: ${live.peers.map((x) => x.name).join(', ')}` : 'Only you are editing right now'}>
                {live.peers.slice(0, 5).map((pr) => (
                  <span key={pr.cid} className="peer-dot" style={{ background: pr.color }} title={`${pr.name}${pr.block ? ' (editing)' : ''}`}>
                    {pr.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
                  </span>
                ))}
                {live.peers.length > 5 && <span className="peer-dot more">+{live.peers.length - 5}</span>}
                <button className="peer-me" onClick={() => setDialog({ type: 'myName' })} title="Change the name co-authors see">
                  <span className="peer-dot" style={{ background: colorFor(myName || '?') }}>{(myName || '?').slice(0, 1).toUpperCase()}</span>
                </button>
              </div>
            )}
            <ThemeButton theme={theme} toggle={toggleTheme} />
            <button className="btn primary share" onClick={share}><Share2 size={15} /> Share</button>
          </div>
        </header>

        <div className="toolbar no-print" onMouseDown={(e) => e.target.closest('button') && e.preventDefault()}>
          <button className="tool" title="Undo (Ctrl+Z)" disabled={!state.past.length} onClick={() => dispatch({ type: 'undo' })}><Undo2 size={17} /></button>
          <button className="tool" title="Redo (Ctrl+Y)" disabled={!state.future.length} onClick={() => dispatch({ type: 'redo' })}><Redo2 size={17} /></button>
          <span className="tool-sep" />
          <select
            className="tool-select"
            value={turnInto}
            disabled={!turnInto}
            onChange={(e) => ed.convert(activeBlock.id, e.target.value)}
            title="Block style"
          >
            <option value="" disabled>Style</option>
            <option value="paragraph">Normal text</option>
            <option value="section">Section</option>
            <option value="subsection">Subsection</option>
            <option value="subsubsection">Sub-subsection</option>
            <option value="list">Bulleted list</option>
            <option value="olist">Numbered list</option>
          </select>
          <span className="tool-sep" />
          <button className="tool" title="Bold (Ctrl+B)" onClick={() => exec('bold')}><Bold size={17} /></button>
          <button className="tool" title="Italic (Ctrl+I)" onClick={() => exec('italic')}><Italic size={17} /></button>
          <button className="tool" title="Underline (Ctrl+U)" onClick={() => exec('underline')}><Underline size={17} /></button>
          <button className="tool" title="Subscript" onClick={() => exec('subscript')}><Subscript size={17} /></button>
          <button className="tool" title="Superscript" onClick={() => exec('superscript')}><Superscript size={17} /></button>
          <button className="tool" title="Clear formatting" onClick={() => exec('removeFormat')}><RemoveFormatting size={17} /></button>
          <span className="tool-sep" />
          <div className="menu-root">
            <button className="tool wide" onClick={() => setInsertOpen((o) => !o)} title="Insert a block below the selected one">
              <Plus size={16} /> Insert <ChevronDown size={14} />
            </button>
            <Popover open={insertOpen} onClose={() => setInsertOpen(false)} className="menu-pop">
              <InsertList onPick={(k) => { insertBlock(k); setInsertOpen(false); }} />
            </Popover>
          </div>
          <div className="tool-spacer" />
          <div className="segmented" role="tablist" aria-label="Layout">
            <button className={view === 'edit' ? 'on' : ''} onClick={() => setView('edit')} role="tab" aria-selected={view === 'edit'}>
              <FileText size={15} /> Edit
            </button>
            <button className={view === 'ieee' ? 'on' : ''} onClick={() => setView('ieee')} role="tab" aria-selected={view === 'ieee'}>
              <Columns2 size={15} /> IEEE
            </button>
          </div>
          <button className={`tool wide check-btn ${checkOpen ? 'on' : ''}`} onClick={() => setCheckOpen((o) => !o)} title="Check the paper before submitting (Ctrl+Alt+K)">
            <ListChecks size={16} /> Check
          </button>
          <span className="word-count">{words.toLocaleString()} words</span>
        </div>

        {conflict && (
          <div className="banner warn no-print">
            <AlertTriangle size={16} />
            <span>Someone else saved this document while you were editing. Your latest changes are not saved yet.</span>
            <button className="btn" onClick={() => { revRef.current = conflict.rev; dispatch({ type: 'load', paper: conflict.paper }); setDoc(conflict); setConflict(null); setSaveState('saved'); firstLoad.current = true; }}>Load their version</button>
            <button className="btn primary" onClick={async () => { setConflict(null); await save(true); }}>Keep mine</button>
          </div>
        )}

        <main className="canvas" onMouseDown={(e) => e.target === e.currentTarget && setActive(null)}>
          {view === 'ieee' ? (
            <IeeePages />
          ) : (
            <article className="page plain">
              <div className="front">
                <TitleBlock />
                <Authors />
              </div>
              <div className="body-cols">
                <Abstract />
                {paper.blocks.map((b, i) => (
                  <Block key={b.id} block={b} index={i} total={paper.blocks.length} />
                ))}
                <Acknowledgment />
                <References />
              </div>
            </article>
          )}
        </main>
      </div>

      {dialog?.type === 'rename' && <PromptModal title="Rename document" label="Name" initial={name} onClose={() => setDialog(null)} onSubmit={(n) => { setDialog(null); rename(n); }} />}
      {dialog?.type === 'copy' && <PromptModal title="Make a copy" label="Name of the copy" initial={`Copy of ${name}`} confirm="Make a copy" onClose={() => setDialog(null)} onSubmit={(n) => { setDialog(null); makeCopy(n); }} />}
      {dialog?.type === 'nameVersion' && <PromptModal title="Name current version" label="Version name" initial="Draft for review" onClose={() => setDialog(null)} onSubmit={async (n) => { setDialog(null); await flush(); await api.nameVersion(id, n); toast('Version saved', 'success'); }} />}
      {dialog?.type === 'delete' && (
        <ConfirmModal
          title="Delete this document?"
          message={`"${name}" will be deleted for everyone who uses this site. This can't be undone.`}
          onClose={() => setDialog(null)}
          onConfirm={async () => { await api.deleteDoc(id); toast('Document deleted'); navigate('/'); }}
        />
      )}
      {dialog?.type === 'history' && (
        <VersionHistory
          docId={id}
          onClose={() => setDialog(null)}
          onRestored={(d) => { revRef.current = d.rev; firstLoad.current = true; dispatch({ type: 'load', paper: d.paper }); setDoc(d); setDialog(null); toast('Version restored', 'success'); }}
          flush={flush}
        />
      )}
      {((live.status === 'live' && !myName && live.peers.length > 0) || dialog?.type === 'myName') && (
        <PromptModal
          title="What's your name?"
          label="Shown to co-authors editing this paper with you"
          initial={myName}
          confirm="Continue"
          onClose={() => { if (!myName) saveName('Co-author'); setDialog(null); }}
          onSubmit={(n) => { saveName(n || 'Co-author'); setDialog(null); }}
        />
      )}
      {checkOpen && <CheckPanel paper={paper} setPaper={setPaper} labels={ed.labels} pageCount={pageCount} onGo={goTo} onClose={() => setCheckOpen(false)} />}
      {dialog?.type === 'find' && <FindReplace paper={paper} setPaper={setPaper} onClose={() => setDialog(null)} />}
      {dialog?.type === 'latex' && <LatexSource docId={id} onClose={() => setDialog(null)} />}
      {dialog?.type === 'keys' && <Shortcuts onClose={() => setDialog(null)} />}
      {dialog?.type === 'compileError' && <CompileError error={dialog.error} log={dialog.log} onZip={downloadZip} onClose={() => setDialog(null)} />}
      <CitePicker />
      <PasteDrop toast={toast} />
    </EditorContext.Provider>
  );
}
