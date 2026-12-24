'use strict';
// ---- renderer: isometric terrain, objects, fog, minimap ----
const R = {
  cv: null, ctx: null, W: 0, H: 0, dpr: 1,
  cam: { x: 0, y: N * HH, z: 1.25 },
  pid: 0, terrain: null, mini: null, miniTer: null, fog: null, fogData: null,
  vis: new Uint8Array(N * N), seen: new Uint8Array(N * N), fogT: 0, markers: [], time: 0,

  init(cv, mini) {
    this.cv = cv; this.ctx = cv.getContext('2d');
    this.mini = mini; this.mctx = mini.getContext('2d');
    // real-time 3D view under this canvas when the phone supports it; the 2D look stays as a fallback and a choice
    let want3d = true; try { want3d = localStorage.getItem('imp-gfx') !== '2d'; } catch (e) { }
    this.use3d = !!(want3d && typeof R3 !== 'undefined' && R3.init());
    this.fog = document.createElement('canvas'); this.fog.width = N; this.fog.height = N;
    this.fctx = this.fog.getContext('2d'); this.fogData = this.fctx.createImageData(N, N);
    this.resize();
    try { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(cv); this.ro.observe(mini); } catch (e) { }
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    if (window.visualViewport) visualViewport.addEventListener('resize', () => this.resize());
  },
  resize() {
    let r = this.cv.getBoundingClientRect();
    if (!r.width || !r.height) r = { width: innerWidth, height: innerHeight };
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = r.width; this.H = r.height;
    this.cv.width = Math.round(r.width * this.dpr); this.cv.height = Math.round(r.height * this.dpr);
    const mr = this.mini.getBoundingClientRect();
    this.mini.width = Math.round(mr.width * this.dpr); this.mini.height = Math.round(mr.height * this.dpr);
    if (this.use3d && R3.ok) R3.resize(this.W, this.H, this.dpr);
  },
  iso(x, y) { return [(x - y) * HW, (x + y) * HH]; },
  toScreen(x, y) { const ix = (x - y) * HW, iy = (x + y) * HH; return [(ix - this.cam.x) * this.cam.z + this.W / 2, (iy - this.cam.y) * this.cam.z + this.H / 2]; },
  toWorld(sx, sy) {
    const ix = (sx - this.W / 2) / this.cam.z + this.cam.x, iy = (sy - this.H / 2) / this.cam.z + this.cam.y;
    return [(ix / HW + iy / HH) / 2, (iy / HH - ix / HW) / 2];
  },
  isoToWorld(ix, iy) { return [(ix / HW + iy / HH) / 2, (iy / HH - ix / HW) / 2]; },
  centerOn(x, y) { const [ix, iy] = this.iso(x, y); this.cam.x = ix; this.cam.y = iy; this.clampCam(); },
  clampCam() {
    const z = this.cam.z;
    this.cam.z = clamp(z, 0.55, 2.4);
    this.cam.x = clamp(this.cam.x, -N * HW - 3 * HW, N * HW + 3 * HW); // a little past the edge, so the edge row is not under the bars
    this.cam.y = clamp(this.cam.y, -4 * HH, N * 2 * HH + 4 * HH);
  },
  nearView(x, y) { const [sx, sy] = this.toScreen(x, y); return sx > -200 && sy > -200 && sx < this.W + 200 && sy < this.H + 200; },

  // ---------- terrain ----------
  buildTerrain() {
    // the map's size is set per game: fog buffers follow it
    if (this.vis.length !== N * N) { this.vis = new Uint8Array(N * N); this.seen = new Uint8Array(N * N); this.fog.width = this.fog.height = N; this.fogData = this.fctx.createImageData(N, N); }
    if (this.use3d && this.build3d()) return;
    if (this.terrain && this.terrain.is3d) this.terrain = null;
    // big canvases can fail on phones (no context, or an error): fall back to a smaller terrain
    for (const ts of this.tScale === 0.5 ? [0.5, 0.35] : [1, 0.5, 0.35]) {
      try { this.buildTerrainAt(ts); this.tScale = ts; return; }
      catch (e) { if (this.terrain) { this.terrain.width = this.terrain.height = 0; this.terrain = null; } if (ts === 0.35 && typeof showErr === 'function') showErr(e); }
    }
  },
  to2d(msg, free) {
    this.use3d = false; const c3 = document.getElementById('cv3'); if (c3) c3.style.display = 'none';
    // give the graphics memory back so the 2D pictures have room; the menu button can start 3D again
    if (free) { try { R3.ok = false; R3.world = null; R3.r.forceContextLoss(); R3.r.dispose(); } catch (e) { } try { if (c3) c3.remove(); } catch (e) { } }
    try { localStorage.setItem('imp-gfx', '2d'); } catch (e) { }
    this.terrain = null; this.buildTerrain();
    if (typeof UI !== 'undefined') { UI.toast(msg); if (UI.gfxLabel) UI.gfxLabel(); }
    this.diagNote = msg;
  },
  // the last frame is still on the 2D canvas: if the ground area is only the plain background colour, the
  // terrain picture failed to draw (phones can refuse big pictures): rebuild it smaller, and say so if nothing helps
  probe2d(dt) {
    this.p2T = (this.p2T || 0) - dt; this.p2Age = (this.p2Age || 0) + dt;
    if (this.p2T > 0 || this.p2Done || !G || !this.terrain || this.cam.z < 0.4) return;
    this.p2T = this.p2Age < 30 ? 1.5 : 8;
    try {
      // look only where the player can see now (no fog there), so only the ground or a unit can be under the point
      const c = this.ctx, w = this.cv.width, h = this.cv.height, k = w / this.W; let bg = 0, n = 0;
      for (let j = 1; j <= 5; j++) for (let i = 1; i <= 7; i++) {
        const sx = this.W * i / 8, sy = this.H * (j + 0.3) / 6.6, [tx, ty] = this.toWorld(sx, sy);
        const X = Math.floor(tx), Y = Math.floor(ty);
        if (X < 0 || Y < 0 || X >= N || Y >= N || this.vis[Y * N + X] !== 2) continue;
        const d = c.getImageData(Math.floor(sx * k), Math.floor(sy * k), 1, 1).data; n++;
        if (Math.abs(d[0] - 0x16) < 5 && Math.abs(d[1] - 0x20) < 5 && Math.abs(d[2] - 0x0f) < 5) bg++;
      }
      this.p2Last = bg + '/' + n;
      this.p2Flat = (n >= 4 && bg >= n * 0.5) ? (this.p2Flat || 0) + 1 : 0;
      if (this.p2Flat < 3) return;
      this.p2Flat = 0;
      const ts = this.tScale || 1;
      if (ts > 0.35) {
        if (typeof SPR !== 'undefined') { for (const v of SPR.values()) v.c.width = v.c.height = 0; SPR.clear(); if (typeof SPR_PX !== 'undefined') SPR_PX = 0; }
        this.tScale = ts > 0.5 ? 0.5 : 0.35; this.terrain = null;
        for (const t of this.tScale === 0.5 ? [0.5, 0.35] : [0.35]) { try { this.buildTerrainAt(t); this.tScale = t; break; } catch (e) { } }
        this.diagNote = 'მიწის სურათი პატარა ზომით გადავხატე (' + this.tScale + ')';
      } else { this.p2Done = true; this.diagNote = 'მიწის სურათი ვერ ჩანს'; if (typeof UI !== 'undefined' && UI.diag) UI.diag(true); }
    } catch (e) { this.p2Done = true; this.p2Last = 'err ' + (e.message || e); }
  },
  build3d() {
    try {
      R3.build();
      this.terrain = { is3d: true }; this.tW = N * 2 * HW; this.tH = N * 2 * HH; this.tScale = 1; this.water = null;
      this.miniTer = R3.miniTerrain();
      this.seen.fill(0); this.fogT = 0;
      return true;
    } catch (e) { if (typeof showErr === 'function') showErr(e); this.use3d = false; const c3 = document.getElementById('cv3'); if (c3) c3.style.display = 'none'; return false; }
  },
  buildTerrainAt(ts) {
    const W = N * 2 * HW, H = N * 2 * HH, ox = N * HW;
    const rnd = mulberry32(G.seed ^ 0x5bd1);
    // free the old big canvases first: phones cap total canvas memory and then draw nothing
    if (this.terrain) { this.terrain.width = this.terrain.height = 0; this.terrain = null; }
    if (this.miniTer) { this.miniTer.width = this.miniTer.height = 0; this.miniTer = null; }
    const base = document.createElement('canvas'); base.width = W / 2; base.height = H / 2;
    const b = base.getContext('2d'); if (!b) throw new Error('terrain base canvas'); b.scale(0.5, 0.5);
    const col = (t, r) => {
      switch (t) {
        case 0: return `hsl(${84 + r * 12},${30 + r * 8}%,${33 + r * 6}%)`;
        case 1: return `hsl(${96 + r * 10},${32 + r * 6}%,${28 + r * 5}%)`;
        case 2: return `hsl(${34 + r * 6},${32 + r * 8}%,${40 + r * 6}%)`;
        case 3: return `hsl(${44 + r * 4},${42 + r * 8}%,${64 + r * 6}%)`;
        default: return `hsl(${200 + r * 6},${48 + r * 6}%,${33 + r * 5}%)`;
      }
    };
    const diamond = (ctx, x, y, f, grow) => {
      const cx = (x - y) * HW + ox, cy = (x + y + 1) * HH, g = grow || 0;
      ctx.beginPath(); ctx.moveTo(cx, cy - HH - g); ctx.lineTo(cx + HW + g * 2, cy); ctx.lineTo(cx, cy + HH + g); ctx.lineTo(cx - HW - g * 2, cy); ctx.closePath();
      ctx.fillStyle = f; ctx.fill();
    };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const t = G.ter[y * N + x]; diamond(b, x, y, col(t >= 4 ? 3 : t, rnd()), 1); }
    const c = document.createElement('canvas'); c.width = Math.round(W * ts); c.height = Math.round(H * ts);
    const g = c.getContext('2d');
    if (!g) { c.width = c.height = 0; base.width = base.height = 0; throw new Error('terrain canvas ' + c.width + 'x' + c.height); }
    g.scale(ts, ts);
    // dark surround
    g.fillStyle = '#16200f'; g.fillRect(0, 0, W, H);
    g.save();
    g.beginPath(); g.moveTo(ox, 0); g.lineTo(W, H / 2); g.lineTo(ox, H); g.lineTo(0, H / 2); g.closePath(); g.clip();
    g.filter = 'blur(9px)'; g.drawImage(base, 0, 0, W, H); g.filter = 'none';
    // water on top, softly
    const wat = document.createElement('canvas'); wat.width = W / 2; wat.height = H / 2; const w = wat.getContext('2d'); if (!w) throw new Error('water canvas'); w.scale(0.5, 0.5);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const tt = G.ter[y * N + x]; if (tt === 4) diamond(w, x, y, col(4, rnd()), 2); else if (tt === 5) diamond(w, x, y, `hsla(${190 + rnd() * 8},40%,${52 + rnd() * 6}%,0.75)`, 1); }
    g.filter = 'blur(3px)'; g.drawImage(wat, 0, 0, W, H); g.filter = 'none';
    base.width = base.height = 0; wat.width = wat.height = 0;
    // detail textures (fractal noise) blended over the colour fields
    const tex = (size, fn, seed) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = size;
      const x = cv.getContext('2d'), d = x.createImageData(size, size), rr = mulberry32(seed);
      const oct = [8, 16, 32, 64].map(n => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rr(); return { n, a }; });
      for (let y = 0; y < size; y++) for (let xx = 0; xx < size; xx++) {
        let v = 0, amp = 0.5;
        for (const o of oct) {
          const fx = xx / size * o.n, fy = y / size * o.n, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
          const g = (i, j) => o.a[((j + o.n) % o.n) * o.n + ((i + o.n) % o.n)];
          const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
          v += ((g(ix, iy) * (1 - sx) + g(ix + 1, iy) * sx) * (1 - sy) + (g(ix, iy + 1) * (1 - sx) + g(ix + 1, iy + 1) * sx) * sy) * amp; amp *= 0.5;
        }
        const [cr, cg, cb] = fn(v / 0.94, rr());
        const i = (y * size + xx) * 4; d.data[i] = cr; d.data[i + 1] = cg; d.data[i + 2] = cb; d.data[i + 3] = 255;
      }
      x.putImageData(d, 0, 0); return cv;
    };
    const grassT = tex(256, (v, n) => { const k = 110 + v * 120 + (n - 0.5) * 50; return [k, k, k]; }, G.seed ^ 77);
    const waterT = tex(256, (v, n) => { const k = 100 + v * 130 + (n - 0.5) * 10; return [k, k, k]; }, G.seed ^ 91);
    const big = tex(256, (v) => { const k = 150 + v * 105; return [k, k, k]; }, G.seed ^ 33);
    g.save(); g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.42; g.fillStyle = g.createPattern(grassT, 'repeat'); g.fillRect(0, 0, W, H); g.restore();
    g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.35; const bp = g.createPattern(big, 'repeat'); if (bp.setTransform) bp.setTransform(new DOMMatrix([6, 0, 0, 3, 0, 0])); g.fillStyle = bp; g.fillRect(0, 0, W, H); g.restore();
    // water texture only inside the lakes
    g.save(); g.beginPath();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (G.ter[y * N + x] === 4) { const cx = (x - y) * HW + ox, cy = (x + y + 1) * HH; g.moveTo(cx, cy - HH - 1); g.lineTo(cx + HW + 2, cy); g.lineTo(cx, cy + HH + 1); g.lineTo(cx - HW - 2, cy); g.closePath(); }
    g.clip(); g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.5; const wp = g.createPattern(waterT, 'repeat'); if (wp.setTransform) wp.setTransform(new DOMMatrix([3, 0, 0, 1.2, 0, 0])); g.fillStyle = wp; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    const wg = g.createLinearGradient(0, 0, 0, H); wg.addColorStop(0, 'rgba(120,190,230,0.18)'); wg.addColorStop(1, 'rgba(10,40,80,0.18)'); g.fillStyle = wg; g.fillRect(0, 0, W, H);
    g.restore();
    this.water = []; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (G.ter[y * N + x] === 4) this.water.push([x + 0.5, y + 0.5, Math.random() * 6.28]);
    // texture
    const terAt = (px, py) => { const ix = px - ox, iy = py; const [x, y] = this.isoToWorld(ix, iy); const tx = Math.floor(x), ty = Math.floor(y); if (tx < 0 || ty < 0 || tx >= N || ty >= N) return -1; return G.ter[ty * N + tx]; };
    // soft light and shade patches
    for (let i = 0; i < 700; i++) {
      const px = rnd() * W, py = rnd() * H, t = terAt(px, py);
      if (t < 0 || t > 1) continue;
      const rad = 20 + rnd() * 70, dark = rnd() < 0.5;
      const gg = g.createRadialGradient(px, py, 0, px, py, rad);
      gg.addColorStop(0, dark ? 'rgba(20,45,10,0.16)' : 'rgba(200,220,120,0.10)'); gg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gg; g.save(); g.translate(px, py); g.scale(1, 0.5); g.translate(-px, -py); g.beginPath(); g.arc(px, py, rad, 0, Math.PI * 2); g.fill(); g.restore();
    }
    // grass tufts and pebbles
    for (let i = 0; i < 9000; i++) {
      const px = rnd() * W, py = rnd() * H, t = terAt(px, py);
      if (t < 0) continue;
      if (t <= 1) {
        const base = t === 1 ? [60, 110, 35] : [95, 140, 50];
        for (let k = 0; k < 5; k++) { const dx = (k - 2) * 1.2, hh = 3 + rnd() * 4; g.strokeStyle = `rgba(${base[0] + rnd() * 40},${base[1] + rnd() * 40},${base[2]},0.6)`; g.lineWidth = 0.9; g.beginPath(); g.moveTo(px + dx, py); g.quadraticCurveTo(px + dx * 1.5, py - hh * 0.6, px + dx * 2 + (rnd() - 0.5) * 2, py - hh); g.stroke(); }
      } else if (t === 2 || t === 3) { g.fillStyle = 'rgba(110,100,85,0.6)'; g.beginPath(); g.ellipse(px, py, 1.6 + rnd() * 1.5, 1 + rnd(), 0, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(px - 0.8, py - 0.8, 1, 0.8); }
    }
    for (let i = 0; i < 90000; i++) {
      const px = rnd() * W, py = rnd() * H, t = terAt(px, py);
      if (t < 0) continue;
      if (t <= 1) {
        const l = rnd();
        g.strokeStyle = l > 0.5 ? `rgba(170,200,90,${0.18 + rnd() * 0.2})` : `rgba(20,50,10,${0.15 + rnd() * 0.2})`;
        g.lineWidth = 1; g.beginPath(); g.moveTo(px, py); g.lineTo(px + (rnd() - 0.5) * 2, py - 2 - rnd() * 3); g.stroke();
        if (rnd() < 0.004) { g.fillStyle = ['#f2e86a', '#ffffff', '#e86ab0', '#9ad0ff'][Math.floor(rnd() * 4)]; g.fillRect(px, py, 2, 2); }
      } else if (t === 2) { g.fillStyle = `rgba(${rnd() > 0.5 ? '90,65,40' : '170,140,100'},0.35)`; g.fillRect(px, py, 1.6, 1.2); }
      else if (t === 3) { g.fillStyle = `rgba(${rnd() > 0.5 ? '150,125,80' : '250,240,200'},0.35)`; g.fillRect(px, py, 1.2, 1.2); }
      else if (t === 4 && rnd() < 0.25) { g.strokeStyle = `rgba(200,230,255,${0.12 + rnd() * 0.15})`; g.lineWidth = 1; g.beginPath(); g.moveTo(px, py); g.lineTo(px + 6 + rnd() * 8, py); g.stroke(); }
    }
    // shore foam
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (G.ter[y * N + x] !== 4) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N || G.ter[ny * N + nx] === 4) continue;
        const cx = (x - y) * HW + ox, cy = (x + y + 1) * HH;
        const ex = cx + (dx - dy) * HW * 0.5, ey = cy + (dx + dy) * HH * 0.5;
        g.strokeStyle = 'rgba(235,245,255,0.35)'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(ex - (dx + dy) * HW * 0.45, ey + (dx - dy) * HH * 0.45 * -1); g.lineTo(ex + (dx + dy) * HW * 0.45, ey - (dx - dy) * HH * 0.45 * -1); g.stroke();
      }
    }
    // subtle lighting gradient
    const lg = g.createLinearGradient(0, 0, W, H); lg.addColorStop(0, 'rgba(255,240,200,0.06)'); lg.addColorStop(1, 'rgba(0,10,30,0.1)');
    g.fillStyle = lg; g.fillRect(0, 0, W, H);
    g.restore();
    // edge
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(ox, 0); g.lineTo(W, H / 2); g.lineTo(ox, H); g.lineTo(0, H / 2); g.closePath(); g.stroke();
    // check the canvas really holds pixels (a failed allocation draws nothing)
    const probe = g.getImageData(Math.round(c.width / 2), Math.round(c.height / 2), 1, 1).data;
    if (probe[3] === 0) { c.width = c.height = 0; throw new Error('terrain canvas is empty'); }
    this.terrain = c; this.tW = W; this.tH = H;
    // minimap terrain
    const m = document.createElement('canvas'); m.width = N * 2; m.height = N;
    const mc = m.getContext('2d');
    mc.drawImage(c, 0, 0, N * 2, N);
    this.miniTer = m;
    this.seen.fill(0); this.fogT = 0;
  },

  // ---------- fog of war ----------
  updateFog() {
    const v = this.vis; this.dl = G ? daylight(G.t) : 1;
    if (this.pid < 0) { v.fill(2); this.seen.fill(1); return; }
    v.fill(0);
    for (const e of G.ents) {
      if (!allied(e.o, this.pid)) continue; // allies share what they see
      // at night troops see less; towers, forts and town centres light their torches and see further
      const dl = this.dl == null ? 1 : this.dl, lit = e.k === 2 && (e.t === 'tower' || e.t === 'tc' || e.t === 'fort');
      const sight = e.k === 1 ? UT[e.t].sight * (0.6 + 0.4 * dl) : BT[e.t].sight + (lit ? 2 * (1 - dl) : 0);
      const [cx, cy] = entCenter(e);
      const r = sight + (e.k === 2 ? e.s / 2 : 0), r2 = r * r;
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(N - 1, cy + r); y++)
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(N - 1, cx + r); x++) {
          const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
          if (dx * dx + dy * dy <= r2) { v[y * N + x] = 2; this.seen[y * N + x] = 1; }
        }
    }
    const d = this.fogData.data;
    for (let i = 0; i < N * N; i++) {
      const a = v[i] ? 0 : this.seen[i] ? 120 : 245;
      d[i * 4] = 10; d[i * 4 + 1] = 14; d[i * 4 + 2] = 8; d[i * 4 + 3] = a;
    }
    this.fctx.putImageData(this.fogData, 0, 0);
  },
  visible(x, y) { if (this.pid < 0) return true; const tx = Math.floor(x), ty = Math.floor(y); return tx >= 0 && ty >= 0 && tx < N && ty < N && this.vis[ty * N + tx] > 0; },
  seenAt(x, y) { if (this.pid < 0) return true; const tx = Math.floor(x), ty = Math.floor(y); return tx >= 0 && ty >= 0 && tx < N && ty < N && this.seen[ty * N + tx] > 0; },
  entVisible(e) {
    if (this.pid < 0 || allied(e.o, this.pid)) return true;
    if (e.k === 1 && UT[e.t] && UT[e.t].role === 'spy' && !(e.rev || spyNear(e))) return false; // a spy shows only near our towers, forts and town centres
    if (e.k === 2) { for (let y = e.y; y < e.y + e.s; y++) for (let x = e.x; x < e.x + e.s; x++) if (this.seenAt(x, y)) return true; return false; }
    return this.visible(e.x, e.y);
  },

  // ---------- walls and gates ----------
  // who stands on each tile (rebuilt every frame from the entity list): a wall piece joins the neighbouring pieces of the
  // same owner, and a piece someone stands just behind (where it hides them from the camera) is drawn see-through
  wallScan() {
    const n = N * N;
    if (!this.wm || this.wm.length !== n) { this.wm = new Array(n).fill(null); this.wmL = []; this.ug = new Uint8Array(n); this.ugL = []; }
    for (const i of this.wmL) this.wm[i] = null; this.wmL.length = 0;
    for (const i of this.ugL) this.ug[i] = 0; this.ugL.length = 0;
    let any = false;
    for (const e of G.ents) if (e.k === 2 && (e.t === 'wall' || e.t === 'gate') && e.x >= 0 && e.y >= 0 && e.x < N && e.y < N) { const i = e.y * N + e.x; this.wm[i] = e; this.wmL.push(i); any = true; }
    this.wmAny = any;
    if (any) for (const e of G.ents) {
      if (e.k !== 1) continue; const d = UT[e.t]; if (!d || d.air || d.naval || !this.entVisible(e)) continue;
      const tx = Math.floor(e.x), ty = Math.floor(e.y); if (tx < 0 || ty < 0 || tx >= N || ty >= N) continue;
      const i = ty * N + tx; if (!this.ug[i]) { this.ug[i] = 1; this.ugL.push(i); }
    }
  },
  wallAt(x, y, o) { if (!this.wm || x < 0 || y < 0 || x >= N || y >= N) return null; const e = this.wm[y * N + x]; return e && e.o === o ? e : null; },
  // neighbours joined: 1 east (+x), 2 west, 4 south (+y), 8 north
  wallMask(e) { const o = e.o; return (this.wallAt(e.x + 1, e.y, o) ? 1 : 0) | (this.wallAt(e.x - 1, e.y, o) ? 2 : 0) | (this.wallAt(e.x, e.y + 1, o) ? 4 : 0) | (this.wallAt(e.x, e.y - 1, o) ? 8 : 0); },
  // the camera looks from +x+y: someone on the tiles just behind a piece is hidden by it
  wallHides(e) {
    const U = this.ug; if (!U) return false;
    const t = (i, j) => i >= 0 && j >= 0 && i < N && j < N && U[j * N + i] === 1;
    const x = e.x, y = e.y; return t(x - 1, y) || t(x, y - 1) || t(x - 1, y - 1);
  },
  // a gate piece is see-through for someone hidden just behind it, but not for someone in its own way through while it stands open
  gateHides(e, gi, k) {
    const U = this.ug; if (!U) return false;
    const t = (i, j) => i >= 0 && j >= 0 && i < N && j < N && U[j * N + i] === 1, x = e.x, y = e.y;
    return (gi.ax ? t(x - 1, y) : t(x, y - 1)) || t(x - 1, y - 1) || (k < 0.5 && (gi.ax ? t(x, y - 1) : t(x - 1, y)));
  },
  // a gate piece: which way its wall runs, and whether it is the first or last piece of the gate (those carry the towers)
  gateInfo(e) {
    const at = (dx, dy) => this.wallAt(e.x + dx, e.y + dy, e.o), gt = (dx, dy) => { const g = at(dx, dy); return !!g && g.t === 'gate'; };
    const ax = gt(1, 0) || gt(-1, 0) || (!(gt(0, 1) || gt(0, -1)) && (!!at(1, 0) || !!at(-1, 0) || !(at(0, 1) || at(0, -1))));
    return { ax, endA: ax ? !gt(-1, 0) : !gt(0, -1), endB: ax ? !gt(1, 0) : !gt(0, 1) };
  },
  // how far the gate's two leaves stand open (0 shut, 1 open): they open while the owner's or an ally's people or machines
  // come near and close after them; a locked gate stays shut, but never on someone standing in the gateway
  gateK(e) {
    const m = this.gk || (this.gk = new Map()); let s = m.get(e.id);
    if (!s) { if (m.size > 400) m.clear(); s = { k: 0, t: -1 }; m.set(e.id, s); }
    if (s.t === this.time) return s.k;
    s.t = this.time;
    const cx = e.x + 0.5, cy = e.y + 0.5, locked = !!(e.lk || e.lkN);
    let near = 0;
    if (e.done && e.hp > 0) for (const u of G.ents) {
      if (u.k !== 1) continue; const d = UT[u.t]; if (!d || d.air || d.naval) continue;
      const dx = Math.abs(u.x - cx), dy = Math.abs(u.y - cy);
      if (dx > 2.6 || dy > 2.6) continue;
      if (dx < 0.75 && dy < 0.75) { near = 2; break; } // in the gateway itself
      if (locked || (u.o !== e.o && !allied(u.o, e.o))) continue;
      near = Math.max(near, dx < 1.4 && dy < 1.4 ? 2 : 1);
    }
    const dt = Math.min(Number.isFinite(this.dt) ? this.dt : 0.016, 0.1);
    s.k = clamp(s.k + (near ? (near === 2 ? 6 : 3) : -1.8) * dt, 0, 1);
    return s.k;
  },

  // ---------- frame ----------
  frame(dt) {
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    this.dt = dt;
    if (!Number.isFinite(this.time)) this.time = 0;
    if (!G || !this.terrain) return;
    this.sizeT = (this.sizeT || 0) - dt;
    if (this.sizeT <= 0 || !this.W || !this.H) {
      this.sizeT = 0.5;
      const rr = this.cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
      if (Math.abs(rr.width - this.W) > 0.5 || Math.abs(rr.height - this.H) > 0.5 || d !== this.dpr || this.cv.width !== Math.round(rr.width * d)) this.resize();
      if (!this.W || !this.H) return;
    }
    this.time += dt;
    this.wallScan();
    this.fogT -= dt; if (this.fogT <= 0) { this.fogT = 0.25; this.updateFog(); }
    const c = this.ctx, z = this.cam.z, dpr = this.dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.use3d && R3.lost && performance.now() - R3.lostAt > 3000) { this.use3d = false; const c3 = document.getElementById('cv3'); if (c3) c3.style.display = 'none'; this.terrain = null; this.buildTerrain(); if (typeof UI !== 'undefined') UI.toast('3D დროებით გაითიშა, თამაში 2D-ში გრძელდება'); }
    if (this.use3d && R3.blank) { this.to2d('3D ამ ტელეფონზე სურათს ვერ ხატავს, ჩავრთე 2D', true); }
    if (this.use3d && R3.lost) { c.fillStyle = '#16200f'; c.fillRect(0, 0, this.W, this.H); }
    else if (this.use3d) { c.clearRect(0, 0, this.W, this.H); try { R3.frame(dt); } catch (e) { this.use3d = false; const c3 = document.getElementById('cv3'); if (c3) c3.style.display = 'none'; this.terrain = null; this.buildTerrain(); throw e; } }
    else { this.probe2d(dt); c.fillStyle = '#16200f'; c.fillRect(0, 0, this.W, this.H); }
    c.setTransform(dpr * z, 0, 0, dpr * z, dpr * (this.W / 2 - this.cam.x * z), dpr * (this.H / 2 - this.cam.y * z));
    c.imageSmoothingEnabled = true;
    // terrain (only the visible part)
    const vx0 = this.cam.x - this.W / 2 / z, vy0 = this.cam.y - this.H / 2 / z, vw = this.W / z, vh = this.H / z;
    const ox = N * HW;
    const sx = clamp(vx0 + ox, 0, this.tW), sy = clamp(vy0, 0, this.tH), ts = this.tScale || 1;
    const sw = clamp(vx0 + ox + vw, 0, this.tW) - sx, sh = clamp(vy0 + vh, 0, this.tH) - sy;
    if (sw > 0 && sh > 0 && !this.use3d) {
      c.drawImage(this.terrain, sx * ts, sy * ts, sw * ts, sh * ts, sx - ox, sy, sw, sh);
      // the season's look, blended slowly into the next: snow over the ground, an autumn glow, a fresh spring green
      const lk = this.look = seasonLook(G.t);
      if (lk.snow > 0.01) { c.fillStyle = 'rgba(235,242,255,' + (0.52 * lk.snow).toFixed(3) + ')'; c.fillRect(sx - ox, sy, sw, sh); }
      if (lk.gold > 0.01) { c.fillStyle = 'rgba(210,140,40,' + (0.11 * lk.gold).toFixed(3) + ')'; c.fillRect(sx - ox, sy, sw, sh); }
      if (lk.fresh > 0.01) { c.fillStyle = 'rgba(120,210,90,' + (0.05 * lk.fresh).toFixed(3) + ')'; c.fillRect(sx - ox, sy, sw, sh); }
      // the ice: one soft picture over the river, grown from the banks out and melted back to them (iceField in sim.js)
      const IF = iceField(G.t);
      if (IF) {
        if (!this.iceCv || this.iceVer !== IF.ver || this.iceF !== IF) {
          const cv = this.iceCv || (this.iceCv = document.createElement('canvas'));
          if (cv.width !== IF.w || cv.height !== IF.h) { cv.width = IF.w; cv.height = IF.h; }
          const x = cv.getContext('2d'), im = x.createImageData(IF.w, IF.h), D = im.data;
          for (let k = 0; k < IF.a2.length; k++) { const a = IF.a2[k]; if (!a) continue; const o = k * 4, sh = ((k * 2654435761) >>> 28) - 8; D[o] = 222 + sh; D[o + 1] = 238 + sh; D[o + 2] = 250; D[o + 3] = Math.round(a * 0.9); }
          x.putImageData(im, 0, 0); this.iceVer = IF.ver; this.iceF = IF;
        }
        c.save(); c.transform(HW / IF.R, HH / IF.R, -HW / IF.R, HH / IF.R, 0, 0); c.imageSmoothingEnabled = true;
        c.drawImage(this.iceCv, IF.x0, IF.y0, IF.w, IF.h); c.restore();
      }
    }
    const inView = (ix, iy, m) => ix > vx0 - m && ix < vx0 + vw + m && iy > vy0 - m && iy < vy0 + vh + m * 1.6;

    // ground layer: farms, rubble, corpses, selection rings, rally lines, markers
    const list = [];
    for (const e of G.ents) {
      const [cx, cy] = entCenter(e); const [ix, iy] = this.iso(cx, cy);
      if (!inView(ix, iy, 140)) continue;
      if (!this.entVisible(e)) continue;
      if (e.tiles) { if (!this.use3d) this.drawBridge(c, e); continue; }
      if (e.t === 'farm' && e.plots && e.done) {
        const ep = G.players[e.o] ? G.players[e.o].e : 0;
        e.crops = e.crops || [];
        const pz = plotSize(e), busy = new Set();
        for (const w of G.ents) if (w.k === 1 && w.o === e.o && (w.fid === e.id || w.act === 'farm')) { const i = w.fid === e.id && w.plot != null ? w.plot : inPlot(e, w.x, w.y); if (i >= 0) busy.add(i); }
        for (let i = 0; i < e.plots.length; i++) {
          const [px, py] = e.plots[i];
          if (typeof MODE !== 'undefined' && MODE === 'guest') { const on = G.ents.some(w => w.k === 1 && w.act === 'farm' && w.anim === 3 && inPlot(e, w.x, w.y) === i); e.crops[i] = clamp((e.crops[i] || 0) + (on ? 0.03 : -0.004) * this.dt, 0, 1); }
          const cr = e.crops[i] || 0, sp = plotSprite(cr < 0.2 ? 0 : cr < 0.6 ? 1 : 2, ep);
          if (!this.use3d) for (let j = 0; j < pz; j++) for (let k = 0; k < pz; k++) {
            const [qx, qy] = this.iso(px + k + 0.5, py + j + 0.5); c.drawImage(sp.c, qx - sp.ax, qy - sp.ay, sp.w, sp.h);
            const lk = this.look;
            if (lk && (lk.snow > 0.02 || lk.gold > 0.02)) { c.fillStyle = lk.snow > lk.gold ? 'rgba(240,246,255,' + (0.55 * lk.snow).toFixed(3) + ')' : 'rgba(220,170,60,' + (0.22 * lk.gold).toFixed(3) + ')'; c.beginPath(); c.moveTo(qx - HW, qy); c.lineTo(qx, qy + HH); c.lineTo(qx + HW, qy); c.lineTo(qx, qy - HH); c.fill(); }
          }
          if (e.o === this.pid && !busy.has(i)) { // free field: numbered marker
            const [qx, qy] = this.iso(px + pz / 2, py + pz / 2);
            P(c, [[qx - HW * pz * 0.9, qy], [qx, qy + HH * pz * 0.9], [qx + HW * pz * 0.9, qy], [qx, qy - HH * pz * 0.9]], null, 'rgba(255,240,170,0.75)', 1.4);
            c.fillStyle = 'rgba(20,16,8,0.7)'; c.beginPath(); c.arc(qx, qy, 8, 0, Math.PI * 2); c.fill();
            c.fillStyle = '#ffe9a0'; c.font = 'bold 11px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(i + 1), qx, qy + 0.5);
          }
        }
      }
      // a gate is drawn in two layers: its back half (left jamb, left leaf) under whoever walks through, the arch over them
      if (e.t === 'gate' && !this.use3d) { list.push({ d: cx + cy - 0.6, e, ix, iy, gp: 1 }); list.push({ d: cx + cy + 0.25, e, ix, iy, gp: 2 }); }
      else list.push({ d: cx + cy, e, ix, iy });
    }
    for (const p of FX.list) if (p.k === 'rubble' || p.k === 'corpse') { const [ix, iy] = this.iso(p.x, p.y); if (inView(ix, iy, 60)) this.drawFx(c, p, ix, iy); }
    this.drawSelection(c);
    try { this.drawHealMarks(c); } catch (e) { }
    if (!this.use3d) for (const r of G.res) {
      if (r.a <= 0) continue;
      const [ix, iy] = this.iso(r.x + 0.5, r.y + 0.5);
      if (!inView(ix, iy, 80)) continue;
      if (!this.seenAt(r.x, r.y)) continue;
      list.push({ d: r.x + r.y + 1, r, ix, iy });
    }
    if (!this.use3d) for (const p of G.proj) {
      const t = Math.min(1, p.t / p.dur), x = p.sx + (p.tx - p.sx) * t, y = p.sy + (p.ty - p.sy) * t;
      const [ix, iy] = this.iso(x, y); if (!inView(ix, iy, 60)) continue;
      list.push({ d: x + y + 0.6, p, ix, iy, t });
    }
    for (const p of FX.list) {
      if (p.k === 'rubble' || p.k === 'corpse') continue;
      const [ix, iy] = this.iso(p.x, p.y); if (!inView(ix, iy, 60)) continue;
      list.push({ d: p.x + p.y + 0.8, fx: p, ix, iy });
    }
    if (!this.use3d) for (const a of G.ani || []) { if (a.st === 'gone' || !this.visible(a.x, a.y)) continue; const [ix, iy] = this.iso(a.x, a.y); if (inView(ix, iy, 40)) list.push({ d: a.x + a.y, a, ix, iy }); }
    list.sort((a, b) => a.d - b.d);
    for (const o of list) {
      if (o.a) { this.drawAnimal(c, o.a, o.ix, o.iy); continue; }
      if (this.use3d && (o.r || o.p)) continue; // drawn by the 3D view
      if (o.e) this.drawEnt(c, o.e, o.ix, o.iy, this.use3d, o.gp); // in 3D only the sounds, sparks, smoke and badges
      else if (o.r) this.drawRes(c, o.r, o.ix, o.iy);
      else if (o.p) this.drawProj(c, o.p, o.ix, o.iy, o.t);
      else this.drawFx(c, o.fx, o.ix, o.iy);
    }
    // water sparkle
    if (this.water) for (const w of this.water) {
      const [ix, iy] = this.iso(w[0], w[1]); if (!inView(ix, iy, 40)) continue;
      const a = Math.sin(this.time * 1.7 + w[2]) * 0.5 + 0.5;
      if (a < 0.55) continue;
      const off = Math.sin(this.time * 0.6 + w[2] * 3) * 8;
      c.strokeStyle = `rgba(230,245,255,${(a - 0.55) * 1.2})`; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(ix - 7 + off, iy + Math.cos(w[2]) * 5); c.lineTo(ix + 3 + off, iy + Math.cos(w[2]) * 5); c.stroke();
    }
    // night: the land darkens and the towns' torches glow (drawn over the 3D view too, so it costs almost nothing)
    const dl = G ? daylight(G.t) : 1;
    if (dl < 0.999) {
      const k = 1 - dl;
      c.fillStyle = `rgba(10,16,48,${(0.36 * k).toFixed(3)})`; c.fillRect(vx0 - 40, vy0 - 40, vw + 80, vh + 80);
      c.save(); c.globalCompositeOperation = 'lighter';
      for (const e of G.ents) {
        if (e.k !== 2 || !e.done || e.hp <= 0 || !(e.t === 'tc' || e.t === 'tower' || e.t === 'fort' || e.t === 'house' || e.t === 'bar' || e.t === 'gate')) continue;
        const [cx, cy] = entCenter(e); if (!this.seenAt(cx, cy)) continue;
        const [ix, iy] = this.iso(cx, cy); if (!inView(ix, iy, 160)) continue;
        const big = e.t === 'tower' || e.t === 'fort' || e.t === 'tc', rr = (big ? 120 : 60) * (0.7 + 0.3 * Math.sin(this.time * 3 + e.id));
        const g = c.createRadialGradient(ix, iy - 10, 4, ix, iy - 10, rr);
        g.addColorStop(0, `rgba(255,170,70,${(0.34 * k).toFixed(3)})`); g.addColorStop(1, 'rgba(255,140,40,0)');
        c.fillStyle = g; c.beginPath(); c.ellipse(ix, iy - 10, rr, rr * 0.6, 0, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }
    // fog
    if (this.pid >= 0) {
      c.save();
      c.transform(HW, HH, -HW, HH, 0, 0);
      c.imageSmoothingEnabled = true;
      c.drawImage(this.fog, 0, 0, N, N);
      c.restore();
    }
    // health bars on top
    for (const o of list) if (o.e && o.gp !== 1) this.drawBars(c, o.e, o.ix, o.iy);
    // placement ghost
    if (UI.place) this.drawGhost(c);
    // markers
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const m = this.markers[i]; m.t += dt; if (m.t > 0.7) { this.markers.splice(i, 1); continue; }
      const [ix, iy] = this.iso(m.x, m.y), k = 1 - m.t / 0.7;
      c.strokeStyle = m.col; c.globalAlpha = k; c.lineWidth = 2 / z;
      c.beginPath(); c.ellipse(ix, iy, 14 * (1.4 - k * 0.6), 7 * (1.4 - k * 0.6), 0, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1;
    }
    // drag box (screen space)
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // soft vignette and warm light from the upper left
    if (!this.vig || this.vig.w !== this.W || this.vig.h !== this.H) {
      const vg = c.createRadialGradient(this.W * 0.45, this.H * 0.42, Math.min(this.W, this.H) * 0.35, this.W * 0.5, this.H * 0.5, Math.max(this.W, this.H) * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(5,8,2,0.38)');
      const wl = c.createLinearGradient(0, 0, this.W, this.H); wl.addColorStop(0, 'rgba(255,220,150,0.07)'); wl.addColorStop(0.5, 'rgba(255,220,150,0)'); wl.addColorStop(1, 'rgba(20,40,90,0.07)');
      this.vig = { w: this.W, h: this.H, vg, wl };
    }
    c.fillStyle = this.vig.wl; c.fillRect(0, 0, this.W, this.H);
    c.fillStyle = this.vig.vg; c.fillRect(0, 0, this.W, this.H);
    if (INPUT.box) {
      const b = INPUT.box;
      c.strokeStyle = '#f5f0c8'; c.lineWidth = 1.5; c.setLineDash([6, 4]);
      c.strokeRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      c.fillStyle = 'rgba(245,240,200,0.08)'; c.fillRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      c.setLineDash([]);
    }
    // red marker at the screen edge for attacks happening off camera
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const a of G.alerts || []) {
      if (a.o !== this.pid || G.t - a.last > 3) continue;
      const [sx, sy] = this.toScreen(a.x, a.y);
      const pulse = 0.55 + 0.45 * Math.sin(this.time * 10);
      if (sx >= 0 && sy >= 0 && sx <= this.W && sy <= this.H) { c.strokeStyle = `rgba(255,40,30,${pulse})`; c.lineWidth = 2.5; c.beginPath(); c.ellipse(sx, sy, 34, 17, 0, 0, Math.PI * 2); c.stroke(); continue; }
      const cx = this.W / 2, cy = this.H / 2, dx = sx - cx, dy = sy - cy;
      const f = Math.min((this.W / 2 - 22) / Math.abs(dx || 1e-6), (this.H / 2 - 22) / Math.abs(dy || 1e-6));
      const ex = cx + dx * f, ey = cy + dy * f, ang = Math.atan2(dy, dx);
      c.translate(ex, ey); c.rotate(ang);
      c.fillStyle = `rgba(230,30,20,${pulse})`; c.beginPath(); c.moveTo(14, 0); c.lineTo(-8, -10); c.lineTo(-4, 0); c.lineTo(-8, 10); c.closePath(); c.fill();
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
    c.restore();
    this.miniT = (this.miniT || 0) - dt;
    if (this.miniT <= 0) { this.miniT = 0.2; this.drawMini(); }
  },

  drawBridge(c, e) {
    const ep = G.players[e.o] ? G.players[e.o].e : 0, n = e.tiles.length, built = e.done ? n : Math.floor(n * (e.prog || 0) + 0.5);
    const deck = ep >= 4 ? '#8c939a' : ep >= 2 ? '#a49a88' : '#9a7442', rail = ep >= 4 ? '#5a6168' : ep >= 2 ? '#7d7466' : '#6b4a2b', along = e.t === 'bridge';
    for (let i = 0; i < n; i++) {
      const [x, y] = e.tiles[i], [cx, cy] = this.iso(x + 0.5, y + 0.5), z = 5;
      if (i >= built) { c.globalAlpha = 0.35; P(c, [[cx - HW * 0.5, cy - z], [cx, cy + HH * 0.5 - z], [cx + HW * 0.5, cy - z], [cx, cy - HH * 0.5 - z]], null, '#e8d8a8', 1); c.globalAlpha = 1; continue; }
      // pillars into the water
      c.fillStyle = shade(rail, -0.2); c.fillRect(cx - 2, cy - z, 4, z + 5);
      const q = along ? [this.iso(x, y + 0.2), this.iso(x + 1, y + 0.2), this.iso(x + 1, y + 0.8), this.iso(x, y + 0.8)] : [this.iso(x + 0.2, y), this.iso(x + 0.8, y), this.iso(x + 0.8, y + 1), this.iso(x + 0.2, y + 1)];
      P(c, q.map(([px, py]) => [px, py - z]), deck, 'rgba(20,12,5,0.5)', 0.8);
      for (let k = 1; k < 5; k++) { const u = k / 5; const p1 = along ? this.iso(x + u, y + 0.2) : this.iso(x + 0.2, y + u), p2 = along ? this.iso(x + u, y + 0.8) : this.iso(x + 0.8, y + u); L(c, p1[0], p1[1] - z, p2[0], p2[1] - z, 'rgba(30,20,10,0.35)', 0.6); }
      const r1 = along ? [this.iso(x, y + 0.2), this.iso(x + 1, y + 0.2)] : [this.iso(x + 0.2, y), this.iso(x + 0.2, y + 1)], r2 = along ? [this.iso(x, y + 0.8), this.iso(x + 1, y + 0.8)] : [this.iso(x + 0.8, y), this.iso(x + 0.8, y + 1)];
      for (const [p1, p2] of [r1, r2]) { L(c, p1[0], p1[1] - z - 6, p2[0], p2[1] - z - 6, rail, 1.6); for (const p of [p1, p2]) L(c, p[0], p[1] - z, p[0], p[1] - z - 6, rail, 1.4); }
    }
  },
  drawEnt(c, e, ix, iy, no2d, gp) {
    const ci = G.players[e.o] ? G.players[e.o].col : 0;
    if (e.k === 2) {
      const ep = G.players[e.o] ? G.players[e.o].e : 0;
      if (!no2d && (e.t === 'wall' || e.t === 'gate')) { if (this.drawWall(c, e, ix, iy, ep, ci, gp)) return; }
      else if (!no2d) { const s = bldSprite(e.t, ep, ci, !e.done, e.t === 'tower' ? (e.lv || 0) : 0); c.drawImage(s.c, ix - s.ax, iy - s.ay, s.w, s.h); }
      if (e.t === 'farm' && e.done && e.o === this.pid && !farmers(e)) {
        const by = iy - 14 + Math.sin(this.time * 4) * 2;
        c.fillStyle = 'rgba(240,180,30,0.95)'; c.beginPath(); c.arc(ix, by, 6.5, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#5a3a00'; c.lineWidth = 1; c.stroke();
        c.fillStyle = '#2a1a00'; c.font = '800 10px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('!', ix, by + 0.5);
      }
      const gn = e.gar ? e.gar.length : (e.garN || 0);
      if (gn) {
        const by = iy - 46, txt = String(gn);
        c.fillStyle = 'rgba(25,18,10,0.85)'; c.beginPath(); c.roundRect(ix - 11, by - 8, 22, 15, 5); c.fill();
        c.strokeStyle = gn >= 15 ? '#ffcf5a' : gn >= 5 ? '#c99b3c' : 'rgba(201,155,60,0.6)'; c.lineWidth = 1; c.stroke();
        c.fillStyle = '#f3e6c4'; c.font = '600 10px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, ix, by);
      }
      if (e.done && (e.hp < BT[e.t].hp * 0.5 || e.fire > 0)) {
        const burn = e.fire > 0, n = burn ? 7 : e.hp < BT[e.t].hp * 0.25 ? 3 : 1;
        for (let i = 0; i < n; i++) {
          const fx = ix + Math.sin(e.id * 7 + i * 3) * e.s * (burn ? 16 : 12), fy = iy - 14 - (burn ? (i % 3) * 9 + Math.cos(i * 2.1) * 6 : i * 6);
          const fl = (burn ? 7 : 4) + Math.sin(this.time * 12 + i + e.id) * (burn ? 2.5 : 1.5);
          c.fillStyle = 'rgba(255,140,30,0.85)'; c.beginPath(); c.ellipse(fx, fy, fl * 0.6, fl, 0, 0, Math.PI * 2); c.fill();
          c.fillStyle = 'rgba(255,230,120,0.9)'; c.beginPath(); c.ellipse(fx, fy + 1, fl * 0.3, fl * 0.5, 0, 0, Math.PI * 2); c.fill();
          if (Math.random() < 0.05) FX.add({ k: 'smoke', x: e.x + e.s / 2 + (Math.random() - 0.5), y: e.y + e.s / 2, h: 20, t: 0, d: 2 });
        }
      }
      if (e.done && G.players[e.o] && G.players[e.o].e >= 3 && (e.t === 'fac' || (e.t === 'house' && G.players[e.o].e === 4)) && Math.random() < 0.04) FX.add({ k: 'smoke', x: e.x + 0.4, y: e.y + 0.8, h: 44, t: 0, d: 2.5 });
      return;
    }
    const d = UT[e.t];
    let pose = 'idle', f = 0, act = null, n = 0;
    const pp = typeof isPerson === 'function' && isPerson(d); // people have more frames: drawn from the phase f / n
    if (e.anim === 1) { pose = 'walk'; n = pp ? 8 : 4; f = Math.floor(this.time * (d.role === 'cav' ? 9 : 7.5) * n / 4 + e.id * 0.7) % n; if (pp && e.carryA > 0.5 && e.carry) act = 'carry'; }
    else if (e.anim === 2) { pose = 'atk'; n = pp ? 4 : 2; f = Math.floor(this.time * 1.3 * n + e.id * 0.5) % n; }
    else if (e.anim === 3 && d.role === 'wrk') {
      pose = 'work'; act = e.act || 'build'; n = 8;
      f = Math.floor(this.time * (act === 'build' ? 5.5 : act === 'food' ? 2.6 : 3) * 2 + e.id * 0.37) % 8;
      if (f === 4 && e._lf !== 4 && (act === 'wood' || act === 'stone' || act === 'gold' || act === 'iron' || act === 'build')) {
        const col = { wood: '#c9a06a', stone: '#b8b4ac', gold: '#f5c518', iron: '#9aa4ae', build: '#c9a06a' }[act];
        SND.play({ wood: 'chop', stone: 'mine', gold: 'mineg', iron: 'mine', build: 'hammer' }[act], e.x, e.y);
        for (let i = 0; i < 3; i++) FX.add({ k: 'chip', x: e.x + e.f * 0.25, y: e.y - e.f * 0.25, vx: (Math.random() - 0.5) * 1.2, vy: (Math.random() - 0.5) * 1.2, h: 10, vh: 25 + Math.random() * 20, t: 0, d: 0.45, col });
      }
      e._lf = f;
    }
    else if (pp) { n = 4; f = Math.floor(this.time * 1.4 + e.id * 0.9) % 4; } // standing: breathing
    if (no2d) return;
    const s = unitSprite(e.t, ci, pose, f, act, n);
    const bob = d.e === 5 && d.role === 'sie' ? Math.sin(this.time * 3 + e.id) * 1.5 : 0;
    if (e.f < 0) { c.save(); c.translate(ix, iy); c.scale(-1, 1); c.drawImage(s.c, -s.ax, -s.ay + bob, s.w, s.h); c.restore(); }
    else c.drawImage(s.c, ix - s.ax, iy - s.ay + bob, s.w, s.h);
    if (e.dropFx && G.t - e.dropFx < 0.6) { const k = (G.t - e.dropFx) / 0.6; c.globalAlpha = 1 - k; c.fillStyle = '#ffe27a'; c.font = '700 9px system-ui'; c.textAlign = 'center'; c.fillText(e.dropB && e.dropB === e.dropFx ? '+20%' : '+', ix, iy - 40 - k * 10); c.globalAlpha = 1; }
    if (e.carryA > 0.5 && e.carry && e.anim !== 3) {
      const bx = ix - e.f * 5.5, by = iy - (pp ? 29 : 24);
      if (e.carry === 'wood') { for (let i = 0; i < 3; i++) { c.fillStyle = i % 2 ? '#8a5a32' : '#6e4424'; c.beginPath(); c.roundRect(bx - 6, by - i * 2.1, 11, 2.2, 1.1); c.fill(); C(c, bx + 5 * (e.f < 0 ? -1 : 1), by - i * 2.1 + 1.1, 1, '#d9b27a'); } }
      else {
        const cc = { food: '#c0392b', gold: '#f5c518', stone: '#a8a49c', iron: '#7d8790' }[e.carry];
        c.fillStyle = '#9a7442'; c.beginPath(); c.ellipse(bx, by, 4.2, 3.4, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(25,15,8,0.7)'; c.lineWidth = 0.6; c.stroke();
        for (const [ox, oy] of [[-1.6, -2.2], [1.2, -2.6], [0, -3.4]]) C(c, bx + ox, by + oy, 1.3, cc);
      }
    }
  },
  // a deer or a wolf seen from the side, legs moving while it runs; a hunted deer lies on the ground
  // a wall piece joined to its neighbours, or one layer of a gate (gp 1 the back, 2 the front); returns true when nothing more is drawn
  drawWall(c, e, ix, iy, ep, ci, gp) {
    const dmg = e.done && e.hp < maxHp(e) * 0.45 ? 1 : 0;
    if (e.t === 'wall') { if (e.done && this.wallHides(e)) c.globalAlpha = 0.45; const s = wallSprite(ep, this.wallMask(e), dmg, !e.done); c.drawImage(s.c, ix - s.ax, iy - s.ay, s.w, s.h); c.globalAlpha = 1; return false; }
    const gi = this.gateInfo(e), k = this.gateK(e), lk = !!(e.lk || e.lkN);
    if (e.done && this.gateHides(e, gi, k)) c.globalAlpha = 0.45;
    c.save(); c.translate(ix, iy);
    if (gp === 1) { const s = gateSprite(1, ep, ci, gi.ax, gi.endA, gi.endB, dmg, !e.done); c.drawImage(s.c, -s.ax, -s.ay, s.w, s.h); if (e.done) gateLeaf2d(c, ep, gi.ax, 1, k); }
    else {
      if (e.done) { gateLeaf2d(c, ep, gi.ax, -1, k); if (lk && k < 0.05) gateBar2d(c, ep, gi.ax); }
      const s = gateSprite(2, ep, ci, gi.ax, gi.endA, gi.endB, dmg, !e.done); c.drawImage(s.c, -s.ax, -s.ay, s.w, s.h);
    }
    c.restore(); c.globalAlpha = 1;
    return gp === 1;
  },
  drawAnimal(c, a, ix, iy) {
    const deer = a.t === 'deer', dead = a.st === 'dead', dir = Math.cos(a.f) - Math.sin(a.f) >= 0 ? 1 : -1;
    const body = deer ? '#8a5a32' : '#6d6a66', belly = deer ? '#d9b98c' : '#a9a39a', L = deer ? 9 : 7, H = deer ? 7 : 5;
    c.save(); c.translate(ix, iy); c.scale(dir, 1);
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(0, 1, 9, 3.5, 0, 0, Math.PI * 2); c.fill();
    if (dead) { c.fillStyle = body; c.beginPath(); c.ellipse(0, -3, 9, 4, 0.1, 0, Math.PI * 2); c.fill(); c.fillStyle = '#7a1c14'; c.beginPath(); c.ellipse(2, -2, 2.5, 1.2, 0, 0, Math.PI * 2); c.fill(); c.restore(); return; }
    const sw = a.mv ? Math.sin(this.time * (a.st === 'flee' || a.st === 'hunt' ? 18 : 9) + a.id) * 3 : 0;
    c.strokeStyle = body; c.lineWidth = 1.6;
    for (const [x, ph] of [[-L * 0.55, 1], [-L * 0.35, -1], [L * 0.4, -1], [L * 0.6, 1]]) { c.beginPath(); c.moveTo(x, -H); c.lineTo(x + sw * ph * 0.6, 0); c.stroke(); }
    c.fillStyle = body; c.beginPath(); c.ellipse(0, -H - 2, L * 0.75, 3.2, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = belly; c.beginPath(); c.ellipse(0, -H - 0.8, L * 0.5, 1.3, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = body; c.beginPath(); c.moveTo(L * 0.5, -H - 3); c.lineTo(L * 0.85, deer ? -H - 9 : -H - 5); c.lineTo(L * 0.95, deer ? -H - 8 : -H - 3); c.closePath(); c.fill();
    c.beginPath(); c.ellipse(L * 0.95, deer ? -H - 9 : -H - 4, deer ? 2.4 : 2.6, 1.6, -0.3, 0, Math.PI * 2); c.fill();
    if (deer) { c.strokeStyle = '#d8c8a0'; c.lineWidth = 1; c.beginPath(); c.moveTo(L * 0.9, -H - 10); c.lineTo(L * 0.75, -H - 15); c.moveTo(L * 0.8, -H - 13); c.lineTo(L * 0.6, -H - 14); c.moveTo(L * 1.0, -H - 10); c.lineTo(L * 1.1, -H - 15); c.stroke(); c.fillStyle = '#f2ead8'; c.beginPath(); c.arc(-L * 0.75, -H - 2.5, 1.2, 0, Math.PI * 2); c.fill(); }
    else { c.strokeStyle = body; c.lineWidth = 2; c.beginPath(); c.moveTo(-L * 0.7, -H - 2); c.quadraticCurveTo(-L * 1.1, -H - 1, -L * 1.2, -H + 1); c.stroke(); c.fillStyle = body; c.beginPath(); c.moveTo(L * 0.85, -H - 5); c.lineTo(L * 0.8, -H - 8); c.lineTo(L * 0.95, -H - 6); c.fill(); }
    c.restore();
    if (a.hp < ANIMALS[a.t].hp - 0.5) { const f = Math.max(0, a.hp / ANIMALS[a.t].hp); c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(ix - 8, iy - 22, 16, 2.5); c.fillStyle = '#e0b04a'; c.fillRect(ix - 8, iy - 22, 16 * f, 2.5); }
  },
  drawRes(c, r, ix, iy) {
    if (r.t === 'meat') return; // drawn as the lying animal
    let s;
    if (r.t === 'tree') s = treeSprite(r.v);
    else if (r.t === 'berry') s = bushSprite();
    else if (r.t === 'fish') { s = fishSprite(r.v); const bb = Math.sin(this.time * 2 + r.v) * 1.5; c.drawImage(s.c, ix - s.ax, iy - s.ay + bb, s.w, s.h); return; }
    else s = rockSprite(r.t, r.v);
    const sc = r.t === 'tree' ? 0.95 + (r.v % 7) * 0.03 : 1;
    c.drawImage(s.c, ix - s.ax * sc, iy - s.ay * sc + (r.t === 'tree' ? 6 : 4), s.w * sc, s.h * sc);
    const lk = this.look;
    if (lk && (r.t === 'tree' || r.t === 'berry')) {
      const oy = r.t === 'tree' ? 6 : 4, ga = c.globalAlpha;
      if (lk.gold > 0.02 && r.t === 'tree' && r.v % 6 < 3) { const t = treeSeason(r.v, 'a'); c.globalAlpha = ga * lk.gold; c.drawImage(t.c, ix - t.ax * sc, iy - t.ay * sc + oy, t.w * sc, t.h * sc); }
      if (lk.snow > 0.02) { const t = r.t === 'tree' ? treeSeason(r.v, 'w') : bushSnow(); c.globalAlpha = ga * lk.snow; c.drawImage(t.c, ix - t.ax * sc, iy - t.ay * sc + oy, t.w * sc, t.h * sc); }
      c.globalAlpha = ga;
    }
  },
  drawProj(c, p, ix, iy, t) {
    const arc = { rock: 70, cannon: 30, stone: 18, arrow: 22, bolt: 12, rocket: 26, plasma: 10 }[p.kind] || 0;
    const h = p.h * (1 - t) + 8 * t + arc * 4 * t * (1 - t);
    const y = iy - h;
    switch (p.kind) {
      case 'arrow': case 'bolt': {
        const [ax, ay] = this.iso(p.tx - p.sx, p.ty - p.sy); const l = Math.hypot(ax, ay) || 1;
        const dy = -(arc * 4 * (1 - 2 * t)) * 0.15;
        const ux = ax / l, uy = ay / l + dy * 0.05;
        c.strokeStyle = '#3a2a1a'; c.lineWidth = 1.3; c.beginPath(); c.moveTo(ix - ux * 7, y - uy * 7); c.lineTo(ix + ux * 2, y + uy * 2); c.stroke();
        break;
      }
      case 'stone': case 'rock': C(c, ix, y, p.kind === 'rock' ? 3.5 : 1.8, '#77736a'); break;
      case 'ball': case 'cannon': case 'bomb': C(c, ix, y, p.kind === 'ball' ? 1.4 : 2.8, '#222'); break;
      case 'bullet': c.strokeStyle = 'rgba(255,230,120,0.9)'; c.lineWidth = 1.2; { const [ax, ay] = this.iso(p.tx - p.sx, p.ty - p.sy); const l = Math.hypot(ax, ay) || 1; c.beginPath(); c.moveTo(ix - ax / l * 8, y - ay / l * 8); c.lineTo(ix, y); c.stroke(); } break;
      case 'laser': { const [sx, sy] = this.iso(p.sx, p.sy); c.strokeStyle = 'rgba(90,240,255,0.85)'; c.lineWidth = 2; c.beginPath(); c.moveTo(sx, sy - p.h); c.lineTo(ix, y); c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 0.8; c.stroke(); break; }
      case 'rocket': C(c, ix, y, 2.2, '#ddd'); FX.add({ k: 'smoke', x: p.sx + (p.tx - p.sx) * t, y: p.sy + (p.ty - p.sy) * t, h, t: 0, d: 0.6, small: 1 }); break;
      case 'plasma': C(c, ix, y, 4, 'rgba(90,240,255,0.6)'); C(c, ix, y, 2, '#fff'); break;
    }
  },
  drawFx(c, p, ix, iy) {
    const k = p.t / p.d;
    switch (p.k) {
      case 'smoke': c.fillStyle = `rgba(80,80,80,${0.35 * (1 - k)})`; c.beginPath(); c.arc(ix + k * 6, iy - p.h - k * 30, (p.small ? 2 : 4) + k * (p.small ? 4 : 10), 0, Math.PI * 2); c.fill(); break;
      case 'fire': c.fillStyle = `rgba(255,${150 + 100 * (1 - k) | 0},40,${1 - k})`; c.beginPath(); c.arc(ix, iy - p.h, 3 * (1 - k) + 1, 0, Math.PI * 2); c.fill(); break;
      case 'chip': c.fillStyle = p.col; c.globalAlpha = 1 - k; c.fillRect(ix - 1, iy - p.h - 1, 2, 2); c.globalAlpha = 1; break;
      case 'spark': c.fillStyle = `rgba(255,250,200,${1 - k})`; c.beginPath(); c.arc(ix, iy - p.h, 2.2, 0, Math.PI * 2); c.fill(); break;
      case 'ring': c.strokeStyle = `rgba(255,200,120,${1 - k})`; c.lineWidth = 2; c.beginPath(); c.ellipse(ix, iy, 6 + k * 22, 3 + k * 11, 0, 0, Math.PI * 2); c.stroke(); break;
      case 'dust': c.fillStyle = `rgba(190,170,130,${0.5 * (1 - k)})`; c.beginPath(); c.arc(ix, iy - k * 10, 4 + k * 8, 0, Math.PI * 2); c.fill(); break;
      case 'rubble': { c.globalAlpha = Math.min(1, (1 - k) * 3); const a = p.s * HW * 0.8, b = p.s * HH * 0.8; P(c, [[ix - a, iy], [ix, iy + b], [ix + a, iy], [ix, iy - b]], 'rgba(60,50,40,0.55)'); for (let i = 0; i < p.s * 5; i++) { const rx = Math.sin(i * 12.9 + p.x) * a * 0.7, ry = Math.cos(i * 7.3 + p.y) * b * 0.6; C(c, ix + rx, iy + ry, 2 + (i % 3), '#6e655a'); } c.globalAlpha = 1; break; }
      case 'corpse': { if (this.use3d && !p.big) break; /* the 3D body falls by itself */ if (typeof drawCorpse2D === 'function' && drawCorpse2D(c, p, ix, iy)) break; c.globalAlpha = Math.min(1, (1 - k) * 2.5); E(c, ix, iy, p.big ? 12 : 7, p.big ? 4 : 2.6, 'rgba(60,20,10,0.35)'); c.fillStyle = COLORS[G.players[p.o] ? G.players[p.o].col : 0].d; c.fillRect(ix - 5, iy - 3, 9, 3); c.globalAlpha = 1; break; }
    }
  },
  // a small green cross over a wounded unit that a hospital or harbour is mending
  drawHealMarks(c) {
    if (!G) return;
    const hs = G.ents.filter(b => b.k === 2 && (b.t === 'hosp' || b.t === 'dock') && b.done && b.hp > 0);
    if (!hs.length) return;
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 5);
    for (const u of G.ents) {
      if (u.k !== 1 || u.hp >= maxHp(u) - 0.5 || !R.entVisible(u)) continue;
      const nav = !!UT[u.t].naval;
      if (!hs.some(b => b.o === u.o && (b.t === 'dock') === nav && dist(u.x, u.y, b.x + b.s / 2, b.y + b.s / 2) <= 7)) continue;
      const [ix, iy] = this.iso(u.x, u.y), y = iy - (nav ? 46 : 38);
      c.globalAlpha = pulse; c.fillStyle = '#5dff8a'; c.fillRect(ix - 1.5, y - 5, 3, 10); c.fillRect(ix - 5, y - 1.5, 10, 3); c.globalAlpha = 1;
    }
  },
  drawSelection(c) {
    for (const id of UI.sel) {
      const e = G.m.get(id); if (!e) continue;
      const mine = e.o === this.pid, col = mine ? '#7dff7a' : allied(e.o, this.pid) ? '#7ad0ff' : '#ff6a5a';
      if (e.k === 1) {
        const [ix, iy] = this.iso(e.x, e.y), big = UT[e.t].big;
        c.strokeStyle = col; c.lineWidth = 1.4; c.beginPath(); c.ellipse(ix, iy, big ? 15 : 9, big ? 7.5 : 4.5, 0, 0, Math.PI * 2); c.stroke();
      } else {
        const [ix, iy] = this.iso(e.x + e.s / 2, e.y + e.s / 2), a = e.s * HW, b = e.s * HH;
        c.strokeStyle = col; c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(ix - a, iy); c.lineTo(ix, iy + b); c.lineTo(ix + a, iy); c.lineTo(ix, iy - b); c.closePath(); c.stroke();
        if ((e.t === 'hosp' || e.t === 'dock') && e.done) { // the healing area: soldiers (or ships) that rest inside it get well
          const rr = 7;
          c.setLineDash([6, 4]); c.strokeStyle = 'rgba(120,255,150,0.75)'; c.fillStyle = 'rgba(120,255,150,0.07)'; c.lineWidth = 1.6;
          c.beginPath(); c.ellipse(ix, iy, rr * HW * Math.SQRT2, rr * HH * Math.SQRT2, 0, 0, Math.PI * 2); c.fill(); c.stroke(); c.setLineDash([]);
        }
        if (BT[e.t].atk) {
          const up = e.t === 'tower' && TOWER_UP[e.lv || 0], rr = BT[e.t].rng + (up ? up.rng : 0) + e.s / 2;
          c.setLineDash([5, 5]); c.strokeStyle = 'rgba(255,220,140,0.45)'; c.lineWidth = 1.2;
          c.beginPath(); c.ellipse(ix, iy, rr * HW * Math.SQRT2, rr * HH * Math.SQRT2, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
        }
        if (mine && e.rx != null) {
          const [rx, ry] = this.iso(e.rx, e.ry);
          c.setLineDash([4, 4]); c.strokeStyle = 'rgba(255,255,255,0.6)'; c.beginPath(); c.moveTo(ix, iy); c.lineTo(rx, ry); c.stroke(); c.setLineDash([]);
          flag(c, rx, ry, 14, COLORS[G.players[e.o].col].c);
        }
      }
    }
  },
  drawBars(c, e, ix, iy) {
    const sel = UI.selSet.has(e.id);
    const mh = maxHp(e);
    if (!sel && e.hp >= mh && (e.k === 1 || e.done)) return;
    const w = e.k === 2 ? 34 + e.s * 6 : 20, y = e.k === 2 ? iy - (e.t === 'tower' ? 92 : e.t === 'wall' ? 70 : e.t === 'gate' ? 108 : 30 + e.s * 22) : iy - (UT[e.t].air ? 86 : UT[e.t].big ? 50 : 42);
    c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(ix - w / 2 - 1, y - 1, w + 2, 4.5);
    const f = clamp(e.hp / mh, 0, 1);
    c.fillStyle = f > 0.6 ? '#5ad04a' : f > 0.3 ? '#e8c03a' : '#e0452c'; c.fillRect(ix - w / 2, y, w * f, 2.5);
    c.fillStyle = COLORS[G.players[e.o] ? G.players[e.o].col : 0].c; c.fillRect(ix - w / 2, y + 2.5, w, 1);
    if (e.k === 2 && !e.done) { c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(ix - w / 2 - 1, y + 5, w + 2, 3.5); c.fillStyle = '#f2d06b'; c.fillRect(ix - w / 2, y + 6, w * e.prog, 1.6); }
  },
  drawGhostCheck() { const p = UI.place; if (p) p.ok = canPlace(p.t, p.x, p.y, false) && this.seenAt(p.x, p.y); },
  drawGhost(c) {
    const p = UI.place; if (p.x == null) return;
    if (p.t === 'wall' && p.start) { // the wall line from the first tap
      for (const [x, y] of wallLine(p.start[0], p.start[1], p.x, p.y)) { const ok = canPlace('wall', x, y, false) && this.seenAt(x, y), [cx, cy] = this.iso(x + 0.5, y + 0.5); P(c, [[cx - HW, cy], [cx, cy + HH], [cx + HW, cy], [cx, cy - HH]], ok ? 'rgba(90,255,90,0.25)' : 'rgba(255,60,40,0.3)', ok ? '#7dff7a' : '#ff5a4a', 1.2); }
      p.ok = true; return;
    }
    if (BT[p.t].bridge) { // the bridge line it would make across the water
      const bb = this.seenAt(p.x, p.y) ? bridgeAt(p.x, p.y) : null; p.ok = !!bb;
      const ts = bb ? bridgeTiles(bb.t, bb.x, bb.y) : [[p.x, p.y]];
      for (const [x, y] of ts) { const [cx, cy] = this.iso(x + 0.5, y + 0.5); P(c, [[cx - HW, cy], [cx, cy + HH], [cx + HW, cy], [cx, cy - HH]], bb ? 'rgba(220,190,120,0.45)' : 'rgba(255,60,40,0.35)', bb ? '#ffe9a0' : '#ff5a4a', 1.5); }
      return;
    }
    const s = BT[p.t].s, ok = canPlace(p.t, p.x, p.y, false) && this.seenAt(p.x, p.y);
    const [ix, iy] = this.iso(p.x + s / 2, p.y + s / 2);
    if (!this.use3d) { const sp = bldSprite(p.t, G.players[this.pid].e, G.players[this.pid].col, false); c.globalAlpha = 0.6; c.drawImage(sp.c, ix - sp.ax, iy - sp.ay, sp.w, sp.h); if (!ok) { c.globalCompositeOperation = 'source-atop'; } c.globalAlpha = 1; } // in 3D the see-through building is drawn there
    const a = s * HW, b = s * HH;
    P(c, [[ix - a, iy], [ix, iy + b], [ix + a, iy], [ix, iy - b]], ok ? 'rgba(90,255,90,0.22)' : 'rgba(255,60,40,0.35)', ok ? '#7dff7a' : '#ff5a4a', 1.5);
    if (p.t === 'farm') for (const [dx, dy] of [[-2, -2], [0, -2], [2, -2], [2, 0], [2, 2], [0, 2], [-2, 2], [-2, 0]]) {
      const x = p.x + dx, y = p.y + dy; let f = x >= 1 && y >= 1 && x + 2 <= N - 1 && y + 2 <= N - 1;
      for (let j = 0; f && j < 2; j++) for (let i = 0; i < 2; i++) if (G.blk[(y + j) * N + x + i] !== 0) { f = false; break; }
      const [qx, qy] = this.iso(x + 1, y + 1);
      P(c, [[qx - HW * 1.9, qy], [qx, qy + HH * 1.9], [qx + HW * 1.9, qy], [qx, qy - HH * 1.9]], f ? 'rgba(200,170,90,0.25)' : 'rgba(255,60,40,0.18)', f ? 'rgba(240,220,140,0.8)' : 'rgba(255,90,70,0.6)', 1.2);
    }
    p.ok = ok;
  },
  drawMini() {
    const m = this.mctx, W = this.mini.width, H = this.mini.height;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.clearRect(0, 0, W, H);
    if (!this.miniTer) return;
    m.drawImage(this.miniTer, 0, 0, W, H);
    const sx = W / (N * 2), sy = H / N;
    const pt = (x, y) => [(x - y + N) * sx, (x + y) * sy / 2];
    // resources (subtle)
    for (const r of G.res) {
      if (r.a <= 0 || r.t === 'tree' || !this.seenAt(r.x, r.y)) continue;
      const [x, y] = pt(r.x + 0.5, r.y + 0.5);
      m.fillStyle = r.t === 'gold' ? '#ffd23a' : r.t === 'stone' ? '#c8c4bc' : r.t === 'iron' ? '#c0704a' : '#ff6060';
      m.fillRect(x - 1.5, y - 1, 3, 2);
    }
    for (const e of G.ents) {
      if (!this.entVisible(e)) continue;
      const [cx, cy] = entCenter(e); const [x, y] = pt(cx, cy);
      m.fillStyle = COLORS[G.players[e.o] ? G.players[e.o].col : 0].c;
      if (e.k === 2) { m.fillRect(x - e.s * 1.6, y - e.s * 0.9, e.s * 3.2, e.s * 1.8); m.strokeStyle = '#000'; m.lineWidth = 0.6; m.strokeRect(x - e.s * 1.6, y - e.s * 0.9, e.s * 3.2, e.s * 1.8); }
      else m.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
    if (this.pid >= 0) {
      m.save(); m.setTransform(sx, sy / 2, -sx, sy / 2, N * sx, 0);
      m.drawImage(this.fog, 0, 0, N, N); m.restore();
    }
    // attack alerts: pulsing red rings
    for (const a of G.alerts || []) {
      if (a.o !== this.pid || G.t - a.last > 5) continue;
      const [x, y] = pt(a.x, a.y), k = (G.t - a.t) % 1;
      m.strokeStyle = `rgba(255,40,30,${0.95 - k * 0.6})`; m.lineWidth = 2 * this.dpr;
      m.beginPath(); m.arc(x, y, (4 + k * 10) * this.dpr, 0, Math.PI * 2); m.stroke();
      m.fillStyle = 'rgba(255,40,30,0.9)'; m.beginPath(); m.arc(x, y, 2.5 * this.dpr, 0, Math.PI * 2); m.fill();
    }
    // view quad
    const corners = [[0, 0], [this.W, 0], [this.W, this.H], [0, this.H]].map(([a, b]) => { const [x, y] = this.toWorld(a, b); return pt(x, y); });
    m.strokeStyle = '#fff'; m.lineWidth = 1.2 * this.dpr; m.beginPath(); corners.forEach((p, i) => i ? m.lineTo(p[0], p[1]) : m.moveTo(p[0], p[1])); m.closePath(); m.stroke();
  },
  miniToWorld(mx, my) {
    const r = this.mini.getBoundingClientRect();
    const sx = r.width / (N * 2), sy = r.height / N;
    const a = mx / sx - N, b = my / sy * 2; // a = x-y, b = x+y
    return [(a + b) / 2, (b - a) / 2];
  },

  // ---------- picking ----------
  pick(sx, sy, touch, nu) {
    const [ix, iy] = [(sx - this.W / 2) / this.cam.z + this.cam.x, (sy - this.H / 2) / this.cam.z + this.cam.y];
    const tol = (touch ? 24 : 14) / this.cam.z;
    let best = null, bd = 1e9;
    for (const e of G.ents) {
      if (e.k !== 1 || !this.entVisible(e)) continue;
      const [ux, uy] = this.iso(e.x, e.y);
      const big = UT[e.t].big;
      const dx = ix - ux, dy = iy - (uy - (UT[e.t].air ? 48 : big ? 16 : 17));
      const d = Math.hypot(dx, dy * (big ? 1 : 0.75));
      if (d < tol + (big ? 8 : 4) && d < bd) { bd = d; best = e; }
    }
    if (best && !nu) return { e: best };
    for (const h of [0, 12, 24, 40, 64]) { // walls and gates stand tall: a tap on their upper part picks them too
      const [x, y] = this.isoToWorld(ix, iy + h);
      for (const e of G.ents) {
        if (e.k !== 2 || !this.entVisible(e)) continue;
        if (e.t === 'farm' && h > 12) continue;
        if (e.t !== 'tower' && e.t !== 'wall' && e.t !== 'gate' && h > 24) continue;
        if (e.t !== 'gate' && h > 40) continue;
        if (x >= e.x - 0.1 && x < e.x + (e.bw || e.s) + 0.1 && y >= e.y - 0.1 && y < e.y + (e.bh || e.s) + 0.1) return { e };
        if (e.t === 'farm' && h === 0 && e.done && inPlot(e, x, y) >= 0) return { e };
      }
      const tx = Math.floor(x), ty = Math.floor(y);
      if (h <= 40 && tx >= 0 && ty >= 0 && tx < N && ty < N) {
        const ri = G.resAt[ty * N + tx];
        if (ri >= 0 && G.res[ri].a > 0 && this.seenAt(tx, ty) && (h <= 12 || G.res[ri].t === 'tree')) return { r: G.res[ri] };
      }
    }
    return null;
  },
};
