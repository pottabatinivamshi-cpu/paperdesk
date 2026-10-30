// MongoDB storage, used when MONGODB_URI is set.
import { MongoClient } from 'mongodb';

export async function createMongoStore(uri, dbName = 'paperdesk') {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  const col = db.collection('docs');
  await col.createIndex({ id: 1 }, { unique: true });
  await col.createIndex({ updatedAt: -1 });

  const strip = (d) => {
    if (!d) return null;
    const { _id, ...rest } = d;
    return rest;
  };

  return {
    kind: 'mongodb',
    db,
    async list() {
      return (await col.find({}).toArray()).map(strip);
    },
    async get(id) {
      return strip(await col.findOne({ id }));
    },
    async insert(doc) {
      await col.insertOne({ ...doc });
      return doc;
    },
    async replace(id, doc) {
      const r = await col.replaceOne({ id }, { ...doc });
      return r.matchedCount ? doc : null;
    },
    async remove(id) {
      const r = await col.deleteOne({ id });
      return r.deletedCount > 0;
    },
  };
}
