'use strict';
// ---- HUD, menus, touch / S Pen input and the main loop ----
const $ = id => document.getElementById(id);
let MODE = 'demo';   // demo | sp | host | guest
let PAUSED = false;

const SV = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const GLYPH = {
  stop: SV('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'),
  placeOk: SV('<path d="M5 12l5 5 9-10" fill="none" stroke="#9be37a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'),
  placeNo: SV('<path d="M6 6l12 12M18 6L6 18" fill="none" stroke="#ff8a70" stroke-width="3" stroke-linecap="round"/>'),
  del: SV('<path d="M4 20h16M7 20v-8l5-4 5 4v8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15 3l-6 9M9 3l6 9" stroke="#ff8a70" stroke-width="2.4" stroke-linecap="round"/>'),
 tup: SV('<path d="M12 20V6M6 11l6-6 6 6" fill="none" stroke="#ffcf5a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'),
 gar: SV('<path d="M4 20V10l8-5 8 5v10z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="13" r="2.2" fill="currentColor"/><path d="M8.5 20c0-3 1.6-4.5 3.5-4.5s3.5 1.5 3.5 4.5" fill="currentColor"/>'),
  ungar: SV('<path d="M4 20V10l8-5 8 5v10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 12v8M8.5 16.5L12 20l3.5-3.5" fill="none" stroke="#9be37a" stroke-width="2.2" stroke-linecap="round"/>'),
  bell: SV('<path d="M6 16c1-1.5 1-4 1-6a5 5 0 0110 0c0 2 0 4.5 1 6z" fill="none" stroke="#ffcf5a" stroke-width="2"/><path d="M5 16h14M10.5 19a1.6 1.6 0 003 0" stroke="#ffcf5a" stroke-width="2" fill="none" stroke-linecap="round"/>'),
  rs_atk: SV('<path d="M5 19L17 7M14 5l5 5M7 15l2 2" fill="none" stroke="#ff9a70" stroke-width="2.4" stroke-linecap="round"/>'),
  rs_arm: SV('<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z" fill="none" stroke="#9fd0ff" stroke-width="2.2"/>'),
  rs_gat: SV('<path d="M5 20l9-9M12 6c2-2 5-2 7 0-2 0-3 1-4 2l-2 2-3-3z" fill="none" stroke="#9be37a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
  fm0: SV('<circle cx="8" cy="8" r="2" fill="currentColor"/><circle cx="12" cy="8" r="2" fill="currentColor"/><circle cx="16" cy="8" r="2" fill="currentColor"/><circle cx="8" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="8" cy="16" r="2" fill="currentColor"/><circle cx="12" cy="16" r="2" fill="currentColor"/><circle cx="16" cy="16" r="2" fill="currentColor"/>'),
  fm1: SV('<circle cx="3" cy="12" r="2" fill="currentColor"/><circle cx="7.5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="16.5" cy="12" r="2" fill="currentColor"/><circle cx="21" cy="12" r="2" fill="currentColor"/>'),
  fm2: SV('<circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="18" cy="8.5" r="2" fill="currentColor"/><circle cx="18" cy="15.5" r="2" fill="currentColor"/><circle cx="12" cy="19" r="2" fill="currentColor"/><circle cx="6" cy="15.5" r="2" fill="currentColor"/><circle cx="6" cy="8.5" r="2" fill="currentColor"/>'),
  fm3: SV('<circle cx="5" cy="19" r="2" fill="currentColor"/><circle cx="8.5" cy="15.5" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="15.5" cy="8.5" r="2" fill="currentColor"/><circle cx="19" cy="5" r="2" fill="currentColor"/>'),
  fm4: SV('<circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="8" cy="10" r="2" fill="currentColor"/><circle cx="16" cy="10" r="2" fill="currentColor"/><circle cx="4" cy="15" r="2" fill="currentColor"/><circle cx="20" cy="15" r="2" fill="currentColor"/>'),
  fm5: SV('<circle cx="5" cy="8" r="2" fill="currentColor"/><circle cx="10" cy="8" r="2" fill="currentColor"/><circle cx="15" cy="8" r="2" fill="currentColor"/><circle cx="20" cy="8" r="2" fill="currentColor"/><circle cx="7.5" cy="16" r="2" fill="currentColor"/><circle cx="12.5" cy="16" r="2" fill="currentColor"/><circle cx="17.5" cy="16" r="2" fill="currentColor"/>'),
  fm7: SV('<circle cx="12" cy="12" r="2" fill="#ffcf5a"/><circle cx="5" cy="5" r="2" fill="currentColor"/><circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="19" cy="5" r="2" fill="currentColor"/><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/><circle cx="5" cy="19" r="2" fill="currentColor"/><circle cx="12" cy="19" r="2" fill="currentColor"/><circle cx="19" cy="19" r="2" fill="currentColor"/>'),
  fm8: SV('<circle cx="9" cy="4" r="2" fill="currentColor"/><circle cx="15" cy="4" r="2" fill="currentColor"/><circle cx="9" cy="10" r="2" fill="currentColor"/><circle cx="15" cy="10" r="2" fill="currentColor"/><circle cx="9" cy="16" r="2" fill="currentColor"/><circle cx="15" cy="16" r="2" fill="currentColor"/><path d="M12 19v4" stroke="currentColor" stroke-width="1.5"/>'),
  fm6: SV('<circle cx="4" cy="5" r="2" fill="currentColor"/><circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="20" cy="5" r="2" fill="currentColor"/><circle cx="8" cy="12" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="4" cy="19" r="2" fill="currentColor"/><circle cx="12" cy="19" r="2" fill="currentColor"/><circle cx="20" cy="19" r="2" fill="currentColor"/>'),
  ex: SV('<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 8.5l-2 5-5 2 2-5z" fill="#ffcf5a"/>'),
  gd: SV('<path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z" fill="none" stroke="#9be37a" stroke-width="2"/><path d="M12 8v8M8 12h8" stroke="#9be37a" stroke-width="2"/>'),
  pt: SV('<path d="M4 9h13l-3-3M20 15H7l3 3" fill="none" stroke="#9fd0ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
  sn0: SV('<path d="M5 19L19 5M13 5h6v6" fill="none" stroke="#ff9a70" stroke-width="2.4" stroke-linecap="round"/>'),
  sn1: SV('<path d="M12 4v13M7 12l5 5 5-5M5 20h14" fill="none" stroke="#ffcf5a" stroke-width="2.4" stroke-linecap="round"/>'),
  sgrp: SV('<path d="M5 4h11l3 3v13H5z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 4v5h7V4M8 20v-6h8v6" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
  x: SV('<rect x="6" y="10" width="12" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 10V7a3 3 0 016 0v3" fill="none" stroke="currentColor" stroke-width="2"/>'),
};
GLYPH.unload = GLYPH.ungar; GLYPH.rs_frm = GLYPH.rs_gat; GLYPH.rs_edu = GLYPH.rs_arm;
const TKEY = { wrk: 'w', inf: 'z', pik: 'a', rng: 'x', cav: 'c', har: 'b', sie: 'v', aa: 'q', hro: 'h', prs: 'p', prp: 'o', spy: 'y', fsh: 'f', nav: 'n', sub: 'm', bsh: 'j', trn: 't', air: 'i', hel: 'u', bmb: 'k', sft: 'i', scr: 'k' };
GLYPH.rs_uin = GLYPH.rs_ucv = GLYPH.rs_unv = GLYPH.rs_uar = GLYPH.rs_atk;
GLYPH.rs_med = SV('<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z" fill="#ff6a6a"/>');
// a picture for a chip or the selection: the icon with its empty margins (and soft shadow) cut away, the whole
// building or unit fitted into a square. It is made once per picture; until then the plain icon shows.
const FRAMED = new Map();
function framedIcon(kind, key, ci) {
  const src = iconURL(kind, key, ci, 1);
  const f = FRAMED.get(src);
  if (f) return f === 1 ? src : f;
  if (FRAMED.size > 240) FRAMED.clear();
  FRAMED.set(src, 1);
  try {
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth, h = img.naturalHeight; if (!w || !h) return;
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, w, h).data;
        const box = th => { let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) if (d[(y * w + xx) * 4 + 3] >= th) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; } return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1]; };
        const b = box(120) || box(8); if (!b) { FRAMED.set(src, src); return; }
        const bw = b[2] - b[0], bh = b[3] - b[1], S = 132, m = 6, sc = Math.min((S - 2 * m) / bw, (S - 2 * m) / bh);
        const o = document.createElement('canvas'); o.width = S; o.height = S;
        const ox = o.getContext('2d'); ox.imageSmoothingQuality = 'high';
        ox.drawImage(c, b[0], b[1], bw, bh, (S - bw * sc) / 2, (S - bh * sc) / 2, bw * sc, bh * sc);
        FRAMED.set(src, o.toDataURL());
        // one redraw for a batch of pictures (opening the build menu makes many at once)
        clearTimeout(framedIcon.t); framedIcon.t = setTimeout(() => { UI.cgH = UI.cgHR = null; UI.sig = ''; if (G && MODE !== 'demo') { UI.drawGroups(); UI.render(); } }, 60);
      } catch (e) { FRAMED.set(src, src); }
    };
    img.src = src;
  } catch (e) { FRAMED.set(src, src); }
  return src;
}
const UI = {
  sel: [], selSet: new Set(), place: null, amove: false, fm: 0, order: null, inspect: null, sig: '', alertT: -99, over: false,

  setSel(ids) {
    this.sel = ids.filter(id => G.m.has(id)); this.selSet = new Set(this.sel); this.inspect = null; this.order = null; this.sig = ''; this.render();
  },
  myUnits() { return this.sel.map(id => G.m.get(id)).filter(e => e && e.k === 1 && e.o === R.pid); },
  myWorkers() { return this.myUnits().filter(u => UT[u.t].role === 'wrk'); },
  issue(c) {
    // the unit answers in its own voice; a short tick when it stays quiet
    if (!SND.ack(c)) SND.play(c.a === 'mv' || c.a === 'at' || c.a === 'ga' || c.a === 'gf' || c.a === 'hb' ? 'order' : 'click');
    if (MODE === 'guest') NET.send(c); else exec(R.pid, c);
  },
  toast(text, kind) {
    const t = document.createElement('div'); t.className = 'toast' + (kind ? ' ' + kind : ''); t.textContent = text;
    $('toasts').appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600); setTimeout(() => t.remove(), 3200);
    while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  },

  // ---------- events from the game ----------
  onEpoch(pi) {
    if (MODE === 'demo') return;
    const p = G.players[pi];
    if (pi === R.pid) { this.toast('ახალი ეპოქა: ' + EPOCHS[p.e].n, 'big'); SND.play('epoch'); ICONS.clear(); this.sig = ''; }
    else this.toast(p.name + ' გადავიდა ეპოქაში: ' + EPOCHS[p.e].n);
  },
  onDefeat(pi) {
    if (MODE === 'demo') { setTimeout(() => startDemo(), 3000); return; }
    const p = G.players[pi];
    if (pi === R.pid) { this.gameOver(false); return; }
    this.toast(p.name + ' დამარცხდა');
    if (MODE === 'host') NET.emit('over', statsPack());
    if (G.players.every((q, i) => i === R.pid || !q.alive || allied(i, R.pid))) this.gameOver(true);
  },
  onGarFull(b) { if (MODE !== 'demo' && b.o === R.pid) this.toast('ყველა ვერ გამოვიდა: სახლი გჭირდება. შიგნით დარჩა ' + b.gar.length); },
  onTech(pi, k) { if (MODE !== 'demo' && pi === R.pid) { this.toast('კვლევა დასრულდა: ' + TECH[k].n + ' ' + G.players[pi].tech[k], 'big'); this.sig = ''; } },
  onBuilt(b, up) { if (MODE !== 'demo' && b.o === R.pid) { this.toast(up ? 'კოშკი განვითარდა: ' + TOWER_UP[b.lv].n : BT[b.t].n + ' აშენდა'); this.sig = ''; } },
  onUpgrade(b) { if (MODE !== 'demo' && b.o === R.pid) { this.toast('საწყობი ქალაქის ცენტრად იქცა!', 'big'); SND.play('epoch'); this.sig = ''; } },
  onConvert(t, o) { if (MODE === 'demo') return; if (o === R.pid) this.toast('მტრის ერთეული შენკენ გადმოვიდა'); else if (t.o !== R.pid && this.selSet.has(t.id)) this.setSel(this.sel.filter(i => i !== t.id)); this.sig = ''; },
  onGift(from, to, r, n) { if (MODE !== 'demo' && to === R.pid && G.players[from]) this.toast(G.players[from].name + '-მა გამოგიგზავნა ' + n + ' ' + RESN[r], 'big'); },
  onWolf(u) { if (MODE === 'demo') return; const t = performance.now(); if (t - (this.wolfT || 0) < 15000) return; this.wolfT = t; this.toast('მგელი მუშას დაესხა თავს!', 'alert'); addAlert(u); },
  onIce(on) { if (MODE !== 'demo') this.toast(on ? 'მდინარე იყინება, ნაპირებიდან: მალე ჯარი ყინულზე გადავა' : 'ყინული დადნა', on ? 'big' : undefined); },
  onFire(b) {
    if (MODE === 'demo' || !G || !b) return;
    if (b.o === R.pid) { this.toast('საწყობს ცეცხლი გაუჩნდა! გაგზავნე მუშები შესაკეთებლად, ისინი ჩააქრობენ', 'alert'); SND.play('alert'); }
    else if (G.ents.some(u => u.k === 1 && u.o === R.pid && UT[u.t].role === 'spy' && dist(u.x, u.y, b.x + b.s / 2, b.y + b.s / 2) < b.s + 2)) this.toast('ჯაშუშმა მტრის საწყობს ცეცხლი წაუკიდა');
  },
  onWonderStart(o) {
    if (MODE === 'demo' || !G || !G.players[o]) return;
    if (o === R.pid) this.toast('საოცრების შენება დაიწყო. მეტოქეებს ეს ეცნობათ');
    else { this.toast(G.players[o].name + '-მა საოცრების შენება დაიწყო!', 'alert'); SND.play('epoch'); }
  },
  onTrained(u) { if (MODE !== 'demo' && u.o === R.pid) SND.trained(u); },
  // what keeps a person out of the room, in plain words
  netWarn(k) {
    const el = $('lobbyWarn'); if (!el) return;
    if (!k) { el.hidden = true; el.textContent = ''; return; }
    el.textContent = k === 'refused'
      ? 'Claude შენს შეტყობინებებს ოთახში არ უშვებს: ამ თამაშის ყურება შეგიძლია, თამაში კი არა. თამაშის პატრონმა Share-ში უნდა მოგიწვიოს შენი Claude-ის ანგარიშით, თამაშის უფლებით (Editor). საჯარო ბმული საკმარისი არ არის. მოწვევის მერე გვერდი თავიდან ჩატვირთე.'
      : NET.room && NET.room.p2p ? 'ოთახიდან პასუხი არ მოდის. შეამოწმე კოდი და ის, რომ მასპინძელს ოთახი ღია აქვს.'
      : 'ოთახიდან პასუხი არ მოდის. შეამოწმე კოდი და ის, რომ მასპინძელი ამ ოთახშია. თუ ორივე სწორია, ალბათ ამ თამაშზე მოწვევა გაკლია: თამაშის პატრონმა Share-ში უნდა მოგიწვიოს შენი Claude-ის ანგარიშით, თამაშის უფლებით (Editor).';
    el.hidden = false;
  },
  netLost() {
    if (MODE !== 'guest' || this.over) return;
    // the host already sent the results: the game ended, its page just closed
    if (NET.stats && NET.stats.fin) { this.guestOver(NET.stats); return; }
    this.over = true; this.showScreen('over'); $('overTitle').textContent = 'კავშირი გაწყდა'; $('overText').textContent = 'ოთახის მასპინძელთან კავშირი დაიკარგა.';
    if (NET.stats && typeof STATS !== 'undefined') STATS.show(NET.stats); else $('overStats').innerHTML = '';
  },
  // the host says the game is over: take who is still standing from it and show this phone's own result
  guestOver(d) {
    if (MODE !== 'guest' || !G) return;
    (d.p || []).forEach((q, i) => { const p = G.players[i]; if (p && p.alive && q && !q.a) { p.alive = false; this.onDefeat(i); } });
    if (this.over) { if (typeof STATS !== 'undefined') STATS.show(d); return; }
    const me = G.players[R.pid];
    if (me && !me.alive) { this.gameOver(false); return; }
    if (G.players.every((q, i) => i === R.pid || !q.alive || allied(i, R.pid))) { this.gameOver(true); return; }
    // the host lost while others still play: its page ran the game, so the game ends here too
    this.over = true; this.showScreen('over'); SND.play('victory');
    $('overTitle').textContent = 'თამაში დასრულდა'; $('overText').textContent = 'მასპინძელი დამარცხდა, ამიტომ თამაში აქ მთავრდება.';
    if (typeof STATS !== 'undefined') STATS.show(d);
  },
  gameOver(win) {
    if (this.over) return; this.over = true;
    if (MODE === 'sp') SAVE.clear();
    const p = G.players[R.pid];
    this.showScreen('over');
    $('overTitle').textContent = win ? 'გამარჯვება!' : 'დამარცხება';
    SND.play(win ? 'victory' : 'defeat');
    $('overText').textContent = win ? 'შენმა იმპერიამ ყველა მეტოქე დაამარცხა.' : 'შენი ქალაქის ცენტრი დაეცა.';
    if (MODE === 'guest') { if (NET.stats) STATS.show(NET.stats); else $('overStats').innerHTML = '<p class="note">სტატისტიკა მასპინძლისგან მოდის…</p>'; }
    else STATS.show(statsPack());
    if (MODE === 'host') { if (gameDecided()) this.sendFin(); else NET.pendFin = true; } // the host's page runs the game: it goes on while its allies still fight
  },
  // send the results now and again for a minute, so a phone that missed one message still gets them
  // sending resources to an ally, from the pause menu
  giftBox() {
    const box = $('giftBox'); if (!box) return;
    const allies = G ? G.players.map((q, i) => i).filter(i => i !== R.pid && G.players[i].alive && allied(i, R.pid)) : [];
    if (MODE === 'demo' || !allies.length || !G.players[R.pid] || !G.players[R.pid].alive) { box.hidden = true; return; }
    const to = allies[0], p = G.players[R.pid];
    $('giftTo').textContent = 'მოკავშირეს (' + G.players[to].name + ') გაუგზავნე:';
    $('giftBtns').innerHTML = ['food', 'wood', 'stone', 'gold', 'iron'].map(r => `<div class="gf"><span>${RESN[r]} <b>${Math.floor(p.res[r] || 0)}</b></span><button data-to="${to}" data-r="${r}" data-n="100">+100</button><button data-to="${to}" data-r="${r}" data-n="500">+500</button></div>`).join('');
    box.hidden = false;
  },
  sendFin() {
    const send = () => { const d = statsPack(); d.fin = 1; NET.emit('over', d); };
    send(); clearInterval(NET.overT); let n = 0; NET.overT = setInterval(() => { if (MODE !== 'host' || ++n > 30) { clearInterval(NET.overT); return; } send(); }, 2000);
  },

  // ---------- HUD ----------
  hud() {
    if (!G || MODE === 'demo' || R.pid < 0) return;
    const p = G.players[R.pid];
    for (const r of RES) $('r_' + r).textContent = Math.floor(p.res[r]);
    $('r_pop').textContent = p.pop + '/' + p.cap;
    $('r_pop').parentElement.classList.toggle('warn', p.pop >= p.cap);
    $('epochName').textContent = EPOCHS[p.e].n;
    { const st = $('seaTag'), dt = $('dnTag');
      if (st) { st.hidden = !G.sea; if (G.sea) { const sn = seasonOf(G.t); if (st.textContent !== SEASONS[sn]) { st.textContent = SEASONS[sn]; st.className = 'tchip s' + sn; } } }
      if (dt) { dt.hidden = !G.dn; if (G.dn) { const night = daylight(G.t) < 0.5, tx = night ? '☾ ღამე' : '☀ დღე'; if (dt.textContent !== tx) { dt.textContent = tx; dt.classList.toggle('night', night); } } } }
    this.layoutTop();
    // a season or the ice is about to change: say so once
    if (G.sea && MODE !== 'demo') {
      const sn = seasonOf(G.t); if (this.lastSea !== sn) { if (this.lastSea != null) this.toast(SEASONS[sn] + (sn === 3 ? ': ფერმები ნაკლებს იძლევა, მალე მდინარე გაიყინება' : sn === 0 ? ': ყინული დადნა' : ''), sn === 3 ? 'big' : undefined); this.lastSea = sn; }
      const toMelt = iceMeltIn(G.t);
      if (G.frozen !== undefined && toMelt < 20 && !this.meltWarned) { this.meltWarned = true; this.toast('ყინული 20 წამში დნობას იწყებს, ნაპირებიდან: ჯარი ყინულიდან გაიყვანე', 'alert'); }
      if (!iceDue(G.t)) this.meltWarned = false;
    }
    const adv = $('advBar');
    if (p.adv >= 0 && p.e < G.emax) { adv.style.display = 'block'; adv.firstChild.style.width = (100 * (1 - p.adv / EPOCHS[p.e + 1].time)) + '%'; }
    else adv.style.display = 'none';
    if (p.underAttack && G.t - p.underAttack < 1.5 && G.t - this.alertT > 20) { this.alertT = G.t; this.toast('თავს გესხმიან!', 'alert'); SND.play('alert'); }
    const idle = G.ents.filter(e => e.o === R.pid && e.k === 1 && (UT[e.t].role === 'wrk' || UT[e.t].role === 'fsh') && (e.st === 'idle' || (MODE === 'guest' && e.anim === 0)));
    $('bIdle').querySelector('b').textContent = MODE === 'guest' ? '' : idle.length;
    $('bIdle').classList.toggle('hot', MODE !== 'guest' && idle.length > 0);
    $('bAmove').classList.toggle('on', this.amove);
    this.drawGroups();
    this.render();
    this.moreCmds();
  },
  // the two top bars can change height (a phone held upright, big numbers): what sits under them follows
  layoutTop() {
    const a = $('top'), b = $('resBar'), hud = $('hud'); if (!a || !b || !hud || hud.hidden) return;
    for (let k = 0; k < 2; k++) {
      const t1 = Math.round(a.getBoundingClientRect().bottom), t2 = Math.round(b.getBoundingClientRect().bottom);
      if (!(t1 > 0) || !(t2 > 0)) return;
      // the right column starts under the first bar, or under both when the resources bar reaches that far (a narrow screen)
      const tr = a.contains(b) ? t1 : b.getBoundingClientRect().right > innerWidth - 90 ? Math.max(t1, t2) : t1;
      if (t1 === this.top1 && t2 === this.top2 && tr === this.topR) return;
      this.top1 = t1; this.top2 = t2; this.topR = tr;
      const st = document.documentElement.style; st.setProperty('--top1', t1 + 'px'); st.setProperty('--top2', Math.max(t1, t2) + 'px'); st.setProperty('--topR', tr + 'px');
    }
  },
  // the row of buttons scrolls sideways when it is longer than the panel: fade its end so that shows
  moreCmds() { const c = $('cmds'); if (c) c.classList.toggle('more', c.scrollWidth - c.scrollLeft - c.clientWidth > 4); },
  render() {
    if (!G || MODE === 'demo') return;
    const p = G.players[R.pid];
    const ents = this.sel.map(id => G.m.get(id)).filter(Boolean);
    if (ents.length !== this.sel.length) { this.sel = ents.map(e => e.id); this.selSet = new Set(this.sel); }
    const sig = JSON.stringify([this.sel, ents.map(e => [e.t, e.done, e.lv, e.upT > 0, e.q && e.q.length, e.q && e.q[0], e.gar ? Math.min(e.gar.length, 15) >> 2 : (e.garN || 0) >> 2]), p.e, p.adv >= 0, RES.map(r => Math.floor(p.res[r] / 25)), !!this.place, this.place && this.place.start ? [this.place.x, this.place.y] : 0, this.inspect && this.inspect.id, this.inspect && Math.ceil(this.inspect.a), this.buildMenu]);
    if (sig !== this.sig) { this.sig = sig; this.build(ents, p); }
    this.updateBars(ents, p);
  },
  btn(act, icon, label, sub, ok, extra, key) {
    const txt = !icon && !GLYPH[act];
    const glyph = icon ? `<img src="${icon}" alt="" draggable="false">` : (GLYPH[act] || `<span>${esc(label)}</span>`);
    return `<button class="cmd${txt ? ' txt' : ''}${ok === false ? ' no' : ''}" data-act="${act}" data-tip="${esc(label)}" data-sub="${esc(sub || '')}" aria-label="${esc(label)}" ${key ? `data-key="${key}"` : ''} ${extra || ''}>${glyph}${key ? `<kbd>${key.toUpperCase()}</kbd>` : ''}</button>`;
  },
  build(ents, p) {
    const info = $('selInfo'), cmds = $('cmds');
    let ih = '', ch = '';
    const ci = p.col;
    if (this.place) {
      const pl = this.place;
      if (pl.t === 'wall') {
        const wi = this.wallInfo(pl, p);
        ih = `<div class="s1"><div><b>${esc(BT.wall.n)}</b><small>${pl.start ? `${wi.n} ნაწილი, ${wi.cost} ქვა${wi.n > wi.pay ? `. ქვა ეყოფა ${wi.pay}-ს` : ''}. მიიტანე ბოლომდე და დააჭირე` : 'დააჭირე, სადაც კედელი იწყება, მერე მიიტანე იქ, სადაც მთავრდება'}</small></div></div>`;
        ch = this.btn('placeOk', null, pl.start ? 'კედლის აშენება' : 'დასაწყისი აქ', pl.start ? wi.cost + ' ქვა' : costStr(BT.wall.cost) + ' ერთი ნაწილი') + this.btn('placeNo', null, 'დასრულება', 'არჩევანი ქრება, დადებულები შენდება');
      } else {
        ih = `<div class="s1"><div><b>${esc(BT[pl.t].n)}</b><small>შეეხე რუკას, მერე დაადასტურე. რამდენიც გინდა, იმდენი დადე, ✕ ამთავრებს</small></div></div>`;
        const bs = BT[pl.t].bridge ? bridgeSpot(pl.t, pl.x, pl.y) : null;
        ch = this.btn('placeOk', null, 'აშენება', bs ? costStr(bridgeCost(bs.n)) + ` · ${bs.n} უჯრა` : costStr(BT[pl.t].cost)) + this.btn('placeNo', null, 'დასრულება', 'არჩევანი ქრება, დადებულები შენდება');
      }
    } else if (this.inspect) {
      const r = this.inspect;
      ih = `<div class="s1"><div><b>${{ tree: 'ტყე', berry: 'კენკრის ბუჩქი', gold: 'ოქროს საბადო', stone: 'ქვის კარიერი', iron: 'რკინის საბადო', fish: 'თევზი' }[r.t]}</b><small>${Math.ceil(r.a)} ${RESN[RT[r.t].r]}${RT[r.t].cap && MODE !== 'guest' ? ` · მუშა ${slotsUsed(r, null)}/${RT[r.t].cap}` : ''}</small></div></div>`;
    } else if (ents.length) {
      const e = ents[0];
      const mine = e.o === R.pid;
      if (ents.length === 1) {
        const name = e.k === 1 ? UT[e.t].n : BT[e.t].n;
        ih = `<div class="s1"><img src="${framedIcon(e.k === 1 ? 'u' : 'b', e.t, G.players[e.o].col)}" alt="" draggable="false"><div><b${name.length > 22 ? ' class="long2"' : name.length > 15 ? ' class="long"' : ''} style="${mine ? '' : 'color:' + COLORS[G.players[e.o].col].l}">${esc(name)}</b><i class="hp"><i id="selHp"></i></i><small id="selStat"></small></div></div>`;
      } else {
        const groups = {};
        for (const u of ents) (groups[u.t] = groups[u.t] || []).push(u.id);
        ih = '<div class="groups">' + Object.keys(groups).map(t => `<button class="grp" data-act="grp" data-t="${t}" aria-label="${esc((UT[t] || BT[t]).n)}"><img src="${framedIcon(UT[t] ? 'u' : 'b', t, ci)}" alt="" draggable="false"><b>${groups[t].length}</b></button>`).join('') + '</div>';
      }
      if (mine) {
        const units = ents.filter(x => x.k === 1);
        const workers = units.filter(u => UT[u.t].role === 'wrk');
        if (units.length) {
          if (workers.length) {
            const keys = { house: 'e', farm: 'f', store: 'r', bar: 'b', fac: 'v', tower: 't', market: 'm', wonder: 'o', dock: 'k', bridge: 'j', wall: 'w', gate: 'g', temple: 'p', airport: 'a', fort: 'q', univ: 'y', hosp: 'h', spaceport: 'x' };
            for (const t of ['house', 'farm', 'store', 'bar', 'fac', 'tower', 'wall', 'market', 'temple', 'univ', 'hosp', 'fort', 'spyh', 'dock', 'bridge', 'airport', 'spaceport', 'wonder']) {
              const d = BT[t], needB = d.after && !hasBuilt(R.pid, d.after), lock = (d.ep || 0) > p.e || needB, full = t === 'tower' && towerFull(R.pid);
              const lim = t === 'tower' && G.towerMax ? ` (${towerCount(R.pid)}/${G.towerMax})` : '';
              ch += this.btn('bld', framedIcon('b', t, ci), d.n + lim, lock ? 'საჭიროა: ' + (needB ? BT[d.after].n : EPOCHS[d.ep].n) : full ? 'კოშკების ლიმიტი ამოიწურა' : costStr(d.cost), !lock && !full && canPay(p, d.cost), `data-t="${t}"`, keys[t]);
            }
          }
          if (workers.length) ch += this.btn('gar', null, 'ჩასახლება', 'დააჭირე, მერე შეეხე საწყობს ან ფერმას. 5, 15 და 50 მუშაზე ბონუსია', true, '', 'g');
          ch += this.btn('stop', null, 'გაჩერება', '', true, '', 's');
          const prp = units.filter(u => UT[u.t].power); if (prp.length) { const rd = prp.filter(u => !(u.pw > G.t)).length; ch += this.btn('cl', null, 'სტიქია', rd ? 'ელვა და ქარიშხალი მტერს აზიანებს · მზადაა: ' + rd : 'ძალა აღდგება: ' + Math.ceil(Math.min(...prp.map(u => u.pw - G.t))) + ' წმ', rd > 0, '', 'l'); }
          if (units.some(u => UT[u.t].cargo && ((u.cargo && u.cargo.length) || u.garN))) ch += this.btn('unload', null, 'გადმოსხმა', 'ხომალდიდან ყველა გადადის ახლო ნაპირზე', true, '', 'u');
          const army = units.filter(u => UT[u.t].role !== 'wrk');
          if (army.length) {
            const hold = army.every(u => u.hold);
            ch += '<span class="sep"></span>' + this.btn('fm' + this.fm, null, 'წყობა: ' + FORMS[this.fm], 'შეეხე შესაცვლელად. ' + FORMS.join(', '), true, 'data-act2="fm"', 'k');
            ch += this.btn('gd', null, 'ადგილის დაცვა', 'მერე შეეხე რუკას: იქ დადგებიან და მოსულ მტერს შეებრძოლებიან', true, '', 'p');
            ch += this.btn('pt', null, 'პატრული', 'მერე შეეხე რუკას: აქედან იქამდე ივლიან წინ და უკან', true, '', 'l');
            ch += this.btn('ex', null, 'დაზვერვა', 'თავისით ივლიან რუკაზე და მტერს ეძებენ', true, '', 'j');
            ch += this.btn(hold ? 'sn1' : 'sn0', null, hold ? 'ადგილზე დგომა' : 'შეტევითი ქცევა', hold ? 'არ მისდევენ, მხოლოდ ახლოს ურტყამენ. შეეხე: შეტევითი' : 'მტერს მისდევენ. შეეხე: ადგილზე დგომა', true, 'data-act2="sn"', 'y');
          }
          ch += this.btn('sgrp', null, 'ჯგუფის შენახვა', 'მონიშნულები ინახება ნომრით, ქვემოთ', true);
        } else if (ents.length > 1 && ents.every(x => x.k === 2)) {
          const roles = [];
          for (const b of ents) for (const r of trainRoles(b)) if (!roles.includes(r)) roles.push(r);
          for (const role of roles) {
            const key = role === 'wrk' ? 'wrk' + p.e : bestUnit(role, p.e); if (!key) continue;
            const n = ents.filter(b => trainRoles(b).includes(role)).length;
            ch += this.btn('train', framedIcon('u', key, ci), UT[key].n + ' ×' + n, 'თითო ყველა მონიშნულ შენობაში · ' + costStr(UT[key].cost), canPay(p, UT[key].cost), `data-r="${role}"`, TKEY[role]);
          }
          if (ents.some(b => (b.gar ? b.gar.length : b.garN))) ch += this.btn('ungar', null, 'ყველადან გამოყვანა', 'ყველა მონიშნული შენობიდან', true, '', 'u');
          ch += this.btn('sgrp', null, 'ჯგუფის შენახვა', 'მონიშნულები ინახება ნომრით, ქვემოთ', true);
        } else if (ents.length === 1 && e.k === 2) {
          const d = BT[e.t];
          if (e.done && d.train) {
            for (const role of d.train) {
              const key = role === 'wrk' ? 'wrk' + p.e : bestUnit(role, p.e);
              if (!key) { const fe = UNAMES[role].findIndex(Boolean); ch += this.btn('x', framedIcon('u', role + fe, ci), UNAMES[role][fe], 'საჭიროა: ' + EPOCHS[fe].n, false); continue; } // its own picture, dimmed, with a small lock
              if (role === 'spy' && spyCount(R.pid) >= 2) { ch += this.btn('x', framedIcon('u', key, ci), UT[key].n, 'ჯაშუში ერთდროულად მაქსიმუმ 2 გყავს', false); continue; }
              if (role === 'hro' && G.ents.some(x => x.k === 1 && x.o === R.pid && UT[x.t].hero)) { ch += this.btn('x', framedIcon('u', key, ci), UT[key].n, 'გმირი ერთდროულად მხოლოდ ერთი გყავს', false); continue; }
              ch += this.btn('train', framedIcon('u', key, ci), UT[key].n, costStr(UT[key].cost), canPay(p, UT[key].cost), `data-r="${role}"`, TKEY[role]);
            }
            if (e.t === 'tc' && p.e < G.emax) {
              const nx = EPOCHS[p.e + 1];
              ch += p.adv >= 0 ? this.btn('cadv', framedIcon('e', p.e + 1, ci), 'გადასვლის გაუქმება', nx.n) : this.btn('adv', framedIcon('e', p.e + 1, ci), nx.n, costStr(nx.cost), canPay(p, nx.cost), '', 'n');
            }
            if (e.q.length) ch += '<span class="sep"></span>' + e.q.map((k, i) => `<button class="qi" data-act="cq" data-i="${i}" aria-label="გაუქმება"><img src="${framedIcon('u', k, ci)}" alt="">${i === 0 ? '<i id="qProg"></i>' : ''}</button>`).join('');
          }
          if (e.done && techAt(e.t).length) {
            ch += '<span class="sep"></span>';
            if (e.rsT > 0) ch += this.btn('x', null, 'კვლევა: ' + TECH[e.rsK].n, 'მიმდინარეობს', false);
            else for (const k of techAt(e.t)) {
              const T = TECH[k], l = p.tech[k] || 0, mx = techMax(p, k);
              ch += this.btn('rs_' + k, null, T.n + ' ' + (l + 1), l >= mx ? (T.max && l >= T.max ? 'ბოლო დონე მიღწეულია' : 'შემდეგი დონე მომდევნო ეპოქაში') : costStr(T.cost(l)) + ' · ' + T.d, l < mx && canPay(p, T.cost(l)), `data-k="${k}"`);
            }
            if (e.t === 'tc') ch += this.btn('bell', null, 'განგაში', 'ახლომახლო მუშები ცენტრში შევლენ და ისრებს ისვრიან', true, '', 'g');
          }
          if (e.t === 'market' && e.done) {
            for (const r of ['food', 'wood', 'stone', 'iron']) {
              ch += this.btn('mk', null, '100 ' + RESN[r] + ' გაყიდვა', '+' + Math.floor(p.price[r] * 0.7) + ' ოქრო', p.res[r] >= 100, `data-k="${r}" data-s="1"`);
              ch += this.btn('mk', null, '100 ' + RESN[r] + ' ყიდვა', p.price[r] + ' ოქრო', p.res.gold >= p.price[r], `data-k="${r}" data-s="0"`);
            }
          }
          if (e.t === 'tower' && e.done) {
            const nx = TOWER_UP[(e.lv || 0) + 1];
            if (e.upT > 0) ch += this.btn('x', null, 'მიმდინარეობს განვითარება', TOWER_UP[(e.lv || 0) + 1].n, false);
            else if (nx) ch += this.btn('tup', null, 'განვითარება: ' + nx.n, nx.ep > p.e ? 'საჭიროა: ' + EPOCHS[nx.ep].n : costStr(nx.cost) + ` · მანძილი +${nx.rng}, ძალა x${nx.dmg}`, nx.ep <= p.e && canPay(p, nx.cost), '', 'u');
          }
          const gn = e.gar ? e.gar.length : (e.garN || 0);
          if ((e.t === 'farm' || e.t === 'store') && e.done && e.o === R.pid && gn < 50) ch += this.btn('gin', null, 'ჩასახლება', 'ახლომახლო 5 უსაქმური მუშა შევა. ' + (e.t === 'farm' ? '5-ზე საკვები x1.25, 15-ზე x1.5, 50-ზე x2' : '50-ზე ქალაქის ცენტრად იქცევა'), true, `data-b="${e.id}"`);
          if (e.t === 'farm' && e.done && e.o === R.pid) { const miss = 8 - (e.plots || []).length; ch += this.btn('sow', null, 'დათესვა', miss > 0 ? 'ცარიელ ნაკვეთებს ხელახლა დათესავს, თითო 10 ხე' : 'ყველა ნაკვეთი დათესილია', miss > 0 && canPay(p, { wood: 10 }), `data-b="${e.id}"`); }
          if ((e.t === 'farm' || e.t === 'tc') && e.done && gn) ch += this.btn('ungar', null, 'მუშების გამოყვანა', gn + ' მუშა გამოვა', true, '', 'u');
          if (e.t === 'store' && e.done) {
            if (gn >= 5) ch += this.btn('train', framedIcon('u', 'wrk' + p.e, ci), UT['wrk' + p.e].n, costStr(UT['wrk' + p.e].cost), canPay(p, UT['wrk' + p.e].cost), 'data-r="wrk"', 'w');
            if (gn) ch += this.btn('ungar', null, 'მუშების გამოყვანა', gn + ' მუშა გამოვა', true, '', 'u');
            if (e.q.length) ch += '<span class="sep"></span>' + e.q.map((k, i) => `<button class="qi" data-act="cq" data-i="${i}" aria-label="გაუქმება"><img src="${framedIcon('u', k, ci)}" alt="">${i === 0 ? '<i id="qProg"></i>' : ''}</button>`).join('');
          }
          if (e.t === 'wall' && e.o === R.pid) { const gn = gateGroup(e, 'wall').length, gc = {}; for (const k in BT.gate.cost) gc[k] = BT.gate.cost[k] * gn; ch += this.btn('toGate', null, 'ჭიშკრად გადაქცევა', gn + ' უჯრა · ' + costStr(gc), canPay(p, gc), `data-b="${e.id}"`, 'g'); }
          if (e.t === 'gate' && e.o === R.pid) { const lk = e.lk || e.lkN; ch += this.btn('gLock', null, lk ? 'ჭიშკრის გაღება' : 'ჭიშკრის დაკეტვა', lk ? 'ახლა დაკეტილია: არავისთვის იღება' : 'ახლა იღება შენს ჯარზე, მტერზე არა', true, `data-b="${e.id}"`); ch += this.btn('toWall', null, 'კედლად დაბრუნება', 'უფასოდ', true, `data-b="${e.id}"`); }
          ch += this.btn('sgrp', null, 'ჯგუფის შენახვა', 'მონიშნულები ინახება ნომრით, ქვემოთ', true);
          if (e.t !== 'tc') ch += '<span class="sep"></span>' + this.btn('del', null, 'დანგრევა', 'ორჯერ დააჭირე', true, `data-b="${e.id}"`);
        }
      }
    }
    if (ih || ch) ih = `<button class="cmd desel" data-act="desel" data-tip="მონიშვნის მოხსნა" aria-label="მონიშვნის მოხსნა">${GLYPH.placeNo}</button>` + ih;
    info.innerHTML = ih; cmds.innerHTML = ch;
    $('bar').hidden = !ih && !ch;
    $('bar').classList.toggle('placing', !!this.place);
    // a new selection starts the row of buttons from its beginning; a price change keeps where the finger scrolled it
    const ck = this.sel.join(',') + '|' + (this.place ? this.place.t : '') + '|' + !!this.buildMenu;
    if (ck !== this.cmdKey) { this.cmdKey = ck; cmds.scrollLeft = 0; }
    this.moreCmds();
  },
  updateBars(ents, p) {
    if (ents.length === 1) {
      const e = ents[0], hp = $('selHp');
      if (hp) { hp.style.width = clamp(e.hp / maxHp(e), 0, 1) * 100 + '%'; }
      const st = $('selStat');
      if (st) {
        if (e.k === 1) { const d = UT[e.t], pp = G.players[e.o], a = Math.round(d.atk * upMul(pp, d.role) * 10) / 10; st.textContent = `${Math.ceil(e.hp)}/${maxHp(e)}` + (d.cargo ? ` · ტვირთი ${e.cargo ? e.cargo.length : e.garN || 0}/${d.cargo}` : a > 0 ? ` · შეტევა ${a}` : '') + (e.mor ? ` · მორალი ${e.mor}` : ''); } // a transport shows its load, not an attack of 0
        else if (!e.done) st.textContent = `შენდება ${Math.floor(e.prog * 100)}%`;
        else if (e.t === 'tower') { const up = TOWER_UP[e.lv || 0]; st.textContent = (e.upT > 0 ? `ვითარდება ${Math.floor((MODE === 'guest' ? e.upP || 0 : 1 - e.upT / TOWER_UP[(e.lv || 0) + 1].time) * 100)}%` : `დონე ${(e.lv || 0) + 1}/4${e.lv ? ': ' + TOWER_UP[e.lv].n : ''}`) + ` · მანძილი ${Math.round(BT.tower.rng + (up ? up.rng : 0))}`; }
        else if (e.t === 'farm') { const n = farmers(e), gn = e.gar ? e.gar.length : (e.garN || 0); st.textContent = `ფერმერი ${n}/${(e.plots || []).length} · ჩასახლებული ${gn}/50` + (gn >= 50 ? ' · საკვები x2' : gn >= 15 ? ' · საკვები x1.5' : gn >= 5 ? ' · საკვები x1.25' : ''); }
        else if (e.rsT > 0) st.textContent = `კვლევა ${Math.floor((MODE === 'guest' ? e.rsP || 0 : 1 - e.rsT / e.rsD) * 100)}%`;
        else if (e.t === 'tc' && e.resid && !(e.gar ? e.gar.length : e.garN)) st.textContent = `მცხოვრები ${e.resid} · მუშები 2-ჯერ სწრაფად · +10 ადგილი`;
        else if (e.t === 'tc' && (e.gar ? e.gar.length : e.garN)) st.textContent = `შიგნით ${e.gar ? e.gar.length : e.garN} მუშა · ისრები ძლიერდება`;
        else if (e.t === 'wonder') { const left = Math.max(0, WONDER_TIME - (e.wt || 0)); st.textContent = `გამარჯვებამდე ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`; }
        else if (e.t === 'market') st.textContent = `ფასი (100-ზე): საკვ. ${p.price.food} · ხე ${p.price.wood} · ქვა ${p.price.stone} · რკინა ${p.price.iron || 100}`;
        else if (e.t === 'store') { const gn = e.gar ? e.gar.length : (e.garN || 0); st.textContent = `ჩასახლებული ${gn}/50 · ` + (gn >= 15 ? 'მიტანილი +20%, მუშებს ამზადებს' : gn >= 5 ? 'მუშებს ამზადებს; 15-ზე მიტანილი +20%' : '5-ზე მუშებს ამზადებს') + ' · 50-ზე მთავარი სახლი'; }
        else st.textContent = (e.q && e.q.length && p.pop >= p.cap && e.o === R.pid) ? 'სახლი გჭირდება' : `${Math.ceil(e.hp)}/${BT[e.t].hp}`;
      }
      const q = $('qProg');
      if (q && e.q && e.q.length) q.style.height = (MODE === 'guest' ? e.qProg : clamp(1 - e.qt / UT[e.q[0]].time, 0, 1)) * 100 + '%';
    }
  },
  onCmdClick(b) {
    const act = b.dataset.act, p = G.players[R.pid];
    SND.init();
    const one = this.sel.length === 1 ? G.m.get(this.sel[0]) : null;
    switch (act) {
      case 'bld': {
        const t = b.dataset.t, d = BT[t];
        if ((d.ep || 0) > p.e) { this.toast('ჯერ საჭიროა ' + EPOCHS[d.ep].n); return; }
        if (d.after && !hasBuilt(R.pid, d.after)) { this.toast('ჯერ საჭიროა: ' + BT[d.after].n); return; }
        if (t === 'tower' && towerFull(R.pid)) { this.toast('კოშკების ლიმიტი: ' + G.towerMax); return; }
        if (!canPay(p, d.cost)) { this.toast('არ გყოფნის: ' + this.missing(p, d.cost)); return; }
        const [wx, wy] = R.toWorld(R.W / 2, R.H / 2);
        this.place = { t, x: Math.round(wx - d.s / 2), y: Math.round(wy - d.s / 2) };
        $('game').classList.add('placing');
        this.sig = ''; this.render();
        break;
      }
      case 'placeOk': {
        const pl = this.place; if (!pl) return;
        if (pl.t === 'wall') { // two taps: where the wall starts, then where it ends
          if (!pl.start) { pl.start = [pl.x, pl.y]; this.sig = ''; this.render(); this.toast('ახლა მიიტანე კედლის ბოლომდე და დააჭირე'); return; }
          if (!this.myWorkers().length) { this.toast('მონიშნე მუშები, ვინც ააშენებს'); return; }
          const wi = this.wallInfo(pl, G.players[R.pid]);
          if (!wi.pay) { this.toast(wi.n ? 'ქვა არ გყოფნის' : 'აქ კედელს ვერ დადებ'); return; }
          this.issue({ a: 'bw', u: this.myWorkers().map(u => u.id), x0: pl.start[0], y0: pl.start[1], x1: pl.x, y1: pl.y });
          if (wi.pay < wi.n) this.toast(`დაიდო ${wi.pay} ნაწილი ${wi.n}-დან: ქვა აღარ ეყო`);
          this.keepPlacing(pl); if (this.place) { this.place.start = [pl.x, pl.y]; this.sig = ''; this.render(); }
          break;
        }
        if (!pl.ok) { this.toast(BT[pl.t].bridge ? 'ხიდი წყალზე ნაპირიდან ნაპირამდე უნდა გადიოდეს (40 უჯრამდე), ორივე ბოლოში თავისუფალი ხმელეთით' : 'აქ აშენება არ შეიძლება'); return; }
        if (BT[pl.t].bridge) { const bs = bridgeSpot(pl.t, pl.x, pl.y), bc = bs && bridgeCost(bs.n); if (bc && !canPay(G.players[R.pid], bc)) { this.toast(`${bs.n} უჯრის ხიდს არ გყოფნის: ` + this.missing(G.players[R.pid], bc)); return; } }
        this.issue({ a: 'bd', u: this.myWorkers().map(u => u.id), t: pl.t, x: pl.x, y: pl.y });
        this.keepPlacing(pl); break;
      }
      case 'placeNo': this.place = null; $('game').classList.remove('placing'); this.sig = ''; this.render(); break;
      case 'stop': this.issue({ a: 'st', u: this.myUnits().map(u => u.id) }); break;
      case 'unload': this.issue({ a: 'ul', u: this.myUnits().filter(u => UT[u.t].cargo).map(u => u.id) }); break;
      case 'gar': this.order = 'gar'; this.amove = false; this.toast('შეეხე საწყობს ან ფერმას, სადაც უნდა ჩასახლდნენ'); break;
      case 'ungar': for (const id of this.sel) { const x = G.m.get(id); if (x && x.k === 2 && x.o === R.pid && (x.gar ? x.gar.length : x.garN)) this.issue({ a: 'ungar', b: id }); } break;
      case 'rs_atk': case 'rs_arm': case 'rs_gat': case 'rs_frm': case 'rs_edu': case 'rs_med': case 'rs_uin': case 'rs_ucv': case 'rs_unv': case 'rs_uar': {
        const k = b.dataset.k, T = TECH[k], l = p.tech[k] || 0;
        if (l >= techMax(p, k)) { this.toast('შემდეგი დონე მომდევნო ეპოქაში'); return; }
        if (!canPay(p, T.cost(l))) { this.toast('არ გყოფნის: ' + this.missing(p, T.cost(l))); return; }
        this.issue({ a: 'rs', b: one.id, k }); if (MODE === 'guest') { pay(p, T.cost(l)); one.rsT = 1; one.rsK = k; one.rsP = 0; } this.sig = ''; break;
      }
      case 'bell': this.issue({ a: 'bell', b: one.id }); this.toast('განგაში! მუშები ცენტრში შედიან', 'alert'); break;
      case 'mk': {
        const r = b.dataset.k, sell = b.dataset.s === '1';
        if (sell ? p.res[r] < 100 : p.res.gold < p.price[r]) { this.toast(sell ? 'არ გყოფნის: ' + RESN[r] : 'არ გყოფნის: ოქრო'); return; }
        this.issue({ a: 'mk', k: r, s: sell ? 1 : 0 }); this.sig = ''; break;
      }
      case 'fm0': case 'fm1': case 'fm2': case 'fm3': case 'fm4': case 'fm5': case 'fm6': case 'fm7': case 'fm8': this.fm = (this.fm + 1) % FORMS.length; this.toast('წყობა: ' + FORMS[this.fm]); this.sig = ''; break;
      case 'sn0': case 'sn1': { const v = act === 'sn0' ? 1 : 0, ids = this.myUnits().filter(u => UT[u.t].role !== 'wrk').map(u => u.id); this.issue({ a: 'sn', u: ids, v }); if (MODE === 'guest' || true) for (const id of ids) { const u = G.m.get(id); if (u) u.hold = !!v; } this.toast(v ? 'ადგილზე დგომა' : 'შეტევითი ქცევა'); this.sig = ''; break; }
      case 'ex': { const ids = this.myUnits().filter(u => UT[u.t].role !== 'wrk').map(u => u.id); this.issue({ a: 'ex', u: ids }); this.toast('დაზვერვაზე წავიდნენ'); break; }
      case 'cl': this.order = 'cl'; this.amove = false; this.toast('შეეხე ადგილს, სადაც სტიქია უნდა დაატყდეს'); break;
      case 'gd': case 'pt': this.order = act; this.amove = false; this.toast(act === 'gd' ? 'შეეხე ადგილს, რომელიც უნდა დაიცვან' : 'შეეხე პატრულის ბოლო წერტილს'); break;
      case 'sgrp': {
        const ids = this.sel.filter(id => { const x = G.m.get(id); return x && x.o === R.pid; }); if (!ids.length) return;
        let k = null; for (let i = 1; i <= 9; i++) if (!(this.groups[i] || []).some(id => G.m.has(id))) { k = String(i); break; }
        if (!k) { this.toast('9 ჯგუფი სავსეა. ჯგუფის ✕ ან ხანგრძლივი დაჭერა ასუფთავებს'); return; }
        this.groups[k] = ids; this.toast('ჯგუფი ' + k + ' შენახულია'); this.drawGroups(); break;
      }
      case 'tup': { const nx = TOWER_UP[(one.lv || 0) + 1]; if (!nx) return; if (nx.ep > p.e) { this.toast('ჯერ საჭიროა ' + EPOCHS[nx.ep].n); return; } if (!canPay(p, nx.cost)) { this.toast('არ გყოფნის: ' + this.missing(p, nx.cost)); return; } this.issue({ a: 'tup', b: one.id }); if (MODE === 'guest') { pay(p, nx.cost); one.upT = 1; } this.sig = ''; break; }
      case 'train': {
        const role = b.dataset.r, key = role === 'wrk' ? 'wrk' + p.e : bestUnit(role, p.e);
        if (!canPay(p, UT[key].cost)) { this.toast('არ გყოფნის: ' + this.missing(p, UT[key].cost)); return; }
        if (role === 'hro' && G.ents.some(x => x.k === 2 && x.o === R.pid && x.q.some(k => k.startsWith('hro')))) { this.toast('გმირი უკვე მზადდება'); return; }
        const bs = this.sel.map(id => G.m.get(id)).filter(x => x && x.k === 2 && x.o === R.pid && trainRoles(x).includes(role) && x.q.length < 6);
        if (!bs.length) { this.toast('რიგი სავსეა: ერთ შენობაში 6-მდე'); return; } // the game takes at most 6 in a queue
        if (p.pop >= p.cap) this.toast('ააშენე სახლი, ადგილი აღარ არის');
        let paid = 0;
        for (const tb of bs) {
          if (MODE === 'guest') { if (!canPay(p, UT[key].cost)) break; pay(p, UT[key].cost); tb.q.push(key); }
          else if (!canPay(p, UT[key].cost)) break;
          this.issue({ a: 'tr', b: tb.id, t: role }); paid++;
        }
        if (paid < bs.length) this.toast('რესურსი ეყო ' + paid + ' შენობას ' + bs.length + '-დან');
        this.sig = '';
        break;
      }
      case 'cq': this.issue({ a: 'cq', b: one.id, i: +b.dataset.i }); break;
      case 'adv': {
        const nx = EPOCHS[p.e + 1];
        if (!canPay(p, nx.cost)) { this.toast('არ გყოფნის: ' + this.missing(p, nx.cost)); return; }
        this.issue({ a: 'adv' }); if (MODE === 'guest') { pay(p, nx.cost); p.adv = nx.time; }
        break;
      }
      case 'cadv': this.issue({ a: 'cadv' }); break;
      case 'toGate': { const w = G.m.get(+b.dataset.b); if (!w) break; if (!canPay(G.players[R.pid], BT.gate.cost)) { this.toast('არ გყოფნის: ' + this.missing(G.players[R.pid], BT.gate.cost)); break; } this.issue({ a: 'tg', b: w.id }); this.sig = ''; break; }
      case 'toWall': this.issue({ a: 'tw', b: +b.dataset.b }); this.sig = ''; break;
      case 'gLock': { const g = G.m.get(+b.dataset.b); this.issue({ a: 'gl', b: +b.dataset.b }); if (g && MODE === 'guest') g.lkN = !(g.lk || g.lkN); this.toast(g && (g.lk || g.lkN) ? 'ჭიშკარი იღება' : 'ჭიშკარი დაიკეტა'); this.sig = ''; break; }
      case 'gin': { const f = G.m.get(+b.dataset.b); this.issue({ a: 'gin', b: +b.dataset.b }); const n = f ? G.ents.filter(u => u.k === 1 && u.o === R.pid && UT[u.t].role === 'wrk' && u.st === 'idle' && dist(u.x, u.y, f.x + f.s / 2, f.y + f.s / 2) < 20).length : 0; this.toast(n ? 'მუშები ჩასახლდებიან: ' + Math.min(5, n) : 'ახლოს უსაქმური მუშა არ არის. მონიშნე მუშები და შენობას დააჭირე'); this.sig = ''; break; }
      case 'sow': this.issue({ a: 'sow', b: +b.dataset.b }); this.toast('ცარიელი ნაკვეთები ითესება'); this.sig = ''; break;
      case 'del': {
        if (this.delArm === +b.dataset.b && performance.now() - this.delT < 2500) { this.issue({ a: 'del', b: +b.dataset.b }); this.setSel([]); this.delArm = null; }
        else { this.delArm = +b.dataset.b; this.delT = performance.now(); this.toast('კიდევ ერთხელ დააჭირე დასანგრევად'); }
        break;
      }
      case 'desel': if (this.place) { this.place = null; $('game').classList.remove('placing'); } this.sel = []; this.selSet.clear(); this.inspect = null; this.sig = ''; break;
      case 'grp': this.setSel(this.sel.filter(id => { const e = G.m.get(id); return e && e.t === b.dataset.t; })); break;
    }
    this.render();
  },
  missing(p, c) { return RES.filter(r => c[r] && p.res[r] < c[r]).map(r => RESN[r]).join(', '); },

  // ---------- taps ----------
  // kind: 'tap' (finger or pen: select or command by context), 'left' (mouse: select), 'right' (mouse: command)
  // after a building is placed the same choice stays, so more can be placed; the workers build them in order
  keepPlacing(pl) {
    const p = G.players[R.pid], d = BT[pl.t];
    if (!this.myWorkers().length || (pl.t === 'tower' && towerFull(R.pid)) || !canPay(p, d.cost) || BT[pl.t].bridge) {
      this.place = null; $('game').classList.remove('placing'); this.sig = ''; this.render();
      if (!canPay(p, d.cost) && !BT[pl.t].bridge) this.toast('დაიდო. შემდეგისთვის არ გყოფნის: ' + this.missing(p, d.cost));
      return;
    }
    this.place = { t: pl.t, x: pl.x, y: pl.y }; this.sig = ''; this.render();
    this.toast('დაიდო. შეეხე სხვა ადგილს კიდევ ერთისთვის, ან ✕ დასასრულებლად');
  },
  tap(sx, sy, touch, kind, shift) {
    if (!G || MODE === 'demo' || this.over) return;
    kind = kind || 'tap';
    if (this.place) {
      if (kind === 'right') { this.onCmdClick({ dataset: { act: 'placeNo' } }); return; }
      this.ghostAt(sx, sy);
      if (kind === 'left') { R.drawGhostCheck(); if (this.place.ok) this.onCmdClick({ dataset: { act: 'placeOk' } }); else this.toast('აქ აშენება არ შეიძლება'); }
      return;
    }
    const now = performance.now(), lt = this.lastTap || { t: 0 };
    let hit = R.pick(sx, sy, touch);
    // a wild animal under the finger: send the selected units to hunt it (or gather a deer's meat)
    let hitD = 1e9; if (hit && hit.e && hit.e.k === 1) { const [hx, hy] = R.toScreen(hit.e.x, hit.e.y); hitD = Math.hypot(hx - sx, hy - 8 * R.cam.z - sy); }
    if (!hit || !hit.e || hit.e.k !== 1 || hit.e.o === R.pid) {
      let an = null, bd = Math.min(hitD, (touch ? 34 : 20) * Math.max(0.8, R.cam.z));
      for (const a of G.ani || []) { if (a.st === 'gone' || !R.visible(a.x, a.y)) continue; const [ax, ay] = R.toScreen(a.x, a.y); const d = Math.hypot(ax - sx, ay - 8 * R.cam.z - sy); if (d < bd) { bd = d; an = a; } }
      if (an) {
        const mine = this.sel.map(id => G.m.get(id)).filter(u => u && u.k === 1 && u.o === R.pid && !UT[u.t].naval && !UT[u.t].air);
        if (mine.length) { this.issue({ a: 'hunt', u: mine.map(u => u.id), d: an.id }); this.mark(an.x, an.y, an.t === 'wolf' ? '#ff5a4a' : '#ffe27a'); this.toast(an.st === 'dead' ? 'მუშები ხორცს აგროვებენ' : an.t === 'deer' ? 'ნადირობა: ირემი' : 'მგელზე თავდასხმა'); }
        else this.toast(an.st === 'dead' ? 'ნანადირევი: ' + Math.round((G.res[an.rid] || {}).a || 0) + ' საკვები. მონიშნე მუშები და დააჭირე' : an.t === 'deer' ? 'ირემი: მონიშნე მუშები ან ჯარი და დააჭირე, რომ ინადირონ' : 'მგელი: მარტო მუშას ესხმის თავს, ჯარის ახლოს არ მიდის');
        return;
      }
    }
    if (shift && kind !== 'right' && hit && hit.e && hit.e.o === R.pid) { // add to or take out of the selection, any mix of units and buildings
      const id = hit.e.id; this.setSel(this.selSet.has(id) ? this.sel.filter(i => i !== id) : this.sel.concat(id)); SND.play('select'); this.lastTap = { t: 0 }; return;
    }
    if (kind !== 'right' && hit && hit.e && hit.e.o === R.pid && now - lt.t < 350 && Math.hypot(sx - lt.x, sy - lt.y) < 40 && lt.id === hit.e.id) {
      this.selectSame(hit.e); this.lastTap = { t: 0 }; return;
    }
    this.lastTap = { t: now, x: sx, y: sy, id: hit && hit.e ? hit.e.id : null };
    if (kind === 'left') {
      if (hit && hit.e) {
        if (shift && hit.e.o === R.pid && hit.e.k === 1) { const s = this.selSet.has(hit.e.id) ? this.sel.filter(i => i !== hit.e.id) : this.sel.concat(hit.e.id); this.setSel(s); }
        else this.setSel([hit.e.id]);
        SND.play('select');
      } else if (hit && hit.r) { this.sel = []; this.selSet.clear(); this.inspect = hit.r; this.sig = ''; this.render(); }
      else if (!shift) this.setSel([]);
      return;
    }
    const mu = this.myUnits(), mw = mu.filter(u => UT[u.t].role === 'wrk');
    if (this.order === 'cl') {
      this.order = null; const [wx2, wy2] = hit && hit.e ? entCenter(hit.e) : R.toWorld(sx, sy);
      const pp = mu.filter(u => UT[u.t].power); if (!pp.length) return;
      if (pp.every(u => u.pw > G.t)) { this.toast('სტიქიის ძალა ჯერ არ აღდგენილა'); return; }
      this.issue({ a: 'cl', u: pp.map(u => u.id), x: wx2, y: wy2 }); this.mark(wx2, wy2, '#ff5a4a'); return;
    }
    if (this.order === 'gar') {
      this.order = null;
      const e = hit && hit.e;
      if (e && e.k === 2 && e.o === R.pid && e.done && (e.t === 'store' || e.t === 'farm' || e.t === 'tc') && mw.length) {
        this.issue({ a: 'gar', u: mw.map(u => u.id), b: e.id }); this.mark(e.x + e.s / 2, e.y + e.s / 2, '#ffe27a'); this.toast('მუშები ჩასახლდებიან: ' + BT[e.t].n);
      } else this.toast('ჩასახლება მხოლოდ საწყობში ან ფერმაში შეიძლება');
      return;
    }
    if (hit && hit.e && hit.e.k === 1 && hit.e.o === R.pid && mw.length && kind !== 'right') {
      const bh = R.pick(sx, sy, touch, true), be = bh && bh.e;
      if (be && be.k === 2 && be.o === R.pid && (!be.done || be.hp < BT[be.t].hp - 1 || be.t === 'farm')) hit = bh;
    }
    if (hit && hit.e) {
      const e = hit.e;
      if (e.o === R.pid && e.k === 1 && UT[e.t].cargo && mu.length && !this.selSet.has(e.id) && mu.some(u => !UT[u.t].naval && !UT[u.t].air)) { this.issue({ a: 'bo', u: mu.map(u => u.id), b: e.id }); this.mark(e.x, e.y, '#ffe27a'); this.toast('ჯარი ხომალდზე ადის'); return; }
      if (e.o === R.pid && e.k === 1 && mu.length && mu.every(u => UT[u.t].heal) && e.hp < maxHp(e) - 0.5 && !this.selSet.has(e.id)) { this.issue({ a: 'hl', u: mu.map(u => u.id), t: e.id }); const [cx, cy] = entCenter(e); this.mark(cx, cy, '#7dff7a'); return; }
      if (e.o !== R.pid && e.o >= 0 && allied(e.o, R.pid)) { // an ally's: go there, never attack it
        if (mu.length) { const [cx, cy] = entCenter(e); this.issue({ a: 'mv', u: mu.map(u => u.id), x: cx, y: cy + (e.k === 2 ? e.s / 2 + 0.6 : 0), am: 0 }); this.mark(cx, cy, '#7ad0ff'); }
        else { this.setSel([e.id]); SND.play('select'); }
        return;
      }
      if (e.o === R.pid) {
        if (mu.length && e.k === 2 && mw.length && (!e.done || e.hp < BT[e.t].hp - 1 || e.t === 'farm' || e.t === 'store' || (BT[e.t].drop && mw.some(w => w.carryA > 0)))) {
          if (e.t === 'farm' && e.done) this.issue({ a: 'gf', u: mw.map(u => u.id), b: e.id });
          else if (e.t === 'store' && e.done && e.hp >= BT[e.t].hp - 1) this.issue({ a: 'wk', u: mw.map(u => u.id), b: e.id });
          else this.issue({ a: 'hb', u: mw.map(u => u.id), b: e.id });
          this.mark(e.x + e.s / 2, e.y + e.s / 2, '#ffe27a');
          return;
        }
        if (kind === 'right') { if (mu.length) { const [cx, cy] = entCenter(e); this.issue({ a: 'mv', u: mu.map(u => u.id), x: cx, y: cy + (e.k === 2 ? e.s / 2 + 0.6 : 0), am: 0 }); } return; }
        if (this.sel.length === 1 && this.sel[0] === e.id) { this.setSel([]); return; }
        this.setSel([e.id]); SND.play('select');
      } else {
        const shooters = this.sel.map(id => G.m.get(id)).filter(b => b && b.k === 2 && b.o === R.pid && b.done && BT[b.t].atk);
        const spies = mu.filter(u => UT[u.t].role === 'spy'), fighters = mu.filter(u => UT[u.t].role !== 'spy');
        if (spies.length) {
          if (e.k === 2 && e.t === 'store' && e.done) { this.issue({ a: 'burn', u: spies.map(u => u.id), b: e.id }); this.mark(e.x + e.s / 2, e.y + e.s / 2, '#ff9a3a'); this.toast('ჯაშუში საწყობისკენ მიდის. 5 წამში ცეცხლს წაუკიდებს'); }
          else if (!fighters.length) { const [cx, cy] = entCenter(e); this.issue({ a: 'mv', u: spies.map(u => u.id), x: cx, y: cy + (e.k === 2 ? e.s / 2 + 0.6 : 0), am: 0 }); this.toast('ჯაშუში არ იბრძვის. მას მხოლოდ მტრის საწყობის დაწვა შეუძლია'); }
        }
        if (fighters.length) { this.issue({ a: 'at', u: fighters.map(u => u.id), t: e.id }); const [cx, cy] = entCenter(e); this.mark(cx, cy, '#ff5a4a'); }
        else if (spies.length) { /* spies got their order above */ }
        else if (shooters.length) { this.issue({ a: 'bt', u: shooters.map(b => b.id), t: e.id }); const [cx, cy] = entCenter(e); this.mark(cx, cy, '#ff5a4a'); this.toast('კოშკი ამ სამიზნეს ესვრის'); }
        else this.setSel([e.id]);
      }
      return;
    }
    if (hit && hit.r) {
      if (mu.length) {
        const fishers = mu.filter(u => UT[u.t].role === 'fsh');
        if (RT[hit.r.t].water) { if (fishers.length) this.issue({ a: 'ga', u: fishers.map(u => u.id), r: hit.r.id }); this.mark(hit.r.x + 0.5, hit.r.y + 0.5, '#ffe27a'); return; }
        if (mw.length) this.issue({ a: 'ga', u: mw.map(u => u.id), r: hit.r.id });
        const others = mu.filter(u => UT[u.t].role !== 'wrk' && u.k === 1 && !UT[u.t].naval);
        if (others.length) this.issue({ a: 'mv', u: others.map(u => u.id), x: hit.r.x + 0.5, y: hit.r.y + 1.5, am: this.amove ? 1 : 0 });
        this.mark(hit.r.x + 0.5, hit.r.y + 0.5, '#ffe27a');
      } else {
        if (this.rallyAt(sx, sy)) { }
        else { this.sel = []; this.selSet.clear(); this.inspect = hit.r; this.sig = ''; this.render(); }
      }
      return;
    }
    const [wx, wy] = R.toWorld(sx, sy);
    if (wx < 0 || wy < 0 || wx >= N || wy >= N) return;
    if (mu.length && this.order) {
      this.issue({ a: this.order, u: mu.map(u => u.id), x: wx, y: wy, fm: this.fm });
      this.mark(wx, wy, this.order === 'gd' ? '#9be37a' : '#9fd0ff'); this.toast(this.order === 'gd' ? 'იცავენ ამ ადგილს' : 'პატრულირებენ'); this.order = null;
      return;
    }
    if (mu.length) {
      this.issue({ a: 'mv', u: mu.map(u => u.id), x: wx, y: wy, am: this.amove ? 1 : 0, fm: this.fm });
      this.mark(wx, wy, this.amove ? '#ff9a4a' : '#7dff7a');
      if (this.amove) { this.amove = false; }
      return;
    }
    if (this.rallyAt(sx, sy)) return;
    this.setSel([]);
  },
  mark(x, y, col) { R.markers.push({ x, y, col, t: 0 }); },
  // the wall line being drawn: how many pieces can stand, what they cost, and how many the stone pays for
  wallInfo(pl, p) {
    if (!pl.start) return { n: 0, cost: 0, pay: 0 };
    const pcs = wallLine(pl.start[0], pl.start[1], pl.x, pl.y).filter(([x, y]) => canPlace('wall', x, y, false) && R.seenAt(x, y)), c = BT.wall.cost.stone || 0;
    return { n: pcs.length, cost: pcs.length * c, pay: c ? Math.min(pcs.length, Math.floor(p.res.stone / c)) : pcs.length };
  },
  // is a press on (or right next to) the building being placed?
  onGhost(sx, sy) { const p = this.place, s = BT[p.t].s, [wx, wy] = R.toWorld(sx, sy); return wx > p.x - 0.8 && wy > p.y - 0.8 && wx < p.x + s + 0.8 && wy < p.y + s + 0.8; },
  ghostAt(sx, sy) { if (!this.place) return; const [wx, wy] = R.toWorld(sx, sy), s = BT[this.place.t].s; const ox = this.place.x, oy = this.place.y; this.place.x = Math.round(wx - s / 2); this.place.y = Math.round(wy - s / 2); if (BT[this.place.t].bridge && (ox !== this.place.x || oy !== this.place.y)) { this.sig = ''; this.render(); } },
  selectSame(e) {
    const out = [];
    const same = e.k === 1 ? (u => u.k === 1 && u.t === e.t) : (e.t === 'store' || e.t === 'tc') ? (u => u.k === 2 && (u.t === 'store' || u.t === 'tc') && u.done) : (u => u.k === 2 && u.t === e.t && u.done);
    for (const u of G.ents) {
      if (u.o !== R.pid || !same(u)) continue;
      const [cx, cy] = entCenter(u), [sx, sy] = R.toScreen(cx, cy);
      if (sx > -10 && sy > -10 && sx < R.W + 10 && sy < R.H + 10) out.push(u.id);
    }
    this.setSel(out); SND.play('select');
  },
  boxSelect(b, add) {
    const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
    const out = [];
    for (const u of G.ents) {
      if (u.k !== 1 || u.o !== R.pid) continue;
      const [sx, sy] = R.toScreen(u.x, u.y);
      const cy = sy - 12 * R.cam.z;
      if (sx >= x0 - 6 && sx <= x1 + 6 && cy >= y0 - 10 && cy <= y1 + 10) out.push(u.id);
    }
    if (!out.length || add) for (const b of G.ents) { // buildings join a box when adding, or when the box holds no units
      if (b.k !== 2 || b.o !== R.pid || !b.done) continue;
      const [cx, cy] = entCenter(b), [sx, sy] = R.toScreen(cx, cy);
      if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) out.push(b.id);
    }
    if (out.length) { this.setSel(add ? [...new Set(this.sel.concat(out))] : out); SND.play('select'); }
  },

  // long press with training buildings selected: set where new units go (a storehouse, farm or town center takes workers in)
  rallyAt(sx, sy) {
    const bs = this.sel.map(id => G.m.get(id)).filter(b => b && b.k === 2 && b.o === R.pid && b.done && (BT[b.t].train || b.t === 'store' || b.t === 'farm'));
    if (!bs.length || this.sel.some(id => { const x = G.m.get(id); return x && x.k === 1; })) return false;
    const hit = R.pick(sx, sy, true);
    const ids = bs.map(b => b.id);
    if (hit && hit.e && hit.e.k === 2 && hit.e.o === R.pid && hit.e.done && ['store', 'farm', 'tc'].includes(hit.e.t) && !ids.includes(hit.e.id)) {
      this.issue({ a: 'rl', u: ids, b: hit.e.id }); const [cx, cy] = entCenter(hit.e); this.mark(cx, cy, '#9be37a');
      this.toast(hit.e.t === 'farm' ? 'ახალი მუშები ამ ფერმაში იმუშავებენ' : 'ახალი მუშები აქ ჩასახლდებიან');
      if (MODE === 'guest') for (const b of bs) { b.rx = cx; b.ry = cy; }
      return true;
    }
    if (hit && hit.r) { this.issue({ a: 'rl', u: ids, x: hit.r.x + 0.5, y: hit.r.y + 0.5, r: hit.r.id }); this.mark(hit.r.x + 0.5, hit.r.y + 0.5, '#fff'); this.toast('ახალი მუშები ამ რესურსს მოაგროვებენ'); return true; }
    const [wx, wy] = R.toWorld(sx, sy); if (wx < 0 || wy < 0 || wx >= N || wy >= N) return false;
    this.issue({ a: 'rl', u: ids, x: wx, y: wy }); if (MODE === 'guest') for (const b of bs) { b.rx = wx; b.ry = wy; }
    this.mark(wx, wy, '#fff'); this.toast('შეკრების ადგილი მონიშნულია'); return true;
  },
  // ---------- saved groups (chips above the bottom bar) ----------
  // buildings go to the left column, troops to the right one; a mixed group with any troops in it is a troop group
  // (its buttons are the troops' buttons too). The picture is the group's most common kind.
  drawGroups() {
    const el = $('cgroups'), er = $('cgroupsR'); if (!el || !G) return;
    // a finger is on a chip: do not swap the chips under it, or its tap or long press is lost
    if (this.cgBusy && performance.now() - this.cgBusy < 2500) return;
    let hl = '', hr = '';
    const col = G.players[R.pid] ? G.players[R.pid].col : 0;
    for (let i = 1; i <= 9; i++) {
      const g = (this.groups[i] || []).filter(id => G.m.has(id)); this.groups[i] = g;
      if (!g.length) continue;
      const es = g.map(id => G.m.get(id)), units = es.filter(x => x.k === 1).length, pool = units ? es.filter(x => x.k === 1) : es, n = {};
      let top = pool[0]; for (const x of pool) { n[x.t] = (n[x.t] || 0) + 1; if (n[x.t] > n[top.t]) top = x; }
      const name = top.k === 1 ? UT[top.t].n : BT[top.t].n;
      const h = `<div class="cgw"><button class="cg" data-g="${i}" aria-label="ჯგუფი ${i}: ${esc(name)}, ${g.length}"><img src="${framedIcon(top.k === 1 ? 'u' : 'b', top.t, col)}" alt="" draggable="false"><b>${i}</b><small>${g.length}</small></button><button class="cgx" data-x="${i}" aria-label="ჯგუფი ${i}-ის წაშლა">✕</button></div>`;
      if (units) hr += h; else hl += h;
    }
    const mine = this.sel.map(id => G.m.get(id)).filter(x => x && x.o === R.pid);
    if (mine.length) { const add = `<div class="cgw"><button class="cg add" data-add="1" aria-label="მონიშნულის შენახვა">${GLYPH.sgrp}</button></div>`; if (mine.some(x => x.k === 1)) hr = add + hr; else hl = add + hl; }
    if (er) { if (hl !== this.cgH) { el.innerHTML = hl; this.cgH = hl; } if (hr !== this.cgHR) { er.innerHTML = hr; this.cgHR = hr; } }
    else { const h = hl + hr; if (h !== this.cgH) { el.innerHTML = h; this.cgH = h; } }
  },
  delGroup(k) { if (!this.groups[k] || !this.groups[k].length) return; this.groups[k] = []; this.drawGroups(); this.toast('ჯგუფი ' + k + ' წაიშალა'); },
  pickGroup(k) {
    const g = (this.groups[k] || []).filter(id => G.m.has(id)); if (!g.length) return;
    const now = performance.now();
    if (this.lastGroup === k && now - this.lastGroupT < 400) { const [cx, cy] = entCenter(G.m.get(g[0])); R.centerOn(cx, cy); }
    this.lastGroup = k; this.lastGroupT = now;
    this.setSel(g); SND.play('select');
  },
  // ---------- keyboard ----------
  groups: {},
  key(e) {
    const k = e.key, low = k.toLowerCase();
    if (k === 'Escape') { if (this.place) this.onCmdClick({ dataset: { act: 'placeNo' } }); else this.setSel([]); return; }
    if (/^[1-9]$/.test(k)) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { this.groups[k] = this.sel.filter(id => { const x = G.m.get(id); return x && x.o === R.pid; }); this.toast('ჯგუფი ' + k + ' დამახსოვრებულია'); this.drawGroups(); return; }
      this.pickGroup(k); return;
    }
    if (k === '+' || k === '=') INPUT.zoomAt(R.W / 2, R.H / 2, 1.15);
    else if (k === '-') INPUT.zoomAt(R.W / 2, R.H / 2, 1 / 1.15);
    else if (low === 'h' || k === 'Home') $('bHome').click();
    else if (k === '.' || low === 'i') $('bIdle').click();
    else if (low === 'q') $('bArmy').click();
    else if (low === 'a') $('bAmove').click();
    else if (low === 's') { const mu = this.myUnits(); if (mu.length) this.issue({ a: 'st', u: mu.map(u => u.id) }); }
    else if (k === 'Delete') { const b = this.sel.length === 1 ? G.m.get(this.sel[0]) : null; if (b && b.k === 2 && b.o === R.pid && b.t !== 'tc') { this.issue({ a: 'del', b: b.id }); this.setSel([]); } }
    else {
      // build / train shortcuts shown on buttons
      const b = document.querySelector(`#cmds button[data-key="${low}"]`);
      if (b) b.click();
    }
  },

  // ---------- screens ----------
  showScreen(id) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
    $('overlay').hidden = !id;
    $('hud').hidden = !!id && id !== 'pause' && id !== 'over' ? true : MODE === 'demo';
  },
  renderLobby() {
    const isHost = NET.mode === 'host';
    $('lobbyCode').textContent = NET.code;
    $('lobbyList').innerHTML = NET.slots.map((s, i) => `<li><i style="background:${COLORS[i].c}"></i><span>${esc(s.name)}${s.ai ? ' · ' + DIFFS[s.diff].n : ''}${i === 0 ? ' · მასპინძელი' : ''}${!s.ai && s.n === NET.nonce ? ' (შენ)' : ''}</span>${NET.slots.length > 2 || s.tm ? (isHost ? `<button data-l="tm" data-i="${i}">${s.tm ? 'გუნდი ' + s.tm : 'გუნდი: არა'}</button>` : (s.tm ? ` <b>გუნდი ${s.tm}</b>` : '')) : ''}${isHost && s.ai ? `<button data-l="diff" data-i="${i}">დონე</button>` : ''}${isHost && i > 0 ? `<button data-l="rm" data-i="${i}">წაშლა</button>` : ''}</li>`).join('') || '<li><span>ოთახს ვუკავშირდები…</span></li>';
    $('lobbyHost').hidden = !isHost;
    $('lbE0').disabled = $('lbE1').disabled = $('lbRes').disabled = $('lbPop').disabled = $('lbTw').disabled = $('lbSpd').disabled = $('lbMap').disabled = !isHost; for (const id of ['lbSz', 'lbSea', 'lbDn']) if ($(id)) $(id).disabled = !isHost;
    $('lobbyGuest').hidden = isHost;
    $('lobbyStart').disabled = NET.slots.length < 2;
    this.lobbyVia();
  },
  // on the own site: which way the phones are linked, and what to keep in mind
  lobbyVia() {
    const el = $('lobbyVia'); if (!el) return;
    const r = NET.r, p2p = NET.room && NET.room.p2p;
    if (!p2p || !r) { el.hidden = true; return; }
    const v = r.via === 'both' || r.via === 'direct' ? 'კავშირი: პირდაპირ' : r.via === 'relay' ? 'კავშირი: შუამავალი სერვერით' : 'კავშირს ვეძებ…';
    const P = r.paths || { mq: [], direct: false }, rx = r.rx || [];
    // each way's state and how many messages came from the other phone that way, so a screenshot tells the story
    const ways = P.mq.map((on, i) => 'სერვერი ' + (i + 1) + ' ' + (on ? '✓' : '✗') + (rx[i] ? ' (' + rx[i] + ')' : '')).join(' · ') + ' · პირდაპირ ' + (P.direct ? '✓' : '✗') + (r.rxD ? ' (' + r.rxD + ')' : '');
    let warn = '';
    const relays = P.mq.filter(Boolean).length;
    if (!relays && !P.direct) warn = 'ამ ტელეფონიდან ვერცერთი გზა ვერ ჩაირთო. სცადე სხვა ინტერნეტი (Wi-Fi ან მობილური) და გვერდის თავიდან ჩატვირთვა.';
    else if (NET.mode === 'host' && NET.slots.length < 2) warn = 'მეგობრის ტელეფონი ჯერ არ ჩანს. თუ წუთზე მეტხანს ასეა, ორივემ გვერდი თავიდან ჩატვირთეთ.';
    else if (NET.mode === 'guest' && !NET.gotLobby) warn = 'მასპინძელს ჯერ ვერ ვხედავ, ვუკავშირდები…';
    if (NET.verBad) warn = 'თქვენ სხვადასხვა ვერსია გაქვთ. ორივემ გვერდი თავიდან ჩატვირთეთ.';
    el.textContent = v + (warn ? '. ' + warn : NET.mode === 'host' ? '. კოდის გაგზავნის მერე აქ დაბრუნდი: სანამ ეს გვერდი დაკეცილია, ოთახი ჩერდება.' : '') + '\n' + ways + ' · ვერსია ' + (window.IMP_VER || '-');
    el.style.whiteSpace = 'pre-line';
    el.hidden = false;
  },
  // what the screen and graphics chip report, in one short box with a copy button, so a friend can send it
  diagText() {
    const L = [];
    try {
      L.push('imperia ' + (document.title || '') + ' · ' + new Date().toISOString().slice(0, 16));
      L.push(navigator.userAgent);
      L.push('screen ' + screen.width + 'x' + screen.height + ' dpr ' + (window.devicePixelRatio || 1) + ' · canvas ' + R.cv.width + 'x' + R.cv.height + ' · view ' + R.W + 'x' + R.H);
      L.push('mode ' + MODE + ' · ' + (R.use3d ? '3D' : '2D') + ' · R3 ok ' + (typeof R3 !== 'undefined' && R3.ok) + ' lost ' + (typeof R3 !== 'undefined' && !!R3.lost) + ' blank ' + (typeof R3 !== 'undefined' && !!R3.blank));
      if (typeof R3 !== 'undefined' && R3.r) L.push('gpu ' + R3.gpu() + ' · probe ' + (R3.pLast || '-') + (R3.shaderErr ? ' · shader: ' + String(R3.shaderErr).slice(0, 200) : ''));
      else { try { const g = document.createElement('canvas').getContext('webgl'); const ex = g && g.getExtension('WEBGL_debug_renderer_info'); L.push('gpu ' + (g ? (ex ? g.getParameter(ex.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) : 'no webgl')); } catch (e) { } }
      L.push('terrain ' + (R.terrain ? (R.terrain.is3d ? '3d' : R.terrain.width + 'x' + R.terrain.height) : 'none') + ' scale ' + R.tScale + ' · 2d probe ' + (R.p2Last || '-') + ' · sprites ' + (typeof SPR !== 'undefined' ? SPR.size + '/' + Math.round(SPR_PX / 1e6) + 'M' : '?'));
      if (G) L.push('game t ' + Math.round(G.t || 0) + ' ents ' + G.ents.length + ' cam ' + [R.cam.x, R.cam.y, R.cam.z].map(v => Math.round(v * 100) / 100).join(','));
      if (R.diagNote) L.push('note ' + R.diagNote);
      const eb = document.getElementById('errBox'); if (eb) L.push(eb.textContent.slice(0, 600));
    } catch (e) { L.push('diag err ' + e.message); }
    return L.join('\n');
  },
  diag(show) {
    let b = $('diagBox');
    if (!show) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('div'); b.id = 'diagBox';
      b.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(560px,92vw);z-index:120;background:rgba(20,16,10,.96);color:#f3e7cc;border:1px solid #a8823d;border-radius:10px;padding:12px;font:13px/1.4 system-ui,sans-serif';
      b.innerHTML = '<div style="margin-bottom:6px">თამაშის სურათის შემოწმება. ეს ტექსტი დააკოპირე და გამომიგზავნე.</div><textarea readonly style="width:100%;height:150px;font:11px/1.3 monospace;background:#0d0b07;color:#e9dcc0;border:1px solid #5a4824;border-radius:6px"></textarea><div style="display:flex;gap:8px;margin-top:8px;justify-content:flex-end"><button class="btn" id="diagCopy">კოპირება</button><button class="btn" id="diagClose">დახურვა</button></div>';
      document.body.appendChild(b);
      $('diagClose').onclick = () => b.remove();
      $('diagCopy').onclick = () => {
        const ta = b.querySelector('textarea'), t = ta.value;
        const ok = () => { const cb = $('diagCopy'); if (cb) cb.textContent = 'დაკოპირდა ✓'; UI.toast('დაკოპირდა'); }; // the menu hides the toasts: the button says it too
        try { navigator.clipboard.writeText(t).then(ok, () => { ta.select(); document.execCommand('copy'); ok(); }); } catch (e) { try { ta.select(); document.execCommand('copy'); ok(); } catch (e2) { } }
      };
    }
    b.querySelector('textarea').value = this.diagText();
  },
  netBanner(t) { const b = $('netBanner'); if (!b) return; b.textContent = t || ''; b.hidden = !t; },

  // ---------- start ----------
  startGame(mode, seed, cfg, pid, opt) {
    MODE = mode; PAUSED = false; this.over = false; this.lastSea = null; this.meltWarned = false; NET.pendFin = false;
    newGame(seed, cfg, opt); G.cfg = cfg;
    R.pid = pid;
    if (mode === 'guest') { G.ents = []; G.m = new Map(); G.blk = G.blk.map(v => v === 3 ? 0 : v); }
    R.buildTerrain();
    ICONS.clear(); STATS.tab = 0; this.sel = []; this.selSet.clear(); this.place = null; this.inspect = null; this.sig = '';
    const [sx, sy] = G.starts[pid]; R.cam.z = 1.45; R.centerOn(sx + 0.5, sy + 2);
    this.showScreen(null);
    $('hud').hidden = false;
    $('playerTag').style.background = COLORS[cfg[pid].col].c;
    if (mode !== 'demo' && G.players[pid]) { const q = PEOPLES[G.players[pid].ppl]; if (q) setTimeout(() => this.toast('შენი ხალხი: ' + q.n + '. ' + q.d), 1200); }
    $('game').classList.remove('placing');
    this.render(); this.hud();
    $('bSpd').textContent = '×' + (G.speed || 1); $('bSpd').hidden = mode === 'guest';
    this.toast(EPOCHS[G.e0].n + ': შეაგროვე რესურსი და ააშენე იმპერია', 'big');
  },
};

