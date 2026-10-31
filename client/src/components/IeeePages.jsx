import { useLayoutEffect, useRef, useState, useEffect } from 'react';
import Block from './Blocks.jsx';
import { TitleBlock, Authors, Abstract } from './FrontMatter.jsx';
import References, { Acknowledgment } from './References.jsx';
import { useEditor } from './EditorContext.js';

// IEEEtran conference geometry on US Letter, in CSS pixels (96 per inch).
const IN = 96;
const BODY_H = (11 - 0.75 - 1) * IN; // 9.25in of text height
const FUDGE = 1; // rounding room; heights below are measured, not guessed

// Blocks that may break between lines and carry on in the next column or page.
const BREAKABLE = new Set(['paragraph', 'list', 'abstract', 'ack', 'refs']);

function itemsOf(paper) {
  const items = [{ key: 'abstract', kind: 'abstract' }];
  paper.blocks.forEach((b, i) => items.push({ key: b.id, kind: b.type, block: b, index: i, wide: (b.type === 'figure' || b.type === 'table') && !!b.wide }));
  if ((paper.acknowledgment || '').trim()) items.push({ key: 'ack', kind: 'ack' });
  const n = (paper.references || []).length;
  if (n > 1) {
    for (let r = 0; r < n; r++) items.push({ key: `refs:${r}`, kind: 'refs', ref: r, first: r === 0, last: r === n - 1 });
  } else items.push({ key: 'refs', kind: 'refs' });
  return items;
}

// Height of an item and the vertical position of each of its text lines, relative to its top.
// Every item is drawn whole at its real width (pieces are clipped windows onto it), so these
// numbers are the same wherever the item ends up on the page.
function measure(el) {
  const box = el.getBoundingClientRect();
  const rects = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('.no-print, .block-gutter') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let node;
  while ((node = walker.nextNode())) {
    if (!node.length || !node.data.trim()) continue;
    const r = document.createRange();
    r.selectNodeContents(node);
    for (const rc of r.getClientRects()) if (rc.width && rc.height) rects.push([rc.top - box.top, rc.bottom - box.top]);
  }
  rects.sort((a, b) => a[0] - b[0]);
  const lines = [];
  for (const [t, b] of rects) {
    const last = lines[lines.length - 1];
    if (last && t < last.bottom - 2) last.bottom = Math.max(last.bottom, b);
    else lines.push({ top: t, bottom: b });
  }
  return { h: box.height, lines };
}

