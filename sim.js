'use strict';
// ---- world state & simulation (runs on single player and on the host) ----
let G = null;

function newGame(seed, slots, opt) {
  const rnd = mulberry32(seed);
  opt = opt || {};
  setMapSize((MAP_SIZES[opt.sz | 0] || MAP_SIZES[0]).N);
  const e0 = clamp(opt.e0 | 0, 0, 5), emax = clamp(opt.emax == null ? 5 : opt.emax | 0, e0, 5);
  G = {
    seed, t: 0, e0, emax, nid: 1, ents: [], res: [], proj: [], shots: [], deaths: [], gone: [], resChanged: new Set(),
    players: slots.map((s, i) => ({
      name: s.name, col: s.col != null ? s.col : i, ai: !!s.ai, diff: s.diff != null ? s.diff : 1, human: !s.ai,
      res: startRes(opt.res | 0, e0), e: e0, adv: -1, pop: 0, cap: 0, alive: true,
      tech: { atk: 0, arm: 0, gat: 0, frm: 0, edu: 0, med: 0 }, price: { food: 100, wood: 100, stone: 100, iron: 100 },
      tm: s.tm | 0, aim: {}, stats: newStats(), ppl: s.ppl != null && s.ppl >= 0 ? s.ppl | 0 : Math.floor(mulberry32(seed + i * 7919)() * PEOPLES.length),
    })),
  };
  G.N = N; G.sz = opt.sz | 0; G.sea = opt.sea == null ? 1 : opt.sea | 0; G.seaOff = 0; G.sea2 = 1; G.dayOff = DAY_SEA; G.dn = opt.dn == null ? 1 : opt.dn | 0;
  G.speed = [0.6, 1, 1.6][clamp(opt.spd == null ? 1 : opt.spd | 0, 0, 2)];
  G.towerMax = TOWER_LIMITS[clamp(opt.tw | 0, 0, TOWER_LIMITS.length - 1)];
  G.popMax = POP_LIMITS[clamp(opt.pop == null ? 2 : opt.pop | 0, 0, POP_LIMITS.length - 1)];
  G.m = new Map();
  G.map = clamp(opt.map | 0, 0, MAPS.length - 1);
  genMap(rnd, slots.length, G.map);
  return G;
}

const POP_LIMITS = [50, 100, 200, 300, 500];
const TOWER_LIMITS = [0, 3, 5, 10, 20]; // 0 = no limit
// players on the same team (chosen in the room) never fight each other; -1 is nobody's (animals)
function allied(a, b) { if (a === b) return true; if (a == null || b == null || a < 0 || b < 0) return false; const A = G.players[a], B = G.players[b]; return !!(A && B && A.tm && A.tm === B.tm); }
// ---- seasons and day and night (both follow the game clock, so every phone in a room shows the same) ----
const SEASON_LEN = 360, SEASON_TR = 90, SEASONS = ['გაზაფხული', 'ზაფხული', 'შემოდგომა', 'ზამთარი'];
const DAY_LEN = 360; // 4 min day, 20 s dusk, 80 s night, 20 s dawn
// the day clock runs DAY_SEA seconds ahead of the season clock, so every season's slow change (its last 90 s) and the
// river freezing and melting all fall in daylight; a new game starts in spring, mid-morning, with dusk at 2:10
const DAY_SEA = 110;
// the season clock: a game saved when seasons were 3 minutes long keeps its place in the year (seaOff)
function seaClock(t) { return t + (G && G.seaOff || 0); }
function seasonOf(t) { return G && G.sea ? Math.floor(seaClock(t) / SEASON_LEN) % 4 : 1; }
// how a season looks, blended into the next one over its last SEASON_TR seconds, so nothing changes in one step:
// snow 0..1 (lies in winter), gold 0..1 (autumn leaves), fresh 0..1 (spring green); s the season, k how far into the next
const SEA_LOOK = [{ snow: 0, gold: 0, fresh: 1 }, { snow: 0, gold: 0, fresh: 0 }, { snow: 0, gold: 1, fresh: 0 }, { snow: 1, gold: 0, fresh: 0 }];
function seasonLook(t) {
  if (!G || !G.sea) return { s: 1, k: 0, snow: 0, gold: 0, fresh: 0 };
  const c = seaClock(t), s = Math.floor(c / SEASON_LEN) % 4, x = c % SEASON_LEN;
  let k = x > SEASON_LEN - SEASON_TR ? (x - (SEASON_LEN - SEASON_TR)) / SEASON_TR : 0; k = k * k * (3 - 2 * k);
  const A = SEA_LOOK[s], B = SEA_LOOK[(s + 1) % 4], m = (a, b) => a + (b - a) * k;
  return { s, k, snow: m(A.snow, B.snow), gold: m(A.gold, B.gold), fresh: m(A.fresh, B.fresh) };
}
// 1 at noon, 0 at deepest night
function daylight(t) {
  if (!G || !G.dn) return 1;
  const d = t + (G.dayOff || 0), x = ((d % DAY_LEN) + DAY_LEN) % DAY_LEN;
  if (x < 240) return 1; if (x < 260) return 1 - (x - 240) / 20; if (x < 340) return 0; return (x - 340) / 20;
}
// the river freezes bit by bit after winter starts (from the banks out) and melts bit by bit before it ends (the banks first);
// the open sea stays water. ICE: [freezing starts, frozen through, melting starts] in seconds into winter
const ICE = [30, 100, SEASON_LEN - 80];
// how much of the river is ice, 0..1, and whether it is growing (1) or shrinking (-1)
function iceCover(t) {
  if (!G || !G.sea) return { c: 0, d: 0 };
  const w = seaClock(t) % (SEASON_LEN * 4) - SEASON_LEN * 3; if (w < ICE[0]) return { c: 0, d: 0 };
  if (w < ICE[1]) return { c: (w - ICE[0]) / (ICE[1] - ICE[0]), d: 1 };
  if (w < ICE[2]) return { c: 1, d: 0 };
  return { c: Math.max(0, 1 - (w - ICE[2]) / (SEASON_LEN - ICE[2])), d: -1 };
}
function iceDue(t) { return iceCover(t).c > 0; }
// seconds until the ice starts to melt (Infinity when there is none to melt)
function iceMeltIn(t) { if (!G || !G.sea) return Infinity; const w = seaClock(t) % (SEASON_LEN * 4) - SEASON_LEN * 3; return w >= ICE[0] && w < ICE[2] ? ICE[2] - w : Infinity; }
function iceTiles() {
  if (G.iceT) return G.iceT;
  const out = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (G.ter[y * N + x] !== 4) continue;
    let near = false;
    for (let j = -2; j <= 2 && !near; j++) for (let i = -2; i <= 2; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; if (G.ter[Y * N + X] !== 4) { near = true; break; } }
    if (near) out.push(y * N + x);
  }
  return (G.iceT = out);
}
// the ice tiles in the order they freeze: next to the bank first, a little ragged; they melt in the same order
function iceOrder() {
  if (G.iceO && G.iceO.length === iceTiles().length) return G.iceO;
  const rank = new Map();
  for (const i of iceTiles()) {
    const x = i % N, y = (i / N) | 0; let d = 9;
    for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) { const X = x + k, Y = y + j; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; if (G.ter[Y * N + X] !== 4) d = Math.min(d, Math.max(Math.abs(j), Math.abs(k))); }
    const h = (((x * 73856093) ^ (y * 19349663) ^ (G.seed | 0)) >>> 0) % 1000 / 1000;
    rank.set(i, d + h * 0.9);
  }
  return (G.iceO = iceTiles().slice().sort((a, b) => rank.get(a) - rank.get(b)));
}
// which part of iceOrder() is ice now: [from, to)
function iceRange(t) {
  const { c, d } = iceCover(t), n = iceOrder().length, m = Math.round(c * n);
  return d < 0 ? [n - m, n] : [0, m];
}
// how the ice looks (not where troops can walk, which goes by whole tiles): a soft field on a grid of ICE_R cells a tile.
// Each ice tile fades in over the few tiles ahead of the freezing edge (and out behind the melting one); the field is smoothed
// over the water only, so it stays joined to the bank and the open-water edge is rounded and a little ragged.
// a2: alpha for the flat 2D picture (water cells only); a3: the same reaching a little under the banks, for the 3D sheet of ice.
// Worked out again at most once a second of game time, and only while the ice is growing or melting.
const ICE_R = 4; // cells a tile (3 on the biggest maps, to keep the work small)
function iceField(t) {
  if (!G || !G.sea) return null;
  const { c, d } = iceCover(t), O = iceOrder(), n = O.length;
  if (!(c > 0) || !n) return null;
  const q = Math.floor(t), F0 = G._iceF;
  if (F0 && F0.q === q && F0.seed === G.seed && F0.N === N) return F0;
  if (F0 && F0.seed === G.seed && F0.N === N && F0.c === c && F0.d === d) { F0.q = q; return F0; }
  const m = c * n, A = new Float32Array(N * N), RAMP = 6;
  for (let j = 0; j < n; j++) {
    const a = d < 0 ? (j - (n - m) + RAMP / 2) / RAMP : d > 0 ? (m - j + RAMP / 2) / RAMP : 1;
    if (a > 0) A[O[j]] = Math.min(1, a);
  }
  // the box around all the ice tiles, with room for the smoothing
  if (!G._iceBox) { let x0 = N, y0 = N, x1 = 0, y1 = 0; for (const i of O) { const x = i % N, y = (i / N) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; } G._iceBox = [Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.min(N - 1, x1 + 1), Math.min(N - 1, y1 + 1)]; }
  const [bx0, by0, bx1, by1] = G._iceBox, R = N > 96 ? 3 : ICE_R, W = (bx1 - bx0 + 1) * R, H = (by1 - by0 + 1) * R, S = W * H;
  const val = new Float32Array(S), wat = new Float32Array(S);
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) { const ti = (by0 + ((v / R) | 0)) * N + bx0 + ((u / R) | 0); if (G.ter[ti] === 4) { wat[v * W + u] = 1; val[v * W + u] = A[ti]; } }
  // box blur along rows, then columns, twice (close to a soft round blur), of the ice and of the water mask
  const tmp = new Float32Array(S), r = 3;
  const blur = (src) => {
    for (let pass = 0; pass < 2; pass++) {
      for (let v = 0; v < H; v++) { let acc = 0; const o = v * W; for (let u = -r; u <= r; u++) acc += src[o + Math.min(W - 1, Math.max(0, u))]; for (let u = 0; u < W; u++) { tmp[o + u] = acc / (2 * r + 1); acc += src[o + Math.min(W - 1, u + r + 1)] - src[o + Math.max(0, u - r)]; } }
      for (let u = 0; u < W; u++) { let acc = 0; for (let v = -r; v <= r; v++) acc += tmp[Math.min(H - 1, Math.max(0, v)) * W + u]; for (let v = 0; v < H; v++) { src[v * W + u] = acc / (2 * r + 1); acc += tmp[Math.min(H - 1, v + r + 1) * W + u] - tmp[Math.max(0, v - r) * W + u]; } }
    }
  };
  const bw = Float32Array.from(wat); blur(val); blur(bw);
  const a2 = new Uint8ClampedArray(S), sh = new Float32Array(S);
  for (let k = 0; k < S; k++) {
    const f = bw[k] > 0.02 ? val[k] / bw[k] : 0, u = k % W, v = (k / W) | 0;
    const nz = ((((u + bx0 * R) * 374761393 + (v + by0 * R) * 668265263) ^ (G.seed | 0)) >>> 0) % 1000 / 1000 - 0.5;
    let e = (f + nz * 0.18 - 0.2) / 0.4; e = e < 0 ? 0 : e > 1 ? 1 : e * e * (3 - 2 * e);
    sh[k] = e * (0.55 + 0.45 * Math.min(1, f));
    if (wat[k]) a2[k] = Math.round(255 * sh[k]);
  }
  // for 3D: the same reaching three cells (three quarters of a tile) under the banks, where the ground hides it (worked out when asked)
  const a3 = () => {
    if (F.A3) return F.A3;
    const w0 = new Float32Array(S), out = new Uint8ClampedArray(S);
    for (let k = 0; k < S; k++) if (wat[k]) w0[k] = sh[k];
    for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) { let mx = 0; for (let i = Math.max(0, u - 3); i <= Math.min(W - 1, u + 3); i++) if (w0[v * W + i] > mx) mx = w0[v * W + i]; tmp[v * W + u] = mx; }
    for (let u = 0; u < W; u++) for (let v = 0; v < H; v++) { let mx = 0; for (let j = Math.max(0, v - 3); j <= Math.min(H - 1, v + 3); j++) if (tmp[j * W + u] > mx) mx = tmp[j * W + u]; out[v * W + u] = Math.round(255 * mx); }
    return (F.A3 = out);
  };
  const F = { q, c, d, seed: G.seed, N, R, x0: bx0 * R, y0: by0 * R, w: W, h: H, a2, a3, ver: (F0 ? F0.ver : 0) + 1 };
  return (G._iceF = F);
}
function seasonTick() {
  if (!G.sea) return;
  // a game saved before the clocks were set apart: the day runs a quarter faster until it is in step, so nothing jumps
  if (G.dn) {
    const dt = G.t - (G.dnT == null ? G.t : G.dnT); G.dnT = G.t;
    const want = (((G.seaOff || 0) + DAY_SEA) % DAY_LEN + DAY_LEN) % DAY_LEN, have = (((G.dayOff || 0) % DAY_LEN) + DAY_LEN) % DAY_LEN;
    const diff = ((want - have) % DAY_LEN + DAY_LEN) % DAY_LEN;
    if (diff > 0.01 && dt > 0) G.dayOff = (G.dayOff || 0) + Math.min(diff, dt * 0.25);
  }
  const [a, b] = iceRange(G.t), was = G.iceRg;
  if (was && was[0] === a && was[1] === b) return;
  const O = iceOrder(), on = (j, r) => r && j >= r[0] && j < r[1];
  let docks = null, moved = [];
  for (let j = 0; j < O.length; j++) {
    const now = j >= a && j < b;
    if (was && now === on(j, was)) continue;
    const i = O[j];
    if (now) {
      if (G.blk[i] !== 1) continue;
      if (!docks) docks = G.ents.filter(e => e.k === 2 && e.t === 'dock' && e.hp > 0);
      const x = i % N + 0.5, y = (i / N | 0) + 0.5; if (docks.some(e => edgeDist(x, y, e) < 3.5)) continue; // harbours stay open
      G.blk[i] = 7; moved.push(i);
    } else if (G.blk[i] === 7) { G.blk[i] = 1; moved.push(i); }
  }
  G.iceRg = [a, b];
  const want = b > a;
  // nobody is caught: ships on new ice move to open water, troops on thawing ice step to the bank
  if (moved.length) {
    const ch = new Set(moved);
    for (const u of G.ents) {
      if (u.k !== 1 || UT[u.t].air) continue;
      const i = Math.floor(u.y) * N + Math.floor(u.x); if (!ch.has(i)) continue;
      const v = G.blk[i], nav = !!UT[u.t].naval;
      if ((nav && v === 7) || (!nav && v === 1)) {
        const sp = nearestTile(u.x, u.y, nav ? (k => G.blk[k] === 1) : (k => G.blk[k] === 0 || G.blk[k] === 4 || G.blk[k] === 5));
        if (sp) { u.x = sp[0]; u.y = sp[1]; u.path = null; }
      }
    }
  }
  if (!!G.frozen !== want) { G.frozen = want; if (typeof UI !== 'undefined' && UI.onIce) UI.onIce(want); }
}
// a land unit standing on water, or on a tile it can't leave, is put on the nearest open land
function rescueStuck() {
  const nv = NAV, av = AIR, po = PO; NAV = false; AIR = false;
  try {
    for (const u of G.ents) {
      if (u.k !== 1 || u.hp <= 0 || UT[u.t].air || UT[u.t].naval) continue;
      PO = u.o;
      const X = Math.floor(u.x), Y = Math.floor(u.y); if (X < 0 || Y < 0 || X >= N || Y >= N) continue;
      const i = Y * N + X;
      let open = passI(i);
      if (open) { let nb = 0; for (let j = -1; j <= 1 && !nb; j++) for (let k = -1; k <= 1; k++) { if (!j && !k) continue; const x2 = X + k, y2 = Y + j; if (x2 >= 0 && y2 >= 0 && x2 < N && y2 < N && passI(y2 * N + x2)) { nb = 1; break; } } if (!nb) open = false; }
      if (open) continue;
      const sp = nearestTile(u.x, u.y, k => { if (!passI(k)) return false; const kx = k % N, ky = (k / N) | 0; for (let j = -1; j <= 1; j++) for (let q = -1; q <= 1; q++) { if (!j && !q) continue; const x2 = kx + q, y2 = ky + j; if (x2 >= 0 && y2 >= 0 && x2 < N && y2 < N && passI(y2 * N + x2)) return true; } return false; });
      if (sp) { u.x = sp[0]; u.y = sp[1]; u.path = null; u.repath = 0; u.stuck = 0; }
    }
  } finally { NAV = nv; AIR = av; PO = po; }
}
function nearestTile(x, y, ok) {
  for (let r = 1; r < 12; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
    const X = Math.floor(x) + i, Y = Math.floor(y) + j; if (X < 0 || Y < 0 || X >= N || Y >= N) continue;
    if (ok(Y * N + X)) return [X + 0.5, Y + 0.5];
  }
  return null;
}
// the game is over once everyone still standing is on one side
function gameDecided() { const al = G.players.map((p, i) => p.alive ? i : -1).filter(i => i >= 0); return al.every(a => al.every(b => allied(a, b))); }
function hasBuilt(pid, t) { return G.ents.some(b => b.k === 2 && b.o === pid && b.t === t && b.done); }
function spyCount(pid) { let n = 0; for (const e of G.ents) { if (e.o !== pid) continue; if (e.k === 1 && UT[e.t].role === 'spy') n++; if (e.k === 2 && e.q) n += e.q.filter(k => UT[k] && UT[k].role === 'spy').length; } return n; }
// a spy is unseen by the enemy unless it comes within 5 tiles of an enemy tower, fort or town centre
function spyNear(u) { // an enemy tower, fort or town centre within 5 tiles sees the spy
  for (const b of G.ents) { if (b.k !== 2 || !b.done || b.hp <= 0 || b.o < 0 || allied(b.o, u.o)) continue; if ((b.t === 'tower' || b.t === 'fort' || b.t === 'tc') && edgeDist(u.x, u.y, b) < 5) return true; }
  return false;
}
function spyHidden(u, from) { return u.k === 1 && UT[u.t] && UT[u.t].role === 'spy' && !u.rev && !allied(u.o, from); }
function spyTick(dt) {
  for (const u of G.ents) { if (u.k !== 1 || UT[u.t].role !== 'spy') continue; if (u.revT > 0) u.revT -= dt; u.rev = u.revT > 0 || (u.st === 'burn' && u.bT > 0) || spyNear(u); }
  for (const b of G.ents) { if (b.k !== 2 || !(b.fire > 0)) continue; b.fire -= dt; if (b.fire <= 0) { b.fire = 0; continue; } b.hp -= FIRE_DPS * dt; b.hit = G.t; if (b.o >= 0 && G.players[b.o]) G.players[b.o].underAttack = G.t; if (b.hp <= 0) kill(b, null); }
}
function towerCount(pid) { return G.ents.filter(b => b.k === 2 && b.o === pid && b.t === 'tower').length; }
function towerFull(pid) { return G.towerMax > 0 && towerCount(pid) >= G.towerMax; }
// research at the town center: one level per epoch reached
const TECH = {
  atk: { n: 'იარაღის ხელოსნობა', d: 'ჯარისკაცების შეტევა +12%', cost: l => ({ food: 80 + 70 * l, gold: 50 + 60 * l }), time: 25 },
  arm: { n: 'აბჯარი', d: 'ჯარისკაცების დაცვა +1.5', cost: l => Object.assign({ food: 80 + 70 * l, wood: 60 + 50 * l, gold: 30 * l }, l >= 2 ? { iron: 40 * l } : {}), time: 25 },
  gat: { n: 'ხელსაწყოები', d: 'მუშების შეგროვება +15%', cost: l => ({ food: 60 + 60 * l, wood: 80 + 60 * l }), time: 20 },
  frm: { n: 'მიწათმოქმედება', d: 'ფერმის მოსავალი +15%', cost: l => ({ food: 80 + 60 * l, wood: 100 + 60 * l }), time: 20, at: 'farm' },
  edu: { n: 'განათლება', d: 'მტრის მღვდლებს გადმობირება 50%-ით მეტ დროს სჭირდება', cost: l => ({ food: 100 + 80 * l, gold: 80 + 70 * l }), time: 25, at: 'univ' },
  med: { n: 'მედიცინა', d: 'ჰოსპიტალი და მღვდლები 50%-ით სწრაფად კურნავენ', cost: l => ({ food: 120 + 80 * l, gold: 60 + 60 * l }), time: 25, at: 'hosp' },
  uin: { n: 'ქვეითის წვრთნა', d: 'ქვეითი, შუბოსანი და მსროლელი: შეტევა და სიცოცხლე +10%', cost: l => Object.assign({ food: 100 + 80 * l, gold: 60 + 60 * l }, l ? { iron: 40 * l } : {}), time: 25, at: 'bar', max: 3 },
  ucv: { n: 'მხედრობა და ტექნიკა', d: 'ცხენოსნები, ტექნიკა და ზენიტი: შეტევა და სიცოცხლე +10%', cost: l => Object.assign({ food: 120 + 80 * l, gold: 80 + 70 * l }, l ? { iron: 50 * l } : {}), time: 28, at: 'fac', max: 3 },
  unv: { n: 'ფლოტის გაძლიერება', d: 'საბრძოლო ხომალდები: შეტევა და სიცოცხლე +10%', cost: l => Object.assign({ wood: 120 + 80 * l, gold: 80 + 70 * l }, l ? { iron: 50 * l } : {}), time: 28, at: 'dock', max: 3 },
  uar: { n: 'ავიაციის გაძლიერება', d: 'თვითმფრინავები, შვეულმფრენები და კოსმოსური ხომალდები: შეტევა და სიცოცხლე +10%', cost: l => ({ gold: 150 + 80 * l, iron: 100 + 60 * l }), time: 30, at: 'airport', max: 3 },
};
// per-unit upgrades: which research strengthens which kind of unit
const UPG = { inf: 'uin', pik: 'uin', rng: 'uin', cav: 'ucv', har: 'ucv', sie: 'ucv', aa: 'ucv', nav: 'unv', sub: 'unv', bsh: 'unv', air: 'uar', hel: 'uar', bmb: 'uar', sft: 'uar', scr: 'uar' };
function upMul(p, role) { const k = UPG[role]; return k && p && p.tech ? 1 + 0.1 * (p.tech[k] || 0) : 1; }
const TKEYS = Object.keys(TECH);
function techAt(t) { return TKEYS.filter(k => (TECH[k].at || 'tc') === t); }
function techMax(p, k) { return Math.min((k && TECH[k] && TECH[k].max) || 6, p.e + 1); }
const atkMul = p => 1 + 0.12 * ((p && p.tech && p.tech.atk) || 0);
const gatMul = p => 1 + 0.15 * ((p && p.tech && p.tech.gat) || 0);
const WONDER_TIME = 300;
const TOWER_UP = [
  null,
  { n: 'არბალეტი', cost: { wood: 100, stone: 100 }, time: 15, ep: 1, rng: 1.5, dmg: 1.4, kind: 'bolt' },
  { n: 'ზარბაზანი', cost: { stone: 150, gold: 100, iron: 100 }, time: 20, ep: 2, rng: 3, dmg: 1.9, kind: 'cannon', splash: 0.7 },
  { n: 'სარაკეტო კოშკი', cost: { stone: 250, gold: 150, iron: 200 }, time: 25, ep: 3, rng: 4.5, dmg: 2.6, kind: 'rocket', splash: 1 },
];
function towerKind(b, e) { const lv = b.lv || 0; if (lv >= 3 && e >= 5) return 'plasma'; return lv ? TOWER_UP[lv].kind : PROJ.tower[e]; }
const RES_PRESETS = [
  { n: 'ცოტა', v: [200, 200, 100, 100, 50] },
  { n: 'საშუალო', v: [500, 500, 300, 300, 200] },
  { n: 'ბევრი', v: [1000, 1000, 700, 700, 500] },
  { n: 'ძალიან ბევრი', v: [3000, 3000, 2000, 2000, 1500] },
];
function startRes(i, e0) {
  const v = (RES_PRESETS[i] || RES_PRESETS[0]).v;
  return { food: v[0] + e0 * 250, wood: v[1] + e0 * 200, stone: v[2] + e0 * 150, gold: v[3] + e0 * 200, iron: (v[4] || 0) + Math.max(0, e0 - 1) * 200 };
}

