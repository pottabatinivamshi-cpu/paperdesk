import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import DiffMatchPatch from 'diff-match-patch';
import { createSync } from '../../../shared/sync.js';

// Live editing in the browser. See shared/sync.js for how edits stay consistent.
const sync = createSync(DiffMatchPatch);
export const applyEdits = sync.apply;

const COLORS = ['#e8710a', '#1a73e8', '#d93025', '#188038', '#a142f4', '#e52592', '#12b5cb', '#9334e6', '#f9ab00', '#5f6368'];
export const colorFor = (name) => COLORS[[...String(name)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];

// status: 'connecting' | 'live' | 'offline' (was live, reconnecting) | 'unavailable' (never
// connected: fall back to ordinary saving).
export function useLive({ id, paper, ready, dispatch, name, active }) {
  const [status, setStatus] = useState('connecting');
  const [peers, setPeers] = useState([]);
  const [me, setMe] = useState(null);
  const [saved, setSaved] = useState('saved'); // 'saved' | 'saving'
  const wsRef = useRef(null);
  const shadowRef = useRef(null); // the server's paper as this browser last saw it
  const inflightRef = useRef(null); // edits sent, waiting for the ack
  const paperRef = useRef(paper);
  const everLive = useRef(false);
  const fails = useRef(0);
  const timer = useRef(null);
  const ackedSinceSave = useRef(false);
  const nameRef = useRef(name);
  const activeRef = useRef(active);
  paperRef.current = paper;
  nameRef.current = name;
  activeRef.current = active;

  const send = (msg) => { const ws = wsRef.current; if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); };

  const trySend = useCallback(() => {
    if (wsRef.current?.readyState !== 1 || inflightRef.current || !shadowRef.current || !paperRef.current) return;
    const edits = sync.diff(shadowRef.current, paperRef.current);
    if (!edits.length) {
      // Nothing new (e.g. a change that was undone): don't leave "Saving…" showing.
      setSaved((s) => (s === 'saving' ? (ackedSinceSave.current ? 'synced' : 'saved') : s));
      return;
    }
    const batch = { id: Math.random().toString(36).slice(2, 10), edits };
    inflightRef.current = batch;
    setSaved('saving');
    send({ t: 'edits', id: batch.id, edits });
  }, []);

  // The paper as loaded over HTTP is the starting shadow.
  useEffect(() => {
    if (ready && !shadowRef.current) shadowRef.current = paperRef.current;
  }, [ready]);

  useEffect(() => {
    if (!ready) return undefined;
    let closed = false;
    let retry = null;
    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live?doc=${encodeURIComponent(id)}`);
      wsRef.current = ws;
      ws.onopen = () => {
        fails.current = 0;
        if (nameRef.current) send({ t: 'hello', name: nameRef.current, color: colorFor(nameRef.current) });
        send({ t: 'where', block: activeRef.current || null });
      };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.t === 'init') {
          // Keep anything typed that the server hasn't seen, on top of the server's paper.
          // If the connection dropped after the server applied our last batch, that batch is
          // already in msg.paper: count it as part of the base so it isn't applied twice.
          const local = paperRef.current;
          let base = shadowRef.current;
          const sent = inflightRef.current;
          if (base && sent && (msg.applied || []).includes(sent.id)) base = sync.apply(base, sent.edits);
          const pending = base && local && base !== local ? sync.diff(base, local) : [];
          const next = msg.reset ? msg.paper : sync.apply(msg.paper, pending);
          shadowRef.current = msg.paper;
          inflightRef.current = null;
          if (!sync.same(next, local)) flushSync(() => dispatch({ type: 'replace', paper: next, keepHistory: !msg.reset }));
          setMe(msg.me);
          setPeers(msg.peers || []);
          everLive.current = true;
          setStatus('live');
          setTimeout(trySend, 0);
        } else if (msg.t === 'ack') {
          shadowRef.current = sync.apply(shadowRef.current, inflightRef.current?.edits);
          inflightRef.current = null;
          ackedSinceSave.current = true;
          if (!sync.diff(shadowRef.current, paperRef.current).length) setSaved('synced');
          trySend();
        } else if (msg.t === 'edits') {
          shadowRef.current = sync.apply(shadowRef.current, msg.edits);
          // Draw it right now, not a moment later: a keystroke in between would report the
          // paragraph without these edits and quietly undo them.
          flushSync(() => dispatch({ type: 'remote', edits: msg.edits }));
        } else if (msg.t === 'peers') {
          setPeers(msg.peers || []);
        } else if (msg.t === 'saved') {
          if (!inflightRef.current && !sync.diff(shadowRef.current, paperRef.current).length) setSaved('saved');
        } else if (msg.t === 'error') {
          closed = true;
          setStatus('unavailable');
        }
      };
      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        // Keep inflightRef: the next init says whether the server applied it.
        if (closed) return;
        fails.current++;
        if (!everLive.current && fails.current >= 3) { setStatus('unavailable'); return; }
        setStatus(everLive.current ? 'offline' : 'connecting');
        retry = setTimeout(connect, Math.min(10000, 800 * 2 ** Math.min(fails.current, 4)));
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [id, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Send local changes shortly after they happen (batched while typing fast).
  useEffect(() => {
    if (status !== 'live' || !shadowRef.current || !paper || paper === shadowRef.current) return undefined;
    setSaved('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(trySend, 120);
    return () => clearTimeout(timer.current);
  }, [paper, status, trySend]);

  useEffect(() => { if (status === 'live' && name) send({ t: 'hello', name, color: colorFor(name) }); }, [name, status]);
  useEffect(() => { if (status === 'live') send({ t: 'where', block: active || null }); }, [active, status]);

  return { status, peers: peers.filter((p) => p.cid !== me), allPeers: peers, me, saved };
}