// Lay the items out page by page and column by column, the way IEEEtran does:
//  - text fills a column, then the next; a paragraph can break between any two lines,
//    including from the bottom of one page to the top of the next;
//  - a figure or table that doesn't fit waits for the next column while the text after it
//    fills the gap (a float), and a both-columns one waits for the top of the next page.
// A page is { wides: [key], cols: [[piece], [piece]] }; a piece is { key, s, e } showing
// the slice s..e (in px) of that item, or the whole item when s and e are left out.
function paginate(items, m, firstH) {
  const pages = [];
  let page;
  let H;
  let col;
  let used;
  const queue = [];
  const newPage = (first) => {
    page = { wides: [], cols: [[], []] };
    pages.push(page);
    H = first ? firstH : BODY_H;
    col = 0;
    used = 0;
  };
  newPage(true);
  const cap = () => H - FUDGE;
  const pageTop = () => col === 0 && used === 0 && !page.cols[0].length;
  const isFloat = (it) => it.kind === 'figure' || it.kind === 'table';
  const put = (piece, h) => { page.cols[col].push(piece); used += h; };

  const MIN_COL = 40; // a column with less room than this (under a tall band) is skipped
  // Place waiting floats: both-columns ones only at the top of a page (and only while some
  // room stays for text), one-column ones wherever they fit. Each kind keeps its own order.
  const flush = () => {
    for (let q = 0; q < queue.length;) {
      const it = queue[q];
      const { h } = m.get(it.key);
      if (it.wide && pageTop() && (!page.wides.length || H - h >= 120)) {
        page.wides.push(it.key);
        H = Math.max(0, H - h);
        queue.splice(q, 1);
      } else if (it.wide) {
        break; // later wide ones wait behind this one
      } else q++;
    }
    for (let q = 0; q < queue.length;) {
      const it = queue[q];
      if (it.wide) { q++; continue; }
      const { h } = m.get(it.key);
      if (cap() < MIN_COL) break;
      if (used + h <= cap()) put({ key: it.key }, h);
      else if (used === 0) put({ key: it.key, s: 0, e: cap() }, cap()); // taller than a column
      else break;
      queue.splice(q, 1);
    }
  };
  const nextCol = () => {
    if (col === 0) { col = 1; used = 0; } else newPage(false);
    flush();
  };
  // Put out waiting floats before the paper moves on. Before the references only the
  // one-column ones are forced out; both-columns ones go to the next page top as in LaTeX.
  const drain = (all) => {
    for (let guard = 0; guard < 400; guard++) {
      const left = queue.filter((it) => all || !it.wide).length;
      if (!left) return;
      flush();
      if (queue.filter((it) => all || !it.wide).length === left) nextCol();
    }
  };

  const place = (it) => {
    const { h, lines } = m.get(it.key);
    const breakable = BREAKABLE.has(it.kind) && lines.length > 1;
    let s = 0;
    for (let guard = 0; guard < 400; guard++) {
      if (used === 0 && cap() < MIN_COL) { nextCol(); continue; }
      const avail = cap() - used;
      if (h - s <= avail) {
        put(s === 0 ? { key: it.key } : { key: it.key, s, e: h }, h - s);
        return;
      }
      if (breakable) {
        // The last line that still fits in this column.
        let j = -1;
        for (let k = 0; k < lines.length; k++) {
          if (lines[k].top < s - 1) continue;
          if (lines[k].bottom - s <= avail) j = k;
          else break;
        }
        if (j >= 0 && j < lines.length - 1) {
          put({ key: it.key, s, e: lines[j].bottom }, lines[j].bottom - s);
          s = lines[j + 1].top;
          nextCol();
          continue;
        }
      } else if (s === 0 && isFloat(it) && used > 0) {
        queue.push(it); // wait for the next column; the text after it fills this one
        return;
      }
      if (used === 0) {
        // Taller than an empty column: show what fits and move on.
        put(s === 0 ? { key: it.key, s: 0, e: avail } : { key: it.key, s, e: s + avail }, avail);
        nextCol();
        return;
      }
      nextCol();
    }
  };

  items.forEach((it, i) => {
    if ((it.kind === 'refs' || it.kind === 'ack') && items[i - 1]?.kind !== 'refs') drain(false);
    if (it.wide) {
      queue.push(it);
      if (pageTop()) flush();
      return;
    }
    if (isFloat(it) && queue.some((q) => !q.wide)) { queue.push(it); return; } // keep figures in order
    place(it);
  });
  drain(true);
  while (pages.length > 1 && !pages[pages.length - 1].wides.length && !pages[pages.length - 1].cols.some((c) => c.length)) pages.pop();
  return pages;
}

// Remember where the caret is, so a block that moves to another column keeps it.
function saveCaret() {
  const sel = window.getSelection();
  const el = document.activeElement;
  if (!sel?.rangeCount || !el?.classList?.contains('editable')) return null;
  const host = el.closest('[data-item],[data-cont]');
  if (!host) return null;
  const all = [...host.querySelectorAll('.editable')];
  const pre = document.createRange();
  pre.selectNodeContents(el);
  const r = sel.getRangeAt(0);
  pre.setEnd(r.startContainer, r.startOffset);
  return { item: host.dataset.item || host.dataset.cont, idx: all.indexOf(el), offset: pre.toString().length };
}

