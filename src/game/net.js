// Rooms. One player's browser hosts the game and the others connect straight to it (WebRTC, through PeerJS).
// The PeerJS service is only used to find each other by room code; the game itself has no server.
const PREFIX = 'twotw-vr-'; export const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
export const VERSION = 1, MAX = 8;

function loadPeer() {
  if (window.Peer) return Promise.resolve();
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = './lib/peerjs.min.js'; s.onload = ok; s.onerror = () => no(new Error('load')); document.head.append(s); });
}
// ?signal=localhost:9000 uses another PeerJS server, for testing
const options = () => { const s = new URLSearchParams(location.search).get('signal'); if (!s) return { config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }, { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }] } }; const [host, port] = s.split(':'); return { host, port: +port || 443, path: '/', secure: !/^(localhost|127\.)/.test(host), ...(/^(localhost|127\.)/.test(host) ? { config: { iceServers: [] } } : {}) }; };
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), n => LETTERS[n % LETTERS.length]).join('');
export const cleanCode = s => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);

const BLOCKED = 'Could not get through to the host. Ask them to keep the game open on their screen, then try again. If it still fails, one of your networks is blocking direct connections: try another one, such as a phone hotspot.';
const REASONS = { timeout: BLOCKED, 'negotiation-failed': BLOCKED, webrtc: BLOCKED, 'peer-unavailable': 'No game with that code. Check the code, and that the host is still playing.', network: 'The connection service could not be reached. Check your internet connection.', 'server-error': 'The connection service is not answering. Try again in a minute.', 'socket-error': 'The connection service could not be reached.', 'browser-incompatible': 'This browser does not support multiplayer.', load: 'Multiplayer could not be loaded. Reload the page.' };
export const explain = e => REASONS[e?.type] ?? REASONS[e?.message] ?? 'Could not connect. Try again.';

// on: { join(id), leave(id), message(id, data), lost() }
export async function host(on) {
  await loadPeer();
  for (let tries = 0; ; tries++) {
    const code = newCode(), peer = new window.Peer(PREFIX + code, options());
    try { await opened(peer); } catch (e) { peer.destroy(); if (e.type === 'unavailable-id' && tries < 4) continue; throw e; }
    const links = new Map(); let next = 1;
    peer.on('connection', c => {
      let id = 0;
      c.on('open', () => {
        if (links.size >= MAX - 1) { c.send({ k: 'full' }); setTimeout(() => c.close(), 500); return; }
        for (let n = 0; n < MAX && (!id || links.has(id)); n++) { id = next; next = next % (MAX - 1) + 1; }
        links.set(id, c); c.seen = performance.now(); on.join(id);
      });
      const end = () => { if (id && links.get(id) === c) { links.delete(id); on.leave(id); } };
      c.on('data', d => { if (!id || !d || typeof d !== 'object') return; c.seen = performance.now(); if (d.k !== 'p') on.message(id, d); }); c.on('close', end); c.on('error', end);
    });
    const watch = setInterval(() => { if (peer.disconnected && !peer.destroyed) peer.reconnect(); /* so that later players can find the room */ for (const [id, c] of links) if (performance.now() - c.seen > 20000) { links.delete(id); c.close(); on.leave(id); } else if (c.open) c.send({ k: 'p' }); }, 3000);
    return {
      host: true, code, send: (id, d) => { const c = links.get(id); if (c?.open) c.send(d); },
      // Skip position updates for anyone whose connection is backed up
      all: (d, except, light) => { for (const [id, c] of links) if (id !== except && c.open && !(light && (c.dataChannel?.bufferedAmount ?? 0) > 60000)) c.send(d); },
      kick: id => links.get(id)?.close(), close: () => { clearInterval(watch); for (const c of links.values()) if (c.open) c.send({ k: 'bye' }); setTimeout(() => peer.destroy(), 200); },
    };
  }
}

export async function join(code, on) {
  try { return await attempt(code, on); } catch (e) { if (e?.message !== 'timeout' && !['negotiation-failed', 'webrtc'].includes(e?.type) || e.type === 'network') throw e; return attempt(code, on); }
}
async function attempt(code, on) {
  await loadPeer();
  const peer = new window.Peer(options());
  try {
    await opened(peer);
    const c = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    await new Promise((ok, no) => { c.on('open', ok); c.on('error', no); peer.on('error', no); setTimeout(() => no(new Error('timeout')), 13000); });
    let seen = performance.now(), over = false; const end = () => { if (over) return; over = true; clearInterval(watch); peer.destroy(); on.lost(); };
    const watch = setInterval(() => { if (performance.now() - seen > 20000) end(); else if (c.open) c.send({ k: 'p' }); }, 3000); // a small sign of life, both ways
    c.on('data', d => { seen = performance.now(); if (d && typeof d === 'object' && d.k !== 'p') on.message(0, d); }); c.on('close', end);
    return { host: false, code, send: (_, d) => { if (c.open) c.send(d); }, all: d => { if (c.open && !(d.k === 's' && (c.dataChannel?.bufferedAmount ?? 0) > 60000)) c.send(d); }, close: () => { over = true; clearInterval(watch); c.close(); peer.destroy(); } };
  } catch (e) { peer.destroy(); throw e; }
}
const opened = peer => new Promise((ok, no) => { peer.on('open', ok); peer.on('error', no); setTimeout(() => no(Object.assign(new Error('timeout'), { type: 'network' })), 12000); });

// Smooths numbers that arrive a few times a second by showing them slightly late. angles: positions in the list that wrap round.
export class Track {
  constructor(angles = []) { this.angles = angles; this.clear(); }
  clear() { this.list = []; this.last = null; }
  push(now, a, jump = false) {
    const l = this.list, p = l.at(-1); if (jump) l.length = 0;
    else if (p) for (const i of this.angles) a[i] = p.a[i] + Math.atan2(Math.sin(a[i] - p.a[i]), Math.cos(a[i] - p.a[i]));
    l.push({ t: now, a }); if (l.length > 12) l.shift();
  }
  get(now, delay = .15) {
    const l = this.list, t = now - delay; if (!l.length) return null;
    while (l.length > 2 && l[1].t <= t) l.shift();
    const [p, q] = l; if (!q || t <= p.t) return p.a; const k = Math.min(1.25, (t - p.t) / Math.max(.001, q.t - p.t));
    return p.a.map((v, i) => typeof v === 'number' ? v + (q.a[i] - v) * k : v);
  }
}
export const round = (n, k = 100) => Math.round(n * k) / k;
