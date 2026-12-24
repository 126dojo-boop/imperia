'use strict';
// positions travel as 2 base-64 characters: finer steps on the small map, coarser on the bigger ones
function QP() { return N > 64 ? 32 : 64; }
// wild animals: 12 characters each (id, kind and state, position, life, facing, the meat it left)
function aniPack() {
  let s = '';
  for (const a of G.ani || []) { if (a.st === 'gone') continue; const k = (a.t === 'wolf' ? 1 : 0) + (a.st === 'dead' ? 2 : 0) + (a.mv ? 4 : 0) + (a.st === 'hunt' ? 8 : 0) + (a.st === 'flee' ? 16 : 0); s += enc(a.id, 2) + B64[k] + enc(a.x * QP(), 2) + enc(a.y * QP(), 2) + B64[Math.min(63, Math.round(Math.max(0, a.hp) / ANIMALS[a.t].hp * 63))] + B64[Math.round(((a.f % 6.2832) + 6.2832) % 6.2832 / 6.2832 * 63)] + enc(a.rid >= 0 ? a.rid : 0, 2) + '0'; }
  return s.slice(0, 1200);
}
function aniUnpack(s) {
  const old = new Map((G.ani || []).map(a => [a.id, a])), now = performance.now(), out = [];
  for (let o = 0; o + 12 <= s.length; o += 12) {
    const id = dec(s, o, 2), k = B64I[s[o + 2]], x = dec(s, o + 3, 2) / QP(), y = dec(s, o + 5, 2) / QP();
    const t = k & 1 ? 'wolf' : 'deer';
    let a = old.get(id); if (!a) { a = { id, t, x, y, px: x, py: y }; } else { a.px = a.x; a.py = a.y; }
    a.nx = x; a.ny = y; a.ts = now; a.t = t;
    a.st = k & 2 ? 'dead' : k & 8 ? 'hunt' : k & 16 ? 'flee' : 'idle'; a.mv = k & 4 ? 1 : 0;
    a.hp = B64I[s[o + 7]] / 63 * ANIMALS[t].hp; a.f = B64I[s[o + 8]] / 63 * 6.2832; a.rid = a.st === 'dead' ? dec(s, o + 9, 2) : -1;
    out.push(a);
  }
  G.ani = out;
}
// ---- multiplayer over the page's live room (host runs the game, friends send orders) ----
const NET = {
  room: null, r: null, ready: null, mode: 'sp', code: '', nonce: '', name: '', slots: [], started: false,
  pid: 0, lastSt: 0, frame: 0, ents: new Map(), helloT: null, lobbyT: null, stT: 0, rsT: 0, lastFull: 0, listeners: [],

  init() {
    this.nonce = (() => { try { const k = sessionStorage.getItem('imp-n'); if (k) return k; } catch (e) { } const n = Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('imp-n', n); } catch (e) { } return n; })();
    this.ready = (async () => {
      try {
        if (typeof P2P !== 'undefined') { this.room = P2P; return P2P; } // the game's own site: phones connect to each other
        if (!window.claude || !window.claude.use) return null;
        const r = await window.claude.use('room');
        this.room = r;
        return r;
      } catch (e) { return null; }
    })();
  },
  async open(code, host) {
    if (!this.room) return null;
    if (this.r) { try { await this.r.leave(); } catch (e) { } this.r = null; }
    for (const u of this.listeners) try { u(); } catch (e) { }
    this.listeners = [];
    this.r = this.room.p2p ? await this.room.join('imperia-' + code.toLowerCase(), { host: !!host }) : await this.room.join('imperia-' + code.toLowerCase());
    return this.r;
  },
  on(topic, fn) { this.listeners.push(this.r.on(topic, fn, () => UI.netLost())); },
  // a refused message means this person may look at the game but not play it (not invited with the right to play)
  emit(topic, data) { if (this.r) this.r.emit(topic, data).catch(e => { if (!this.refused) { this.refused = true; UI.netWarn('refused'); } }); },

  // ---------- host ----------
  async host(name) {
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    for (let k = 0; ; k++) { // on the own site a code that someone else holds right now is taken: pick another
      this.code = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
      try { await this.open(this.code, true); break; } catch (e) { if (!(e && e.message === 'taken') || k >= 4) throw e; }
    }
    this.mode = 'host'; this.started = false; this.name = name; this.refused = false; UI.netWarn(null);
    clearInterval(this.viaT); this.viaT = setInterval(() => { if (this.mode === 'sp') { clearInterval(this.viaT); return; } UI.lobbyVia(); }, 1500);
    this.slots = [{ name, n: this.nonce, ai: false }];
    this.on('hello', m => this.onHello(m));
    this.on('cmd', m => this.onCmd(m));
    this.on('bye', m => { if (this.started) return; const d = m.data || {}; this.slots = this.slots.filter(s => s.ai || s.n !== d.n || s.n === this.nonce); this.sendLobby(); });
    clearInterval(this.lobbyT);
    this.lobbyT = setInterval(() => { if (!this.started) this.sendLobby(); }, 1500);
    this.sendLobby();
  },
  onHello(m) {
    const d = m.data; if (!d || typeof d.n !== 'string' || d.n.length > 16) return;
    if (d.v !== undefined && window.IMP_VER && String(d.v) !== window.IMP_VER) { this.verBad = true; UI.lobbyVia(); }
    const name = String(d.name || 'მოთამაშე').slice(0, 16);
    let s = this.slots.find(x => x.n === d.n);
    if (this.started) { if (s) this.sendStart(); return; }
    if (!s && this.slots.length < 4) { s = { name, n: d.n, ai: false }; this.slots.push(s); }
    else if (s) s.name = name;
    this.sendLobby();
  },
  sendLobby() { if (this.mode !== 'host') return; this.emit('lobby', { v: window.IMP_VER || '', code: this.code, ep: epochOpt('lb'), slots: this.slots.map(s => ({ name: s.name, n: s.ai ? '' : s.n, ai: s.ai, diff: s.diff != null ? s.diff : 1, tm: s.tm | 0 })) }); UI.renderLobby(); },
  addAI() { if (this.slots.length < 4) { this.slots.push({ name: 'კომპიუტერი', ai: true, diff: 1 }); this.sendLobby(); } },
  removeSlot(i) { if (i > 0) { this.slots.splice(i, 1); this.sendLobby(); } },
  // teams: players with the same number are allies; 0 plays alone
  cycleTeam(i) { const s = this.slots[i]; if (s) { s.tm = ((s.tm | 0) + 1) % 5; this.sendLobby(); } },
  cycleDiff(i) { const s = this.slots[i]; if (s && s.ai) { s.diff = (s.diff + 1) % 3; this.sendLobby(); } },
  startHost() {
    if (this.slots.length < 2) return;
    if (this.slots.every(s => s.tm && s.tm === this.slots[0].tm)) { UI.toast('ყველა ერთ გუნდშია: ერთი მაინც სხვა გუნდში უნდა იყოს'); return; }
    this.started = true; clearInterval(this.lobbyT);
    this.seed = Math.floor(Math.random() * 1e9);
    this.cfg = this.slots.map((s, i) => ({ name: s.name, ai: s.ai, diff: s.diff != null ? s.diff : 1, col: i, tm: s.tm | 0 }));
    this.opt = epochOpt('lb');
    this.sendStart();
    setTimeout(() => this.sendStart(), 700); setTimeout(() => this.sendStart(), 1600);
    UI.startGame('host', this.seed, this.cfg, 0, this.opt);
  },
  sendStart() { this.emit('start', { seed: this.seed, cfg: this.cfg, opt: this.opt, ns: this.slots.map(s => s.ai ? '' : s.n) }); },
  onCmd(m) {
    const d = m.data; if (!d || !d.c || typeof d.n !== 'string') return;
    const pid = this.slots.findIndex(s => !s.ai && s.n === d.n);
    if (pid <= 0) return;
    exec(pid, d.c);
  },
  // snapshot every 200 ms; each message stays under 4 KiB
  hostTick(dt) {
    this.stT -= dt; if (this.stT > 0) return;
    this.stT = 0.2; this.frame++;
    const parts = []; let cur = '';
    for (const e of G.ents) {
      let s;
      const hp = enc(clamp(e.hp / maxHp(e), 0, 1) * 4095, 2);
      if (e.k === 1) {
        const st = (e.anim || 0) + (e.f < 0 ? 4 : 0) + 8 * (e.anim === 3 ? Math.max(0, WORK_ACTS.indexOf(e.act)) : (e.carryA > 0.5 && e.carry ? RES.indexOf(e.carry) + 1 : 0));
        s = enc(e.id, 3) + enc(TIDX[e.t], 2) + B64[e.o] + enc(e.x * QP(), 2) + enc(e.y * QP(), 2) + hp + B64[st];
      } else {
        const st = e.done ? 63 : Math.min(62, Math.floor(e.prog * 62));
        s = enc(e.id, 3) + enc(TIDX[e.t], 2) + B64[e.o] + enc(e.x * QP(), 2) + enc(e.y * QP(), 2) + hp + B64[st];
      }
      if (cur.length + s.length > 3200) { parts.push(cur); cur = ''; }
      cur += s;
    }
    parts.push(cur);
    let q = '';
    for (const e of G.ents) if (e.k === 2 && e.q.length) q += enc(e.id, 3) + enc(TIDX[e.q[0]], 2) + B64[e.q.length] + B64[Math.floor(clamp(1 - e.qt / UT[e.q[0]].time, 0, 1) * 63)];
    let shots = '';
    for (const p of G.shots.splice(0, 40)) shots += enc(p.sx * QP(), 2) + enc(p.sy * QP(), 2) + enc(p.tx * QP(), 2) + enc(p.ty * QP(), 2) + B64[['stone', 'arrow', 'bolt', 'ball', 'bullet', 'laser', 'rock', 'cannon', 'rocket', 'plasma', 'bomb'].indexOf(p.kind)] + B64[Math.min(63, Math.round(p.dur * 20))] + B64[Math.min(63, Math.round(p.h))] + (p.splash ? '1' : '0');
    G.shots.length = 0;
    let rs = '';
    for (const id of G.resChanged) { rs += enc(id, 2) + enc(Math.ceil(G.res[id].a), 3); }
    G.resChanged.clear();
    const deaths = G.deaths.splice(0).map(id => enc(id, 3)).join('');
    const gone = G.gone.splice(0).map(id => enc(id, 3)).join('');
    let gar = ''; for (const e of G.ents) { const gl = e.k === 2 ? e.gar : e.cargo; if (gl && gl.length) gar += enc(e.id, 3) + B64[Math.min(63, gl.length)]; }
    let tw = ''; for (const e of G.ents) if (e.t === 'tower' && (e.lv || e.upT > 0)) tw += enc(e.id, 3) + B64[e.lv || 0] + B64[e.upT > 0 ? Math.min(62, Math.floor((1 - e.upT / TOWER_UP[(e.lv || 0) + 1].time) * 62)) + 1 : 0];
    const pl = G.players.map(p => [Math.floor(p.res.food), Math.floor(p.res.wood), Math.floor(p.res.stone), Math.floor(p.res.gold), p.e, Math.round(p.adv * 10), p.pop, p.cap, p.alive ? 1 : 0, p.underAttack ? Math.round(G.t - p.underAttack) : 999, p.tech.atk, p.tech.arm, p.tech.gat, p.price.food, p.price.wood, p.price.stone, Math.floor(p.res.iron || 0), p.price.iron || 100, ...TKEYS.slice(3).map(k => p.tech[k] || 0)]);
    let wk = ''; for (const e of G.ents) { if (e.rsT > 0) wk += enc(e.id, 3) + 'r' + B64[TKEYS.indexOf(e.rsK)] + B64[Math.min(63, Math.floor((1 - e.rsT / e.rsD) * 63))]; else if (e.t === 'wonder' && e.done) wk += enc(e.id, 3) + 'w' + enc(Math.min(4095, Math.floor(e.wt || 0)), 2); if (e.k === 2 && BT[e.t] && e.s !== BT[e.t].s && !e.tiles) wk += enc(e.id, 3) + 's' + B64[e.s] + '0'; if (e.k === 2 && e.t === 'gate' && e.lk) wk += enc(e.id, 3) + 'l10'; if (e.k === 2 && e.resid) wk += enc(e.id, 3) + 'm' + B64[Math.min(63, e.resid)] + '0'; if (e.k === 2 && e.fire > 0) wk += enc(e.id, 3) + 'f' + B64[Math.min(63, Math.ceil(e.fire))] + '0'; if (e.k === 2 && e.t === 'farm' && e.plots) { const pm = plotMask(e); wk += enc(e.id, 3) + 'p' + B64[pm & 63] + B64[pm >> 6]; } }
    const full = G.t - this.lastFull > 4;
    if (full) this.lastFull = G.t;
    this.emit('st', { f: this.frame, m: 1, t: Math.round(G.t * 10), p: pl, q: q.slice(0, 1200), s: shots.slice(0, 1200), d: deaths.slice(0, 600), x: gone.slice(0, 600), g: gar.slice(0, 600), v: tw.slice(0, 600), w: wk.slice(0, 1200), r: rs.length < 900 ? rs : '', an: aniPack() });
    parts.forEach((ps, i) => this.emit('st', { f: this.frame, c: i, nc: parts.length, e: ps }));
    if (rs.length >= 900) for (let i = 0; i < rs.length; i += 2400) this.emit('rs', { r: rs.slice(i, i + 2400) });
    if (full) {
      // periodic full resource sync for anyone who missed changes
      let all = '';
      G.res.forEach((r, i) => { if (G.resInit[i] !== r.a) all += enc(i, 2) + enc(Math.ceil(r.a), 3); });
      for (let i = 0; i < all.length; i += 2400) this.emit('rs', { r: all.slice(i, i + 2400) });
      this.sendStart();
    }
  },

  // ---------- guest ----------
  async join(code, name) {
    this.code = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (this.code.length !== 4) throw new Error('code');
    await this.open(this.code, false);
    try { sessionStorage.setItem('imp-code', this.code); } catch (e) { }
    this.mode = 'guest'; this.name = name; this.started = false; this.slots = []; this.lastSt = performance.now(); this.refused = false; this.gotLobby = false;
    clearTimeout(this.waitT); this.waitT = setTimeout(() => { if (this.mode === 'guest' && !this.gotLobby && !this.refused) UI.netWarn('silent'); }, 9000);
    clearTimeout(this.giveT); this.giveT = setTimeout(() => { if (this.mode === 'guest' && !this.gotLobby && !this.started) { this.leave(); UI.showScreen('mpMenu'); UI.toast('ოთახი ' + this.code + ' 45 წამში არ გამოგვეხმაურა. შეამოწმე კოდი და სთხოვე მასპინძელს, ოთახის გვერდი ღია ჰქონდეს, მერე თავიდან სცადე'); } }, 45000);
    clearInterval(this.viaT); this.viaT = setInterval(() => { if (this.mode === 'sp') { clearInterval(this.viaT); return; } UI.lobbyVia(); }, 1500);
    this.on('lobby', m => { if (this.started || m.isMe && m.sameTab) return; const d = m.data; if (!d || !Array.isArray(d.slots)) return; if (d.v !== undefined && window.IMP_VER && String(d.v) !== window.IMP_VER) { this.verBad = true; UI.lobbyVia(); } if (!this.gotLobby) { this.gotLobby = true; UI.netWarn(null); } this.slots = d.slots.slice(0, 4).map(s => ({ name: String(s.name || '').slice(0, 16), n: String(s.n || ''), ai: !!s.ai, diff: clamp(s.diff | 0, 0, 2), tm: clamp(s.tm | 0, 0, 4) })); if (d.ep) { $('lbE0').value = clamp(d.ep.e0 | 0, 0, 5); $('lbE1').value = clamp(d.ep.emax | 0, 0, 5); $('lbRes').value = clamp(d.ep.res | 0, 0, 3); $('lbPop').value = clamp(d.ep.pop == null ? 2 : d.ep.pop | 0, 0, 4); $('lbTw').value = clamp(d.ep.tw | 0, 0, 4); $('lbSpd').value = clamp(d.ep.spd == null ? 1 : d.ep.spd | 0, 0, 2); $('lbMap').value = clamp(d.ep.map | 0, 0, MAPS.length - 1); if ($('lbSz')) $('lbSz').value = clamp(d.ep.sz | 0, 0, MAP_SIZES.length - 1); if ($('lbSea')) $('lbSea').value = d.ep.sea == null ? 1 : d.ep.sea ? 1 : 0; if ($('lbDn')) $('lbDn').value = d.ep.dn == null ? 1 : d.ep.dn ? 1 : 0; } UI.renderLobby(); });
    this.on('start', m => this.onStart(m.data));
    this.on('st', m => this.onSt(m.data));
    this.on('rs', m => this.onRs(m.data));
    this.on('over', m => { if (this.mode !== 'guest' || m.isMe) return; const d = m.data; if (d && Array.isArray(d.p) && Array.isArray(d.h)) { const first = !(this.stats && this.stats.fin); this.stats = d; if (d.fin && this.started) { if (first || !UI.over) UI.guestOver(d); } else if (UI.over && typeof STATS !== 'undefined') STATS.show(d); } });
    const hello = () => this.emit('hello', { n: this.nonce, name: this.name, v: window.IMP_VER || '' });
    hello();
    clearInterval(this.helloT);
    this.helloT = setInterval(() => { if (!this.started) hello(); }, 1500);
    UI.renderLobby();
  },
  leave() {
    if (this.mode === 'guest' && !this.started) this.emit('bye', { n: this.nonce });
    clearInterval(this.helloT); clearInterval(this.lobbyT); clearInterval(this.overT); this.pendFin = false; clearTimeout(this.waitT); clearTimeout(this.giveT); clearInterval(this.viaT); UI.netBanner('');
    for (const u of this.listeners) try { u(); } catch (e) { }
    this.listeners = [];
    if (this.r) { this.r.leave().catch(() => { }); this.r = null; }
    this.mode = 'sp'; this.started = false;
  },
  onStart(d) {
    this.seenSt = 0; clearTimeout(this.seenStT); this.seenStT = 0;
    this.stats = null;
    if (this.mode !== 'guest' || this.started || !d || !Array.isArray(d.cfg) || !Array.isArray(d.ns)) return;
    const pid = d.ns.indexOf(this.nonce);
    if (pid < 1) return;
    const cfg = d.cfg.slice(0, 4).map((s, i) => ({ name: String(s.name || '').slice(0, 16), ai: !!s.ai, diff: s.diff | 0, col: i, tm: clamp(s.tm | 0, 0, 4) }));
    this.started = true; clearInterval(this.helloT);
    this.pid = pid; this.ents = new Map(); this.lastSt = performance.now();
    const opt = d.opt && typeof d.opt === 'object' ? { e0: clamp(d.opt.e0 | 0, 0, 5), emax: clamp(d.opt.emax | 0, 0, 5), res: clamp(d.opt.res | 0, 0, 3), pop: clamp(d.opt.pop == null ? 2 : d.opt.pop | 0, 0, 4), tw: clamp(d.opt.tw | 0, 0, 4), spd: clamp(d.opt.spd == null ? 1 : d.opt.spd | 0, 0, 2), map: clamp(d.opt.map | 0, 0, MAPS.length - 1), sz: clamp(d.opt.sz | 0, 0, MAP_SIZES.length - 1), sea: d.opt.sea == null ? 1 : d.opt.sea ? 1 : 0, dn: d.opt.dn == null ? 1 : d.opt.dn ? 1 : 0 } : {};
    UI.startGame('guest', d.seed | 0, cfg, pid, opt);
  },
  onSt(d) {
    if (this.mode !== 'guest' || !this.started || !d || !G) return;
    this.lastSt = performance.now();
    if (!this.seenSt && !this.seenStT) this.seenStT = setTimeout(() => { this.seenSt = 1; }, 3000); // the units already there at the start say nothing
    if (d.m) {
      this.onMeta(d); return;
    }
    const now = performance.now();
    const es = typeof d.e === 'string' ? d.e : '';
    for (let o = 0; o + 13 <= es.length; o += 13) {
      const id = dec(es, o, 3), ti = dec(es, o + 3, 2), ow = B64I[es[o + 5]];
      const x = dec(es, o + 6, 2) / QP(), y = dec(es, o + 8, 2) / QP(), hpf = dec(es, o + 10, 2) / 4095, st = B64I[es[o + 12]];
      const t = TYPES[ti]; if (!t || !G.players[ow]) continue;
      let e = G.m.get(id);
      if (UT[t]) {
        if (!e) { e = { id, k: 1, t, o: ow, x, y, f: 1, anim: 0 }; G.ents.push(e); G.m.set(id, e); e.px = x; e.py = y; if (this.seenSt && ow === this.pid && UI.onTrained && G.t - (this.trT || 0) > 1.5 && G.ents.some(b => b.k === 2 && b.o === ow && b.done && dist(b.x + b.s / 2, b.y + b.s / 2, x, y) < b.s / 2 + 2.5)) { this.trT = G.t; UI.onTrained(e); } }
        else { e.px = e.x; e.py = e.y; }
        e.t = t; e.nx = x; e.ny = y; e.ts = now;
        { const nh = hpf * maxHp(e); if (e.o === this.pid && e.hp != null && nh < e.hp - 0.5) addAlert(e); e.hp = nh; } e.anim = st & 3; e.f = st & 4 ? -1 : 1;
        const cr = st >> 3; if (e.anim === 3) { e.act = WORK_ACTS[cr] || 'build'; e.carry = null; e.carryA = 0; } else { e.carry = cr ? RES[cr - 1] : null; e.carryA = cr ? 5 : 0; }
      } else if (BT[t]) {
        const bx = Math.round(x), by = Math.round(y);
        if (!e) { if (t === 'wonder' && ow !== this.pid && st < 63) UI.onWonderStart(ow); e = { id, k: 2, t, o: ow, x: bx, y: by, s: BT[t].s, q: [], qt: 0 }; if (BT[t].bridge) { e.tiles = bridgeTiles(t, bx, by); e.bw = t === 'bridge' ? e.tiles.length : 1; e.bh = t === 'bridge' ? 1 : e.tiles.length; } G.ents.push(e); G.m.set(id, e); setBlock(e, 3); if (t === 'farm') makePlots(e); }
        else if (e.t !== t || e.x !== bx || e.y !== by) { setBlock(e, 0); e.t = t; e.s = BT[t].s; e.x = bx; e.y = by; setBlock(e, 3); if (t === 'tc' && e.o === this.pid) UI.onUpgrade(e); }
        const wasDone = e.done;
        { const nh = hpf * BT[t].hp; if (e.o === this.pid && e.done && e.hp != null && nh < e.hp - 0.5) addAlert(e); e.hp = nh; } e.done = st === 63; e.prog = e.done ? 1 : st / 62;
        if (e.tiles && e.done && !wasDone) bridgeOpen(e);
        if (t === 'gate' && e.done && !wasDone) gateOpen(e);
        if (!wasDone && e.done && e.o === this.pid && e.seen) UI.onBuilt(e);
        e.seen = true;
      }
      e.lastF = d.f;
    }
    if (d.c === d.nc - 1) {
      // drop entities that have not been seen for a while
      for (const e of G.ents.slice()) if (e.lastF != null && d.f - e.lastF > 8) this.remove(e.id, false);
    }
  },
  onMeta(d) {
    if (typeof d.an === 'string') aniUnpack(d.an);
    if (Array.isArray(d.p)) {
      d.p.forEach((a, i) => {
        const p = G.players[i]; if (!p || !Array.isArray(a)) return;
        const oldE = p.e;
        p.res.food = a[0]; p.res.wood = a[1]; p.res.stone = a[2]; p.res.gold = a[3]; p.e = a[4] | 0; p.adv = a[5] / 10; p.pop = a[6]; p.cap = a[7];
        const alive = !!a[8];
        if (p.alive && !alive) { p.alive = false; UI.onDefeat(i); }
        if (a[9] < 3) p.underAttack = G.t;
        if (a.length >= 16) { const ot = p.tech; const nt = { atk: a[10] | 0, arm: a[11] | 0, gat: a[12] | 0 }; if (i === this.pid) for (const k in nt) if (nt[k] > ot[k]) UI.onTech(i, k); p.tech = nt; p.price = { food: a[13], wood: a[14], stone: a[15], iron: a[17] || 100 }; p.res.iron = a[16] || 0; for (const [j0, k] of TKEYS.slice(3).entries()) { const j = 18 + j0, v = a[j] | 0; if (i === this.pid && v > (ot[k] || 0)) UI.onTech(i, k); p.tech[k] = v; } }
        if (p.e > oldE) UI.onEpoch(i);
      });
      G.t = (d.t || 0) / 10;
    }
      // queues
      for (const b of G.ents) if (b.k === 2) { b.q = []; b.qProg = 0; }
      const q = typeof d.q === 'string' ? d.q : '';
      for (let o = 0; o + 7 <= q.length; o += 7) {
        const b = G.m.get(dec(q, o, 3)); if (!b || b.k !== 2) continue;
        const k = TYPES[dec(q, o + 3, 2)]; const n = B64I[q[o + 5]];
        b.q = Array(n).fill(k); b.qProg = B64I[q[o + 6]] / 63;
      }
      // shots
      const s = typeof d.s === 'string' ? d.s : '';
      const kinds = ['stone', 'arrow', 'bolt', 'ball', 'bullet', 'laser', 'rock', 'cannon', 'rocket', 'plasma', 'bomb'];
      for (let o = 0; o + 12 <= s.length; o += 12) {
        const p = { sx: dec(s, o, 2) / QP(), sy: dec(s, o + 2, 2) / QP(), tx: dec(s, o + 4, 2) / QP(), ty: dec(s, o + 6, 2) / QP(), kind: kinds[B64I[s[o + 8]]], dur: B64I[s[o + 9]] / 20, h: B64I[s[o + 10]], splash: s[o + 11] === '1', t: 0, vis: 1 };
        if (p.kind) { G.proj.push(p); SND.play(SHOT_SND[p.kind] || 'arrow', p.sx, p.sy); }
      }
      // deaths
      const dd = typeof d.d === 'string' ? d.d : '';
      for (let o = 0; o + 3 <= dd.length; o += 3) this.remove(dec(dd, o, 3), true);
      const xx = typeof d.x === 'string' ? d.x : '';
      for (let o = 0; o + 3 <= xx.length; o += 3) this.remove(dec(xx, o, 3), false);
      for (const b of G.ents) b.garN = 0;
      const gg = typeof d.g === 'string' ? d.g : '';
      for (let o = 0; o + 4 <= gg.length; o += 4) { const b = G.m.get(dec(gg, o, 3)); if (b) b.garN = B64I[gg[o + 3]]; }
      const vv = typeof d.v === 'string' ? d.v : '';
      for (let o = 0; o + 5 <= vv.length; o += 5) { const b = G.m.get(dec(vv, o, 3)); if (b && b.t === 'tower') { const lv = clamp(B64I[vv[o + 3]] | 0, 0, 3); if (lv > (b.lv || 0) && b.o === this.pid) UI.onBuilt(b, true); b.lv = lv; const pr = B64I[vv[o + 4]] | 0; b.upP = pr ? (pr - 1) / 62 : 0; b.upT = pr ? 1 : 0; } }
      for (const b of G.ents) if (b.t === 'tc') { b.rsT = 0; }
      const wk = typeof d.w === 'string' ? d.w : '';
      const wasF = new Set(); for (const b of G.ents) { if (b.t === 'gate') b.lkN = 0; if (b.k === 2) { if (b.fire > 0) wasF.add(b.id); b.fire = 0; } }
      for (let o = 0; o + 6 <= wk.length; o += 6) { const b = G.m.get(dec(wk, o, 3)); if (!b) continue; if (wk[o + 3] === 'r') { b.rsK = TKEYS[B64I[wk[o + 4]]]; b.rsP = B64I[wk[o + 5]] / 63; b.rsT = 1; } else if (wk[o + 3] === 's') { const sz = B64I[wk[o + 4]]; if (sz > 0 && sz !== b.s) { setBlock(b, 0); b.s = sz; setBlock(b, 3); } } else if (wk[o + 3] === 'l') b.lkN = 1; else if (wk[o + 3] === 'f') b.fire = B64I[wk[o + 4]]; else if (wk[o + 3] === 'm') b.resid = B64I[wk[o + 4]]; else if (wk[o + 3] === 'p') { const pm = B64I[wk[o + 4]] | (B64I[wk[o + 5]] << 6); if (b.t === 'farm' && plotMask(b) !== pm) setPlotMask(b, pm); } else b.wt = dec(wk, o + 4, 2); }
      for (const b of G.ents) if (b.fire > 0 && !wasF.has(b.id) && b.o === this.pid && UI.onFire) UI.onFire(b);
        if (typeof d.r === 'string') this.onRs({ r: d.r });
  },
  onRs(d) {
    if (!d || typeof d.r !== 'string' || !G) return;
    for (let o = 0; o + 5 <= d.r.length; o += 5) {
      const r = G.res[dec(d.r, o, 2)]; if (!r) continue;
      const a = dec(d.r, o + 2, 3);
      if (a <= 0 && r.a > 0) depleteRes(r); else if (a > 0) r.a = a;
    }
  },
  remove(id, fx) {
    const e = G.m.get(id); if (!e) return;
    G.m.delete(id); const i = G.ents.indexOf(e); if (i >= 0) G.ents.splice(i, 1);
    if (e.k === 2) { setBlock(e, 0); if (e.t === 'farm') clearPlots(e); }
    if (fx) FX.death(e);
  },
  guestTick(dt) {
    const now = performance.now();
    for (const e of G.ents) {
      if (e.k !== 1 || e.nx == null) continue;
      const k = clamp((now - e.ts) / 210, 0, 1);
      e.x = e.px + (e.nx - e.px) * k; e.y = e.py + (e.ny - e.py) * k;
    }
    for (const a of G.ani || []) if (a.nx != null) { const k = clamp((now - a.ts) / 210, 0, 1); a.x = a.px + (a.nx - a.px) * k; a.y = a.py + (a.ny - a.py) * k; }
    for (let i = G.proj.length - 1; i >= 0; i--) {
      const p = G.proj[i]; p.t += dt;
      if (p.t >= p.dur) { G.proj.splice(i, 1); if (p.splash) FX.boom(p.tx, p.ty, p.kind); else FX.hit(p.tx, p.ty, p.kind); }
    }
    G.t += dt;
    // nothing from the host for a while: on the own site wait for it (its page may be folded away for a moment), elsewhere end the game
    const quiet = now - this.lastSt;
    if (this.room && this.room.p2p) {
      if (quiet > 120000) { UI.netBanner(''); UI.netLost(); }
      else if (quiet > 5000) UI.netBanner('მასპინძლისგან კავშირი შეწყდა. ალბათ თამაში დაკეცა ან ინტერნეტი გაუწყდა. ველოდებით ' + Math.ceil((120000 - quiet) / 1000) + ' წამი…');
      else UI.netBanner('');
    } else if (quiet > 6000) UI.netLost();
  },
  send(c) { this.emit('cmd', { n: this.nonce, c }); },
};
