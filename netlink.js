'use strict';
// ---- rooms between phones without a Claude account (only on the game's own site) ----
// The host's phone is the hub: the others connect straight to it (WebRTC data channels).
// PeerJS's free public broker only introduces the phones to each other; game messages go phone to phone.
// A room is found only by its code; the only personal thing sent is the name a player types.
// It offers the same calls as the Claude room the game already uses: join(name) -> { on, emit, leave }.
const P2P = {
  p2p: true,
  PRE: 'imperia-v1-',
  peerOpts() { return { debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] } }; },
  join(name, opt) {
    if (typeof Peer === 'undefined') return Promise.reject(new Error('nolib'));
    const id = this.PRE + String(name).toLowerCase().replace(/[^a-z0-9-]/g, '');
    return opt && opt.host ? this.hub(id) : this.spoke(id);
  },
  // one room object: topic handlers, lost-connection callbacks, and a way to deliver messages
  room() {
    const subs = {}, lost = new Set();
    return {
      subs, lost, reconnecting: false,
      deliver(msg, me) {
        if (!msg || typeof msg.t !== 'string' || msg.t.length > 12) return;
        for (const fn of (subs[msg.t] || []).slice()) { try { fn({ topic: msg.t, data: msg.d, isMe: me, sameTab: me }); } catch (e) { console.error(e); } }
      },
      on(topic, fn, onLost) { (subs[topic] = subs[topic] || []).push(fn); if (onLost) lost.add(onLost); return () => { subs[topic] = (subs[topic] || []).filter(f => f !== fn); if (onLost) lost.delete(onLost); }; },
      fireLost() { for (const f of [...lost]) try { f(); } catch (e) { } },
    };
  },
  ok(msg) { try { const s = JSON.stringify(msg); return s.length < 65536; } catch (e) { return false; } },
  // the host: takes the room's code as its address, passes every message on to everyone else
  hub(id) {
    return new Promise((res, rej) => {
      const r = this.room(), conns = new Set();
      let peer, done = false, closed = false;
      const fail = e => { if (!done) { done = true; try { peer && peer.destroy(); } catch (x) { } rej(e); } };
      try { peer = new Peer(id, this.peerOpts()); } catch (e) { fail(new Error('net')); return; }
      const t0 = setTimeout(() => fail(new Error('net')), 15000);
      peer.on('open', () => { if (done) return; done = true; clearTimeout(t0); res(r); });
      peer.on('error', e => { const ty = e && e.type; if (!done) fail(new Error(ty === 'unavailable-id' ? 'taken' : 'net')); });
      // the broker lost us: keep the phones already connected, and come back to the broker for newcomers
      peer.on('disconnected', () => { if (!closed) setTimeout(() => { try { if (!closed && peer.disconnected) peer.reconnect(); } catch (e) { } }, 1500); });
      peer.on('connection', c => {
        c.on('open', () => conns.add(c));
        c.on('data', raw => {
          let msg = raw; if (typeof raw === 'string') { try { msg = JSON.parse(raw); } catch (e) { return; } }
          if (!msg || typeof msg.t !== 'string') return;
          r.deliver(msg, false);
          for (const o of conns) if (o !== c && o.open) try { o.send(msg); } catch (e) { }
        });
        const gone = () => conns.delete(c);
        c.on('close', gone); c.on('error', gone);
      });
      r.emit = (topic, data) => {
        const msg = { t: topic, d: data };
        if (!this.ok(msg)) return Promise.reject(new Error('size'));
        r.deliver(JSON.parse(JSON.stringify(msg)), true);
        for (const c of conns) if (c.open) try { c.send(msg); } catch (e) { }
        return Promise.resolve();
      };
      r.leave = () => { closed = true; for (const c of conns) try { c.close(); } catch (e) { } try { peer.destroy(); } catch (e) { } return Promise.resolve(); };
    });
  },
  // a friend: connects to the host's address and comes back by itself after a dropped connection
  spoke(hubId) {
    return new Promise((res, rej) => {
      const r = this.room(), queue = [];
      let peer, conn = null, done = false, closed = false, retryT = null, lostAt = 0;
      const fail = e => { if (!done) { done = true; try { peer && peer.destroy(); } catch (x) { } rej(e); } };
      const flush = () => { while (conn && conn.open && queue.length) try { conn.send(queue.shift()); } catch (e) { break; } };
      const connect = () => {
        if (closed) return;
        let c;
        try { c = peer.connect(hubId, { reliable: true }); } catch (e) { retry(); return; }
        if (!c) { retry(); return; }
        c.on('open', () => {
          conn = c; lostAt = 0; r.reconnecting = false; clearTimeout(retryT);
          if (!done) { done = true; clearTimeout(t0); res(r); }
          flush();
        });
        c.on('data', raw => { let msg = raw; if (typeof raw === 'string') { try { msg = JSON.parse(raw); } catch (e) { return; } } r.deliver(msg, false); });
        const gone = () => { if (conn === c) conn = null; if (done && !closed) retry(); };
        c.on('close', gone); c.on('error', gone);
      };
      // try again every 2 seconds for a minute, then give up and say the connection is lost
      const retry = () => {
        if (closed || !done) return;
        r.reconnecting = true; if (!lostAt) lostAt = Date.now();
        if (Date.now() - lostAt > 60000) { r.reconnecting = false; closed = true; r.fireLost(); return; }
        clearTimeout(retryT);
        retryT = setTimeout(() => { if (closed || (conn && conn.open)) return; try { if (peer.disconnected) peer.reconnect(); } catch (e) { } connect(); }, 2000);
      };
      try { peer = new Peer(this.peerOpts()); } catch (e) { fail(new Error('net')); return; }
      const t0 = setTimeout(() => fail(new Error('noroom')), 15000);
      peer.on('open', () => { if (!conn) connect(); });
      peer.on('error', e => { const ty = e && e.type; if (!done) fail(new Error(ty === 'peer-unavailable' ? 'noroom' : 'net')); else retry(); });
      peer.on('disconnected', () => { if (!closed) retry(); });
      r.emit = (topic, data) => {
        const msg = { t: topic, d: data };
        if (!this.ok(msg)) return Promise.reject(new Error('size'));
        r.deliver(JSON.parse(JSON.stringify(msg)), true);
        if (conn && conn.open) { try { conn.send(msg); } catch (e) { queue.push(msg); } }
        else if (topic === 'cmd' || topic === 'hello') { queue.push(msg); if (queue.length > 60) queue.shift(); }
        return Promise.resolve();
      };
      r.leave = () => { closed = true; clearTimeout(retryT); try { conn && conn.close(); } catch (e) { } try { peer.destroy(); } catch (e) { } return Promise.resolve(); };
    });
  },
};
