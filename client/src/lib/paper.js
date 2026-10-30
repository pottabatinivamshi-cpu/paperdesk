// Helpers for the paper data: ids, new blocks, numbering, text utilities.

export const uid = () => Math.random().toString(36).slice(2, 10);

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
export const roman = (n) => ROMAN[n - 1] || String(n);
const letter = (n) => String.fromCharCode(64 + n);

export const BLOCK_TYPES = [
  { type: 'paragraph', label: 'Paragraph' },
  { type: 'section', label: 'Section heading' },
  { type: 'subsection', label: 'Subsection heading' },
  { type: 'subsubsection', label: 'Sub-subsection heading' },
  { type: 'list', label: 'Bulleted list' },
  { type: 'olist', label: 'Numbered list' },
  { type: 'equation', label: 'Equation' },
  { type: 'figure', label: 'Figure' },
  { type: 'table', label: 'Table' },
];

export function newBlock(kind) {
  const id = uid();
  switch (kind) {
    case 'section':
    case 'subsection':
    case 'subsubsection':
      return { id, type: kind, text: '' };
    case 'list':
      return { id, type: 'list', ordered: false, items: [''] };
    case 'olist':
      return { id, type: 'list', ordered: true, items: [''] };
    case 'equation':
      return { id, type: 'equation', latex: 'E = mc^2' };
    case 'figure':
      return { id, type: 'figure', src: '', caption: '', width: 100, wide: false };
    case 'table':
      return { id, type: 'table', caption: '', header: true, wide: false, rows: [['Column 1', 'Column 2', 'Column 3'], ['', '', ''], ['', '', '']] };
    default:
      return { id, type: 'paragraph', html: '' };
  }
}

const HEADINGS = ['section', 'subsection', 'subsubsection'];
export const isHeading = (t) => HEADINGS.includes(t);

// Turn one block into another type, keeping its text where that makes sense.
export function convertBlock(b, kind) {
  const text = b.text ?? stripTags(b.html ?? (b.items || []).join(' '));
  const html = b.html ?? b.text ?? (b.items || []).join(' ');
  if (isHeading(kind)) return { id: b.id, type: kind, text };
  if (kind === 'paragraph') return { id: b.id, type: 'paragraph', html };
  if (kind === 'list' || kind === 'olist') {
    const items = b.items || [html];
    return { id: b.id, type: 'list', ordered: kind === 'olist', items };
  }
  return { ...newBlock(kind), id: b.id };
}

// IEEE numbering: sections I, II…; subsections A, B…; sub-subsections 1), 2)…; figures, tables, equations.
export function numberBlocks(blocks) {
  const labels = {};
  let s = 0, ss = 0, sss = 0, fig = 0, tab = 0, eq = 0;
  for (const b of blocks) {
    if (b.type === 'section') { s++; ss = 0; sss = 0; labels[b.id] = `${roman(s)}.`; }
    else if (b.type === 'subsection') { ss++; sss = 0; labels[b.id] = `${letter(ss)}.`; }
    else if (b.type === 'subsubsection') { sss++; labels[b.id] = `${sss})`; }
    else if (b.type === 'figure') { fig++; labels[b.id] = `Fig. ${fig}.`; }
    else if (b.type === 'table') { tab++; labels[b.id] = `TABLE ${roman(tab)}`; }
    else if (b.type === 'equation') { eq++; labels[b.id] = `(${eq})`; }
  }
  return labels;
}

export function stripTags(html = '') {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.textContent || '';
}

export function paperWords(p) {
  const parts = [p.title, stripTags(p.abstract), p.keywords, stripTags(p.acknowledgment)];
  for (const b of p.blocks) {
    if (b.text) parts.push(b.text);
    if (b.html) parts.push(stripTags(b.html));
    if (b.caption) parts.push(stripTags(b.caption));
    if (b.items) parts.push(...b.items.map(stripTags));
    if (b.rows) b.rows.forEach((r) => parts.push(...r.map(stripTags)));
  }
  p.references.forEach((r) => parts.push(stripTags(r.text)));
  const t = parts.join(' ').trim();
  return t ? t.split(/\s+/).length : 0;
}

// The IEEE conference skeleton for "new paper".
export function ieeeTemplatePaper() {
  const P = (html) => ({ id: uid(), type: 'paragraph', html });
  const S = (text) => ({ id: uid(), type: 'section', text });
  return {
    title: 'Conference Paper Title',
    authors: [
      { name: 'First Author', dept: 'Department of Computer Engineering', org: 'Organization', city: 'City, Country', email: 'email@example.com' },
      { name: 'Second Author', dept: 'Department of Computer Engineering', org: 'Organization', city: 'City, Country', email: 'email@example.com' },
    ],
    abstract: 'Write a short summary of the problem, what you did, and what you found.',
    keywords: 'keyword one, keyword two, keyword three',
    blocks: [
      S('Introduction'), P('Explain the problem and why it matters.'),
      S('Related Work'), P('Describe earlier work and cite it like this [1].'),
      S('Methodology'), P('Describe what you built and how it works.'),
      S('Results'), P('Report what you measured.'),
      S('Conclusion'), P('Sum up and say what comes next.'),
    ],
    acknowledgment: '',
    references: [{ id: uid(), text: 'A. Author, "Title of the paper," <i>Journal Name</i>, vol. 1, no. 1, pp. 1–10, 2024.' }],
  };
}

export function blankPaper() {
  return {
    title: 'Untitled Paper',
    authors: [{ name: 'Author Name', dept: 'Department', org: 'Organization', city: 'City, Country', email: 'email@example.com' }],
    abstract: '',
    keywords: '',
    blocks: [{ id: uid(), type: 'paragraph', html: '' }],
    acknowledgment: '',
    references: [],
  };
}

export function timeAgo(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
