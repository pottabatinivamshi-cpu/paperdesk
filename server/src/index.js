import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { randomUUID } from 'crypto';
import net from 'net';
import dns from 'dns/promises';
import { createJsonStore } from './storage/jsonStore.js';
import { createMongoStore } from './storage/mongoStore.js';
import { blankPaper, summary, wordCount } from './paper.js';
import { zipProject, compilePdf } from './latex/export.js';
import { paperToLatex } from './latex/toLatex.js';
import { seedIfEmpty } from './seed.js';
import { createDiskFiles, createMongoFiles, mimeOf, safeName } from './storage/files.js';
import { createAuth } from './auth.js';
import { createLive } from './live.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const UPLOADS = path.join(DATA_DIR, 'uploads');
const PORT = Number(process.env.PORT || 4000);
const MAX_REVISIONS = 40;
const REVISION_EVERY_MS = 5 * 60 * 1000;

const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

let store;
if (process.env.MONGODB_URI) {
  store = await createMongoStore(process.env.MONGODB_URI, process.env.MONGODB_DB || 'paperdesk');
  log('🍃 Connected to MongoDB');
} else {
  store = createJsonStore(DATA_DIR);
  log(`📁 Using local file storage in ${DATA_DIR}`);
}
const files = store.db ? createMongoFiles(store.db) : createDiskFiles(UPLOADS);
log(files.kind === 'mongodb' ? '🖼️  Images are stored in MongoDB' : `🖼️  Images are stored in ${UPLOADS}`);
await seedIfEmpty(store, files, log);

const auth = createAuth(process.env.APP_PASSWORD || '', log);
log(auth.enabled ? '🔐 Team password is on' : '🔓 No password set (APP_PASSWORD is empty)');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '20mb' }));
auth.routes(app);
app.get('/api/health', (req, res) => res.json({ ok: true, storage: store.kind, files: files.kind }));
app.use('/api', auth.guard);
app.use('/uploads', auth.guard);

app.get('/uploads/:name', async (req, res) => {
  const name = safeName(req.params.name);
  const data = name ? await files.read(name) : null;
  if (!data) return res.status(404).end();
  res.setHeader('Content-Type', mimeOf(name));
  res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
  res.send(data);
});

const now = () => new Date().toISOString();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

function snapshot(doc, label) {
  doc.revisions = doc.revisions || [];
  doc.revisions.unshift({ id: randomUUID().slice(0, 8), at: now(), label: label || '', name: doc.name, paper: structuredClone(doc.paper) });
  doc.revisions = doc.revisions.slice(0, MAX_REVISIONS);
}

// An automatic history entry at most every few minutes.
function snapshotIfDue(doc) {
  const lastAt = doc.revisions?.[0]?.at;
  if (!lastAt || Date.now() - Date.parse(lastAt) > REVISION_EVERY_MS) snapshot(doc);
}

const publicDoc = ({ revisions, ...d }) => ({ ...d, revisionCount: (revisions || []).length });
// Live editing is set up once the HTTP server exists (bottom of this file).
let live = { currentPaper: (d) => d.paper, isLive: () => false, flush: async () => {}, reset: async () => {}, close: () => {}, flushAll: async () => {} };
const withLivePaper = (doc) => doc && { ...doc, paper: live.currentPaper(doc) };

// ── Documents ────────────────────────────────────────────
app.get('/api/docs', wrap(async (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  let docs = (await store.list()).map(summary);
  if (q) docs = docs.filter((d) => d.name.toLowerCase().includes(q) || d.paperTitle.toLowerCase().includes(q));
  docs.sort((a, b) => (b.starred - a.starred) || b.updatedAt.localeCompare(a.updatedAt));
  res.json(docs);
}));

app.post('/api/docs', wrap(async (req, res) => {
  const t = now();
  const doc = {
    id: randomUUID(),
    name: (req.body?.name || 'Untitled document').slice(0, 200),
    createdAt: t,
    updatedAt: t,
    rev: 1,
    starred: false,
    paper: req.body?.paper || blankPaper(),
    revisions: [],
  };
  snapshot(doc, 'Created');
  await store.insert(doc);
  log(`📝 Created "${doc.name}"`);
  res.status(201).json(publicDoc(doc));
}));

app.get('/api/docs/:id', wrap(async (req, res) => {
  const doc = withLivePaper(await store.get(req.params.id));
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  res.json(publicDoc(doc));
}));