// ---- map generation ----
// map kinds: 0 random (one of the others or a mix), 1 plains, 2 forest, 3 lakes, 4 desert, 5 rivers, 6 sea
// Every game is laid out anew from the seed: where each player starts, the shape of the water, woods and open ground,
// and where the resources lie. Whatever matters for play is placed the same way for every player: each piece is put
// down together with its copies turned round the map's centre by the angle between the starts, and only where every
// copy fits, so each player has the same deposits, woods, berries, fish and game around them.
function genMap(rnd, np, mt) {
  // a layout that leaves the starts short of deposits or woods (too much water close by) is drawn again, with less water
  for (let a = 0; a < 6; a++) { G.res = []; if (genLand(rnd, np, mt, a) || a === 5) break; }
  // starting town centers and workers
  for (let i = 0; i < G.players.length; i++) {
    const [sx, sy] = G.starts[i];
    const b = addBuilding('tc', i, sx - 1, sy - 1, true);
    for (let k = 0; k < 4 + Math.min(4, G.e0 * 2); k++) {
      const p = freeSpotNear(b.x + 1.5, b.y + 1.5, 2.5);
      addUnit('wrk' + G.e0, i, p[0], p[1]);
    }
  }
  updatePop();
}
function genLand(rnd, np, mt, tryN) {
  mt = mt | 0; np = Math.max(1, np | 0);
  const wetK = Math.max(0.5, 1 - 0.12 * (tryN | 0));
  G.ter = new Uint8Array(N * N);   // 0 grass,1 lush,2 dirt,3 sand,4 water,5 shallow ford
  G.blk = new Uint8Array(N * N);   // 0 free, 1 water, 2 resource, 3 building, 4 farm field, 5 bridge
  G.resAt = new Int32Array(N * N).fill(-1);
  const rr = (a, b) => a + rnd() * (b - a), ri = (a, b) => a + Math.floor(rnd() * (b - a + 1)), chance = p => rnd() < p;
  const PI = Math.PI, C = N / 2, AREA = (N * N) / 4096;
  // value noise
  const noise = (sc) => {
    const g = [], gs = Math.ceil(N / sc) + 2;
    for (let i = 0; i < gs * gs; i++) g.push(rnd());
    return (x, y) => {
      const fx = x / sc, fy = y / sc, ix0 = Math.floor(fx), iy0 = Math.floor(fy), tx = fx - ix0, ty = fy - iy0;
      const m = gs - 1, ix = ((ix0 % m) + m) % m, iy = ((iy0 % m) + m) % m;
      const a = g[iy * gs + ix], b = g[iy * gs + ix + 1], c = g[(iy + 1) * gs + ix], d = g[(iy + 1) * gs + ix + 1];
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
    };
  };
  // the random map is one of the kinds, or a mix of them (kind 0)
  const kind = mt === 0 ? ri(0, 6) : mt;
  G.kind = kind;
  // ---- where the players start: round the map's centre, evenly apart, turned and pushed out differently each game ----
  const dir = chance(0.5) ? 1 : -1, step = dir * 2 * PI / np;
  const th0 = rr(0, 2 * PI);
  const sq = np === 3 ? 0 : rr(0.25, 1);           // 0: on a circle, 1: right into the corners
  const reach = kind === 6 ? rr(0.95, 1) : rr(0.82, 1);
  const h = C - 9;
  const rot = (k, x, y, a) => { const t = (a == null ? step : a) * k, c = Math.cos(t), s = Math.sin(t), dx = x - C, dy = y - C; return [C + dx * c - dy * s, C + dx * s + dy * c]; };
  const rotT = (k, x, y) => { const p = rot(k, x + 0.5, y + 0.5); return [Math.floor(p[0]), Math.floor(p[1])]; };
  const m0 = Math.max(Math.abs(Math.cos(th0)), Math.abs(Math.sin(th0))), r0 = h * reach / Math.pow(m0, sq);
  const s0 = [clamp(Math.floor(C + Math.cos(th0) * r0), 9, N - 10), clamp(Math.floor(C + Math.sin(th0) * r0), 9, N - 10)];
  const slotPos = []; for (let k = 0; k < np; k++) slotPos.push(rotT(k, s0[0], s0[1]));
  const R0 = dist(s0[0] + 0.5, s0[1] + 0.5, C, C);  // every start is this far from the centre
  // who sits where changes every game; allies sit next to each other
  const sh = []; for (let i = 0; i < np; i++) sh.push(i);
  for (let i = np - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = sh[i]; sh[i] = sh[j]; sh[j] = t; }
  const tmOf = i => { const p = G.players && G.players[i]; return p && p.tm ? 'T' + p.tm : 'P' + i; };
  const keys = []; for (const i of sh) if (!keys.includes(tmOf(i))) keys.push(tmOf(i));
  const ring = []; for (const k of keys) for (const i of sh) if (tmOf(i) === k) ring.push(i);
  const off = Math.floor(rnd() * np);
  G.starts = new Array(np);
  for (let s = 0; s < np; s++) G.starts[ring[(s + off) % np]] = slotPos[s];
  const startD = (x, y) => { let d = 1e9; for (const s of slotPos) d = Math.min(d, dist(x + 0.5, y + 0.5, s[0] + 0.5, s[1] + 0.5)); return d; };
  // how clearly a tile belongs to one start: the second nearest start's distance less the nearest's
  const ownM = (x, y) => { let a = 1e9, b = 1e9; for (const s of slotPos) { const d = dist(x + 0.5, y + 0.5, s[0] + 0.5, s[1] + 0.5); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return b - a; };
  const nearStart = (x, y, r) => slotPos.some(s => dist(x, y, s[0] + 0.5, s[1] + 0.5) < r);
  const gapA = th0 + step / 2; // the direction between the first two starts
  // ---- the kind's plan for this game ----
  const P = {
    lakes: [ri(2, 5), ri(1, 2), ri(1, 3), ri(8, 11), ri(2, 4), ri(0, 1), ri(0, 1)][kind],
    forests: [16, 9, 30, 14, 5, 16, 14][kind] * rr(0.8, 1.2),
    river: kind === 5 || (kind === 0 && chance(0.35)),
    sea: kind === 6, belts: (kind === 2 && chance(0.55)) || (kind === 0 && chance(0.2)),
    pond: kind === 0 && chance(0.3), sand: kind === 4 || (kind === 0 && chance(0.15)),
  };
  // ---- water: a distance field, below 0 is water ----
  const wd = new Float32Array(N * N).fill(99), ford = new Uint8Array(N * N);
  const disc = (x, y, r, arr, v) => {
    for (let Y = Math.max(0, Math.floor(y - r - 2)); Y <= Math.min(N - 1, y + r + 2); Y++) for (let X = Math.max(0, Math.floor(x - r - 2)); X <= Math.min(N - 1, x + r + 2); X++) {
      const d = dist(X + 0.5, Y + 0.5, x, y) - r, i = Y * N + X;
      if (arr) { if (d < 0) arr[i] = v; } else if (d < wd[i]) wd[i] = d;
    }
  };
  // a winding line from (x,y) heading a0 until it leaves the map (or after len tiles)
  const wind = (x, y, a0, len, amp, fq) => {
    const ph = rr(0, 2 * PI), curl = rr(-0.7, 0.7), pts = [];
    if (amp == null) amp = rr(0.05, 0.55); if (fq == null) fq = rr(0.06, 0.22);
    for (let s = 0; s < (len || N * 2); s += 0.5) {
      const a = a0 + curl * s / N + amp * (Math.sin(s * fq + ph) - Math.sin(ph));
      x += Math.cos(a) * 0.5; y += Math.sin(a) * 0.5; pts.push([x, y, s, a]);
      if (x < -3 || y < -3 || x > N + 3 || y > N + 3) break;
    }
    return pts;
  };
  const wN = noise(4);
  // rivers (and the sea's channels) run between the players: through the middle for two (straight across, bent or
  // S-shaped), one arm between each two neighbours for three or four (a fork from the middle), or for four players
  // sometimes one river between two pairs; crossings (fords, or land bridges across a channel) lie somewhere new each game
  const rivers = (hwLo, hwHi, crossV, crossLen) => {
    let ord = np, a0 = gapA;
    if (np === 2 || np === 1) { ord = 2; a0 = th0 + PI / 2; }
    else if (np === 4 && chance(0.4)) { ord = 2; a0 = th0 + step * 1.5; }
    const st = ord === np ? step : 2 * PI / ord;
    let arms = null;
    for (let tr = 0; tr < 30 && !arms; tr++) {
      const damp = 1 - tr / 30, hw = rr(hwLo, hwHi) * (1 + (N / 64 - 1) * 0.25), A = [];
      A.push({ pts: wind(C, C, a0, 0, rr(0.05, 0.55) * damp, rr(0.06, 0.22)), hw });
      if (chance(0.4)) { // a branch splits off and runs to the edge on its own
        const m = A[0].pts, k = Math.floor(m.length * rr(0.35, 0.6)), q = m[k];
        if (q) A.push({ pts: wind(q[0], q[1], q[3] + (chance(0.5) ? 1 : -1) * rr(0.45, 0.8), 0, rr(0.05, 0.4) * damp), hw: hw * 0.8, s0: q[2] });
      }
      let ok = true;
      for (const a of A) for (const p of a.pts) for (let k = 0; k < ord && ok; k++) { const [x, y] = rot(k, p[0], p[1], st); if (x > -2 && y > -2 && x < N + 2 && y < N + 2 && nearStart(x, y, 9 + a.hw * 1.3)) ok = false; }
      if (ok) arms = A;
    }
    if (!arms) arms = [{ pts: wind(C, C, a0, 0, 0, 0.1), hw: hwLo }];
    for (const a of arms) {
      const nf = ri(1, 2), fs = [], fl = crossLen * rr(0.8, 1.3);
      const L = a.pts.length ? a.pts[a.pts.length - 1][2] : 0, lo = a.s0 ? 3 : 4 + a.hw;
      for (let f = 0; f < nf; f++) fs.push(rr(lo, Math.max(lo + 1, Math.min(L - 4, h * 1.2))));
      for (const p of a.pts) {
        const w = a.hw * (0.85 + 0.35 * wN(p[0] * 3, p[1] * 3));
        const isF = fs.some(s => Math.abs(p[2] - s) < 0.26);
        for (let k = 0; k < ord; k++) {
          const [x, y] = rot(k, p[0], p[1], st); disc(x, y, w);
          if (!isF) continue;
          // a crossing: a strip a few tiles long straight across
          const fa = p[3] + st * k, ca = Math.cos(fa), sa = Math.sin(fa);
          for (let Y = Math.floor(y - w - 4); Y <= y + w + 4; Y++) for (let X = Math.floor(x - w - 4); X <= x + w + 4; X++) {
            if (X < 0 || Y < 0 || X >= N || Y >= N) continue;
            const dx = X + 0.5 - x, dy = Y + 0.5 - y, al = dx * ca + dy * sa, pe = -dx * sa + dy * ca;
            if (Math.abs(al) < fl && Math.abs(pe) < w + 2.2) ford[Y * N + X] = crossV;
          }
        }
      }
    }
    if (np >= 3 && chance(0.35)) disc(C, C, rr(2.5, 4.5)); // a pool where the arms meet
  };
  if (P.river) rivers(1.4, 2.2, 1, 1.6);
  let island = 0, seaKind = '';
  if (P.sea) {
    // the sea's shape is new each game: a round sea, a sea with bays toward the gaps between the players, straits that
    // reach the map's edge (the lands then meet only by ship or bridge), an island in the middle, gulfs coming in from the
    // edges, or wide channels between the players with land bridges across
    seaKind = ['round', 'bays', 'bays', 'strait', 'island', 'gulfs', 'channel'][ri(0, 6)];
    const Rmax = Math.max(6, (R0 - 10) * wetK);
    const symDisc = (x, y, r, m) => { const ps = []; for (let k = 0; k < np; k++) { const p = rot(k, x, y); if (nearStart(p[0], p[1], r + m)) return false; ps.push(p); } for (const p of ps) disc(p[0], p[1], r); return true; };
    const band = (x, y, a, len, w1, w2, stop) => {
      const pts = wind(x, y, a, len, rr(0.05, 0.35), rr(0.08, 0.2)), L = pts.length ? pts[pts.length - 1][2] : 1;
      for (const p of pts) { const ed = Math.min(p[0], p[1], N - p[0], N - p[1]); if (ed < stop) break; if (!symDisc(p[0], p[1], w1 + (w2 - w1) * p[2] / Math.max(1, L), 10)) break; }
    };
    const bumps = (n, Rs) => { for (let b = n; b > 0; b--) { const a = rr(0, 2 * PI), d = Rs * rr(0.6, 1.05); symDisc(C + Math.cos(a) * d, C + Math.sin(a) * d, rr(2, 5), 10); } };
    if (seaKind === 'round' || seaKind === 'island') { const Rs = Rmax * rr(0.75, 1); symDisc(C, C, Rs, 9); bumps(ri(2, 6), Rs); if (seaKind === 'island' && Rs >= 9) island = Rs * rr(0.3, 0.5); else seaKind = 'round'; }
    else if (seaKind === 'bays' || seaKind === 'strait') {
      const Rs = Rmax * rr(0.45, 0.8); symDisc(C, C, Rs, 9);
      const lobes = ri(1, 2);
      for (let l = 0; l < lobes; l++) band(C, C, gapA + (l ? rr(-0.35, 0.35) * Math.abs(step) : 0), 0, Rs * 0.7, rr(1.8, 4.5), seaKind === 'strait' && !l ? -9 : rr(6, 11));
      bumps(ri(0, 3), Rs);
    } else if (seaKind === 'gulfs') {
      let ex = C, ey = C; while (ex > 0 && ey > 0 && ex < N && ey < N) { ex += Math.cos(gapA) * 0.5; ey += Math.sin(gapA) * 0.5; }
      const L = dist(ex, ey, C, C);
      for (let g = ri(1, 2); g > 0; g--) band(ex, ey, gapA + PI + rr(-0.3, 0.3), L * rr(0.45, 0.85), rr(4, 7), rr(1.5, 3), -99);
      if (chance(0.4)) symDisc(C, C, rr(3, 6), 8);
    } else rivers(2.8, 4.5, 2, 1.9);
  }
  G.seaKind = seaKind;
  if (P.pond) disc(C, C, rr(3, Math.max(3.5, R0 - 16)));
  // lakes: every lake has a copy at every other start
  const perP = Math.max(0, Math.round(P.lakes * AREA / np));
  for (let l = 0; l < perP; l++) {
    for (let tr = 0; tr < 40; tr++) {
      const r = (kind === 3 ? rr(2.6, 6) : kind === 4 ? rr(1.6, 2.8) : rr(2.2, 5)) * wetK;
      const x = rr(6, N - 6), y = rr(6, N - 6);
      const parts = [[0, 0, r]]; for (let q = ri(0, 2); q > 0; q--) { const a = rr(0, 2 * PI), d = r * rr(0.5, 0.9); parts.push([Math.cos(a) * d, Math.sin(a) * d, r * rr(0.5, 0.8)]); }
      let ok = true;
      for (let k = 0; k < np && ok; k++) for (const [dx, dy, pr] of parts) { const [X, Y] = rot(k, x + dx, y + dy); if (X < 3 || Y < 3 || X > N - 3 || Y > N - 3 || nearStart(X, Y, pr + 11)) { ok = false; break; } }
      if (!ok) continue;
      for (let k = 0; k < np; k++) for (const [dx, dy, pr] of parts) { const [X, Y] = rot(k, x + dx, y + dy); disc(X, Y, pr); }
      break;
    }
  }
  // the ground: patches of grass, lush grass and dirt (or sand in the desert)
  const n1 = noise(rr(6.5, 12)), n2 = noise(rr(3.5, 6.5)), nC = noise(3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, v = n1(x, y), w = n2(x, y);
    let t = v > 0.62 ? 1 : (w > 0.72 ? 2 : 0);
    if (P.sand) t = v > 0.7 ? 2 : (w > 0.78 ? 0 : 3);
    if (kind === 1 && t === 1 && w < 0.5) t = 0;
    let d = wd[i] + (nC(x, y) - 0.5) * 1.4, beach = false;
    if (island) { const di = dist(x + 0.5, y + 0.5, C, C) - island - (nC(x + 40, y) - 0.5) * 2; if (di < 0) { d = 99; beach = di > -1.3; } }
    if (startD(x, y) < 6.5) d = Math.max(d, 2);
    if (x < 1 || y < 1 || x >= N - 1 || y >= N - 1) { if (!(P.river || P.sea)) d = Math.max(d, 2); }
    if (d < 0 && ford[i] === 2) d = 1.5; // a land bridge across a channel
    if (d < 0) { if (ford[i]) { G.ter[i] = 5; } else { G.ter[i] = 4; G.blk[i] = 1; } }
    else { if (d < 1.3 || beach) t = 3; else if (P.sand && d < 4) t = d < 2.6 ? 1 : 0; G.ter[i] = t; }
  }
  // every start must reach the others over land (or fords), except across the straits of the sea map
  const reach0 = () => {
    const seen = new Uint8Array(N * N), st = [slotPos[0][1] * N + slotPos[0][0]]; seen[st[0]] = 1;
    while (st.length) { const i = st.pop(), x = i % N, y = (i / N) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const j = Y * N + X; if (!seen[j] && G.ter[j] !== 4) { seen[j] = 1; st.push(j); } } }
    return seen;
  };
  if (seaKind !== 'strait') for (let tr = 0; tr < np; tr++) {
    const seen = reach0(); const lost = slotPos.findIndex(s => !seen[s[1] * N + s[0]]); if (lost < 0) break;
    const a = slotPos[0], b = slotPos[lost], n = Math.ceil(dist(a[0], a[1], b[0], b[1]));
    for (let k = 0; k < np; k++) for (let s = 0; s <= n; s++) {
      const [x, y] = rot(k, a[0] + 0.5 + (b[0] - a[0]) * s / n, a[1] + 0.5 + (b[1] - a[1]) * s / n);
      for (let j = -1; j <= 1; j++) for (let q = -1; q <= 1; q++) { const X = Math.floor(x) + q, Y = Math.floor(y) + j; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const i = Y * N + X; if (G.ter[i] === 4) { G.ter[i] = P.river ? 5 : 3; G.blk[i] = 0; } }
    }
  }
  // passages: winding ways from each start to its neighbours that stay open (no trees or deposits on them)
  const keep = new Uint8Array(N * N);
  const pass = (a, b) => {
    const nz = noise(rr(5, 10)), g = new Float64Array(N * N).fill(1e9), came = new Int32Array(N * N).fill(-1), heap = [];
    const push = (f, n) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m; } } return top; };
    const s = a[1] * N + a[0], e = b[1] * N + b[0]; g[s] = 0; push(0, s);
    while (heap.length) {
      const [f, i] = pop(); if (f > g[i]) continue; if (i === e) break;
      const x = i % N, y = (i / N) | 0;
      for (let j = -1; j <= 1; j++) for (let q = -1; q <= 1; q++) {
        if (!j && !q) continue; const X = x + q, Y = y + j; if (X < 1 || Y < 1 || X >= N - 1 || Y >= N - 1) continue;
        const k = Y * N + X; if (G.ter[k] === 4) continue;
        if (j && q && (G.ter[y * N + X] === 4 || G.ter[Y * N + x] === 4)) continue;
        const c = g[i] + (j && q ? 1.414 : 1) * (1 + 6 * nz(X, Y));
        if (c < g[k]) { g[k] = c; came[k] = i; push(c, k); }
      }
    }
    if (came[e] < 0) return false;
    for (let i = e; i >= 0 && i !== s; i = came[i]) { const x = i % N, y = (i / N) | 0; for (let j = -1; j <= 1; j++) for (let q = -1; q <= 1; q++) { const X = x + q, Y = y + j; if (X >= 0 && Y >= 0 && X < N && Y < N) keep[Y * N + X] = 1; } }
    return true;
  };
  if (np === 2) { pass(slotPos[0], slotPos[1]); pass(slotPos[1], slotPos[0]); }
  else if (np > 2) for (let k = 0; k < np; k++) pass(slotPos[k], slotPos[(k + 1) % np]);
  // ---- resources ----
  let GAP = 3; // empty tiles between two deposits
  const mineT = t => t === 'gold' || t === 'stone' || t === 'iron';
  const isMine = i => { const id = G.resAt[i]; return id >= 0 && mineT(G.res[id].t); };
  const landOK = (x, y) => { if (x < 1 || y < 1 || x >= N - 1 || y >= N - 1) return false; const i = y * N + x; return G.blk[i] === 0 && G.ter[i] !== 4 && G.ter[i] !== 5 && !keep[i]; };
  const addRes = (t, x, y) => {
    const id = G.res.length;
    G.res.push({ id, t, x, y, a: RT[t].amt, v: Math.floor(rnd() * 1000) });
    G.blk[y * N + x] = 2; G.resAt[y * N + x] = id;
  };
  // put down a piece (tile offsets round an anchor) together with its copies at the other starts, only if all fit
  const tent = new Map();
  const place = (t, ax, ay, offs, minD) => {
    const mine = mineT(t); tent.clear(); const out = [];
    for (let k = 0; k < np; k++) {
      const [bx, by] = rotT(k, Math.floor(ax), Math.floor(ay)), mine0 = out.length;
      for (const [dx, dy] of offs) {
        const x = bx + dx, y = by + dy, i = y * N + x;
        if (!landOK(x, y) || tent.has(i) || startD(x, y) < minD || (np > 1 && ownM(x, y) < 2)) return false;
        const R1 = mine ? GAP : 1;
        for (let j = -R1; j <= R1; j++) for (let q = -R1; q <= R1; q++) {
          const X = x + q, Y = y + j; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const ii = Y * N + X;
          if (mine) { if (isMine(ii)) return false; const tk = tent.get(ii); if (tk != null && tk !== k) return false; if (Math.abs(j) <= 1 && Math.abs(q) <= 1 && G.blk[ii] === 2) return false; }
          else if (isMine(ii)) return false;
        }
        tent.set(i, k); out.push([x, y]);
      }
      if (mine) { // room for the workers round the deposit
        const mine1 = out.slice(mine0), set = new Set(mine1.map(([x, y]) => y * N + x)), ring = new Set();
        for (const [x, y] of mine1) for (let j = -1; j <= 1; j++) for (let q = -1; q <= 1; q++) { const X = x + q, Y = y + j, ii = Y * N + X; if (!set.has(ii) && X >= 0 && Y >= 0 && X < N && Y < N && G.blk[ii] === 0 && G.ter[ii] !== 4) ring.add(ii); }
        if (ring.size < 8) return false;
      }
    }
    for (const [x, y] of out) addRes(t, x, y);
    return true;
  };
  const poly = n => { const c = [[0, 0]]; for (let g = 0; c.length < n && g < 50; g++) { const [x, y] = c[Math.floor(rnd() * c.length)], d = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rnd() * 4)]; if (!c.some(o => o[0] === x + d[0] && o[1] === y + d[1])) c.push([x + d[0], y + d[1]]); } return c; };
  const blob = (t, cx, cy, count, spread, minD) => {
    let n = 0;
    for (let i = 0; i < count * 5 && n < count; i++) { const a = rnd() * 2 * PI, r = Math.sqrt(rnd()) * spread; if (place(t, cx + Math.cos(a) * r, cy + Math.sin(a) * r, [[0, 0]], minD)) n++; }
    return n;
  };
  // round the first start: angles and distances are new each game, the same for every player
  const toC = Math.atan2(C - s0[1] - 0.5, C - s0[0] - 0.5);
  const at = (a, d) => [s0[0] + 0.5 + Math.cos(toC + a) * d, s0[1] + 0.5 + Math.sin(toC + a) * d];
  const deposit = (t, dLo, dHi, minD, far) => {
    const offs = poly(ri(3, 5));
    for (let w = 0; w < 6; w++) {
      if (w === 5) GAP = 2;
      for (let tr = 0; tr < 60; tr++) {
        const [x, y] = far ? [rr(5, N - 5), rr(5, N - 5)] : at(rr(-PI, PI), rr(dLo, dHi + w * 2));
        if (far && startD(Math.floor(x), Math.floor(y)) < minD) continue;
        if (place(t, x, y, offs, minD)) { GAP = 3; return true; }
      }
      if (far) break;
    }
    GAP = 3; return false;
  };
  let miss = 0;
  miss += !deposit('gold', 7, 9.5, 6); miss += !deposit('stone', 7.5, 10, 6);
  miss += !deposit('gold', 11, 15, 6); miss += !deposit('stone', 11, 15, 6);
  miss += !deposit('iron', 9.5, 13, 6); if (chance(0.6)) deposit('iron', 13, 17, 6);
  for (let n = 0, tr = 0; n < 6 && tr < 20; tr++) { const [x, y] = at(rr(-PI, PI), rr(5, 6.8)); n += blob('berry', x, y, 7 - n, 1.7, 4.5); }
  // two woods near home; where one place is too cramped the rest grows somewhere else close by
  const wood = (dLo, dHi, want, sp) => { let n = 0; for (let tr = 0; n < want && tr < 25; tr++) { const [x, y] = at(rr(-PI, PI), rr(dLo, dHi + tr * 0.2)); n += blob('tree', x, y, want - n, sp, 7); } return n; };
  if (wood(8.5, 11, ri(26, 34), rr(3.2, 3.9)) + wood(10, 14, ri(18, 26), rr(2.6, 3.3)) < 36) miss++;
  if (island) { // the island's riches, one share for each player on the side that faces them
    const [x, y] = [C + Math.cos(th0) * island * 0.45, C + Math.sin(th0) * island * 0.45];
    place('gold', x, y, poly(ri(3, 4)), 0) || place('gold', x, y, [[0, 0], [1, 0], [0, 1]], 0);
    blob('tree', C + Math.cos(th0 + step / 2) * island * 0.6, C + Math.sin(th0 + step / 2) * island * 0.6, 8, 2, 0);
  }
  // further out: more deposits, woods (as groves, or as belts between the players that the passages cut through) and berries
  const per = v => Math.max(0, Math.round(v * AREA / np));
  for (const t of ['gold', 'stone', 'iron']) for (let n = Math.max(1, Math.round(AREA * 0.9)); n > 0; n--) deposit(t, 0, 0, 15, true);
  if (P.belts) {
    const pts = wind(C, C, gapA + rr(-0.15, 0.15), 0, rr(0.05, 0.4)), bw = rr(1.6, 3.2), gaps = rr(0, 0.25);
    let skip = 0;
    for (const p of pts) {
      if (p[2] % 1) continue; if (skip > 0) { skip--; continue; } if (chance(gaps * 0.15)) { skip = ri(2, 4); continue; }
      for (let j = -3; j <= 3; j++) for (let q = -3; q <= 3; q++) if (Math.hypot(q, j) <= bw + rnd() * 0.8) place('tree', p[0] + q, p[1] + j, [[0, 0]], 9);
    }
  }
  for (let i = per(P.forests); i > 0; i--) {
    for (let tr = 0; tr < 30; tr++) { const x = rr(3, N - 3), y = rr(3, N - 3); if (startD(Math.floor(x), Math.floor(y)) < 11) continue; const n = ri(14, 38); blob('tree', x, y, n, kind === 2 ? Math.sqrt(n / 2) : rr(2.5, 5), 9); break; }
  }
  for (let i = Math.max(1, per(6)); i > 0; i--) blob('berry', rr(6, N - 6), rr(6, N - 6), 5, 1.5, 12);
  // fish in deep water, away from the shore
  const deep = [];
  for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) {
    if (G.blk[y * N + x] !== 1) continue;
    let d = true; for (let j = -1; j <= 1 && d; j++) for (let i = -1; i <= 1; i++) if (G.ter[(y + j) * N + x + i] !== 4) { d = false; break; }
    if (d) deep.push(y * N + x);
  }
  const fishOK = (x, y) => x >= 2 && y >= 2 && x < N - 2 && y < N - 2 && G.blk[y * N + x] === 1 && [-1, 0, 1].every(j => [-1, 0, 1].every(i => G.ter[(y + j) * N + x + i] === 4));
  for (let want = Math.round(deep.length * 0.045 / np), tr = 0; want > 0 && tr < deep.length; tr++) {
    const i0 = deep[Math.floor(rnd() * deep.length)], ps = [];
    for (let k = 0; k < np; k++) { const p = rotT(k, i0 % N, (i0 / N) | 0); if (!fishOK(p[0], p[1]) || (np > 1 && ownM(p[0], p[1]) < 2) || ps.some(o => o[0] === p[0] && o[1] === p[1])) { ps.length = 0; break; } ps.push(p); }
    if (!ps.length) continue;
    for (const [x, y] of ps) { const id = G.res.length; G.res.push({ id, t: 'fish', x, y, a: RT.fish.amt, v: Math.floor(rnd() * 1000) }); G.blk[y * N + x] = 2; G.resAt[y * N + x] = id; }
    want--;
  }
  G.resInit = G.res.map(r => r.a);
  // wild animals: every herd and pack has its copies too
  G.ani = []; G.aniN = 1;
  const aFree = (x, y) => x > 2 && y > 2 && x < N - 3 && y < N - 3 && G.blk[Math.floor(y) * N + Math.floor(x)] === 0;
  const pack = (t, n, minD) => {
    for (let tr = 0; tr < 60; tr++) {
      const cx = rr(3, N - 3), cy = rr(3, N - 3), offs = []; for (let k = 0; k < n; k++) offs.push([(rnd() - 0.5) * 2.5, (rnd() - 0.5) * 2.5]);
      const all = [];
      for (let k = 0; k < np; k++) { const [x, y] = rot(k, cx, cy); if (!aFree(x, y) || startD(Math.floor(x), Math.floor(y)) < minD || (np > 1 && ownM(Math.floor(x), Math.floor(y)) < 5)) { all.length = 0; break; } const o = offs.map(([dx, dy]) => [x + dx, y + dy]); if (!o.every(([a, b]) => aFree(a, b))) { all.length = 0; break; } all.push([x, y, o]); }
      if (!all.length) continue;
      for (const [x, y, o] of all) for (const [ax, ay] of o) G.ani.push({ id: G.aniN++, t, x: ax, y: ay, hp: ANIMALS[t].hp, st: 'idle', f: rnd() * 6.28, hx: x, hy: y, wt: rnd() * 4 });
      return;
    }
  };
  for (let i = Math.max(1, per(5)); i > 0; i--) pack('deer', 3 + Math.floor(rnd() * 2), 13);
  for (let i = Math.max(1, per(2)); i > 0; i--) pack('wolf', 2, 20);
  return !miss;
}

