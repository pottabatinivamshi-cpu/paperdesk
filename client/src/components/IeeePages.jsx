import { useLayoutEffect, useRef, useState, useEffect } from 'react';
import Block from './Blocks.jsx';
import { TitleBlock, Authors, Abstract } from './FrontMatter.jsx';
import References, { Acknowledgment } from './References.jsx';
import { useEditor } from './EditorContext.js';

// IEEEtran conference geometry on US Letter, in CSS pixels (96 per inch).
const IN = 96;
const BODY_H = (11 - 0.75 - 1) * IN; // 9.25in of text height
const FUDGE = 6; // keep a little slack so a page never overflows

const BREAKABLE = new Set(['paragraph', 'list', 'abstract', 'ack', 'refs']);
// Blocks that may also carry on from the bottom of one page to the top of the next.
const PAGE_SPLIT = new Set(['paragraph', 'list']);
const MIN_LINES_PX = 30; // don't start a paragraph with less than two lines of room

function itemsOf(paper, view) {
  const items = [{ key: 'abstract', kind: 'abstract' }];
  paper.blocks.forEach((b, i) => items.push({ key: b.id, kind: b.type, block: b, index: i, wide: (b.type === 'figure' || b.type === 'table') && b.wide }));
  if (view === 'ieee' && (paper.acknowledgment || '').trim()) items.push({ key: 'ack', kind: 'ack' });
  const n = (paper.references || []).length;
  if (view === 'ieee' && n > 1) {
    for (let r = 0; r < n; r++) items.push({ key: `refs:${r}`, kind: 'refs', ref: r, first: r === 0, last: r === n - 1 });
  } else items.push({ key: 'refs', kind: 'refs' });
  return items;
}

// Height of an element even when the browser has split it across two columns.
function measure(el) {
  if (!el) return 0;
  const cs = getComputedStyle(el);
  const rects = el.getClientRects();
  let h = 0;
  for (const r of rects) h += r.height;
  return h + parseFloat(cs.marginTop || 0) + parseFloat(cs.marginBottom || 0);
}

// Two-column fill that treats figures and tables as floats, the way LaTeX does.
// Paragraphs may run from the left column into the right one; headings and equations stay
// whole and in order. A figure or table that doesn't fit where it was written waits for the
// next column (or page, for a both-columns one) while the text after it fills the gap.
// Returns one list of item indexes per page, in the order they should be drawn.
function paginate(heights, kinds, wides, firstH, slackFor = () => 0) {
  const pages = [];
  let cur = [];
  let pageNo = 0;
  let H = firstH;
  let col = 1;
  let used = 0;
  const queue = []; // floats waiting for room
  const hOf = (i) => heights[i] + 1;
  const cap = () => H - FUDGE - slackFor(pageNo);
  const isFloat = (i) => kinds[i] === 'figure' || kinds[i] === 'table';
  const atPageTop = () => col === 1 && used === 0;

  const closePage = () => {
    pages.push(cur);
    cur = [];
    pageNo++;
    H = BODY_H;
    col = 1;
    used = 0;
  };

  // Place waiting floats at the current spot (called at the top of a column or page).
  const flush = () => {
    while (queue.length) {
      const j = queue[0];
      if (wides[j]) {
        if (!atPageTop()) break; // both-columns floats only go at the top of a page
        cur.push(j);
        H = Math.max(80, H - hOf(j));
      } else if (used + hOf(j) <= cap() || used === 0) {
        cur.push(j);
        used = Math.min(cap(), used + hOf(j)); // an oversized one just fills the column
      } else break;
      queue.shift();
    }
  };

  const nextColumn = () => {
    if (col === 1) { col = 2; used = 0; } else closePage();
    flush();
  };

  // Put out every waiting float before the paper moves on (used before the references).
  const drain = () => {
    let guard = 0;
    while (queue.length && guard++ < 200) {
      const before = queue.length;
      flush();
      if (queue.length === before) nextColumn();
    }
  };

  const place = (i) => {
    const hh = hOf(i);
    for (let tries = 0; tries < 4; tries++) {
      const c = cap();
      if (used + hh <= c) { cur.push(i); used += hh; return; }
      if (BREAKABLE.has(kinds[i])) {
        // Let the paragraph run on into the right column, then drop waiting floats under it.
        if (col === 1 && hh - (c - used) <= c) {
          cur.push(i);
          col = 2;
          used = hh - (c - used);
          flush();
          return;
        }
        // Bottom of the right column: show what fits here and carry the rest to the next page.
        // Item ~i (a negative number) is the continuation; it is clipped to the unseen lines.
        if (col === 2 && PAGE_SPLIT.has(kinds[i]) && c - used >= MIN_LINES_PX && hh - (c - used) <= BODY_H - FUDGE - 24) {
          const rest = hh - (c - used);
          cur.push(i);
          closePage();
          cur.push(~i);
          used = rest;
          flush();
          return;
        }
      } else if (isFloat(i)) {
        queue.push(i); // wait for the next column; text keeps filling this one
        return;
      }
      if (atPageTop() && !cur.some((k) => !wides[k])) {
        // Taller than an empty page: give it the page and move on.
        cur.push(i);
        closePage();
        flush();
        return;
      }
      nextColumn();
    }
    cur.push(i); // give up gracefully rather than loop
    used += hh;
  };

  for (let i = 0; i < heights.length; i++) {
    if ((kinds[i] === 'refs' || kinds[i] === 'ack') && kinds[i - 1] !== 'refs') drain();
    if (wides[i]) {
      if (atPageTop() && !queue.length) {
        cur.push(i);
        H = Math.max(80, H - hOf(i));
      } else queue.push(i);
      continue;
    }
    if (isFloat(i) && queue.length) { queue.push(i); continue; } // keep figure order
    place(i);
  }
  drain();
  if (cur.length || !pages.length) pages.push(cur);
  return pages;
}

