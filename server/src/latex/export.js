// Builds the Overleaf-ready zip and, when a TeX engine is installed, the compiled PDF.
import fs from 'fs/promises';
import fssync from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import archiver from 'archiver';
import { paperToLatex } from './toLatex.js';

const TEMPLATE_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../template');

// Only images we stored ourselves are bundled.
const uploadName = (src) => (String(src).match(/\/uploads\/([A-Za-z0-9._-]+)$/) || [])[1] || null;

const readme = (engine) => `IEEE paper exported from PaperDesk
==================================

Files
  main.tex       the paper, built on the IEEE conference template (IEEEtran)
  IEEEtran.cls   the IEEE class file from your template
  figures/       every figure in the paper
${engine === 'xelatex' ? '  fonts/         FreeSerif, used for the Devanagari (Hindi) text\n' : ''}
Compile
  Overleaf: New Project > Upload Project > pick this zip.
${engine === 'xelatex'
    ? '  Then Menu > Compiler > XeLaTeX (the paper has Hindi text, which pdfLaTeX cannot print).'
    : '  The default pdfLaTeX compiler works.'}
  Locally:  ${engine} main.tex  (run it twice so references and numbering settle)
`;

export async function writeProject(doc, dir, files) {
  const { tex, figures, engine } = paperToLatex(doc.paper);
  await fs.mkdir(path.join(dir, 'figures'), { recursive: true });
  await fs.writeFile(path.join(dir, 'main.tex'), tex);
  await fs.copyFile(path.join(TEMPLATE_DIR, 'IEEEtran.cls'), path.join(dir, 'IEEEtran.cls'));
  if (engine === 'xelatex') {
    await fs.mkdir(path.join(dir, 'fonts'), { recursive: true });
    await fs.copyFile(path.join(TEMPLATE_DIR, 'FreeSerif.ttf'), path.join(dir, 'fonts', 'FreeSerif.ttf'));
  }
  const missing = [];
  for (const f of figures) {
    const name = uploadName(f.src);
    const data = name ? await files.read(name) : null;
    if (data) await fs.writeFile(path.join(dir, f.file), data);
    else missing.push(f.file);
  }
  await fs.writeFile(path.join(dir, 'README.txt'), readme(engine));
  return { engine, missing };
}

export async function zipProject(doc, files, res) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'paperdesk-'));
  try {
    await writeProject(doc, tmp, files);
    const safe = (doc.name || 'paper').replace(/[^A-Za-z0-9-_ ]+/g, '').trim().replace(/\s+/g, '_') || 'paper';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safe}_IEEE_LaTeX.zip"`);
    const zip = archiver('zip', { zlib: { level: 9 } });
    zip.pipe(res);
    zip.directory(tmp, false);
    await zip.finalize();
  } finally {
    setTimeout(() => fs.rm(tmp, { recursive: true, force: true }), 5000);
  }
}

const run = (cmd, args, cwd) =>
  new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: 120000, maxBuffer: 20 * 1024 * 1024 }, (err, stdout) => {
      resolve({ ok: !err, code: err?.code, log: String(stdout || '') });
    });
  });

export async function hasEngine(engine) {
  const r = await run(engine, ['--version'], os.tmpdir());
  return r.ok;
}

export async function compilePdf(doc, files) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'paperdesk-pdf-'));
  try {
    const { engine } = await writeProject(doc, tmp, files);
    if (!(await hasEngine(engine))) {
      return { error: `${engine} is not installed on this server. Download the LaTeX zip and compile it on Overleaf instead.`, status: 501 };
    }
    const args = ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'];
    let r = await run(engine, args, tmp);
    if (r.ok) r = await run(engine, args, tmp);
    const pdfPath = path.join(tmp, 'main.pdf');
    if (!r.ok || !fssync.existsSync(pdfPath)) {
      const errLines = r.log.split('\n').filter((l) => l.startsWith('!') || /^l\.\d+/.test(l)).slice(0, 12).join('\n');
      return { error: 'LaTeX could not compile the paper.', log: errLines || r.log.slice(-3000), status: 422 };
    }
    return { pdf: await fs.readFile(pdfPath), engine };
  } finally {
    setTimeout(() => fs.rm(tmp, { recursive: true, force: true }), 5000);
  }
}