// ---- wild animals (kept apart from the players' units) ----
// (the map maker places them now, with a copy for every player; this one is kept for anything that calls it)
function spawnAnimals(rnd) {
  G.ani = []; G.aniN = 1;
  const A = (N * N) / 4096, free = (x, y) => x > 2 && y > 2 && x < N - 3 && y < N - 3 && G.blk[Math.floor(y) * N + Math.floor(x)] === 0;
  const far = (x, y, r) => G.starts.every(s => dist(x, y, s[0], s[1]) >= r);
  const pack = (t, n, minD) => {
    for (let tries = 0; tries < 60; tries++) {
      const cx = 3 + rnd() * (N - 6), cy = 3 + rnd() * (N - 6);
      if (!free(cx, cy) || !far(cx, cy, minD)) continue;
      for (let k = 0; k < n; k++) { const x = cx + (rnd() - 0.5) * 2.5, y = cy + (rnd() - 0.5) * 2.5; if (free(x, y)) G.ani.push({ id: G.aniN++, t, x, y, hp: ANIMALS[t].hp, st: 'idle', f: rnd() * 6.28, hx: cx, hy: cy, wt: rnd() * 4 }); }
      return;
    }
  };
  for (let i = 0; i < Math.round(5 * A); i++) pack('deer', 3 + Math.floor(rnd() * 2), 13);
  for (let i = 0; i < Math.round(2 * A); i++) pack('wolf', 2, 20);
}
function aniWalk(a, tx, ty, spd, dt) {
  const dx = tx - a.x, dy = ty - a.y, d = Math.hypot(dx, dy); if (d < 0.05) return true;
  const st = Math.min(d, spd * dt), nx = a.x + dx / d * st, ny = a.y + dy / d * st;
  const ok = (x, y) => { const X = Math.floor(x), Y = Math.floor(y); if (X < 1 || Y < 1 || X >= N - 1 || Y >= N - 1) return false; const v = G.blk[Y * N + X]; return v === 0 || v === 4 || v === 5 || v === 7; };
  a.f = Math.atan2(dy, dx); a.mv = 1;
  if (ok(nx, ny)) { a.x = nx; a.y = ny; return false; }
  if (ok(nx, a.y)) { a.x = nx; return false; } if (ok(a.x, ny)) { a.y = ny; return false; }
  return true;
}
// a deer is shot or speared: it becomes 250 food lying on the ground
function killAnimal(a, by) { // any animal leaves food where it falls: a deer 250, a wolf 120
  const amt = (ANIMALS[a.t] && ANIMALS[a.t].food) || 0;
  if (amt > 0) {
    let X = Math.floor(a.x), Y = Math.floor(a.y);
    if (!(X >= 0 && Y >= 0 && X < N && Y < N && G.blk[Y * N + X] === 0)) { const sp = nearestTile(a.x, a.y, k => G.blk[k] === 0); if (sp) { X = Math.floor(sp[0]); Y = Math.floor(sp[1]); } else { a.st = 'gone'; a.hp = 0; return -1; } }
    const id = G.res.length; G.res.push({ id, t: 'meat', x: X, y: Y, a: amt, v: a.id }); G.blk[Y * N + X] = 2; G.resAt[Y * N + X] = id; G.resChanged.add(id);
    a.rid = id; a.st = 'dead'; a.x = X + 0.5; a.y = Y + 0.5; a.hp = 0; return id;
  }
  a.st = 'gone'; a.hp = 0; return -1;
}
function aniTick(dt) {
  if (!G.ani) return;
  for (const a of G.ani) {
    a.mv = 0;
    if (a.st === 'dead') { const r = G.res[a.rid]; if (!r || r.a <= 0) a.st = 'gone'; continue; }
    if (a.st === 'gone') continue;
    const D = ANIMALS[a.t];
    // units fight back: soldiers, towers and town centres strike an animal in reach; workers only one that bites them
    if (a.t === 'wolf') {
      nearUnits(a.x, a.y, 7, u => { if (u.k !== 1 || u.hp <= 0 || UT[u.t].air) return; const d = UT[u.t], r = Math.max(1.4, d.rng || 0); if (dist(u.x, u.y, a.x, a.y) > r) return; if (d.role === 'wrk' && a.tgt !== u.id) return; a.hp -= (d.atk || 2) / (d.cd || 1) * dt; if (d.role !== 'wrk' && u.st === 'idle') faceTo(u, a.x, a.y); });
      for (const b of G.ents) if (b.k === 2 && b.done && BT[b.t].atk && dist(b.x + b.s / 2, b.y + b.s / 2, a.x, a.y) < (BT[b.t].rng || 6) + b.s / 2) a.hp -= (BT[b.t].atk || 5) * 0.6 * dt;
      if (a.hp <= 0) { killAnimal(a); continue; }
    }
    if (a.t === 'deer') {
      // run from anyone close, then graze again
      let th = null; nearUnits(a.x, a.y, 4, u => { if (u.k === 1 && u.hp > 0 && dist(u.x, u.y, a.x, a.y) < 2.3) th = u; });
      for (const w of G.ani) if (w.t === 'wolf' && w.st !== 'gone' && w.st !== 'dead' && dist(w.x, w.y, a.x, a.y) < 4) th = w;
      if (th && a.st !== 'caught') { a.st = 'flee'; a.ft = 2.5; const dx = a.x - th.x, dy = a.y - th.y, d = Math.hypot(dx, dy) || 1; a.tx = a.x + dx / d * 4; a.ty = a.y + dy / d * 4; }
      if (a.st === 'flee') { a.ft -= dt; if (aniWalk(a, a.tx, a.ty, D.run * (a.hurt && G.t - a.hurt < 20 ? 0.5 : 1), dt) || a.ft <= 0) { a.st = 'idle'; a.hx = a.x; a.hy = a.y; } continue; }
    }
    if (a.t === 'wolf') {
      let t = a.tgt != null ? G.m.get(a.tgt) : null;
      if (t && (t.hp <= 0 || dist(t.x, t.y, a.x, a.y) > 9)) { t = null; a.tgt = null; }
      if (a.hp < D.hp * 0.3) { t = null; a.tgt = null; } // hurt: give up
      if (!t && (a.look = (a.look || 0) - dt) <= 0) {
        a.look = 1;
        // a worker with no soldier of its own nearby
        let best = null, bd = 6;
        nearUnits(a.x, a.y, 6, u => {
          if (u.k !== 1 || u.hp <= 0 || UT[u.t].role !== 'wrk' || UT[u.t].naval) return;
          const d = dist(u.x, u.y, a.x, a.y); if (d >= bd) return;
          let guarded = false; nearUnits(u.x, u.y, 6, s => { if (!guarded && s.k === 1 && allied(s.o, u.o) && UT[s.t].role !== 'wrk' && !UT[s.t].naval && dist(s.x, s.y, u.x, u.y) < 6) guarded = true; });
          if (!guarded && !G.ents.some(b => b.k === 2 && b.done && BT[b.t].atk && allied(b.o, u.o) && dist(b.x + b.s / 2, b.y + b.s / 2, u.x, u.y) < (BT[b.t].rng || 6))) { best = u; bd = d; }
        });
        if (best) { a.tgt = best.id; t = best; }
      }
      if (t) {
        a.st = 'hunt';
        // the victim's side: idle soldiers close by come and go after the wolf
        if ((a.call = (a.call || 0) - dt) <= 0) { a.call = 1; nearUnits(a.x, a.y, 8, s => { if (s.k === 1 && s.hp > 0 && allied(s.o, t.o) && UT[s.t].role !== 'wrk' && UT[s.t].role !== 'spy' && !UT[s.t].naval && !UT[s.t].air && UT[s.t].atk > 0 && (s.st === 'idle' || s.st === 'move' && s.amove) && dist(s.x, s.y, a.x, a.y) < 8) { s.st = 'hunt'; s.aid = a.id; s.path = null; s.repath = 0; } }); }
        if (dist(t.x, t.y, a.x, a.y) > 0.6) aniWalk(a, t.x, t.y, D.run, dt);
        else { a.f = Math.atan2(t.y - a.y, t.x - a.x); a.bt = (a.bt || 0) - dt; if (a.bt <= 0) { a.bt = 1; damage(null, t, D.bite, 'wolf'); if (t.o === R_PID() && typeof UI !== 'undefined' && UI.onWolf) UI.onWolf(t); } }
        continue;
      }
    }
    // wander around home, rest now and then
    a.st = 'idle';
    if ((a.wt -= dt) > 0) continue;
    if (a.tx == null || aniWalk(a, a.tx, a.ty, D.spd, dt)) {
      a.wt = 1 + Math.random() * 4; const r = a.t === 'wolf' ? 6 : 4;
      a.tx = clamp(a.hx + (Math.random() - 0.5) * r * 2, 2, N - 3); a.ty = clamp(a.hy + (Math.random() - 0.5) * r * 2, 2, N - 3);
    }
  }
  if (G.ani.length > 40 && G.ani.some(a => a.st === 'gone')) G.ani = G.ani.filter(a => a.st !== 'gone');
}
function R_PID() { return typeof R !== 'undefined' ? R.pid : -1; }
// ---- entities ----
function addUnit(t, o, x, y) {
  const d = UT[t];
  const u = { id: G.nid++, k: 1, t, o, x, y, hp: d.hp, st: 'idle', path: null, cd: 0, f: 1, anim: 0, scan: Math.random() * 0.5, carry: null, carryA: 0 };
  G.ents.push(u); G.m.set(u.id, u);
  return u;
}
function addBuilding(t, o, x, y, done) {
  const d = BT[t];
  const b = { id: G.nid++, k: 2, t, o, x, y, s: d.s, born: G.t, hp: done ? d.hp : 1, done: !!done, prog: done ? 1 : 0, q: [], qt: 0, gar: [], tk: 0, cd: 0, rx: null, ry: null, scan: 0 };
  G.ents.push(b); G.m.set(b.id, b);
  if (t === 'wonder' && !done && typeof UI !== 'undefined' && UI.onWonderStart) UI.onWonderStart(o);
  if (d.bridge) { b.tiles = bridgeTiles(t, x, y); b.bw = t === 'bridge' ? b.tiles.length : 1; b.bh = t === 'bridge' ? 1 : b.tiles.length; if (done) bridgeOpen(b); return b; }
  setBlock(b, 3);
  if (t === 'farm') makePlots(b);
  return b;
}
// a farm is a barn with up to 8 fields of 2x2 tiles around it: barn and fields make one 6x6 square
function makePlots(b) {
  b.plots = []; b.ps = 2;
  for (const [dx, dy] of [[-2, -2], [0, -2], [2, -2], [2, 0], [2, 2], [0, 2], [-2, 2], [-2, 0]]) {
    const x = b.x + dx, y = b.y + dy;
    let ok = x >= 1 && y >= 1 && x + 2 <= N - 1 && y + 2 <= N - 1;
    for (let j = 0; ok && j < 2; j++) for (let i = 0; i < 2; i++) if (G.blk[(y + j) * N + x + i] !== 0) { ok = false; break; }
    if (!ok) continue;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) G.blk[(y + j) * N + x + i] = 4;
    b.plots.push([x, y]);
  }
}
const PLOT_OFF = [[-2, -2], [0, -2], [2, -2], [2, 0], [2, 2], [0, 2], [-2, 2], [-2, 0]];
function plotMask(b) { let m = 0; for (const [x, y] of b.plots || []) { const k = PLOT_OFF.findIndex(([dx, dy]) => b.x + dx === x && b.y + dy === y); if (k >= 0) m |= 1 << k; } return m; }
function setPlotMask(b, m) { clearPlots(b); b.plots = []; b.ps = 2; PLOT_OFF.forEach(([dx, dy], k) => { if (m & (1 << k)) { const x = b.x + dx, y = b.y + dy; b.plots.push([x, y]); for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if (G.blk[(y + j) * N + x + i] === 0) G.blk[(y + j) * N + x + i] = 4; } }); }
function plotSize(b) { return b.ps || 1; }
function plotTiles(b, cb) { const s = plotSize(b); (b.plots || []).forEach(([x, y], i) => { for (let j = 0; j < s; j++) for (let k = 0; k < s; k++) cb(x + k, y + j, i); }); }
function inPlot(b, x, y) { const s = plotSize(b), tx = Math.floor(x), ty = Math.floor(y); return (b.plots || []).findIndex(([px, py]) => tx >= px && tx < px + s && ty >= py && ty < py + s); }
function clearPlots(b) { plotTiles(b, (x, y) => { if (G.blk[y * N + x] === 4) G.blk[y * N + x] = 0; }); }
function freePlot(b, u) {
  if (!b.plots) return -1;
  const used = new Set(G.ents.filter(w => w.k === 1 && w !== u && w.fid === b.id && w.st === 'gather').map(w => w.plot));
  for (let i = 0; i < b.plots.length; i++) if (!used.has(i)) return i;
  return -1;
}
function farmers(f) { return G.ents.filter(w => w.k === 1 && w.o === f.o && UT[w.t].role === 'wrk' && (w.fid === f.id || (w.act === 'farm' && inPlot(f, w.x, w.y) >= 0))).length; }
const GAR_MULT = [1, 1.25, 1.5, 2];
function farmMult(b) { const n = b.gar ? b.gar.length : 0; return GAR_MULT[n >= 50 ? 3 : n >= 15 ? 2 : n >= 5 ? 1 : 0]; }
function setBlock(b, v) {
  if (b.tiles) { if (v === 0) bridgeClose(b); return; }
  if (b.t === 'gate' && v === 0 && G.gateO) delete G.gateO[b.y * N + b.x];
  for (let y = b.y; y < b.y + b.s; y++) for (let x = b.x; x < b.x + b.s; x++) G.blk[y * N + x] = v;
}
// a bridge runs straight across water from one bank to the other: 'bridge' along x, 'bridgeV' along y
// bridges reach up to 40 tiles; past 10 tiles the price and the building time grow with the length
const BRIDGE_MAX = 40;
function bridgeCost(n) { const k = Math.max(1, n / 10); return { wood: Math.round(100 * k / 5) * 5, stone: Math.round(60 * k / 5) * 5 }; }
function bridgeSpot(t, x, y) { if (bridgeOK(t, x, y)) return { t, x, y, n: bridgeTiles(t, x, y).length }; return bridgeAt(x, y); }
function bridgeTiles(t, x, y) {
  const dx = t === 'bridge' ? 1 : 0, dy = 1 - dx, out = [];
  for (let i = 0; i < BRIDGE_MAX + 2; i++) { const tx = x + dx * i, ty = y + dy * i; if (tx >= N || ty >= N || G.ter[ty * N + tx] !== 4) break; out.push([tx, ty]); }
  return out;
}
function bridgeOK(t, x, y) {
  if (x < 1 || y < 1 || x >= N - 1 || y >= N - 1 || G.ter[y * N + x] !== 4) return false;
  const dx = t === 'bridge' ? 1 : 0, dy = 1 - dx;
  if (G.ter[(y - dy) * N + x - dx] === 4) return false; // must start at a bank
  const ts = bridgeTiles(t, x, y); if (ts.length < 1 || ts.length > BRIDGE_MAX) return false;
  for (const [tx, ty] of ts) if (G.blk[ty * N + tx] !== 1) return false;
  const [ex, ey] = ts[ts.length - 1], fx = ex + dx, fy = ey + dy;
  return landFree(x - dx, y - dy) && landFree(fx, fy);
}
// best bridge through a tapped water tile: the shorter of the two directions, starting at its bank
function bridgeAt(x, y) {
  let best = null;
  for (const t of ['bridge', 'bridgeV']) {
    const dx = t === 'bridge' ? 1 : 0, dy = 1 - dx; let sx = x, sy = y;
    while (sx - dx >= 0 && sy - dy >= 0 && G.ter[(sy - dy) * N + sx - dx] === 4) { sx -= dx; sy -= dy; }
    if (!bridgeOK(t, sx, sy)) continue;
    const n = bridgeTiles(t, sx, sy).length; if (!best || n < best.n) best = { t, x: sx, y: sy, n };
  }
  return best;
}
function bridgeOpen(b) { for (const [x, y] of b.tiles) G.blk[y * N + x] = 5; }
function bridgeClose(b) {
  for (const [x, y] of b.tiles) if (G.blk[y * N + x] === 5) G.blk[y * N + x] = 1;
  // anyone on the bridge falls into the water
  for (const u of G.ents.slice()) if (u.k === 1 && !UT[u.t].naval && b.tiles.some(([x, y]) => Math.floor(u.x) === x && Math.floor(u.y) === y)) { if (typeof FX !== 'undefined' && FX.splash) FX.splash(u.x, u.y); kill(u, null); }
}
function coastal(x, y, s) { let n = 0; for (let j = y - 1; j <= y + s; j++) for (let i = x - 1; i <= x + s; i++) if ((i < x || i >= x + s || j < y || j >= y + s) && isWater(i, j)) n++; return n >= 2; }
function maxHp(e) { if (e.k !== 1) return BT[e.t].hp; const d = UT[e.t]; return UPG[d.role] && G && G.players[e.o] ? Math.round(d.hp * upMul(G.players[e.o], d.role)) : d.hp; }
let NAV = false; // true while a ship is being moved or routed
let PO = -9;      // owner of the unit being moved: its own gates open for it
let AIR = false;  // true while an aircraft is being moved: it flies over everything
function isFree(x, y) { if (x < 0 || y < 0 || x >= N || y >= N) return false; return passI(y * N + x); }
function passI(i) { if (AIR) return true; const v = G.blk[i]; if (v === 7) return !NAV; if (v === 6) return !NAV && G.gateO && G.gateO[i] >= 0 && allied(G.gateO[i], PO); return NAV ? v === 1 || v === 5 : v === 0 || v === 4 || v === 5; }
function gateOpen(b) { G.gateO = G.gateO || {}; const i = b.y * N + b.x; G.blk[i] = 6; G.gateO[i] = b.lk ? -2 : b.o; }
// the piece and its neighbours of the same kind along the wall's line, one on each side (a gate is up to 3 pieces wide)
function pieceAt(x, y, t, o) { for (const e of G.ents) if (e.k === 2 && e.t === t && e.o === o && e.x === x && e.y === y) return e; return null; }
function gateDir(b, t) { const n = (dx, dy) => !!(pieceAt(b.x + dx, b.y + dy, t, b.o) || pieceAt(b.x + dx, b.y + dy, t === 'gate' ? 'wall' : 'gate', b.o)); return (n(1, 0) || n(-1, 0)) >= (n(0, 1) || n(0, -1)) ? [1, 0] : [0, 1]; }
function gateGroup(b, t) {
  const [dx, dy] = gateDir(b, t);
  if (t === 'gate') { // the whole gate the piece belongs to
    let s0 = b; for (let k = 0; k < 2; k++) { const g = pieceAt(s0.x - dx, s0.y - dy, t, b.o); if (!g) break; s0 = g; }
    const out = [s0]; for (let k = 0; k < 2; k++) { const g = pieceAt(out[out.length - 1].x + dx, out[out.length - 1].y + dy, t, b.o); if (!g) break; out.push(g); }
    return out.includes(b) ? out : [b];
  }
  const out = [b];
  for (const k of [-1, 1]) { const g = pieceAt(b.x + dx * k, b.y + dy * k, t, b.o); if (g) out.push(g); }
  return out;
}
function isWater(x, y) { return x >= 0 && y >= 0 && x < N && y < N && G.blk[y * N + x] === 1; }
function landFree(x, y) { const o = NAV; NAV = false; const r = isFree(x, y); NAV = o; return r; }
function canPlace(t, x, y, strict) {
  if (BT[t].bridge) return t === 'bridge' || t === 'bridgeV' ? (bridgeOK(t, x, y) || !!bridgeAt(x, y)) : false;
  const s = BT[t].s;
  if (BT[t].dock && !coastal(x, y, s)) return false;
  // walls and gates may stand on the map's last row, so a wall can close off the way along the edge
  if (x < 0 || y < 0 || x + s > N || y + s > N) return false; // every building may stand right at the map's edge
  for (let j = y; j < y + s; j++) for (let i = x; i < x + s; i++) if (G.blk[j * N + i] !== 0) return false;
  if (strict) {
    for (let j = y - 1; j <= y + s; j++) for (let i = x - 1; i <= x + s; i++) if (i >= 0 && j >= 0 && i < N && j < N && G.blk[j * N + i] === 3) return false;
  }
  // units standing there?
  for (const e of G.ents) if (e.k === 1 && e.x > x - 0.2 && e.x < x + s + 0.2 && e.y > y - 0.2 && e.y < y + s + 0.2 && e.o !== -1) {
    // owners' units will be pushed out; enemy units block
    if (strict) return false;
  }
  return true;
}
function freeSpotNear(cx, cy, minR) {
  for (let r = Math.floor(minR); r < 12; r++) {
    const cand = [];
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (!isFree(x, y)) continue;
      const d = dist(x + 0.5, y + 0.5, cx, cy);
      if (d >= minR - 0.5 && d < r + 1) cand.push([x + 0.5, y + 0.5, d]);
    }
    if (cand.length) {
      // prefer least crowded
      cand.sort((a, b) => crowd(a[0], a[1]) - crowd(b[0], b[1]) || a[2] - b[2]);
      const c = cand[0];
      return [c[0] + (Math.random() - 0.5) * 0.3, c[1] + (Math.random() - 0.5) * 0.3];
    }
  }
  return [cx, cy];
}
function crowd(x, y) { let n = 0; for (const e of G.ents) if (e.k === 1 && Math.abs(e.x - x) < 0.6 && Math.abs(e.y - y) < 0.6) n++; return n; }

function updatePop() {
  for (const p of G.players) { p.pop = 0; p.cap = 0; p.hasTc = false; }
  for (const e of G.ents) {
    const p = G.players[e.o]; if (!p) continue;
    if (e.k === 1) { p.pop += UT[e.t].pop; if (e.cargo) for (const c2 of e.cargo) p.pop += UT[c2.t].pop; }
    else if (e.done) { p.cap += (BT[e.t].pop || 0) + (e.resid ? 10 : 0); if (e.t === 'tc') p.hasTc = true; } // residents of a grown main house add room for 10
    if (e.k === 2 && e.t === 'tc' && e.gar && e.gar.length) p.pop += e.gar.length; // sheltering in the town center still counts; storehouse and farm residents do not
    else if (e.t === 'tc') p.hasTc = true;
  }
  for (const p of G.players) p.cap = Math.min(G.popMax || 200, p.cap);
}

// ---- pathfinding (A*, 8 directions) ----
const PF = { g: new Float32Array(N * N), came: new Int32Array(N * N), stamp: new Uint32Array(N * N), cl: new Uint32Array(N * N), gen: 0, heap: [] };
// the map's size changes from game to game: the path finder's buffers follow it
function setMapSize(n) { N = n; if (PF.g.length !== N * N) { PF.g = new Float32Array(N * N); PF.came = new Int32Array(N * N); PF.stamp = new Uint32Array(N * N); PF.cl = new Uint32Array(N * N); PF.gen = 0; } }
function heapPush(h, n, f) { h.push([f, n]); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }
function heapPop(h) {
  const top = h[0], last = h.pop();
  if (h.length) { h[0] = last; let i = 0; for (; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break;[h[m], h[i]] = [h[i], h[m]]; i = m; } }
  return top;
}
// goal: {x,y} (tile) or rect {x,y,w,h,adj:1}
// a search that can't reach its goal is remembered for a few seconds, and each game tick has a budget,
// so units that can't get somewhere (an iced-in harbour, a soldier boxed in at the shore) never slow the game
const PFX = { fail: new Map(), spent: 0, t: -1 };
function findPath(sx, sy, goal) {
  let s0x = Math.floor(sx), s0y = Math.floor(sy);
  s0x = clamp(s0x, 0, N - 1); s0y = clamp(s0y, 0, N - 1);
  const now = G ? G.t : 0; if (PFX.t !== now) { PFX.t = now; PFX.spent = 0; }
  const fk = (NAV ? 'n' : AIR ? 'a' : 'l') + PO + ':' + (s0y * N + s0x) + '>' + (goal.w ? goal.x + ',' + goal.y + ',' + goal.w + ',' + goal.h : goal.x + ',' + goal.y);
  const fc = PFX.fail.get(fk);
  if (fc && now - fc.t < 4) return fc.p.map(q => q.slice());
  if (PFX.fail.size > 400) { for (const [k, v] of PFX.fail) if (now - v.t >= 4) PFX.fail.delete(k); if (PFX.fail.size > 400) PFX.fail.clear(); }
  const cap = PFX.spent > 40000 ? 400 : 5000; // over budget this tick: only a short look
  const gen = ++PF.gen, h = PF.heap; h.length = 0;
  const rect = goal.w ? goal : null;
  const gx = rect ? goal.x + goal.w / 2 - 0.5 : goal.x, gy = rect ? goal.y + goal.h / 2 - 0.5 : goal.y;
  const isGoal = (x, y) => rect
    ? (x >= rect.x - 1 && x <= rect.x + rect.w && y >= rect.y - 1 && y <= rect.y + rect.h && !(x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h))
    : (x === goal.x && y === goal.y);
  const hfn = (x, y) => { const dx = Math.abs(x - gx), dy = Math.abs(y - gy); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
  const si = s0y * N + s0x;
  PF.g[si] = 0; PF.stamp[si] = gen; PF.came[si] = -1;
  heapPush(h, si, hfn(s0x, s0y));
  let best = si, bestH = hfn(s0x, s0y), found = -1, exp = 0;
  while (h.length && exp < cap) {
    const [, cur] = heapPop(h);
    if (PF.cl[cur] === gen) continue;
    PF.cl[cur] = gen; exp++;
    const cx = cur % N, cy = (cur / N) | 0;
    if (isGoal(cx, cy) && (passI(cur) || cur === si)) { found = cur; break; }
    const hc = hfn(cx, cy); if (hc < bestH) { bestH = hc; best = cur; }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const ni = ny * N + nx;
      if (!passI(ni)) continue;
      if (dx && dy && (!passI(cy * N + nx) || !passI(ny * N + cx))) continue;
      const ng = PF.g[cur] + (dx && dy ? 1.414 : 1);
      if (PF.stamp[ni] === gen && ng >= PF.g[ni]) continue;
      PF.stamp[ni] = gen; PF.g[ni] = ng; PF.came[ni] = cur;
      heapPush(h, ni, ng + hfn(nx, ny));
    }
  }
  PFX.spent += exp;
  let end = found >= 0 ? found : best;
  const pts = [];
  while (end !== -1 && end !== si) { pts.push([end % N + 0.5, ((end / N) | 0) + 0.5]); end = PF.came[end]; }
  pts.reverse();
  const res = smoothPath(sx, sy, pts);
  if (found < 0 && res) PFX.fail.set(fk, { t: now, p: res.map(q => q.slice()) });
  return res;
}
function losClear(ax, ay, bx, by) {
  const d = dist(ax, ay, bx, by), steps = Math.ceil(d * 3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
    // check with small radius
    for (const o of [[0.25, 0.25], [-0.25, 0.25], [0.25, -0.25], [-0.25, -0.25]]) {
      const tx = Math.floor(x + o[0]), ty = Math.floor(y + o[1]);
      if (tx < 0 || ty < 0 || tx >= N || ty >= N || !passI(ty * N + tx)) return false;
    }
  }
  return true;
}
function smoothPath(sx, sy, pts) {
  if (pts.length < 2) return pts;
  const out = []; let ax = sx, ay = sy, i = 0;
  while (i < pts.length) {
    let j = Math.min(pts.length - 1, i + 8);
    while (j > i && !losClear(ax, ay, pts[j][0], pts[j][1])) j--;
    out.push(pts[j]); ax = pts[j][0]; ay = pts[j][1]; i = j + 1;
  }
  return out;
}

