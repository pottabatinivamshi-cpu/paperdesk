// The shape of a paper and helpers shared by the routes.
import { randomUUID } from 'crypto';

export const uid = () => randomUUID().slice(0, 8);

export function blankPaper() {
  return {
    title: 'Untitled Paper',
    authors: [
      { name: 'Author Name', dept: 'Department of Computer Engineering', org: 'Organization', city: 'City, Country', email: 'email@example.com' },
    ],
    abstract: '',
    keywords: '',
    blocks: [
      { id: uid(), type: 'section', text: 'Introduction' },
      { id: uid(), type: 'paragraph', html: '' },
    ],
    acknowledgment: '',
    references: [],
  };
}

// Plain text for word counts and search.
export function paperText(p) {
  const strip = (h = '') => String(h).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
  const parts = [p.title, p.abstract, p.keywords, p.acknowledgment];
  for (const b of p.blocks || []) {
    if (b.text) parts.push(b.text);
    if (b.html) parts.push(b.html);
    if (b.caption) parts.push(b.caption);
    if (b.items) parts.push(...b.items);
    if (b.rows) for (const r of b.rows) parts.push(...r);
  }
  for (const r of p.references || []) parts.push(r.text);
  return parts.map(strip).join(' ');
}

export function wordCount(p) {
  const t = paperText(p).trim();
  return t ? t.split(/\s+/).length : 0;
}

export function summary(doc) {
  return {
    id: doc.id,
    name: doc.name,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    starred: !!doc.starred,
    words: wordCount(doc.paper),
    paperTitle: doc.paper?.title || '',
  };
}
