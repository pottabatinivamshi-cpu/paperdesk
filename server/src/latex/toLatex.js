// Turns a paper into a .tex file based on the IEEE conference template (IEEEtran).
import path from 'path';

const DEVANAGARI = /[ऀ-ॿ]/;

const ORD = ['1\\textsuperscript{st}', '2\\textsuperscript{nd}', '3\\textsuperscript{rd}'];
const ordinal = (i) => ORD[i] || `${i + 1}\\textsuperscript{th}`;

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

// Characters LaTeX treats specially, plus a few Unicode symbols pdflatex can't print.
const SYMBOLS = {
  '×': '$\\times$', '≤': '$\\le$', '≥': '$\\ge$', '→': '$\\rightarrow$', '←': '$\\leftarrow$',
  '∅': '$\\emptyset$', '∈': '$\\in$', '≠': '$\\neq$', '±': '$\\pm$', '≈': '$\\approx$',
  '∑': '$\\sum$', '·': '$\\cdot$', '…': '\\ldots{}', '•': '\\textbullet{}',
  '₀': '\\textsubscript{0}', '₁': '\\textsubscript{1}', '₂': '\\textsubscript{2}', '₃': '\\textsubscript{3}',
  '“': '``', '”': "''", '‘': '`', '’': "'", '–': '--', '—': '---', '−': '$-$',
};