// ---- commands (validated; pid = issuing player) ----
// tiles of a wall line, stepping one axis at a time so there are no diagonal gaps (at most 24 tiles)
function wallLine(x0, y0, x1, y1) {
  let x = Math.round(x0), y = Math.round(y0); const ex = Math.round(x1), ey = Math.round(y1), out = [[x, y]];
  while ((x !== ex || y !== ey) && out.length < 24) {
    const tx = ex - x, ty = ey - y;
    if (Math.abs(tx) * Math.abs(ey - Math.round(y0)) >= Math.abs(ty) * Math.abs(ex - Math.round(x0)) && tx) x += Math.sign(tx); else y += Math.sign(ty);
    out.push([x, y]);
  }
  return out;
}
function own(pid, ids, filter) {
  if (!Array.isArray(ids)) return [];
  const out = [];
  for (const id of ids.slice(0, 250)) { const e = G.m.get(id); if (e && e.o === pid && e.hp > 0 && (!filter || filter(e))) out.push(e); }
  return out;
}
function exec(pid, c) {
  if (!c || typeof c !== 'object' || !G || !G.players[pid] || !G.players[pid].alive) return;
  const p = G.players[pid];
  const num = v => typeof v === 'number' && isFinite(v);
  if (c.a !== 'bd' && Array.isArray(c.u)) for (const id of c.u) { const u = G.m.get(id); if (u && u.o === pid && u.k === 1) { u.bq = null; if (c.a !== 'sn') { u.ex = false; u.pat = null; u.guard = null; } } }
  switch (c.a) {
    case 'mv': {
      if (!num(c.x) || !num(c.y)) return;
      const us = own(pid, c.u, e => e.k === 1);
      groupMove(us, clamp(c.x, 0.3, N - 0.3), clamp(c.y, 0.3, N - 0.3), !!c.am, clamp(c.fm | 0, 0, 8));
      break;
    }
    case 'ex': { for (const u of own(pid, c.u, e => e.k === 1 && UT[e.t].role !== 'wrk')) exploreNext(u); break; }
    case 'gd': case 'pt': {
      if (!num(c.x) || !num(c.y)) return;
      const us = own(pid, c.u, e => e.k === 1 && UT[e.t].role !== 'wrk'); if (!us.length) return;
      const x = clamp(c.x, 0.5, N - 0.5), y = clamp(c.y, 0.5, N - 0.5);
      const cx = us.reduce((s, u) => s + u.x, 0) / us.length, cy = us.reduce((s, u) => s + u.y, 0) / us.length;
      groupMove(us, x, y, true, clamp(c.fm | 0, 0, 8));
      for (const u of us) {
        if (c.a === 'gd') u.guard = [u.dx, u.dy];
        else { u.pat = [[u.x + (cx - u.x) * 0 , u.y], [u.dx, u.dy]]; u.pat[0] = [u.x, u.y]; u.pi = 1; }
      }
      break;
    }
    case 'bt': { // tower / town center focus fire
      const t = G.m.get(c.t); if (!t || allied(t.o, pid)) return;
      for (const b of own(pid, c.u, e => e.k === 2 && BT[e.t].atk)) b.ftgt = t.id;
      break;
    }
    case 'sn': { for (const u of own(pid, c.u, e => e.k === 1)) u.hold = !!c.v; break; }
    case 'burn': {
      const b = G.m.get(c.b); if (!b || b.k !== 2 || b.t !== 'store' || !b.done || allied(b.o, pid) || b.o < 0) return;
      for (const u of own(pid, c.u, e => e.k === 1 && UT[e.t].role === 'spy')) { u.st = 'burn'; u.tgt = b.id; u.bT = 0; u.path = null; u.repath = 0; u.ex = null; u.pat = null; }
      break;
    }
    case 'at': {
      const t = G.m.get(c.t); if (!t || allied(t.o, pid) || spyHidden(t, pid)) return;
      for (const u of own(pid, c.u, e => e.k === 1 && UT[e.t].role !== 'spy')) { (setAttack(u, t), u.manual = true); u.amove = false; }
      break;
    }
    case 'ga': {
      const r = G.res[c.r]; if (!r || r.a <= 0) return;
      for (const u of own(pid, c.u, e => e.k === 1)) {
        const ro = UT[u.t].role;
        if (RT[r.t].water ? ro === 'fsh' : ro === 'wrk') startGather(u, r.id, null);
        else if (ro !== 'fsh') groupMove([u], r.x + 0.5, r.y + 0.5, false);
      }
      break;
    }
    case 'gf': {
      const b = G.m.get(c.b); if (!b || b.o !== pid || b.t !== 'farm') return;
      const ws = own(pid, c.u, e => e.k === 1 && UT[e.t].role === 'wrk');
      if (!b.done) { for (const u of ws) startBuild(u, b); return; }
      for (const u of ws) {
        const pi = freePlot(b, u);
        if (pi >= 0) { startGather(u, null, b.id); u.plot = pi; }
        else { const r = nearestRes(b.x + 1, b.y + 1, 'berry', 10, pid) || nearestRes(b.x + 1, b.y + 1, null, 10, pid); if (r) startGather(u, r.id, null); } // fields full: work nearby, never move in
      }
      break;
    }
    case 'wk': { // work near a storehouse or town center: drop off, then gather the closest resource of the same kind
      const b = G.m.get(c.b); if (!b || b.o !== pid || b.k !== 2 || !b.done) return;
      for (const u of own(pid, c.u, e => e.k === 1 && UT[e.t].role === 'wrk')) {
        const want = u.carry || u.lastRes && RT[u.lastRes] && RT[u.lastRes].r || null;
        const r = (want && nearestResOf(b, want, pid)) || nearestRes(b.x + b.s / 2, b.y + b.s / 2, null, 10, pid);
        if (r) startGather(u, r.id, null); else moveTo(u, b.x + b.s + 0.5, b.y + b.s + 0.5, false);
      }
      break;
    }
    case 'bo': { // land units go aboard a transport ship
      const sh = G.m.get(c.b); if (!sh || sh.o !== pid || sh.k !== 1 || !UT[sh.t].cargo) return;
      for (const u of own(pid, c.u, e => e.k === 1 && !UT[e.t].naval && !UT[e.t].air)) { u.st = 'board'; u.bid = sh.id; u.path = null; u.repath = 0; u.bt = 0; }
      break;
    }
    case 'ul': { // everyone aboard goes ashore next to the ship
      for (const sh of own(pid, c.u, e => e.k === 1 && UT[e.t].cargo && e.cargo && e.cargo.length)) unload(sh);
      break;
    }
    case 'cl': { // a prophet calls down a storm on a place
      if (!num(c.x) || !num(c.y)) return;
      for (const u of own(pid, c.u, e => e.k === 1 && UT[e.t].power && !(e.pw > G.t))) { u.st = 'cast'; u.cx = clamp(c.x, 0, N); u.cy = clamp(c.y, 0, N); u.path = null; u.cvT = 0; break; }
      break;
    }
    case 'cv': { // priests try to win an enemy unit over
      const t = G.m.get(c.t); if (!t || allied(t.o, pid) || t.k !== 1 || UT[t.t].hero) return;
      for (const u of own(pid, c.u, e => e.k === 1 && UT[e.t].heal)) { u.st = 'convert'; u.tgt = t.id; u.path = null; u.cvT = 0; }
      break;
    }
    case 'hl': {
      const t = G.m.get(c.t); if (!t || t.o !== pid || t.k !== 1) return;
      for (const u of own(pid, c.u, e => e.k === 1 && UT[e.t].heal)) { u.st = 'heal'; u.tgt = t.id; u.path = null; }
      break;
    }
    case 'tg': case 'tw': { // three wall pieces in a row become a gate, or a gate plain wall again
      const b = G.m.get(c.b); if (!b || b.o !== pid || b.k !== 2 || b.t !== (c.a === 'tg' ? 'wall' : 'gate')) return;
      const grp = gateGroup(b, c.a === 'tg' ? 'wall' : 'gate');
      for (const g of grp) {
        if (c.a === 'tg' && !pay(p, BT.gate.cost, 'build')) break;
        const f = g.hp / BT[g.t].hp;
        if (c.a === 'tw' && g.done) { if (G.gateO) delete G.gateO[g.y * N + g.x]; setBlock(g, 3); pushOut(g); }
        g.t = c.a === 'tg' ? 'gate' : 'wall'; g.hp = Math.max(1, Math.round(f * BT[g.t].hp)); g.lk = false;
        if (c.a === 'tg' && g.done) gateOpen(g);
      }
      break;
    }
    case 'gl': { // lock or unlock a gate: locked, it opens for nobody
      const b = G.m.get(c.b); if (!b || b.o !== pid || b.t !== 'gate') return;
      const lk = !b.lk;
      for (const g of gateGroup(b, 'gate')) { g.lk = lk; if (g.done) gateOpen(g); }
      break;
    }
    case 'bw': { // a line of wall from one tap to another
      if (!num(c.x0) || !num(c.y0) || !num(c.x1) || !num(c.y1)) return;
      const ws = own(pid, c.u, e => e.k === 1 && UT[e.t].role === 'wrk'); if (!ws.length) return;
      const made = [];
      for (const [x, y] of wallLine(c.x0, c.y0, c.x1, c.y1)) if (canPlace('wall', x, y, false) && pay(p, BT.wall.cost, 'build')) { const wb = addBuilding('wall', pid, x, y, false); wb.pn = G.pn = (G.pn || 0) + 1; made.push(wb); }
      if (!made.length) return;
      for (const u of ws) { const cur = u.st === 'build' && G.m.get(u.bid); u.bq = (cur && !cur.done ? (u.bq || []) : []).concat(made.map(b => b.id)); if (!(cur && !cur.done)) nextQueued(u); }
      break;
    }
    case 'bd': {
      const d = BT[c.t]; if (!d || !d.cost || !num(c.x) || !num(c.y)) return;
      const ws = own(pid, c.u, e => e.k === 1 && UT[e.t].role === 'wrk');
      if (!ws.length || (d.ep || 0) > p.e || (d.after && !hasBuilt(pid, d.after))) return;
      if (c.t === 'tower' && towerFull(pid)) return;
      let x = Math.round(c.x), y = Math.round(c.y), bt = c.t;
      let bn = 0;
      if (d.bridge) { const bb = bridgeSpot(bt, x, y); if (!bb) return; bt = bb.t; x = bb.x; y = bb.y; bn = bb.n; }
      else if (!canPlace(c.t, x, y, false)) return;
      if (!pay(p, d.bridge ? bridgeCost(bn) : d.cost, 'build')) return;
      const b = addBuilding(bt, pid, x, y, false);
      if (d.bridge && bn > 10) b.btime = d.time * bn / 10;
      b.pn = G.pn = (G.pn || 0) + 1; // the order it was placed in: workers take placed buildings in this order
      if (!d.bridge) pushOut(b);
      for (const u of ws) {
        const cur = u.st === 'build' && G.m.get(u.bid);
        if ((cur && !cur.done) || (u.bq && u.bq.length)) (u.bq = u.bq || []).push(b.id); // finish the current job first
        else { u.bq = null; startBuild(u, b); }
      }
      break;
    }
    case 'hb': {
      const b = G.m.get(c.b); if (!b || b.o !== pid) return;
      const ws = own(pid, c.u, e => e.k === 1 && UT[e.t].role === 'wrk');
      for (const u of ws) {
        if (!b.done || b.hp < BT[b.t].hp) startBuild(u, b);
        else if (b.t === 'farm') startGather(u, null, b.id);
        else if (BT[b.t].drop && u.carryA > 0) { u.st = 'gather'; u.ph = 'ret'; u.drop = b.id; u.path = null; }
        else groupMove([u], b.x + b.s / 2, b.y + b.s + 0.5, false);
      }
      break;
    }
    case 'tr': {
      const b = G.m.get(c.b); if (!b || b.o !== pid || !b.done) return;
      const d = BT[b.t];
      const canTrain = (d.train && d.train.includes(c.t)) || (b.t === 'store' && c.t === 'wrk' && b.gar && b.gar.length >= 5);
      if (!canTrain) return;
      const key = c.t === 'wrk' ? 'wrk' + p.e : bestUnit(c.t, p.e);
      if (c.t === 'hro' && (G.ents.some(e => e.k === 1 && e.o === pid && UT[e.t].hero) || G.ents.some(e => e.k === 2 && e.o === pid && e.q.some(k => k.startsWith('hro'))))) return;
      if (!key || b.q.length >= 6) return;
      if (c.t === 'spy' && spyCount(pid) >= 2) return; // two spies at a time
      if (!pay(p, UT[key].cost, UT[key].role === 'wrk' || UT[key].role === 'fsh' ? 'eco' : 'army')) return;
      b.q.push(key); if (b.q.length === 1) b.qt = UT[key].time;
      break;
    }
    case 'cq': {
      const b = G.m.get(c.b); if (!b || b.o !== pid || !num(c.i)) return;
      const k = b.q[c.i]; if (!k) return;
      b.q.splice(c.i, 1); refund(p, UT[k].cost, UT[k].role === 'wrk' || UT[k].role === 'fsh' ? 'eco' : 'army');
      if (c.i === 0 && b.q.length) b.qt = UT[b.q[0]].time;
      break;
    }
    case 'adv': {
      if (p.adv >= 0 || p.e >= G.emax) return;
      if (!G.ents.some(e => e.o === pid && e.t === 'tc' && e.done)) return;
      if (!pay(p, EPOCHS[p.e + 1].cost, 'epoch')) return;
      p.adv = EPOCHS[p.e + 1].time * (p.ppl === 5 ? 0.7 : 1);
      break;
    }
    case 'gar': {
      const ws = own(pid, c.u, e => e.k === 1 && UT[e.t].role === 'wrk');
      let b = c.b != null ? G.m.get(c.b) : null;
      if (b && (b.o !== pid || (b.t !== 'store' && b.t !== 'farm' && b.t !== 'tc') || !b.done)) return;
      for (const u of ws) {
        let t = b;
        if (!t) { let bd = 1e9; for (const s2 of G.ents) if (s2.k === 2 && s2.o === pid && s2.t === 'store' && s2.done) { const d = edgeDist(u.x, u.y, s2); if (d < bd) { bd = d; t = s2; } } }
        if (t) { u.st = 'garrison'; u.bid = t.id; u.path = null; u.repath = 0; }
      }
      break;
    }
    case 'rs': {
      const b = G.m.get(c.b); const T = TECH[c.k];
      if (!T || !b || b.o !== pid || b.t !== (T.at || 'tc') || !b.done || b.rsT > 0) return;
      const l = p.tech[c.k] || 0; if (l >= techMax(p, c.k)) return;
      if (!pay(p, T.cost(l), 'tech')) return;
      b.rsT = T.time * (p.ppl === 5 ? 0.7 : 1); b.rsK = c.k; b.rsD = b.rsT;
      break;
    }
    case 'hunt': {
      const a = (G.ani || []).find(z => z.id === c.d); if (!a || a.st === 'gone') return;
      for (const u of own(pid, c.u, e => e.k === 1 && !UT[e.t].naval && !UT[e.t].air)) {
        if (a.st === 'dead') { if (UT[u.t].role === 'wrk') startGather(u, a.rid, null); continue; }
        u.st = 'hunt'; u.aid = a.id; u.path = null; u.repath = 0; u.tgt = null;
      }
      break;
    }
    case 'gin': { // settle up to 5 nearby idle workers into a farm or storehouse
      const b = G.m.get(c.b); if (!b || b.o !== pid || (b.t !== 'store' && b.t !== 'farm') || !b.done) return;
      const room = 50 - (b.gar ? b.gar.length : 0) - G.ents.filter(u => u.k === 1 && u.st === 'garrison' && u.bid === b.id).length; if (room <= 0) return;
      const cx = b.x + b.s / 2, cy = b.y + b.s / 2;
      const ws = G.ents.filter(u => u.k === 1 && u.o === pid && UT[u.t].role === 'wrk' && u.st === 'idle' && dist(u.x, u.y, cx, cy) < 20).sort((a, z) => dist(a.x, a.y, cx, cy) - dist(z.x, z.y, cx, cy)).slice(0, Math.min(5, room));
      for (const u of ws) { u.bq = null; u.st = 'garrison'; u.bid = b.id; u.path = null; u.repath = 0; }
      break;
    }
    case 'sow': { // plough and sow the farm's empty field squares again, 10 wood each
      const b = G.m.get(c.b); if (!b || b.o !== pid || b.t !== 'farm' || !b.done) return;
      b.plots = b.plots || []; b.ps = b.ps || 2;
      for (const [dx, dy] of [[-2, -2], [0, -2], [2, -2], [2, 0], [2, 2], [0, 2], [-2, 2], [-2, 0]]) {
        const x = b.x + dx, y = b.y + dy;
        if (b.plots.some(([px, py]) => px === x && py === y)) continue;
        let ok = x >= 1 && y >= 1 && x + 2 <= N - 1 && y + 2 <= N - 1;
        for (let j = 0; ok && j < 2; j++) for (let i = 0; i < 2; i++) if (G.blk[(y + j) * N + x + i] !== 0) { ok = false; break; }
        if (ok) for (const e of G.ents) if (e.k === 1 && e.x > x - 0.1 && e.x < x + 2.1 && e.y > y - 0.1 && e.y < y + 2.1 && e.o !== pid) { ok = false; break; }
        if (!ok || !pay(p, { wood: 10 }, 'build')) continue;
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) G.blk[(y + j) * N + x + i] = 4;
        b.plots.push([x, y]); b.crops = b.crops || []; b.crops[b.plots.length - 1] = 0;
      }
      break;
    }
    case 'gift': { // resources to a living ally, no fee
      const q = G.players[c.to], n = Math.floor(+c.n);
      if (!q || c.to === pid || !q.alive || !allied(c.to, pid) || !RES.includes(c.r) || !(n > 0) || n > 5000 || (p.res[c.r] || 0) < n) return;
      p.res[c.r] -= n; q.res[c.r] = (q.res[c.r] || 0) + n;
      if (typeof UI !== 'undefined' && UI.onGift) UI.onGift(pid, c.to, c.r, n);
      break;
    }
    case 'bell': { // call nearby workers into the town center for shelter
      const b = G.m.get(c.b); if (!b || b.o !== pid || b.t !== 'tc' || !b.done) return;
      const cx = b.x + b.s / 2, cy = b.y + b.s / 2;
      for (const u of G.ents) if (u.k === 1 && u.o === pid && UT[u.t].role === 'wrk' && dist(u.x, u.y, cx, cy) < 16) { if (u.st !== 'garrison') u.job = jobOf(u); u.bq = null; u.st = 'garrison'; u.bid = b.id; u.path = null; u.repath = 0; }
      break;
    }
    case 'mk': { // market: sell or buy 100 of a resource for gold
      const r = c.k; if (!p.price || p.price[r] == null) return;
      if (!G.ents.some(b => b.o === pid && b.t === 'market' && b.done)) return;
      if (c.s) { if (p.res[r] < 100) return; p.res[r] -= 100; p.res.gold += Math.floor(p.price[r] * 0.7); p.price[r] = Math.max(25, p.price[r] - 6); }
      else { const cost = p.price[r]; if (p.res.gold < cost) return; p.res.gold -= cost; p.res[r] += 100; p.price[r] = Math.min(400, p.price[r] + 6); }
      break;
    }
    case 'ungar': {
      const b = G.m.get(c.b); if (!b || b.o !== pid || !b.gar) return;
      for (const u of G.ents) if (u.k === 1 && u.o === pid && u.st === 'garrison' && u.bid === b.id && u.job) { u.st = 'idle'; backToWork(u, u.job); } // still on the way in: back to work
      if (b.gar.length) releaseGarrison(b);
      break;
    }
    case 'tup': {
      const b = G.m.get(c.b); if (!b || b.o !== pid || b.t !== 'tower' || !b.done || b.upT > 0) return;
      const nx = TOWER_UP[(b.lv || 0) + 1]; if (!nx || nx.ep > p.e) return;
      if (!pay(p, nx.cost, 'tech')) return;
      b.upT = nx.time;
      break;
    }
    case 'del': {
      const b = G.m.get(c.b); if (!b || b.o !== pid || b.k !== 2 || b.t === 'tc') return;
      if (!b.done) { const cost = BT[b.t].cost || {}; const back = {}; for (const r in cost) back[r] = Math.floor(cost[r] * 0.75); refund(p, back); }
      for (const k of b.q) refund(p, UT[k].cost);
      if (b.upT > 0) refund(p, TOWER_UP[(b.lv || 0) + 1].cost);
      kill(b, null);
      break;
    }
    case 'cadv': {
      if (p.adv < 0) return; p.adv = -1; refund(p, EPOCHS[p.e + 1].cost, 'epoch'); break;
    }
    case 'st': {
      for (const u of own(pid, c.u, e => e.k === 1)) stopUnit(u);
      break;
    }
    case 'rl': {
      const tb = c.b != null && G.m.get(c.b);
      if (tb && tb.k === 2 && tb.o === pid && ['store', 'farm', 'tc'].includes(tb.t)) { const [cx, cy] = entCenter(tb); for (const b of own(pid, c.u, e => e.k === 2 && e.id !== tb.id)) { b.rx = cx; b.ry = cy; b.rr = null; b.rg = tb.id; } return; }
      if (!num(c.x) || !num(c.y)) return;
      for (const b of own(pid, c.u, e => e.k === 2)) { b.rx = clamp(c.x, 0, N); b.ry = clamp(c.y, 0, N); b.rr = (c.r != null && G.res[c.r]) ? c.r : null; b.rg = null; }
      break;
    }
  }
}
function bestUnit(role, e) { for (let k = e; k >= 0; k--) if (UT[role + k]) return role + k; return null; }
function canPay(p, c) { if (!c) return true; for (const r in c) if (!((p.res[r] || 0) >= c[r])) return false; return true; }
function pay(p, c, cat) { if (!canPay(p, c)) return false; for (const r in c) p.res[r] -= c[r]; if (cat && p.stats && p.stats.sp) { let n = 0; for (const r in c) n += c[r]; p.stats.sp[cat] = (p.stats.sp[cat] || 0) + n; } return true; }
// ---- statistics for the end of the game; kept in the simulation so every player sees the same numbers ----
function newStats() { return { kills: 0, lost: 0, gathered: 0, g: { food: 0, wood: 0, stone: 0, gold: 0, iron: 0 }, wrk: 0, army: 0, bk: 0, bl: 0, built: 0, idle: 0, sp: {}, ep: [0] }; }
function fixStats(p) { const d = newStats(); p.stats = Object.assign(d, p.stats || {}); p.stats.g = Object.assign(d.g, (p.stats.g && typeof p.stats.g === 'object') ? p.stats.g : {}); return p.stats; }
function addGath(p, r, a) { const S = p.stats; S.gathered += a; if (S.g) S.g[r] = (S.g[r] || 0) + a; }
function statScore(p) { const S = p.stats; return Math.round(S.gathered / 10 + S.kills * 12 + S.bk * 30 + S.built * 8 + S.army * 3 + p.e * 150); }
// everything the end screen shows, small enough to send to friends in one message
function statsPack() {
  const h = G.hist || [], step2 = Math.max(1, Math.ceil(h.length / 24)), hs = [];
  for (let i = 0; i < h.length; i += step2) hs.push(h[i]);
  if (h.length && hs[hs.length - 1] !== h[h.length - 1]) hs.push(h[h.length - 1]);
  hs.push({ t: Math.round(G.t), p: G.players.map(p => [fixStats(p).wrk, p.stats.army, Math.round(p.stats.gathered), statScore(p)]) });
  return {
    t: Math.round(G.t), best: G.best || null, big: G.big || null,
    p: G.players.map(p => { const S = fixStats(p); return { n: p.name, c: p.col, e: p.e, a: p.alive ? 1 : 0, sc: statScore(p), k: S.kills, l: S.lost, bk: S.bk, bl: S.bl, w: S.wrk, ar: S.army, b: S.built, i: Math.round(S.idle), gt: Math.round(S.gathered), g: RES.map(r => Math.round(S.g[r] || 0)), sp: S.sp, ep: S.ep }; }),
    h: hs.map(x => [x.t, x.p]),
  };
}
function statTick() {
  if (Math.floor(G.t) === Math.floor(G.t - 1 / 30)) return; // once a second
  for (let i = 0; i < G.players.length; i++) { const p = G.players[i]; if (!p.alive) continue; let n = 0; for (const e of G.ents) if (e.o === i && e.k === 1 && e.st === 'idle' && UT[e.t].role === 'wrk') n++; p.stats.idle += n; }
  if (Math.floor(G.t / 60) !== Math.floor((G.t - 1) / 60) || !G.hist) { // one line a minute: trained workers, trained soldiers, gathered, score
    G.hist = G.hist || [];
    G.hist.push({ t: Math.round(G.t), p: G.players.map(p => [p.stats.wrk, p.stats.army, Math.round(p.stats.gathered), statScore(p)]) });
  }
}
function refund(p, c, cat) { for (const r in c) p.res[r] += c[r]; if (cat && p.stats && p.stats.sp && p.stats.sp[cat]) { let n = 0; for (const r in c) n += c[r]; p.stats.sp[cat] = Math.max(0, p.stats.sp[cat] - n); } }
function pushOut(b) {
  if (b.t === 'farm') return;
  for (const e of G.ents) if (e.k === 1 && e.x > b.x - 0.3 && e.x < b.x + b.s + 0.3 && e.y > b.y - 0.3 && e.y < b.y + b.s + 0.3) {
    const p = freeSpotNear(b.x + b.s / 2, b.y + b.s / 2, b.s / 2 + 1); e.x = p[0]; e.y = p[1]; e.path = null;
  }
}
function stopUnit(u) { u.st = 'idle'; u.path = null; u.tgt = null; u.amove = false; u.bid = null; }
// formations: 0 block, 1 line, 2 circle, 3 diagonal, 4 wedge, 5 ranks (melee front, ranged back), 6 loose, 7 square (ranged inside, melee around), 8 column
const FORMS = ['ბლოკი', 'ხაზი', 'წრე', 'დიაგონალი', 'სოლი', 'რიგები', 'გაშლილი', 'კვადრატი', 'კოლონა'];
function formation(n, x, y, fm, dx, dy) {
  const pts = [];
  const l = Math.hypot(dx || 0, dy || 0) || 1; let fx = (dx || 1) / l, fy = (dy || 0) / l; if (!dx && !dy) { fx = 0.7071; fy = 0.7071; }
  const px = -fy, py = fx; // sideways
  const at = (side, back) => [x + px * side - fx * back, y + py * side - fy * back];
  if (fm === 1) for (let i = 0; i < n; i++) pts.push(at((i - (n - 1) / 2) * 0.7, 0));
  else if (fm === 2) { const r = Math.max(0.9, n * 0.75 / (2 * Math.PI)); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); } }
  else if (fm === 3) { for (let i = 0; i < n; i++) { const k = (i - (n - 1) / 2) * 0.62; pts.push(at(k, k)); } }
  else if (fm === 8) { for (let i = 0; i < n; i++) pts.push(at((i % 2 - 0.5) * 0.7, Math.floor(i / 2) * 0.7)); }
  else if (fm === 7) { // inner block first, then a ring around it
    const inner = Math.ceil(n * 0.4), ic = Math.max(1, Math.ceil(Math.sqrt(inner)));
    for (let i = 0; i < inner; i++) pts.push(at((i % ic - (ic - 1) / 2) * 0.75, (Math.floor(i / ic) - (ic - 1) / 2) * 0.75));
    const half = (ic + 1) / 2 * 0.75, ring = n - inner;
    for (let i = 0; i < ring; i++) { const t = i / ring * 4, side = Math.floor(t), f = t - side, a = -half + 2 * half * f; const q = [[a, -half], [half, a], [-a, half], [-half, -a]][side]; pts.push(at(q[0], q[1])); }
  }
  else if (fm === 4) { pts.push(at(0, 0)); for (let i = 1; pts.length < n; i++) { pts.push(at(-i * 0.6, i * 0.6)); if (pts.length < n) pts.push(at(i * 0.6, i * 0.6)); } }
  else {
    const sp = fm === 6 ? 1.5 : 0.75, cols = Math.max(1, Math.ceil(Math.sqrt(n * (fm === 5 ? 2.2 : 1.4))));
    for (let i = 0; i < n; i++) { const r = Math.floor(i / cols), cIdx = i % cols, inRow = Math.min(cols, n - r * cols); pts.push(at((cIdx - (inRow - 1) / 2) * sp, r * sp)); }
  }
  return pts.map(p => { let [a, b] = p; a = clamp(a, 0.5, N - 0.5); b = clamp(b, 0.5, N - 0.5); if (!isFree(Math.floor(a), Math.floor(b))) { const sp2 = freeSpotNear(a, b, 0.2); return sp2; } return [a, b]; });
}
function groupMove(us, x, y, am, fm) {
  if (!us.length) return;
  const cx = us.reduce((s, u) => s + u.x, 0) / us.length, cy = us.reduce((s, u) => s + u.y, 0) / us.length;
  const ax = x - cx, ay = y - cy;
  const pts = formation(us.length, x, y, us.length > 1 ? (fm | 0) : 0, ax, ay);
  while (pts.length < us.length) pts.push([x, y]);
  const perp = (px, py) => (px * -ay + py * ax);
  if (fm === 7) { // ranged and siege in the middle (first points), melee on the ring
    const order = { rng: 0, sie: 0, wrk: 1, inf: 2, cav: 2 };
    const su = us.slice().sort((a, b) => order[UT[a.t].role] - order[UT[b.t].role]);
    su.forEach((u, i) => moveTo(u, pts[i][0], pts[i][1], am));
    return;
  }
  if (fm === 8) { // keep column order: nearest to the target goes first
    const su = us.slice().sort((a, b) => dist(a.x, a.y, x, y) - dist(b.x, b.y, x, y));
    su.forEach((u, i) => moveTo(u, pts[i][0], pts[i][1], am));
    return;
  }
  // the toughest close fighters take the front places, then the rest, archers behind them, machines last;
  // inside each band, places are matched sideways so the lines don't cross
  const fwd = (px, py) => px * ax + py * ay;
  const byF = pts.slice(0, us.length).sort((a, b) => fwd(b[0], b[1]) - fwd(a[0], a[1]));
  const ranked = us.slice().sort((a, b) => (unitTier(a) - unitTier(b)) || (maxHp(b) - maxHp(a)));
  let k = 0;
  while (k < ranked.length) {
    const t = unitTier(ranked[k]); let e = k; while (e < ranked.length && unitTier(ranked[e]) === t) e++;
    const band = ranked.slice(k, e).sort((a, b) => perp(a.x, a.y) - perp(b.x, b.y));
    const spots = byF.slice(k, e).sort((a, b) => perp(a[0], a[1]) - perp(b[0], b[1]));
    band.forEach((u, i) => moveTo(u, spots[i][0], spots[i][1], am));
    k = e;
  }
  // on the march the archers and machines keep behind: nobody walks faster than the slowest close fighter
  const melee = us.filter(u => unitTier(u) === 0);
  if (melee.length && melee.length < us.length) { const v = Math.min(...melee.map(u => UT[u.t].spd)); for (const u of us) if (unitTier(u) >= 2) u.gsp = v; }
}
function unitTier(u) { // 0 close fighters, 1 workers and helpers, 2 shooters, 3 machines
  const d = UT[u.t], r = d.role;
  if (r === 'sie' || r === 'aa' || d.big && (d.rng || 0) > 2) return 3;
  if (r === 'wrk' || d.heal || d.power || r === 'spy') return 1;
  if ((d.rng || 0) > 2) return 2;
  return 0;
}
function exploreNext(u) {
  for (let k = 0; k < 12; k++) {
    const x = 2 + Math.random() * (N - 4), y = 2 + Math.random() * (N - 4);
    if (dist(x, y, u.x, u.y) > 12 && isFree(Math.floor(x), Math.floor(y))) { moveTo(u, x, y, true); u.ex = true; return; }
  }
}
// what a unit with a standing order does when it has nothing else to do
function resumeOrder(u) {
  if (u.ex) { exploreNext(u); u.ex = true; return true; }
  if (u.pat) { const p = u.pat, nx = p[u.pi ^= 1]; const keep = u.pat; moveTo(u, nx[0], nx[1], true); u.pat = keep; return true; }
  if (u.guard && dist(u.x, u.y, u.guard[0], u.guard[1]) > 1.8) { const g = u.guard; moveTo(u, g[0] + (Math.random() - 0.5), g[1] + (Math.random() - 0.5), true); u.guard = g; return true; }
  return false;
}
function moveTo(u, x, y, am) {
  u.gsp = null;
  const nv = NAV, po = PO, av = AIR; NAV = !!UT[u.t].naval; AIR = !!UT[u.t].air; PO = u.o;
  try { moveTo0(u, x, y, am); } finally { NAV = nv; PO = po; AIR = av; }
}
function moveTo0(u, x, y, am) {
  u.st = 'move'; u.amove = am; u.tgt = null; u.bid = null;
  u.dx = x; u.dy = y;
  const tx = Math.floor(x), ty = Math.floor(y);
  let goal = { x: tx, y: ty };
  if (!isFree(tx, ty)) goal = { x: tx, y: ty, w: 1, h: 1 };
  u.path = findPath(u.x, u.y, goal);
  if (isFree(tx, ty)) { if (u.path.length) u.path[u.path.length - 1] = [x, y]; else u.path = [[x, y]]; }
  u.stuck = 0;
}
function setAttack(u, t) {
  if (UT[u.t].power) return; // prophets only call storms
  if (!canHit(u, t) && !UT[u.t].heal) return;
  if (UT[u.t].heal) { if (t.k === 1 && !UT[t.t].hero && !UT[t.t].air && !allied(t.o, u.o)) { u.st = 'convert'; u.tgt = t.id; u.path = null; u.cvT = 0; } return; } // a priest's attack is winning the enemy over
  u.st = 'attack'; u.tgt = t.id; u.path = null; u.repath = 0;
}
function startGather(u, rid, fid) {
  u.st = 'gather'; u.rid = rid; u.fid = fid; u.ph = 'to'; u.path = null; u.repath = 0; u.miss = 0; u.bad = []; u.slotR = null;
  if (rid != null && G.res[rid]) u.lastRes = G.res[rid].t; else if (fid != null) u.lastRes = null;
  const rt = rid != null ? RT[G.res[rid].t].r : 'food';
  if (u.carry && u.carry !== rt) { u.carryA = 0; u.carry = null; }
}
function startBuild(u, b) { u.st = 'build'; u.bid = b.id; u.path = null; u.repath = 0; }