// Remember where the caret is, so a block that moves to another page keeps it.
function saveCaret() {
  const sel = window.getSelection();
  const el = document.activeElement;
  if (!sel?.rangeCount || !el?.classList?.contains('editable')) return null;
  const host = el.closest('[data-item]');
  if (!host) return null;
  const all = [...host.querySelectorAll('.editable')];
  const pre = document.createRange();
  pre.selectNodeContents(el);
  const r = sel.getRangeAt(0);
  pre.setEnd(r.startContainer, r.startOffset);
  return { item: host.dataset.item, idx: all.indexOf(el), offset: pre.toString().length };
}

function restoreCaret(saved) {
  if (!saved) return;
  const host = document.querySelector(`[data-item="${CSS.escape(saved.item)}"]`);
  const el = host?.querySelectorAll('.editable')[saved.idx];
  if (!el || document.activeElement === el) return;
  el.focus();
  let left = saved.offset;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (left <= node.length) {
      const r = document.createRange();
      r.setStart(node, left);
      r.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      return;
    }
    left -= node.length;
  }
}

// Lines of text inside a block, as a sorted list of distinct line tops per column.
function lineTops(el, clip) {
  const seen = new Map();
  for (const ed of el.querySelectorAll('.editable')) {
    const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.length) continue;
      const r = document.createRange();
      r.selectNodeContents(node);
      for (const rc of r.getClientRects()) {
        if (!rc.width) continue;
        if (clip && (rc.left >= clip.right - 2 || rc.right <= clip.left)) continue;
        const colKey = clip ? (rc.left < clip.left + clip.width / 2 ? 0 : 1) : 0;
        const top = Math.round(rc.top);
        const key = `${colKey}:${Math.round(top / 4)}`;
        if (!seen.has(key)) seen.set(key, top);
      }
    }
  }
  return [...seen.values()].sort((a, b) => a - b);
}

// A continuation shows a block again on the next page, scrolled past the lines the
// previous page already showed. The number of lines is read from the real layout.
function clipContinuations(root) {
  for (const wrap of root.querySelectorAll('.flow-item.cont')) {
    const inner = wrap.firstElementChild;
    const src = root.querySelector(`[data-item="${CSS.escape(wrap.dataset.cont)}"]`);
    if (!inner || !src) continue;
    inner.style.marginTop = '0px';
    wrap.style.height = 'auto';
    const cols = src.closest('.body-cols')?.getBoundingClientRect();
    const shown = lineTops(src, cols).length;
    const tops = lineTops(inner, null);
    const full = inner.getBoundingClientRect();
    if (shown >= tops.length) { wrap.style.height = '0px'; continue; }
    const cut = shown <= 0 ? 0 : tops[shown] - full.top;
    inner.style.marginTop = `${-cut}px`;
    wrap.style.height = `${Math.max(0, full.height - cut)}px`;
  }
}

function Item({ it, total, cont }) {
  if (cont) {
    return (
      <div data-cont={it.key} className="flow-item cont">
        <div className="cont-inner"><Block block={it.block} index={it.index} total={total} /></div>
      </div>
    );
  }
  if (it.kind === 'abstract') return <div data-item="abstract" className="flow-item"><Abstract /></div>;
  if (it.kind === 'ack') return <div data-item="ack" className="flow-item"><Acknowledgment /></div>;
  if (it.kind === 'refs') {
    if (it.ref === undefined) return <div data-item="refs" className="flow-item"><References /></div>;
    return <div data-item={it.key} className="flow-item"><References from={it.ref} to={it.ref + 1} first={it.first} last={it.last} /></div>;
  }
  return (
    <div data-item={it.key} className={`flow-item ${it.wide ? 'span-all' : ''}`}>
      <Block block={it.block} index={it.index} total={total} />
    </div>
  );
}