// ---------- end of game statistics: a contest between the players ----------
const STATS = {
  tab: 0, ser: 0, pack: null,
  show(pk) {
    this.pack = pk; const el = $('overStats'); if (!el) return;
    el.innerHTML = '<div class="stTabs">' + ['შედეგი', 'ჩარტი', 'დეტალები'].map((n, i) => `<button data-st="${i}" class="${i === this.tab ? 'on' : ''}">${n}</button>`).join('') + '</div><div id="stBody"></div>';
    el.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { this.tab = +b.dataset.st; this.show(this.pack); });
    const body = $('stBody');
    if (this.tab === 0) body.innerHTML = this.summary(pk);
    else if (this.tab === 1) { body.innerHTML = '<div class="stSer">' + ['მუშები', 'ჯარი', 'რესურსი', 'ქულა'].map((n, i) => `<button data-ser="${i}" class="${i === this.ser ? 'on' : ''}">${n}</button>`).join('') + '</div><canvas id="stChart"></canvas><div class="stLeg">' + pk.p.map(p => `<span><i style="background:${COLORS[p.c].c}"></i>${esc(p.n)}</span>`).join('') + '</div>'; body.querySelectorAll('[data-ser]').forEach(b => b.onclick = () => { this.ser = +b.dataset.ser; this.show(this.pack); }); this.chart(pk); }
    else body.innerHTML = this.details(pk);
  },
  col(p) { return COLORS[p.c] ? COLORS[p.c].c : '#fff'; },
  name(p) { return `<b style="color:${this.col(p)}">${esc(p.n)}</b>`; },
  best(pk, f, low) { let b = null; for (const p of pk.p) { const v = f(p); if (v == null) continue; if (!b || (low ? v < b.v : v > b.v)) b = { p, v }; } return b && (low || b.v > 0) ? b : null; },
  mm(t) { return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); },
  summary(pk) {
    const rows = pk.p.slice().sort((a, b) => b.sc - a.sc);
    let h = '<table class="stT"><tr><th></th><th>ქულა</th><th>მუშა</th><th>ჯარი</th><th>მოკლა</th><th>რესურსი</th></tr>';
    rows.forEach((p, i) => { h += `<tr><td>${i === 0 ? '🏆 ' : ''}${this.name(p)}${p.a ? '' : ' <small>(დამარცხდა)</small>'}</td><td><b>${p.sc}</b></td><td>${p.w}</td><td>${p.ar}</td><td>${p.k}</td><td>${p.gt}</td></tr>`; });
    h += '</table><div class="stTitles">';
    const t = [
      ['ეკონომიკის გამარჯვებული', this.best(pk, p => p.gt), v => v + ' რესურსი'],
      ['ჯარის გამარჯვებული', this.best(pk, p => p.k * 1000 + p.ar), (v, p) => p.k + ' მოკლული მტერი'],
      ['საუკეთესო მშენებელი', this.best(pk, p => p.b), v => v + ' შენობა'],
      ['დამპყრობელი', this.best(pk, p => p.bk), v => v + ' დანგრეული შენობა'],
      ['მეცნიერი', this.best(pk, p => (p.sp && p.sp.tech) || 0), v => v + ' რესურსი კვლევაზე'],
      ['სწრაფი წინსვლა', this.best(pk, p => { const e = Math.max(...pk.p.map(q => q.e)); return p.ep && p.ep[e] != null && e > 0 ? p.ep[e] : null; }, true), v => 'ბოლო ეპოქა ' + this.mm(v) + '-ზე'],
      ['ყველაზე ბეჯითი', this.best(pk, p => p.w ? p.i / Math.max(1, p.w) : null, true), () => 'მუშები ყველაზე ნაკლებად იდგნენ უსაქმოდ'],
    ];
    for (const [n, b, f] of t) if (b) h += `<div><span>${n}</span>${this.name(b.p)}<small>${f(b.v, b.p)}</small></div>`;
    if (pk.best && UT[pk.best.t]) { const o = pk.p[pk.best.o]; h += `<div><span>თამაშის საუკეთესო მეომარი</span><b style="color:${o ? this.col(o) : '#fff'}">${esc(UT[pk.best.t].n)}</b><small>${pk.best.n} მოკლული მტერი</small></div>`; }
    if (pk.big) h += `<div><span>ყველაზე დიდი ბრძოლა</span><b>${pk.big.n} დაღუპული</b><small>${this.mm(pk.big.t)}-ზე</small></div>`;
    return h + `</div><p class="note">თამაშმა გასტანა ${this.mm(pk.t)}</p>`;
  },
  details(pk) {
    const R2 = (lbl, f) => `<tr><td>${lbl}</td>${pk.p.map(p => `<td>${f(p)}</td>`).join('')}</tr>`;
    let h = '<table class="stT"><tr><th></th>' + pk.p.map(p => `<th>${this.name(p)}</th>`).join('') + '</tr>';
    RES.forEach((r, i) => h += R2(RESN[r], p => (p.g || [])[i] || 0));
    h += R2('მუშა გამოიყვანა', p => p.w) + R2('ჯარი გამოიყვანა', p => p.ar) + R2('მოკლა', p => p.k) + R2('დაკარგა', p => p.l) + R2('დაანგრია შენობა', p => p.bk) + R2('დაკარგა შენობა', p => p.bl) + R2('ააშენა', p => p.b);
    for (const [k, n] of [['eco', 'დახარჯა მუშებზე'], ['army', 'დახარჯა ჯარზე'], ['build', 'დახარჯა შენობებზე'], ['tech', 'დახარჯა კვლევაზე'], ['epoch', 'დახარჯა ეპოქებზე']]) h += R2(n, p => Math.round((p.sp && p.sp[k]) || 0));
    h += R2('უსაქმო მუშის დრო', p => this.mm(p.i));
    for (let e = 1; e < EPOCHS.length; e++) if (pk.p.some(p => p.ep && p.ep[e] != null)) h += R2(EPOCHS[e].n, p => p.ep && p.ep[e] != null ? this.mm(p.ep[e]) : '—');
    return h + '</table>';
  },
  chart(pk) {
    const cv = $('stChart'); if (!cv) return;
    const W = Math.min(560, (cv.parentElement.clientWidth || 300)), H = innerHeight < 480 ? 124 : 170, dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const h = pk.h || []; if (h.length < 2) { c.fillStyle = '#ccc'; c.font = '13px system-ui'; c.fillText('თამაში ძალიან მოკლე იყო', 10, 30); return; }
    const L = 34, B = 20, T = 8, tMax = h[h.length - 1][0] || 1;
    let vMax = 1; for (const [, ps] of h) for (const v of ps) vMax = Math.max(vMax, v[this.ser] || 0);
    vMax = Math.max(4, Math.ceil(vMax / 4) * 4); // the four grid lines then carry whole, different numbers
    c.strokeStyle = 'rgba(255,255,255,0.15)'; c.fillStyle = '#bbb'; c.font = '11px system-ui'; c.lineWidth = 1;
    for (let k = 0; k <= 4; k++) { const y = T + (H - T - B) * (1 - k / 4); c.beginPath(); c.moveTo(L, y); c.lineTo(W - 4, y); c.stroke(); c.fillText(String(Math.round(vMax * k / 4)), 2, y + 4); }
    const mins = Math.max(1, Math.ceil(tMax / 60)), stepM = Math.max(1, Math.ceil(mins / 8));
    for (let m = 0; m <= mins; m += stepM) { const x = L + (W - 4 - L) * (m * 60 / tMax); if (x <= W - 4) c.fillText(m + '', x - 3, H - 5); }
    pk.p.forEach((p, i) => {
      c.strokeStyle = this.col(p); c.lineWidth = 2.5; c.beginPath();
      h.forEach(([t, ps], j) => { const v = (ps[i] || [])[this.ser] || 0, x = L + (W - 4 - L) * (t / tMax), y = T + (H - T - B) * (1 - v / vMax); j ? c.lineTo(x, y) : c.moveTo(x, y); });
      c.stroke();
    });
    c.fillStyle = '#bbb'; c.fillText('X: წუთი', W - 60, T + 12);
  },
};