// distance from point to entity edge
// an own finished drop-off building touching this deposit (checked twice a second at most)
const DROPB = new Map();
function dropBeside(r, o) {
  let c = DROPB.get(r.id + '_' + o); if (!c) DROPB.set(r.id + '_' + o, c = {});
  if (c.g === G && c.t === G.t) return c.b;
  if (c.g === G && G.t - c.at < 0.5 && G.t >= c.at) { const b = c.b && G.m.get(c.b.id); if (!c.b || (b && b.hp > 0)) return c.b; }
  let best = null;
  for (const b of G.ents) if (b.k === 2 && b.o === o && b.done && b.hp > 0 && BT[b.t].drop && edgeDist(r.x + 0.5, r.y + 0.5, b) < 1.6) { best = b; break; }
  c.b = best; c.g = G; c.at = G.t; c.t = G.t;
  return best;
}
function edgeDist(x, y, e) {
  if (e.k === 2) {
    const dx = Math.max(e.x - x, 0, x - (e.x + (e.bw || e.s))), dy = Math.max(e.y - y, 0, y - (e.y + (e.bh || e.s)));
    return Math.sqrt(dx * dx + dy * dy);
  }
  return Math.max(0, dist(x, y, e.x, e.y) - (UT[e.t].big ? 0.35 : 0.2));
}
// stone, gold and iron: up to 8 places around the deposit, one worker each, and no more workers than the deposit's limit (6)
const SLOT_D = [[0.78, 0], [0.55, 0.55], [0, 0.78], [-0.55, 0.55], [-0.78, 0], [-0.55, -0.55], [0, -0.78], [0.55, -0.55]];
function slotPt(r, k) { return [r.x + 0.5 + SLOT_D[k][0], r.y + 0.5 + SLOT_D[k][1]]; }
// tiles of one kind that touch form one deposit: the worker limit counts for the whole deposit, not per tile
function resGroup(r) {
  if (r.g != null) return r.g;
  const stack = [r], seen = [r]; r.g = -1; let g = r.id;
  while (stack.length) { const q = stack.pop(); if (q.id < g) g = q.id; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = q.x + i, Y = q.y + j; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const id = G.resAt[Y * N + X]; const o = id >= 0 ? G.res[id] : null; if (o && o.t === r.t && o.g == null) { o.g = -1; stack.push(o); seen.push(o); } } }
  for (const q of seen) q.g = g; return g;
}
function holdsSlotIn(w, g) { if (w.k !== 1 || w.st !== 'gather' || w.slotR == null || w.rid !== w.slotR) return false; const q = G.res[w.slotR]; return !!q && resGroup(q) === g; }
function slotsUsed(r, u) { const g = resGroup(r); let n = 0; for (const w of G.ents) if (w !== u && holdsSlotIn(w, g)) n++; return n; }
function resFull(r, u) { const c = RT[r.t].cap; return !!c && slotsUsed(r, u) >= c; }
// a worker's place is not really its own when someone older holds the same place, or the deposit already has its limit of older workers
function slotClash(u, r) { const g = resGroup(r); let older = 0, same = false; for (const w of G.ents) if (w !== u && w.id < u.id && holdsSlotIn(w, g)) { older++; if (w.slotR === r.id && w.slot === u.slot) same = true; } return same || older >= (RT[r.t].cap || SLOT_D.length); }
function takeSlot(u, r) {
  const used = new Set(); for (const w of G.ents) if (w.k === 1 && w !== u && w.st === 'gather' && w.rid === r.id && w.slotR === r.id) used.add(w.slot);
  if (slotsUsed(r, u) >= (RT[r.t].cap || SLOT_D.length)) return -1;
  let best = -1, bd = 1e9;
  for (let k = 0; k < SLOT_D.length; k++) {
    if (used.has(k)) continue;
    const [x, y] = slotPt(r, k); if (!isFree(Math.floor(x), Math.floor(y))) continue;
    const d = dist(u.x, u.y, x, y); if (d < bd) { bd = d; best = k; }
  }
  if (best >= 0) { u.slot = best; u.slotR = r.id; u.path = null; u.repath = 0; }
  return best;
}
function resDist(x, y, r) {
  const dx = Math.max(r.x - x, 0, x - (r.x + 1)), dy = Math.max(r.y - y, 0, y - (r.y + 1));
  return Math.sqrt(dx * dx + dy * dy);
}
function entCenter(e) { return e.k === 2 ? [e.x + (e.bw || e.s) / 2, e.y + (e.bh || e.s) / 2] : [e.x, e.y]; }

// ---- spatial hash ----
let HASH = new Map();
function buildHash() {
  HASH = new Map();
  for (const e of G.ents) {
    if (e.k !== 1) continue;
    const key = (Math.floor(e.y / 2) * 128 + Math.floor(e.x / 2));
    let a = HASH.get(key); if (!a) HASH.set(key, a = []); a.push(e);
  }
}
// lightning and storm: hurts every enemy unit and building around the place
function calamity(u, x, y) {
  const dm = 70 * (1 + 0.15 * (G.players[u.o] ? G.players[u.o].e : 0));
  for (const e of G.ents.slice()) {
    if (allied(e.o, u.o) || e.hp <= 0) continue;
    const d2 = e.k === 2 ? edgeDist(x, y, e) : dist(x, y, e.x, e.y); if (d2 > 2.5) continue;
    damage(u.id, e, e.k === 2 ? dm * 2.5 : dm, 'prp');
  }
  for (let i = 0; i < 4; i++) FX.boom(x + (Math.random() - 0.5) * 2.5, y + (Math.random() - 0.5) * 2.5, i % 2 ? 'plasma' : 'cannon');
}
function unload(sh) {
  const out = [];
  const nv = NAV, av = AIR; NAV = false; AIR = false;
  for (const c2 of sh.cargo) {
    let sp = null;
    for (let r = 1; r <= 3 && !sp; r++) for (let j = -r; j <= r && !sp; j++) for (let i = -r; i <= r; i++) { const x = Math.floor(sh.x) + i, y = Math.floor(sh.y) + j; if (isFree(x, y) && !out.some(o => o[0] === x && o[1] === y)) { sp = [x, y]; break; } }
    if (!sp) break;
    out.push(sp); const u = addUnit(c2.t, sh.o, sp[0] + 0.5, sp[1] + 0.5); if (u) u.hp = Math.min(c2.hp, maxHp(u));
  }
  NAV = nv; AIR = av;
  sh.cargo.splice(0, out.length);
  if (out.length) SND.play('board', sh.x, sh.y);
  return out.length;
}
// a wounded own unit for a healer to look after
function woundedNear(u, r) {
  let best = null, bd = r;
  nearUnits(u.x, u.y, r, w => { if (w === u || w.o !== u.o || w.hp >= maxHp(w) - 0.5 || UT[w.t].naval) return; const d2 = dist(u.x, u.y, w.x, w.y); if (d2 < bd) { bd = d2; best = w; } });
  return best;
}
// heroes: +20% attack for own soldiers within 5 tiles, and they slowly heal them
function pplAtk(p, d) { const r = d.role; return p.ppl === 2 && (r === 'inf' || r === 'rng') ? 1.12 : p.ppl === 3 && (r === 'cav' || r === 'sie') ? 1.15 : p.ppl === 4 && d.naval ? 1.2 : 1; }
function heroNear(u) { for (const h of G.heroes || []) if (h.o === u.o && h !== u && Math.abs(h.x - u.x) < 5 && Math.abs(h.y - u.y) < 5) return true; return false; }
// morale: soldiers near their own houses, town centers and forts fight harder; a hero adds more
function morale() {
  for (const u of G.ents) if (u.k === 1) u.mor = 0;
  for (const b of G.ents) {
    if (b.k !== 2 || !b.done || b.o < 0 || !(b.t === 'house' || b.t === 'tc' || b.t === 'fort')) continue;
    const add = b.t === 'house' ? 1 : 2;
    nearUnits(b.x + b.s / 2, b.y + b.s / 2, 6, u => { if (u.o === b.o && u.k === 1) u.mor = Math.min(4, u.mor + add); });
  }
  for (const h of G.heroes || []) nearUnits(h.x, h.y, 6, u => { if (u.o === h.o && u.k === 1) u.mor = Math.min(5, u.mor + 2); });
}
function heroAura(dt) {
  G.morT = (G.morT || 0) - dt; if (G.morT <= 0) { G.morT = 1; morale(); }
  G.heroes = G.ents.filter(e => e.k === 1 && UT[e.t].hero && e.hp > 0);
  for (const h of G.heroes) nearUnits(h.x, h.y, 5, w => { if (w.o === h.o && w.k === 1 && w.hp < maxHp(w)) w.hp = Math.min(maxHp(w), w.hp + 1.2 * dt); });
  // hospitals heal own units around them
  // harbours mend own ships within 7 tiles, about 8 life a second
  for (const b of G.ents) if (b.k === 2 && b.t === 'dock' && b.done && b.hp > 0) nearUnits(b.x + 1, b.y + 1, 7, w => { if (w.o === b.o && w.k === 1 && UT[w.t].naval && w.hp < maxHp(w) && dist(w.x, w.y, b.x + 1, b.y + 1) <= 7) w.hp = Math.min(maxHp(w), w.hp + 8 * dt); });
  for (const b of G.ents) if (b.t === 'hosp' && b.done) { const p = G.players[b.o], r = 2 * (1 + 0.5 * ((p && p.tech.med) || 0)) * dt; nearUnits(b.x + 1, b.y + 1, 7, w => { if (w.o === b.o && w.hp < maxHp(w)) w.hp = Math.min(maxHp(w), w.hp + r); }); }
}
function nearUnits(x, y, r, fn) {
  const x0 = Math.floor((x - r) / 2), x1 = Math.floor((x + r) / 2), y0 = Math.floor((y - r) / 2), y1 = Math.floor((y + r) / 2);
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { const a = HASH.get(j * 128 + i); if (a) for (const e of a) fn(e); }
}
function canHit(a, t) {
  if (a.k === 1 && UT[a.t].shipOnly && !(t.k === 1 && UT[t.t].naval)) return false; // submarines hunt ships only
  if (t.k !== 1 || !UT[t.t].air) return true;
  if (a.k === 2) return !!BT[a.t].atk; // towers and town centers shoot at aircraft
  const d = UT[a.t]; return !d.groundOnly && (d.air || d.rng >= 3) && d.atk > 0;
}
function findEnemy(e, x, y, r) {
  let best = null, bd = r;
  nearUnits(x, y, r, u => {
    if (allied(u.o, e.o) || u.hp <= 0 || !canHit(e, u) || spyHidden(u, e.o)) return;
    const d = dist(x, y, u.x, u.y); if (d < bd) { bd = d; best = u; }
  });
  if (best) return best;
  // buildings (only for military)
  for (const b of G.ents) {
    if (b.k !== 2 || allied(b.o, e.o) || b.hp <= 0) continue;
    const d = edgeDist(x, y, b); if (d < bd) { bd = d; best = b; }
  }
  return best;
}

// ---- combat ----
function damage(src, t, amt, srcRole) {
  if (!t || t.hp <= 0) return;
  const tc = t.k === 2 ? 'bld' : UT[t.t].role;
  const mult = (BONUS[srcRole] && BONUS[srcRole][tc]) || 1;
  const tp = G.players[t.o];
  const arm = t.k === 2 ? 2 + (tp ? tp.e : 0) : UT[t.t].arm + (tp && tp.tech && UT[t.t].role !== 'wrk' ? tp.tech.arm * 1.5 : 0) + 0.5 * (t.mor || 0);
  const d = Math.max(1, amt * mult - arm);
  t.hp -= d;
  t.hit = G.t;
  if (src) t.lastAtk = src;
  if (t.k === 1 && t.hp > 0 && src && G.m.get(src)) {
    const role = UT[t.t].role;
    if (t.st === 'idle' && role !== 'wrk' && role !== 'spy') setAttack(t, G.m.get(src));
  }
  if (t.o >= 0 && src && G.m.get(src) && !allied(G.m.get(src).o, t.o)) addAlert(t);
  if (t.k === 2 && t.o >= 0) G.players[t.o].underAttack = G.t;
  if (t.k === 1 && t.o >= 0) G.players[t.o].underAttack = G.t;
  if (t.hp <= 0) kill(t, src);
}
// attack alerts: one per area every few seconds, shown on the minimap and at the screen edge
function addAlert(e) {
  if (!G || e.o < 0) return;
  const [x, y] = entCenter(e); G.alerts = G.alerts || [];
  const now = G.t;
  const near = G.alerts.find(a => a.o === e.o && Math.abs(a.x - x) < 7 && Math.abs(a.y - y) < 7 && now - a.t < 6);
  if (near) { near.last = now; return; }
  G.alerts.push({ o: e.o, x, y, t: now, last: now });
  if (G.alerts.length > 12) G.alerts.shift();
}
function kill(e, src) {
  e.hp = 0;
  const i = G.ents.indexOf(e); if (i >= 0) G.ents.splice(i, 1);
  G.m.delete(e.id);
  G.deaths.push(e.id);
  FX.death(e);
  if (e.k === 2) { setBlock(e, 0); if (e.t === 'farm') clearPlots(e); if (e.resid && G.players[e.o] && G.players[e.o].alive) { e.gar = (e.gar || []).concat(Array(Math.min(e.resid, 50)).fill('wrk' + G.players[e.o].e)); e.resid = 0; } if (e.gar && e.gar.length && G.players[e.o] && G.players[e.o].alive) releaseGarrison(e, true); }
  const s = src && G.m.get(src), so = s && G.players[s.o] && s.o !== e.o ? G.players[s.o].stats : null, eo = G.players[e.o] ? G.players[e.o].stats : null;
  if (e.k === 2) { if (so) so.bk++; if (eo) eo.bl++; }
  else {
    if (so) so.kills++; if (eo) eo.lost++;
    if (s && s.k === 1 && s.o !== e.o) { s.kills = (s.kills || 0) + 1; if (!G.best || s.kills > G.best.n) G.best = { n: s.kills, t: s.t, o: s.o }; }
    // the biggest battle: most units fallen in one place within half a minute
    G.bw = G.bw || {}; const key = Math.floor(e.x / 10) + ',' + Math.floor(e.y / 10), w = G.bw[key];
    if (!w || G.t - w.t0 > 30) G.bw[key] = { t0: G.t, n: 1 }; else { w.n++; if (!G.big || w.n > G.big.n) G.big = { n: w.n, t: w.t0 }; }
  }
}
function shoot(src, t, kind, dmg, role, splash) {
  const [tx, ty] = entCenter(t);
  const d = dist(src.x, src.y, tx, ty);
  const spd = { stone: 9, arrow: 12, bolt: 14, ball: 22, bullet: 30, laser: 60, rock: 6, cannon: 10, rocket: 9, plasma: 14, bomb: 5 }[kind] || 12;
  const dur = Math.max(0.08, d / spd);
  const sx = src.k === 2 ? src.x + src.s / 2 : src.x, sy = src.k === 2 ? src.y + src.s / 2 : src.y;
  const p = { sx, sy, tx, ty, tid: t.id, kind, dmg, role, splash, src: src.id, o: src.o, t: 0, dur, h: src.k === 2 ? (src.t === 'tower' ? 60 : 40) : UT[src.t].air ? 56 : (UT[src.t].big ? 14 : 18) };
  G.proj.push(p);
  G.shots.push(p);
  SND.play(SHOT_SND[kind] || 'arrow', sx, sy);
}

const SHOT_SND = { stone: 'sling', arrow: 'arrow', bolt: 'arrow', ball: 'gun', bullet: 'gun', laser: 'laser', rock: 'catapult', cannon: 'cannon', rocket: 'rocket', plasma: 'laser' };

// ---- main update ----
function step(dt) {
  G.t += dt;
  buildHash();
  seasonTick();
  aniTick(dt);
  spyTick(dt);
  if ((G.rescT = (G.rescT || 0) - dt) <= 0) { G.rescT = 1; rescueStuck(); }
  for (let i = G.ents.length - 1; i >= 0; i--) {
    const e = G.ents[i]; if (!e || e.hp <= 0) continue;
    if (e.k === 1) { NAV = !!UT[e.t].naval; AIR = !!UT[e.t].air; PO = e.o; updUnit(e, dt); NAV = false; AIR = false; PO = -9; if (UT[e.t].role === 'wrk' || UT[e.t].role === 'fsh') { NAV = !!UT[e.t].naval; idleCheck(e, dt); NAV = false; } } else updBuilding(e, dt);
  }
  separate(dt);
  heroAura(dt);
  statTick();
  // projectiles
  for (let i = G.proj.length - 1; i >= 0; i--) {
    const p = G.proj[i]; p.t += dt;
    if (p.t >= p.dur) {
      G.proj.splice(i, 1);
      const t = G.m.get(p.tid);
      if (p.splash) {
        const [tx, ty] = t ? entCenter(t) : [p.tx, p.ty];
        FX.boom(tx, ty, p.kind);
        const hits = [];
        nearUnits(tx, ty, p.splash + 0.5, u => { if (!allied(u.o, p.o) && dist(u.x, u.y, tx, ty) < p.splash) hits.push(u); });
        for (const u of hits) damage(p.src, u, p.dmg * (u === t ? 1 : 0.5), p.role);
        if (t && t.k === 2) damage(p.src, t, p.dmg, p.role);
      } else if (t) {
        damage(p.src, t, p.dmg, p.role);
        FX.hit(p.tx, p.ty, p.kind);
      }
    }
  }
  // epoch advance
  G.players.forEach((p, i) => {
    if (p.adv >= 0) {
      p.adv -= dt;
      if (p.adv < 0) { p.e++; p.adv = -1; onEpoch(i); }
    }
  });
  if (Math.floor(G.t * 2) !== Math.floor((G.t - dt) * 2)) { updatePop(); checkDefeat(); }
}
function onEpoch(pi) { const p = G.players[pi]; if (p && p.stats && p.stats.ep) p.stats.ep[p.e] = Math.round(G.t); if (typeof UI !== 'undefined') UI.onEpoch(pi); }
function wonderWin(o) {
  G.winner = o + 1;
  G.players.forEach((p, i) => {
    if (i === o || !p.alive) return;
    p.alive = false;
    for (const e of G.ents.slice()) if (e.o === i) kill(e, null);
    if (typeof UI !== 'undefined') UI.onDefeat(i);
  });
}
function checkDefeat() {
  G.players.forEach((p, i) => {
    if (!p.alive) return;
    if (!p.hasTc) {
      p.alive = false;
      for (const e of G.ents.slice()) if (e.o === i) kill(e, null);
      if (typeof UI !== 'undefined') UI.onDefeat(i);
    }
  });
}

function followPath(u, dt, spd) {
  if (!u.path || !u.path.length) return true;
  const wp = u.path[0];
  const dx = wp[0] - u.x, dy = wp[1] - u.y, d = Math.sqrt(dx * dx + dy * dy);
  const stepLen = spd * dt;
  if (Math.abs(dx) > 0.01) u.f = (dx - dy) > 0 ? 1 : -1;
  if (d <= stepLen) { u.x = wp[0]; u.y = wp[1]; u.path.shift(); }
  else { u.x += dx / d * stepLen; u.y += dy / d * stepLen; }
  u.anim = 1;
  return !u.path.length;
}
function faceTo(u, x, y) { const dx = x - u.x, dy = y - u.y; if (Math.abs(dx - dy) > 0.05) u.f = (dx - dy) > 0 ? 1 : -1; }

