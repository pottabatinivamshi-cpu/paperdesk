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

function itemsOf(paper, view) {
  const items = [{ key: 'abstract', kind: 'abstract' }];
  paper.blocks.forEach((b, i) => items.push({ key: b.id, kind: b.type, block: b, index: i, wide: (b.type === 'figure' || b.type === 'table') && b.wide }));
  if (view === 'ieee' && (paper.acknowledgment || '').trim()) items.push({ key: 'ack', kind: 'ack' });
  items.push({ key: 'refs', kind: 'refs' });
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

// Greedy two-column fill. Paragraphs may run from the left column into the right one;
// headings, figures, tables and equations stay whole. A block never runs across pages.
function paginate(heights, kinds, wides, firstH, slack = 0) {
  const pages = [];
  let start = 0;
  let H = firstH;
  let col = 1;
  let used = 0;
  const newPage = (i) => {
    pages.push([start, i]);
    start = i;
    H = BODY_H;
    col = 1;
    used = 0;
  };
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i] + 1;
    if (wides[i]) {
      // A both-columns figure/table starts its own band at the top of a page.
      if (i > start) newPage(i);
      H = Math.max(80, H - h);
      continue;
    }
    const cap = H - FUDGE - slack;
    if (BREAKABLE.has(kinds[i])) {
      if (used + h <= cap) { used += h; continue; }
      if (col === 1) {
        const rest = h - (cap - used);
        if (rest <= cap) { col = 2; used = rest; continue; }
      }
    } else {
      if (used + h <= cap) { used += h; continue; }
      if (col === 1 && h <= cap) { col = 2; used = h; continue; }
    }
    if (i === start) {
      // Taller than a whole page: give it its own page and move on.
      pages.push([start, i + 1]);
      start = i + 1;
      H = BODY_H; col = 1; used = 0;
      continue;
    }
    newPage(i);
    i--; // place this item again on the fresh page
  }
  if (start < heights.length || !pages.length) pages.push([start, heights.length]);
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

function Item({ it, total }) {
  if (it.kind === 'abstract') return <div data-item="abstract" className="flow-item"><Abstract /></div>;
  if (it.kind === 'ack') return <div data-item="ack" className="flow-item"><Acknowledgment /></div>;
  if (it.kind === 'refs') return <div data-item="refs" className="flow-item"><References /></div>;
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
  const slackRef = useRef(0);
  const [tick, setTick] = useState(0);
  const [frontH, setFrontH] = useState(0);

  // Re-measure shortly after edits stop, and whenever images finish loading.
  useEffect(() => {
    const t = setTimeout(() => setTick((n) => n + 1), 350);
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

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const els = new Map([...root.querySelectorAll('[data-item]')].map((e) => [e.dataset.item, e]));
    const heights = items.map((it) => measure(els.get(it.key)));
    if (heights.some((h) => h === 0 && items.length > 1) && !pages) return;
    const fh = frontRef.current ? Math.ceil(frontRef.current.getBoundingClientRect().height) : 0;
    if (fh !== frontH) setFrontH(fh);
    const next = paginate(heights, items.map((i) => i.kind), items.map((i) => !!i.wide), BODY_H - fh, slackRef.current);
    const same = pages && pages.length === next.length && pages.every((p, i) => p[0] === next[i][0] && p[1] === next[i][1]);
    if (!same) {
      caretRef.current = saveCaret();
      setPages(next);
      return;
    }
    // The estimate was close but a page still spills over: leave more room and lay out again.
    const spill = [...root.querySelectorAll('.page.ieee .body-cols')].some((c) => c.scrollWidth > c.clientWidth + 2);
    if (spill && slackRef.current < 240) {
      slackRef.current += 12;
      setTick((n) => n + 1);
    }
  }, [tick, items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (caretRef.current) {
      restoreCaret(caretRef.current);
      caretRef.current = null;
    }
  }, [pages]);

  const ranges = pages || [[0, items.length]];
  const total = paper.blocks.length;

  return (
    <div className="ieee-pages" ref={rootRef}>
      {ranges.map(([a, b], pi) => (
        <article className="page ieee" key={pi}>
          {pi === 0 && (
            <div className="front" ref={frontRef}>
              <TitleBlock />
              <Authors />
            </div>
          )}
          <div className={`body-cols ${pages ? '' : 'measuring'}`} style={pages ? { height: `${pi === 0 ? BODY_H - frontH : BODY_H}px` } : undefined}>
            {items.slice(a, b).map((it) => <Item key={it.key} it={it} total={total} />)}
          </div>
        </article>
      ))}
    </div>
  );
}
