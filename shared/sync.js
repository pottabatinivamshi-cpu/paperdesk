// Live-editing sync shared by the browser and the server.
//
// How it stays consistent: the server keeps the one true paper and a version number. A client
// sends the edits between its "shadow" (the server paper as it last saw it) and its own copy.
// The server applies edits in arrival order, bumps the version and forwards them to everyone
// else; the sender gets an ack. Every client applies the same edits in the same order to its
// shadow, so all shadows equal the server paper. A client's own copy is its shadow plus its
// unsent typing; incoming edits are applied to it too.
//
// Text is sent as diff-match-patch patches, which carry a little surrounding text, so two people
// typing in the same paragraph both keep their words. Everything else (images, widths, block
// order, authors) is sent as values; the last write wins. Blocks and references are addressed
// by id, so inserts, deletes and moves by different people combine.
//
// The diff-match-patch class is passed in, so this file has no imports of its own.

const TOP_TEXT = ['title', 'abstract', 'keywords', 'acknowledgment'];
const TOP_VALUE = ['authors', 'pageLimit'];
const COLLS = ['blocks', 'references'];
const ITEM_TEXT = ['html', 'text', 'caption', 'latex'];

const same = (a, b) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

export function createSync(DiffMatchPatch) {
  const dmp = new DiffMatchPatch();
  dmp.Diff_Timeout = 0.2;
  dmp.Match_Threshold = 0.35;
  dmp.Patch_DeleteThreshold = 0.45;

  const textPatch = (a, b) => dmp.patch_toText(dmp.patch_make(a || '', b || ''));
  const applyText = (cur, patch) => (patch ? dmp.patch_apply(dmp.patch_fromText(patch), cur || '')[0] : cur || '');

  // Edits that turn item a into item b (same id).
  function itemEdits(coll, a, b) {
    const out = [];
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      if (k === 'id' || same(a[k], b[k])) continue;
      if (ITEM_TEXT.includes(k) && typeof (b[k] ?? '') === 'string' && typeof (a[k] ?? '') === 'string') {
        out.push({ k: 'bu', coll, id: b.id, field: k, patch: textPatch(a[k], b[k]) });
      } else if (k === 'items' && Array.isArray(a.items) && Array.isArray(b.items) && a.items.length === b.items.length) {
        b.items.forEach((t, i) => { if (t !== a.items[i]) out.push({ k: 'bu', coll, id: b.id, field: 'items', idx: i, patch: textPatch(a.items[i], t) }); });
      } else if (k === 'rows' && Array.isArray(a.rows) && Array.isArray(b.rows) && a.rows.length === b.rows.length && a.rows.every((r, i) => r.length === b.rows[i].length)) {
        b.rows.forEach((r, ri) => r.forEach((c, ci) => { if (c !== a.rows[ri][ci]) out.push({ k: 'bu', coll, id: b.id, field: 'rows', r: ri, c: ci, patch: textPatch(a.rows[ri][ci], c) }); }));
      } else {
        out.push({ k: 'bu', coll, id: b.id, field: k, value: clone(b[k]) });
      }
    }
    return out;
  }

  // Longest common subsequence of two id lists, as a Set of the ids that kept their order.
  function stableIds(a, b) {
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const keep = new Set();
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[i] === b[j]) { keep.add(a[i]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
    }
    return keep;
  }

  // All edits that turn paper a into paper b.
  function diff(a, b) {
    const out = [];
    for (const key of TOP_TEXT) if ((a[key] || '') !== (b[key] || '')) out.push({ k: 'f', key, patch: textPatch(a[key], b[key]) });
    for (const key of TOP_VALUE) if (!same(a[key], b[key])) out.push({ k: 'f', key, value: clone(b[key]) });
    for (const coll of COLLS) {
      const A = a[coll] || [];
      const B = b[coll] || [];
      if (A === B) continue;
      const byA = new Map(A.map((x) => [x.id, x]));
      const byB = new Map(B.map((x) => [x.id, x]));
      for (const x of A) if (!byB.has(x.id)) out.push({ k: 'bd', coll, id: x.id });
      const commonA = A.filter((x) => byB.has(x.id)).map((x) => x.id);
      const commonB = B.filter((x) => byA.has(x.id)).map((x) => x.id);
      const keep = stableIds(commonA, commonB);
      B.forEach((x, i) => {
        const after = i ? B[i - 1].id : null;
        if (!byA.has(x.id)) out.push({ k: 'bi', coll, id: x.id, after, value: clone(x) });
        else {
          if (!keep.has(x.id)) out.push({ k: 'bm', coll, id: x.id, after });
          if (byA.get(x.id) !== x) out.push(...itemEdits(coll, byA.get(x.id), x));
        }
      });
    }
    return out;
  }

  const place = (list, item, after) => {
    const i = after == null ? -1 : list.findIndex((x) => x.id === after);
    list.splice(after != null && i < 0 ? list.length : i + 1, 0, item);
  };

  // Apply edits to a paper (returns a new paper; untouched parts are shared).
  function apply(paper, edits) {
    if (!edits?.length) return paper;
    const p = { ...paper };
    const lists = {};
    const list = (coll) => (lists[coll] ||= (p[coll] = [...(p[coll] || [])]));
    for (const e of edits) {
      if (e.k === 'f') p[e.key] = 'patch' in e ? applyText(p[e.key], e.patch) : clone(e.value);
      else if (e.k === 'bd') { const L = list(e.coll); const i = L.findIndex((x) => x.id === e.id); if (i >= 0) L.splice(i, 1); }
      else if (e.k === 'bi') {
        const L = list(e.coll);
        const i = L.findIndex((x) => x.id === e.id);
        if (i >= 0) L.splice(i, 1);
        place(L, clone(e.value), e.after);
      } else if (e.k === 'bm') {
        const L = list(e.coll);
        const i = L.findIndex((x) => x.id === e.id);
        if (i < 0 || e.after === e.id) continue;
        const [x] = L.splice(i, 1);
        place(L, x, e.after);
      } else if (e.k === 'bu') {
        const L = list(e.coll);
        const i = L.findIndex((x) => x.id === e.id);
        if (i < 0) continue; // someone deleted it meanwhile: the delete wins
        const x = { ...L[i] };
        if (e.field === 'items' && e.idx != null) {
          x.items = [...(x.items || [])];
          if (e.idx < x.items.length) x.items[e.idx] = applyText(x.items[e.idx], e.patch);
        } else if (e.field === 'rows' && e.r != null) {
          x.rows = (x.rows || []).map((r) => [...r]);
          if (x.rows[e.r] && e.c < x.rows[e.r].length) x.rows[e.r][e.c] = applyText(x.rows[e.r][e.c], e.patch);
        } else if ('patch' in e) x[e.field] = applyText(x[e.field], e.patch);
        else x[e.field] = clone(e.value);
        L[i] = x;
      }
    }
    return p;
  }

  return { diff, apply, same };
}
