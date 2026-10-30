// Stores every document in one JSON file. Good for a laptop or a small team server.
import fs from 'fs/promises';
import path from 'path';

export function createJsonStore(dataDir) {
  const file = path.join(dataDir, 'docs.json');
  let cache = null;
  let writing = Promise.resolve();

  async function load() {
    if (cache) return cache;
    try {
      cache = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
      cache = {};
    }
    return cache;
  }

  // Writes go through a queue so two quick saves never interleave.
  function persist() {
    writing = writing.then(async () => {
      const tmp = file + '.tmp';
      await fs.writeFile(tmp, JSON.stringify(cache, null, 2));
      await fs.rename(tmp, file);
    });
    return writing;
  }

  return {
    kind: 'json',
    async list() {
      const all = await load();
      return Object.values(all);
    },
    async get(id) {
      const all = await load();
      return all[id] || null;
    },
    async insert(doc) {
      const all = await load();
      all[doc.id] = doc;
      await persist();
      return doc;
    },
    async replace(id, doc) {
      const all = await load();
      if (!all[id]) return null;
      all[id] = doc;
      await persist();
      return doc;
    },
    async remove(id) {
      const all = await load();
      if (!all[id]) return false;
      delete all[id];
      await persist();
      return true;
    },
  };
}