// ---------- autosave (single player): an update of the page reloads it, so the game carries on from here ----------
const SAVE = {
  KEY: 'imp-save', V: 3,
  has() { try { const s = JSON.parse(localStorage.getItem(this.KEY) || 'null'); return !!(s && s.v === this.V && s.g); } catch (e) { return false; } },
  clear() { try { localStorage.removeItem(this.KEY); } catch (e) { } this.menu(); },
  save(live) {
    if (MODE !== 'sp' || !G || UI.over) return;
    try {
      const skip = new Set(['m', 'resChanged', 'proj', 'shots', 'deaths', 'gone', 'alerts', 'heroes']);
      const g = {};
      for (const k in G) { if (skip.has(k)) continue; const v = G[k]; g[k] = ArrayBuffer.isView(v) ? Array.from(v) : v; }
      const data = { v: this.V, at: Date.now(), live: live !== false, g, cam: [R.cam.x, R.cam.y, R.cam.z], seen: Array.from(R.seen), groups: UI.groups };
      const txt = JSON.stringify(data);
      localStorage.setItem(this.KEY, txt);
      this.ok = (localStorage.getItem(this.KEY) || '').length === txt.length; // read it back: the save really is there
    } catch (e) { this.ok = false; }
    if (!this.ok && !this.warned) { this.warned = true; UI.toast('ამ ბრაუზერში თამაში ვერ ინახება: გადატვირთვისას გაგრძელება ვერ მოხერხდება'); }
  },
  // after the page was reloaded or the phone unloaded it mid-game: pick the game up again, paused
  resumeLive() {
    let s; try { s = JSON.parse(localStorage.getItem(this.KEY) || 'null'); } catch (e) { s = null; }
    if (!s || s.v !== this.V || !s.g || !s.live || Date.now() - (s.at || 0) > 12 * 3600e3) return false;
    if (!this.load()) return false;
    PAUSED = true; UI.showScreen('pause'); $('pauseNote').hidden = true; $('hud').hidden = false;
    UI.toast('თამაში შენახული იყო: დააჭირე „გაგრძელებას“', 'big');
    return true;
  },
  load() {
    let s; try { s = JSON.parse(localStorage.getItem(this.KEY) || 'null'); } catch (e) { s = null; }
    if (!s || s.v !== this.V || !s.g) { UI.toast('შენახული თამაში ვერ ჩაიტვირთა'); this.clear(); return false; }
    try {
      const g = s.g;
      setMapSize(g.N || 64);
      g.ter = Uint8Array.from(g.ter); g.blk = Uint8Array.from(g.blk); g.resAt = Int32Array.from(g.resAt);
      g.m = new Map(); for (const e of g.ents) g.m.set(e.id, e);
      g.resChanged = new Set(); g.proj = []; g.shots = []; g.deaths = []; g.gone = []; g.alerts = [];
      for (const pl of g.players) { fixStats(pl); for (const k of TKEYS) pl.tech[k] = pl.tech[k] || 0; pl.res.iron = pl.res.iron || 0; if (pl.price) pl.price.iron = pl.price.iron || 100; }
      // a game saved when a season lasted 3 minutes: keep its place in the year, so the season doesn't jump
      if (g.sea && !g.sea2) { const ph = (g.t / 180) % 4; g.seaOff = ph * SEASON_LEN - g.t; g.sea2 = 1; delete g.iceRg; }
      G = g;
      MODE = 'sp'; PAUSED = false; UI.over = false;
      R.pid = 0; R.buildTerrain();
      if (Array.isArray(s.seen)) R.seen.set(s.seen.slice(0, R.seen.length));
      ICONS.clear(); UI.sel = []; UI.selSet.clear(); UI.place = null; UI.inspect = null; UI.sig = ''; UI.groups = s.groups || {};
      if (s.cam) { R.cam.x = s.cam[0]; R.cam.y = s.cam[1]; R.cam.z = s.cam[2]; R.clampCam(); }
      FX.list.length = 0;
      UI.showScreen(null); $('hud').hidden = false;
      $('playerTag').style.background = COLORS[G.players[0].col].c;
      $('game').classList.remove('placing');
      $('bSpd').textContent = '×' + (G.speed || 1); $('bSpd').hidden = false;
      UI.render(); UI.hud(); UI.toast('თამაში გაგრძელდა იქიდან, სადაც გაჩერდი', 'big');
      return true;
    } catch (e) { showErr(e); this.clear(); MODE = 'demo'; startDemo(); return false; }
  },
  menu() { const b = $('mCont'); if (b) b.hidden = !this.has(); },
};