// a worker that has stood still for a few seconds without working is idle, whatever state it was left in
function idleCheck(u, dt) {
  if (u.st === 'idle' || u.st === 'garrison') { u.stillT = 0; return; }
  const moved = u._wx == null || Math.abs(u.x - u._wx) + Math.abs(u.y - u._wy) > 0.01;
  u._wx = u.x; u._wy = u.y;
  if (moved || u.anim === 3 || u.anim === 2) { u.stillT = 0; return; }
  if ((u.stillT = (u.stillT || 0) + dt) < 4) return;
  u.stillT = 0;
  if (u.st === 'gather' && u.fid == null) {
    const src = G.res[u.rid];
    if (src && src.a > 0) { u.path = null; u.repath = 0; return; }
    const nr = src ? nextRes(u, src) : nearestRes(u.x, u.y, u.carry || null, 40, u.o);
    if (nr) { startGather(u, nr.id, null); return; }
    if (toFarm(u)) return;
  }
  if (u.st === 'build') { const b = G.m.get(u.bid); if (b && b.hp > 0 && !b.done) { u.path = null; u.repath = 0; return; } }
  u.st = 'idle'; u.path = null;
}
function updUnit(u, dt) {
  const d = UT[u.t];
  u.cd -= dt; u.anim = 0;
  const p = G.players[u.o];
  switch (u.st) {
    case 'idle': {
      u.scan -= dt;
      if (u.scan <= 0) {
        u.scan = 0.5;
        if (d.heal) { const w = woundedNear(u, d.sight); if (w) { u.st = 'heal'; u.tgt = w.id; u.path = null; } else resumeOrder(u); }
        else if (d.power || d.role === 'spy') resumeOrder(u);
        else if (d.role !== 'wrk') {
          const en = findEnemy(u, u.x, u.y, u.hold ? d.rng + 0.5 : d.sight + (u.guard ? 2 : 0));
          if (en) { setAttack(u, en); u.manual = false; u.home = u.guard ? u.guard.slice() : [u.x, u.y]; }
          else resumeOrder(u);
        }
      }
      break;
    }
    case 'move': {
      const ox = u.x, oy = u.y;
      const done = followPath(u, dt, u.gsp ? Math.min(d.spd, u.gsp) : d.spd);
      if (done) u.gsp = null;
      if (u.amove) {
        u.scan -= dt;
        if (u.scan <= 0) {
          u.scan = 0.4;
          const en = findEnemy(u, u.x, u.y, d.sight);
          if (en) { u.resume = [u.dx, u.dy]; setAttack(u, en); break; }
        }
      }
      if (done) { u.st = 'idle'; u.path = null; if (u.ex || u.pat) resumeOrder(u); }
      else checkStuck(u, ox, oy, dt, () => { const ex = u.ex, pat = u.pat, gd = u.guard; moveTo(u, u.dx, u.dy, u.amove); u.ex = ex; u.pat = pat; u.guard = gd; });
      break;
    }
    case 'attack': {
      const t = G.m.get(u.tgt);
      if (!t || t.hp <= 0) {
        // look for another target nearby
        const en = d.role !== 'wrk' ? findEnemy(u, u.x, u.y, d.sight * 0.8) : null;
        if (en) { setAttack(u, en); break; }
        if (u.resume && !u.ex && !u.pat) { const r = u.resume; u.resume = null; moveTo(u, r[0], r[1], true); }
        else { u.resume = null; u.st = 'idle'; if (!resumeOrder(u) && u.home && dist(u.x, u.y, u.home[0], u.home[1]) > 3) { const h = u.home; u.home = null; const g = u.guard; moveTo(u, h[0], h[1], false); u.guard = g; } }
        break;
      }
      const ed = edgeDist(u.x, u.y, t);
      const [tx, ty] = entCenter(t);
      if (ed <= d.rng + 0.15) {
        u.path = null; faceTo(u, tx, ty);
        u.anim = u.cd > d.cd - 0.35 ? 2 : 0;
        if (u.cd <= 0) {
          u.cd = d.cd;
          const am = d.role === 'wrk' ? 1 : atkMul(p) * (heroNear(u) ? 1.2 : 1) * pplAtk(p, d) * upMul(p, d.role) * (1 + 0.05 * (u.mor || 0));
          if (d.proj) shoot(u, t, d.proj, d.atk * am, d.role, d.splash);
          else { damage(u.id, t, d.atk * am, d.role); if (Math.random() < 0.4) FX.hit(tx, ty, 'melee'); }
        }
      } else {
        // chase; give up chasing far units if defending
        if (u.hold && !u.manual && !u.ex && !u.pat) { u.st = 'idle'; u.tgt = null; break; } // hold ground: no chasing
        if (u.home && dist(u.x, u.y, u.home[0], u.home[1]) > (u.guard ? 8 : 14) && t.k === 1) { const h = u.home, g = u.guard, ex = u.ex, pat = u.pat; u.home = null; moveTo(u, h[0], h[1], false); u.guard = g; u.ex = ex; u.pat = pat; break; }
        u.repath -= dt;
        if (!u.path || !u.path.length || u.repath <= 0) {
          u.repath = 0.8 + Math.random() * 0.4;
          if (t.k === 2) u.path = findPath(u.x, u.y, { x: t.x, y: t.y, w: t.bw || t.s, h: t.bh || t.s });
          else {
            const g = { x: Math.floor(t.x), y: Math.floor(t.y) };
            u.path = findPath(u.x, u.y, g);
            if (u.path.length) u.path[u.path.length - 1] = [t.x, t.y]; else u.path = [[t.x, t.y]];
          }
        }
        const ox = u.x, oy = u.y;
        followPath(u, dt, d.spd);
        checkStuck(u, ox, oy, dt, () => { u.path = null; });
      }
      break;
    }
    case 'gather': updGather(u, d, p, dt); break;
    case 'hunt': { // go after a deer; once caught, a worker gathers its meat
      const a = (G.ani || []).find(z => z.id === u.aid);
      if (!a || a.st === 'gone') { u.st = 'idle'; break; }
      if (a.st === 'dead') { if (UT[u.t].role === 'wrk' && G.res[a.rid] && G.res[a.rid].a > 0) startGather(u, a.rid, null); else u.st = 'idle'; break; }
      // hunters throw spears or shoot: they strike from a little way off, before the deer bolts
      const reach = Math.max(3.5, (d.rng || 0) * 0.8), dd = dist(u.x, u.y, a.x, a.y);
      u.htT = (u.htT || 0) - dt;
      if (dd <= reach) { faceTo(u, a.x, a.y); u.anim = 2; u.path = null; if (u.htT <= 0) { u.htT = 1; a.hp -= Math.max(20, (d.atk || 3) * 2.5); a.hurt = G.t; if (a.hp <= 0) killAnimal(a, u); } break; }
      u.repath = (u.repath || 0) - dt;
      if (!u.path || !u.path.length || u.repath <= 0) { u.repath = 1; u.path = findPath(u.x, u.y, { x: Math.floor(a.x), y: Math.floor(a.y), w: 1, h: 1 }); }
      const ox = u.x, oy = u.y; followPath(u, dt, d.spd); checkStuck(u, ox, oy, dt, () => { u.path = null; });
      break;
    }
    case 'cast': {
      if (dist(u.x, u.y, u.cx, u.cy) > d.rng) { u.repath = (u.repath || 0) - dt; if (!u.path || !u.path.length || u.repath <= 0) { u.repath = 1; u.path = findPath(u.x, u.y, { x: Math.floor(u.cx), y: Math.floor(u.cy), w: 1, h: 1 }); } followPath(u, dt, d.spd); break; }
      faceTo(u, u.cx, u.cy); u.anim = 2; u.cvT = (u.cvT || 0) + dt;
      if (u.cvT < 2) break;
      calamity(u, u.cx, u.cy); u.pw = G.t + 45; u.st = 'idle'; u.cvT = 0;
      break;
    }
    case 'board': {
      const sh = G.m.get(u.bid), cap = sh ? UT[sh.t].cargo : 0;
      if (!sh || sh.hp <= 0 || sh.o !== u.o || (sh.cargo || []).reduce((n, c2) => n + UT[c2.t].pop, 0) + d.pop > cap || (u.bt = (u.bt || 0) + dt) > 40) { u.st = 'idle'; break; }
      if (dist(u.x, u.y, sh.x, sh.y) < 1.7) { (sh.cargo = sh.cargo || []).push({ t: u.t, hp: u.hp }); const i = G.ents.indexOf(u); if (i >= 0) G.ents.splice(i, 1); G.m.delete(u.id); G.gone.push(u.id); SND.play('board', sh.x, sh.y); break; }
      u.repath -= dt;
      if (!u.path || !u.path.length || u.repath <= 0) { u.repath = 1.5; u.path = findPath(u.x, u.y, { x: Math.floor(sh.x), y: Math.floor(sh.y), w: 1, h: 1 }); }
      followPath(u, dt, d.spd);
      break;
    }
    case 'heal': case 'convert': {
      const t = G.m.get(u.tgt), conv = u.st === 'convert';
      if (!t || t.hp <= 0 || (!conv && (t.o !== u.o || t.hp >= maxHp(t))) || (conv && allied(t.o, u.o))) { u.st = 'idle'; u.tgt = null; u.cvT = 0; break; }
      const [tx, ty] = entCenter(t), r = conv ? 4.5 : d.rng;
      if (dist(u.x, u.y, tx, ty) > r) { u.repath = (u.repath || 0) - dt; if (!u.path || !u.path.length || u.repath <= 0) { u.repath = 1; u.path = findPath(u.x, u.y, { x: Math.floor(tx), y: Math.floor(ty), w: 1, h: 1 }); } followPath(u, dt, d.spd); u.cvT = 0; break; }
      faceTo(u, tx, ty); u.anim = 2;
      if (!conv) { t.hp = Math.min(maxHp(t), t.hp + d.heal * (1 + 0.5 * (p.tech.med || 0)) * dt); if (Math.random() < dt * 2) FX.add({ k: 'spark', x: tx, y: ty, vx: 0, vy: 0, h: 14, vh: 12, t: 0, d: 0.5 }); break; }
      u.cvT = (u.cvT || 0) + dt;
      if (u.cvT >= (t.k === 1 && UT[t.t].big ? 7 : 4.5) * (1 + 0.5 * ((G.players[t.o] && G.players[t.o].tech.edu) || 0))) { // the enemy unit changes sides
        t.o = u.o; t.st = 'idle'; t.tgt = null; t.path = null; t.bq = null; t.fid = null; u.st = 'idle'; u.tgt = null; u.cvT = 0;
        FX.add({ k: 'ring', x: tx, y: ty, t: 0, d: 0.8 }); updatePop(); if (typeof UI !== 'undefined' && UI.onConvert) UI.onConvert(t, u.o);
      }
      break;
    }
    case 'garrison': {
      const b = G.m.get(u.bid);
      if (!b || b.hp <= 0 || (b.t !== 'store' && b.t !== 'farm' && b.t !== 'tc') || !b.done || b.gar.length >= 50) { u.st = 'idle'; if (u.job) backToWork(u, u.job); break; }
      if (edgeDist(u.x, u.y, b) < 0.85) {
        if (u.carryA > 0 && u.carry) { p.res[u.carry] += u.carryA; u.carryA = 0; }
        b.gar.push(u.t);
        if (b.t === 'tc') { b.garJob = b.garJob || []; b.garJob[b.gar.length - 1] = u.job || null; }
        const i = G.ents.indexOf(u); if (i >= 0) G.ents.splice(i, 1);
        G.m.delete(u.id); G.gone.push(u.id);
        SND.play('door', b.x, b.y);
        if (b.gar.length >= 50 && b.t === 'store') upgradeStore(b);
        break;
      }
      u.repath -= dt;
      if (!u.path || !u.path.length || u.repath <= 0) { u.repath = 2; u.path = findPath(u.x, u.y, { x: b.x, y: b.y, w: b.bw || b.s, h: b.bh || b.s }); }
      const ox = u.x, oy = u.y;
      followPath(u, dt, d.spd);
      checkStuck(u, ox, oy, dt, () => { u.path = null; u.repath = 0; });
      break;
    }
    case 'burn': {
      const b = G.m.get(u.tgt);
      if (!b || b.hp <= 0 || allied(b.o, u.o)) { u.st = 'idle'; u.bT = 0; break; }
      if (edgeDist(u.x, u.y, b) < 0.9) {
        u.path = null; faceTo(u, b.x + b.s / 2, b.y + b.s / 2); u.anim = 3;
        u.bT = (u.bT || 0) + dt;
        if (u.bT >= SPY_BURN_T) { b.fire = Math.max(b.fire || 0, FIRE_T); u.bT = 0; u.st = 'idle'; u.revT = 12; if (b.o >= 0) addAlert(b); if (typeof UI !== 'undefined' && UI.onFire) UI.onFire(b); }
      } else {
        u.repath -= dt;
        if (!u.path || !u.path.length || u.repath <= 0) { u.repath = 2; u.path = findPath(u.x, u.y, { x: b.x, y: b.y, w: b.bw || b.s, h: b.bh || b.s }); if (!u.path) { u.st = 'idle'; break; } }
        followPath(u, dt, d.spd);
      }
      break;
    }
    case 'build': {
      const b = G.m.get(u.bid);
      if (!b || b.hp <= 0 || (b.done && b.hp >= BT[b.t].hp)) {
        u.st = 'idle';
        if (nextQueued(u)) break;
        if (b && b.done) afterBuild(u, b);
        else if (u.lastRes) { const r = nearestRes(u.x, u.y, u.lastRes, 14, u.o); if (r) startGather(u, r.id, null); }
        break;
      }
      if (edgeDist(u.x, u.y, b) < 0.85) {
        u.path = null; faceTo(u, b.x + b.s / 2, b.y + b.s / 2); u.anim = 3; u.act = 'build';
        const bd = BT[b.t];
        if (!b.done) {
          const inc = dt / (b.btime || bd.time) * (G.players[b.o] && G.players[b.o].ppl === 0 ? 1.3 : 1);
          b.prog = Math.min(1, b.prog + inc); b.lastProg = G.t;
          b.hp = Math.min(bd.hp, b.hp + bd.hp * inc);
          if (b.prog >= 1) { b.done = true; if (G.players[b.o] && G.players[b.o].stats) G.players[b.o].stats.built++; if (b.tiles) bridgeOpen(b); if (b.t === 'gate') gateOpen(b); updatePop(); FX.built(b); if (typeof UI !== 'undefined') UI.onBuilt(b); }
        } else {
          b.hp = Math.min(bd.hp, b.hp + bd.hp * dt / bd.time * 0.5);   // repair
          if (b.fire > 0) b.fire = Math.max(0, b.fire - dt * 3); // workers at a burning building put the fire out
        }
      } else {
        u.repath -= dt;
        if (!u.path || !u.path.length || u.repath <= 0) {
          u.repath = 2; u.path = findPath(u.x, u.y, { x: b.x, y: b.y, w: b.bw || b.s, h: b.bh || b.s });
          // standing on a corner next to it, where the path search counts it as reached: step right up to the wall
          if (!u.path || !u.path.length) { const W2 = b.bw || b.s, H2 = b.bh || b.s; u.path = [[clamp(u.x, b.x - 0.4, b.x + W2 + 0.4), clamp(u.y, b.y - 0.4, b.y + H2 + 0.4)]]; }
        }
        const ox = u.x, oy = u.y;
        followPath(u, dt, d.spd);
        checkStuck(u, ox, oy, dt, () => { u.path = null; u.repath = 0; });
      }
      break;
    }
  }
}
// workers living in a storehouse: income from nearby resources, more with more workers
// a storehouse with 15 or more settled workers counts every delivery 20% higher
const STORE_BONUS = 1.2;
function dropMult(b) { return b && b.t === 'store' && b.gar && b.gar.length >= 15 ? STORE_BONUS : 1; }
function garTier(n) { return n >= 15 ? 2 : n >= 5 ? 1 : 0; }
// send a unit that just came out of a building to that building's rally point
function toRally(b, u) {
  const rg = b.rg != null && G.m.get(b.rg);
  if (rg && rg.id !== b.id && rg.hp > 0 && rg.done && UT[u.t].role === 'wrk') {
    const pi = rg.t === 'farm' ? freePlot(rg, u) : -1;
    if (pi >= 0) { startGather(u, null, rg.id); u.plot = pi; }
    else if (rg.gar && rg.gar.length < 50) { u.st = 'garrison'; u.bid = rg.id; u.path = null; u.repath = 0; }
    else if (b.rx != null) moveTo(u, b.rx, b.ry, false);
  } else if (b.rx != null) {
    if (b.rr != null && UT[u.t].role === 'wrk' && G.res[b.rr] && G.res[b.rr].a > 0) startGather(u, b.rr, null);
    else moveTo(u, b.rx + (Math.random() - 0.5) * 0.8, b.ry + (Math.random() - 0.5) * 0.8, false);
  }
}
// what a worker was doing when the bell called it in, so it can go straight back afterwards
function jobOf(u) {
  if (u.st === 'gather') return { st: 'gather', rid: u.rid, fid: u.fid, lr: u.lastRes || (u.rid != null && G.res[u.rid] ? G.res[u.rid].t : null) };
  if (u.st === 'build') return { st: 'build', bid: u.bid, bq: (u.bq || []).slice() };
  return null;
}
function backToWork(u, j) {
  u.job = null; if (!j) return false;
  if (j.st === 'build') {
    const ids = [j.bid].concat(j.bq || []).filter(id => { const b = G.m.get(id); return b && b.k === 2 && b.o === u.o && b.hp > 0 && (!b.done || b.hp < BT[b.t].hp); });
    if (ids.length) { startBuild(u, G.m.get(ids[0])); u.bq = ids.slice(1); return true; }
    return false;
  }
  if (j.fid != null) { const f = G.m.get(j.fid); if (f && f.done && f.o === u.o) { const pi = freePlot(f, u); if (pi >= 0) { startGather(u, null, f.id); u.plot = pi; return true; } } }
  if (j.rid != null && G.res[j.rid] && G.res[j.rid].a > 0) { startGather(u, j.rid, null); return true; }
  if (j.lr) { const r = nearestRes(u.x, u.y, j.lr, 25, u.o); if (r) { startGather(u, r.id, null); return true; } }
  return false;
}
function releaseGarrison(b, all) {
  // storehouse and farm residents are outside the population, so only as many come out as there is room for
  const p = G.players[b.o];
  if (b.t !== 'tc' && !all && p) updatePop();
  let room = (b.t === 'tc' || all || !p) ? b.gar.length : Math.max(0, p.cap - p.pop);
  const n = Math.min(room, b.gar.length), keys = b.gar.splice(0, n), jobs = b.garJob ? b.garJob.splice(0, n) : [];
  keys.forEach((k, i) => { const sp = freeSpotNear(b.x + b.s / 2, b.y + b.s / 2, b.s / 2 + 0.8); const u = addUnit(k, b.o, sp[0], sp[1]); if (p && b.t !== 'tc' && !all) p.pop += UT[k].pop; if (u && jobs[i]) backToWork(u, jobs[i]); else if (!all && u) toRally(b, u); });
  if (b.gar.length && typeof UI !== 'undefined' && UI.onGarFull) UI.onGarFull(b);
  return n;
}
function upgradeStore(b) {
  setBlock(b, 0);
  const done = (x, y, sz) => {
    b.t = 'tc'; b.s = sz; b.x = x; b.y = y; b.hp = BT.tc.hp; b.q = []; b.cd = 0; b.upFail = false;
    setBlock(b, 3); pushOut(b); b.resid = (b.resid || 0) + b.gar.length; b.gar = []; updatePop(); // the 50 settled workers live in the new main house for good
    FX.built(b);
    if (typeof UI !== 'undefined' && UI.onUpgrade) UI.onUpgrade(b);
    return true;
  };
  // a 3x3 spot that keeps the storehouse's own ground: free tiles only, so no building, tree or deposit is touched
  for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
    const x = b.x + dx, y = b.y + dy;
    let ok = x >= 0 && y >= 0 && x + 3 <= N && y + 3 <= N;
    for (let j = y; ok && j < y + 3; j++) for (let i = x; i < x + 3; i++) if (G.blk[j * N + i] !== 0) { ok = false; break; }
    if (ok) return done(x, y, 3);
  }
  // no room to grow: it becomes a city centre on its own 2x2 ground, so it changes every time
  return done(b.x, b.y, 2);
}
function nearestResOf(b, rtype, pid) {
  let best = null, bd = 12;
  for (const r of G.res) { if (r.a <= 0 || RT[r.t].r !== rtype || RT[r.t].water) continue; const d = edgeDist(r.x + 0.5, r.y + 0.5, b); if (d < bd) { bd = d; best = r; } }
  return best;
}
function nextQueued(u) {
  while (u.bq && u.bq.length) {
    const nb = G.m.get(u.bq.shift());
    if (nb && nb.hp > 0 && !nb.done) { startBuild(u, nb); return true; }
  }
  u.bq = null;
  // the queue lives with the placed buildings too: take the earliest placed one nobody is building, so nothing is left behind
  // (also when the first builder was killed, or after a save and resume)
  let best = null;
  for (const b of G.ents) {
    if (b.k !== 2 || b.o !== u.o || b.done || b.hp <= 0 || !b.pn || dist(u.x, u.y, b.x + b.s / 2, b.y + b.s / 2) > 30) continue;
    if (G.ents.some(w => w.k === 1 && w !== u && w.o === u.o && w.st === 'build' && w.bid === b.id)) continue;
    if (!best || b.pn < best.pn) best = b;
  }
  if (best) { startBuild(u, best); return true; }
  return false;
}
function afterBuild(u, b) {
  if (b.t === 'farm') { const pi = freePlot(b, u); if (pi >= 0) { startGather(u, null, b.id); u.plot = pi; return; } }
  // go back to work: same kind of resource as before, else whatever is closest
  const want = u.lastRes || null;
  const r = (want && nearestRes(u.x, u.y, want, 14, u.o)) || nearestRes(u.x, u.y, null, BT[b.t].drop ? 8 : 12, u.o);
  if (r) startGather(u, r.id, null);
}
// next resource of the same kind after one runs out or cannot be reached
function nextRes(u, old) {
  const bad = u.bad || [];
  let best = null, bd = 24;
  for (const r of G.res) {
    if (r.a <= 0 || r === old || bad.includes(r.id) || RT[r.t].r !== RT[old.t].r || !!RT[r.t].water !== !!RT[old.t].water) continue;
    const d = dist(old.x, old.y, r.x, r.y) + dist(u.x, u.y, r.x, r.y) * 0.3;
    if (d >= bd) continue;
    if (resFull(r, u)) continue;
    let ok = false;
    for (let j = -1; j <= 1 && !ok; j++) for (let i = -1; i <= 1; i++) if (isFree(r.x + i, r.y + j)) { ok = true; break; }
    if (ok) { bd = d; best = r; }
  }
  if (!best) { // nothing close: look further for the same kind
    const far = nearestRes(u.x, u.y, RT[old.t].r, 40, u.o);
    if (far && far !== old && !bad.includes(far.id) && !resFull(far, u)) best = far;
  }
  return best;
}
function toFarm(u) {
  if (UT[u.t].naval) return false;
  if (u.carry !== 'food' && !(G.res[u.rid] && G.res[u.rid].t === 'berry')) return false;
  const f = G.ents.find(b => b.k === 2 && b.o === u.o && b.t === 'farm' && b.done && freePlot(b, u) >= 0);
  if (f) { const pi = freePlot(f, u); startGather(u, null, f.id); u.plot = pi; return true; }
  return false;
}
function checkStuck(u, ox, oy, dt, fix) {
  if (dist(ox, oy, u.x, u.y) < 0.15 * dt) { u.stuck = (u.stuck || 0) + dt; if (u.stuck > 1.2) { u.stuck = 0; fix(); } }
  else u.stuck = 0;
}
function nearestRes(x, y, type, maxD, pid, okFn) {
  let best = null, bd = maxD;
  for (const r of G.res) {
    if (r.a <= 0 || (type && RT[r.t].r !== type && r.t !== type) || !!RT[r.t].water !== NAV || (okFn && !okFn(r))) continue;
    const d = dist(x, y, r.x + 0.5, r.y + 0.5);
    if (d < bd) {
      // must have a free neighbour
      let ok = false;
      for (let j = -1; j <= 1 && !ok; j++) for (let i = -1; i <= 1; i++) if (isFree(r.x + i, r.y + j)) { ok = true; break; }
      if (ok) { bd = d; best = r; }
    }
  }
  return best;
}
function nearestDrop(u) {
  let best = null, bd = 1e9;
  for (const b of G.ents) {
    if (b.k !== 2 || b.o !== u.o || !b.done || (UT[u.t].naval ? !BT[b.t].dock : !BT[b.t].drop)) continue;
    const d = edgeDist(u.x, u.y, b); if (d < bd) { bd = d; best = b; }
  }
  return best;
}
function updFarm(u, d, p, dt) {
  const f = G.m.get(u.fid);
  if (!f || !f.done || f.hp <= 0 || !f.plots || !f.plots.length) { u.st = 'idle'; u.fid = null; return; }
  if (u.plot == null || u.plot >= f.plots.length) { const pi = freePlot(f, u); if (pi < 0) { u.st = 'idle'; u.fid = null; return; } u.plot = pi; }
  const [px, py] = f.plots[u.plot];
  const pz = plotSize(f);
  if (u.fx == null || u.fpid !== f.id + '/' + u.plot) { u.fpid = f.id + '/' + u.plot; u.fx = px + 0.3 + Math.random() * (pz - 0.6); u.fy = py + 0.3 + Math.random() * (pz - 0.6); u.path = null; u.ft = 4 + Math.random() * 4; }
  if (dist(u.x, u.y, u.fx, u.fy) > 0.25) {
    if (!u.path || !u.path.length) { u.path = findPath(u.x, u.y, { x: Math.floor(u.fx), y: Math.floor(u.fy) }); u.path.push([u.fx, u.fy]); }
    const ox = u.x, oy = u.y; followPath(u, dt, d.spd);
    checkStuck(u, ox, oy, dt, () => { u.fx = null; });
    return;
  }
  u.anim = 3; u.act = 'farm'; u.carry = 'food';
  u.ft -= dt; if (u.ft <= 0) u.fx = null; // move to another spot on the plot now and then
  const amt = GATHER.farm * (1 + 0.08 * p.e) * farmMult(f) * gatMul(p) * (1 + 0.15 * (p.tech.frm || 0)) * (1 - 0.4 * seasonLook(G.t).snow) * dt;
  u.carryA += amt;
  if (u.carryA >= 5) { if (p.ppl === 1) u.carryA *= 1.15; p.res.food += u.carryA; addGath(p, 'food', u.carryA); u.carryA = 0; u.dropFx = G.t; }
  f.crops = f.crops || []; f.crops[u.plot] = Math.min(1, (f.crops[u.plot] || 0) + dt * 0.03);
}
function updGather(u, d, p, dt) {
  if (u.fid != null) { updFarm(u, d, p, dt); return; }
  const cap = 10 + 2 * p.e;
  let src = null, rtype;
  if (u.fid != null) { src = G.m.get(u.fid); rtype = 'food'; if (!src || !src.done) { u.st = 'idle'; return; } }
  else {
    src = G.res[u.rid];
    if (!src || src.a <= 0) {
      const old = src;
      const nr = old ? nextRes(u, old) : null;
      if (nr && u.ph !== 'ret') { u.rid = nr.id; u.path = null; src = nr; u.slotR = null; }
      else if (u.ph !== 'ret') { if (u.carryA > 0) { u.ph = 'ret'; u.path = null; } else if (!toFarm(u)) u.st = 'idle'; return; }
      else if (nr) { u.rid = nr.id; src = nr; u.slotR = null; }
    }
    rtype = src ? RT[src.t].r : u.carry;
    if (src && RT[src.t].cap && u.slotR !== src.id) {
      if (takeSlot(u, src) < 0) {
        // this one is full: the nearest deposit of the same kind that still has a free place, never one that is full too
        let nr = nextRes(u, src), n = 0; const skip = [];
        while (nr && RT[nr.t].cap && takeSlot(u, nr) < 0 && n++ < 5) { skip.push(nr.id); u.bad = (u.bad || []).concat(nr.id); nr = nextRes(u, src); }
        u.bad = (u.bad || []).filter(id => !skip.includes(id));
        if (nr && (!RT[nr.t].cap || u.slotR === nr.id)) { u.rid = nr.id; src = nr; u.path = null; }
        else { u.slotR = null; if (u.carryA > 0 && u.ph !== 'ret') { u.ph = 'ret'; u.path = null; } else if (u.ph !== 'ret') { u.st = 'idle'; return; } else return; }
      }
    }
  }
  const sp = u.fid == null && src && u.slotR === src.id && RT[src.t].cap ? slotPt(src, u.slot) : null;
  if (u.ph === 'to') {
    const near = u.fid != null ? edgeDist(u.x, u.y, src) < 0.8 : sp ? dist(u.x, u.y, sp[0], sp[1]) < 0.3 : resDist(u.x, u.y, src) < 0.8;
    if (near && sp && slotClash(u, src)) { u.slotR = null; return; } // someone else holds this place: find another next tick
    if (near) { u.ph = 'work'; u.path = null; }
    else {
      u.repath -= dt;
      if (!u.path || !u.path.length || u.repath <= 0) {
        u.repath = 3;
        if (sp && (slotClash(u, src) || !isFree(Math.floor(sp[0]), Math.floor(sp[1])))) { u.slotR = null; u.path = null; return; } // place taken twice or built over: take another
        if (sp) { u.path = findPath(u.x, u.y, { x: Math.floor(sp[0]), y: Math.floor(sp[1]) }); u.path.push([sp[0], sp[1]]); }
        else u.path = u.fid != null ? findPath(u.x, u.y, { x: src.x, y: src.y, w: src.s, h: src.s }) : findPath(u.x, u.y, { x: src.x, y: src.y, w: 1, h: 1 });
      }
      const ox = u.x, oy = u.y;
      const arrived = followPath(u, dt, d.spd);
      if (arrived && u.fid == null && (sp ? dist(u.x, u.y, sp[0], sp[1]) >= 0.3 : resDist(u.x, u.y, src) >= 0.8)) { u.miss = (u.miss || 0) + 1; if (sp) u.slotR = null; } // that place can't be reached: take another
      checkStuck(u, ox, oy, dt, () => { u.path = null; u.repath = 0; u.miss = (u.miss || 0) + 1; });
      if (u.miss >= 3 && u.fid == null) {
        u.miss = 0; u.bad = u.bad || []; u.bad.push(src.id); if (u.bad.length > 6) u.bad.shift();
        const nr = nextRes(u, src);
        if (nr) { u.rid = nr.id; u.path = null; u.repath = 0; u.slotR = null; } else if (!toFarm(u)) u.st = 'idle';
      }
    }
  } else if (u.ph === 'work') {
    u.miss = 0;
    const [cx, cy] = u.fid != null ? [src.x + src.s / 2, src.y + src.s / 2] : [src.x + 0.5, src.y + 0.5];
    faceTo(u, cx, cy); u.anim = 3; u.act = u.fid != null ? 'farm' : (src.t === 'berry' ? 'food' : rtype);
    if (u.carry !== rtype) { u.carry = rtype; u.carryA = 0; }
    let rate = (u.fid != null ? GATHER.farm : GATHER[rtype]) * (1 + 0.08 * p.e) * (rtype === 'food' && p.ppl === 1 ? 1.15 : 1) * (src && src.t === 'fish' && p.ppl === 4 ? 1.25 : 1);
    if ((u.bonusT = (u.bonusT || 0) - dt) <= 0) { u.bonusT = 2; u.bonus = 1; } // the storehouse's 15-resident bonus now counts at delivery instead (STORE_BONUS)
    rate *= (u.bonus || 1) * gatMul(p);
    let amt = rate * dt;
    if (u.fid == null) { amt = Math.min(amt, src.a); src.a -= amt; G.resChanged.add(src.id); if (src.a <= 0.001) depleteRes(src); }
    u.carryA += amt;
    if (u.carryA >= cap || (u.fid == null && src.a <= 0)) {
      // a drop-off right next to the worker: hand it in without walking
      let dp = nearestDrop(u);
      // a storehouse built right against the deposit takes it in: every worker on that deposit stays and keeps working
      if (u.fid == null && src && !(dp && edgeDist(u.x, u.y, dp) < 1.05)) { const sd = dropBeside(src, u.o); if (sd) dp = sd; }
      if (dp && (edgeDist(u.x, u.y, dp) < 1.05 || (u.fid == null && src && dp === dropBeside(src, u.o)))) {
        const a2 = Math.floor(u.carryA * 10 * dropMult(dp)) / 10; p.res[u.carry] += a2; addGath(p, u.carry, a2); u.carryA = 0; u.dropFx = G.t; u.dropB = dropMult(dp) > 1 ? G.t : 0;
        if (u.fid == null && src.a <= 0) { u.ph = 'to'; u.path = null; }
      } else { u.ph = 'ret'; u.path = null; u.repath = 0; }
    }
  } else if (u.ph === 'ret') {
    let dp = u.drop != null ? G.m.get(u.drop) : null;
    if (!dp || dp.hp <= 0) { dp = nearestDrop(u); u.drop = dp ? dp.id : null; }
    if (!dp) { u.st = 'idle'; return; }
    if (edgeDist(u.x, u.y, dp) < 0.85) {
      const amt = Math.floor(u.carryA * 10 * dropMult(dp)) / 10;
      p.res[u.carry] += amt; addGath(p, u.carry, amt); u.dropB = dropMult(dp) > 1 ? G.t : 0;
      u.carryA = 0; u.ph = 'to'; u.path = null; u.drop = null; u.repath = 0;
      if (u.fid == null && (!src || src.a <= 0)) {
        const nr = src ? nextRes(u, src) : null;
        if (nr) u.rid = nr.id; else if (!toFarm(u)) u.st = 'idle';
      }
    } else {
      u.repath -= dt;
      if (!u.path || !u.path.length || u.repath <= 0) { u.repath = 3; u.path = findPath(u.x, u.y, { x: dp.x, y: dp.y, w: dp.s, h: dp.s }); }
      const ox = u.x, oy = u.y;
      followPath(u, dt, d.spd);
      checkStuck(u, ox, oy, dt, () => { u.path = null; u.repath = 0; });
    }
  }
}
function depleteRes(r) {
  r.a = 0;
  G.blk[r.y * N + r.x] = 0; G.resAt[r.y * N + r.x] = -1;
  G.resChanged.add(r.id);
  if (typeof R !== 'undefined') R.terrainDirty = true;
}

