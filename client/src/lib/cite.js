// Citations are written in the text as [3] or [2, 5], numbered by position in the reference
// list, the same rule the LaTeX export uses to turn them into \cite{}. Brackets holding a
// number outside 1..count (like [0, 1]) are not citations and are never touched.
const CITE_RE = /\[(\d+(?:\s*,\s*\d+)*)\]/g;
export const BROKEN = '[?]';

const nums = (inner) => inner.split(',').map((n) => parseInt(n, 10));
const isCite = (list, count) => list.every((n) => n >= 1 && n <= count);

// Rewrite citations in a piece of HTML (only in text, never inside tags).
function mapHtml(html, fn) {
  if (!html || !html.includes('[')) return html;
  return html.replace(/(<[^>]*>)|([^<]+)/g, (m, tag, text) => (tag ? tag : text.replace(CITE_RE, fn)));
}

// Apply fn to every text field of the paper that can hold citations.
export function mapPaperText(p, fn) {
  const blocks = p.blocks.map((b) => {
    const n = { ...b };
    if (b.html != null) n.html = fn(b.html);
    if (b.caption != null) n.caption = fn(b.caption);
    if (b.items) n.items = b.items.map(fn);
    if (b.rows) n.rows = b.rows.map((r) => r.map(fn));
    return n;
  });
  return { ...p, abstract: fn(p.abstract || ''), acknowledgment: fn(p.acknowledgment || ''), blocks };
}

// Renumber citations from the old reference order to the new one, matched by reference id.
// A citation to a reference that no longer exists becomes [?] so the checker can flag it.
export function renumber(paper, oldRefs, newRefs) {
  const pos = new Map(newRefs.map((r, i) => [r.id, i + 1]));
  const map = oldRefs.map((r) => pos.get(r.id) ?? null); // old number - 1 -> new number
  if (map.every((v, i) => v === i + 1) && oldRefs.length === newRefs.length) return paper;
  const count = oldRefs.length;
  return mapPaperText(paper, (html) =>
    mapHtml(html, (m, inner) => {
      const list = nums(inner);
      if (!isCite(list, count)) return m;
      const out = [...new Set(list.map((n) => map[n - 1]).filter((n) => n != null))];
      return out.length ? `[${out.join(', ')}]` : BROKEN;
    }),
  );
}

// Keep citations in step whenever an edit changes the reference list.
export function withCitationsKept(before, after) {
  if (!before || !after || before.references === after.references) return after;
  const a = (before.references || []).map((r) => r.id).join('|');
  const b = (after.references || []).map((r) => r.id).join('|');
  if (a === b) return after;
  return renumber(after, before.references || [], after.references || []);
}

// Every citation in reading order: [{ blockId, nums, text }].
export function citationsInOrder(p) {
  const count = (p.references || []).length;
  const out = [];
  const scan = (html, blockId) => {
    String(html || '').replace(/(<[^>]*>)|([^<]+)/g, (m, tag, text) => {
      if (text) text.replace(/\[(\d+(?:\s*,\s*\d+)*|\?)\]/g, (c, inner) => {
        if (inner === '?') out.push({ blockId, nums: [], text: c, broken: true });
        else {
          const list = nums(inner);
          if (list.every((n) => n >= 1 && n <= count)) out.push({ blockId, nums: list, text: c });
          else if (list.some((n) => n > count) && list.every((n) => n >= 1)) out.push({ blockId, nums: list, text: c, broken: true });
        }
        return c;
      });
      return m;
    });
  };
  scan(p.abstract, 'abstract');
  for (const b of p.blocks) {
    if (b.html != null) scan(b.html, b.id);
    if (b.items) b.items.forEach((it) => scan(it, b.id));
    if (b.rows) b.rows.forEach((r) => r.forEach((c) => scan(c, b.id)));
    if (b.caption != null) scan(b.caption, b.id);
  }
  scan(p.acknowledgment, 'ack');
  return out;
}

// IEEE numbers references in the order they are first cited. Returns the paper with the
// reference list reordered (cited ones first, by first citation, then the rest as they were).
// It does not rewrite the citations itself: every edit goes through withCitationsKept, which
// renumbers them from the old order to the new one.
export function sortByFirstCitation(p) {
  const refs = p.references || [];
  const seen = firstCitationOrder(p);
  return { ...p, references: [...seen.map((n) => refs[n - 1]).filter(Boolean), ...refs.filter((_, i) => !seen.includes(i + 1))] };
}

// Reference numbers in the order they are first cited.
export function firstCitationOrder(p) {
  const seen = [];
  const count = (p.references || []).length;
  for (const c of citationsInOrder(p)) {
    if (c.broken) continue; // [?] or a number past the end: nothing to order
    for (const n of c.nums) if (n >= 1 && n <= count && !seen.includes(n)) seen.push(n);
  }
  return seen;
}