function startDemo() {
  if (MODE !== 'demo') return;
  newGame(Math.floor(Math.random() * 1e9), [{ name: 'A', ai: true, diff: 2 }, { name: 'B', ai: true, diff: 2 }]);
  R.pid = -1; R.buildTerrain();
  R.cam.z = 1.1; R.centerOn(G.starts[0][0] + 3, G.starts[0][1] + 3);
  // fast-forward a little so the base is alive
  for (let i = 0; i < 30 * 70; i++) { step(1 / 30); for (let p = 0; p < G.players.length; p++) AI.think(p); }
  FX.list.length = 0;
}

// ---------- input ----------
const INPUT = {
  ptrs: new Map(), mode: null, box: null, lp: null, pinch: null,
  init(cv) {
    cv.addEventListener('pointerdown', e => this.down(e));
    cv.addEventListener('pointermove', e => this.move(e));
    cv.addEventListener('pointerup', e => this.up(e));
    cv.addEventListener('pointercancel', e => this.up(e, true));
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerleave', () => { if (!this.ptrs.size) this.edgeX = this.edgeY = 0; });
    cv.addEventListener('wheel', e => { e.preventDefault(); this.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
    const keys = {};
    addEventListener('keydown', e => {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      keys[e.key] = 1;
      if (!G || MODE === 'demo' || UI.over || !$('overlay').hidden) return;
      UI.key(e);
    });
    addEventListener('keyup', e => { keys[e.key] = 0; });
    this.keys = keys;
  },
  pos(e) { const r = R.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; },
  down(e) {
    SND.init();
    try { R.cv.setPointerCapture(e.pointerId); } catch (er) { }
    const [x, y] = this.pos(e);
    this.ptrs.set(e.pointerId, { x, y, sx: x, sy: y, type: e.pointerType, t: performance.now(), add: !!(e.shiftKey || (e.pointerType === 'pen' && (e.buttons & 2)) || UI.addMode) });
    clearTimeout(this.lp);
    if (this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()];
      this.mode = 'pinch'; this.box = null;
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, z: R.cam.z };
      return;
    }
    if (e.pointerType === 'mouse' && e.button === 2) { this.mode = 'right'; return; }
    if (e.pointerType === 'pen' && (e.buttons & 2)) { this.mode = 'maybeBox'; return; } // S Pen side button: add to selection
    if (UI.place && UI.place.x != null && e.pointerType !== 'mouse' && UI.onGhost(x, y)) { this.mode = 'ghost'; return; }
    if (e.pointerType === 'mouse' && e.button === 1) { this.mode = 'pan'; return; }
    if (e.pointerType === 'pen' || e.pointerType === 'mouse') {
      this.mode = 'maybeBox';
      this.lp = setTimeout(() => {
        if (this.mode !== 'maybeBox' || MODE === 'demo' || UI.place) return;
        const p = this.ptrs.get(e.pointerId); if (!p) return;
        if (UI.rallyAt(p.x, p.y)) { this.mode = 'none'; try { navigator.vibrate && navigator.vibrate(15); } catch (er) { } }
      }, 450);
      return;
    }
    this.mode = 'maybeTap';
    this.lp = setTimeout(() => {
      if (this.mode === 'maybeTap' && MODE !== 'demo' && !UI.place) {
        const p = this.ptrs.get(e.pointerId); if (!p) return;
        if (UI.rallyAt(p.x, p.y)) { this.mode = 'none'; try { navigator.vibrate && navigator.vibrate(15); } catch (er) { } return; }
        this.mode = 'box'; this.box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
        try { navigator.vibrate && navigator.vibrate(15); } catch (er) { }
      }
    }, 320);
  },
  move(e) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'pen' && UI.place) { const [x, y] = this.pos(e); UI.ghostAt(x, y); return; } // a hovering S Pen carries the building
      if (e.pointerType === 'mouse') { const [x, y] = this.pos(e); if (UI.place) UI.ghostAt(x, y); if (MODE !== 'demo' && document.hasFocus()) { this.edgeX = x < 12 ? -1 : x > R.W - 12 ? 1 : 0; this.edgeY = y < 12 ? -1 : y > R.H - 12 ? 1 : 0; } }
      return;
    }
    const [x, y] = this.pos(e), dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y;
    const moved = Math.hypot(x - p.sx, y - p.sy);
    if (this.mode === 'pinch' && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const nz = clamp(this.pinch.z * d / this.pinch.d, 0.55, 2.4);
      this.zoomAt(mx, my, nz / R.cam.z);
      R.cam.x -= (mx - this.pinch.mx) / R.cam.z; R.cam.y -= (my - this.pinch.my) / R.cam.z;
      this.pinch.mx = mx; this.pinch.my = my; R.clampCam();
      return;
    }
    if (this.mode === 'ghost') { UI.ghostAt(x, y); return; }
    if (this.mode === 'maybeTap' && moved > 10) { this.mode = 'pan'; clearTimeout(this.lp); }
    if (this.mode === 'maybeBox' && moved > 8) {
      if (MODE === 'demo' || UI.place) this.mode = 'pan';
      else { this.mode = 'box'; this.box = { x0: p.sx, y0: p.sy, x1: x, y1: y }; }
    }
    if (this.mode === 'pan') { R.cam.x -= dx / R.cam.z; R.cam.y -= dy / R.cam.z; R.clampCam(); }
    if (this.mode === 'box' && this.box) { this.box.x1 = x; this.box.y1 = y; this.edge(x, y); }
  },
  edge(x, y) { this.edgeX = x < 30 ? -1 : x > R.W - 30 ? 1 : 0; this.edgeY = y < 30 ? -1 : y > R.H - 30 ? 1 : 0; },
  up(e, cancel) {
    const p = this.ptrs.get(e.pointerId);
    this.ptrs.delete(e.pointerId);
    clearTimeout(this.lp);
    this.edgeX = this.edgeY = 0;
    if (!p) return;
    if (this.mode === 'pinch') { if (this.ptrs.size === 0) this.mode = null; else this.mode = 'pinched'; return; }
    if (this.mode === 'pinched') { if (this.ptrs.size === 0) this.mode = null; return; }
    if (!cancel) {
      if (this.mode === 'box' && this.box) UI.boxSelect(this.box, e.shiftKey || p.add);
      else if (this.mode === 'ghost') { UI.ghostAt(p.x, p.y); if (p.type === 'pen') UI.tap(p.x, p.y, true, 'left'); else { R.drawGhostCheck(); UI.sig = ''; UI.render(); } }
      else if (this.mode === 'maybeTap' || this.mode === 'maybeBox') UI.tap(p.x, p.y, p.type !== 'mouse', p.type === 'mouse' || (p.type === 'pen' && UI.place) ? 'left' : 'tap', e.shiftKey || p.add);
      else if (this.mode === 'right') UI.tap(p.x, p.y, false, 'right', e.shiftKey);
    }
    this.box = null;
    if (this.ptrs.size === 0) this.mode = null;
  },
  zoomAt(sx, sy, f) {
    const [wx, wy] = [(sx - R.W / 2) / R.cam.z + R.cam.x, (sy - R.H / 2) / R.cam.z + R.cam.y];
    R.cam.z = clamp(R.cam.z * f, 0.55, 2.4);
    R.cam.x = wx - (sx - R.W / 2) / R.cam.z; R.cam.y = wy - (sy - R.H / 2) / R.cam.z;
    R.clampCam();
  },
  tick(dt) {
    const k = this.keys || {}, sp = 700 * dt / R.cam.z;
    if (k.ArrowLeft) R.cam.x -= sp; if (k.ArrowRight) R.cam.x += sp;
    if (k.ArrowUp) R.cam.y -= sp; if (k.ArrowDown) R.cam.y += sp;
    if (this.edgeX || this.edgeY) { R.cam.x += this.edgeX * sp * 0.8; R.cam.y += this.edgeY * sp * 0.8; if (this.box) { this.box.x0 -= this.edgeX * sp * 0.8 * R.cam.z; this.box.y0 -= this.edgeY * sp * 0.8 * R.cam.z; } }
    R.clampCam();
  },
};

