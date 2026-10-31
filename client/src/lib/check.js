import katex from 'katex';
import { citationsInOrder, firstCitationOrder, sortByFirstCitation, BROKEN } from './cite.js';

// Pre-submission checks. Each issue: { level: 'error' | 'warn' | 'tip', title, detail?,
// target? (block id, 'title', 'abstract', 'refs', 'ieee'), fix?: paper => paper, fixLabel? }.

const text = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const HEADINGS = ['section', 'subsection', 'subsubsection'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
const fromRoman = (r) => ROMAN.indexOf(r.toUpperCase()) + 1;
const short = (t, n = 60) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

// Every editable text field: { where, html, target, set(paper, html) }.
function fields(p) {
  const out = [];
  out.push({ where: 'Abstract', html: p.abstract, target: 'abstract', get: (q) => q.abstract, set: (q, h) => ({ ...q, abstract: h }) });
  const setBlock = (id, fn) => (q) => ({ ...q, blocks: q.blocks.map((b) => (b.id === id ? fn(b) : b)) });
  const blk = (q, id) => q.blocks.find((b) => b.id === id) || {};
  p.blocks.forEach((b) => {
    if (b.html != null) out.push({ where: 'Paragraph', html: b.html, target: b.id, get: (q) => blk(q, b.id).html, set: (q, h) => setBlock(b.id, (x) => ({ ...x, html: h }))(q) });
    if (b.items) b.items.forEach((it, i) => out.push({ where: 'List item', html: it, target: b.id, get: (q) => (blk(q, b.id).items || [])[i], set: (q, h) => setBlock(b.id, (x) => ({ ...x, items: x.items.map((y, j) => (j === i ? h : y)) }))(q) }));
    if (b.caption != null) out.push({ where: b.type === 'table' ? 'Table caption' : 'Figure caption', html: b.caption, target: b.id, get: (q) => blk(q, b.id).caption, set: (q, h) => setBlock(b.id, (x) => ({ ...x, caption: h }))(q) });
    if (b.rows) b.rows.forEach((r, ri) => r.forEach((c, ci) => out.push({ where: 'Table cell', html: c, target: b.id, get: (q) => ((blk(q, b.id).rows || [])[ri] || [])[ci], set: (q, h) => setBlock(b.id, (x) => ({ ...x, rows: x.rows.map((rr, a) => (a === ri ? rr.map((cc, z) => (z === ci ? h : cc)) : rr)) }))(q) })));
    if (HEADINGS.includes(b.type)) out.push({ where: 'Heading', html: b.text || '', plain: true, target: b.id, get: (q) => blk(q, b.id).text || '', set: (q, h) => setBlock(b.id, (x) => ({ ...x, text: h }))(q) });
  });
  if (p.acknowledgment) out.push({ where: 'Acknowledgment', html: p.acknowledgment, target: 'ack', get: (q) => q.acknowledgment, set: (q, h) => ({ ...q, acknowledgment: h }) });
  return out;
}

// Apply a text-only rewrite to one field, never touching tags.
const rewrite = (html, fn) => String(html || '').replace(/(<[^>]+>)|([^<]+)/g, (m, tag, t) => (tag ? tag : fn(t)));

export function checkPaper(p, { labels = {}, pageCount = null } = {}) {
  const issues = [];
  const add = (i) => issues.push(i);
  const refs = p.references || [];

  // ── Front matter
  if (!text(p.title).trim()) add({ level: 'error', title: 'The paper has no title', target: 'title' });
  if (!text(p.abstract).trim()) add({ level: 'error', title: 'The abstract is empty', target: 'abstract' });
  if (!text(p.keywords).trim()) add({ level: 'warn', title: 'No index terms (keywords)', detail: 'IEEE papers list index terms under the abstract.', target: 'abstract' });
  (p.authors || []).forEach((a, i) => {
    if (!text(a.name).trim()) add({ level: 'warn', title: `Author ${i + 1} has no name`, target: 'title' });
    else if (!text(a.email).trim()) add({ level: 'tip', title: `${a.name} has no email address`, target: 'title' });
  });

  // ── Text: repeated words, spacing
  for (const f of fields(p)) {
    const t = text(f.html);
    const rep = t.match(/\b([A-Za-z][A-Za-z'’-]*)\s+\1\b/i);
    if (rep) {
      const word = rep[0].split(/\s+/)[0];
      add({
        level: 'warn', title: `Repeated word: “${rep[0]}”`, detail: `${f.where}: …${short(t.slice(Math.max(0, rep.index - 30), rep.index + rep[0].length + 30), 80)}…`, target: f.target,
        // Match the words whatever space sits between them (pasted text often has &nbsp;).
        fixLabel: `Change to “${word}”`, fix: (q) => {
          const re = new RegExp(`\\b(${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?:\\s|&nbsp;|\u00a0)+\\1\\b`, 'i');
          const cur = f.get(q) ?? '';
          return f.set(q, f.plain ? cur.replace(re, '$1') : rewrite(cur, (t) => t.replace(re, '$1')));
        },
      });
    }
    const dbl = / {2,}\S/.test(t.trim()) || /\S\s+[,;:](?=\s|$)/.test(t) || /[a-z)]\s+\.(?=\s|$)/.test(t);
    if (dbl) {
      add({
        level: 'tip', title: 'Extra spaces', detail: `${f.where}: double spaces or a space before punctuation.`, target: f.target,
        fixLabel: 'Tidy spaces', fix: (q) => f.set(q, rewrite(f.get(q) ?? '', (s) => s.replace(/(?:&nbsp;|\u00a0| ){2,}/g, ' ').replace(/(\S)\s+([,;:])(?=\s|$)/g, '$1$2').replace(/([a-z)])\s+\.(?=\s|$)/g, '$1.'))),
      });
    }
  }

  // ── Blocks: empty, missing images, broken equations
  p.blocks.forEach((b) => {
    const del = (q) => ({ ...q, blocks: q.blocks.filter((x) => x.id !== b.id) });
    if (b.type === 'paragraph' && !text(b.html).trim()) add({ level: 'tip', title: 'Empty paragraph (a blank line)', detail: 'It adds a gap in the layout.', target: b.id, fixLabel: 'Remove it', fix: del });
    if (HEADINGS.includes(b.type) && !text(b.text).trim()) add({ level: 'warn', title: 'Empty heading', target: b.id, fixLabel: 'Remove it', fix: del });
    if (b.type === 'list' && !(b.items || []).some((it) => text(it).trim())) add({ level: 'tip', title: 'Empty list', target: b.id, fixLabel: 'Remove it', fix: del });
    if (b.type === 'figure') {
      if (!b.src) add({ level: 'error', title: `${labels[b.id] || 'A figure'} has no image`, target: b.id });
      if (!text(b.caption).trim()) add({ level: 'warn', title: `${labels[b.id] || 'A figure'} has no caption`, target: b.id });
    }
    if (b.type === 'table' && !text(b.caption).trim()) add({ level: 'warn', title: `${labels[b.id] || 'A table'} has no title`, target: b.id });
    if (b.type === 'equation') {
      if (!(b.latex || '').trim()) add({ level: 'warn', title: 'Empty equation', target: b.id, fixLabel: 'Remove it', fix: del });
      else {
        try {
          katex.renderToString(b.latex, { displayMode: true, throwOnError: true, strict: false });
        } catch (e) {
          // Retry the way the editor shows multi-line equations before calling it broken.
          try { katex.renderToString(`\\begin{aligned}${b.latex}\\end{aligned}`, { displayMode: true, throwOnError: true, strict: false }); } catch {
            add({ level: 'error', title: `Equation ${labels[b.id] || ''} has a LaTeX error`, detail: short(String(e.message).replace(/^KaTeX parse error: /, ''), 120), target: b.id });
          }
        }
      }
    }
  });

  // ── Figures and tables mentioned in the text (and where, so "Go to" lands on the sentence)
  const figsMentioned = new Map(); // number -> block id of first mention
  const tabsMentioned = new Map();
  for (const f of fields(p)) {
    if (f.where === 'Figure caption' || f.where === 'Table caption') continue;
    const t = text(f.html);
    for (const m of t.matchAll(/\bFig(?:ure)?s?\.?\s*(\d+)((?:\s*(?:,|and|&|–|-|to)\s*(?:Fig(?:ure)?s?\.?\s*)?\d+)*)/gi)) {
      [m[1], ...(m[2].match(/\d+/g) || [])].forEach((n) => { if (!figsMentioned.has(Number(n))) figsMentioned.set(Number(n), f.target); });
    }
    for (const m of t.matchAll(/\bTables?\s+([IVXLC]+|\d+)\b((?:\s*(?:,|and|&|–|-|to)\s*(?:Tables?\s+)?(?:[IVXLC]+|\d+)\b)*)/g)) {
      [m[1], ...(m[2].match(/[IVXLC]+|\d+/g) || [])].forEach((n) => { const k = /\d/.test(n) ? Number(n) : fromRoman(n); if (!tabsMentioned.has(k)) tabsMentioned.set(k, f.target); });
    }
  }
  let fig = 0;
  let tab = 0;
  p.blocks.forEach((b) => {
    if (b.type === 'figure') { fig++; if (!figsMentioned.has(fig)) add({ level: 'warn', title: `Fig. ${fig} is never mentioned in the text`, detail: 'IEEE expects every figure to be referred to, e.g. “as shown in Fig. 2”.', target: b.id }); }
    if (b.type === 'table') { tab++; if (!tabsMentioned.has(tab)) add({ level: 'warn', title: `Table ${ROMAN[tab - 1] || tab} is never mentioned in the text`, detail: 'Refer to it in the text, e.g. “Table II lists…”.', target: b.id }); }
  });
  [...figsMentioned].filter(([n]) => n > fig).forEach(([n, at]) => add({ level: 'error', title: `The text mentions Fig. ${n}, but the paper has ${fig} figure${fig === 1 ? '' : 's'}`, target: at }));
  [...tabsMentioned].filter(([n]) => n > tab && n > 0).forEach(([n, at]) => add({ level: 'error', title: `The text mentions Table ${ROMAN[n - 1] || n}, but the paper has ${tab} table${tab === 1 ? '' : 's'}`, target: at }));

  // ── Citations and references
  const cites = citationsInOrder(p);
  cites.filter((c) => c.broken).forEach((c) => add({
    level: 'error', title: c.text === BROKEN ? 'A citation points to a deleted reference: [?]' : `Citation ${c.text} has no matching reference`, detail: `There are ${refs.length} references.`, target: c.blockId,
  }));
  const cited = new Set(cites.flatMap((c) => c.nums));
  refs.forEach((r, i) => {
    if (!text(r.text).trim()) add({ level: 'warn', title: `Reference [${i + 1}] is empty`, target: 'refs', fixLabel: 'Remove it', fix: (q) => ({ ...q, references: q.references.filter((x) => x.id !== r.id) }) });
    else {
      if (!cited.has(i + 1)) add({ level: 'warn', title: `Reference [${i + 1}] is never cited`, detail: short(text(r.text), 90), target: 'refs' });
      if (!/\b(1[89]|20)\d{2}\b/.test(text(r.text)) && !/\bonline\b|available:/i.test(text(r.text))) add({ level: 'tip', title: `Reference [${i + 1}] has no year`, detail: short(text(r.text), 90), target: 'refs' });
    }
  });
  const order = firstCitationOrder(p);
  if (order.some((n, i) => n !== i + 1)) {
    const k = order.findIndex((n, i) => n !== i + 1);
    add({
      level: 'warn', title: 'References are not numbered in order of first citation',
      detail: `IEEE numbers references as they first appear in the text. The ${k + 1}${['st', 'nd', 'rd'][k] || 'th'} new citation is [${order[k]}], not [${k + 1}].`,
      target: 'refs', fixLabel: 'Renumber in citation order', fix: sortByFirstCitation,
    });
  }

  // ── Length
  if (p.pageLimit) {
    if (pageCount == null) add({ level: 'tip', title: 'Open the IEEE view once to count pages', target: 'ieee' });
    else if (pageCount > p.pageLimit) add({ level: 'error', title: `About ${pageCount} pages, over the ${p.pageLimit}-page limit`, detail: 'Counted from the IEEE view; the compiled PDF can differ by a little.', target: 'ieee' });
  }

  const rank = { error: 0, warn: 1, tip: 2 };
  return issues.sort((a, b) => rank[a.level] - rank[b.level]);
}