function escapeText(s, ctx) {
  let out = '';
  for (const ch of s) {
    switch (ch) {
      case '\\': out += '\\textbackslash{}'; break;
      case '&': case '%': case '$': case '#': case '_': case '{': case '}': out += '\\' + ch; break;
      case '~': out += '\\textasciitilde{}'; break;
      case '^': out += '\\textasciicircum{}'; break;
      // A straight " opens after a space, bracket or line start and closes otherwise, so
      // "BPR: ..." prints with proper ``curly'' quotes instead of two closing ones.
      case '"': out += /(^|[\s(\[{\/-])$/.test(out) ? '``' : "''"; break;
      default: out += SYMBOLS[ch] ?? ch;
    }
  }
  // Citations like [3] become \cite{b3} when reference 3 exists.
  out = out.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (m, nums) => {
    const ids = nums.split(',').map((n) => parseInt(n, 10));
    if (ids.every((n) => n >= 1 && n <= ctx.refCount)) return `\\cite{${ids.map((n) => 'b' + n).join(',')}}`;
    return m;
  });
  // Devanagari runs need the Devanagari font (XeLaTeX only).
  if (ctx.xelatex) {
    out = out.replace(/[ऀ-ॿ]+(?:[\s‌‍]+[ऀ-ॿ]+)*/g, (m) => `\\hindi{${m}}`);
  }
  return out;
}

// Inline HTML (b, i, sub, sup) to LaTeX.
export function inline(html = '', ctx) {
  const tagRe = /<(\/?)([a-zA-Z0-9]+)[^>]*>/g;
  const map = { b: 'textbf', strong: 'textbf', i: 'textit', em: 'textit', sub: 'textsubscript', sup: 'textsuperscript', u: 'underline' };
  let out = '';
  let last = 0;
  let m;
  while ((m = tagRe.exec(html))) {
    out += escapeText(decodeEntities(html.slice(last, m.index)), ctx);
    last = tagRe.lastIndex;
    const [, close, tagRaw] = m;
    const tag = tagRaw.toLowerCase();
    if (tag === 'br') out += ' \\\\ ';
    else if (map[tag]) out += close ? '}' : `\\${map[tag]}{`;
  }
  out += escapeText(decodeEntities(html.slice(last)), ctx);
  // Close any braces left open by unbalanced tags.
  let depth = 0;
  for (const ch of out.replace(/\\[{}]/g, '')) {
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
  }
  return out + '}'.repeat(depth);
}

const plain = (html, ctx) => inline(String(html || '').replace(/<[^>]+>/g, ''), ctx);

function table(b, ctx) {
  const rows = b.rows || [];
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const wide = !!b.wide;
  const env = wide ? 'table*' : 'table';
  const avail = wide ? '\\textwidth' : '\\columnwidth';
  // Share the width that is really left after cell padding and rules (the old 0.96/cols
  // ignored both, so tables ran into the next column). Columns with more text get more room.
  const textLen = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, 'x').length;
  const lens = Array.from({ length: cols }, (_, c) => Math.min(40, Math.max(10, ...rows.map((r) => textLen(r[c])))));
  const sum = lens.reduce((x, y) => x + y, 0);
  const shares = lens.map((l) => Math.max(1, Math.floor((l / sum) * 1000)));
  const room = `(${avail}-${2 * cols}\\tabcolsep-${cols + 1}\\arrayrulewidth)`;
  const spec = '|' + shares.map((sh) => `>{\\raggedright\\arraybackslash}p{\\dimexpr${room}*${sh}/1000\\relax}`).join('|') + '|';
  const lines = rows.map((r, i) => {
    const cells = Array.from({ length: cols }, (_, c) => {
      const t = inline(r[c] || '', ctx);
      return i === 0 && b.header !== false ? `\\textbf{${t}}` : t;
    });
    return cells.join(' & ') + ' \\\\\n\\hline';
  });
  ctx.tableNo++;
  return [
    `\\begin{${env}}[htbp]`,
    `\\caption{${plain(b.caption, ctx)}}`,
    `\\label{tab${ctx.tableNo}}`,
    '\\begin{center}',
    '\\footnotesize',
    `\\setlength{\\tabcolsep}{4pt}`,
    `\\begin{tabular}{${spec}}`,
    '\\hline',
    ...lines,
    '\\end{tabular}',
    '\\end{center}',
    `\\end{${env}}`,
  ].join('\n');
}

function figure(b, ctx) {
  ctx.figNo++;
  const wide = !!b.wide;
  const env = wide ? 'figure*' : 'figure';
  const scale = Math.min(1, Math.max(0.1, (Number(b.width) || 100) / 100));
  const unit = wide ? '\\textwidth' : '\\columnwidth';
  let file = null;
  if (b.src) {
    const ext = path.extname(b.src.split('?')[0]) || '.png';
    file = `figures/fig${ctx.figNo}${ext}`;
    ctx.figures.push({ src: b.src, file });
  }
  return [
    `\\begin{${env}}[htbp]`,
    '\\centering',
    file ? `\\includegraphics[width=${scale.toFixed(2)}${unit},height=0.8\\textheight,keepaspectratio]{${file}}` : '\\fbox{\\parbox{0.8\\columnwidth}{\\centering Figure missing}}',
    `\\caption{${plain(b.caption, ctx)}}`,
    `\\label{fig${ctx.figNo}}`,
    `\\end{${env}}`,
  ].join('\n');
}

export function paperToLatex(paper) {
  const all = JSON.stringify(paper);
  const ctx = {
    xelatex: DEVANAGARI.test(all),
    refCount: (paper.references || []).length,
    figures: [],
    figNo: 0,
    tableNo: 0,
  };

  const pre = [
    '\\documentclass[conference]{IEEEtran}',
    '\\IEEEoverridecommandlockouts',
    '\\usepackage{cite}',
    '\\usepackage{amsmath,amssymb,amsfonts}',
    '\\usepackage{algorithmic}',
    '\\usepackage{graphicx}',
    '\\usepackage{textcomp}',
    '\\usepackage{xcolor}',
    '\\usepackage{array}',
    '\\usepackage{url}',
  ];
  if (ctx.xelatex) {
    pre.push(
      '% This paper contains Devanagari text, so compile it with XeLaTeX.',
      '\\usepackage{fontspec}',
      '\\setmainfont{TeX Gyre Termes}',
      '\\newfontfamily\\hindifont[Path=fonts/, Script=Devanagari]{FreeSerif.ttf}',
      '\\newcommand{\\hindi}[1]{{\\hindifont #1}}',
    );
  }
  pre.push(
    '\\def\\BibTeX{{\\rm B\\kern-.05em{\\sc i\\kern-.025em b}\\kern-.08em',
    '    T\\kern-.1667em\\lower.7ex\\hbox{E}\\kern-.125emX}}',
    '\\begin{document}',
    '',
  );

  const out = [...pre];
  out.push(`\\title{${plain(paper.title, ctx)}}`, '');

  const authors = (paper.authors || []).map((a, i) => {
    const lines = [a.dept, a.org, a.city, a.email].filter(Boolean);
    const aff = lines
      .map((l, j) => (j < 2 ? `\\textit{${plain(l, ctx)}}` : plain(l, ctx)))
      .join(' \\\\\n');
    return `\\IEEEauthorblockN{${ordinal(i)} ${plain(a.name, ctx)}}\n\\IEEEauthorblockA{${aff}}`;
  });
  out.push(`\\author{${authors.join('\n\\and\n')}\n}`, '', '\\maketitle', '');

  if (paper.abstract) out.push('\\begin{abstract}', inline(paper.abstract, ctx), '\\end{abstract}', '');
  if (paper.keywords) out.push('\\begin{IEEEkeywords}', inline(paper.keywords, ctx), '\\end{IEEEkeywords}', '');

  for (const b of paper.blocks || []) {
    switch (b.type) {
      case 'section': out.push(`\\section{${plain(b.text, ctx)}}`); break;
      case 'subsection': out.push(`\\subsection{${plain(b.text, ctx)}}`); break;
      case 'subsubsection': out.push(`\\subsubsection{${plain(b.text, ctx)}}`); break;
      case 'paragraph': if ((b.html || '').trim()) out.push(inline(b.html, ctx), ''); break;
      case 'list': {
        const env = b.ordered ? 'enumerate' : 'itemize';
        out.push(`\\begin{${env}}`, ...(b.items || []).map((it) => `\\item ${inline(it, ctx)}`), `\\end{${env}}`, '');
        break;
      }
      case 'equation': {
        const body = (b.latex || '').trim() || '\\;';
        // A line break (\\) in the equation means "split this over several lines".
        if (/\\\\/.test(body) && !/\\begin\{/.test(body)) out.push('\\begin{equation}', '\\begin{split}', body, '\\end{split}', '\\end{equation}', '');
        else out.push('\\begin{equation}', body, '\\end{equation}', '');
        break;
      }
      case 'table': out.push(table(b, ctx), ''); break;
      case 'figure': out.push(figure(b, ctx), ''); break;
      default: break;
    }
  }

  if ((paper.acknowledgment || '').trim()) {
    out.push('\\section*{Acknowledgment}', inline(paper.acknowledgment, ctx), '');
  }

  if ((paper.references || []).length) {
    out.push('\\begin{thebibliography}{00}');
    paper.references.forEach((r, i) => out.push(`\\bibitem{b${i + 1}} ${inline(r.text, ctx)}`));
    out.push('\\end{thebibliography}', '');
  }

  out.push('\\end{document}', '');
  return { tex: out.join('\n'), figures: ctx.figures, engine: ctx.xelatex ? 'xelatex' : 'pdflatex' };
}
