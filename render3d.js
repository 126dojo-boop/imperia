'use strict';
// ---- real-time 3D view (WebGL, three.js): lit terrain, water, trees, buildings and animated units with shadows.
// The camera matches the 2D isometric projection exactly, so the 2D canvas on top keeps drawing
// selection, health bars, fog, effects and markers with the same maths. All models are original and built from code.
const S3 = HW / Math.SQRT1_2;               // screen px per world unit
const VH3 = S3 * Math.cos(Math.PI / 6);     // screen px per unit of height

const R3 = {
  ok: false,
  init() {
    if (typeof THREE === 'undefined') return false;
    try {
      const cv = document.createElement('canvas');
      cv.id = 'cv3';
      cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
      const top = document.getElementById('cv'); top.parentNode.insertBefore(cv, top);
      this.mobile = (typeof matchMedia !== 'undefined' && matchMedia('(pointer:coarse)').matches);
      const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance', alpha: false });
      if (!r.getContext()) throw new Error('no webgl');
      this.setup(r, cv);
      // the phone may drop the 3D context when the game is minimised: wait for it to come back and rebuild the world
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.lostAt = performance.now(); }, false);
      cv.addEventListener('webglcontextrestored', () => { this.lost = false; try { if (G && R.use3d) { R.terrain = null; R.buildTerrain(); } } catch (e) { } }, false);
      this.ok = true;
      return true;
    } catch (e) { try { const c3 = document.getElementById('cv3'); if (c3) c3.remove(); } catch (e2) { } this.ok = false; return false; }
  },
  // shared by the browser and the test harness
  setup(r, cv) {
    this.r = r; this.cv = cv;
    try { if (r.debug) r.debug.onShaderError = (gl, prog, vs, fs) => { this.shaderErr = (gl.getShaderInfoLog(vs) || '') + (gl.getShaderInfoLog(fs) || '') + (gl.getProgramInfoLog(prog) || '') || 'shader'; }; } catch (e) { }
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('outputColorSpace' in r) r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95;
    this.q = this.mobile ? 1 : 2;           // quality: shadow map size and pixel ratio
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1b2614');
    this.cam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
    const hemi = new THREE.HemisphereLight('#dceeff', '#56602e', 1.5); this.scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff0d2', 1.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.q > 1 ? 2048 : 1536, this.q > 1 ? 2048 : 1536);
    const sc = sun.shadow.camera; sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 120;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
    this.scene.add(sun); this.scene.add(sun.target); this.sun = sun;
    const fill = new THREE.DirectionalLight('#9fc0ff', 0.5); fill.position.set(20, 15, 30); this.scene.add(fill);
    this.mats = new Map(); this.protos = new Map(); this.bobj = new Map();
    this.world = null; this.fps = 60; this.slow = 0;
  },
  // ---------- helpers ----------
  mat(key, make) { let m = this.mats.get(key); if (!m) { m = make(); this.mats.set(key, m); } return m; },
  stdMat(opts) { return new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.85, metalness: 0.02 }, opts)); },
  // merge parts {g, m: Matrix4, c: colour} into one geometry with vertex colours
  merge(parts) {
    let n = 0;
    const gs = parts.map(p => { let g = p.g.index ? p.g.toNonIndexed() : p.g.clone(); g.applyMatrix4(p.m); if (!g.attributes.normal) g.computeVertexNormals(); n += g.attributes.position.count; return g; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let o = 0; const c = new THREE.Color();
    gs.forEach((g, i) => {
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
      c.set(parts[i].c); const cnt = g.attributes.position.count;
      const sh = parts[i].sh || 0;
      for (let k = 0; k < cnt; k++) { const v = sh ? 1 + sh * ((k * 7919 % 13) / 13 - 0.5) : 1; col[(o + k) * 3] = c.r * v; col[(o + k) * 3 + 1] = c.g * v; col[(o + k) * 3 + 2] = c.b * v; }
      o += cnt; g.dispose();
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
  },
  M(x, y, z, rx, ry, rz, sx, sy, sz) {
    const m = new THREE.Matrix4();
    m.compose(new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)), new THREE.Vector3(sx == null ? 1 : sx, sy == null ? (sx == null ? 1 : sx) : sy, sz == null ? (sx == null ? 1 : sx) : sz));
    return m;
  },
  // ---------- world ----------
  build() {
    if (this.world) { this.scene.remove(this.world); this.world.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    for (const o of this.bobj.values()) this.scene.remove(o);
    this.bobj.clear();
    const w = new THREE.Group(); this.world = w; this.scene.add(w);
    this.buildTerrain(w);
    this.buildWater(w);
    this.buildProps(w);
    this.buildUnitMeshes(w);
    this.buildPlots(w);
    this.buildProj(w);
    this.resT = 0;
  },
  terrainTexture() {
    const TS = this.q > 1 ? 2048 : 1024, k = TS / N;
    const c = document.createElement('canvas'); c.width = c.height = TS;
    const g = c.getContext('2d');
    const rnd = mulberry32(G.seed ^ 0x77aa);
    const base = (t) => t === 5 ? [96, 140, 140] : t === 4 ? [52, 82, 70] : t === 3 ? [196, 178, 128] : t === 2 ? [128, 104, 70] : t === 1 ? [70, 112, 46] : [92, 134, 58];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const b = base(G.ter[y * N + x]), v = 0.92 + rnd() * 0.16;
      g.fillStyle = `rgb(${b[0] * v | 0},${b[1] * v | 0},${b[2] * v | 0})`; g.fillRect(x * k, y * k, k + 1, k + 1);
    }
    // soften tile edges into each other
    const c2 = document.createElement('canvas'); c2.width = c2.height = TS; const g2 = c2.getContext('2d');
    try { g2.filter = `blur(${k * 0.55}px)`; } catch (e) { }
    g2.drawImage(c, 0, 0); g2.filter = 'none';
    // large light and shade patches
    for (let i = 0; i < 260; i++) {
      const x = rnd() * TS, y = rnd() * TS, r = k * (2 + rnd() * 6), d = rnd() < 0.5;
      const gr = g2.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, d ? 'rgba(25,45,10,0.18)' : 'rgba(210,220,130,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g2.fillStyle = gr; g2.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // grass blades, dirt specks, flowers
    const at = (px, py) => { const tx = Math.floor(px / k), ty = Math.floor(py / k); return tx < 0 || ty < 0 || tx >= N || ty >= N ? -1 : G.ter[ty * N + tx]; };
    const nBl = TS * TS / 22;
    for (let i = 0; i < nBl; i++) {
      const x = rnd() * TS, y = rnd() * TS, t = at(x, y);
      if (t <= 1 && t >= 0) { const l = rnd(); g2.strokeStyle = l > 0.55 ? `rgba(170,205,100,${0.2 + rnd() * 0.25})` : `rgba(25,60,15,${0.2 + rnd() * 0.25})`; g2.lineWidth = TS / 1400; g2.beginPath(); g2.moveTo(x, y); g2.lineTo(x + (rnd() - 0.5) * k * 0.15, y - k * (0.08 + rnd() * 0.12)); g2.stroke(); if (rnd() < 0.003) { g2.fillStyle = ['#f2e86a', '#ffffff', '#e86ab0', '#9ad0ff'][rnd() * 4 | 0]; g2.fillRect(x, y, k * 0.09, k * 0.09); } }
      else if (t === 2) { g2.fillStyle = `rgba(${rnd() > 0.5 ? '80,58,36' : '170,140,100'},0.4)`; g2.fillRect(x, y, k * 0.06, k * 0.05); }
      else if (t === 3) { g2.fillStyle = `rgba(${rnd() > 0.5 ? '150,125,80' : '250,240,200'},0.4)`; g2.fillRect(x, y, k * 0.05, k * 0.05); }
    }
    // pebbles on dirt
    for (let i = 0; i < N * N / 3; i++) { const x = rnd() * TS, y = rnd() * TS; if (at(x, y) !== 2) continue; g2.fillStyle = 'rgba(120,110,95,0.7)'; g2.beginPath(); g2.ellipse(x, y, k * 0.08, k * 0.06, 0, 0, Math.PI * 2); g2.fill(); }
    // wet sand band along the water
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (G.ter[y * N + x] !== 4) continue;
      g2.fillStyle = 'rgba(40,70,70,0.5)'; g2.fillRect(x * k + k * 0.1, y * k + k * 0.1, k * 0.8, k * 0.8);
    }
    c.width = c.height = 0;
    this.texCanvas = c2;
    const tex = new THREE.CanvasTexture(c2);
    if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.r.capabilities.getMaxAnisotropy ? this.r.capabilities.getMaxAnisotropy() : 1);
    tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
    return tex;
  },
  height(x, y) { // gentle ground height (kept tiny so the 2D overlay still lines up); level under buildings
    const h = 0.035 * Math.sin(x * 0.9 + y * 0.4) + 0.03 * Math.sin(y * 1.3 - x * 0.7);
    return this.F ? h * (1 - this.flatAt(x, y)) : h;
  },
  // how level the ground is at a point: 1 under a building, falling smoothly to 0 a little way out (sampled on the half-tile grid of the ground mesh)
  flatAt(x, y) {
    const S = N * 2 + 1, gx = clamp(x * 2, 0, S - 1.001), gy = clamp(y * 2, 0, S - 1.001), i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j, F = this.F;
    const a = F[j * S + i], b = F[j * S + i + 1], c = F[(j + 1) * S + i], d = F[(j + 1) * S + i + 1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  },
  levelGround(force) {
    let sig = 0; for (const e of G.ents) if (e.k === 2 && !BT[e.t].bridge) sig = (sig * 31 + e.id * 7 + e.x * 3 + e.y) % 1e9;
    if (!force && sig === this.flatSig) return; this.flatSig = sig;
    const S = N * 2 + 1, F = this.F = new Float32Array(S * S), M = 0.9;
    for (const e of G.ents) {
      if (e.k !== 2 || BT[e.t].bridge) continue;
      const W = e.bw || e.s, H = e.bh || e.s;
      for (let j = Math.max(0, Math.floor((e.y - M) * 2)); j <= Math.min(S - 1, Math.ceil((e.y + H + M) * 2)); j++) for (let i = Math.max(0, Math.floor((e.x - M) * 2)); i <= Math.min(S - 1, Math.ceil((e.x + W + M) * 2)); i++) {
        const x = i / 2, y = j / 2, dx = Math.max(e.x - x, 0, x - e.x - W), dy = Math.max(e.y - y, 0, y - e.y - H), d = Math.hypot(dx, dy);
        const w = d <= 0.05 ? 1 : Math.max(0, 1 - d / M); const k = j * S + i; if (w * w * (3 - 2 * w) > F[k]) F[k] = w * w * (3 - 2 * w);
      }
    }
    if (this.terr && !force) { this.terrHeights(this.terr.geometry.attributes.position.array); this.terr.geometry.attributes.position.needsUpdate = true; this.terr.geometry.computeVertexNormals(); }
  },
  terrHeights(pos) {
    const S = N * 2, water = (x, y) => { const tx = clamp(Math.floor(x), 0, N - 1), ty = clamp(Math.floor(y), 0, N - 1); return G.ter[ty * N + tx] === 4; };
    let n = 0;
    for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
      const x = i / 2, y = j / 2;
      let h = this.height(x, y);
      let wn = 0; for (const [dx, dy] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) if (water(x + dx, y + dy)) wn++;
      let fd = 0; for (const [dx, dy] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) { const tx = clamp(Math.floor(x + dx), 0, N - 1), ty = clamp(Math.floor(y + dy), 0, N - 1); if (G.ter[ty * N + tx] === 5) fd++; }
      if (wn === 4) h = -0.36; else if (wn) h = -0.06 - 0.07 * wn; else if (fd) h = -0.06 - 0.03 * fd; else h = Math.max(h, -0.04);
      pos[n * 3 + 1] = h; n++;
    }
  },
  buildTerrain(w) {
    this.levelGround(true);
    const S = N * 2, pos = [], uv = [], idx = [];
    const water = (x, y) => { const tx = clamp(Math.floor(x), 0, N - 1), ty = clamp(Math.floor(y), 0, N - 1); return G.ter[ty * N + tx] === 4; };
    for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
      const x = i / 2, y = j / 2;
      let h = this.height(x, y);
      let wn = 0; for (const [dx, dy] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) if (water(x + dx, y + dy)) wn++;
      let fd = 0; for (const [dx, dy] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) { const tx = clamp(Math.floor(x + dx), 0, N - 1), ty = clamp(Math.floor(y + dy), 0, N - 1); if (G.ter[ty * N + tx] === 5) fd++; }
      if (wn === 4) h = -0.36; else if (wn) h = -0.06 - 0.07 * wn; else if (fd) h = -0.06 - 0.03 * fd; else h = Math.max(h, -0.04);
      pos.push(x, h, y); uv.push(x / N, 1 - y / N);
    }
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: this.terrainTexture(), roughness: 0.95, metalness: 0 }));
    m.receiveShadow = true; w.add(m); this.terr = m;
    // dark skirt around the map
    const sk = new THREE.Mesh(new THREE.PlaneGeometry(N * 4, N * 4), new THREE.MeshBasicMaterial({ color: '#141d0f' }));
    sk.rotation.x = -Math.PI / 2; sk.position.set(N / 2, -0.4, N / 2); w.add(sk);
  },
  buildWater(w) {
    // one sheet of water under the whole map: land stands above it, lake beds and banks dip below it
    if (!G.ter.some(t => t === 4 || t === 5)) return;
    const geo = new THREE.PlaneGeometry(N + 2, N + 2, 1, 1); geo.rotateX(-Math.PI / 2); geo.translate(N / 2, -0.1, N / 2);
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * N / 4, uv.getY(i) * N / 4);
    // procedural ripple normal map
    const T = 256, c = document.createElement('canvas'); c.width = c.height = T; const g = c.getContext('2d'); const d = g.createImageData(T, T);
    const K = Math.PI * 2 / 256, hgt = (x, y) => Math.sin(x * K * 4 + Math.sin(y * K * 2) * 2) + Math.sin(y * K * 5 + x * K) * 0.8 + Math.sin((x + y) * K * 9) * 0.35;
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const nx = hgt(x - 1, y) - hgt(x + 1, y), ny = hgt(x, y - 1) - hgt(x, y + 1); const i = (y * T + x) * 4; d.data[i] = 128 + nx * 60; d.data[i + 1] = 128 + ny * 60; d.data[i + 2] = 255; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    const nm = new THREE.CanvasTexture(c); nm.wrapS = nm.wrapT = THREE.RepeatWrapping;
    this.waterMat = new THREE.MeshStandardMaterial({ color: '#3f95c0', emissive: '#0d3446', roughness: 0.3, metalness: 0, transparent: true, opacity: 0.82, normalMap: nm, normalScale: new THREE.Vector2(0.45, 0.45) });
    const m = new THREE.Mesh(geo, this.waterMat); m.renderOrder = 1; m.receiveShadow = true; w.add(m);
  },
  // ---------- trees, rocks, bushes ----------
  propGeos() {
    if (this.pg) return this.pg;
    const M = this.M.bind(this);
    const trunk = new THREE.CylinderGeometry(0.045, 0.075, 0.5, 6);
    const ico = (r, d) => new THREE.IcosahedronGeometry(r, d || 0);
    const pg = {};
    pg.broad = this.merge([
      { g: trunk, m: M(0, 0.25, 0), c: '#6b4a2b' },
      { g: ico(0.36, 1), m: M(0, 0.72, 0, 0, 0, 0, 1, 0.85, 1), c: '#3f7a2c', sh: 0.25 },
      { g: ico(0.24, 1), m: M(0.18, 0.9, 0.08), c: '#4f8f34', sh: 0.25 },
      { g: ico(0.22, 1), m: M(-0.16, 0.62, -0.1), c: '#356b25', sh: 0.25 },
    ]);
    pg.pine = this.merge([
      { g: trunk, m: M(0, 0.2, 0, 0, 0, 0, 0.8, 0.8, 0.8), c: '#5a3d22' },
      { g: new THREE.ConeGeometry(0.36, 0.5, 7), m: M(0, 0.5, 0), c: '#2c5a34', sh: 0.2 },
      { g: new THREE.ConeGeometry(0.29, 0.45, 7), m: M(0, 0.78, 0), c: '#32663a', sh: 0.2 },
      { g: new THREE.ConeGeometry(0.2, 0.38, 7), m: M(0, 1.02, 0), c: '#3a7342', sh: 0.2 },
    ]);
    // deposits: a patch of bare ground with a cluster of rocks; gold and iron show their ore plainly
    const deposit = (n, rocks, ore, oreN, oreS, blocks) => {
      const ps = [], R = mulberry32(n * 31 + 7);
      ps.push({ g: new THREE.CylinderGeometry(0.46, 0.5, 0.03, 14), m: M(0, 0.0, 0), c: '#6e5a40', sh: 0.1 });
      const spots = [[-0.16, -0.12], [0.16, -0.1], [0.0, 0.16], [-0.24, 0.16], [0.24, 0.18]];
      spots.forEach(([x, z], i) => { const s2 = (i < 3 ? 0.2 : 0.13) + R() * 0.07; ps.push({ g: new THREE.DodecahedronGeometry(s2, 0), m: M(x + (R() - 0.5) * 0.08, s2 * 0.62, z + (R() - 0.5) * 0.08, R() * 3, R() * 3, R() * 3, 1, 0.8, 1), c: rocks[i % rocks.length], sh: 0.22 }); });
      if (blocks) for (let i = 0; i < 3; i++) ps.push({ g: new THREE.BoxGeometry(0.15, 0.1, 0.11), m: M(0.3 - i * 0.07, 0.05 + (i === 2 ? 0.1 : 0), -0.33 + i * 0.05, 0, R(), 0), c: '#d4cfc4', sh: 0.15 });
      for (let i = 0; i < oreN; i++) { const a2 = R() * 6.28, r2 = 0.12 + R() * 0.24, sz = oreS * (0.7 + R() * 0.6); ps.push({ g: new THREE.OctahedronGeometry(sz, 0), m: M(Math.cos(a2) * r2, 0.12 + R() * 0.28, Math.sin(a2) * r2, R() * 3, R() * 3, R() * 3, 1, 1.4, 1), c: ore[i % ore.length], sh: 0.05 }); }
      return this.merge(ps);
    };
    pg.stone = deposit(1, ['#b9b4aa', '#cfcac0', '#a39e94'], ['#e2ddd2'], 0, 0, true);
    pg.gold = deposit(2, ['#9a8460', '#ab9470', '#86704e'], ['#ffd23a', '#ffc400', '#fff09a'], 18, 0.085);
    pg.iron = deposit(3, ['#7a3e2a', '#8e4c34', '#5e3022'], ['#9aa6b2', '#c0c8d0', '#b0603a'], 12, 0.065);
    pg.fish = this.merge([{ g: new THREE.SphereGeometry(0.09, 8, 6), m: M(0, -0.02, 0, 0, 0, 0, 1.8, 0.5, 0.7), c: '#3e6a80' }, { g: new THREE.ConeGeometry(0.06, 0.12, 4), m: M(-0.2, -0.02, 0, 0, 0, Math.PI / 2), c: '#3e6a80' }, { g: new THREE.TorusGeometry(0.28, 0.012, 4, 24), m: M(0, 0, 0, Math.PI / 2, 0, 0), c: '#e6f4ff' }]);
    const bush = []; const R = mulberry32(99);
    for (let i = 0; i < 4; i++) bush.push({ g: ico(0.17, 1), m: M((R() - 0.5) * 0.35, 0.14, (R() - 0.5) * 0.35), c: '#3f7a2c', sh: 0.3 });
    for (let i = 0; i < 12; i++) bush.push({ g: ico(0.035, 0), m: M((R() - 0.5) * 0.45, 0.12 + R() * 0.16, (R() - 0.5) * 0.45), c: '#c4172b' });
    pg.berry = this.merge(bush);
    this.pg = pg; return pg;
  },
  buildProps(w) {
    const pg = this.propGeos();
    const kinds = { broad: [], pine: [], stone: [], gold: [], berry: [], iron: [], fish: [] };
    G.res.forEach((r, i) => {
      const k = r.t === 'tree' ? ((r.x * 7 + r.y * 13) % 5 < 2 ? 'pine' : 'broad') : r.t;
      if (kinds[k]) kinds[k].push(i);
    });
    const mat = this.mat('props', () => this.stdMat({ vertexColors: true, flatShading: true, roughness: 0.9 }));
    this.props = [];
    for (const k in kinds) {
      const list = kinds[k]; if (!list.length) continue;
      const im = new THREE.InstancedMesh(pg[k], mat, list.length);
      im.castShadow = true; im.receiveShadow = true;
      im.userData = { list, k };
      w.add(im); this.props.push(im);
    }
    this.updateProps(true);
  },
  updateProps(first) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    for (const im of this.props) {
      const { list, k } = im.userData;
      list.forEach((ri, n) => {
        const r = G.res[ri];
        const hidden = !r || r.a <= 0 || (R.pid >= 0 && !R.seenAt(r.x, r.y));
        const R0 = mulberry32(ri * 977 + 13); const rr = R0();
        const sc = hidden ? 0.0001 : (k === 'broad' || k === 'pine' ? 0.85 + rr * 0.45 : 0.9 + rr * 0.3) * (k === 'stone' || k === 'gold' || k === 'iron' ? 0.75 + 0.25 * Math.min(1, r.a / (RT[r.t].amt || 1)) : 1);
        p.set(r.x + 0.5 + (R0() - 0.5) * 0.25, k === 'fish' ? -0.05 + Math.sin(R.time * 2 + ri) * 0.02 : R3.height(r.x + 0.5, r.y + 0.5), r.y + 0.5 + (R0() - 0.5) * 0.25);
        q.setFromAxisAngle(up, rr * 6.28); s.set(sc, sc, sc);
        m.compose(p, q, s); im.setMatrixAt(n, m);
        if (first) { const v = 0.85 + R0() * 0.3; c.setRGB(v, v * (0.95 + R0() * 0.1), v * 0.95); im.setColorAt(n, c); }
      });
      im.instanceMatrix.needsUpdate = true; if (first && im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  },
  // ---------- farm fields ----------
  buildPlots(w) {
    const soil = new THREE.BoxGeometry(0.94, 0.04, 0.94);
    this.plotSoil = new THREE.InstancedMesh(soil, this.stdMat({ color: '#6e4b2a', roughness: 1 }), 600);
    this.plotSoil.frustumCulled = false;
    this.plotSoil.receiveShadow = true; this.plotSoil.count = 0; w.add(this.plotSoil);
    const crop = this.merge([{ g: new THREE.ConeGeometry(0.05, 0.22, 4), m: this.M(0, 0.11, 0), c: '#ffffff' }]);
    this.plotCrop = new THREE.InstancedMesh(crop, this.stdMat({ vertexColors: true, flatShading: true }), 600 * 9);
    this.plotCrop.frustumCulled = false;
    this.plotCrop.castShadow = true; this.plotCrop.count = 0; w.add(this.plotCrop);
  },
  updatePlots() {
    const m = new THREE.Matrix4(), c = new THREE.Color(); let ns = 0, nc = 0;
    for (const f of G.ents) {
      if (f.t !== 'farm' || !f.done || !f.plots) continue;
      if (!R.entVisible(f)) continue;
      const ep = G.players[f.o] ? G.players[f.o].e : 0;
      f.crops = f.crops || [];
      for (let i = 0; i < f.plots.length && ns < 600; i++) {
        const [px, py] = f.plots[i], pz = plotSize(f);
        const cr = f.crops[i] || 0, h = 0.25 + cr * 1.1, ripe = cr > 0.6;
        c.set(ripe ? (ep >= 4 ? '#7fb83a' : '#d8b84a') : cr > 0.2 ? '#5d9a32' : '#7ab84a');
        for (let j = 0; j < pz; j++) for (let k = 0; k < pz && ns < 600; k++) {
          m.makeTranslation(px + k + 0.5, 0.03, py + j + 0.5); this.plotSoil.setMatrixAt(ns++, m);
          for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
            if (nc >= this.plotCrop.instanceMatrix.count) break;
            m.compose(new THREE.Vector3(px + k + 0.2 + a * 0.3, 0.05, py + j + 0.2 + b * 0.3), new THREE.Quaternion(), new THREE.Vector3(1, h, 1));
            this.plotCrop.setMatrixAt(nc, m); this.plotCrop.setColorAt(nc, c); nc++;
          }
        }
      }
    }
    this.plotSoil.count = ns; this.plotCrop.count = nc;
    this.plotSoil.instanceMatrix.needsUpdate = true; this.plotCrop.instanceMatrix.needsUpdate = true;
    if (this.plotCrop.instanceColor) this.plotCrop.instanceColor.needsUpdate = true;
  },
  // ---------- buildings ----------
  // a gable roof as a prism: ridge along x
  gableGeo(w, d, h) {
    const g = new THREE.BufferGeometry();
    const x = w / 2, z = d / 2;
    const v = [
      -x, 0, -z, x, 0, -z, x, h, 0, -x, 0, -z, x, h, 0, -x, h, 0, // back slope
      -x, 0, z, -x, h, 0, x, h, 0, -x, 0, z, x, h, 0, x, 0, z,    // front slope
      x, 0, -z, x, 0, z, x, h, 0,                                 // gable ends
      -x, 0, z, -x, 0, -z, -x, h, 0,
    ];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
    return g;
  },
  hipGeo(w, d, h) { const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1); g.rotateY(Math.PI / 4); g.scale(w, h, d); g.translate(0, h / 2, 0); return g; },
  proto(t, e, ci, lv) {
    const key = t + e + '_' + ci + '_' + (lv || 0);
    let g = this.protos.get(key); if (g) return g;
    const P = [], M = this.M.bind(this), col = COLORS[ci].c, st = BSTYLE[e], s = BT[t].s;
    const box = (w, h, d, x, y, z, c, sh) => P.push({ g: new THREE.BoxGeometry(w, h, d), m: M(x, y + h / 2, z), c, sh: sh == null ? 0.08 : sh });
    const cyl = (r1, r2, h, x, y, z, c, seg) => P.push({ g: new THREE.CylinderGeometry(r1, r2, h, seg || 10), m: M(x, y + h / 2, z), c });
    const cone = (r, h, x, y, z, c, seg) => P.push({ g: new THREE.ConeGeometry(r, h, seg || 12), m: M(x, y + h / 2, z), c, sh: 0.12 });
    const gable = (w, d, h, x, y, z, c, ry) => P.push({ g: this.gableGeo(w, d, h), m: M(x, y, z, 0, ry || 0, 0), c, sh: 0.06 });
    const hip = (w, d, h, x, y, z, c) => P.push({ g: this.hipGeo(w, d, h), m: M(x, y, z), c, sh: 0.06 });
    const dome = (r, x, y, z, c) => P.push({ g: new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), m: M(x, y, z), c });
    const flag = (x, y, z, h) => { cyl(0.02, 0.02, h, x, y, z, '#3a2a1a', 5); box(0.28, 0.16, 0.02, x + 0.15, y + h - 0.18, z, col, 0); };
    const win = (x, y, z, ry, c) => P.push({ g: new THREE.BoxGeometry(0.14, 0.16, 0.03), m: M(x, y, z, 0, ry || 0, 0), c: c || (e >= 3 ? '#ffd890' : e === 5 ? '#7ff0ff' : '#2a1d12'), sh: 0 });
    const door = (x, z, w, h, ry) => P.push({ g: new THREE.BoxGeometry(w, h, 0.04), m: M(x, h / 2, z, 0, ry || 0, 0), c: e === 5 ? '#2fb7d0' : '#3a2412', sh: 0 });
    const wall = st.wl, roofA = st.rl, top = st.top;
    const pad = (r, c) => box(r * 2, 0.04, r * 2, 0, 0, 0, c || (e >= 4 ? '#8c9096' : '#8a7356'), 0.1);
    const crate = (x, z, sz) => box(sz, sz, sz, x, 0, z, '#9a7442', 0.15);
    const barrel = (x, z) => cyl(0.08, 0.08, 0.2, x, 0, z, '#7a5232', 10);
    switch (t) {
      case 'house': {
        pad(0.95, '#7a6a48');
        for (let i = 0; i < 5; i++) box(0.03, 0.16, 0.03, -0.85, 0, -0.1 + i * 0.22, '#6a4a2a', 0); box(0.02, 0.03, 0.95, -0.85, 0.12, 0.34, '#6a4a2a', 0);
        if (e === 0) { cyl(0.42, 0.45, 0.32, 0.15, 0, -0.1, '#8a6a42', 12); cone(0.6, 0.55, 0.15, 0.32, -0.1, '#c9a860', 14); door(0.15, 0.33, 0.14, 0.22); cyl(0.12, 0.13, 0.05, 0.62, 0, 0.62, '#7a7064', 8); box(0.06, 0.08, 0.06, 0.62, 0.05, 0.62, '#ff9a3a', 0); break; }
        const h = 0.42 + Math.min(e, 3) * 0.03;
        box(0.9, h, 0.7, 0.1, 0, -0.1, wall);
        if (e === 2) for (const x of [-0.34, 0.1, 0.54]) box(0.05, h, 0.72, x, 0, -0.1, '#4a3020', 0);
        door(0.25, 0.26, 0.16, 0.26); win(-0.1, h * 0.6, 0.26); win(0.47, h * 0.6, 0.26);
        win(0.56, h * 0.6, -0.1, Math.PI / 2);
        if (e === 4) box(0.95, 0.06, 0.75, 0.1, h, -0.1, '#5a5a5a', 0);
        else if (e === 5) dome(0.36, 0.1, h, -0.1, '#8fe6f2');
        else gable(1.04, 0.84, 0.34, 0.1, h, -0.1, e === 1 ? '#c45a3a' : roofA);
        if (e >= 1 && e <= 4) box(0.1, 0.32, 0.1, -0.15, h, -0.3, e >= 3 ? '#8a5040' : '#7a6a5a', 0.05);
        break;
      }
      case 'store': {
        pad(0.95, e >= 4 ? '#8c9096' : '#8a7356');
        if (e === 0) {
          for (const [x, z] of [[-0.6, -0.4], [0.6, -0.4], [-0.6, 0.4], [0.6, 0.4]]) cyl(0.04, 0.05, 0.5, x, 0, z, '#5a3d1a', 6);
          gable(1.4, 1.0, 0.35, 0, 0.5, 0, '#c9a86a');
          for (let i = 0; i < 4; i++) cyl(0.06, 0.06, 0.55, -0.25 + (i % 2) * 0.1, 0.06 + Math.floor(i / 2) * 0.11, -0.05, '#7a5232', 8);
          for (let i = 0; i < 3; i++) P.push({ g: new THREE.SphereGeometry(0.1, 8, 6), m: M(0.25 + i * 0.12, 0.08, 0.1), c: '#b89a6a' });
          break;
        }
        const h = 0.48 + Math.min(e, 3) * 0.03, wl = e === 4 ? '#8a8e94' : e === 1 ? '#c8a878' : wall;
        box(1.5, h, 0.86, -0.05, 0, -0.15, wl);
        for (let i = -6; i <= 6; i++) box(0.02, h, 0.88, -0.05 + i * 0.115, 0, -0.15, 'rgba(0,0,0,0)' === '' ? wl : new THREE.Color(wl).multiplyScalar(0.85).getStyle(), 0);
        box(0.5, h * 0.8, 0.04, 0.7, 0, 0.1, '#2a1808', 0); // big door on the end
        P.push({ g: new THREE.BoxGeometry(0.04, h * 0.8, 0.5), m: M(0.71, h * 0.4, -0.15), c: '#3a2412', sh: 0 });
        if (e === 5) dome(0.5, -0.05, h, -0.15, '#8fe6f2'); else gable(1.62, 1.0, 0.36, -0.05, h, -0.15, e === 4 ? '#7d858d' : roofA);
        crate(0.75, 0.6, 0.2); crate(0.55, 0.75, 0.16); crate(0.75, 0.6, 0.0001);
        P.push({ g: new THREE.BoxGeometry(0.16, 0.16, 0.16), m: M(0.75, 0.28, 0.6), c: '#8a6438', sh: 0.1 });
        for (let i = 0; i < 3; i++) P.push({ g: new THREE.SphereGeometry(0.1, 8, 6), m: M(-0.4 + i * 0.17, 0.09, 0.6, 0, 0, 0, 1, 0.8, 1), c: '#cdb88c' });
        barrel(0.25, 0.7); barrel(0.42, 0.78);
        box(0.3, 0.12, 0.02, -0.3, h * 0.75, 0.29, col, 0);
        break;
      }
      case 'farm': {
        pad(0.95, '#7d6a46');
        for (let i = 0; i < 3; i++) P.push({ g: new THREE.CylinderGeometry(0.12, 0.12, 0.18, 10), m: M(0.55 + (i % 2) * 0.22, 0.12, 0.55 + Math.floor(i / 2) * 0.2, Math.PI / 2, 0, 0), c: '#d8b860' });
        if (e === 0) {
          for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) cyl(0.03, 0.04, 0.3, x, 0, z, '#5a3d1a', 6);
          box(0.7, 0.3, 0.7, 0, 0.3, 0, '#9a7650'); cone(0.6, 0.45, 0, 0.6, 0, '#c9a860', 12);
          break;
        }
        const wl = e >= 4 ? '#c8ccd2' : '#a8402c';
        box(1.0, 0.48, 0.85, -0.1, 0, -0.1, wl);
        box(0.42, 0.36, 0.03, -0.1, 0, 0.33, e >= 4 ? '#5a6068' : '#6a2214', 0);
        box(0.44, 0.03, 0.035, -0.1, 0.36, 0.34, '#f2ead8', 0);
        gable(1.12, 1.0, 0.42, -0.1, 0.48, -0.1, e >= 4 ? '#6a7078' : '#5a4a3a');
        if (e >= 2) { cyl(0.2, 0.2, 0.95 + e * 0.05, -0.75, 0, 0.45, e >= 4 ? '#dfe3e8' : '#c8b8a0', 14); dome(0.2, -0.75, 0.95 + e * 0.05, 0.45, e >= 4 ? '#b8c0c8' : '#7a3a28'); }
        break;
      }
      case 'tc': {
        pad(1.45, e >= 4 ? '#8c9096' : '#8a7356');
        if (e === 0) {
          cyl(1.0, 1.05, 0.5, 0, 0, 0, '#8a6a42', 16); cone(1.35, 0.9, 0, 0.5, 0, '#c9a860', 18);
          cyl(0.45, 0.45, 0.35, 0, 0.9, 0, '#8a6a42', 12); cone(0.65, 0.6, 0, 1.25, 0, '#d6b766', 14);
          door(0, 0.98, 0.26, 0.34);
          for (let i = 0; i < 3; i++) cyl(0.05, 0.05, 0.9, -1.2, 0, -0.6 + i * 0.4, '#6b4a2b', 6);
          flag(0, 1.8, 0, 0.5); break;
        }
        const h = 0.72;
        box(2.1, h, 2.1, 0, 0, 0, wall);
        for (let i = 0; i < 4; i++) { win(-0.7 + i * 0.47, h * 0.55, 1.06); win(1.06, h * 0.55, -0.7 + i * 0.47, Math.PI / 2); }
        door(0.0, 1.07, 0.32, 0.42);
        box(1.2, 0.55, 1.2, 0, h, 0, shade(wall, 0.05) || wall);
        for (let i = 0; i < 2; i++) { win(-0.25 + i * 0.5, h + 0.3, 0.61); win(0.61, h + 0.3, -0.25 + i * 0.5, Math.PI / 2); }
        if (e === 2) { for (const [x, z] of [[-1.05, -1.05], [1.05, -1.05], [-1.05, 1.05], [1.05, 1.05]]) { cyl(0.2, 0.22, 1.1, x, 0, z, '#9a958c', 10); cone(0.28, 0.4, x, 1.1, z, '#b2452f', 10); } for (let i = 0; i < 8; i++) box(0.14, 0.12, 0.14, -0.9 + i * 0.26, h, 1.02, wall); }
        if (e === 1 || e === 4) box(1.3, 0.06, 1.3, 0, h + 0.55, 0, e === 4 ? '#5a5a5a' : top);
        else if (e === 5) dome(0.75, 0, h + 0.55, 0, '#8fe6f2');
        else hip(1.5, 1.5, 0.55, 0, h + 0.55, 0, roofA);
        if (e === 4) for (let i = 0; i < 3; i++) cyl(0.05, 0.05, h, -0.6 + i * 0.6, 0, 1.08, '#e8e4dc', 8);
        flag(0, h + 0.55 + (e === 5 ? 0.75 : e === 1 || e === 4 ? 0.06 : 0.55), 0, 0.55);
        break;
      }
      case 'bar': {
        pad(1.45, '#8a7356');
        const h = 0.6;
        box(1.9, h, 1.3, -0.1, 0, -0.3, wall);
        for (let i = 0; i < 3; i++) win(-0.6 + i * 0.5, h * 0.6, 0.36);
        door(0.55, 0.36, 0.26, 0.38);
        if (e === 5) dome(0.7, -0.1, h, -0.3, '#8fe6f2'); else if (e === 1 || e === 4) box(2.0, 0.08, 1.4, -0.1, h, -0.3, e === 4 ? '#5a5a5a' : top); else hip(2.1, 1.5, 0.5, -0.1, h, -0.3, roofA);
        // training yard
        for (let i = 0; i < 9; i++) box(0.035, 0.2, 0.035, -1.3 + i * 0.32, 0, 1.3, '#6a4a2a', 0);
        box(2.6, 0.03, 0.03, -0.02, 0.16, 1.3, '#6a4a2a', 0);
        for (const [x, z] of [[0.6, 0.85], [1.0, 1.0]]) { cyl(0.025, 0.025, 0.42, x, 0, z, '#6a4a2a', 5); P.push({ g: new THREE.SphereGeometry(0.09, 8, 6), m: M(x, 0.38, z, 0, 0, 0, 1, 1.3, 1), c: '#d8b860' }); }
        P.push({ g: new THREE.CylinderGeometry(0.16, 0.16, 0.03, 14), m: M(-0.4, 0.3, 1.0, Math.PI / 2, 0, 0), c: '#f2ead8' });
        P.push({ g: new THREE.CylinderGeometry(0.08, 0.08, 0.035, 12), m: M(-0.4, 0.3, 1.01, Math.PI / 2, 0, 0), c: '#c0392b' });
        flag(-0.9, h + 0.1, -0.9, 0.7);
        break;
      }
      case 'fac': {
        pad(1.45, e >= 3 ? '#8c9096' : '#8a7356');
        const h = 0.66;
        box(2.0, h, 1.5, 0, 0, -0.2, wall);
        box(0.7, h * 0.8, 0.04, 0.3, 0, 0.56, '#241c14', 0);
        for (let i = 0; i < 3; i++) win(-0.6 + i * 0.3, h * 0.65, 0.56);
        if (e === 5) dome(0.8, 0, h, -0.2, '#8fe6f2'); else gable(2.12, 1.66, 0.5, 0, h, -0.2, e >= 3 ? '#5f666d' : roofA);
        cyl(0.13, 0.16, e >= 3 ? 1.6 : 1.1, -0.75, 0, -0.65, e >= 3 ? '#8a5040' : '#7a6a5a', 10);
        // crane and gears
        cyl(0.04, 0.05, 1.3, 1.15, 0, -0.9, '#8a6a3a', 6); P.push({ g: new THREE.BoxGeometry(0.9, 0.05, 0.05), m: M(0.8, 1.28, -0.9, 0, 0, -0.35), c: '#8a6a3a', sh: 0 });
        for (let i = 0; i < 3; i++) P.push({ g: new THREE.CylinderGeometry(0.13, 0.13, 0.05, 10), m: M(1.0 - i * 0.3, 0.13, 1.1, Math.PI / 2, 0, 0), c: '#5a4a3a' });
        flag(0.9, h + 0.2, 0.3, 0.5);
        break;
      }
      case 'tower': {
        box(0.75, 0.04, 0.75, 0, 0, 0, '#8a7356', 0.1);
        const h = 1.4;
        if (e === 0) { for (const [x, z] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) cyl(0.04, 0.05, h, x, 0, z, '#6b4a2b', 6); box(0.7, 0.06, 0.7, 0, h, 0, '#8a6a42'); for (let i = 0; i < 6; i++) box(0.04, 0.22, 0.04, -0.3 + i * 0.12, h, 0.32, '#6b4a2b', 0); cone(0.5, 0.35, 0, h + 0.22, 0, '#c9a860', 8); flag(0, h + 0.5, 0, 0.35); break; }
        box(0.62, h, 0.62, 0, 0, 0, wall);
        win(0, h * 0.7, 0.32); win(0.32, h * 0.45, 0, Math.PI / 2); win(0, h * 0.3, 0.32);
        if (e <= 2) for (const [x, z] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) box(0.16, 0.16, 0.16, x, h, z, wall);
        else if (e === 3) hip(0.85, 0.85, 0.45, 0, h, 0, roofA);
        else if (e === 4) box(0.4, 0.14, 0.4, 0, h, 0, '#9a9a9a');
        else { cyl(0.03, 0.03, 0.4, 0, h, 0, '#c8d3de', 6); P.push({ g: new THREE.SphereGeometry(0.1, 10, 8), m: M(0, h + 0.45, 0), c: '#57e8ff' }); }
        box(0.66, 0.06, 0.66, 0, h - 0.25, 0, col, 0);
        if (lv) { const tt = h + (e === 3 ? 0.1 : 0.16); if (lv === 1) box(0.45, 0.06, 0.08, 0.05, tt, 0, '#5a3d22'); else if (lv === 2) { cyl(0.1, 0.12, 0.08, 0, tt, 0, '#4a3a2a'); P.push({ g: new THREE.CylinderGeometry(0.055, 0.07, 0.5, 10), m: M(0.2, tt + 0.1, 0, 0, 0, -1.35), c: '#2a2a2a' }); } else { box(0.4, 0.2, 0.25, 0.05, tt, 0, e >= 5 ? '#dfe6ee' : '#4d5640'); for (let i = 0; i < 3; i++) P.push({ g: new THREE.CylinderGeometry(0.035, 0.035, 0.06, 8), m: M(0.26, tt + 0.06 + i * 0.06, 0, 0, 0, Math.PI / 2), c: e >= 5 ? '#57e8ff' : '#d33' }); } }
        flag(0, h + (e === 3 ? 0.45 : 0.15), 0, 0.45);
        break;
      }
      case 'market': {
        pad(0.95, e >= 4 ? '#8c9096' : '#aa9670');
        box(0.75, 0.45, 0.75, -0.4, 0, -0.4, wall); door(-0.4, -0.02, 0.18, 0.27);
        if (e === 5) dome(0.35, -0.4, 0.45, -0.4, '#8fe6f2'); else gable(0.85, 0.85, 0.3, -0.4, 0.45, -0.4, roofA);
        const stalls = [[0.45, -0.45, '#c0392b'], [0.5, 0.2, '#2c6e9b'], [-0.15, 0.55, '#e0a030']];
        for (const [x, z, sc] of stalls) {
          box(0.4, 0.18, 0.3, x, 0, z, '#8a6438');
          for (const [dx, dz] of [[-0.2, -0.15], [0.2, -0.15], [-0.2, 0.15], [0.2, 0.15]]) cyl(0.015, 0.015, 0.42, x + dx, 0, z + dz, '#5a3d1a', 4);
          P.push({ g: new THREE.BoxGeometry(0.48, 0.03, 0.4), m: M(x, 0.44, z, 0.25, 0, 0), c: sc, sh: 0 });
          for (let i = 0; i < 4; i++) P.push({ g: new THREE.SphereGeometry(0.035, 6, 5), m: M(x - 0.12 + i * 0.08, 0.2, z), c: ['#e0584a', '#f2c84a', '#7ab43a', '#d07a2a'][i] });
        }
        barrel(0.75, 0.6); flag(-0.85, 0.1, 0.0, 0.8);
        break;
      }
      case 'univ': case 'hosp': {
        const hosp = t === 'hosp', wl2 = hosp ? '#f2f0ea' : wall, hh = 0.62;
        pad(0.95, '#aa9a7a');
        box(1.55, hh, 1.2, 0, 0, 0, wl2);
        for (let i = 0; i < 3; i++) { win(-0.45 + i * 0.45, hh * 0.6, 0.61); win(0.78, hh * 0.6, -0.35 + i * 0.35, Math.PI / 2); }
        door(0, 0.62, 0.22, 0.32);
        if (hosp) { box(1.6, 0.08, 1.25, 0, hh, 0, '#e8e4dc'); box(0.06, 0.3, 0.1, 0, hh * 0.55, 0.62, '#dd3333', 0); box(0.3, 0.06, 0.1, 0, hh * 0.65, 0.62, '#dd3333', 0); }
        else if (e === 5) dome(0.55, 0, hh, 0, '#8fe6f2');
        else { gable(1.65, 1.3, 0.35, 0, hh, 0, roofA); dome(0.22, 0.35, hh + 0.2, -0.1, '#d8c070'); }
        flag(0.8, 0.1, 0.7, 0.7);
        break;
      }
      case 'fort': {
        const wl2 = e >= 4 ? '#8c9095' : '#8f877a', hh = 0.85;
        pad(1.45, '#7a7060');
        box(2.3, hh, 2.3, 0, 0, 0, wl2, 0.12);
        for (const [x, z] of [[-1.15, -1.15], [1.15, -1.15], [-1.15, 1.15], [1.15, 1.15]]) { box(0.6, hh + 0.45, 0.6, x, 0, z, shade(wl2, 0.05), 0.1); if (e <= 3) for (const [a2, b2] of [[-0.2, -0.2], [0.2, 0.2], [0.2, -0.2], [-0.2, 0.2]]) box(0.14, 0.14, 0.14, x + a2, hh + 0.45, z + b2, wl2, 0.1); }
        box(1.1, hh + 0.65, 1.1, 0, 0, 0, shade(wl2, 0.08), 0.1);
        if (e === 3) hip(1.4, 1.4, 0.4, 0, hh + 0.65, 0, roofA); else if (e === 5) dome(0.5, 0, hh + 0.65, 0, '#8fe6f2');
        for (let i = 0; i < 3; i++) win(-0.3 + i * 0.3, hh + 0.35, 0.56);
        door(0, 1.16, 0.34, 0.5); flag(0, hh + 0.65 + (e === 3 ? 0.4 : e === 5 ? 0.5 : 0), 0, 0.6);
        break;
      }
      case 'temple': {
        pad(0.95, '#bfae8c');
        box(1.6, 0.12, 1.3, 0, 0, -0.1, '#d8ccb0'); box(1.45, 0.1, 1.15, 0, 0.12, -0.1, '#e4d8bc');
        box(1.0, 0.55, 0.75, 0, 0.22, -0.2, e >= 4 ? '#e8e4dc' : '#e8dcc0');
        for (let i = 0; i < 6; i++) { cyl(0.05, 0.055, 0.55, -0.62 + i * 0.248, 0.22, 0.42, '#f2ead8', 8); cyl(0.05, 0.055, 0.55, -0.62 + i * 0.248, 0.22, -0.62, '#f2ead8', 8); }
        for (let j = 1; j < 4; j++) { cyl(0.05, 0.055, 0.55, -0.62, 0.22, 0.42 - j * 0.26, '#f2ead8', 8); cyl(0.05, 0.055, 0.55, 0.62, 0.22, 0.42 - j * 0.26, '#f2ead8', 8); }
        box(1.45, 0.08, 1.15, 0, 0.77, -0.1, '#e4d8bc');
        if (e === 5) dome(0.55, 0, 0.85, -0.1, '#8fe6f2'); else gable(1.5, 1.2, 0.32, 0, 0.85, -0.1, e >= 3 ? '#9a8a70' : '#c45a3a');
        door(0, 0.18, 0.2, 0.34); flag(0.8, 0.1, 0.7, 0.8);
        break;
      }
      case 'wall': case 'gate': {
        const wl = ['#8a6238', '#8f877a', '#837d72', '#958d7f', '#8c9095', '#b8c2cc'][e], hh = t === 'gate' ? 0.62 : 0.48;
        if (e === 0) { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j += 4) { cyl(0.08, 0.09, hh, i * 0.2, 0, j * 0.1, '#7a5232', 6); cone(0.09, 0.12, i * 0.2, hh, j * 0.1, '#a07a48', 6); } }
        else { box(1.0, hh, 1.0, 0, 0, 0, wl, 0.12); if (e <= 3) for (const [x, z] of [[-0.35, -0.35], [0.35, 0.35], [0.35, -0.35], [-0.35, 0.35]]) box(0.22, 0.14, 0.22, x, hh, z, wl, 0.1); if (e === 5) box(1.02, 0.04, 1.02, 0, hh * 0.6, 0, '#57e8ff', 0); }
        if (t === 'gate') { box(0.5, hh * 0.75, 1.04, 0, 0, 0, e >= 4 ? '#5a6068' : '#4a2e16', 0.05); box(0.04, 0.2, 0.3, 0.53, hh * 0.6, 0, col, 0); }
        break;
      }
      case 'dock': {
        box(2.0, 0.08, 2.0, 0, 0, 0, e >= 4 ? '#8a8e94' : '#9a7442', 0.15);
        for (const [x, z] of [[-0.95, 0.95], [0.95, 0.95], [0.95, -0.95], [0.95, 0.1], [0.1, 0.95]]) cyl(0.05, 0.05, 0.4, x, -0.3, z, '#5a3d1a', 6);
        box(0.85, 0.5, 0.9, -0.45, 0.08, -0.4, e >= 4 ? '#9aa0a8' : wall);
        if (e === 5) dome(0.42, -0.45, 0.58, -0.4, '#8fe6f2'); else gable(0.95, 1.0, 0.3, -0.45, 0.58, -0.4, e >= 4 ? '#6a7078' : roofA);
        cyl(0.04, 0.05, 1.2, 0.55, 0.08, -0.55, '#6b4a2b', 6); P.push({ g: new THREE.BoxGeometry(0.05, 0.05, 0.9), m: M(0.55, 1.2, -0.15, 0.3, 0, 0), c: '#6b4a2b', sh: 0 });
        crate(0.35, 0.55, 0.16); barrel(0.62, 0.68);
        flag(-0.8, 0.08, 0.6, 0.7);
        break;
      }
      case 'airport': {
        pad(1.45, '#7d848b');
        box(2.7, 0.03, 0.7, 0, 0.04, 0.75, '#4a4f55', 0.05);
        for (let i = -4; i <= 4; i++) box(0.18, 0.005, 0.05, i * 0.3, 0.07, 0.75, '#f2f2e8', 0);
        P.push({ g: new THREE.CylinderGeometry(0.55, 0.55, 1.5, 16, 1, false, 0, Math.PI), m: M(-0.5, 0.04, -0.45, 0, 0, Math.PI / 2), c: e === 5 ? '#e8eef4' : '#9aa3ac' });
        box(0.06, 0.5, 1.08, -1.25, 0.04, -0.45, '#5a6068', 0.05);
        cyl(0.13, 0.16, 1.0, 0.95, 0.04, -0.75, e === 5 ? '#eef3f8' : '#c8ccd2', 10);
        cyl(0.24, 0.2, 0.22, 0.95, 1.04, -0.75, '#6fb4d0', 10); cone(0.26, 0.12, 0.95, 1.26, -0.75, '#5a6068', 10);
        flag(1.25, 0.04, 0.2, 0.8);
        break;
      }
      case 'spaceport': {
        pad(1.45, '#9aa3ac');
        cyl(0.62, 0.62, 0.04, 0.45, 0.04, 0.45, '#6f7880', 24); cyl(0.4, 0.4, 0.045, 0.45, 0.04, 0.45, '#ffd35a', 24); cyl(0.36, 0.36, 0.05, 0.45, 0.04, 0.45, '#6f7880', 24);
        box(0.9, 0.55, 1.7, -0.85, 0.04, 0, '#eef3f8', 0.1); dome(0.4, -0.85, 0.59, 0, '#8fe6f2');
        for (let i = 0; i < 3; i++) win(-0.39, 0.38, -0.5 + i * 0.5, Math.PI / 2, '#7ff0ff');
        cyl(0.1, 0.1, 1.6, 0.45, 0.06, 0.45, '#f4f6f8', 12); cone(0.1, 0.35, 0.45, 1.66, 0.45, col, 12);
        for (const a2 of [0, 2.1, 4.2]) box(0.04, 0.35, 0.18, 0.45 + Math.cos(a2) * 0.12, 0.06, 0.45 + Math.sin(a2) * 0.12, col, 0);
        box(0.08, 1.9, 0.08, 0.8, 0.04, 0.45, '#8a929a', 0.05); for (let k = 0; k < 4; k++) box(0.36, 0.04, 0.05, 0.62, 0.4 + k * 0.4, 0.45, '#8a929a', 0);
        flag(-1.2, 0.04, 1.2, 0.8);
        break;
      }
      case 'wonder': {
        pad(1.45, '#bfae8c');
        const tiers = [[2.6, 0.32], [2.0, 0.32], [1.45, 0.32], [0.9, 0.28]];
        const stone = e >= 4 ? ['#e8e4dc', '#d8d4cc'] : ['#d8c49a', '#c8b48a'];
        let y = 0; tiers.forEach(([w, h], i) => { box(w, h, w, 0, y, 0, stone[i % 2], 0.1); y += h; });
        for (let i = 0; i < 9; i++) box(0.4, 0.04, 0.12, 0, i * 0.14, 1.3 - i * 0.09, '#b8a478', 0);
        box(0.5, 0.3, 0.5, 0, y, 0, '#f2d27a'); y += 0.3;
        cone(0.26, 0.55, 0, y, 0, e === 5 ? '#57e8ff' : '#e8c048', 4);
        P.push({ g: new THREE.SphereGeometry(0.08, 10, 8), m: M(0, y + 0.62, 0), c: e === 5 ? '#c8fbff' : '#fff3c0' });
        flag(1.2, 0, -1.2, 1.1); flag(-1.2, 0, 1.2, 1.1);
        break;
      }
    }
    g = this.merge(P);
    this.protos.set(key, g);
    return g;
  },
  bridgeGeo(e, ep) {
    const P = [], M = this.M.bind(this), along = e.t === 'bridge';
    const deck = ep >= 4 ? '#8c939a' : ep >= 2 ? '#a49a88' : '#9a7442', rail = ep >= 4 ? '#5a6168' : ep >= 2 ? '#7d7466' : '#6b4a2b';
    for (const [x, y] of e.tiles) {
      const cx = x + 0.5, cz = y + 0.5;
      P.push({ g: new THREE.BoxGeometry(along ? 1.02 : 0.72, 0.07, along ? 0.72 : 1.02), m: M(cx, 0.1, cz), c: deck, sh: 0.15 });
      for (let k = -2; k <= 2; k++) P.push({ g: new THREE.BoxGeometry(along ? 0.02 : 0.72, 0.075, along ? 0.72 : 0.02), m: M(cx + (along ? k * 0.2 : 0), 0.1, cz + (along ? 0 : k * 0.2)), c: shade(deck, -0.25), sh: 0 });
      for (const sd of [-0.34, 0.34]) {
        P.push({ g: new THREE.BoxGeometry(along ? 1 : 0.04, 0.04, along ? 0.04 : 1), m: M(cx + (along ? 0 : sd), 0.32, cz + (along ? sd : 0)), c: rail, sh: 0 });
        P.push({ g: new THREE.CylinderGeometry(0.025, 0.025, 0.22, 5), m: M(cx + (along ? -0.5 : sd), 0.24, cz + (along ? sd : -0.5)), c: rail });
      }
      P.push({ g: new THREE.CylinderGeometry(0.07, 0.09, 0.5, 8), m: M(cx, -0.17, cz), c: shade(rail, -0.2) });
    }
    return this.merge(P);
  },
  syncBuildings() {
    this.levelGround(false);
    const mat = this.mat('bld', () => this.stdMat({ vertexColors: true, flatShading: true, roughness: 0.8 }));
    const seen = new Set();
    for (const e of G.ents) {
      if (e.k !== 2) continue;
      const vis = R.entVisible(e); if (!vis) continue;
      seen.add(e.id);
      const ep = G.players[e.o] ? G.players[e.o].e : 0, ci = G.players[e.o] ? G.players[e.o].col : 0, lv = e.t === 'tower' ? (e.lv || 0) : 0;
      const key = e.t + ep + '_' + ci + '_' + lv;
      let o = this.bobj.get(e.id);
      if (e.tiles) { // bridges are built from their own tiles
        if (!o) { o = new THREE.Mesh(this.bridgeGeo(e, ep), mat); o.castShadow = true; o.receiveShadow = true; o.userData.key = key; this.scene.add(o); this.bobj.set(e.id, o); }
        const p2 = e.done ? 1 : clamp(e.prog || 0, 0, 1); o.scale.set(1, 0.15 + 0.85 * p2, 1);
        continue;
      }
      if (!o || o.userData.key !== key) {
        if (o) this.scene.remove(o);
        o = new THREE.Mesh(this.proto(e.t, ep, ci, lv), mat);
        o.castShadow = true; o.receiveShadow = true; o.userData.key = key;
        o.position.set(e.x + e.s / 2, 0, e.y + e.s / 2);
        this.scene.add(o); this.bobj.set(e.id, o);
      }
      // rises while under construction
      const p = e.done ? 1 : clamp(e.prog || 0, 0, 1);
      o.scale.set(1, 0.08 + 0.92 * p, 1);
    }
    for (const [id, o] of this.bobj) if (!seen.has(id)) { this.scene.remove(o); this.bobj.delete(id); }
  },
  // ---------- units: one instanced mesh per body part, posed every frame ----------
  buildUnitMeshes(w) {
    const mat = this.mat('unit', () => this.stdMat({ roughness: 0.75 }));
    const matV = this.mat('unitv', () => this.stdMat({ vertexColors: true, roughness: 0.7, flatShading: true }));
    const cap = 1600;
    const mk = (geo, m, n) => { const im = new THREE.InstancedMesh(geo, m || mat, n || cap); im.castShadow = true; im.count = 0; im.frustumCulled = false; w.add(im); return im; };
    const box = (x, y, z, ty) => { const g = new THREE.BoxGeometry(x, y, z); if (ty) g.translate(0, ty, 0); return g; };
    this.U = {
      brim: mk(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 12)),
      tool: mk(box(0.03, 0.5, 0.03, 0.25)),             // from the grip up
      blade: mk(box(0.12, 0.09, 0.025)),
      shield: mk(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 12)),
      sack: mk(new THREE.SphereGeometry(0.09, 8, 6)),
      hbody: mk(new THREE.SphereGeometry(0.5, 14, 10).scale(0.25, 0.27, 0.7)),
      hneck: mk(new THREE.CylinderGeometry(0.05, 0.075, 0.34, 8).translate(0, 0.17, 0)),
      hhead: mk(new THREE.CylinderGeometry(0.035, 0.06, 0.26, 8).rotateX(Math.PI / 2)),
      hleg: mk(new THREE.CylinderGeometry(0.03, 0.04, 0.34, 6).translate(0, -0.17, 0)),
      vbody: mk(box(1, 1, 1)),
      wheel: mk(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 12)),
      barrel: mk(new THREE.CylinderGeometry(0.05, 0.065, 1, 10)),
      proj: null,
      shadow: mk(new THREE.CircleGeometry(0.4, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.16, depthWrite: false })),
    };
    this.U.shadow.castShadow = false;
    this.buildPeople(w, mk);
    // selection rings on the ground
    this.ring = mk(new THREE.RingGeometry(0.22, 0.27, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }), 400);
    this.ring.castShadow = false;
    this.tmp = { m: new THREE.Matrix4(), b: new THREE.Matrix4(), q: new THREE.Quaternion(), v: new THREE.Vector3(), s: new THREE.Vector3(), c: new THREE.Color(), e: new THREE.Euler() };
  },
  buildProj(w) {
    const mat = this.mat('proj', () => new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    this.projMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.03, 0.3), mat, 300); this.projMesh.count = 0; this.projMesh.frustumCulled = false; w.add(this.projMesh);
    this.ballMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 8, 6), mat, 200); this.ballMesh.count = 0; this.ballMesh.frustumCulled = false; w.add(this.ballMesh);
  },
  // put part instance: base matrix * local (translate, rotate xyz, scale)
  put(part, base, x, y, z, rx, ry, rz, sx, sy, sz, col) {
    const im = this.U[part]; if (im.count >= im.instanceMatrix.count) return null;
    const t = this.tmp;
    t.e.set(rx || 0, ry || 0, rz || 0); t.q.setFromEuler(t.e); t.v.set(x, y, z); t.s.set(sx || 1, sy || sx || 1, sz || sx || 1);
    t.m.compose(t.v, t.q, t.s); t.m.premultiply(base);
    im.setMatrixAt(im.count, t.m);
    if (col) { t.c.set(col); im.setColorAt(im.count, t.c); }
    im.count++;
    return t.m;
  },
  // ---------- people: drawn textures for cloth, leather, mail, metal, hair and skin ----------
  peopleMats() {
    if (this.pm) return this.pm;
    const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
    const vn = (x, y, P) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, s = t => t * t * (3 - 2 * t), w = i => P ? ((i % P) + P) % P : i;
      const a = hash(w(xi), yi), b = hash(w(xi + 1), yi), c = hash(w(xi), yi + 1), d = hash(w(xi + 1), yi + 1), u = s(xf), v = s(yf); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
    const T = 256, TAU = Math.PI * 2;
    const make = (fn, tint, nStr, draw) => { // fn(x, y) -> [brightness, height]
      const c = document.createElement('canvas'); c.width = c.height = T; const g = c.getContext('2d'), d = g.createImageData(T, T), H = new Float32Array(T * T);
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const [b, h] = fn(x, y); H[y * T + x] = h; const i = (y * T + x) * 4, v = clamp(b, 0, 1.2) * 255; d.data[i] = Math.min(255, v * tint[0]); d.data[i + 1] = Math.min(255, v * tint[1]); d.data[i + 2] = Math.min(255, v * tint[2]); d.data[i + 3] = 255; }
      g.putImageData(d, 0, 0); if (draw) draw(g);
      const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; if ('colorSpace' in map) map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4; map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter;
      let nm = null;
      if (nStr) { const c2 = document.createElement('canvas'); c2.width = c2.height = T; const g2 = c2.getContext('2d'), d2 = g2.createImageData(T, T), at = (x, y) => H[((y + T) % T) * T + ((x + T) % T)];
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const nx = (at(x - 1, y) - at(x + 1, y)) * nStr, ny = (at(x, y + 1) - at(x, y - 1)) * nStr, l = Math.hypot(nx, ny, 1), i = (y * T + x) * 4; d2.data[i] = 128 + 127 * nx / l; d2.data[i + 1] = 128 + 127 * ny / l; d2.data[i + 2] = 255 / l; d2.data[i + 3] = 255; }
        g2.putImageData(d2, 0, 0); nm = new THREE.CanvasTexture(c2); nm.wrapS = nm.wrapT = THREE.RepeatWrapping; nm.generateMipmaps = true; nm.minFilter = THREE.LinearMipmapLinearFilter; }
      return { map, nm };
    };
    // woven cloth: fine weave, folds that deepen towards the hem, side seams with stitches, hem and collar bands, faded and soiled spots
    const cloth = make((x, y) => {
      const u = x / T, yy = y / T, A = 0.35 + 0.65 * yy;
      const f = (0.6 * Math.sin(TAU * u * 7 + 2.4 * vn(u * 7, yy * 3, 7)) + 0.4 * Math.sin(TAU * u * 13 + 3 * vn(u * 11 + 5, yy * 4, 11))) * A;
      const wv = ((x >> 1) + (y >> 1)) & 1 ? 1 : -1, fib = vn(x * 0.7, y * 0.7, Math.round(T * 0.7)) - 0.5;
      const wv2 = ((x >> 2) + (y >> 2)) & 1 ? 1 : -1;
      let b = 0.84 + 0.2 * f + 0.03 * wv + 0.045 * wv2 + 0.08 * fib + 0.1 * (vn(u * 5, yy * 5, 5) - 0.5) - 0.12 * Math.max(0, yy - 0.7) * vn(u * 9, yy * 9, 9), h = f * 1.3 + 0.12 * wv + 0.1 * wv2 + 0.15 * fib;
      for (const sx of [0.25, 0.75]) { const dd = Math.abs(u - sx) * T; if (dd < 2) { b -= 0.28; h -= 1.2; } else if (dd > 3 && dd < 4.6 && y % 6 < 3) b += 0.12; }
      if (yy > 0.92) { b -= 0.16; h += 0.5; } if (Math.abs(yy - 0.9) * T < 1.2 && x % 5 < 3) b += 0.16;
      if (yy < 0.06) { b -= 0.14; h += 0.5; } if (Math.abs(yy - 0.075) * T < 1.2 && x % 5 < 3) b += 0.14;
      return [b, h];
    }, [1, 1, 1], 1.6);
    // leather: grain, creases and stitching along the edges
    const leather = make((x, y) => {
      const u = x / T, yy = y / T, gr = vn(x * 0.45, y * 0.45, Math.round(T * 0.45)), bl = vn(u * 6, yy * 6, 6), cr = Math.abs(Math.sin(TAU * (yy * 9 + 0.6 * vn(u * 4, yy * 2, 4))));
      let b = 0.74 + 0.16 * (gr - 0.5) + 0.26 * (bl - 0.5) + 0.12 * cr * cr, h = gr * 0.6 + cr * 0.6;
      if ((Math.abs(yy - 0.07) * T < 0.9 || Math.abs(yy - 0.93) * T < 0.9) && x % 6 < 3) { b += 0.18; h += 0.5; }
      return [b, h];
    }, [1, 0.97, 0.92], 1.2);
    // ring mail: rows of linked rings
    const mail = make((x, y) => {
      const cw = 6, ch = 5, row = Math.floor(y / ch), ox = row & 1 ? cw / 2 : 0, cx = ((x + ox) % cw) - cw / 2 + 0.5, cy = (y % ch) - ch / 2 + 0.5, d = Math.hypot(cx, cy * 1.1), ring = Math.abs(d - 1.9);
      const on = ring < 0.9, b = on ? 0.82 + 0.25 * (cy < 0 ? 1 : 0.3) - ring * 0.2 : 0.3;
      return [b + 0.06 * (vn(x * 0.2, y * 0.2, Math.round(T * 0.2)) - 0.5), on ? 1 - ring : 0];
    }, [1, 1, 1], 2.2);
    // worked metal: fine brushing, scratches and dents
    const metal = make((x, y) => {
      const u = x / T, yy = y / T, br = vn(x * 0.3, y * 6, Math.round(T * 0.3)), dn = vn(u * 8, yy * 8, 8);
      let b = 0.88 + 0.08 * (br - 0.5) + 0.08 * (dn - 0.5), h = dn * 0.8;
      const sc = hash(Math.floor(x / 9), Math.floor(y / 23)); if (sc > 0.93 && Math.abs(((x + y * 0.4) % 9) - 4.5) < 0.6) { b += 0.15; h -= 0.4; }
      if (yy > 0.9 || yy < 0.06) b -= 0.08;
      return [b, h];
    }, [1, 1, 1], 1.4);
    // hair: long strands with a sheen
    const hair = make((x, y) => {
      const u = x / T, yy = y / T, st = vn(u * 90, yy * 3 + 0.3 * vn(u * 6, yy, 6), 90), st2 = vn(u * 37 + 3, yy * 2, 37);
      return [0.5 + 0.45 * st * 0.6 + 0.25 * st2 + 0.18 * Math.exp(-Math.pow((yy - 0.28) * 9, 2)) * st, st * 1.2];
    }, [1, 1, 1], 2.0);
    // skin: soft and even, a little warmer in places
    const skinF = (x, y) => [0.97 + 0.05 * (vn(x / 18, y / 18, Math.round(T / 18)) - 0.5) + 0.02 * (hash(x, y) - 0.5), 0];
    const skin = make(skinF, [1, 0.98, 0.96], 0);
    // a face on the head: eye sockets, eyes, brows, nose shading, mouth, cheeks, jaw; the head's front is the middle of the texture
    const HP = this.headProfile(), vOf = hy => { for (let i = 1; i < HP.length; i++) if (HP[i][1] >= hy) { const t = (hy - HP[i - 1][1]) / (HP[i][1] - HP[i - 1][1]); return (i - 1 + t) / (HP.length - 1); } return 1; };
    const fy = hy => (1 - vOf(hy)) * T, cx = T / 2, ex = T * 0.072;
    const face = make(skinF, [1, 0.98, 0.96], 0, g => {
      const blob = (x, y, rx, ry, c) => { g.save(); g.translate(x, y); g.scale(rx, ry); const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1); gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fill(); g.restore(); };
      const ey = fy(0.008), by = fy(0.021), my = fy(-0.034), ny = fy(-0.012);
      blob(cx, fy(-0.062), T * 0.16, T * 0.05, 'rgba(90,50,40,0.22)');            // under the jaw
      for (const s of [-1, 1]) {
        blob(cx + s * ex, ey, T * 0.05, T * 0.035, 'rgba(100,55,45,0.35)');       // eye socket
        blob(cx + s * ex * 1.35, fy(-0.018), T * 0.05, T * 0.035, 'rgba(210,90,80,0.16)'); // cheek
        g.fillStyle = '#f3ece4'; g.beginPath(); g.ellipse(cx + s * ex, ey, T * 0.024, T * 0.009, 0, 0, TAU); g.fill();
        g.fillStyle = '#3a2618'; g.beginPath(); g.arc(cx + s * ex - s * 1, ey + 0.5, T * 0.009, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(40,24,16,0.85)'; g.lineWidth = 1.6; g.beginPath(); g.ellipse(cx + s * ex, ey + 1, T * 0.026, T * 0.012, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
        g.strokeStyle = 'rgba(45,28,18,0.8)'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx + s * ex * 0.55, by + 2); g.quadraticCurveTo(cx + s * ex, by - 3, cx + s * ex * 1.5, by + 1.5); g.stroke();
        blob(cx + s * 4.5, ny, T * 0.012, T * 0.03, 'rgba(110,60,45,0.3)');      // beside the nose
      }
      g.fillStyle = 'rgba(150,70,60,0.75)'; g.beginPath(); g.ellipse(cx, my, T * 0.03, T * 0.007, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(80,35,30,0.8)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx - T * 0.03, my); g.quadraticCurveTo(cx, my + 2, cx + T * 0.03, my); g.stroke();
      blob(cx, my + 7, T * 0.02, T * 0.01, 'rgba(100,50,40,0.2)');
      for (const s of [0, T]) blob(s === 0 ? T * 0.0 + 1 : T - 1, fy(0.0), T * 0.03, T * 0.05, 'rgba(120,60,50,0.25)'); // behind the ears
    });
    const M = (o) => new THREE.MeshStandardMaterial(o);
    const nv = (s) => new THREE.Vector2(s, s);
    this.pm = {
      cloth: M({ map: cloth.map, normalMap: cloth.nm, normalScale: nv(1.3), roughness: 0.93, metalness: 0 }),
      clothD: M({ map: cloth.map, normalMap: cloth.nm, normalScale: nv(1.3), roughness: 0.93, metalness: 0, side: THREE.DoubleSide }),
      leather: M({ map: leather.map, normalMap: leather.nm, normalScale: nv(0.7), roughness: 0.62, metalness: 0.05 }),
      leatherD: M({ map: leather.map, normalMap: leather.nm, normalScale: nv(0.7), roughness: 0.62, metalness: 0.05, side: THREE.DoubleSide }),
      mail: M({ map: mail.map, normalMap: mail.nm, normalScale: nv(1.2), roughness: 0.42, metalness: 0.55 }),
      metal: M({ map: metal.map, normalMap: metal.nm, normalScale: nv(0.5), roughness: 0.32, metalness: 0.6 }),
      paint: M({ map: metal.map, normalMap: metal.nm, normalScale: nv(0.4), roughness: 0.55, metalness: 0.1 }),
      hair: M({ map: hair.map, normalMap: hair.nm, normalScale: nv(1), roughness: 0.58, metalness: 0 }),
      skin: M({ map: skin.map, roughness: 0.72, metalness: 0 }),
      face: M({ map: face.map, roughness: 0.72, metalness: 0 }),
    };
    return this.pm;
  },
  // the head's outline from the chin up, turned round its axis: a narrower jaw and chin than the skull
  headProfile() { return [[0, -0.066], [0.021, -0.064], [0.035, -0.057], [0.046, -0.042], [0.053, -0.024], [0.057, -0.006], [0.0595, 0.012], [0.059, 0.03], [0.054, 0.047], [0.044, 0.06], [0.027, 0.069], [0, 0.072]]; },
  limbGeo(L, r1, r2, bulge) { // a tapered limb with rounded ends, hanging down from its joint
    const pts = [[0, 0], [r1 * 0.75, -0.012], [r1, -0.035]];
    if (bulge) pts.push([r1 * bulge, -L * 0.32]);
    pts.push([r2 * 1.02, -L + 0.03], [r2 * 0.75, -L + 0.008], [0, -L]);
    return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 9);
  },
  buildPeople(w, mk) {
    const pm = this.peopleMats(), V = (a) => a.map(([x, y]) => new THREE.Vector2(x, y));
    const torso = V([[0.078, 0], [0.083, 0.03], [0.094, 0.075], [0.104, 0.12], [0.106, 0.145], [0.094, 0.163], [0.062, 0.177], [0.03, 0.183], [0, 0.185]]);
    const P = (geo, m, n) => mk(geo, m, n);
    const n2 = 3400;
    Object.assign(this.U, {
      torsoC: P(new THREE.LatheGeometry(torso, 14), pm.cloth),
      torsoM: P(new THREE.LatheGeometry(torso, 14), pm.mail),
      torsoP: P(new THREE.LatheGeometry(torso, 14), pm.metal),
      vestC: P(new THREE.LatheGeometry(V([[0.084, -0.01], [0.088, 0.03], [0.099, 0.075], [0.109, 0.12], [0.11, 0.145], [0.098, 0.162]]), 12, 0.42, Math.PI * 2 - 0.84), pm.clothD),
      vestL: P(new THREE.LatheGeometry(V([[0.084, -0.01], [0.088, 0.03], [0.099, 0.075], [0.109, 0.12], [0.11, 0.145], [0.098, 0.162]]), 12, 0.42, Math.PI * 2 - 0.84), pm.leatherD),
      hipsC: P(new THREE.LatheGeometry(V([[0, -0.07], [0.04, -0.066], [0.075, -0.05], [0.092, -0.02], [0.09, 0.02], [0.08, 0.09]]), 12), pm.cloth),
      skirtC: P(new THREE.CylinderGeometry(0.084, 0.106, 1, 16, 1, true).translate(0, -0.5, 0), pm.clothD),
      skirtL: P(new THREE.CylinderGeometry(0.084, 0.106, 1, 16, 1, true).translate(0, -0.5, 0), pm.leatherD),
      cloakC: P(new THREE.CylinderGeometry(0.1, 0.16, 1, 12, 3, true, Math.PI - 1.35, 2.7).translate(0, -0.5, 0), pm.clothD),
      apronL: P(new THREE.CylinderGeometry(0.098, 0.11, 1, 8, 1, true, -0.7, 1.4).translate(0, -0.5, 0), pm.leatherD),
      apronC: P(new THREE.CylinderGeometry(0.098, 0.11, 1, 8, 1, true, -0.7, 1.4).translate(0, -0.5, 0), pm.clothD),
      strapC: P(new THREE.BoxGeometry(1, 1, 1), pm.cloth),
      strapL: P(new THREE.BoxGeometry(1, 1, 1), pm.leather),
      beltL: P(new THREE.CylinderGeometry(0.086, 0.086, 0.024, 16, 1, true), pm.leatherD),
      buckle: P(new THREE.BoxGeometry(0.022, 0.02, 0.008), pm.metal),
      pouchL: P(new THREE.BoxGeometry(0.04, 0.045, 0.025), pm.leather),
      thighC: P(this.limbGeo(0.205, 0.056, 0.042, 1.02), pm.cloth, n2), thighS: P(this.limbGeo(0.205, 0.056, 0.042, 1.02), pm.skin, n2),
      shinC: P(this.limbGeo(0.205, 0.043, 0.03, 1.1), pm.cloth, n2), shinS: P(this.limbGeo(0.205, 0.043, 0.03, 1.1), pm.skin, n2), shinM: P(this.limbGeo(0.205, 0.045, 0.032, 1.1), pm.metal, n2),
      uarmC: P(this.limbGeo(0.165, 0.042, 0.033, 1.05), pm.cloth, n2), uarmS: P(this.limbGeo(0.165, 0.04, 0.031, 1.05), pm.skin, n2), uarmM: P(this.limbGeo(0.165, 0.043, 0.034, 1.05), pm.mail, n2),
      farmC: P(this.limbGeo(0.15, 0.034, 0.027, 1.08), pm.cloth, n2), farmS: P(this.limbGeo(0.15, 0.032, 0.025, 1.08), pm.skin, n2),
      cuffC: P(new THREE.CylinderGeometry(0.044, 0.044, 0.03, 10, 1, true), pm.clothD, n2),
      bootL: P(new THREE.SphereGeometry(0.04, 9, 6).scale(0.95, 0.72, 1.75).translate(0, 0.012, 0.03), pm.leather, n2),
      footS: P(new THREE.SphereGeometry(0.035, 8, 5).scale(0.95, 0.6, 1.75).translate(0, 0.01, 0.03), pm.skin, n2),
      shaftL: P(new THREE.CylinderGeometry(0.039, 0.035, 0.11, 9), pm.leather, n2),
      handS: P(new THREE.SphereGeometry(0.03, 8, 6).scale(0.85, 1.15, 0.65), pm.skin, n2),
      neckS: P(new THREE.CylinderGeometry(0.026, 0.03, 0.05, 8), pm.skin),
      head: P(new THREE.LatheGeometry(V(this.headProfile()), 16, Math.PI), pm.face),
      noseS: P(new THREE.ConeGeometry(0.011, 0.028, 4).rotateX(Math.PI / 2 + 0.35).translate(0, 0, 0.012), pm.skin),
      earS: P(new THREE.SphereGeometry(0.014, 6, 5).scale(0.45, 1.1, 0.8), pm.skin, n2),
      hairH: P(new THREE.SphereGeometry(0.066, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), pm.hair),
      hairB: P(new THREE.SphereGeometry(0.05, 10, 7), pm.hair),
      beardH: P(new THREE.SphereGeometry(0.05, 10, 6, Math.PI * 0.62, Math.PI * 0.76, Math.PI * 0.45, Math.PI * 0.4), pm.hair),
      helmM: P(new THREE.SphereGeometry(0.071, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), pm.metal),
      helmP: P(new THREE.SphereGeometry(0.071, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), pm.paint),
      hatC: P(new THREE.SphereGeometry(0.069, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.56), pm.cloth),
      brimC: P(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 16), pm.cloth),
      brimM: P(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 16), pm.metal),
      tricorn: P(new THREE.CylinderGeometry(0.115, 0.1, 0.035, 3), pm.cloth),
      visor: P(new THREE.SphereGeometry(0.073, 12, 6, Math.PI * 0.6, Math.PI * 0.8, Math.PI * 0.32, Math.PI * 0.2), new THREE.MeshStandardMaterial({ color: '#7fd8ff', roughness: 0.12, metalness: 0.4, emissive: '#0a3a50' })),
      pauldM: P(new THREE.SphereGeometry(0.05, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), pm.metal, n2),
      pauldP: P(new THREE.SphereGeometry(0.05, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), pm.paint, n2),
      deltC: P(new THREE.SphereGeometry(0.044, 9, 6), pm.cloth, n2), deltS: P(new THREE.SphereGeometry(0.041, 9, 6), pm.skin, n2), deltM: P(new THREE.SphereGeometry(0.045, 9, 6), pm.mail, n2),
    });
  },
  // what each person wears, layer by layer: shirt or armour, sleeves, trousers or bare legs, boots, a tunic skirt, vest, apron, tabard, cloak, belt, and the hat
  outfit(d, ci, id) {
    const col = COLORS[ci].c, e = d.e || 0, r = d.role, v = (id * 2654435761 >>> 0) % 1000 / 1000;
    const tone = c => shade(c, (v - 0.5) * 0.14), earth = ['#6a5038', '#5a4632', '#7a6448', '#4a3a2a', '#6e5a40'][id % 5];
    const o = { top: col, topM: 'C', sleeve: col, fore: col, legs: earth, shin: earth, boot: '#3a2616', shaft: false, skirt: null, vest: null, apron: null, tab: null, cloak: null, belt: '#4a3420', pouch: false, straps: null, gear: 'hair', hatC: '#3a2c1e', paul: null, beard: false, hair: true };
    if (r === 'wrk') {
      o.gear = workerGear(e); o.beard = e <= 3 && id % 3 === 0; o.pouch = e >= 1;
      if (e === 0) Object.assign(o, { top: tone(col), sleeve: null, fore: null, legs: null, shin: null, boot: null, skirt: { c: '#8b6a44', len: 0.15, m: 'L' }, vest: { c: '#8b6a44', m: 'L' }, belt: '#5a3d22', pouch: false });
      else if (e === 1) Object.assign(o, { top: tone('#eadfc4'), sleeve: tone('#eadfc4'), fore: null, legs: null, shin: null, boot: '#8a5a30', skirt: { c: tone('#e2d6b8'), len: 0.2 }, belt: col, tab: { c: col, w: 0.05 }, hatC: col });
      else if (e === 2) Object.assign(o, { top: tone(col), sleeve: tone(shade(col, -0.1)), fore: tone(shade(col, -0.1)), skirt: { c: tone(col), len: 0.12 }, apron: { c: '#8a6a44', len: 0.36, m: 'L' }, shaft: true, hatC: '#7a5a36' });
      else if (e === 3) Object.assign(o, { top: tone('#efe8d8'), sleeve: '#efe8d8', fore: '#efe8d8', vest: { c: col, m: 'C' }, legs: '#4a3c2c', shin: '#4a3c2c', boot: '#2a1d12', shaft: true, hatC: '#3a2c1e' });
      else if (e === 4) Object.assign(o, { top: tone(col), sleeve: tone(col), fore: null, legs: '#34548a', shin: '#34548a', apron: { c: '#3a5e96', len: 0.2, m: 'C', bib: true }, straps: '#2e4c7a', boot: '#2a2420', shaft: true, belt: null, hatC: '#f0c020' });
      else Object.assign(o, { top: '#e6edf4', topM: 'C', sleeve: '#e6edf4', fore: '#e6edf4', legs: '#c8d2dc', shin: '#c8d2dc', boot: '#8a96a2', shaft: true, tab: { c: col, w: 0.06, side: true }, belt: '#8a96a2' });
      return o;
    }
    const s = (SOLDIER[r] || SOLDIER.inf)[e] || SOLDIER.inf[0];
    o.gear = s.gear; o.beard = e <= 3 && id % 4 === 0; o.legs = o.shin = s.pants;
    if (r === 'prs' || r === 'prp') { Object.assign(o, { top: s.body, sleeve: s.body, fore: s.body, skirt: { c: s.body, len: 0.4 }, belt: e >= 4 ? null : col, tab: e >= 4 ? null : { c: col, w: 0.045 }, boot: '#3a2a1a', hatC: shade(s.body, -0.08) }); if (e >= 4 && r === 'prs') o.tab = { c: '#d33', w: 0.04 }; return o; }
    if (e === 0) { Object.assign(o, { top: tone(col), sleeve: null, fore: null, legs: null, shin: null, boot: null, skirt: { c: '#8b6b44', len: 0.16, m: 'L' }, vest: r === 'inf' || r === 'hro' ? { c: '#8b6b44', m: 'L' } : null, cloak: r === 'hro' ? '#6a4e2e' : null, belt: '#5a3d22', hatC: '#8b6b44' }); return o; }
    if (e === 1) {
      if (r === 'rng') Object.assign(o, { top: tone(col), sleeve: tone(col), fore: null, legs: null, shin: null, boot: '#8a5a30', skirt: { c: '#d8c8a0', len: 0.16 }, straps: '#5a3d22', hatC: '#4f7d3a' });
      else Object.assign(o, { top: '#c8964a', topM: 'P', sleeve: col, fore: null, legs: null, shin: '#c8964a', shinM: true, boot: '#8a5a30', skirt: { c: col, len: 0.15 }, belt: '#6a4420', paul: r === 'pik' ? null : '#c8964a', cloak: r === 'hro' ? col : null, hatC: '#d1a443' });
      return o;
    }
    if (e === 2) {
      if (r === 'rng') Object.assign(o, { top: tone(col), vest: { c: '#5a4228', m: 'L' }, legs: '#4a4a3c', shin: '#4a4a3c', shaft: true, skirt: { c: tone(col), len: 0.1 }, straps: '#3a2a1a' });
      else if (r === 'pik') Object.assign(o, { top: tone(col), sleeve: tone(shade(col, -0.08)), fore: tone(shade(col, -0.08)), skirt: { c: tone(col), len: 0.14 }, legs: '#5a4a38', shin: '#5a4a38', shaft: true, straps: null });
      else Object.assign(o, { top: '#8d949b', topM: 'M', sleeve: '#8d949b', sleeveM: true, fore: '#6e7780', tab: { c: col, w: 0.15, long: true }, legs: '#4a5058', shin: '#7d858c', shinM: true, shaft: false, paul: '#a8b1ba', cloak: r === 'hro' ? col : null });
      return o;
    }
    if (e === 3) { Object.assign(o, { top: col, sleeve: col, fore: col, skirt: { c: col, len: 0.2, coat: true }, legs: '#e8e2d0', shin: '#e8e2d0', boot: '#1a1612', shaft: true, straps: '#f2efe6', belt: '#f2efe6', hatC: '#23201c', cloak: r === 'hro' ? shade(col, -0.2) : null }); return o; }
    if (e === 4) { Object.assign(o, { top: col, sleeve: col, fore: col, legs: '#4a5438', shin: '#4a5438', boot: '#22201c', shaft: true, straps: '#3a3a2a', belt: '#3a3a2a', pouch: true, vest: r === 'hro' ? { c: '#3c4430', m: 'C' } : null, hatC: '#56633e' }); return o; }
    Object.assign(o, { top: '#dfe6ee', topM: 'P', sleeve: '#dfe6ee', fore: '#dfe6ee', legs: '#b8c4d0', shin: '#dfe6ee', shinM: true, boot: '#8a96a2', shaft: true, tab: { c: col, w: 0.07 }, paul: col, paulP: true, belt: '#6a7684', hatC: '#eef3f8' });
    return o;
  },
  human(base, d, ci, anim, ph, act, carry, ride, id) {
    const o = this.outfit(d, ci, id || 0), SK = this.skin || '#e5b48c', HC = this.hair, near = this.near, e = d.e || 0;
    let la = 0.05, ra = 0.05, ll = 0, rl = 0, bob = 0, lean = 0, toolA = null, lk = 0.06, rk = 0.06, le = -0.22, re = -0.22;
    if (ride) { ll = -1.35; rl = -1.35; lk = rk = 1.45; }
    else if (anim === 1) { const s = Math.sin(ph); ll = s * 0.55; rl = -s * 0.55; lk = 0.1 + Math.max(0, s) * 0.85; rk = 0.1 + Math.max(0, -s) * 0.85; la = -s * 0.45; ra = s * 0.45; le = -0.3 - Math.max(0, -s) * 0.3; re = -0.3 - Math.max(0, s) * 0.3; bob = Math.abs(Math.cos(ph)) * 0.025; lean = 0.06; }
    if (anim === 3) {
      const s = Math.sin(ph);
      if (act === 'food') { lean = 0.45; ra = -0.9 + s * 0.3; la = -0.6; re = le = -0.5; lk = rk = 0.4; }
      else if (act === 'farm') { lean = 0.25; ra = -1.2 + s * 0.6; la = -0.45; re = -0.4; le = -0.9; lk = rk = 0.25; }
      else { ra = -1.6 + s * 1.4; re = -0.6 + s * 0.4; la = -0.3; le = -1.1; lean = 0.1 + Math.max(0, s) * 0.15; lk = rk = 0.15; }
      toolA = act;
    }
    if (anim === 2) { const s = Math.sin(ph * 2); ra = -1.4 + s * 1.0; re = -0.3 + s * 0.3; la = -0.3; le = -0.9; lean = 0.12; lk = 0.2; rk = 0.35; ll = -0.25; rl = 0.2; }
    const y0 = ride ? 0.36 : 0, hipY = y0 + 0.44 + bob;
    // legs: thigh, shin, boot or bare foot
    for (const [x, a2, k2] of [[-0.052, ll, lk], [0.052, rl, rk]]) {
      const th = this.put(o.legs ? 'thighC' : 'thighS', base, x, hipY, 0, a2, 0, 0, 1, 1, 1, o.legs || SK); if (!th) continue;
      const sh = this.put(o.shinM ? 'shinM' : o.shin ? 'shinC' : 'shinS', th.clone(), 0, -0.2, 0, k2, 0, 0, 1, 1, 1, o.shin || SK); if (!sh) continue;
      const foot = sh.clone();
      if (o.shaft && o.boot) this.put('shaftL', foot, 0, -0.14, 0, 0, 0, 0, 1, 1, 1, o.boot);
      this.put(o.boot ? 'bootL' : 'footS', foot, 0, -0.205, 0, ride ? -k2 - a2 + 0.6 : -k2 - a2, 0, 0, 1, 1, 1, o.boot || SK);
    }
    const t = this.tmp, tb = new THREE.Matrix4();
    t.e.set(lean, 0, 0); t.q.setFromEuler(t.e); tb.compose(t.v.set(0, hipY + 0.09, 0), t.q, t.s.set(1, 1, 1)); tb.premultiply(base);
    this.put('hipsC', base, 0, hipY, 0, 0, 0, 0, 1.08, 1, 0.78, o.legs || o.top);
    // body: shirt, mail or plate, a little wider than deep
    this.put(o.topM === 'M' ? 'torsoM' : o.topM === 'P' ? 'torsoP' : 'torsoC', tb, 0, 0, 0, 0, 0, 0, 1.2, 1, 0.74, o.top);
    if (o.vest) this.put(o.vest.m === 'L' ? 'vestL' : 'vestC', tb, 0, 0, 0, 0, 0, 0, 1.2, 1, 0.76, o.vest.c);
    // tunic skirt or coat tails, apron, tabard, cloak
    if (o.skirt) { const len = ride ? Math.min(o.skirt.len, 0.1) : o.skirt.len; this.put(o.skirt.m === 'L' ? 'skirtL' : 'skirtC', tb, 0, 0.0, 0, -lean * 0.6, 0, 0, 1.2 * (o.skirt.coat ? 1.04 : 1), len, 0.82, o.skirt.c); }
    if (o.apron) this.put(o.apron.m === 'L' ? 'apronL' : 'apronC', tb, 0, o.apron.bib ? 0.15 : 0.03, 0.002, -lean * 0.4, 0, 0, 1.2, o.apron.len, 0.8, o.apron.c);
    if (o.tab) {
      const len = (o.tab.long ? 0.36 : 0.26) - (ride ? 0.1 : 0);
      for (const z of o.tab.side ? [0.082] : [0.083, -0.083]) this.put('strapC', tb, o.tab.side ? -0.05 : 0, 0.16 - len / 2, z, 0, 0, 0, o.tab.w, len, 0.006, o.tab.c);
    }
    if (o.cloak && !ride) this.put('cloakC', tb, 0, 0.165, -0.008, 0.08 + lean * 0.3, 0, 0, 1.05, 0.52 - (anim === 1 ? 0.03 : 0), 0.85, o.cloak);
    if (o.straps) { for (const s of [-1, 1]) this.put('strapL', tb, s * 0.035, 0.09, 0.0, 0, 0, s * 0.45, 0.016, 0.23, 0.17, o.straps); }
    if (o.belt) { this.put('beltL', tb, 0, 0.005, 0, 0, 0, 0, 1.25, 1, 0.84, o.belt); if (!this.far) this.put('buckle', tb, 0, 0.005, 0.073, 0, 0, 0, 1, 1, 1, '#c9b27a'); }
    if (o.pouch && !this.far) this.put('pouchL', tb, 0.085, -0.015, 0.03, 0, 0.5, 0, 1, 1, 1, '#6a4a2a');
    // neck and head
    this.put('neckS', tb, 0, 0.19, 0.003, 0, 0, 0, 1, 1, 1, SK);
    const hb = new THREE.Matrix4().makeTranslation(0, 0.272, 0.01).premultiply(tb);
    this.put('head', hb, 0, 0, 0, 0, 0, 0, 0.86, 1, 1, SK);
    if (!this.far) this.put('noseS', hb, 0, -0.008, 0.052, 0, 0, 0, 1, 1, 1, SK);
    if (near) for (const s of [-1, 1]) this.put('earS', hb, s * 0.05, 0.002, -0.004, 0, 0, 0, 1, 1, 1, shade(SK, -0.05));
    const g = o.gear, longH = (id || 0) % 4 === 1;
    const hairCap = () => { this.put('hairH', hb, 0, 0.004, -0.006, -0.32, 0, 0, 0.93, 1.06, 1.06, HC); if (longH) this.put('hairB', hb, 0, -0.04, -0.035, 0.15, 0, 0, 1.05, 1.25, 0.7, HC); else this.put('hairB', hb, 0, -0.012, -0.03, 0, 0, 0, 0.95, 0.8, 0.75, HC); };
    if (o.beard) this.put('beardH', hb, 0, -0.012, 0.0, 0, 0, 0, 0.95, 1, 1.12, HC);
    if (g === 'band' || g === 'hair' || g === 'wild') { hairCap(); if (g === 'wild') this.put('hairB', hb, 0, 0.03, -0.01, 0, 0, 0, 1.4, 0.95, 1.35, HC); if (g === 'band') this.put('cuffC', hb, 0, 0.026, -0.003, -0.15, 0, 0, 1.4, 0.7, 1.55, o.hatC); }
    else if (g === 'hood') { this.put('hatC', hb, 0, -0.012, -0.012, -0.35, 0, 0, 1.0, 1.35, 1.12, o.hatC); this.put('cloakC', tb, 0, 0.19, 0.0, 0.05, 0, 0, 0.7, 0.07, 0.75, o.hatC); }
    else if (g === 'fur') { this.put('hairH', hb, 0, 0.012, 0, 0, 0, 0, 1.12, 1.05, 1.15, o.hatC); hairCap(); }
    else if (g === 'cap') { hairCap(); this.put('hatC', hb, 0, 0.02, 0, -0.12, 0, 0, 1.03, 0.75, 1.05, o.hatC); this.put('brimC', hb, 0, 0.022, 0.045, 0.15, 0, 0, 0.55, 1, 0.5, o.hatC); }
    else if (g === 'tricorn') { hairCap(); this.put('tricorn', hb, 0, 0.042, 0, 0, Math.PI, 0, 1, 1, 1, o.hatC); this.put('hatC', hb, 0, 0.035, 0, 0, 0, 0, 0.9, 0.6, 0.9, o.hatC); }
    else if (g === 'hard') { hairCap(); this.put('helmP', hb, 0, 0.016, 0, 0, 0, 0, 1, 0.95, 1, o.hatC); this.put('brimC', hb, 0, 0.024, 0.01, 0.05, 0, 0, 0.85, 1, 0.95, o.hatC); }
    else if (g === 'helmet') { this.put('helmP', hb, 0, 0.008, -0.004, 0, 0, 0, 1.06, 1.05, 1.08, o.hatC); this.put('brimC', hb, 0, 0.012, 0, 0, 0, 0, 0.8, 1, 0.82, shade(o.hatC, -0.1)); }
    else if (g === 'bronze' || g === 'steel') { this.put('helmM', hb, 0, 0.004, -0.004, 0, 0, 0, 1.0, 1.1, 1.06, g === 'bronze' ? '#d1a443' : '#a8b1ba'); this.put('brimM', hb, 0, 0.006, 0, 0, 0, 0, 0.72, 1, 0.76, g === 'bronze' ? '#b88a38' : '#8d969f'); if (g === 'bronze') this.put('hairB', hb, 0, 0.085, -0.01, 0.2, 0, 0, 0.35, 0.7, 1.4, '#9a2a1a'); }
    else if (g === 'visor') { this.put('helmP', hb, 0, 0.006, -0.004, 0, 0, 0, 1.03, 1.12, 1.08, o.hatC); this.put('visor', hb, 0, 0, 0, 0, 0, 0, 1, 1, 1, '#ffffff'); }
    else hairCap();
    // arms: shoulder, upper arm, forearm, hand
    const pa = o.sleeveM ? 'uarmM' : o.sleeve ? 'uarmC' : 'uarmS', fa = o.fore ? 'farmC' : 'farmS';
    const arm = (x, a2, el, zr) => {
      if (!this.far) this.put(o.sleeveM ? 'deltM' : o.sleeve ? 'deltC' : 'deltS', tb, x * 0.93, 0.142, -0.004, 0, 0, 0, 1, 1, 1, o.sleeve || SK);
      if (o.paul) this.put(o.paulP ? 'pauldP' : 'pauldM', tb, x * 0.95, 0.152, -0.004, 0, 0, x > 0 ? -0.35 : 0.35, 1.25, 1, 1.15, o.paul);
      const up = this.put(pa, tb, x, 0.145, -0.004, a2, 0, zr, 1, 1, 1, o.sleeve || SK); if (!up) return null;
      const l0 = this.put(fa, up.clone(), 0, -0.158, 0, el, 0, 0, 1, 1, 1, o.fore || SK); if (!l0) return null; const lo = l0.clone();
      if (o.fore && e >= 2 && !this.far) this.put('cuffC', lo, 0, -0.13, 0, 0, 0, 0, 0.72, 0.8, 0.72, shade(o.fore, -0.12));
      const hm = lo.clone(); this.put('handS', hm, 0, -0.165, 0, 0, 0, 0, 1, 1, 1, SK); return hm;
    };
    const rH = arm(0.122, ra, re, 0.09); arm(-0.122, la, le, -0.09);
    if (!rH) return;
    const hand = new THREE.Matrix4().makeTranslation(0, -0.165, 0).premultiply(rH);
    if (d.role === 'wrk') {
      if (toolA && toolA !== 'food') {
        const tl = this.put('tool', hand, 0, 0, 0, Math.PI / 2, 0, 0, 1, toolA === 'build' ? 0.6 : 1, 1, '#7a5432');
        if (tl) { const head = new THREE.Matrix4().makeTranslation(0, toolA === 'build' ? 0.3 : 0.48, 0).premultiply(tl); this.put('blade', head, 0, 0, 0, 0, 0, 0, toolA === 'farm' ? 0.6 : 1, 1, 1, toolA === 'wood' ? '#c7ced5' : '#9aa1a7'); }
      } else if (anim !== 1 && !carry) { this.put('tool', hand, 0, 0, 0, 2.6, 0, 0, 1, 0.8, 1, '#7a5432'); }
      if (carry) this.put('sack', tb, 0, 0.18, -0.15, 0, 0, 0, 1, 1, 1, carry === 'wood' ? '#8a5a32' : carry === 'gold' ? '#f5c518' : carry === 'stone' ? '#a8a49c' : '#c0392b');
      if (toolA === 'food') this.put('sack', base, 0.12, 0.22, 0.12, 0, 0, 0, 1.1, 0.8, 1.1, '#a2783e');
      return;
    }
    // soldiers
    // soldiers keep e (the epoch) from above
    if (d.role === 'prs' || d.role === 'prp') { const tl = this.put('tool', hand, 0, -0.15, 0, 0.2, 0, 0, 1.2, 1.9, 1.2, '#6e4b2a'); if (tl) this.put('sack', new THREE.Matrix4().makeTranslation(0, 0.95, 0).premultiply(tl), 0, 0, 0, 0, 0, 0, 0.6, 0.6, 0.6, d.role === 'prp' ? '#5ab0ff' : e >= 4 ? '#ff4040' : '#ffe27a'); return; }
    if (d.role === 'pik') {
      if (e === 4) { const tl = this.put('tool', hand, 0, -0.12, 0, Math.PI / 2, 0, 0, 3.4, 1.0, 3.4, '#4a5438'); if (tl) this.put('sack', new THREE.Matrix4().makeTranslation(0, 0.52, 0).premultiply(tl), 0, 0, 0, 0, 0, 0, 0.75, 1.1, 0.75, '#7a2a1a'); return; }
      const tl = this.put('tool', hand, 0, -0.25, 0, anim === 2 ? Math.PI / 2 - 0.2 : 0.35, 0, 0, 1.1, e === 3 ? 3.2 : 2.6, 1.1, e === 5 ? '#c3cfdb' : '#6e4b2a');
      if (tl) { const hd = new THREE.Matrix4().makeTranslation(0, 0.5, 0).premultiply(tl); this.put('blade', hd, 0, 0, 0, 0, 0, Math.PI / 4, 0.35, 0.6, 1, e === 5 ? '#57e8ff' : '#c3cbd2'); }
      if (e === 1 || e === 2) this.put('shield', tb, -0.2, 0.15, 0.08, Math.PI / 2, 0, 0.3, 1.3, 1, 1.3, COLORS[ci].c);
      return;
    }
    if (d.role === 'inf' && e === 0) { const tl = this.put('tool', hand, 0, -0.05, 0, Math.PI / 2 - 0.4, 0, 0, 2.2, 0.8, 2.2, '#6e4b2a'); if (tl) this.put('sack', new THREE.Matrix4().makeTranslation(0, 0.4, 0).premultiply(tl), 0, 0, 0, 0, 0, 0, 0.8, 0.9, 0.8, '#7a5232'); return; }
    if (d.role === 'inf' || d.role === 'hro') {
      if (e === 0 || e === 3 || e === 5) { const tl = this.put('tool', hand, 0, -0.1, 0, Math.PI / 2 - 0.3, 0, 0, 1.2, e === 3 ? 1.6 : 1.8, 1.2, e === 5 ? '#c3cfdb' : '#6e4b2a'); if (tl) { const hd = new THREE.Matrix4().makeTranslation(0, e === 3 ? 0.8 : 0.9, 0).premultiply(tl); this.put('blade', hd, 0, 0, 0, 0, 0, Math.PI / 4, 0.5, 0.9, 1, e === 5 ? '#57e8ff' : '#c3cbd2'); } }
      else if (e === 4) this.put('tool', hand, 0, 0, 0, Math.PI / 2, 0, 0, 1.8, 1.4, 1.8, '#3c4430');
      else { this.put('tool', hand, 0, 0, 0, Math.PI / 2, 0, 0, 1.5, 0.9, 0.6, '#d8dde2'); this.put('shield', tb, -0.2, 0.15, 0.08, Math.PI / 2, 0, 0.3, 1, 1, 1, COLORS[ci].c); }
    } else if (d.role === 'rng') {
      if (e === 1) { this.put('tool', tb, -0.22, 0.0, 0.08, 0, 0, 0, 1, 1.6, 1, '#8a5e32'); }
      else if (e === 0) this.put('sack', hand, 0, 0, 0, 0, 0, 0, 0.4, 0.4, 0.4, '#77736a');
      else this.put('tool', hand, 0, 0, 0, Math.PI / 2, 0, 0, 1.6, e === 2 ? 0.9 : 1.6, 1.6, e === 5 ? '#c3cfdb' : e === 2 ? '#5a3d22' : '#2a2a2a');
    }
  },
  horse(base, ph, moving, col, e) {
    const s = moving ? Math.sin(ph) : 0, br = e === 3 ? '#3a2416' : e === 2 ? '#d8cfc0' : '#7a5232';
    this.put('hbody', base, 0, 0.48, 0, 0, 0, 0, 1, 1, 1, br);
    const nk = this.put('hneck', base, 0, 0.55, 0.26, -0.5 + s * 0.08, 0, 0, 1, 1, 1, br);
    if (nk) this.put('hhead', nk.clone(), 0, 0.32, 0.08, 0.4, 0, 0, 1, 1, 1, br);
    for (const [x, z, p] of [[-0.08, 0.24, 0], [0.08, 0.24, Math.PI], [-0.08, -0.24, Math.PI], [0.08, -0.24, 0]]) this.put('hleg', base, x, 0.38, z, Math.sin(ph + p) * 0.6 * (moving ? 1 : 0), 0, 0, 1, 1, 1, shade(br, -0.15));
    this.put('tool', base, 0, 0.56, -0.33, 2.5 + s * 0.15, 0, 0, 1.6, 0.55, 1.6, shade(br, -0.45)); // tail
    this.put('vbody', base, 0, 0.6, -0.02, 0, 0, 0, 0.2, 0.035, 0.24, e === 2 ? col : '#5a3d1a'); // saddle cloth
    if (e === 2) for (const x of [-0.125, 0.125]) this.put('vbody', base, x, 0.5, 0, 0, 0, 0, 0.012, 0.16, 0.42, col); // caparison
  },
  ship(base, d, ci, ph, moving, atk) {
    const e = d.e, col = COLORS[ci].c, big = d.role === 'nav' || d.role === 'bsh', sc = d.role === 'bsh' ? 1.35 : big ? 1 : 0.7, rock = Math.sin(ph * 0.35) * 0.05;
    const b = new THREE.Matrix4().makeRotationZ(rock).premultiply(new THREE.Matrix4().makeScale(sc, sc, sc).premultiply(base));
    if (d.role === 'sub') {
      const hc = e === 5 ? '#3a4652' : '#2e343a';
      this.put('vbody', b, 0, 0.02, 0, 0, 0, 0, 0.32, 0.14, 1.3, hc); this.put('sack', b, 0, 0.02, 0.62, 0, 0, 0, 1.7, 0.75, 1.2, hc);
      this.put('vbody', b, 0, 0.16, 0.1, 0, 0, 0, 0.12, 0.22, 0.32, shade(hc, 0.12)); this.put('tool', b, 0, 0.26, 0.05, 0, 0, 0, 0.6, 0.5, 0.6, '#555555');
      this.put('vbody', b, 0, 0.27, 0.12, 0, 0, 0, 0.13, 0.03, 0.12, col); this.put('vbody', b, 0, 0.05, -0.65, 0, 0, 0, 0.36, 0.03, 0.12, hc);
      if (e === 5) this.put('sack', b, 0, 0.02, -0.66, 0, 0, 0, 0.8, 0.6, 0.4, '#57e8ff');
      return;
    }
    if (d.role === 'bsh' && e >= 4) {
      const hc = e === 5 ? '#e8eef4' : '#6d757d';
      this.put('vbody', b, 0, 0.12, 0, 0, 0, 0, 0.55, 0.24, 1.4, hc); this.put('vbody', b, 0, 0.12, 0.74, 0, Math.PI / 4, 0, 0.38, 0.23, 0.38, hc);
      this.put('vbody', b, 0, 0.25, 0, 0, 0, 0, 0.5, 0.03, 1.36, e === 5 ? '#c8d3de' : '#9aa4ae'); this.put('vbody', b, 0, 0.17, 0, 0, 0, 0, 0.56, 0.04, 1.42, col);
      this.put('vbody', b, 0, 0.38, -0.1, 0, 0, 0, 0.3, 0.24, 0.34, shade(hc, 0.06)); this.put('vbody', b, 0, 0.56, -0.12, 0, 0, 0, 0.16, 0.16, 0.18, e === 5 ? '#8fe6f2' : shade(hc, 0.1));
      this.put('tool', b, 0, 0.62, -0.12, 0, 0, 0, 0.8, 1.0, 0.8, '#3a3e42');
      for (const z of [0.42, -0.5]) { this.put('wheel', b, 0, 0.29, z, 0, 0, 0, 1.0, 1.6, 1.0, shade(hc, -0.1)); for (const x of [-0.04, 0.04]) this.put('barrel', b, x, 0.34, z + (z > 0 ? 0.25 : -0.25), (z > 0 ? 1 : -1) * (Math.PI / 2 - (atk ? 0.15 : 0.05)), 0, 0, 0.5, 0.45, 0.5, e === 5 ? '#b8c4d0' : '#2a2e32'); }
      if (e === 5) this.put('vbody', b, 0, 0.0, 0, 0, 0, 0, 0.5, 0.02, 1.2, '#57e8ff');
      return;
    }
    const hull = e >= 4 ? '#5d666f' : e === 5 ? '#e8eef4' : '#7a5232';
    this.put('vbody', b, 0, 0.12, 0, 0, 0, 0, 0.5, 0.22, 1.25, e === 5 ? '#e8eef4' : hull);
    this.put('vbody', b, 0, 0.12, 0.66, 0, Math.PI / 4, 0, 0.35, 0.21, 0.35, e === 5 ? '#e8eef4' : hull);
    this.put('vbody', b, 0, 0.24, 0, 0, 0, 0, 0.46, 0.03, 1.2, e >= 4 ? '#9aa4ae' : '#b08a5a');
    this.put('vbody', b, 0, 0.16, 0, 0, 0, 0, 0.51, 0.04, 1.26, col);
    if (d.role === 'trn') {
      for (const [x, z] of [[-0.12, -0.3], [0.12, -0.3], [0, -0.05], [-0.12, 0.2], [0.12, 0.2]]) this.put('vbody', b, x, 0.33, z, 0, 0, 0, 0.18, 0.16, 0.18, e >= 4 ? '#6a7a5a' : '#b08a5a');
      this.put('vbody', b, 0, 0.4, -0.5, 0, 0, 0, 0.36, 0.3, 0.2, e >= 4 ? '#9aa4ae' : '#8a6438');
      return;
    }
    if (d.role === 'fsh') {
      this.put('tool', b, 0, 0.25, 0.2, 0, 0, 0, 1.2, 1.4, 1.2, '#5a3d1a');
      this.put('tool', b, 0, 0.9, 0.2, -2.2, 0, 0, 0.8, 1.2, 0.8, '#5a3d1a');
      if (e >= 3) this.put('vbody', b, 0, 0.36, -0.25, 0, 0, 0, 0.3, 0.22, 0.3, e >= 4 ? '#c8ccd2' : '#8a6438');
      return;
    }
    if (e <= 3) {
      const masts = e === 3 ? [-0.35, 0.05, 0.4] : e === 2 ? [-0.2, 0.25] : [0];
      if (d.role === 'bsh') for (let i = -2; i <= 2; i++) for (const sd of [-1, 1]) this.put('barrel', b, sd * 0.27, 0.12, i * 0.2, 0, 0, sd * Math.PI / 2, 0.5, 0.12, 0.5, '#1a1410');
      for (const z of masts) {
        this.put('tool', b, 0, 0.25, z, 0, 0, 0, 1.6, e === 3 ? 2.6 : 2.2, 1.6, '#4a3420');
        this.put('vbody', b, 0, 0.85, z, 0, 0, 0, 0.62, 0.55, 0.03, '#f2ead8');
        this.put('vbody', b, 0, 0.98, z + 0.02, 0, 0, 0, 0.6, 0.1, 0.03, col);
      }
      if (e === 1) for (let i = -2; i <= 2; i++) for (const sd of [-1, 1]) this.put('tool', b, sd * 0.27, 0.18, i * 0.18, Math.sin(ph + i) * 0.4 * (moving ? 1 : 0), 0, sd * 1.9, 0.6, 1.2, 0.6, '#6b4a2b');
      if (e === 3) for (let i = -2; i <= 2; i++) for (const sd of [-1, 1]) this.put('barrel', b, sd * 0.27, 0.2, i * 0.2, 0, 0, sd * Math.PI / 2, 0.5, 0.12, 0.5, '#1a1410');
    } else {
      this.put('vbody', b, 0, 0.36, -0.15, 0, 0, 0, 0.34, 0.22, 0.45, e === 5 ? '#dfe6ee' : '#7d858d');
      this.put('vbody', b, 0, 0.52, -0.2, 0, 0, 0, 0.2, 0.14, 0.22, e === 5 ? '#8fe6f2' : '#8d959d');
      this.put('barrel', b, 0, 0.34, 0.45, Math.PI / 2 - (atk ? 0.15 : 0.05), 0, 0, 0.9, 0.5, 0.9, e === 5 ? '#b8c4d0' : '#2a2e32');
      this.put('vbody', b, 0, 0.48, -0.15, 0, 0, 0, 0.36, 0.03, 0.1, col);
    }
  },
  plane(base, d, ci, ph) {
    if (d.role === 'hel') {
      const col = COLORS[ci].c, b = new THREE.Matrix4().makeRotationX(0.12).premultiply(new THREE.Matrix4().makeScale(1.45, 1.45, 1.45).premultiply(base));
      if (d.e === 5) { this.put('wheel', b, 0, 0, 0, 0, 0, 0, 3.4, 1.6, 3.4, '#e8eef4'); this.put('wheel', b, 0, -0.05, 0, 0, 0, 0, 2.6, 0.6, 2.6, '#57e8ff'); this.put('vbody', b, 0, 0.06, 0.2, 0, 0, 0, 0.22, 0.06, 0.16, '#57e8ff'); this.put('vbody', b, 0, 0.05, -0.25, 0, 0, 0, 0.18, 0.04, 0.12, col); return; }
      const body = '#5d6a48';
      this.put('vbody', b, 0, 0, 0.05, 0, 0, 0, 0.28, 0.26, 0.55, body); this.put('vbody', b, 0, 0.02, 0.32, 0, 0, 0, 0.22, 0.17, 0.14, '#2a3a4a');
      this.put('vbody', b, 0, 0.05, -0.45, 0, 0, 0, 0.07, 0.07, 0.6, body); this.put('vbody', b, 0, 0.13, -0.72, 0, 0, 0, 0.03, 0.18, 0.1, body);
      this.put('vbody', b, 0.03, 0.13, -0.74, 0, ph * 3, 0, 0.02, 0.22, 0.02, '#333333');
      for (const x of [-0.14, 0.14]) this.put('vbody', b, x, -0.17, 0.05, 0, 0, 0, 0.03, 0.03, 0.5, '#2a2a2a');
      this.put('barrel', b, 0, 0.17, 0, 0, 0, 0, 0.5, 0.12, 0.5, '#333333');
      for (const a2 of [0, Math.PI / 2]) this.put('vbody', b, 0, 0.24, 0, 0, ph * 2.5 + a2, 0, 1.3, 0.012, 0.06, '#2a2a2a');
      this.put('vbody', b, 0.15, 0.0, 0.1, 0, 0, 0, 0.02, 0.1, 0.18, col); this.put('vbody', b, -0.15, 0.0, 0.1, 0, 0, 0, 0.02, 0.1, 0.18, col);
      return;
    }
    if (d.role === 'sft') {
      const col = COLORS[ci].c, b = new THREE.Matrix4().makeRotationZ(Math.sin(ph * 0.3) * 0.15).premultiply(base);
      this.put('vbody', b, 0, 0, 0.05, 0, 0, 0, 0.18, 0.1, 1.0, '#eef3f8');
      for (const sd of [-1, 1]) { this.put('vbody', b, sd * 0.3, -0.01, -0.12, 0, sd * 0.5, 0, 0.5, 0.03, 0.38, '#c9d4df'); this.put('vbody', b, sd * 0.42, 0.0, -0.1, 0, 0, 0, 0.12, 0.035, 0.2, col); }
      this.put('vbody', b, 0, 0.07, 0.22, 0, 0, 0, 0.1, 0.05, 0.2, '#57e8ff'); this.put('sack', b, 0, 0, -0.48, 0, 0, 0, 0.7, 0.6, 0.5, '#57e8ff');
      return;
    }
    if (d.role === 'scr') {
      const col = COLORS[ci].c, b = new THREE.Matrix4().makeScale(1.6, 1.6, 1.6).premultiply(base);
      this.put('vbody', b, 0, 0, 0, 0, 0, 0, 0.5, 0.18, 1.3, '#dfe6ee'); this.put('vbody', b, 0, 0.13, -0.15, 0, 0, 0, 0.32, 0.12, 0.6, '#c9d4df');
      this.put('vbody', b, 0, 0.22, -0.2, 0, 0, 0, 0.16, 0.06, 0.18, '#8fe6f2');
      for (const sd of [-1, 1]) { this.put('vbody', b, sd * 0.38, -0.02, -0.25, 0, 0, 0, 0.3, 0.05, 0.5, '#c9d4df'); this.put('vbody', b, sd * 0.26, 0.0, 0.2, 0, 0, 0, 0.02, 0.1, 0.5, col); }
      for (const x of [-0.15, 0.15]) this.put('sack', b, x, 0, -0.66, 0, 0, 0, 0.8, 0.8, 0.5, '#57e8ff');
      this.put('barrel', b, 0, 0.05, 0.7, Math.PI / 2, 0, 0, 0.9, 0.4, 0.9, '#b8c4d0');
      return;
    }
    const e = d.e, col = COLORS[ci].c, bmb = d.role === 'bmb', s2 = bmb ? 1.3 : 1, body = e === 5 ? '#e8eef4' : bmb ? '#5d6650' : '#7d8a96';
    const b = new THREE.Matrix4().makeRotationZ(Math.sin(ph * 0.3) * 0.12).premultiply(new THREE.Matrix4().makeScale(s2, s2, s2).premultiply(base));
    this.put('vbody', b, 0, 0, 0, 0, 0, 0, 0.16, 0.14, 0.9, body);
    this.put('vbody', b, 0, -0.01, 0.05, 0, 0, 0, 1.0, 0.03, 0.26, shade(body, -0.12));
    this.put('vbody', b, 0, 0.12, -0.4, 0, 0, 0, 0.03, 0.22, 0.14, shade(body, -0.08));
    this.put('vbody', b, 0, 0.02, -0.4, 0, 0, 0, 0.38, 0.02, 0.12, shade(body, -0.08));
    this.put('vbody', b, 0, 0.08, 0.25, 0, 0, 0, 0.1, 0.06, 0.16, e === 5 ? '#57e8ff' : '#2a3a4a');
    this.put('vbody', b, 0.3, 0.01, 0.05, 0, 0, 0, 0.18, 0.035, 0.1, col); this.put('vbody', b, -0.3, 0.01, 0.05, 0, 0, 0, 0.18, 0.035, 0.1, col);
    if (bmb) for (const z of [-0.15, 0.1]) this.put('sack', b, 0, -0.1, z, 0, 0, 0, 0.6, 0.6, 1.1, '#222');
    if (e === 5) this.put('sack', b, 0, 0, -0.47, 0, 0, 0, 0.5, 0.5, 0.4, '#57e8ff');
  },
  vehicle(base, d, ci, ph, moving, atk) {
    if (d.air) { const hb = new THREE.Matrix4().makeTranslation(0, (d.role === 'hel' ? 1.05 : d.role === 'scr' ? 1.9 : 1.5) + Math.sin(ph * 0.25) * 0.05, 0).premultiply(base); this.plane(hb, d, ci, ph); this.put('shadow', base, 0, 0.02, 0, 0, 0, 0, d.role === 'bmb' ? 1.3 : 1, 1, d.role === 'bmb' ? 1.3 : 1, '#000000'); return null; }
    if (d.naval) { this.ship(base, d, ci, ph, moving, atk); return null; }
    const e = d.e, col = COLORS[ci].c, rot = moving ? ph : 0;
    const wheel = (x, z, r) => this.put('wheel', base, x, r, z, rot, 0, Math.PI / 2, r / 0.14, 1, r / 0.14, '#3a2a1a');
    if (d.role === 'har') {
      if (e <= 3) { this.horse(base, ph, moving, col, e === 1 ? 1 : e); return 'ride'; }
      if (e === 4) { // armoured car
        this.put('vbody', base, 0, 0.24, 0, 0, 0, 0, 0.5, 0.24, 0.9, '#5d6a48'); this.put('vbody', base, 0, 0.36, 0.38, -0.5, 0, 0, 0.46, 0.06, 0.2, '#6b7856');
        this.put('wheel', base, 0, 0.44, -0.05, 0, 0, 0, 1.2, 1.4, 1.2, '#6b7856'); this.put('barrel', base, 0, 0.47, 0.2, Math.PI / 2, 0, 0, 0.5, 0.45, 0.5, '#2e3426');
        for (const z of [-0.3, 0.3]) { wheel(-0.27, z, 0.13); wheel(0.27, z, 0.13); }
        this.put('vbody', base, 0.26, 0.28, -0.1, 0, 0, 0, 0.01, 0.1, 0.25, col); this.put('vbody', base, -0.26, 0.28, -0.1, 0, 0, 0, 0.01, 0.1, 0.25, col);
        return null;
      }
      const hv = 0.2 + Math.sin(ph * 0.5) * 0.03; // hover sled with a gunner
      this.put('vbody', base, 0, hv, 0, 0, 0, 0, 0.45, 0.1, 0.8, '#e4ecf4'); this.put('vbody', base, 0, hv - 0.07, 0, 0, 0, 0, 0.36, 0.03, 0.66, '#57e8ff');
      this.put('vbody', base, 0, hv + 0.06, -0.3, 0, 0, 0, 0.3, 0.03, 0.12, col);
      return 'ride0';
    }
    if (d.role === 'aa') {
      if (e === 4) {
        this.put('vbody', base, 0, 0.16, 0, 0, 0, 0, 0.6, 0.2, 0.9, '#4d5640'); for (const x of [-0.33, 0.33]) this.put('vbody', base, x, 0.1, 0, 0, 0, 0, 0.12, 0.2, 0.95, '#2a2a22');
        this.put('wheel', base, 0, 0.3, 0, 0, 0, 0, 1.6, 1.4, 1.6, '#5c6650');
        for (const x of [-0.07, 0.07]) this.put('barrel', base, x, 0.36, 0.05, 0.75 - (atk ? 0.1 : 0), 0, 0, 0.6, 0.8, 0.6, '#2e3426');
        this.put('vbody', base, 0, 0.27, -0.3, 0, 0, 0, 0.3, 0.04, 0.12, col);
      } else {
        this.put('vbody', base, 0, 0.18, 0, 0, 0, 0, 0.55, 0.14, 0.75, '#e4ecf4'); this.put('vbody', base, 0, 0.1, 0, 0, 0, 0, 0.45, 0.03, 0.6, '#57e8ff');
        this.put('tool', base, 0, 0.25, 0, 0, 0, 0, 1.6, 0.6, 1.6, '#9aa7b4');
        const dm = this.put('wheel', base, 0, 0.6, 0.05, -0.7, 0, 0, 1.8, 0.6, 1.8, '#c9d4df'); if (dm) this.put('sack', dm.clone(), 0, 0.02, 0, 0, 0, 0, 0.6, 0.6, 0.6, atk ? '#ffffff' : '#57e8ff');
        this.put('vbody', base, 0, 0.26, -0.3, 0, 0, 0, 0.3, 0.04, 0.1, col);
      }
      return null;
    }
    if (d.role === 'cav') {
      if (e === 1) { // chariot with a horse
        const hb = new THREE.Matrix4().makeTranslation(0, 0, 0.45).premultiply(base); this.horse(hb, ph, moving, col, 1);
        this.put('vbody', base, 0, 0.25, -0.25, 0, 0, 0, 0.5, 0.25, 0.4, '#8a5a32'); wheel(-0.28, -0.25, 0.2); wheel(0.28, -0.25, 0.2);
        this.put('vbody', base, 0, 0.42, -0.2, 0, 0, 0, 0.52, 0.04, 0.1, col);
        return 'ride0';
      }
      if (e === 4) { // tank
        this.put('vbody', base, 0, 0.16, 0, 0, 0, 0, 0.62, 0.22, 0.95, '#56633e'); this.put('vbody', base, 0, 0.36, -0.05, 0, 0, 0, 0.42, 0.18, 0.46, '#5f6e45');
        this.put('barrel', base, 0, 0.38, 0.4, Math.PI / 2, 0, 0, 0.8, 0.6, 0.8, '#3a4430'); this.put('vbody', base, 0, 0.47, -0.05, 0, 0, 0, 0.22, 0.03, 0.12, col);
        for (const x of [-0.33, 0.33]) this.put('vbody', base, x, 0.1, 0, 0, 0, 0, 0.12, 0.2, 1.0, '#2a2a22');
        return null;
      }
      if (e === 5) { // walker
        const s = moving ? Math.sin(ph) : 0;
        this.put('vbody', base, 0, 0.72, 0, 0, 0, 0, 0.5, 0.3, 0.45, '#dfe6ee'); this.put('vbody', base, 0, 0.74, 0.24, 0, 0, 0, 0.3, 0.12, 0.05, '#57e8ff');
        this.put('barrel', base, 0.3, 0.72, 0.25, Math.PI / 2, 0, 0, 0.7, 0.5, 0.7, '#c3cfdb'); this.put('vbody', base, -0.27, 0.8, 0, 0, 0, 0, 0.05, 0.2, 0.3, col);
        for (const [x, p] of [[-0.18, 0], [0.18, Math.PI]]) this.put('hleg', base, x, 0.6, 0, Math.sin(ph + p) * 0.5 * (moving ? 1 : 0), 0, 0, 1.4, 1.8, 1.4, '#9aa7b4');
        return null;
      }
      this.horse(base, ph, moving, col, e); return 'ride';
    }
    // siege
    if (e === 2) { // catapult
      this.put('vbody', base, 0, 0.18, 0, 0, 0, 0, 0.5, 0.1, 0.8, '#7a5232'); wheel(-0.28, 0.25, 0.14); wheel(0.28, 0.25, 0.14); wheel(-0.28, -0.25, 0.14); wheel(0.28, -0.25, 0.14);
      const arm = atk ? -0.3 + Math.sin(ph * 2) * 0.9 : -0.9;
      const am = this.put('tool', base, 0, 0.26, -0.1, arm, 0, 0, 3, 1.5, 3, '#6b4a2b'); if (am) this.put('sack', am.clone(), 0, 0.5, 0, 0, 0, 0, 0.45, 0.9, 0.45, '#77736a');
      this.put('vbody', base, 0, 0.3, 0.1, 0, 0, 0, 0.45, 0.06, 0.06, col);
    } else if (e === 3) { // cannon
      wheel(-0.2, 0, 0.18); wheel(0.2, 0, 0.18);
      this.put('vbody', base, 0, 0.16, -0.25, 0, 0, 0, 0.12, 0.08, 0.5, '#5a3d22');
      this.put('barrel', base, 0, 0.26, 0.15, Math.PI / 2 - 0.12, 0, 0, 1.6, 0.6, 1.6, '#222222');
      this.put('vbody', base, 0, 0.18, 0, 0, 0, 0, 0.3, 0.04, 0.12, col);
    } else if (e === 4) { // rocket truck
      this.put('vbody', base, 0, 0.22, 0, 0, 0, 0, 0.46, 0.2, 0.95, '#4f5a3a'); this.put('vbody', base, 0, 0.42, 0.32, 0, 0, 0, 0.42, 0.22, 0.26, '#5a6644');
      this.put('vbody', base, 0, 0.45, -0.15, -0.45, 0, 0, 0.36, 0.18, 0.5, '#3a4430');
      for (const z of [-0.3, 0, 0.3]) { wheel(-0.25, z, 0.12); wheel(0.25, z, 0.12); }
      this.put('vbody', base, 0, 0.34, 0.46, 0, 0, 0, 0.2, 0.06, 0.02, col);
    } else { // hover cannon
      const hv = 0.22 + Math.sin(ph * 0.5) * 0.03;
      this.put('vbody', base, 0, hv, 0, 0, 0, 0, 0.62, 0.14, 0.8, '#dfe6ee'); this.put('vbody', base, 0, hv - 0.09, 0, 0, 0, 0, 0.5, 0.03, 0.66, '#57e8ff');
      this.put('barrel', base, 0, hv + 0.15, 0.3, Math.PI / 2 - 0.1, 0, 0, 1.2, 0.8, 1.2, '#b8c4d0'); this.put('vbody', base, 0, hv + 0.08, -0.25, 0, 0, 0, 0.3, 0.04, 0.2, col);
    }
    return null;
  },
  syncUnits() {
    this.near = R.cam.z >= 1.15; // faces only when zoomed in
    this.far = R.cam.z < 0.85; // small parts left out when zoomed far out
    const HAIR = ['#3b2614', '#1e1410', '#6a4424', '#a8743a', '#2a1a10', '#8a4a24'], SKIN = ['#e5b48c', '#d9a07a', '#c68a62', '#f0c8a0', '#b87a52'];
    for (const k in this.U) if (this.U[k]) this.U[k].count = 0;
    this.ring.count = 0;
    const base = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
    const t = R.time;
    for (const e of G.ents) {
      if (e.k !== 1) continue;
      if (!R.entVisible(e)) continue;
      const d = UT[e.t]; if (!d) continue;
      { const [sx, sy] = R.toScreen(e.x, e.y), m = 90 * R.cam.z; if (sx < -m || sy < -m || sx > R.W + m || sy > R.H + m * 1.6) continue; } // off screen
      const ci = G.players[e.o] ? G.players[e.o].col : 0;
      // heading from movement, or towards the target while fighting or working
      if (e._px != null) { const dx = e.x - e._px, dy = e.y - e._py; if (dx * dx + dy * dy > 1e-6) e._hd = Math.atan2(dx, dy); }
      e._px = e.x; e._py = e.y;
      if (e.anim === 2 || e.anim === 3) { const tg = e.tgt != null ? G.m.get(e.tgt) : null; if (tg) { const [tx, ty] = entCenter(tg); e._hd = Math.atan2(tx - e.x, ty - e.y); } }
      const hd = e._hd == null ? (e.id * 1.3) % 6.28 : e._hd;
      e._sh = e._sh == null ? hd : e._sh + Math.atan2(Math.sin(hd - e._sh), Math.cos(hd - e._sh)) * Math.min(1, R.dt * 10);
      const sc = d.big ? 1 : d.hero ? 1.35 : 1.12;
      q.setFromAxisAngle(up, e._sh); v.set(e.x, d.naval ? -0.1 : R3.height(e.x, e.y), e.y); s.set(sc, sc, sc);
      base.compose(v, q, s);
      const ph = t * (d.role === 'cav' ? 9 : 8) + e.id * 1.7;
      const moving = e.anim === 1;
      this.hair = HAIR[e.id % 6]; this.skin = SKIN[(e.id * 7) % 5];
      if (d.big) {
        const ride = this.vehicle(base, d, ci, ph, moving, e.anim === 2);
        if (ride) { const rb = new THREE.Matrix4().makeTranslation(0, ride === 'ride0' ? 0.05 : 0.0, ride === 'ride0' ? -0.25 : -0.02).premultiply(base); this.human(rb, d.role === 'cav' || d.role === 'har' ? Object.assign({}, d, { role: d.role === 'cav' ? 'inf' : 'rng' }) : d, ci, e.anim === 2 ? 2 : 0, ph, null, null, ride === 'ride', e.id); }
      } else this.human(base, d, ci, e.anim, ph, e.act, e.anim !== 3 && e.carryA > 0.5 ? e.carry : null, false, e.id);
    }
    // selection rings
    const c = this.tmp.c;
    if (this.rings) for (const id of UI.sel) {
      const e = G.m.get(id); if (!e) continue;
      const mine = e.o === R.pid;
      const [x, y] = entCenter(e), r = e.k === 2 ? e.s * 0.75 + 0.1 : UT[e.t].big ? 1.7 : 1.05;
      base.compose(v.set(x, 0.04, y), q.identity(), s.set(r, r, r));
      if (this.ring.count < 400) { this.ring.setMatrixAt(this.ring.count, base); c.set(mine ? '#7dff7a' : '#ff6a5a'); this.ring.setColorAt(this.ring.count, c); this.ring.count++; }
    }
    for (const k in this.U) { const im = this.U[k]; if (!im) continue; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    this.ring.instanceMatrix.needsUpdate = true; if (this.ring.instanceColor) this.ring.instanceColor.needsUpdate = true;
  },
  // the building being placed: a see-through copy that follows the pen, mouse or finger, green where it can go and red where it can't
  syncGhost() {
    const p = UI.place, show = p && p.x != null && !BT[p.t].bridge && (p.t !== 'wall' || !p.start) && R.pid >= 0;
    if (!show) { if (this.ghost) this.ghost.visible = false; return; }
    const ep = G.players[R.pid].e, ci = G.players[R.pid].col, key = p.t + ep + '_' + ci;
    if (!this.ghost || this.ghost.userData.key !== key) {
      if (this.ghost) this.scene.remove(this.ghost);
      this.ghostMat = this.ghostMat || new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, transparent: true, opacity: 0.62, depthWrite: false, emissiveIntensity: 0.55 });
      this.ghost = new THREE.Mesh(this.proto(p.t, ep, ci, 0), this.ghostMat); this.ghost.renderOrder = 3; this.ghost.userData.key = key; this.scene.add(this.ghost);
    }
    R.drawGhostCheck();
    this.ghostMat.emissive.set(p.ok ? '#1f9a2a' : '#b0201a');
    const s = BT[p.t].s; this.ghost.position.set(p.x + s / 2, 0, p.y + s / 2); this.ghost.visible = true;
    const k = 1 + Math.sin(R.time * 6) * 0.012; this.ghost.scale.set(k, k, k);
  },
  syncProj() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    let na = 0, nb = 0;
    const col = new THREE.Color();
    for (const p of G.proj) {
      const k = Math.min(1, p.t / p.dur), x = p.sx + (p.tx - p.sx) * k, y = p.sy + (p.ty - p.sy) * k;
      const arc = ['rock', 'cannon', 'ball', 'stone'].includes(p.kind) ? Math.sin(k * Math.PI) * 1.2 : Math.sin(k * Math.PI) * 0.35;
      const h = (p.h || 18) / VH3 * (1 - k) + 0.3 * k + arc;
      if (R.pid >= 0 && !R.visible(x, y)) continue;
      v.set(x, h, y);
      if (['arrow', 'bolt', 'bullet', 'laser', 'rocket', 'plasma'].includes(p.kind)) {
        q.setFromAxisAngle(up, Math.atan2(p.tx - p.sx, p.ty - p.sy)); s.set(1, 1, p.kind === 'bullet' ? 0.6 : p.kind === 'laser' ? 2.4 : 1);
        m.compose(v, q, s); if (na < 300) { this.projMesh.setMatrixAt(na, m); col.set(p.kind === 'laser' || p.kind === 'plasma' ? '#7ff6ff' : p.kind === 'bullet' ? '#ffe9a0' : p.kind === 'rocket' ? '#ff9a3a' : '#6b4a2b'); this.projMesh.setColorAt(na, col); na++; }
      } else { s.set(1, 1, 1); q.identity(); m.compose(v, q, s); if (nb < 200) { this.ballMesh.setMatrixAt(nb, m); col.set(p.kind === 'stone' || p.kind === 'rock' ? '#77736a' : '#222222'); this.ballMesh.setColorAt(nb, col); nb++; } }
    }
    this.projMesh.count = na; this.ballMesh.count = nb;
    this.projMesh.instanceMatrix.needsUpdate = true; this.ballMesh.instanceMatrix.needsUpdate = true;
    if (this.projMesh.instanceColor) this.projMesh.instanceColor.needsUpdate = true; if (this.ballMesh.instanceColor) this.ballMesh.instanceColor.needsUpdate = true;
  },
  // ---------- camera ----------
  placeCamera() {
    const z = R.cam.z, W = R.W, H = R.H;
    const hw = W / (2 * z * S3), hh = H / (2 * z * S3);
    const cam = this.cam; cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh; cam.updateProjectionMatrix();
    const cx = R.cam.x, cy = R.cam.y;
    const tx = (cx / HW + cy / HH) / 2, tz = (cy / HH - cx / HW) / 2;
    const el = Math.PI / 6, a = Math.cos(el) * Math.SQRT1_2, D = 60;
    cam.position.set(tx + a * D, Math.sin(el) * D, tz + a * D); cam.up.set(0, 1, 0); cam.lookAt(tx, 0, tz);
    // sun follows the view so the shadow map covers what is on screen
    const span = Math.max(hw, hh) * 1.6 + 4;
    const sc = this.sun.shadow.camera; sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.updateProjectionMatrix();
    this.sun.position.set(tx - 18, 30, tz - 8); this.sun.target.position.set(tx, 0, tz); this.sun.target.updateMatrixWorld();
  },
  resize(W, H, dpr) {
    const pr = Math.min(window.devicePixelRatio || 1, this.mobile ? (this.q > 1 ? 2 : 1.5) : 2);
    this.r.setPixelRatio(pr); this.r.setSize(W, H, false);
  },
  frame(dt) {
    if (!this.ok || !this.world) return;
    this.resT -= dt;
    if (this.resT <= 0) { this.resT = 0.5; this.updateProps(false); this.updatePlots(); }
    if (this.waterMat && this.waterMat.normalMap) { this.waterMat.normalMap.offset.x = R.time * 0.03; this.waterMat.normalMap.offset.y = R.time * 0.018; }
    this.syncBuildings(); this.syncUnits(); this.syncProj(); this.syncGhost();
    this.placeCamera();
    this.r.render(this.scene, this.cam);
    this.probe(dt);
    // fall back to cheaper settings if the phone struggles
    if (dt > 0) { this.fps = this.fps * 0.95 + (1 / dt) * 0.05; if (this.fps < 32) { if ((this.slow += dt) > 4 && this.q > 0) { this.q--; this.slow = 0; this.degrade(); } } else this.slow = 0; }
  },
  // some phones run WebGL but draw nothing (a shader that fails on their graphics chip): look at a few pixels
  // right after drawing, and if the picture stays one flat colour, tell the 2D view to take over
  probe(dt) {
    this.pT = (this.pT || 0) - dt; this.pAge = (this.pAge || 0) + dt;
    if (this.pT > 0 || this.blank) return;
    this.pT = this.pAge < 30 ? 1 : 6;
    try {
      const gl = this.r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      if (!w || !h) return;
      const px = new Uint8Array(4); let lo = [255, 255, 255], hi = [0, 0, 0], n = 0;
      for (let j = 1; j <= 3; j++) for (let i = 1; i <= 5; i++) {
        gl.readPixels(Math.floor(w * i / 6), Math.floor(h * j / 4), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], px[k]); hi[k] = Math.max(hi[k], px[k]); } n++;
      }
      const flat = hi[0] - lo[0] < 5 && hi[1] - lo[1] < 5 && hi[2] - lo[2] < 5;
      this.pLast = lo.join(',') + '..' + hi.join(',');
      this.pFlat = flat ? (this.pFlat || 0) + 1 : 0;
      if (this.pFlat >= 3 || this.shaderErr) this.blank = true;
    } catch (e) { this.pLast = 'err ' + (e.message || e); }
  },
  gpu() {
    try { const gl = this.r.getContext(), ex = gl.getExtension('WEBGL_debug_renderer_info');
      return (ex ? gl.getParameter(ex.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) + ' · max ' + gl.getParameter(gl.MAX_TEXTURE_SIZE) + ' · webgl' + (this.r.capabilities && this.r.capabilities.isWebGL2 ? 2 : 1);
    } catch (e) { return '?'; }
  },
  degrade() {
    if (this.q === 0) { this.sun.shadow.mapSize.set(1024, 1024); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } this.r.setPixelRatio(1); }
  },
  // top-down terrain texture drawn into the 2:1 minimap diamond
  miniTerrain() {
    const m = document.createElement('canvas'); m.width = N * 2; m.height = N;
    const g = m.getContext('2d'); const src = this.texCanvas; if (!src) return m;
    const k = N / src.width;
    g.setTransform(k, k * 0.5, -k, k * 0.5, N, 0);
    g.drawImage(src, 0, 0);
    return m;
  },
};
