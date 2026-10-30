// Where uploaded images live: a local folder, or MongoDB (GridFS) when MONGODB_URI is set.
// Hosts like Render wipe their disk on every restart, so online deployments should use MongoDB.
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { GridFSBucket } from 'mongodb';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
export const mimeOf = (name) => MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
export const safeName = (name) => (/^[A-Za-z0-9._-]+$/.test(name) ? name : null);

export function createDiskFiles(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return {
    kind: 'disk',
    async save(name, buffer) {
      await fsp.writeFile(path.join(dir, name), buffer);
    },
    async exists(name) {
      return fs.existsSync(path.join(dir, name));
    },
    async read(name) {
      try {
        return await fsp.readFile(path.join(dir, name));
      } catch {
        return null;
      }
    },
  };
}

export function createMongoFiles(db) {
  const bucket = new GridFSBucket(db, { bucketName: 'uploads' });
  const find = async (name) => (await bucket.find({ filename: name }).limit(1).toArray())[0];
  return {
    kind: 'mongodb',
    async save(name, buffer) {
      await new Promise((resolve, reject) => {
        const up = bucket.openUploadStream(name, { metadata: { contentType: mimeOf(name) } });
        up.on('finish', resolve).on('error', reject);
        up.end(buffer);
      });
    },
    async exists(name) {
      return !!(await find(name));
    },
    async read(name) {
      const f = await find(name);
      if (!f) return null;
      const chunks = [];
      await new Promise((resolve, reject) => {
        bucket.openDownloadStream(f._id).on('data', (c) => chunks.push(c)).on('end', resolve).on('error', reject);
      });
      return Buffer.concat(chunks);
    },
  };
}
