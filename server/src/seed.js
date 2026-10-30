// On first run, loads the Bibliogram paper so there is a real document to start from.
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';

const SEED_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../seed');

export async function seedIfEmpty(store, files, log) {
  if ((await store.list()).length) return;
  const file = path.join(SEED_DIR, 'bibliogram.json');
  if (!fs.existsSync(file)) return;
  const figDir = path.join(SEED_DIR, 'figures');
  if (fs.existsSync(figDir)) {
    for (const f of fs.readdirSync(figDir)) {
      const name = `seed-${f}`;
      if (!(await files.exists(name))) await files.save(name, fs.readFileSync(path.join(figDir, f)));
    }
  }
  const paper = JSON.parse(fs.readFileSync(file, 'utf8'));
  const t = new Date().toISOString();
  await store.insert({
    id: randomUUID(),
    name: 'Bibliogram Research Paper',
    createdAt: t,
    updatedAt: t,
    rev: 1,
    starred: true,
    paper,
    revisions: [{ id: randomUUID().slice(0, 8), at: t, label: 'Imported from Sem 5 PDF', name: 'Bibliogram Research Paper', paper }],
  });
  log('🌱 Added the Bibliogram paper as your first document');
}
