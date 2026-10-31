// Live editing over WebSocket: one room per open document.
// Protocol (JSON messages):
//   server → client  init  { v, paper, me, peers }      on connect, and after a version restore
//   client → server  edits { edits }                   changes since its shadow
//   server → client  ack   { v }                        your edits are version v
//   server → client  edits { v, edits, from }          someone else's edits, version v
//   client → server  hello { name, color }  /  where { block }
//   server → client  peers { peers }                   who is here and which block they're in
//   server → client  saved { at }                      the room was written to the database
import { WebSocketServer } from 'ws';
import DiffMatchPatch from 'diff-match-patch';
import { randomUUID } from 'crypto';
import { createSync } from '../../shared/sync.js';

const { apply } = createSync(DiffMatchPatch);
const SAVE_AFTER_MS = 1500;

export function createLive({ server, store, auth, log, snapshotIfDue, wordCount }) {
  const rooms = new Map(); // doc id -> room
  // Batch ids applied per document, kept after a room closes so a batch resent on reconnect
  // is never applied twice.
  const appliedByDoc = new Map();

  async function openRoom(id) {
    if (rooms.has(id)) return rooms.get(id);
    const doc = await store.get(id);
    if (!doc) return null;
    if (rooms.has(id)) return rooms.get(id); // opened while we were loading
    const room = { id, paper: doc.paper, name: doc.name, v: 0, clients: new Map(), dirty: false, timer: null, saving: null, applied: appliedByDoc.get(id) || [] };
    appliedByDoc.set(id, room.applied);
    if (appliedByDoc.size > 500) appliedByDoc.delete(appliedByDoc.keys().next().value);
    rooms.set(id, room);
    log(`🟢 Live room opened for "${doc.name}"`);
    return room;
  }

  // Write the room's paper back (read-modify-write, so renames and stars made meanwhile stay).
  async function persist(room) {
    clearTimeout(room.timer);
    room.timer = null;
    if (!room.dirty) return;
    if (room.saving) { await room.saving; return persist(room); }
    room.dirty = false;
    room.saving = (async () => {
      const doc = await store.get(room.id);
      if (!doc) return;
      doc.paper = room.paper;
      doc.rev = (doc.rev || 1) + 1;
      doc.updatedAt = new Date().toISOString();
      snapshotIfDue(doc);
      await store.replace(doc.id, doc);
      room.name = doc.name;
      const at = doc.updatedAt;
      broadcast(room, { t: 'saved', at, rev: doc.rev });
      log(`💾 Live-saved "${doc.name}" · rev ${doc.rev} · ${wordCount(room.paper)} words · ${room.clients.size} editing`);
    })().catch((e) => { room.dirty = true; log(`❌ Live save failed: ${e.message}`); }).finally(() => { room.saving = null; });
    await room.saving;
  }

  const schedule = (room) => {
    room.dirty = true;
    if (!room.timer) room.timer = setTimeout(() => persist(room), SAVE_AFTER_MS);
  };

  const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  function broadcast(room, msg, except) {
    const data = JSON.stringify(msg);
    for (const [ws] of room.clients) if (ws !== except && ws.readyState === 1) ws.send(data);
  }
  const peersOf = (room) => [...room.clients.values()].map(({ cid, name, color, block }) => ({ cid, name, color, block }));
  const sendPeers = (room) => broadcast(room, { t: 'peers', peers: peersOf(room) });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/api/live') return socket.destroy();
    if (!auth.check(req)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, url.searchParams.get('doc')));
  });

  wss.on('connection', async (ws, req, docId) => {
    const room = docId && (await openRoom(docId).catch(() => null));
    if (!room) { send(ws, { t: 'error', error: 'Document not found' }); return ws.close(); }
    const me = { cid: randomUUID().slice(0, 8), name: 'Someone', color: '#888', block: null };
    room.clients.set(ws, me);
    send(ws, { t: 'init', v: room.v, paper: room.paper, me: me.cid, peers: peersOf(room), applied: room.applied });
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (msg.t === 'edits' && Array.isArray(msg.edits)) {
        // A batch resent after a reconnect that we already applied: just confirm it.
        if (msg.id && room.applied.includes(msg.id)) return send(ws, { t: 'ack', v: room.v });
        try {
          room.paper = apply(room.paper, msg.edits);
        } catch (e) {
          log(`⚠️  Bad edits from ${me.name}: ${e.message}`);
          return send(ws, { t: 'init', v: room.v, paper: room.paper, me: me.cid, peers: peersOf(room) });
        }
        room.v++;
        if (msg.id) { room.applied.push(String(msg.id).slice(0, 16)); if (room.applied.length > 200) room.applied.shift(); }
        send(ws, { t: 'ack', v: room.v });
        broadcast(room, { t: 'edits', v: room.v, edits: msg.edits, from: me.cid }, ws);
        schedule(room);
      } else if (msg.t === 'hello') {
        me.name = String(msg.name || 'Someone').slice(0, 40);
        me.color = /^#[0-9a-f]{6}$/i.test(msg.color) ? msg.color : '#888';
        log(`👋 ${me.name} joined "${room.name}" (${room.clients.size} here)`);
        sendPeers(room);
      } else if (msg.t === 'where') {
        me.block = typeof msg.block === 'string' ? msg.block.slice(0, 64) : null;
        sendPeers(room);
      }
    });

    ws.on('close', async () => {
      room.clients.delete(ws);
      sendPeers(room);
      if (!room.clients.size) {
        await persist(room);
        if (!room.clients.size && rooms.get(room.id) === room) {
          rooms.delete(room.id);
          log(`⚪ Live room closed for "${room.name}"`);
        }
      }
    });
  });

  // Drop connections that stopped answering (laptop closed, network gone).
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000);
  wss.on('close', () => clearInterval(beat));

  return {
    // The freshest paper for exports and reads: the live room's if one is open.
    currentPaper: (doc) => rooms.get(doc.id)?.paper ?? doc.paper,
    isLive: (id) => (rooms.get(id)?.clients.size || 0) > 0,
    flush: async (id) => { const r = rooms.get(id); if (r) await persist(r); },
    // A version restore (or another whole-paper change) while people are editing.
    async reset(id, paper) {
      const room = rooms.get(id);
      if (!room) return;
      room.paper = paper;
      room.v++;
      room.dirty = false;
      for (const [ws, me] of room.clients) send(ws, { t: 'init', v: room.v, paper, me: me.cid, peers: peersOf(room), reset: true });
    },
    close(id) {
      const room = rooms.get(id);
      if (!room) return;
      for (const [ws] of room.clients) { send(ws, { t: 'error', error: 'This document was deleted.' }); ws.close(); }
      clearTimeout(room.timer);
      rooms.delete(id);
    },
    async flushAll() { await Promise.all([...rooms.values()].map(persist)); },
  };
}
