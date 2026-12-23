'use strict';
// ---- rooms between phones without a Claude account (only on the game's own site) ----
// Every message goes two ways at once, and whichever arrives first is used:
//  1. through two free public message relays (MQTT over secure WebSocket: broker.emqx.io and broker.hivemq.com),
//     which work on any network that lets a phone open a web page;
//  2. straight from phone to phone (WebRTC through PeerJS's free public broker), when the networks allow it.
// A room is found only by its code. Nothing needs an account. The only personal thing sent is the name a player types,
// but the relays are public: someone who knows the room code could read the room's messages.
// It offers the same calls as the Claude room the game already uses: join(name) -> { on, emit, leave }.
const P2P = {
  p2p: true,
  PRE: 'imperia-v1-',
  BROKERS: ['wss://mqtt.eclipseprojects.io:443/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'], // the first on the usual web port, for networks that block the others
  peerOpts() { return { debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] } }; },
  join(name, opt) {
    if (typeof mqtt === 'undefined' && typeof Peer === 'undefined') return Promise.reject(new Error('nolib'));
    const code = String(name).toLowerCase().replace(/[^a-z0-9-]/g, '');
    return this.link(code, !!(opt && opt.host));
  },
  link(code, host) {
    return new Promise((res, rej) => {
      const subs = {}, lost = new Set(), me = Math.random().toString(36).slice(2, 10), topic = 'imperia/v1/' + code;
      const seen = new Map(); // sender -> {hi, set}: a message that came both ways is used once
      let seq = 0, done = false, closed = false, downSince = 0, lostT = null;
      const r = { reconnecting: false, via: '', rx: [], rxD: 0, paths: null };
      const conns = new Set(); let peer = null, conn = null, retryT = null;
      const mq = [];
      const status = () => {
        const relay = mq.some(c => c && c.connected), direct = host ? conns.size > 0 : !!(conn && conn.open);
        r.via = relay && direct ? 'both' : relay ? 'relay' : direct ? 'direct' : '';
        r.paths = { mq: mq.map(c => !!(c && c.connected)), direct, broker: !!(peer && peer.open) };
        const up = relay || direct || (host && peer && peer.open);
        if (up) { downSince = 0; r.reconnecting = false; if (!done) { done = true; clearTimeout(t0); res(r); } }
        else if (done && !closed) { if (!downSince) downSince = Date.now(); r.reconnecting = true; }
      };
      const deliver = (msg, mine) => { for (const fn of (subs[msg.t] || []).slice()) { try { fn({ topic: msg.t, data: msg.d, isMe: mine, sameTab: mine }); } catch (e) { console.error(e); } } };
      const fresh = env => {
        if (!env || typeof env.f !== 'string' || env.f === me || typeof env.t !== 'string' || env.t.length > 12 || !(env.s >= 0)) return false;
        let k = seen.get(env.f); if (!k) { k = { hi: -1, set: new Set() }; seen.set(env.f, k); }
        if (env.s <= k.hi - 400 || k.set.has(env.s)) return false;
        k.set.add(env.s); if (env.s > k.hi) k.hi = env.s;
        if (k.set.size > 800) for (const s of k.set) { if (s < k.hi - 400) k.set.delete(s); }
        return true;
      };
      const got = (env, from, i) => {
        if (env && typeof env.f === 'string' && env.f !== me) { if (i >= 0) r.rx[i] = (r.rx[i] || 0) + 1; else r.rxD++; }
        if (!fresh(env)) return;
        deliver(env, false);
        if (host) for (const c of conns) if (c !== from && c.open) try { c.send(env); } catch (e) { } // the host passes direct messages on to the other phones
      };
      const finish = () => { closed = true; clearTimeout(retryT); clearInterval(lostT); for (const c of mq) try { c && c.end(true); } catch (e) { } for (const c of conns) try { c.close(); } catch (e) { } try { conn && conn.close(); } catch (e) { } try { peer && peer.destroy(); } catch (e) { } };
      const t0 = setTimeout(() => { if (!done) { done = true; finish(); rej(new Error('net')); } }, 20000);
      // --- 1. the public relays
      if (typeof mqtt !== 'undefined') this.BROKERS.forEach((url, i) => {
        try {
          const c = mqtt.connect(url, { clientId: 'imp_' + me + '_' + i, clean: true, keepalive: 20, reconnectPeriod: 2500, connectTimeout: 10000, protocolVersion: 4, timerVariant: 'native' });
          c.on('connect', () => { c.subscribe(topic, { qos: 0 }); status(); });
          c.on('message', (t, buf) => { let env; try { env = JSON.parse(typeof buf === 'string' ? buf : new TextDecoder().decode(buf)); } catch (e) { return; } got(env, null, i); });
          for (const ev of ['close', 'offline', 'error']) c.on(ev, () => status());
          mq[i] = c;
        } catch (e) { }
      });
      // --- 2. phone to phone: the host takes the room's code as its address, the others connect to it
      const hubId = this.PRE + code;
      const watch = c => {
        c.on('open', () => { if (host) conns.add(c); else conn = c; status(); });
        c.on('data', raw => { let env = raw; if (typeof raw === 'string') { try { env = JSON.parse(raw); } catch (e) { return; } } got(env, c, -1); });
        const gone = () => { conns.delete(c); if (conn === c) conn = null; status(); if (!host && !closed) retryDirect(); };
        c.on('close', gone); c.on('error', gone);
      };
      const retryDirect = () => { clearTimeout(retryT); retryT = setTimeout(() => { if (closed || (conn && conn.open) || !peer) return; try { if (peer.disconnected) peer.reconnect(); } catch (e) { } try { const c = peer.connect(hubId, { reliable: true }); if (c) watch(c); } catch (e) { } }, 5000); };
      if (typeof Peer !== 'undefined') {
        try {
          peer = host ? new Peer(hubId, this.peerOpts()) : new Peer(this.peerOpts());
          peer.on('open', () => { if (!host) { try { const c = peer.connect(hubId, { reliable: true }); if (c) watch(c); } catch (e) { } } status(); });
          peer.on('connection', c => { if (host) watch(c); else try { c.close(); } catch (e) { } });
          peer.on('error', e => {
            if (e && e.type === 'unavailable-id' && host && !done && !mq.some(c => c && c.connected)) { done = true; clearTimeout(t0); finish(); rej(new Error('taken')); return; }
            if (!host && !closed) retryDirect(); status();
          });
          peer.on('disconnected', () => { setTimeout(() => { try { if (!closed && peer.disconnected) peer.reconnect(); } catch (e) { } }, 1500); });
        } catch (e) { peer = null; }
      }
      // nothing has worked for a minute and a half: tell the game the connection is lost
      lostT = setInterval(() => { status(); if (downSince && Date.now() - downSince > 90000 && !closed) { r.reconnecting = false; finish(); for (const f of [...lost]) try { f(); } catch (e) { } } }, 2000);
      r.on = (t, fn, onLost) => { (subs[t] = subs[t] || []).push(fn); if (onLost) lost.add(onLost); return () => { subs[t] = (subs[t] || []).filter(f => f !== fn); if (onLost) lost.delete(onLost); }; };
      r.emit = (t, d) => {
        const env = { f: me, s: seq++, t, d }; let s;
        try { s = JSON.stringify(env); } catch (e) { return Promise.reject(new Error('size')); }
        if (s.length > 60000) return Promise.reject(new Error('size'));
        deliver(JSON.parse(s), true);
        for (const c of mq) if (c && c.connected) try { c.publish(topic, s, { qos: 0 }); } catch (e) { }
        if (host) { for (const c of conns) if (c.open) try { c.send(env); } catch (e) { } }
        else if (conn && conn.open) try { conn.send(env); } catch (e) { }
        return Promise.resolve();
      };
      r.leave = () => { finish(); return Promise.resolve(); };
      status();
    });
  },
};