const SPEEDS = ['ნელი', 'საშუალო', 'სწრაფი'];
// roles a building can train right now
function trainRoles(b) {
  if (!b.done) return [];
  const r = (BT[b.t].train || []).slice();
  if (b.t === 'store' && (b.gar ? b.gar.length : b.garN || 0) >= 5) r.push('wrk');
  return r;
}
// ---------- epoch choice ----------
function epochOpt(pre) {
  const e0 = +$(pre + 'E0').value, emax = Math.max(e0, +$(pre + 'E1').value);
  const v = id => $(pre + id) ? +$(pre + id).value : undefined;
  return { e0, emax, res: +$(pre + 'Res').value, pop: +$(pre + 'Pop').value, tw: +$(pre + 'Tw').value, spd: +$(pre + 'Spd').value, map: +$(pre + 'Map').value, sz: v('Sz') | 0, sea: v('Sea') == null ? 1 : v('Sea'), dn: v('Dn') == null ? 1 : v('Dn') };
}
function fillEpochSelects() {
  for (const id of ['spE0', 'spE1', 'lbE0', 'lbE1']) {
    const s = $(id); if (!s) continue;
    s.innerHTML = EPOCHS.map((e, i) => `<option value="${i}">${esc(e.n)}</option>`).join('');
    s.value = id.endsWith('1') ? 5 : 0;
  }
  for (const id of ['spRes', 'lbRes']) { $(id).innerHTML = RES_PRESETS.map((r, i) => `<option value="${i}">${esc(r.n)} (${r.v[0]} საკვები, ${r.v[3]} ოქრო)</option>`).join(''); $(id).value = 0; }
  for (const id of ['spPop', 'lbPop']) { $(id).innerHTML = POP_LIMITS.map((n, i) => `<option value="${i}">${n}</option>`).join(''); $(id).value = 2; }
  $('lbRes').addEventListener('change', () => NET.sendLobby());
  $('lbPop').addEventListener('change', () => NET.sendLobby());
  for (const id of ['spTw', 'lbTw']) { $(id).innerHTML = TOWER_LIMITS.map((n, i) => `<option value="${i}">${n ? n : 'ულიმიტო'}</option>`).join(''); $(id).value = 0; }
  $('lbTw').addEventListener('change', () => NET.sendLobby());
  for (const id of ['spSpd', 'lbSpd']) { $(id).innerHTML = SPEEDS.map((n, i) => `<option value="${i}">${n}</option>`).join(''); $(id).value = 1; }
  $('lbSpd').addEventListener('change', () => NET.sendLobby());
  $('spPpl').innerHTML = '<option value="-1">შემთხვევითი</option>' + PEOPLES.map((q, i) => `<option value="${i}">${q.n}</option>`).join('');
  for (const id of ['spMap', 'lbMap']) $(id).innerHTML = MAPS.map((n, i) => `<option value="${i}">${n}</option>`).join('');
  $('lbMap').addEventListener('change', () => NET.sendLobby());
  for (const id of ['spSz', 'lbSz']) if ($(id)) { $(id).innerHTML = MAP_SIZES.map((m, i) => `<option value="${i}">${m.n}</option>`).join(''); $(id).value = 0; }
  for (const id of ['spSea', 'lbSea', 'spDn', 'lbDn']) if ($(id)) { $(id).innerHTML = '<option value="1">ჩართული</option><option value="0">გამორთული</option>'; $(id).value = 1; }
  for (const id of ['lbSz', 'lbSea', 'lbDn']) if ($(id)) $(id).addEventListener('change', () => NET.sendLobby());
  for (const pre of ['sp', 'lb']) {
    $(pre + 'E0').addEventListener('change', () => { if (+$(pre + 'E1').value < +$(pre + 'E0').value) $(pre + 'E1').value = $(pre + 'E0').value; if (pre === 'lb') NET.sendLobby(); });
    $(pre + 'E1').addEventListener('change', () => { if (+$(pre + 'E1').value < +$(pre + 'E0').value) $(pre + 'E0').value = $(pre + 'E1').value; if (pre === 'lb') NET.sendLobby(); });
  }
}