export default function IeeePages() {
  const ed = useEditor();
  const { paper } = ed;
  const items = itemsOf(paper, 'ieee');
  const [pages, setPages] = useState(null);
  const frontRef = useRef(null);
  const rootRef = useRef(null);
  const caretRef = useRef(null);
  const slackRef = useRef({}); // extra room per page, only for pages that spilled over
  // Layout passes since the last real change. Two layouts can measure each other into a
  // ping-pong; this cap stops that from turning into an endless render loop.
  const passRef = useRef(0);
  const MAX_PASSES = 30; // stays under React's limit of 50 nested updates
  const kick = () => { passRef.current = 0; setTick((n) => n + 1); };
  const [tick, setTick] = useState(0);
  const [frontH, setFrontH] = useState(0);

  // Re-measure shortly after edits stop, and whenever images finish loading.
  useEffect(() => {
    const t = setTimeout(() => {
      slackRef.current = {};
      kick();
    }, 350);
    return () => clearTimeout(t);
  }, [paper]);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onLoad = (e) => e.target.tagName === 'IMG' && kick();
    root.addEventListener('load', onLoad, true);
    if (document.fonts?.ready) document.fonts.ready.then(kick);
    return () => root.removeEventListener('load', onLoad, true);
  }, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (passRef.current >= MAX_PASSES) return; // settled enough; wait for the next edit
    const els = new Map([...root.querySelectorAll('[data-item]')].map((e) => [e.dataset.item, e]));
    const heights = items.map((it) => measure(els.get(it.key)));
    if (heights.some((h) => h === 0 && items.length > 1) && !pages) return;
    const fh = frontRef.current ? Math.ceil(frontRef.current.getBoundingClientRect().height) : 0;
    if (fh !== frontH) setFrontH(fh);
    const slack = slackRef.current;
    const next = paginate(heights, items.map((i) => i.kind), items.map((i) => !!i.wide), BODY_H - fh, (p) => slack[p] || 0);
    const same = pages && pages.length === next.length && pages.every((p, i) => p.length === next[i].length && p.every((v, k) => v === next[i][k]));
    if (!same) {
      passRef.current++;
      caretRef.current = saveCaret();
      setPages(next);
      return;
    }
    // The estimate was close but a page still spills over: leave more room on that page only.
    // A page whose last paragraph carries on to the next page overflows on purpose.
    let grew = false;
    [...root.querySelectorAll('.page.ieee .body-cols')].forEach((c, p) => {
      let spills = c.scrollWidth > c.clientWidth + 2;
      if (spills && pages[p + 1]?.[0] < 0) {
        // Only the carried-on paragraph may run past the page; anything else pushed out is a spill,
        // and so is the carried paragraph if none of it made it onto this page.
        const right = c.getBoundingClientRect().right - 2;
        const kids = [...c.querySelectorAll(':scope > .flow-item')];
        const last = kids.pop();
        const out = (el) => [...el.getClientRects()].every((r) => r.left >= right);
        const some = (el) => [...el.getClientRects()].some((r) => r.left >= right);
        spills = kids.some(some) || !last || out(last);
      }
      if (spills && (slack[p] || 0) < 240) {
        slack[p] = (slack[p] || 0) + 16;
        grew = true;
      }
    });
    if (grew) {
      // Next frame, not right now: a chain of synchronous re-layouts on a long paper can hit
      // React's nested-update limit (error #185) even though it would settle.
      passRef.current++;
      requestAnimationFrame(() => setTick((n) => n + 1));
    }
  }, [tick, items.length, pages]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every render: text may have changed, so recompute where each continuation starts.
  useLayoutEffect(() => {
    if (rootRef.current) clipContinuations(rootRef.current);
  });

  useLayoutEffect(() => {
    if (caretRef.current) {
      restoreCaret(caretRef.current);
      caretRef.current = null;
    }
  }, [pages]);

  // Item indexes can go stale for one render after a block is added or removed.
  const flat = pages ? pages.flat() : [];
  const valid = pages && flat.filter((i) => i >= 0).length === items.length && flat.every((i) => (i < 0 ? ~i : i) < items.length);
  const layout = valid ? pages : [items.map((_, i) => i)];
  const measuring = !valid;
  const total = paper.blocks.length;

  return (
    <div className="ieee-pages" ref={rootRef}>
      {layout.map((list, pi) => (
        <article className="page ieee" key={pi}>
          {pi === 0 && (
            <div className="front" ref={frontRef}>
              <TitleBlock />
              <Authors />
            </div>
          )}
          <div className={`body-cols ${measuring ? 'measuring' : ''}`} style={measuring ? undefined : { height: `${pi === 0 ? BODY_H - frontH : BODY_H}px` }}>
            {list.map((i) => (i < 0
              ? <Item key={`${items[~i].key}#cont`} it={items[~i]} total={total} cont />
              : <Item key={items[i].key} it={items[i]} total={total} />))}
          </div>
        </article>
      ))}
    </div>
  );
}
