'use strict';
// ---- computer opponent: plays by the same rules as a person ----
// It starts with the same resources, gathers only with workers, and issues
// the same commands (exec) a player would. Difficulty changes only its plans.
const AI = {
  think(pi) {
    const p = G.players[pi]; if (!p.alive) return;
    const D = DIFFS[p.diff] || DIFFS[1];
    const a = p.aim;
    if (a.next && G.t < a.next) return;
    a.next = G.t + 1 + Math.random() * 0.4;
    const dR = (G.t - (a.lt == null ? G.t : a.lt)) / (G.speed || 1);
    a.rt = (a.rt || 0) + dR; a.lt = G.t; // time as a person feels it
    // one thing at a time, like a person: every order takes attention, turning to another job or place takes a little more
    a.att = Math.min((a.att || 0) + dR, D.act * 2 + D.sw); this.D = D; this.a = a;
    const mine = G.ents.filter(e => e.o === pi);
    const units = mine.filter(e => e.k === 1), blds = mine.filter(e => e.k === 2);
    const workers = units.filter(u => UT[u.t].role === 'wrk');
    const army = units.filter(u => UT[u.t].role !== 'wrk' && !UT[u.t].naval);
    const boats = units.filter(u => UT[u.t].role === 'fsh'), navy = units.filter(u => UT[u.t].naval && UT[u.t].atk > 0);
    const tc = blds.find(b => b.t === 'tc'); if (!tc) return;
    const home = [tc.x + 1.5, tc.y + 1.5];
    // never send workers to gather next to an enemy base: only resources nearer home than any enemy town, and away from enemy towers
    const foeB = G.ents.filter(e => e.k === 2 && !allied(e.o, pi) && e.o >= 0 && (e.t === 'tc' || e.t === 'tower' || e.t === 'fort' || e.t === 'bar'));
    const safe = r => { const dh = dist(r.x, r.y, home[0], home[1]); for (const b of foeB) { const d = dist(r.x, r.y, b.x + b.s / 2, b.y + b.s / 2); if (d < 12 || (b.t === 'tc' && d < dh)) return false; } return true; };
    const count = t => blds.filter(b => b.t === t).length;
    const building = t => blds.some(b => b.t === t && !b.done);
    const nextCost = p.e < G.emax ? EPOCHS[p.e + 1].cost : null;
    const saving = nextCost && workers.length >= 10 + p.e * 2 && p.adv < 0;
    const spare = (c) => { // can afford c without hurting epoch savings too much
      if (!canPay(p, c)) return false;
      if (!saving) return true;
      for (const r in c) if (nextCost[r] && p.res[r] - c[r] < nextCost[r]) return false;
      return true;
    };

    // an attack on the base is noticed after a moment, then it comes before everything else
    const threat = this.threat(pi, blds);
    if (threat) { if (a.thSeen == null) a.thSeen = a.rt; } else a.thSeen = null;
    const alarm = threat && a.rt - a.thSeen >= D.react;
    if (alarm) {
      const def = army.filter(u => (u.st === 'idle' || (u.st === 'move' && !u.attacking) || u.defending) && !(u.st === 'attack' && u.tgt === threat.id));
      if (def.length && this.ex(pi, { a: 'at', u: def.map(u => u.id), t: threat.id })) for (const u of def) u.defending = true;
      // workers fight back against small raids if no army
      if (!army.length && dist(threat.x, threat.y, home[0], home[1]) < 7) {
        const near = workers.filter(w => dist(w.x, w.y, threat.x, threat.y) < 6 && w.st !== 'attack').slice(0, Math.max(0, 6 - workers.filter(w => w.st === 'attack').length));
        if (near.length && this.ex(pi, { a: 'at', u: near.map(w => w.id), t: threat.id })) a.wDefend = G.t;
      }
    }
    // 0. unfinished buildings need a builder; give up on ones nobody can reach
    for (const b of blds) {
      if (b.done) continue;
      if (G.t - (b.lastProg || b.born || 0) > 50) { this.ex(pi, { a: 'del', b: b.id }); continue; }
      if (!workers.some(w => w.st === 'build' && w.bid === b.id)) {
        const w = workers.filter(w => w.st !== 'build').sort((x, y) => dist(x.x, x.y, b.x, b.y) - dist(y.x, y.y, b.x, b.y))[0];
        if (w) this.ex(pi, { a: 'hb', u: [w.id], b: b.id });
      }
    }
    // 1. epoch advance
    if (p.adv < 0 && nextCost && workers.length >= 9 + p.e * 2 && canPay(p, nextCost) && (p.e < 1 || count('bar') > 0)) {
      this.ex(pi, { a: 'adv' });
    }
    // 2. workers
    const wantW = Math.min(60, D.workers + p.e * 3);
    const queued = tc.q.length;
    if (workers.length + queued < wantW && queued < 2 && p.pop < p.cap && canPay(p, UT['wrk' + p.e].cost)) this.ex(pi, { a: 'tr', b: tc.id, t: 'wrk' });

    // 3. houses
    const housing = building('house');
    if (p.cap < 200 && p.cap - p.pop <= 4 + p.e && !housing && canPay(p, BT.house.cost)) this.build(pi, 'house', home, workers, 3, 9);
    // 4. production buildings
    if (workers.length >= 7 && count('bar') === 0 && !building('bar') && spare(BT.bar.cost)) this.build(pi, 'bar', home, workers, 4, 10);
    else if (p.e >= 1 && workers.length >= 12 && count('fac') === 0 && !building('fac') && spare(BT.fac.cost)) this.build(pi, 'fac', home, workers, 4, 11);
    else if (p.diff >= 2 && p.e >= 2 && count('bar') < 2 && !building('bar') && spare(BT.bar.cost)) this.build(pi, 'bar', home, workers, 5, 12);
    else if (p.e >= 1 && count('tower') < D.tower + (p.e >= 3 ? 1 : 0) && !towerFull(pi) && !building('tower') && spare(BT.tower.cost)) this.build(pi, 'tower', this.towardEnemy(pi, home, 6), workers, 0, 4);
    // 4b. a harbour when there is fish nearby; fishing boats and a few warships
    if (p.e >= 1 && workers.length >= 10 && count('dock') === 0 && !building('dock') && spare(BT.dock.cost)) {
      NAV = true; const fr = nearestRes(home[0], home[1], 'fish', 22, pi); NAV = false;
      if (fr) this.build(pi, 'dock', [fr.x + 0.5, fr.y + 0.5], workers, 2, 6);
    }
    for (const b of blds) if (b.t === 'dock' && b.done && b.q.length < 2 && p.pop < p.cap) {
      if (a.wantTrn && p.e >= 1 && !units.some(u => UT[u.t].cargo) && !b.q.some(k => k.startsWith('trn')) && bestUnit('trn', p.e) && canPay(p, UT[bestUnit('trn', p.e)].cost)) this.ex(pi, { a: 'tr', b: b.id, t: 'trn' });
      else if (boats.length + b.q.filter(k => k.startsWith('fsh')).length < 3 && spare(UT[bestUnit('fsh', p.e)].cost)) this.ex(pi, { a: 'tr', b: b.id, t: 'fsh' });
      else if (bestUnit('nav', p.e) && navy.length < 2 + Math.min(3, p.e - 1) && army.length >= 4) { const nr = ['nav', 'bsh', 'sub', 'nav'].filter(r => bestUnit(r, p.e)); const r = nr[(a.nv = (a.nv || 0) + 1) % nr.length]; if (spare(UT[bestUnit(r, p.e)].cost)) this.ex(pi, { a: 'tr', b: b.id, t: r }); }
      else if (a.wantTrn && !units.some(u => UT[u.t].cargo) && !b.q.some(k => k.startsWith('trn')) && bestUnit('trn', p.e) && spare(UT[bestUnit('trn', p.e)].cost)) this.ex(pi, { a: 'tr', b: b.id, t: 'trn' });
    }
    for (const u of boats) if (u.st === 'idle') { NAV = true; const fr = nearestRes(u.x, u.y, 'fish', 30, pi); NAV = false; if (fr) this.ex(pi, { a: 'ga', u: [u.id], r: fr.id }); }
    // 4d. an airfield late in the game, with a few planes that join the army
    if (p.e >= 4 && workers.length >= 16 && count('airport') === 0 && !building('airport') && spare(BT.airport.cost)) this.build(pi, 'airport', home, workers, 6, 13);
    for (const b of blds) if (b.t === 'airport' && b.done && b.q.length < 2 && p.pop + 3 <= p.cap) { const r2 = ['air', 'hel', 'air', 'bmb'][(a.ai2 = (a.ai2 || 0) + 1) % 4]; if (bestUnit(r2, p.e) && spare(UT[bestUnit(r2, p.e)].cost)) this.ex(pi, { a: 'tr', b: b.id, t: r2 }); }
    if (p.e >= 5 && workers.length >= 18 && count('spaceport') === 0 && !building('spaceport') && spare(BT.spaceport.cost)) this.build(pi, 'spaceport', home, workers, 6, 14);
    for (const b of blds) if (b.t === 'spaceport' && b.done && b.q.length < 1 && p.pop + 5 <= p.cap) { const r2 = (a.sp = (a.sp || 0) + 1) % 3 ? 'sft' : 'scr'; if (spare(UT[bestUnit(r2, p.e)].cost)) this.ex(pi, { a: 'tr', b: b.id, t: r2 }); }
    // per-unit upgrades where the troops are trained
    if (army.length >= 6) for (const b of blds) if (b.done && !(b.rsT > 0) && (b.t === 'bar' || b.t === 'fac' || b.t === 'dock' || b.t === 'airport')) for (const k of techAt(b.t)) { const l = p.tech[k] || 0; if (l < techMax(p, k) && spare(TECH[k].cost(l))) { this.ex(pi, { a: 'rs', b: b.id, k }); break; } }
    this.bridge(pi, p, a, home, workers, spare);
    // a market to turn what piles up into gold and iron, and workers moved to what runs short
    if (p.e >= 1 && workers.length >= 16 && count('market') === 0 && !building('market') && spare(BT.market.cost)) this.build(pi, 'market', home, workers, 4, 11);
    if (blds.some(b => b.t === 'market' && b.done)) {
      const rich = ['food', 'wood', 'stone'].filter(r => p.res[r] > 1000).sort((x, y) => p.res[y] - p.res[x])[0];
      if (rich && (p.res.gold < 500 || p.res.iron < 300)) this.ex(pi, { a: 'mk', k: rich, s: 1 });
      else if (p.e >= 2 && p.res.iron < 200 && p.res.gold > 600) this.ex(pi, { a: 'mk', k: 'iron', s: 0 });
    }
    if (!(a.rebT > G.t)) {
      a.rebT = G.t + 30;
      const short = ['gold', 'iron', 'stone', 'wood'].filter(r => p.res[r] < 250 && (r !== 'iron' || p.e >= 2) && (r !== 'stone' || p.e >= 1)).sort((x, y) => p.res[x] - p.res[y])[0];
      const plenty = ['food', 'wood', 'stone'].filter(r => r !== short && p.res[r] > 1200).sort((x, y) => p.res[y] - p.res[x])[0];
      if (short && plenty) {
        const movers = workers.filter(w => w.st === 'gather' && (plenty === 'food' ? (w.fid != null || w.carry === 'food') : w.carry === plenty)).slice(0, 5);
        for (const w of movers) { const r = nearestRes(w.x, w.y, short, 40, pi, safe) || nearestRes(home[0], home[1], short, 64, pi, safe); if (r) this.ex(pi, { a: 'ga', u: [w.id], r: r.id }); }
      }
    }
    if (p.e >= 3 && p.diff >= 1 && workers.length >= 18 && count('fort') === 0 && !building('fort') && spare(BT.fort.cost)) { if (!this.build(pi, 'fort', this.towardEnemy(pi, home, 8), workers, 0, 5)) this.build(pi, 'fort', home, workers, 6, 15); }
    if (p.e >= 1 && workers.length >= 16 && count('univ') === 0 && !building('univ') && spare(BT.univ.cost)) this.build(pi, 'univ', home, workers, 5, 12);
    else if (p.e >= 2 && workers.length >= 18 && count('hosp') === 0 && !building('hosp') && spare(BT.hosp.cost)) this.build(pi, 'hosp', home, workers, 4, 10);
    for (const b of blds) if ((b.t === 'univ' || b.t === 'hosp' || (b.t === 'farm' && b === blds.find(x => x.t === 'farm' && x.done))) && b.done && !(b.rsT > 0)) for (const k of techAt(b.t)) { const l = p.tech[k] || 0; if (l < techMax(p, k) && spare(TECH[k].cost(l))) { this.ex(pi, { a: 'rs', b: b.id, k }); break; } }
    for (const u of units) if (UT[u.t].power && !(u.pw > G.t)) { const en = findEnemy(u, u.x, u.y, 9); if (en) { const [ex, ey] = entCenter(en); this.ex(pi, { a: 'cl', u: [u.id], x: ex, y: ey }); } }
    for (const b of blds) if (b.t === 'temple' && b.done && !b.q.length && p.diff >= 2 && bestUnit('prp', p.e) && !units.some(u => UT[u.t].power) && p.pop + 2 <= p.cap && spare(UT[bestUnit('prp', p.e)].cost)) this.ex(pi, { a: 'tr', b: b.id, t: 'prp' });
    // 4b1. wolves near our workers: the nearest soldiers (or, with none, three workers together) go after them; early on, two workers hunt a nearby deer
    for (const a of G.ani || []) {
      if (a.t !== 'wolf' || a.st === 'gone' || a.st === 'dead') continue;
      if (!workers.some(w => dist(w.x, w.y, a.x, a.y) < 7)) continue;
      if (units.some(u => u.st === 'hunt' && u.aid === a.id)) continue;
      const land = army.filter(u => !UT[u.t].air && u.st !== 'attack').sort((x, y) => dist(x.x, x.y, a.x, a.y) - dist(y.x, y.y, a.x, a.y)).slice(0, 3).filter(u => dist(u.x, u.y, a.x, a.y) < 25);
      const by = land.length ? land : workers.filter(w => dist(w.x, w.y, a.x, a.y) < 8).slice(0, 3);
      if (by.length) this.ex(pi, { a: 'hunt', u: by.map(u => u.id), d: a.id });
    }
    if (p.e <= 1 && workers.length >= 8 && !units.some(u => u.st === 'hunt')) {
      const deer = (G.ani || []).filter(a => a.t === 'deer' && a.st !== 'gone' && a.st !== 'dead' && dist(a.x, a.y, home[0], home[1]) < 14).sort((x, y) => dist(x.x, x.y, home[0], home[1]) - dist(y.x, y.y, home[0], home[1]))[0];
      if (deer && !(G.ani || []).some(w => w.t === 'wolf' && w.st !== 'gone' && dist(w.x, w.y, deer.x, deer.y) < 8)) { const hs = workers.filter(w => w.st === 'gather' && w.carry === 'food' && !(w.carryA > 3)).sort((x, y) => dist(x.x, x.y, deer.x, deer.y) - dist(y.x, y.y, deer.x, deer.y)).slice(0, 2); if (hs.length) this.ex(pi, { a: 'hunt', u: hs.map(u => u.id), d: deer.id }); }
    }
    // 4b2. a burning building: the nearest two workers go and put it out
    for (const b of blds) if (b.fire > 0) { const on = workers.filter(w => w.st === 'build' && w.bid === b.id).length; if (on < 2) { const ws = workers.filter(w => !(w.st === 'build' && w.bid === b.id)).sort((x, y) => dist(x.x, x.y, b.x, b.y) - dist(y.x, y.y, b.x, b.y)).slice(0, 2 - on); if (ws.length) this.ex(pi, { a: 'hb', u: ws.map(w => w.id), b: b.id }); } }
    // 4b3. medium and hard: a spies' house after the fort, one or two spies sent to burn enemy storehouses
    if (p.diff >= 1 && p.e >= 2 && hasBuilt(pi, 'fort') && workers.length >= 16 && count('spyh') === 0 && !building('spyh') && spare(BT.spyh.cost)) this.build(pi, 'spyh', home, workers, 5, 12);
    for (const b of blds) if (b.t === 'spyh' && b.done && !b.q.length && spyCount(pi) < (p.diff >= 2 ? 2 : 1) && p.pop < p.cap && spare(UT[bestUnit('spy', p.e)].cost)) this.ex(pi, { a: 'tr', b: b.id, t: 'spy' });
    for (const u of units) if (UT[u.t].role === 'spy' && u.st === 'idle' && !(u.revT > 0)) {
      const st = G.ents.filter(e => e.k === 2 && e.t === 'store' && e.done && e.o >= 0 && !allied(e.o, pi) && !(e.fire > 0) && !G.ents.some(g => g.k === 2 && g.o === e.o && (g.t === 'tower' || g.t === 'fort' || g.t === 'tc') && g.done && edgeDist(e.x + e.s / 2, e.y + e.s / 2, g) < 7)).sort((x, y) => dist(x.x, x.y, u.x, u.y) - dist(y.x, y.y, u.x, u.y))[0];
      if (st) this.ex(pi, { a: 'burn', u: [u.id], b: st.id });
    }
    // 4c. a temple with a couple of priests, and one hero from the town center
    if (p.e >= 2 && workers.length >= 14 && count('temple') === 0 && !building('temple') && spare(BT.temple.cost)) this.build(pi, 'temple', home, workers, 5, 11);
    const priests = units.filter(u => UT[u.t].heal);
    for (const b of blds) if (b.t === 'temple' && b.done && !b.q.length && priests.length < 2 + (p.diff >= 2 ? 1 : 0) && p.pop < p.cap && spare(UT[bestUnit('prs', p.e)].cost)) this.ex(pi, { a: 'tr', b: b.id, t: 'prs' });
    if (p.e >= 1 && army.length >= 5 && !units.some(u => UT[u.t].hero) && !tc.q.some(k => k.startsWith('hro')) && bestUnit('hro', p.e) && p.pop + 2 <= p.cap && spare(UT[bestUnit('hro', p.e)].cost)) this.ex(pi, { a: 'tr', b: tc.id, t: 'hro' });
    // 5. drop site near the main forest
    if (count('store') < 1 + (p.e >= 2 ? 1 : 0) && !building('store') && workers.length >= 8 && spare(BT.store.cost)) {
      const wood = workers.filter(w => w.st === 'gather' && w.carry === 'wood' && w.rid != null);
      if (wood.length >= 3) {
        const r = G.res[wood[0].rid];
        if (r && dist(r.x, r.y, home[0], home[1]) > 6) this.build(pi, 'store', [r.x, r.y], [wood[0]], 2, 5);
      }
    }
    // 6. farms when berries near home are gone
    const berries = nearestRes(home[0], home[1], 'berry', 14, pi);
    const farms = blds.filter(b => b.t === 'farm');
    const foodW = workers.filter(w => w.st === 'gather' && (w.carry === 'food' || w.fid != null));

    // 7. assign idle workers by need
    const idle = workers.filter(w => w.st === 'idle');
    if (idle.length) {
      const ratio = p.e === 0 ? { food: 0.5, wood: 0.38, gold: 0.12, stone: 0, iron: 0 } : p.e === 1 ? { food: 0.45, wood: 0.2, gold: 0.22, stone: 0.08, iron: 0.05 } : p.e === 2 ? { food: 0.42, wood: 0.18, gold: 0.2, stone: 0.08, iron: 0.12 } : { food: 0.33, wood: 0.19, gold: 0.26, stone: 0.07, iron: 0.15 };
      const have = { food: 0, wood: 0, gold: 0, stone: 0, iron: 0 };
      for (const w of workers) if (w.st === 'gather') have[w.fid != null ? 'food' : (G.res[w.rid] ? RT[G.res[w.rid].t].r : 'food')]++;
      for (const w of idle) {
        let best = 'food', bv = -1e9;
        for (const r in ratio) { const v = ratio[r] * workers.length - have[r]; if (ratio[r] > 0 && v > bv) { bv = v; best = r; } }
        have[best]++;
        if (best === 'food' && !berries) {
          const f = farms.find(b => b.done && freePlot(b, w) >= 0);
          if (f) { this.ex(pi, { a: 'gf', u: [w.id], b: f.id }); continue; }
          const pending = farms.filter(b => !b.done).length;
          if (pending < 1 && canPay(p, BT.farm.cost)) { this.build(pi, 'farm', home, [w], 4, 10); continue; }
          best = 'wood';
        }
        const r = nearestRes(w.x, w.y, best === 'food' ? 'berry' : best, 30, pi, safe) || nearestRes(home[0], home[1], best === 'food' ? 'berry' : best, 60, pi, safe);
        if (r) this.ex(pi, { a: 'ga', u: [w.id], r: r.id });
      }
    }

    // tower upgrades (same costs as for a person)
    // research at the town center, same prices and limits as the player
    if (workers.length >= 10) for (const b of blds) if (b.t === 'tc' && b.done && !(b.rsT > 0)) {
      for (const k of (army.length > 6 ? ['atk', 'arm', 'gat'] : ['gat', 'atk', 'arm'])) { const l = p.tech[k]; if (l < techMax(p, k) && spare(TECH[k].cost(l))) { this.ex(pi, { a: 'rs', b: b.id, k }); break; } }
      break;
    }
    for (const b of blds) if (b.t === 'tower' && b.done && !(b.upT > 0)) { const nx = TOWER_UP[(b.lv || 0) + 1]; if (nx && nx.ep <= p.e && spare(nx.cost)) { this.ex(pi, { a: 'tup', b: b.id }); break; } }
    // 8. army production
    // counters: spearmen against horses, anti-air guns against aircraft
    const foe = G.ents.filter(e => e.k === 1 && !allied(e.o, pi) && e.o >= 0 && UT[e.t].role !== 'wrk');
    const fcav = foe.filter(e => UT[e.t].role === 'cav' || UT[e.t].role === 'har').length, fair = foe.filter(e => UT[e.t].air).length;
    const mix = p.e === 0 ? ['inf', 'rng', 'pik'] : p.e === 1 ? ['inf', 'rng', 'cav', 'pik', 'har'] : ['inf', 'rng', 'cav', 'sie', 'pik', 'har', 'rng'];
    if (fcav > 4) mix.push('pik', 'pik');
    if (fair > 1 && p.e >= 4) mix.push('aa', 'aa');
    for (const b of blds) {
      if (!b.done || !BT[b.t].train || b.t === 'tc' || b.q.length >= 2 || p.pop >= p.cap) continue;
      const opts = mix.filter(r => BT[b.t].train.includes(r) && bestUnit(r, p.e));
      if (!opts.length) continue;
      a.mi = (a.mi || 0) + 1;
      const role = opts[a.mi % opts.length];
      const key = bestUnit(role, p.e);
      if (spare(UT[key].cost) && (G.t > 120 || army.length < 3 || p.diff >= 2)) this.ex(pi, { a: 'tr', b: b.id, t: role });
    }

    // workers defend only at home: one that has chased too far turns back to work
    { const far = workers.filter(w => w.st === 'attack' && dist(w.x, w.y, home[0], home[1]) > 9); if (far.length) this.ex(pi, { a: 'st', u: far.map(w => w.id) }); }
    // 9. defend the base
    if (threat) return;
    else {
      for (const u of army) u.defending = false;
      if (a.wDefend && G.t - a.wDefend > 5) { a.wDefend = 0; for (const w of workers) if (w.st === 'attack') this.ex(pi, { a: 'st', u: [w.id] }); }
    }

    // 10. attack waves (over the water on a transport when the sea is in the way)
    const ready = army.filter(u => u.st === 'idle' && !UT[u.t].air);
    if (this.landing(pi, p, a, units, ready)) return;
    const waveMax = D.w0 + D.wg * (a.waveN || 0);
    if (a.rt > D.first && this.can(D.act + D.sw * 1.5) && (!a.lastWaveR || a.rt - a.lastWaveR > D.wave) && ready.length >= Math.min(waveMax, D.army + p.e)) {
      ready.sort((x, y) => dist(x.x, x.y, home[0], home[1]) - dist(y.x, y.y, home[0], home[1])); ready.length = Math.min(ready.length, waveMax); a.waveN = (a.waveN || 0) + 1; a.lastWaveR = a.rt;
      const tgt = this.pickTarget(pi, home);
      const sh = tgt && a.wantTrn && units.find(u => UT[u.t].cargo && u.st === 'idle' && !(u.cargo && u.cargo.length));
      if (sh && (a.waves = (a.waves || 0) + 1) % 2 === 0) { // every other wave sails
        const go = ready.filter(u => !UT[u.t].big || UT[u.t].role === 'cav').sort((x, y) => dist(x.x, x.y, sh.x, sh.y) - dist(y.x, y.y, sh.x, sh.y)).slice(0, UT[sh.t].cargo);
        this.ex(pi, { a: 'bo', u: go.map(u => u.id), b: sh.id });
        a.land = { sh: sh.id, ids: go.map(u => u.id), st: 'board', t0: G.t, tgt: tgt.id }; a.lastWave = G.t;
        return;
      }
      for (const u of army.filter(u => u.st === 'idle' && UT[u.t].air).slice(0, Math.max(0, Math.ceil(waveMax / 3)))) ready.push(u);
      if (tgt) {
        a.lastWave = G.t;
        const [tx, ty] = entCenter(tgt);
        this.ex(pi, { a: 'mv', u: ready.map(u => u.id), x: tx, y: ty + tgt.s / 2 + 1, am: 1 });
        for (const u of ready) u.attacking = true;
      }
    } else {
      // gather idle army near home
      const stray = army.filter(u => u.st === 'idle' && !u.attacking && dist(u.x, u.y, home[0], home[1]) > 9);
      if (stray.length) { const rp = this.towardEnemy(pi, home, 5); this.ex(pi, { a: 'mv', u: stray.map(u => u.id), x: rp[0], y: rp[1], am: 1 }); }
      // keep pushing the attack: the ones that stopped go on together, as one order
      const stopped = army.filter(u => u.attacking && u.st === 'idle');
      if (stopped.length) { const tgt = this.pickTarget(pi, [stopped[0].x, stopped[0].y]); if (tgt) { const [tx, ty] = entCenter(tgt); this.ex(pi, { a: 'mv', u: stopped.map(u => u.id), x: tx, y: ty, am: 1 }); } }
    }
  },
  // an order from the computer goes through only when it has the attention for it, as a person's would
  can(cost) { return (this.a.att || 0) >= cost; },
  ex(pi, c) {
    const a = this.a, D = this.D;
    if (!a || !D) return exec(pi, c), true;
    // the same order again within a few seconds is not given twice: a person would not repeat it
    const key = JSON.stringify(c); a.seenC = a.seenC || {};
    if (a.seenC[key] != null && a.rt - a.seenC[key] < 8 && c.a !== 'at') return true;
    const cat = c.a === 'bd' || c.a === 'hb' || c.a === 'del' ? 'b' : c.a === 'ga' || c.a === 'gf' || c.a === 'st' ? 'e' : c.a === 'mv' || c.a === 'at' || c.a === 'hunt' || c.a === 'burn' || c.a === 'bo' || c.a === 'ul' || c.a === 'cl' ? 'm' : 'p';
    const id = c.b != null ? c.b : c.u && c.u[0], e = id != null ? G.m.get(id) : null;
    const fx = c.x != null && c.a === 'bd' ? c.x : e ? e.x : a.fx, fy = c.y != null && c.a === 'bd' ? c.y : e ? e.y : a.fy;
    const cost = D.act + (cat !== a.lc ? D.sw : 0) + (fx != null && a.fx != null && dist(fx, fy, a.fx, a.fy) > 14 ? D.sw * 0.5 : 0);
    if (a.att < cost) { a.drops = (a.drops || 0) + 1; return false; }
    a.att -= cost; a.lc = cat; if (fx != null) { a.fx = fx; a.fy = fy; }
    a.acts = (a.acts || 0) + 1; a.seenC[key] = a.rt; if (a.acts % 50 === 0) for (const k in a.seenC) if (a.rt - a.seenC[k] > 8) delete a.seenC[k];
    exec(pi, c); return true;
  },
  // a bridge over the water that lies between home and the enemy
  bridge(pi, p, a, home, workers, spare) {
    if (p.e < 1 || a.bridgeT > G.t || !spare(BT.bridge.cost) || workers.length < 10) return;
    a.bridgeT = G.t + 90;
    const tgt = this.pickTarget(pi, home); if (!tgt) return;
    const [tx, ty] = entCenter(tgt), n = Math.ceil(dist(home[0], home[1], tx, ty));
    let wet = 0, first = null;
    for (let i = 0; i <= n; i++) { const x = Math.floor(home[0] + (tx - home[0]) * i / n), y = Math.floor(home[1] + (ty - home[1]) * i / n); if (G.ter[y * N + x] === 4) { wet++; if (!first) first = [x, y]; } }
    if (!first || wet > 12) { if (wet > 12) a.wantTrn = true; return; }
    if (G.ents.some(b => b.k === 2 && BT[b.t].bridge && dist(b.x, b.y, first[0], first[1]) < 10)) return;
    for (let r = 0; r < 6; r++) for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const x = first[0] + dx, y = first[1] + dy; if (G.ter[y * N + x] !== 4) continue;
      const bb = bridgeAt(x, y); if (!bb) continue;
      const w = workers.filter(w => w.st !== 'build').sort((u, v) => dist(u.x, u.y, bb.x, bb.y) - dist(v.x, v.y, bb.x, bb.y))[0];
      if (w) { this.ex(pi, { a: 'bd', u: [w.id], t: bb.t, x: bb.x, y: bb.y }); return; }
    }
  },
  // a landing party: board, sail next to the enemy shore, go ashore and attack
  landing(pi, p, a, units, ready) {
    const L = a.land; if (!L) return false;
    const sh = G.m.get(L.sh), tgt = G.m.get(L.tgt) || this.pickTarget(pi, sh ? [sh.x, sh.y] : [0, 0]);
    if (!sh || !tgt) { a.land = null; return false; }
    if (L.st === 'board') {
      const on = (sh.cargo || []).length, left = L.ids.filter(id => { const u = G.m.get(id); return u && u.st === 'board'; }).length;
      if (left && G.t - L.t0 < 30) return true;
      if (!on) { a.land = null; return false; }
      const [tx, ty] = entCenter(tgt); let best = null, bd = 1e9;
      for (let y = Math.max(1, Math.floor(ty) - 14); y < Math.min(N - 1, ty + 14); y++) for (let x = Math.max(1, Math.floor(tx) - 14); x < Math.min(N - 1, tx + 14); x++) {
        if (G.blk[y * N + x] !== 1) continue;
        if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => landFree(x + dx, y + dy))) continue;
        const d = dist(x, y, tx, ty); if (d < bd) { bd = d; best = [x + 0.5, y + 0.5]; }
      }
      if (!best) { this.ex(pi, { a: 'ul', u: [sh.id] }); a.land = null; return false; }
      if (this.ex(pi, { a: 'mv', u: [sh.id], x: best[0], y: best[1] })) { L.st = 'sail'; L.dest = best; L.t1 = G.t; }
      return true;
    }
    if (L.st === 'sail') {
      if (dist(sh.x, sh.y, L.dest[0], L.dest[1]) > 1.8 && G.t - L.t1 < 120) { if (sh.st === 'idle' && G.t - L.t1 > 5) this.ex(pi, { a: 'mv', u: [sh.id], x: L.dest[0], y: L.dest[1] }); return true; }
      if (this.ex(pi, { a: 'ul', u: [sh.id] })) { L.st = 'ashore'; L.t2 = G.t; } return true;
    }
    if (G.t - L.t2 > 1) {
      const [tx, ty] = entCenter(tgt), men = units.filter(u => !UT[u.t].naval && !UT[u.t].air && UT[u.t].role !== 'wrk' && u.st === 'idle' && dist(u.x, u.y, sh.x, sh.y) < 5);
      if (men.length && !this.ex(pi, { a: 'mv', u: men.map(u => u.id), x: tx, y: ty, am: 1 })) return false;
      for (const u of men) u.attacking = true;
      a.land = null;
    }
    return false;
  },
  threat(pi, blds) {
    let best = null, bd = 1e9;
    for (const e of G.ents) {
      if (allied(e.o, pi) || e.k !== 1 || spyHidden(e, pi)) continue;
      for (const b of blds) {
        const d = edgeDist(e.x, e.y, b);
        if (d < 7 && d < bd) { bd = d; best = e; }
      }
    }
    return best;
  },
  pickTarget(pi, from) {
    let best = null, bd = 1e9;
    for (const e of G.ents) {
      if (allied(e.o, pi) || e.k !== 2 || !G.players[e.o] || !G.players[e.o].alive) continue;
      const [x, y] = entCenter(e);
      const d = dist(from[0], from[1], x, y) * (e.t === 'tc' ? 0.7 : 1);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  },
  towardEnemy(pi, home, r) {
    const t = this.pickTarget(pi, home);
    if (!t) return home;
    const [x, y] = entCenter(t), d = dist(x, y, home[0], home[1]) || 1;
    return [home[0] + (x - home[0]) / d * r, home[1] + (y - home[1]) / d * r];
  },
  build(pi, t, center, workers, minR, maxR) {
    const s = BT[t].s;
    const cands = workers.filter(w => w.st !== 'build' && !(w.st === 'gather' && w.carryA > 5)).sort((a, b) => dist(a.x, a.y, center[0], center[1]) - dist(b.x, b.y, center[0], center[1]));
    const w = cands[0] || workers[0]; if (!w) return;
    for (let tries = 0; tries < 60; tries++) {
      const ang = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR) + tries * 0.1;
      const x = Math.round(center[0] + Math.cos(ang) * r - s / 2), y = Math.round(center[1] + Math.sin(ang) * r - s / 2);
      if (canPlace(t, x, y, true)) { this.ex(pi, { a: 'bd', u: [w.id], t, x, y }); return true; }
    }
    return false;
  },
};