function updBuilding(b, dt) {
  const d = BT[b.t], p = G.players[b.o];
  if (!b.done) return;
  if (b.t === 'store' && b.gar.length) {
    b.tk += dt;
    if (b.tk >= 1) {
      b.tk -= 1;
      const n = b.gar.length, rate = [0.15, 0.25, 0.35][garTier(n)] * (1 + 0.08 * p.e);
      let want = n * rate;
      const cx = b.x + b.s / 2, cy = b.y + b.s / 2;
      while (want > 0.001) {
        const r = nearestRes(cx, cy, null, 7, b.o); if (!r) break;
        const take = Math.min(want, r.a); r.a -= take; want -= take;
        const got = take * dropMult(b); p.res[RT[r.t].r] += got; addGath(p, RT[r.t].r, got); G.resChanged.add(r.id);
        if (r.a <= 0.001) depleteRes(r);
      }
      if (b.upFail && b.gar.length >= 50) upgradeStore(b);
    }
  }
  if (b.q.length) {
    const key = b.q[0];
    if (p.pop + UT[key].pop <= p.cap) {
      b.qt -= dt * (b.resid && UT[key].role === 'wrk' ? 2 : 1); // residents help: workers come out twice as fast
      if (b.qt <= 0) {
        b.q.shift();
        NAV = !!UT[key].naval; AIR = !!UT[key].air; PO = b.o; const sp = freeSpotNear(b.x + b.s / 2, b.y + b.s / 2, b.s / 2 + 0.8); NAV = false; AIR = false; PO = -9;
        const u = addUnit(key, b.o, sp[0], sp[1]);
        p.pop += UT[key].pop; const S = p.stats; if (S) { if (UT[key].role === 'wrk' || UT[key].role === 'fsh') S.wrk++; else S.army++; }
        toRally(b, u);
        if (UT[key].role === 'fsh' && u.st === 'idle') { NAV = true; const fr = nearestRes(u.x, u.y, 'fish', 30, u.o); if (fr) startGather(u, fr.id, null); NAV = false; } // new boats start fishing
        if (b.q.length) b.qt = UT[b.q[0]].time;
        if (typeof UI !== 'undefined') UI.onTrained(u);
      }
    } else b.popBlocked = true;
  }
  if (b.rsT > 0) { b.rsT -= dt; if (b.rsT <= 0) { b.rsT = 0; const was = upMul(p, Object.keys(UPG).find(r => UPG[r] === b.rsK)); p.tech[b.rsK] = (p.tech[b.rsK] || 0) + 1; if (TECH[b.rsK].max) for (const u of G.ents) if (u.k === 1 && u.o === b.o && UPG[UT[u.t].role] === b.rsK) u.hp *= upMul(p, UT[u.t].role) / was; if (typeof UI !== 'undefined') UI.onTech(b.o, b.rsK); } }
  if (b.t === 'farm' && p.e >= 5 && b.plots) { // in the space age the fields tend themselves
    p.res.food += 0.3 * b.plots.length * dt; addGath(p, 'food', 0.3 * b.plots.length * dt); b.crops = b.crops || []; for (let i = 0; i < b.plots.length; i++) b.crops[i] = Math.min(1, (b.crops[i] || 0) + dt * 0.02);
  }
  if (b.t === 'wonder') { b.wt = (b.wt || 0) + dt; if (b.wt >= WONDER_TIME && !G.winner) wonderWin(b.o); }
  if (b.upT > 0) { b.upT -= dt; if (b.upT <= 0) { b.upT = 0; b.lv = (b.lv || 0) + 1; FX.built(b); if (typeof UI !== 'undefined') UI.onBuilt(b, true); } }
  if (d.atk) {
    b.cd -= dt; b.scan -= dt;
    if (b.cd <= 0 && b.scan <= 0) {
      b.scan = 0.4;
      const cx = b.x + b.s / 2, cy = b.y + b.s / 2;
      const up = TOWER_UP[b.lv || 0];
      const rng = d.rng + (up ? up.rng : 0) + b.s / 2;
      let best = null, bd = rng;
      const ft = b.ftgt != null && G.m.get(b.ftgt);
      if (ft && ft.hp > 0 && (ft.k === 2 ? edgeDist(cx, cy, ft) + b.s / 2 : dist(cx, cy, ft.x, ft.y)) <= rng) best = ft;
      else {
        if (b.ftgt != null && (!ft || ft.hp <= 0)) b.ftgt = null;
        nearUnits(cx, cy, bd, u => { if (!allied(u.o, b.o) && !spyHidden(u, b.o)) { const dd = dist(cx, cy, u.x, u.y); if (dd < bd) { bd = dd; best = u; } } });
        if (!best) for (const e2 of G.ents) { // no soldiers near: shoot enemy buildings in range
          if (e2.k !== 2 || allied(e2.o, b.o) || e2.o < 0 || e2.hp <= 0) continue;
          const dd = edgeDist(cx, cy, e2) + b.s / 2; if (dd < bd) { bd = dd; best = e2; }
        }
      }
      if (best) {
        b.cd = d.cd;
        shoot({ k: 2, x: b.x, y: b.y, s: b.s, t: b.t, id: b.id, o: b.o }, best, b.t === 'tower' ? towerKind(b, p.e) : PROJ.tower[p.e], d.atk * (1 + 0.35 * p.e) * (up ? up.dmg : 1) * (b.t === 'tc' && b.gar ? 1 + 0.12 * Math.min(25, b.gar.length) : 1), 'tower', up && up.splash ? up.splash : 0);
      }
    }
  }
}

// ---- unit separation ----
function separate(dt) {
  for (const a of G.ents) {
    if (a.k !== 1) continue;
    const ra = UT[a.t].big ? 0.42 : 0.28, an = !!UT[a.t].naval, aa = !!UT[a.t].air;
    NAV = an; AIR = aa; PO = a.o;
    nearUnits(a.x, a.y, 1, b => {
      if (b === a || b.id < a.id || !!UT[b.t].naval !== an || !!UT[b.t].air !== aa) return;
      const rb = UT[b.t].big ? 0.42 : 0.28, min = ra + rb;
      let dx = b.x - a.x, dy = b.y - a.y; const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) return;
      let d = Math.sqrt(d2);
      if (d < 0.001) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d = Math.sqrt(dx * dx + dy * dy); }
      const push = (min - d) * 0.5 * Math.min(1, dt * 10);
      const am = a.st === 'idle' || (a.st === 'gather' && a.ph === 'work') ? 1 : 0.5;
      const bm = b.st === 'idle' || (b.st === 'gather' && b.ph === 'work') ? 1 : 0.5;
      const ux = dx / d, uy = dy / d;
      nudge(a, -ux * push * am, -uy * push * am);
      nudge(b, ux * push * bm, uy * push * bm);
    });
    // keep out of blocked tiles
    const tx = Math.floor(a.x), ty = Math.floor(a.y);
    if (!isFree(tx, ty)) { const p = freeSpotNear(a.x, a.y, 0.5); a.x = p[0]; a.y = p[1]; a.path = null; }
  }
  NAV = false; AIR = false; PO = -9;
}
function nudge(u, dx, dy) {
  const nx = u.x + dx, ny = u.y + dy;
  if (isFree(Math.floor(nx), Math.floor(u.y))) u.x = clamp(nx, 0.2, N - 0.2);
  if (isFree(Math.floor(u.x), Math.floor(ny))) u.y = clamp(ny, 0.2, N - 0.2);
}

// ---- visual effects (local only) ----
const FX = {
  list: [],
  add(p) { if (this.list.length < 400) this.list.push(p); },
  death(e) {
    const [x, y] = entCenter(e);
    if (e.k === 2) { for (let i = 0; i < 24; i++) this.add({ k: 'smoke', x: x + (Math.random() - 0.5) * e.s, y: y + (Math.random() - 0.5) * e.s, h: Math.random() * 20, t: 0, d: 1.5 + Math.random() }); this.add({ k: 'rubble', x, y, s: e.s, t: 0, d: 12 }); SND.play('crash', x, y); }
    else { this.add({ k: 'corpse', x, y, o: e.o, big: UT[e.t].big, t: 0, d: 6, f: e.f, u: e.t }); if (UT[e.t].big) this.boom(x, y, 'cannon'); }
  },
  boom(x, y, kind) {
    const n = kind === 'rock' ? 8 : 14;
    for (let i = 0; i < n; i++) this.add({ k: kind === 'plasma' ? 'spark' : 'fire', x, y, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, h: 4, vh: 20 + Math.random() * 30, t: 0, d: 0.5 + Math.random() * 0.4 });
    this.add({ k: 'ring', x, y, t: 0, d: 0.4 });
    SND.play('boom', x, y);
  },
  hit(x, y, kind) {
    if (kind === 'melee') { this.add({ k: 'spark', x, y, vx: 0, vy: 0, h: 12, vh: 10, t: 0, d: 0.25 }); SND.play('clash', x, y); }
    else if (kind === 'bullet' || kind === 'ball' || kind === 'laser') this.add({ k: 'spark', x, y, vx: 0, vy: 0, h: 12, vh: 5, t: 0, d: 0.2 });
  },
  splash(x, y) { for (let i = 0; i < 10; i++) this.add({ k: 'dust', x: x + (Math.random() - 0.5) * 0.6, y: y + (Math.random() - 0.5) * 0.6, h: 0, t: 0, d: 0.8 }); this.add({ k: 'ring', x, y, t: 0, d: 0.6 }); },
  built(b) { for (let i = 0; i < 12; i++) this.add({ k: 'dust', x: b.x + Math.random() * b.s, y: b.y + Math.random() * b.s, h: 0, t: 0, d: 1 }); SND.play('built', b.x, b.y); },
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]; p.t += dt;
      if (p.vx != null) { p.x += p.vx * dt * 0.5; p.y += p.vy * dt * 0.5; }
      if (p.vh != null) { p.h += p.vh * dt; p.vh -= 60 * dt; if (p.h < 0) p.h = 0; }
      if (p.k === 'chip') { p.x += p.vx * dt; p.y += p.vy * dt; }
      if (p.t >= p.d) this.list.splice(i, 1);
    }
  },
};