// Save the paper. baseRev stops two people from silently overwriting each other.
app.put('/api/docs/:id', wrap(async (req, res) => {
  const doc = await store.get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  const { paper, baseRev } = req.body || {};
  if (!paper) return res.status(400).json({ error: 'Missing paper' });
  if (live.isLive(doc.id)) {
    // People are editing live; a whole-paper save would undo their typing.
    return res.status(409).json({ error: 'This document is being edited live. Reload to join in.', doc: publicDoc(withLivePaper(doc)) });
  }
  if (baseRev != null && baseRev !== doc.rev) {
    log(`⚠️  Save conflict on "${doc.name}" (client rev ${baseRev}, server rev ${doc.rev})`);
    return res.status(409).json({ error: 'This document was changed somewhere else.', doc: publicDoc(doc) });
  }
  doc.paper = paper;
  doc.rev = (doc.rev || 1) + 1;
  doc.updatedAt = now();
  snapshotIfDue(doc);
  await store.replace(doc.id, doc);
  log(`💾 Saved "${doc.name}" · rev ${doc.rev} · ${wordCount(paper)} words`);
  res.json({ rev: doc.rev, updatedAt: doc.updatedAt });
}));

// Rename or star.
app.patch('/api/docs/:id', wrap(async (req, res) => {
  const doc = await store.get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  if (typeof req.body?.name === 'string') {
    const name = req.body.name.trim().slice(0, 200) || 'Untitled document';
    log(`✏️  Renamed "${doc.name}" → "${name}"`);
    doc.name = name;
  }
  if (typeof req.body?.starred === 'boolean') doc.starred = req.body.starred;
  doc.updatedAt = now();
  await store.replace(doc.id, doc);
  res.json(summary(doc));
}));

app.post('/api/docs/:id/copy', wrap(async (req, res) => {
  const src = await store.get(req.params.id);
  if (!src) return res.status(404).json({ error: 'Document not found' });
  const t = now();
  const doc = {
    id: randomUUID(),
    name: (req.body?.name || `Copy of ${src.name}`).slice(0, 200),
    createdAt: t,
    updatedAt: t,
    rev: 1,
    starred: false,
    paper: structuredClone(live.currentPaper(src)),
    revisions: [],
  };
  snapshot(doc, `Copied from "${src.name}"`);
  await store.insert(doc);
  log(`📄 Copied "${src.name}" → "${doc.name}"`);
  res.status(201).json(publicDoc(doc));
}));

app.delete('/api/docs/:id', wrap(async (req, res) => {
  const doc = await store.get(req.params.id);
  live.close(req.params.id);
  const ok = await store.remove(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Document not found' });
  log(`🗑️  Deleted "${doc?.name}"`);
  res.json({ ok: true });
}));

// ── Version history ──────────────────────────────────────
app.get('/api/docs/:id/revisions', wrap(async (req, res) => {
  const doc = await store.get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  res.json((doc.revisions || []).map(({ paper, ...r }) => ({ ...r, words: wordCount(paper) })));
}));

app.get('/api/docs/:id/revisions/:rid', wrap(async (req, res) => {
  const doc = await store.get(req.params.id);
  const r = doc?.revisions?.find((x) => x.id === req.params.rid);
  if (!r) return res.status(404).json({ error: 'Version not found' });
  res.json(r);
}));

app.post('/api/docs/:id/revisions', wrap(async (req, res) => {
  await live.flush(req.params.id);
  const doc = await store.get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  snapshot(doc, (req.body?.label || 'Named version').slice(0, 80));
  await store.replace(doc.id, doc);
  log(`📌 Saved a named version of "${doc.name}"`);
  res.json({ ok: true });
}));

app.post('/api/docs/:id/revisions/:rid/restore', wrap(async (req, res) => {
  const doc = await store.get(req.params.id);
  const r = doc?.revisions?.find((x) => x.id === req.params.rid);
  if (!r) return res.status(404).json({ error: 'Version not found' });
  doc.paper = live.currentPaper(doc);
  snapshot(doc, 'Before restore');
  doc.paper = structuredClone(r.paper);
  doc.rev = (doc.rev || 1) + 1;
  doc.updatedAt = now();
  await store.replace(doc.id, doc);
  await live.reset(doc.id, doc.paper);
  log(`⏪ Restored "${doc.name}" to the version from ${r.at}`);
  res.json(publicDoc(doc));
}));

// ── Uploads ──────────────────────────────────────────────
// Copy an image from the web into our own storage (images inside text pasted from Google
// Docs or a web page point at someone else's server). Only public http(s) addresses are
// fetched, so a pasted link can't make the server reach into a private network.
const isPrivateIp = (ip) => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:') && isPrivateIp(v.slice(7));
};
const IMAGE_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };

app.post('/api/uploads/from-url', wrap(async (req, res) => {
  let url;
  try { url = new URL(String(req.body?.url || '')); } catch { return res.status(400).json({ error: 'Not a valid address.' }); }
  if (!/^https?:$/.test(url.protocol)) return res.status(400).json({ error: 'Only web images can be copied.' });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    // Follow up to 4 redirects by hand, checking every hop's address.
    let r;
    for (let hop = 0; hop < 5; hop++) {
      const { address } = await dns.lookup(url.hostname).catch(() => ({}));
      if (!address || isPrivateIp(address)) return res.status(400).json({ error: 'That address is not allowed.' });
      r = await fetch(url, { signal: ctrl.signal, redirect: 'manual', headers: { 'User-Agent': 'PaperDesk/1.0' } });
      const loc = r.status >= 300 && r.status < 400 && r.headers.get('location');
      if (!loc) break;
      url = new URL(loc, url);
      if (!/^https?:$/.test(url.protocol)) return res.status(400).json({ error: 'Only web images can be copied.' });
    }
    const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!r.ok || !IMAGE_EXT[type]) return res.status(400).json({ error: 'That address is not a PNG, JPG, GIF or WebP image.' });
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 15 * 1024 * 1024) return res.status(413).json({ error: 'Image is larger than 15 MB.' });
    const name = `${randomUUID()}${IMAGE_EXT[type]}`;
    await files.save(name, buf);
    log(`🌐 Copied a pasted image from ${url.hostname} (${Math.round(buf.length / 1024)} KB)`);
    res.json({ url: `/uploads/${name}` });
  } catch (e) {
    res.status(502).json({ error: e.name === 'AbortError' ? 'The image took too long to download.' : 'Could not download that image.' });
  } finally {
    clearTimeout(timer);
  }
}));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(png|jpe?g|gif|webp)$/.test(file.mimetype)),
});

app.post('/api/uploads', upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload a PNG, JPG, GIF or WebP image.' });
  const ext = (path.extname(req.file.originalname) || '.png').toLowerCase().replace(/[^.a-z0-9]/g, '') || '.png';
  const name = `${randomUUID()}${ext}`;
  await files.save(name, req.file.buffer);
  log(`🖼️  Uploaded ${req.file.originalname} (${Math.round(req.file.size / 1024)} KB)`);
  res.json({ url: `/uploads/${name}` });
}));

// ── Export ───────────────────────────────────────────────
app.get('/api/docs/:id/latex', wrap(async (req, res) => {
  const doc = await store.get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  log(`📦 Exporting LaTeX for "${doc.name}"`);
  await zipProject(withLivePaper(doc), files, res);
}));

app.get('/api/docs/:id/latex/source', wrap(async (req, res) => {
  const doc = await store.get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  const { tex, engine } = paperToLatex(live.currentPaper(doc));
  res.json({ tex, engine });
}));

app.get('/api/docs/:id/pdf', wrap(async (req, res) => {
  const doc = await store.get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  log(`🛠️  Compiling PDF for "${doc.name}"…`);
  const out = await compilePdf(withLivePaper(doc), files);
  if (out.error) {
    log(`❌ PDF failed: ${out.error}`);
    return res.status(out.status || 500).json({ error: out.error, log: out.log });
  }
  log(`✅ PDF ready (${out.engine}, ${Math.round(out.pdf.length / 1024)} KB)`);
  const safe = (doc.name || 'paper').replace(/[^A-Za-z0-9-_ ]+/g, '').trim().replace(/\s+/g, '_') || 'paper';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${safe}_IEEE.pdf"`);
  res.send(out.pdf);
}));

// ── Built client (production) ────────────────────────────
const CLIENT_DIST = path.resolve(ROOT, '../client/dist');
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get(/^\/(?!api|uploads).*/, (req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
}

app.use((err, req, res, next) => {
  log('💥', err);
  res.status(500).json({ error: err.message || 'Server error' });
});

const server = app.listen(PORT, () => log(`🚀 PaperDesk running on http://localhost:${PORT}`));
live = createLive({ server, store, auth, log, snapshotIfDue, wordCount });
log('🤝 Live editing is on');

// Render stops the old server on every deploy: write open live rooms first.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, async () => {
    log(`🛑 ${sig}: saving open documents…`);
    await live.flushAll().catch(() => {});
    process.exit(0);
  });
}