function restoreCaret(saved) {
  if (!saved) return;
  // Prefer the piece of the block that holds that point of the text.
  const hosts = [...document.querySelectorAll(`[data-item="${CSS.escape(saved.item)}"],[data-cont="${CSS.escape(saved.item)}"]`)];
  if (!hosts.length) return;
  let target = null;
  let textNode = null;
  let offset = 0;
  for (const host of hosts) {
    const el = host.querySelectorAll('.editable')[saved.idx];
    if (!el) continue;
    let left = saved.offset;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    let found = null;
    while ((node = walker.nextNode())) {
      if (left <= node.length) { found = node; break; }
      left -= node.length;
    }
    const clip = host.closest('.piece')?.getBoundingClientRect();
    if (found && clip) {
      const rr = document.createRange();
      rr.setStart(found, left);
      rr.collapse(true);
      const pos = rr.getClientRects()[0] || found.parentElement.getBoundingClientRect();
      const inside = pos.top >= clip.top - 1 && pos.bottom <= clip.bottom + 1;
      if (inside || !target) { target = el; textNode = found; offset = left; }
      if (inside) break;
    } else if (!target) target = el;
  }
  if (!target || document.activeElement === target) return;
  target.focus();
  if (!textNode) return;
  const r = document.createRange();
  r.setStart(textNode, offset);
  r.collapse(true);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

function Content({ it, total }) {
  if (it.kind === 'abstract') return <Abstract />;
  if (it.kind === 'ack') return <Acknowledgment />;
  if (it.kind === 'refs') {
    return it.ref === undefined ? <References /> : <References from={it.ref} to={it.ref + 1} first={it.first} last={it.last} />;
  }
  return <Block block={it.block} index={it.index} total={total} />;
}

// One window onto an item. The first piece of each item carries data-item (it is what gets
// measured); later pieces are copies shifted up so they start where the last one stopped.
function Piece({ it, piece, total }) {
  const split = piece.s !== undefined;
  const first = !split || piece.s === 0;
  const attrs = first ? { 'data-item': it.key } : { 'data-cont': it.key };
  return (
    <div className={`piece ${split ? 'split' : ''} ${first ? '' : 'cont'}`} style={split ? { height: `${piece.e - piece.s}px` } : undefined}>
      <div {...attrs} className={`flow-item ${it.wide ? 'span-all' : ''}`} style={split && piece.s ? { marginTop: `${-piece.s}px` } : undefined}>
        <Content it={it} total={total} />
      </div>
    </div>
  );
}

export default function IeeePages() {
  const ed = useEditor();
  const { paper } = ed;
  const items = itemsOf(paper);
  const byKey = new Map(items.map((it) => [it.key, it]));
  const itemsKey = items.map((it) => `${it.key}${it.wide ? '*' : ''}`).join('|');
  const [pages, setPages] = useState(null);
  const frontRef = useRef(null);
  const rootRef = useRef(null);
  const caretRef = useRef(null);
  const syncRef = useRef(0); // re-layouts in a row; heights don't depend on layout, so 1-2 is normal
  const [tick, setTick] = useState(0);
  const [frontH, setFrontH] = useState(0);

  // Re-measure shortly after typing stops, and when images or fonts finish loading.
  useEffect(() => {
    const t = setTimeout(() => setTick((n) => n + 1), 150);
    return () => clearTimeout(t);
  }, [paper]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onLoad = (e) => e.target.tagName === 'IMG' && setTick((n) => n + 1);
    root.addEventListener('load', onLoad, true);
    if (document.fonts?.ready) document.fonts.ready.then(() => setTick((n) => n + 1));
    return () => root.removeEventListener('load', onLoad, true);
  }, []);

  // Pieces still valid for the current paper (a block may have been deleted, or switched to
  // or from both-columns), and the items that have no place yet. Those new items are drawn in
  // an invisible pool at their real width to be measured, while the pages stay as they are,
  // so adding a block never redraws everything and the cursor stays put.
  const okWide = (k) => byKey.get(k)?.wide === true;
  const okCol = (k) => byKey.has(k) && !byKey.get(k).wide;
  const placed = new Set();
  pages?.forEach((p) => {
    p.wides.forEach((k) => okWide(k) && placed.add(k));
    p.cols.forEach((c) => c.forEach((pc) => okCol(pc.key) && (pc.s === undefined || pc.s === 0) && placed.add(pc.key)));
  });
  const pool = pages ? items.filter((it) => !placed.has(it.key)) : [];

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (syncRef.current > 8) { syncRef.current = 0; return; } // never loop; the next edit lays out again
    const fh = frontRef.current ? Math.ceil(frontRef.current.getBoundingClientRect().height) : 0;
    if (fh !== frontH) { setFrontH(fh); return; }
    const els = new Map([...root.querySelectorAll('[data-item]')].map((e) => [e.dataset.item, e]));
    if (items.some((it) => !els.has(it.key))) return; // not drawn yet; the measuring layout comes next
    const m = new Map(items.map((it) => [it.key, measure(els.get(it.key))]));
    const next = paginate(items, m, BODY_H - fh);
    if (pages && JSON.stringify(next) === JSON.stringify(pages)) { syncRef.current = 0; return; }
    syncRef.current++;
    caretRef.current = saveCaret();
    setPages(next);
  }, [tick, itemsKey, pages, frontH]); // eslint-disable-line react-hooks/exhaustive-deps

  // Let the checker know how many pages the paper takes.
  useEffect(() => { if (pages) ed.reportPages?.(pages.length); }, [pages]); // eslint-disable-line react-hooks/exhaustive-deps

  // Put the caret back after blocks move between columns, unless a block has just asked for
  // focus itself (Enter made a new paragraph or reference): that request wins.
  useLayoutEffect(() => {
    if (caretRef.current) {
      const asked = ed.focus && Date.now() - (ed.focus.n || 0) < 1500;
      if (!asked) restoreCaret(caretRef.current);
      caretRef.current = null;
    }
  }, [pages]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = paper.blocks.length;
  const front = (
    <div className="front" ref={frontRef}>
      <TitleBlock />
      <Authors />
    </div>
  );

  if (!pages) {
    // Measuring layout: every item drawn whole at its real width.
    return (
      <div className="ieee-pages" ref={rootRef}>
        <article className="page ieee measuring">
          {front}
          <div className="ieee-body">
            <div className="wide-band">{items.filter((it) => it.wide).map((it) => <Piece key={it.key} it={it} piece={{ key: it.key }} total={total} />)}</div>
            <div className="cols"><div className="col">{items.filter((it) => !it.wide).map((it) => <Piece key={it.key} it={it} piece={{ key: it.key }} total={total} />)}</div></div>
          </div>
        </article>
      </div>
    );
  }

  return (
    <div className="ieee-pages" ref={rootRef}>
      {pages.map((pg, pi) => (
        <article className="page ieee" key={pi}>
          {pi === 0 && front}
          <div className="ieee-body" style={{ height: `${pi === 0 ? BODY_H - frontH : BODY_H}px` }}>
            {pg.wides.some(okWide) && (
              <div className="wide-band">
                {pg.wides.filter(okWide).map((k) => <Piece key={k} it={byKey.get(k)} piece={{ key: k }} total={total} />)}
              </div>
            )}
            <div className="cols">
              {pg.cols.map((list, ci) => (
                <div className="col" key={ci}>
                  {list.filter((pc) => okCol(pc.key)).map((pc) => <Piece key={`${pc.key}@${pc.s || 0}`} it={byKey.get(pc.key)} piece={pc} total={total} />)}
                </div>
              ))}
            </div>
          </div>
        </article>
      ))}
      {pool.length > 0 && (
        <article className="page ieee pool" inert="" aria-hidden="true">
          <div className="ieee-body">
            <div className="wide-band">{pool.filter((it) => it.wide).map((it) => <Piece key={it.key} it={it} piece={{ key: it.key }} total={total} />)}</div>
            <div className="cols"><div className="col">{pool.filter((it) => !it.wide).map((it) => <Piece key={it.key} it={it} piece={{ key: it.key }} total={total} />)}</div></div>
          </div>
        </article>
      )}
    </div>
  );
}