// ---- sound effects (generated in the browser) and voices (Georgian from the files in voice/ka/, the made-up tongue generated here) ----
const SND = {
  ctx: null, on: true, vol: 0.8, last: {}, master: null, noiseBuf: null, amb: null,
  init() {
    try {
      if (!this.ctx) {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.master = this.ctx.createGain(); this.master.gain.value = this.on ? this.vol : 0;
        const comp = this.ctx.createDynamicsCompressor(); this.master.connect(comp); comp.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 1.5, b = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = b;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      this.ambient();
    } catch (e) { this.ctx = null; }
    this.ttsWarm();
    if (this.vMode === 'ka') this.kaLoad();
  },
  setVol(v) { this.vol = v; this.on = v > 0; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); if (!this.on) this.hush(); },
  // pan and volume from the position on screen
  place(x, y) {
    if (x == null || typeof R === 'undefined' || !R.W) return { v: 1, p: 0 };
    const [sx, sy] = R.toScreen(x, y);
    const dx = (sx - R.W / 2) / (R.W / 2), dy = (sy - R.H / 2) / (R.H / 2);
    const d = Math.hypot(dx, dy);
    return { v: clamp(1.25 - d * 0.6, 0, 1) * clamp(R.cam.z / 1.2, 0.6, 1.2), p: clamp(dx * 0.7, -0.9, 0.9) };
  },
  out(vol, pan) {
    const c = this.ctx, g = c.createGain(); g.gain.value = vol;
    if (c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.master); } else g.connect(this.master);
    return g;
  },
  // filtered noise burst; att = attack time (default 5 ms)
  noise(t0, dur, vol, type, f, q, dst, f2, att) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t0); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + dur); fl.Q.value = q || 1;
    const a = Math.min(att || 0.005, dur * 0.5);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(fl); fl.connect(g); g.connect(dst); s.start(t0, Math.random() * Math.max(0, 1.1 - dur)); s.stop(t0 + dur + 0.05);
  },
  tone(t0, dur, f1, f2, type, vol, dst, attack) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f1, t0); if (f2 && f2 !== f1) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + (attack || 0.005)); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dst); o.start(t0); o.stop(t0 + dur + 0.05);
  },
  // a struck body: a few decaying partials (ratios r, each quieter and shorter than the last)
  strike(t0, f, rs, dur, vol, dst) { rs.forEach((r, i) => this.tone(t0, dur / (1 + i * 0.7), f * r * (0.99 + Math.random() * 0.02), f * r * 0.995, 'sine', vol / (1 + i * 1.3), dst, 0.002)); },
  // a horn blast: buzzy tone through a soft filter, slow attack, small vibrato
  horn(t0, dur, f, vol, dst, bright) {
    const c = this.ctx, fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(bright * 0.5, t0); fl.frequency.linearRampToValueAtTime(bright, t0 + 0.12); fl.frequency.linearRampToValueAtTime(bright * 0.6, t0 + dur); fl.Q.value = 2; fl.connect(dst);
    [1, 1.004, 1.5].forEach((m, i) => {
      const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * m * 0.97, t0); o.frequency.linearRampToValueAtTime(f * m, t0 + 0.08);
      const v = i === 2 ? vol * 0.25 : vol * 0.5;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(v, t0 + 0.07); g.gain.setValueAtTime(v, t0 + dur - 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(fl); o.start(t0); o.stop(t0 + dur + 0.05);
    });
  },
  splash(t0, vol, dst) { this.noise(t0, 0.45, vol, 'lowpass', 1600, 0.8, dst, 300, 0.04); this.noise(t0 + 0.05, 0.25, vol * 0.4, 'bandpass', 3200, 1.5, dst, 1500, 0.02); },
  creak(t0, vol, dst) { // old timber: a few rough, wandering low tones
    for (let i = 0; i < 3; i++) { const f = 70 + Math.random() * 60, s = t0 + i * (0.05 + Math.random() * 0.06); this.tone(s, 0.09, f, f * (0.8 + Math.random() * 0.5), 'sawtooth', vol * 0.25, dst, 0.01); }
    this.noise(t0, 0.2, vol * 0.25, 'bandpass', 700, 4, dst, 500, 0.03);
  },
  ambient() {
    if (this.amb || !this.ctx) return;
    const c = this.ctx;
    // soft wind bed
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 380;
    const g = c.createGain(); g.gain.value = 0.018;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 0.012; lfo.connect(lg); lg.connect(g.gain); lfo.start();
    s.connect(fl); fl.connect(g); g.connect(this.master); s.start();
    this.amb = { s, g };
    // birds now and then: quick gliding chirps, each bird with its own song
    const bird = () => {
      if (!this.ctx) return;
      if (this.on && typeof MODE !== 'undefined' && MODE !== 'demo' && Math.random() < 0.7) {
        const t0 = c.currentTime + 0.05, dst = this.out(0.045, (Math.random() - 0.5) * 1.4), n = 2 + Math.floor(Math.random() * 4), f = 2300 + Math.random() * 1800, up = Math.random() < 0.5;
        let t = t0;
        for (let i = 0; i < n; i++) {
          const d = 0.045 + Math.random() * 0.05, ff = f * (1 + (Math.random() - 0.5) * 0.12);
          this.tone(t, d, up ? ff * 0.8 : ff * 1.25, up ? ff * 1.25 : ff * 0.8, 'sine', 0.5, dst, 0.008);
          t += d + 0.03 + Math.random() * 0.06;
        }
        if (Math.random() < 0.4) this.tone(t + 0.05, 0.22, f * 0.9, f * 0.7, 'sine', 0.35, dst, 0.02); // a longer closing note
      }
      setTimeout(bird, 5000 + Math.random() * 9000);
    };
    setTimeout(bird, 4000);
  },
  play(kind, x, y) {
    if (!this.on || !this.ctx || this.ctx.state !== 'running') return;
    const c = this.ctx, now = c.currentTime, rnd = (a, b) => a + Math.random() * (b - a);
    const gap = { chop: 0.05, mine: 0.16, mineg: 0.22, hammer: 0.05, clash: 0.04, arrow: 0.04, gun: 0.04, step: 0.1, forage: 0.06 }[kind] || 0.08;
    if (this.last[kind] && now - this.last[kind] < gap) return;
    const pl = this.place(x, y);
    if (pl.v < 0.05) return;
    this.last[kind] = now;
    const t = now + 0.005, o = this.out(pl.v, pl.p);
    switch (kind) {
      case 'click': this.tone(t, 0.04, 1500, 1000, 'triangle', 0.1, o); this.noise(t, 0.015, 0.06, 'highpass', 4000, 1, o); break;
      case 'select': this.tone(t, 0.06, 660, 660, 'triangle', 0.14, o); this.tone(t + 0.06, 0.08, 990, 990, 'triangle', 0.11, o); break;
      case 'order': this.tone(t, 0.04, 880, 860, 'triangle', 0.09, o); this.tone(t + 0.045, 0.08, 587, 580, 'triangle', 0.12, o); break;
      case 'chop': { // axe into wood: a bite, then the trunk's hollow knock
        this.noise(t, 0.016, 0.4, 'bandpass', 2600, 1, o);
        this.noise(t, 0.07, 0.45, 'bandpass', rnd(600, 900), 3, o, 400);
        const f = rnd(170, 250); this.tone(t, 0.14, f, f * 0.92, 'sine', 0.38, o, 0.002); this.tone(t, 0.06, f * 2.3, f * 2.1, 'sine', 0.12, o, 0.002);
        if (Math.random() < 0.25) this.noise(t + 0.05, 0.08, 0.06, 'highpass', 3500, 1, o); // a chip flies off
        break;
      }
      case 'mine': { // pick on rock (stone, iron): a dull click, a short low ring, a few falling grains; quieter than before
        this.noise(t, 0.012, 0.22, 'bandpass', 2400, 1, o);
        this.noise(t, 0.05, 0.16, 'bandpass', rnd(900, 1300), 1.2, o);
        this.strike(t, rnd(1100, 1400), [1, 1.47, 2.09], 0.07, 0.04, o);
        this.tone(t, 0.07, 130, 85, 'triangle', 0.16, o, 0.002);
        if (Math.random() < 0.5) this.noise(t + rnd(0.05, 0.28), 0.02, rnd(0.02, 0.04), 'bandpass', rnd(1800, 2600), 1, o);
        break;
      }
      case 'mineg': { // pick on gold ore: soft and low, no sharp ring
        this.noise(t, 0.014, 0.1, 'lowpass', 1800, 0.7, o);
        this.tone(t, 0.09, rnd(420, 520), 380, 'sine', 0.06, o, 0.003);
        this.tone(t, 0.07, 120, 85, 'triangle', 0.12, o, 0.002);
        break;
      }
      case 'hammer': { // hammer on a beam: knock and a little click
        const f = rnd(400, 520); this.tone(t, 0.055, f, f * 0.82, 'triangle', 0.32, o, 0.002);
        this.tone(t, 0.1, rnd(170, 210), 150, 'sine', 0.3, o, 0.002);
        this.noise(t, 0.012, 0.28, 'highpass', 3500, 1, o);
        break;
      }
      case 'forage': for (let i = 0; i < 3; i++) this.noise(t + i * rnd(0.03, 0.07), rnd(0.05, 0.09), rnd(0.05, 0.1), 'bandpass', rnd(3000, 5000), 1, o); break;
      case 'clash': { // blade on blade: bright inharmonic ring and a scrape; now and then a shield takes the blow
        this.noise(t, 0.05, 0.3, 'highpass', 3000, 1, o);
        this.strike(t, rnd(700, 1100), [1, 2.76, 5.4, 8.93], 0.42, 0.14, o);
        if (Math.random() < 0.35) { this.tone(t + 0.01, 0.1, rnd(120, 160), 85, 'triangle', 0.3, o, 0.002); this.noise(t + 0.01, 0.08, 0.25, 'lowpass', 700, 1, o); }
        break;
      }
      case 'arrow': // the string's twang, then the shaft hissing away
        this.tone(t, 0.07, rnd(190, 230), 170, 'triangle', 0.07, o, 0.002);
        this.noise(t + 0.01, 0.24, 0.09, 'bandpass', 2200, 3, o, 700, 0.04);
        break;
      case 'sling': this.noise(t, 0.18, 0.1, 'bandpass', 500, 2, o, 1300, 0.08); this.noise(t + 0.15, 0.12, 0.12, 'bandpass', 1500, 3, o, 600, 0.02); break;
      case 'gun': // crack, body, and a short echo
        this.noise(t, 0.035, 0.55, 'highpass', 1500, 0.7, o);
        this.noise(t, 0.3, 0.55, 'lowpass', 2200, 0.7, o, 250);
        this.tone(t, 0.12, 120, 50, 'sine', 0.35, o, 0.002);
        this.noise(t + 0.18, 0.4, 0.1, 'lowpass', 800, 0.7, o, 200, 0.03);
        break;
      case 'laser': this.tone(t, 0.18, 1800, 300, 'sawtooth', 0.11, o); this.tone(t, 0.18, 1810, 310, 'square', 0.04, o); break;
      case 'catapult': // the arm's creak and thump, the stone whooshing off
        this.creak(t, 0.5, o);
        this.tone(t + 0.12, 0.15, 110, 65, 'triangle', 0.32, o, 0.003); this.noise(t + 0.12, 0.12, 0.3, 'lowpass', 500, 1, o);
        this.noise(t + 0.15, 0.4, 0.14, 'bandpass', 650, 2, o, 250, 0.06);
        break;
      case 'cannon': case 'boom': { // deep blast, long rumble, a far echo; an explosion also throws debris
        this.noise(t, 0.05, 0.5, 'bandpass', 1200, 0.8, o);
        this.tone(t, 0.7, 70, 28, 'sine', 0.85, o, 0.004);
        this.noise(t, 1.2, 0.8, 'lowpass', 600, 0.7, o, 60, 0.008);
        this.noise(t + 0.35, 0.9, 0.18, 'lowpass', 320, 0.7, o, 80, 0.05);
        if (kind === 'boom') for (let i = 0; i < 4; i++) this.noise(t + rnd(0.15, 0.7), 0.04, rnd(0.06, 0.14), 'bandpass', rnd(900, 2500), 2, o);
        break;
      }
      case 'rocket': this.noise(t, 0.6, 0.32, 'bandpass', 900, 0.8, o, 2600, 0.03); for (let i = 0; i < 4; i++) this.noise(t + rnd(0, 0.5), 0.02, 0.08, 'highpass', 3000, 1, o); break;
      case 'crash': { // a building comes down: rumble, cracking beams, falling pieces, settling dust
        this.noise(t, 1.5, 0.8, 'lowpass', 420, 0.7, o, 70, 0.02);
        for (let i = 0; i < 6; i++) this.noise(t + rnd(0, 0.8), rnd(0.03, 0.06), rnd(0.15, 0.3), 'bandpass', rnd(1500, 3000), 2, o);
        for (let i = 0; i < 4; i++) { const s = t + rnd(0.2, 1.1), f = rnd(90, 200); this.tone(s, 0.12, f, f * 0.7, 'triangle', rnd(0.15, 0.3), o, 0.002); }
        this.noise(t + 0.4, 1.0, 0.07, 'lowpass', 2500, 0.7, o, 900, 0.3);
        break;
      }
      case 'board': { // feet on planks and a creak of the hull
        for (let i = 0; i < 3; i++) { const f = rnd(180, 260); this.tone(t + i * 0.09, 0.05, f, f * 0.8, 'triangle', 0.12, o, 0.002); }
        this.tone(t + 0.12, 0.35, rnd(90, 130), rnd(150, 190), 'sawtooth', 0.025, o, 0.05); break;
      }
      case 'door': { // a wooden door opening and shutting
        this.tone(t, 0.25, rnd(300, 380), rnd(420, 520), 'sawtooth', 0.02, o, 0.04); this.tone(t + 0.28, 0.08, 120, 80, 'triangle', 0.2, o, 0.002); this.noise(t + 0.28, 0.04, 0.12, 'lowpass', 900, 0.7, o); break;
      }
      case 'built': // the last two knocks, then a small bell
        this.tone(t, 0.06, 470, 390, 'triangle', 0.18, o, 0.002); this.tone(t, 0.1, 190, 150, 'sine', 0.16, o, 0.002);
        this.tone(t + 0.17, 0.06, 450, 370, 'triangle', 0.2, o, 0.002); this.tone(t + 0.17, 0.1, 180, 145, 'sine', 0.18, o, 0.002);
        this.strike(t + 0.36, 880, [1, 2.0, 2.76, 5.4], 1.2, 0.08, o);
        break;
      case 'trained': // machines and others with no voice: a solid clunk and a short two-note call
        this.tone(t, 0.1, 160, 90, 'triangle', 0.12, o, 0.002); this.noise(t, 0.05, 0.07, 'lowpass', 900, 1, o);
        this.tone(t + 0.1, 0.14, 392, 392, 'triangle', 0.05, o, 0.02); this.tone(t + 0.22, 0.2, 523, 523, 'triangle', 0.045, o, 0.02);
        break;
      case 'motor': { // an engine starting up
        const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 500; fl.connect(o);
        this.tone(t, 0.5, 45, 85, 'sawtooth', 0.18, fl, 0.05); this.tone(t, 0.5, 47, 88, 'square', 0.07, fl, 0.05);
        this.noise(t, 0.45, 0.1, 'bandpass', 400, 1, o, 900, 0.05);
        break;
      }
      case 'creak': this.creak(t, 0.7, o); this.tone(t + 0.15, 0.1, 140, 100, 'triangle', 0.15, o, 0.002); break;
      case 'ship': this.creak(t, 0.5, o); this.splash(t + 0.05, 0.25, o); break;
      case 'shipout': this.horn(t, 0.7, 147, 0.16, o, 900); this.splash(t + 0.1, 0.3, o); break;
      case 'steamer': this.horn(t, 0.8, 110, 0.17, o, 600); this.horn(t, 0.8, 139, 0.1, o, 600); this.splash(t + 0.1, 0.2, o); break;
      case 'epoch': {
        const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(800, t); fl.frequency.linearRampToValueAtTime(3500, t + 0.8); fl.connect(o);
        [[262, 0], [330, 0.18], [392, 0.36], [523, 0.54], [392, 0.54], [659, 0.54]].forEach(([f, d]) => { this.tone(t + d, d === 0.54 ? 1.6 : 0.4, f, f, 'sawtooth', 0.09, fl, 0.03); this.tone(t + d, d === 0.54 ? 1.6 : 0.4, f * 1.005, f * 1.005, 'sawtooth', 0.05, fl, 0.03); });
        this.noise(t + 0.54, 1.2, 0.15, 'lowpass', 400, 0.7, o, 60);
        break;
      }
      case 'alert': this.horn(t, 0.5, 147, 0.14, o, 1100); this.horn(t + 0.6, 0.75, 147, 0.14, o, 1100); this.horn(t + 0.6, 0.75, 220, 0.08, o, 1100); break; // a war horn, twice
      case 'victory': [523, 659, 784, 1046].forEach((f, i) => this.tone(t + i * 0.2, 0.9, f, f, 'triangle', 0.16, o, 0.02)); break;
      case 'defeat': [392, 349, 311, 262].forEach((f, i) => this.tone(t + i * 0.3, 0.8, f, f, 'triangle', 0.14, o, 0.02)); break;
    }
  },

  // ---------- voices: Georgian (ready-made sound files, the default) or „იმპერიული“, a tongue made up for this game ----------
  // Each situation has its own short phrases. Gather phrases name the resource.
  // The made-up words are kept apart from English voice commands (exit, stop, end, quit, cancel, hey, OK, close).
  LANG: {
    out: ['Lumbaru!', 'Zoka, zoka!', 'Elumbe!', 'Teyo nambi!', 'Noru dembi!', 'Ompa ruli!'],  // a worker comes out of the house
    gat: ['Gorum', 'Pakuli', 'Pomma', 'Ubi,'],                                           // "go gather" + the resource word
    res: { wood: 'vrena', stone: 'grumak', gold: 'ilzi', iron: 'tumrak', food: 'pulima', fish: 'sulvanu', hunt: 'brokka' },
    gatX: ['Hunsa, hunsa!', 'Pakuli!', 'Gorum, ubi!'],                                  // gather, no resource named
    bld: ['Dirama!', 'Bazzo kel!', 'Tokora!', 'Kuzzu dirama!', 'Remba toki!'],          // sent to build or repair
    mov: ['Ubi.', 'Ombu!', 'Vandu!', 'Ubi, vandu!'],                                    // a worker sent somewhere
    aOut: ['Darrum!', 'Grak tuvo!', 'Rakka voran!'],                                    // a soldier is ready
    aMov: ['Hurrum!', 'Vorum!', 'Brann ombu!'],                                         // soldiers move
    aAtk: ['Drakka!', 'Tarak vuru!', 'Hadum!', 'Krazzo!'],                               // soldiers attack
    hOut: ['Ormanda gor!'], hMov: ['Ormu vandu.', 'Ormanda!'], hAtk: ['Ormanda krazzo!', 'Tarak, ormu!'], // the hero
    pri: ['Omma selu.', 'Selu ilu.'],                                                   // priests and prophets
  },
  // Georgian lines, as sound files voice/ka/<set>_<situation><n>.ogg, recorded by the game's owner (see voice/ka/README.txt).
  // Sets: w workers (one recording; each worker plays it at its own pitch), s soldiers, h the hero, p priests. The texts here say what each file says.
  KA: {
    w: { out: ["მზად!", "გისმენ!", "მოვედი!"], gat: ["ახლავე!", "მოვიტან!"], wood: ["შეშა!", "ვჭრი!"], stone: ["ქვა!", "ვტეხავ!"], gold: ["ოქრო!"], iron: ["რკინა!"], berry: ["კენკრა!"], farm: ["ყანა!", "ვთესავ!"], fish: ["თევზი!"], hunt: ["ნადირი!"], bld: ["ვაშენებ!", "ავაშენებ!"], rep: ["შევაკეთებ!"], mov: ["მივდივარ!", "წავედი!", "კარგი!", "გასაგებია!"], gar: ["შევდივარ!"], boa: ["ავდივარ!"] },
    s: { out: ["მზად ვარ საბრძოლველად!", "იარაღი მზად მაქვს!", "რას მიბრძანებ?", "მეომარი მზადაა!"], mov: ["წინ მივდივართ!", "მივდივართ!", "გასაგებია!", "გავიგე, მივდივართ!"], atk: ["შეტევა!", "დავამარცხებთ!", "ვაშა!", "გავიმარჯვებთ!", "თავს დავესხათ!"], boa: ["გემზე ავდივართ!"] },
    h: { out: ["მე აქა ვარ! წავიდეთ!", "მეომრებო, ჩემთან!"], mov: ["მომყევით!", "წავედით, მეომრებო!"], atk: ["გამარჯვებამდე!", "ერთად, მტრისკენ!"] },
    p: { out: ["მშვიდობა თქვენ!"], mov: ["კურთხევით!", "მშვიდობით!"] },
  },
  VGAP: 1500, vT: -1e9, vPri: 0, vMode: 'ka', ttsBad: 0, ttsU: null, ttsV: null, ttsList: null, vNode: null, picks: {}, armT: -1e9,
  KADIR: 'voice/ka/', KAV: 2, kaBuf: {}, kaState: 0, kaOk: 0, kaFail: 0, // kaState: 0 not asked, 1 loading, 2 loaded, 3 files can't be used here (the made-up tongue speaks instead)
  now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); },
  // who is speaking: w worker, r robot worker, s soldier, h hero, p priest, x spy (silent), n ship, m machine
  klass(u) {
    const d = typeof UT !== 'undefined' && u && UT[u.t]; if (!d) return 'm';
    const ro = d.role;
    if (d.naval) return 'n';
    if (d.air || ro === 'sie' || ro === 'aa' || ((ro === 'cav' || ro === 'har') && d.e >= 4)) return 'm';
    if (ro === 'wrk') return d.e >= 5 ? 'r' : 'w';
    if (ro === 'hro') return 'h';
    if (ro === 'prs' || ro === 'prp') return 'p';
    if (ro === 'spy') return 'x';
    return 's';
  },
  // a voice of its own for every unit, the same each time it speaks (pr: playback rate of the Georgian files, a little higher or lower per worker; fem: a higher voice)
  speaker(u, k) {
    let h = ((u && u.id || 0) * 2654435761) >>> 0; const r = () => { h = (h * 1103515245 + 12345) >>> 0; return (h >>> 8) / 16777216; };
    r();
    if (k === 'h') return { f0: 80 + r() * 10, fs: 0.92, rate: 0.85, tp: 0.45, tr: 0.85, br: 0.03, gain: 1.6, pr: 0.96 + r() * 0.04, kg: 1.1 };
    if (k === 's') return { f0: 95 + r() * 35, fs: 0.96 + r() * 0.08, rate: 1.1, tp: 0.6 + r() * 0.3, tr: 1.15 + r() * 0.1, br: 0.04, gain: 1.15, pr: 0.94 + r() * 0.1 };
    if (k === 'p') return { f0: 115 + r() * 20, fs: 1.0, rate: 0.85, tp: 0.8, tr: 0.85, br: 0.08, pr: 0.97 + r() * 0.05 };
    if (k === 'r') return { f0: 120, fs: 1.05, rate: 1.15, tp: 1, tr: 1.2, br: 0, robot: 1, pr: 1 };
    const hi = r() < 0.4; // some higher, some lower voices
    return hi ? { f0: 175 + r() * 60, fs: 1.12 + r() * 0.08, rate: 1 + r() * 0.2, tp: 1.25 + r() * 0.35, tr: 1.0 + r() * 0.25, br: 0.05 + r() * 0.05, fem: 1, pr: 1.02 + r() * 0.06 }
      : { f0: 105 + r() * 40, fs: 1.0 + r() * 0.07, rate: 0.95 + r() * 0.2, tp: 0.75 + r() * 0.3, tr: 0.95 + r() * 0.25, br: 0.03 + r() * 0.04, pr: 0.94 + r() * 0.06 };
  },
  pickI(key, n) { let i = Math.floor(Math.random() * n); if (n > 1 && i === this.picks[key]) i = (i + 1) % n; this.picks[key] = i; return i; },
  pick(key, list) { return list[this.pickI(key, list.length)]; },
  // the made-up words for a situation
  phrase(sit, k, res) {
    const L = this.LANG;
    if (sit === 'rep') sit = 'bld'; else if (sit === 'gar' || sit === 'boa') sit = 'mov';
    if (res === 'berry' || res === 'farm') res = 'food';
    if (k === 'p') return this.pick('p', L.pri);
    if (sit === 'out') return k === 'h' ? this.pick('ho', L.hOut) : k === 's' ? this.pick('ao', L.aOut) : this.pick('o', L.out);
    if (sit === 'gat') { if (res && L.res[res] && Math.random() < 0.75) return this.pick('g', L.gat) + ' ' + L.res[res] + '!'; return this.pick('gx', L.gatX); }
    if (sit === 'bld') return this.pick('b', L.bld);
    if (sit === 'atk') return k === 'h' ? this.pick('ha', L.hAtk) : this.pick('aa', L.aAtk);
    return k === 'h' ? this.pick('hm', L.hMov) : k === 's' ? this.pick('am', L.aMov) : this.pick('m', L.mov);
  },
  // the Georgian file for a situation: its name, e.g. w_wood1
  kaLine(sit, k, res, sp) {
    const g = k === 'w' || k === 'r' ? 'w' : k, L = this.KA[g]; if (!L) return null;
    let s = sit;
    if (g === 'w') { if (sit === 'gat') s = res && L[res] && Math.random() < 0.75 ? res : 'gat'; else if (sit === 'atk') s = 'mov'; }
    else if (!L[s] || sit === 'gat' || sit === 'bld' || sit === 'rep' || sit === 'gar') s = 'mov';
    if (!L[s]) s = 'out';
    const set = g;
    return set + '_' + s + this.pickI('k' + set + s, L[s].length);
  },
  // all Georgian files, the commonest first; loaded once, after the first tap, four at a time
  kaNames() {
    const out = [], sets = { w: ['w'], s: ['s'], h: ['h'], p: ['p'] }, first = ['out', 'gat', 'mov', 'bld', 'atk', 'wood', 'stone', 'gold'];
    for (const g in sets) for (const sit in this.KA[g]) this.KA[g][sit].forEach((_, i) => sets[g].forEach(st => out.push(st + '_' + sit + i)));
    const rank = n => { const r = first.indexOf(n.split('_')[1].replace(/\d+$/, '')); return r < 0 ? 99 : r; };
    return out.sort((a, b) => rank(a) - rank(b));
  },
  kaLoad() {
    if (this.kaState || !this.ctx || typeof fetch === 'undefined') return;
    this.kaState = 1;
    const names = this.kaNames(); let i = 0;
    const next = () => {
      if (i >= names.length || this.kaState === 3) return;
      const n = names[i++];
      fetch(this.KADIR + n + '.ogg?v=' + this.KAV).then(r => { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); })
        .then(b => new Promise((ok, no) => { const p = this.ctx.decodeAudioData(b, ok, no); if (p && p.then) p.then(ok, no); }))
        .then(buf => { this.kaBuf[n] = buf; this.kaOk++; }, () => { this.kaFail++; })
        .then(() => {
          if (this.kaFail >= 6 && !this.kaOk) this.kaState = 3; // nothing loads or plays here: keep the made-up tongue
          else if (this.kaOk + this.kaFail >= names.length) this.kaState = 2;
          next();
        });
    };
    for (let k = 0; k < 4; k++) next();
  },
  // an order the local player just gave: the first unit answers in its own voice; true if something was heard
  ack(c) {
    try {
      if (!c || !Array.isArray(c.u) || !c.u.length || typeof G === 'undefined' || !G || !G.m || typeof R === 'undefined') return false;
      const us = c.u.map(id => G.m.get(id)).filter(e => e && e.k === 1 && e.o === R.pid); if (!us.length) return false;
      const a = c.a;
      let sit = null, res = null;
      if (a === 'ga') { const r = G.res && G.res[c.r], d = r && RT[r.t]; res = d ? (d.water ? 'fish' : r.t === 'berry' ? 'berry' : r.t === 'meat' ? 'hunt' : d.r) : null; sit = 'gat'; }
      else if (a === 'gf') { sit = 'gat'; res = 'farm'; }
      else if (a === 'hunt') { sit = 'gat'; res = 'hunt'; }
      else if (a === 'wk') sit = 'gat';
      else if (a === 'bd' || a === 'bw') sit = 'bld';
      else if (a === 'hb') { const b = G.m.get(c.b); sit = b && b.done ? 'rep' : 'bld'; }
      else if (a === 'at' || a === 'cl') sit = 'atk';
      else if (a === 'gar') sit = 'gar';
      else if (a === 'bo') sit = 'boa';
      else if (a === 'mv' || a === 'hl' || a === 'ex') sit = 'mov';
      if (!sit) return false;
      // gathering, building and settling are worker words: the first worker answers; otherwise the hero if there is one
      const wSit = sit === 'gat' || sit === 'bld' || sit === 'rep' || sit === 'gar';
      let u = wSit ? us.find(e => { const k = this.klass(e); return k === 'w' || k === 'r'; }) : null;
      if (!u) u = us.find(e => this.klass(e) === 'h') || us.find(e => this.klass(e) !== 'x') || us[0];
      const k = this.klass(u);
      if (k === 'x') return false; // spies keep quiet
      if (k === 'n' || k === 'm') {
        if (this.now() - this.armT < 2500) return false; this.armT = this.now();
        const e = UT[u.t].e;
        // a fishing boat's crew answers in Georgian when the files are here
        if (k === 'n' && UT[u.t].role === 'fsh' && sit === 'gat' && this.vMode === 'ka' && this.kaState !== 3) { const sp = this.speaker(u, 'w'); if (this.say('-', sp, 2, u.x, u.y, this.kaLine('gat', 'w', 'fish', sp))) return true; }
        this.play(k === 'n' ? (UT[u.t].role === 'fsh' && sit === 'gat' ? 'ship' : e >= 4 ? 'motor' : 'ship') : e >= 4 ? 'motor' : 'creak', u.x, u.y);
        return true;
      }
      const sp = this.speaker(u, k);
      if (k === 's' || k === 'h' || k === 'p') { // soldiers speak more sparsely
        if (this.now() - this.armT < 3500) return false;
        const ok = this.say(this.phrase(sit, k, res), sp, 2, u.x, u.y, this.kaLine(sit, k, res, sp)); if (ok) this.armT = this.now(); return ok;
      }
      return this.say(this.phrase(sit, k, res), sp, 2, u.x, u.y, this.kaLine(sit, k, res, sp));
    } catch (e) { return false; }
  },
  // a unit of the local player is ready
  trained(u) {
    try {
      const k = this.klass(u);
      if (k === 'w' || k === 'r' || k === 'h' || k === 's' || k === 'p') { const sp = this.speaker(u, k); this.say(this.phrase('out', k), sp, 1, u.x, u.y, this.kaLine('out', k, null, sp)); return; } // no beep when the voice must wait
      if (k === 'n') { this.play(UT[u.t].e >= 3 ? 'steamer' : 'shipout', u.x, u.y); return; }
      if (k === 'm' && UT[u.t].e >= 4) { this.play('motor', u.x, u.y); return; }
      this.play('trained', u.x, u.y);
    } catch (e) { }
  },
  // speak one phrase: one at a time, at most one every 1.5 s; an order may cut a "ready" phrase short
  // text: the made-up words; ka: the Georgian file's name. force: also in the menu (the sample when the choice is changed)
  say(text, sp, pri, x, y, ka, force) {
    if (!this.on || !(this.vol > 0) || !text || this.vMode === 'off') return false;
    if (!force && typeof MODE !== 'undefined' && MODE === 'demo') return false;
    const now = this.now(), since = now - this.vT;
    if (since < this.VGAP && !(pri > this.vPri && since > 300)) return false;
    let pan = 0; try { pan = this.place(x, y).p; } catch (e) { }
    let ok = false;
    if (this.vMode === 'ka' && this.kaState !== 3) {
      const b = ka && this.kaBuf[ka];
      if (!b) { this.kaLoad(); return false; } // not here yet: the order's tick sounds instead
      this.hush(); ok = this.playKA(b, sp, pan) > 0;
    } else {
      const robot = sp.robot;
      if (!robot && this.vMode !== 'babble' && this.ttsVoice()) ok = this.speakTTS(text, sp, pan);
      if (!ok) { this.hush(); ok = this.babble(text, sp, pan) > 0; }
    }
    if (ok) { this.vT = now; this.vPri = pri; }
    return ok;
  },
  // a Georgian file: each unit at its own speed and pitch, placed left or right like the other sounds; a machine's voice for robots
  playKA(buf, sp, pan) {
    const c = this.ctx; if (!c || c.state !== 'running' || !this.on) return 0;
    try {
      const pr = sp.pr || 1, s = c.createBufferSource(); s.buffer = buf; s.playbackRate.value = pr;
      const g = c.createGain(); g.gain.value = 1.1 * (sp.kg || 1);
      g.connect(this.out(1, clamp(pan || 0, -0.6, 0.6)));
      const src = [s], t = c.currentTime + 0.01, d = buf.duration / pr;
      if (sp.robot) {
        const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.6;
        const am = c.createGain(); am.gain.value = 0.6; const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 55;
        const og = c.createGain(); og.gain.value = 0.4; o.connect(og); og.connect(am.gain);
        s.connect(bp); bp.connect(am); am.connect(g); o.start(t); o.stop(t + d + 0.05); src.push(o);
      } else s.connect(g);
      s.start(t);
      this.vNode = { g, src };
      return d;
    } catch (e) { return 0; }
  },
  // a sample line when the voice choice is changed in the menu
  preview() {
    if (this.vMode === 'off') return;
    const sp = { f0: 120, fs: 1.03, rate: 1, tp: 0.9, tr: 1.05, br: 0.04, pr: 1 };
    const go = () => { this.vT = -1e9; this.say(this.pick('o', this.LANG.out), sp, 3, null, null, 'w_out0', true); };
    let n = 0; const wait = () => { if (this.vMode !== 'ka' || this.kaBuf.w_out0 || this.kaState === 3 || this.kaState === 2) go(); else if (++n < 40) setTimeout(wait, 150); };
    wait();
  },
  hush() {
    try { if (this.ttsU && typeof speechSynthesis !== 'undefined') { this.ttsU = null; speechSynthesis.cancel(); } } catch (e) { }
    const n = this.vNode; this.vNode = null;
    if (n && this.ctx) { try { const t = this.ctx.currentTime; n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(n.g.gain.value, t); n.g.gain.linearRampToValueAtTime(0, t + 0.04); n.src.forEach(s => s.stop(t + 0.06)); } catch (e) { } }
  },
  // ---- (a) the browser's own speech, reading the made-up words ----
  ttsWarm() {
    try { if (typeof speechSynthesis === 'undefined' || this.ttsList) return; const f = () => { this.ttsList = null; this.ttsVoice(); }; if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', f); speechSynthesis.getVoices(); } catch (e) { }
  },
  ttsVoice() {
    try {
      if (this.vMode === 'babble' || this.ttsBad >= 2 || typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return null;
      if (this.ttsList && this.ttsList.length) return this.ttsList[0];
      const vs = speechSynthesis.getVoices() || []; if (!vs.length) return null;
      // languages that read Latin letters the way they are written; Italian first
      const pref = ['it', 'es', 'pt', 'ro', 'hr', 'id', 'pl', 'de', 'en'];
      for (const l of pref) {
        const m = vs.filter(v => v && v.lang && v.lang.toLowerCase().replace('_', '-').split('-')[0] === l);
        if (m.length) { m.sort((a, b) => (b.localService ? 1 : 0) - (a.localService ? 1 : 0)); this.ttsList = m; return m[0]; }
      }
      this.ttsList = [vs.find(v => v.default) || vs[0]]; return this.ttsList[0];
    } catch (e) { return null; }
  },
  speakTTS(text, sp, pan) {
    try {
      const ss = speechSynthesis, list = this.ttsList || [], v = list.length > 1 && sp.f0 > 160 ? list[1] : list[0];
      if (ss.speaking || ss.pending) { this.ttsU = null; ss.cancel(); }
      this.hush();
      const u = new SpeechSynthesisUtterance(text);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.pitch = clamp(sp.tp, 0.1, 2); u.rate = clamp(sp.tr, 0.5, 2); u.volume = clamp(this.vol * 1.15, 0, 1);
      let started = false; const t0 = this.now();
      u.onstart = () => { started = true; this.ttsBad = 0; };
      u.onerror = e => {
        const er = e && e.error;
        if (!started && er !== 'interrupted' && er !== 'canceled') { this.ttsBad++; if (this.ttsU === u && this.now() - t0 < 1200) { this.ttsU = null; this.babble(text, sp, pan); } }
      };
      u.onend = () => { if (this.ttsU === u) this.ttsU = null; };
      this.ttsU = u; ss.speak(u);
      // some phones never start: then the made-up voice below speaks instead, and after two misses it is used for good
      setTimeout(() => { if (!started && this.ttsU === u) { this.ttsBad++; this.ttsU = null; try { ss.cancel(); } catch (e) { } this.babble(text, sp, pan); } }, 850);
      return true;
    } catch (e) { this.ttsBad++; return false; }
  },
  // ---- (b) a voice made from sound waves: vowel resonances over a voice tone, consonants from noise ----
  VOW: { a: [730, 1090, 2440], e: [530, 1840, 2480], i: [300, 2200, 2960], o: [570, 840, 2410], u: [320, 870, 2240] },
  CON: {
    p: { k: 'stop', f: 900, q: 1 }, b: { k: 'stop', v: 1, f: 700, q: 1 }, t: { k: 'stop', f: 4000, q: 1.5 }, d: { k: 'stop', v: 1, f: 3000, q: 1.2 },
    k: { k: 'stop', f: 1800, q: 2 }, g: { k: 'stop', v: 1, f: 1600, q: 2 },
    s: { k: 'fric', f: 6500, q: 1.5, a: 0.5 }, z: { k: 'fric', v: 1, f: 6000, q: 1.5, a: 0.35 }, f: { k: 'fric', f: 4500, q: 0.7, a: 0.2 }, v: { k: 'fric', v: 1, f: 4000, q: 0.7, a: 0.12 },
    S: { k: 'fric', f: 2800, q: 1.8, a: 0.5 }, h: { k: 'asp' },
    m: { k: 'nas', F: [260, 1000, 2200] }, n: { k: 'nas', F: [260, 1500, 2500] },
    l: { k: 'liq', F: [380, 1250, 2700] }, r: { k: 'liq', F: [450, 1300, 1700], tr: 1 }, y: { k: 'gli', F: [300, 2200, 2960] },
  },
  // text -> words of phones {c, gem}; punctuation kept per word
  parse(text) {
    const words = [];
    for (const raw of String(text).toLowerCase().split(/\s+/)) {
      if (!raw) continue;
      const m = raw.match(/^([^!?.,]*)([!?.,]*)$/) || [raw, raw, ''];
      const s = m[1].replace(/sh/g, 'S').replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/j/g, 'y').replace(/w/g, 'u'), ph = [];
      for (let i = 0; i < s.length; i++) {
        let ch = s[i]; if (!this.VOW[ch] && !this.CON[ch]) continue;
        if (ch === 'y' && !this.VOW[s[i + 1]]) ch = 'i';
        if (ph.length && ph[ph.length - 1].c === ch && !this.VOW[ch]) { ph[ph.length - 1].gem = 1; continue; }
        ph.push({ c: ch });
      }
      if (ph.length) words.push({ ph, p: m[2] || '' });
    }
    return words;
  },
  glottal() {
    if (!this.glot) { const n = 40, re = new Float32Array(n), im = new Float32Array(n); for (let i = 1; i < n; i++) im[i] = Math.pow(i, -1.35); this.glot = this.ctx.createPeriodicWave(re, im); }
    return this.glot;
  },
  // the timeline of one phrase: events {t, F, va (voice), aa (breath), na (hiss), nf, nq} and pitch points [t, f0]
  plan(text, sp, t0) {
    const words = this.parse(text), r = sp.rate || 1, B = sp.f0, fs = sp.fs || 1, ev = [], pitch = [];
    if (!words.length) return null;
    const end = words[words.length - 1].p, excl = end.indexOf('!') >= 0, ques = end.indexOf('?') >= 0;
    let t = t0, F = this.VOW.a.map(f => f * fs), nSyl = 0;
    words.forEach(w => w.ph.forEach(p => { if (this.VOW[p.c]) nSyl++; }));
    let syl = 0;
    const jit = () => sp.robot ? 1 : 1 + (Math.random() - 0.5) * 0.06;
    words.forEach((w, wi) => {
      const lastW = wi === words.length - 1;
      let vi = 0, nv = w.ph.filter(p => this.VOW[p.c]).length;
      w.ph.forEach((p, pi) => {
        const V = this.VOW[p.c], C = this.CON[p.c];
        if (V) {
          const stress = vi === 0, lastV = vi === nv - 1;
          let d = 0.085 / r * (stress ? 1.3 : 1) * (lastV && lastW ? (excl ? 1.9 : 1.5) : 1);
          F = V.map(f => f * fs);
          ev.push({ t, F, va: stress ? 1 : 0.82, aa: sp.br || 0.04, na: 0 });
          const decl = 1.06 - 0.16 * (syl / Math.max(1, nSyl - 1));
          let f = B * decl * (stress ? 1.12 : 1) * (excl && lastW && stress ? 1.12 : 1);
          if (sp.robot) f = B;
          pitch.push([t + d * 0.35, f * jit()]);
          if (lastV && lastW) pitch.push([t + d, sp.robot ? B : B * (ques ? 1.3 : excl ? 0.8 : 0.84)]);
          t += d; vi++; syl++;
          return;
        }
        if (!C) return;
        const g = p.gem ? 1.7 : 1;
        if (C.k === 'stop') {
          ev.push({ t, F, va: C.v ? 0.12 : 0, aa: 0, na: 0 }); t += 0.04 / r * g;
          ev.push({ t, F, va: C.v ? 0.45 : 0, aa: C.v ? 0 : 0.2, na: 0.5, nf: C.f * fs, nq: C.q }); t += 0.016;
          if (!C.v) { ev.push({ t, F, va: 0, aa: 0.28, na: 0 }); t += 0.022 / r; }
        } else if (C.k === 'fric') { ev.push({ t, F, va: C.v ? 0.25 : 0, aa: 0, na: C.a, nf: C.f, nq: C.q }); t += 0.075 / r * g; }
        else if (C.k === 'asp') { ev.push({ t, F, va: 0, aa: 0.5, na: 0 }); t += 0.05 / r; }
        else if (C.k === 'nas') { F = C.F.map(f => f * fs); ev.push({ t, F, va: 0.42, aa: 0, na: 0 }); t += 0.06 / r * g; }
        else if (C.k === 'liq') {
          F = C.F.map(f => f * fs); ev.push({ t, F, va: 0.62, aa: 0, na: 0 });
          if (C.tr) { const s = 0.018 / r; ev.push({ t: t + s, F, va: 0.2, aa: 0, na: 0 }); ev.push({ t: t + 2 * s, F, va: 0.62, aa: 0, na: 0 }); if (p.gem) { ev.push({ t: t + 3 * s, F, va: 0.2, aa: 0, na: 0 }); ev.push({ t: t + 4 * s, F, va: 0.62, aa: 0, na: 0 }); } t += (p.gem ? 5 : 3) * s; }
          else t += 0.05 / r * g;
        } else if (C.k === 'gli') { F = C.F.map(f => f * fs); ev.push({ t, F, va: 0.7, aa: 0, na: 0 }); t += 0.035 / r; }
      });
      if (!lastW) {
        if (w.p.indexOf(',') >= 0) { ev.push({ t, F, va: 0, aa: 0, na: 0 }); t += 0.14 / r; }
        else { ev.push({ t, F, va: 0.25, aa: 0, na: 0 }); t += 0.025 / r; }
      }
    });
    ev.push({ t, F, va: 0, aa: 0, na: 0 });
    return { ev, pitch, end: t };
  },
  babble(text, sp, pan) {
    const c = this.ctx; if (!c || c.state !== 'running' || !this.on) return 0;
    try {
      const t0 = c.currentTime + 0.03, P = this.plan(text, sp, t0); if (!P) return 0;
      const { ev, pitch } = P, tEnd = P.end + 0.08;
      const osc = c.createOscillator(); osc.setPeriodicWave(this.glottal());
      osc.frequency.setValueAtTime(pitch.length ? pitch[0][1] : sp.f0, t0);
      for (const [t, f] of pitch) osc.frequency.linearRampToValueAtTime(f, t);
      const src = [osc];
      if (!sp.robot) { const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 4.5 + Math.random() * 1.5; lg.gain.value = sp.f0 * 0.012; lfo.connect(lg); lg.connect(osc.frequency); src.push(lfo); }
      const vg = c.createGain(), ag = c.createGain(), fg = c.createGain(); vg.gain.value = 0; ag.gain.value = 0; fg.gain.value = 0;
      osc.connect(vg);
      const n1 = c.createBufferSource(); n1.buffer = this.noiseBuf; n1.loop = true; n1.connect(ag); src.push(n1);
      const n2 = c.createBufferSource(); n2.buffer = this.noiseBuf; n2.loop = true; src.push(n2);
      const ff = c.createBiquadFilter(); ff.type = 'bandpass'; ff.frequency.value = 3000; n2.connect(ff); ff.connect(fg);
      const g = c.createGain(), gv = 0.9 * (sp.gain || 1); g.gain.value = gv;
      const dst = this.out(1, clamp(pan || 0, -0.6, 0.6)); g.connect(dst);
      fg.connect(g);
      // three vowel resonances; a gentle top cut keeps it warm
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = sp.robot ? 3000 : 4200; lp.connect(g);
      const bw = [80, 110, 170], gains = this.FG, bp = [0, 1, 2].map(i => { const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = ev[0].F[i]; f.Q.value = ev[0].F[i] / bw[i]; const fgn = c.createGain(); fgn.gain.value = gains[i]; vg.connect(f); ag.connect(f); f.connect(fgn); fgn.connect(lp); return f; });
      for (const e of ev) {
        for (let i = 0; i < 3; i++) { bp[i].frequency.setTargetAtTime(e.F[i], e.t, 0.014); bp[i].Q.setTargetAtTime(e.F[i] / bw[i], e.t, 0.014); }
        vg.gain.setTargetAtTime(e.va, e.t, 0.009); ag.gain.setTargetAtTime(e.aa, e.t, 0.008); fg.gain.setTargetAtTime(e.na, e.t, 0.006);
        if (e.nf) { ff.frequency.setValueAtTime(e.nf, e.t); ff.Q.setValueAtTime(e.nq || 1, e.t); }
      }
      g.gain.setValueAtTime(gv, tEnd - 0.05); g.gain.linearRampToValueAtTime(0, tEnd);
      src.forEach(s => { s.start(t0 - 0.01); s.stop(tEnd + 0.05); });
      this.vNode = { g, src };
      return tEnd - t0;
    } catch (e) { return 0; }
  },
  FG: [1.1, 1.1, 0.7], // loudness of the three resonances
  // ka Georgian, auto the made-up tongue (phone voice, else the sound-wave voice), babble the sound-wave voice only, off; kept on the phone
  setVoiceMode(m) { this.vMode = m; this.ttsBad = 0; this.ttsList = null; this.hush(); try { localStorage.setItem('imp-vlang', m); } catch (e) { } if (m === 'ka') this.kaLoad(); },
};
try { const m = localStorage.getItem('imp-vlang'); if (m === 'ka' || m === 'auto' || m === 'babble' || m === 'off') SND.vMode = m; } catch (e) { }