// ---------- boot ----------
// show the first errors on screen so a phone user can tell us what broke
let errN = 0;
function showErr(e) {
  if (++errN > 3) return;
  try {
    console.error(e);
    let box = document.getElementById('errBox');
    if (!box) { box = document.createElement('div'); box.id = 'errBox'; box.style.cssText = 'position:fixed;left:8px;right:8px;top:calc(var(--top2,44px) + 4px);z-index:99;background:rgba(120,20,10,.92);color:#fff;font:12px/1.35 monospace;padding:6px 8px;border-radius:6px;white-space:pre-wrap;pointer-events:auto'; box.onclick = () => box.remove(); document.body.appendChild(box); }
    const m = (e && (e.stack || e.message)) || String(e);
    box.textContent += 'შეცდომა: ' + String(m).split('\n').slice(0, 3).join('\n') + '\n';
  } catch (x) { }
}
addEventListener('error', ev => showErr(ev.error || ev.message + ' ' + ev.filename + ':' + ev.lineno));
addEventListener('unhandledrejection', ev => showErr(ev.reason));
function boot() {
  R.init($('cv'), $('mini'));
  fillEpochSelects();
  INPUT.init($('cv'));
  NET.init();
  addEventListener('resize', () => R.resize());
  // minimap navigation
  const mini = $('mini');
  const miniGo = e => { const r = mini.getBoundingClientRect(); const [x, y] = R.miniToWorld(e.clientX - r.left, e.clientY - r.top); R.centerOn(x, y); };
  mini.addEventListener('pointerdown', e => { try { mini.setPointerCapture(e.pointerId); } catch (er) { } miniGo(e); mini.dragging = true; });
  mini.addEventListener('pointermove', e => { if (mini.dragging) miniGo(e); });
  mini.addEventListener('pointerup', () => { mini.dragging = false; });
  $('cmds').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (b) UI.onCmdClick(b); });
  const tip = $('tip'); let tipT = null;
  // the name, and for buildings and units a big picture too, so the shape can be seen before choosing
  const showTip = (b, hover) => {
    if (!b || !b.dataset.tip) { if (hover) tip.hidden = true; return; }
    let pic = '';
    try {
      const p = G && G.players[R.pid], ci = p ? p.col : 0;
      if (b.dataset.t && BT[b.dataset.t]) pic = framedIcon('b', b.dataset.t, ci);
      else if (b.dataset.r && p) { const role = b.dataset.r, key = role === 'wrk' ? 'wrk' + p.e : bestUnit(role, p.e); if (key) pic = framedIcon('u', key, ci); }
    } catch (e) { pic = ''; }
    tip.innerHTML = (pic ? `<img src="${pic}" alt="">` : '') + `<b>${b.dataset.tip}</b>${b.dataset.sub ? `<small>${b.dataset.sub}</small>` : ''}`;
    tip.hidden = false;
    const r = b.getBoundingClientRect(), tr = tip.getBoundingClientRect();
    tip.style.left = clamp(r.left + r.width / 2 - tr.width / 2, 4, innerWidth - tr.width - 4) + 'px';
    tip.style.bottom = (innerHeight - r.top + 6) + 'px';
    clearTimeout(tipT); if (!hover) tipT = setTimeout(() => tip.hidden = true, 2200);
  };
  $('cmds').addEventListener('pointerdown', e => showTip(e.target.closest('button[data-tip]')));
  // a mouse or a hovering pen (S Pen) shows it at once, and it follows from button to button
  $('cmds').addEventListener('pointerover', e => { if (e.pointerType === 'mouse' || e.pointerType === 'pen') showTip(e.target.closest('button[data-tip]'), true); });
  $('cmds').addEventListener('pointerleave', () => { tip.hidden = true; });
  $('selInfo').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (b) UI.onCmdClick(b); });
  // saved group chips: tap selects, double tap centres, long press clears
  // the ✕ on a chip removes that group with one tap; a long press on the chip does the same
  { let lpT = null, lpK = null, lpDone = false, lpX = 0, lpY = 0;
    for (const cg of [$('cgroups'), $('cgroupsR')]) {
      if (!cg) continue;
      cg.addEventListener('pointerdown', e => { UI.cgBusy = performance.now(); lpDone = false; clearTimeout(lpT); const b = e.target.closest('.cg'); if (!b || b.dataset.add) return; lpK = b.dataset.g; lpX = e.clientX; lpY = e.clientY; lpT = setTimeout(() => { lpDone = true; try { navigator.vibrate && navigator.vibrate(30); } catch (er) { } UI.delGroup(lpK); }, 600); });
      const up = () => { clearTimeout(lpT); if (UI.cgBusy) { UI.cgBusy = 0; setTimeout(() => UI.drawGroups(), 30); } };
      cg.addEventListener('pointermove', e => { if (Math.abs(e.clientX - lpX) + Math.abs(e.clientY - lpY) > 14) clearTimeout(lpT); });
      cg.addEventListener('pointerup', up); cg.addEventListener('pointercancel', up); cg.addEventListener('scroll', up, { passive: true });
      cg.addEventListener('click', e => {
        const x = e.target.closest('.cgx'); if (x) { e.stopPropagation(); SND.init(); UI.delGroup(x.dataset.x); return; }
        const b = e.target.closest('.cg'); if (!b) return; SND.init(); if (b.dataset.add) { UI.onCmdClick({ dataset: { act: 'sgrp' } }); return; } if (lpDone) { lpDone = false; return; } UI.pickGroup(b.dataset.g);
      });
      cg.addEventListener('contextmenu', e => e.preventDefault());
      cg.addEventListener('selectstart', e => e.preventDefault());
    } }
  $('cmds').addEventListener('scroll', () => UI.moreCmds(), { passive: true });
  addEventListener('resize', () => { UI.layoutTop(); UI.moreCmds(); });
  try { const ro = new ResizeObserver(() => UI.layoutTop()); ro.observe($('top')); ro.observe($('resBar')); } catch (e) { }
  // quick buttons
  $('bIdle').onclick = () => {
    const idle = G.ents.filter(e => e.o === R.pid && e.k === 1 && (UT[e.t].role === 'wrk' || UT[e.t].role === 'fsh') && (e.st === 'idle' || (MODE === 'guest' && e.anim === 0)));
    if (!idle.length) { UI.toast('უსაქმური მშრომელი არ არის'); return; }
    const now = performance.now();
    if (now - (UI.idleT || 0) < 380) { UI.setSel(idle.map(u => u.id)); UI.idleT = 0; UI.toast('მონიშნულია ყველა უსაქმური: ' + idle.length); return; }
    UI.idleT = now;
    UI.idleI = ((UI.idleI || 0) + 1) % idle.length;
    const u = idle[UI.idleI]; UI.setSel([u.id]); R.centerOn(u.x, u.y);
  };
  $('bArmy').onclick = () => { UI.setSel(G.ents.filter(e => e.o === R.pid && e.k === 1 && UT[e.t].role !== 'wrk').map(e => e.id)); if (!UI.sel.length) UI.toast('ჯარი ჯერ არ გყავს'); };
  $('bSpd').onclick = () => {
    if (!G || MODE === 'guest' || MODE === 'demo') { UI.toast('სიჩქარეს მასპინძელი ცვლის'); return; }
    const vals = [0.6, 1, 1.6]; let i = vals.indexOf(G.speed || 1); i = (i + 1) % 3; G.speed = vals[i];
    $('bSpd').textContent = ['×0.6', '×1', '×1.6'][i]; UI.toast('სიჩქარე: ' + SPEEDS[i]);
  };
  $('bAdd').onclick = () => { UI.addMode = !UI.addMode; $('bAdd').classList.toggle('on', UI.addMode); UI.toast(UI.addMode ? 'დამატება ჩართულია: შეხებით უმატებ ან აკლებ მონიშნულს' : 'დამატება გამორთულია'); };
  $('bAmove').onclick = () => { UI.amove = !UI.amove; if (UI.amove) UI.toast('შეეხე რუკას: ჯარი გზად ყველა მტერს შეუტევს'); UI.hud(); };
  $('bHome').onclick = () => { const tc = G.ents.find(e => e.o === R.pid && e.t === 'tc'); if (tc) { R.centerOn(tc.x + 1.5, tc.y + 1.5); UI.setSel([tc.id]); } };
  $('bMenu').onclick = () => { if (MODE === 'sp') PAUSED = true; UI.showScreen('pause'); $('pauseNote').hidden = MODE === 'sp'; UI.giftBox(); };
  $('giftBtns').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !G) return; const to = +b.dataset.to, r = b.dataset.r, n = +b.dataset.n, p = G.players[R.pid];
    if ((p.res[r] || 0) < n) { UI.toast('არ გყოფნის: ' + RESN[r]); return; }
    UI.issue({ a: 'gift', to, r, n }); if (MODE === 'guest') p.res[r] -= n; UI.toast(n + ' ' + RESN[r] + ' გაეგზავნა: ' + G.players[to].name); UI.giftBox(); });
  // menus
  const go = id => () => { SND.init(); UI.showScreen(id); };
  $('mpRetry').onclick = () => { try { location.reload(); } catch (e) { } };
  $('mSp').onclick = go('spSetup'); $('mMp').onclick = async () => { SND.init(); UI.showScreen('mpMenu'); const r = await NET.ready; $('mpNo').hidden = !!r; $('mpYes').hidden = !r; };
  $('mHelp').onclick = go('help');
  for (const b of document.querySelectorAll('[data-back]')) b.onclick = () => { if (b.dataset.back === 'menu' && NET.mode !== 'sp' && !NET.started) NET.leave(); UI.showScreen(b.dataset.back); };
  for (const g of document.querySelectorAll('.seg')) g.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; for (const x of g.children) x.classList.toggle('on', x === b); });
  $('spStart').onclick = () => {
    const n = +document.querySelector('#spOpp .on').dataset.v, diff = +document.querySelector('#spDiff .on').dataset.v;
    const cfg = [{ name: 'შენ', col: 0, ppl: +$('spPpl').value }];
    // with an ally the first computer plays on your side; it needs at least one enemy left
    const al = document.querySelector('#spAlly .on') ? +document.querySelector('#spAlly .on').dataset.v : 0, nn = al ? Math.max(n, 1) + 1 : n;
    if (al) cfg[0].tm = 1;
    for (let i = 0; i < nn; i++) cfg.push({ name: al && i === 0 ? 'მოკავშირე სამეფო' : ['ჩრდილოეთის ტომი', 'სამხრეთის სამეფო', 'აღმოსავლეთის ხანატი'][Math.min(2, al ? i - 1 : i)], ai: true, diff, col: i + 1, tm: al && i === 0 ? 1 : 0 });
    if (cfg.length > 4) cfg.length = 4;
    UI.startGame('sp', Math.floor(Math.random() * 1e9), cfg, 0, epochOpt('sp'));
  };
  const nameIn = $('mpName');
  try { nameIn.value = localStorage.getItem('imp-name') || ''; } catch (e) { }
  const myName = () => { const v = nameIn.value.trim().slice(0, 16) || 'მოთამაშე'; try { localStorage.setItem('imp-name', v); } catch (e) { } return v; };
  try { const lc = sessionStorage.getItem('imp-code'); if (lc) $('mpCode').value = lc; } catch (e) { } // after a reload the last room's code is already filled in
  $('mpHost').onclick = async () => { try { UI.showScreen('lobby'); NET.slots = []; UI.renderLobby(); await NET.host(myName()); } catch (e) { UI.toast(e && (e.message === 'net' || e.message === 'nolib') ? 'ინტერნეტთან კავშირი ვერ დამყარდა, სცადე თავიდან' : 'ოთახი ვერ შეიქმნა, სცადე თავიდან'); UI.showScreen('mpMenu'); } };
  $('mpJoin').onclick = async () => {
    const code = $('mpCode').value.trim();
    if (code.replace(/[^A-Za-z0-9]/g, '').length !== 4) { UI.toast('ჩაწერე ოთახის 4-ასოიანი კოდი'); return; }
    try { NET.slots = []; UI.showScreen('lobby'); NET.code = code.toUpperCase(); UI.renderLobby(); await NET.join(code, myName()); } catch (e) { const k = e && e.message; UI.toast(k === 'noroom' ? 'ასეთი ოთახი ახლა არ არის. შეამოწმე კოდი და ის, რომ მასპინძელს ოთახი ღია აქვს' : k === 'net' || k === 'nolib' ? 'ინტერნეტთან კავშირი ვერ დამყარდა, სცადე თავიდან' : 'ოთახში შესვლა ვერ მოხერხდა'); UI.showScreen('mpMenu'); }
  };
  $('lobbyList').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const i = +b.dataset.i; if (b.dataset.l === 'rm') NET.removeSlot(i); else if (b.dataset.l === 'tm') NET.cycleTeam(i); else NET.cycleDiff(i); });
  $('lobbyAI').onclick = () => NET.addAI();
  $('lobbyStart').onclick = () => NET.startHost();
  $('pResume').onclick = () => { PAUSED = false; UI.showScreen(null); $('hud').hidden = false; };
  const toMenu = () => { if (MODE === 'sp') SAVE.save(false); if (NET.mode !== 'sp') NET.leave(); MODE = 'demo'; UI.place = null; UI.sel = []; UI.selSet.clear(); UI.inspect = null; $('game').classList.remove('placing'); UI.over = false; $('hud').hidden = true; UI.showScreen('menu'); startDemo(); SAVE.menu(); };
  $('pQuit').onclick = toMenu; $('overMenu').onclick = toMenu;
  const VOLS = [0.8, 0.35, 0], VN = ['ხმა: მაღალი', 'ხმა: დაბალი', 'ხმა: გამორთული'];
  let vi = 0; try { vi = +(localStorage.getItem('imp-vol') || 0) % 3; } catch (e) { }
  const showVol = () => { for (const b of document.querySelectorAll('.sndBtn')) b.textContent = VN[vi]; $('bSnd').innerHTML = SV(vi === 2 ? '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2"/>' : '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 010 7' + (vi === 0 ? 'M18.5 6a8.5 8.5 0 010 12' : '') + '" fill="none" stroke="currentColor" stroke-width="2"/>'); };
  const snd = () => { vi = (vi + 1) % 3; SND.init(); SND.setVol(VOLS[vi]); try { localStorage.setItem('imp-vol', vi); } catch (e) { } showVol(); };
  SND.vol = VOLS[vi]; SND.on = VOLS[vi] > 0; showVol();
  for (const b of document.querySelectorAll('.sndBtn')) b.onclick = snd;
  $('bSnd').onclick = snd;
  // the people's voices: Georgian, the made-up „იმპერიული“, or none; kept on the phone, changes at once, with a sample line
  const VMS = ['ka', 'auto', 'off'], VMN = { ka: 'გახმოვანება: ქართული', auto: 'გახმოვანება: იმპერიული', babble: 'გახმოვანება: იმპერიული', off: 'გახმოვანება: გამორთული' };
  const showVm = () => { for (const b of document.querySelectorAll('.vBtn')) b.textContent = VMN[SND.vMode] || VMN.ka; };
  const vm = () => { SND.init(); const i = VMS.indexOf(SND.vMode === 'babble' ? 'auto' : SND.vMode); SND.setVoiceMode(VMS[(i + 1) % VMS.length]); showVm(); SND.preview(); };
  for (const b of document.querySelectorAll('.vBtn')) b.onclick = vm;
  showVm();
  $('rotOk').onclick = () => $('rotate').classList.add('dismissed');
  $('fsBtn').onclick = () => { const el = document.documentElement; try { (el.requestFullscreen || el.webkitRequestFullscreen).call(el).catch(() => UI.toast('სრული ეკრანი აქ არ ირთვება')); } catch (e) { UI.toast('სრული ეკრანი აქ არ ირთვება'); } };

  UI.showScreen('menu'); $('hud').hidden = true;
  startDemo();
  let last = performance.now(), acc = 0, hudT = 0, demoT = 0, saveT = 10;
  // minimised or switched away: save, and a single-player game waits paused until the player comes back
  addEventListener('visibilitychange', () => { if (!document.hidden && NET.mode === 'host' && NET.room && NET.room.p2p) UI.toast(NET.started ? 'დაბრუნდი: თამაში გრძელდება' : 'დაბრუნდი: ოთახი ისევ ღიაა, მეგობრები შემოვლენ'); });
  addEventListener('visibilitychange', () => { if (!document.hidden) return; SAVE.save(); if (MODE === 'sp' && !UI.over && !PAUSED) { PAUSED = true; UI.showScreen('pause'); $('pauseNote').hidden = true; } });
  addEventListener('pagehide', () => SAVE.save());
  const gfxLabel = () => { const t = 'გრაფიკა: ' + (R.use3d ? '3D' : '2D'); $('mGfx').textContent = t; if ($('pGfx')) $('pGfx').textContent = t; };
  UI.gfxLabel = gfxLabel;
  if ($('mDiag')) $('mDiag').onclick = () => UI.diag(true);
  if ($('pDiag')) $('pDiag').onclick = () => UI.diag(true);
  gfxLabel();
  $('mGfx').onclick = () => {
    const to3d = !R.use3d;
    if (to3d && typeof R3 !== 'undefined' && !R3.ok) R3.init();
    R.use3d = to3d && typeof R3 !== 'undefined' && R3.ok;
    if (to3d && !R.use3d) UI.toast('ამ მოწყობილობაზე 3D ვერ ჩაირთო');
    try { localStorage.setItem('imp-gfx', R.use3d ? '3d' : '2d'); } catch (e) { }
    const c3 = document.getElementById('cv3'); if (c3) c3.style.display = R.use3d ? '' : 'none';
    if (typeof R3 !== 'undefined') { R3.blank = false; R3.pFlat = 0; R3.pAge = 0; } R.p2Done = false; R.p2Flat = 0; R.p2Age = 0;
    R.terrain = null; if (G) R.buildTerrain(); R.resize(); gfxLabel();
  };
  if ($('pGfx')) $('pGfx').onclick = () => $('mGfx').onclick();
  $('mCont').onclick = () => { SND.init(); SAVE.load(); };
  SAVE.menu();
  try { if (MODE === 'demo') SAVE.resumeLive(); } catch (e) { }
  const loop = now => {
    requestAnimationFrame(loop); // keep the loop alive even if a frame throws
    try { frameOnce(now); } catch (e) { showErr(e); }
  };
  const frameOnce = now => {
    let dt = Math.max(0, Math.min(0.1, ((now || performance.now()) - last) / 1000)); last = now || performance.now();
    if (!Number.isFinite(dt)) dt = 0;
    if (G) {
      if (MODE === 'guest') NET.guestTick(dt);
      else if (!PAUSED && (!UI.over || (MODE === 'host' && NET.pendFin))) {
        acc += dt * (MODE === 'demo' ? 1 : (G.speed || 1));
        let n = 0;
        while (acc >= 1 / 30 && n < 6) {
          step(1 / 30); n++; acc -= 1 / 30;
          for (let i = 0; i < G.players.length; i++) if (G.players[i].ai) AI.think(i);
        }
        if (n >= 6) acc = 0;
        if (MODE === 'host') NET.hostTick(dt);
        if (MODE === 'host' && NET.pendFin && gameDecided()) { NET.pendFin = false; UI.sendFin(); }
      } else if (MODE === 'host' && UI.over) NET.hostTick(dt);
      if (MODE === 'demo') {
        demoT -= dt;
        if (demoT <= 0) { demoT = 9; const us = G.ents.filter(e => e.k === 1 && UT[e.t].role !== 'wrk'); const t = us.length ? us[Math.floor(Math.random() * us.length)] : G.ents[Math.floor(Math.random() * G.ents.length)]; if (t) R.demoTarget = entCenter(t); }
        if (R.demoTarget) { const [ix, iy] = R.iso(R.demoTarget[0], R.demoTarget[1]); R.cam.x += (ix - R.cam.x) * dt * 0.25; R.cam.y += (iy - R.cam.y) * dt * 0.25; }
      }
      INPUT.tick(dt);
      FX.update(dt);
      R.frame(dt);
      hudT -= dt; if (hudT <= 0) { hudT = 0.25; UI.hud(); }
      if (MODE === 'sp' && !UI.over) { saveT -= dt; if (saveT <= 0) { saveT = 10; SAVE.save(); } }
    }
  };
  requestAnimationFrame(loop);
}
try { boot(); window.__booted = true; } catch (e) { showErr(e); }
try { const ln = document.getElementById('loadNote'); if (ln) ln.remove(); } catch (e) { }
