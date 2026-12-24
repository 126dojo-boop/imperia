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
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.12;
    this.q = this.mobile ? 1 : 2;           // quality: shadow map size and pixel ratio
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1b2614');
    this.cam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
    // soft sky from above and warm light bounced off the grass from below
    const hemi = new THREE.HemisphereLight('#e4efff', '#7c7a4c', 1.25); this.scene.add(hemi); this.hemi = hemi;
    // the sun stands on the viewer's side, high and to the left (as in the 2D pictures), so the faces we look at are lit
    // and shadows fall away up-right instead of covering everything we see
    const sun = new THREE.DirectionalLight('#fff2dc', 2.35);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.q > 1 ? 2048 : 1536, this.q > 1 ? 2048 : 1536);
    const sc = sun.shadow.camera; sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 120;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
    this.scene.add(sun); this.scene.add(sun.target); this.sun = sun;
    // a cool light from behind-right rims figures and roof edges so they stand out from the ground
    const fill = new THREE.DirectionalLight('#b8d0ff', 0.55); fill.position.set(-20, 14, -30); this.scene.add(fill); this.fill = fill;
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
    if (this.WI) { for (const im of this.WI.values()) { this.scene.remove(im); im.dispose(); } this.WI.clear(); }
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
    const base = (t) => t === 5 ? [104, 140, 136] : t === 4 ? [52, 82, 70] : t === 3 ? [200, 182, 134] : t === 2 ? [134, 110, 76] : t === 1 ? [74, 104, 48] : [100, 128, 62]; // olive grass, as in the 2D view
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const b = base(G.ter[y * N + x]), v = 0.92 + rnd() * 0.16;
      g.fillStyle = `rgb(${b[0] * v | 0},${b[1] * v | 0},${b[2] * v | 0})`; g.fillRect(x * k, y * k, k + 1, k + 1);
    }
    // soften tile edges into each other
    const c2 = document.createElement('canvas'); c2.width = c2.height = TS; const g2 = c2.getContext('2d');
    try { g2.filter = `blur(${k * 0.55}px)`; } catch (e) { }
    g2.drawImage(c, 0, 0); g2.filter = 'none';
    const at = (px, py) => { const tx = Math.floor(px / k), ty = Math.floor(py / k); return tx < 0 || ty < 0 || tx >= N || ty >= N ? -1 : G.ter[ty * N + tx]; };
    // large light and shade patches
    for (let i = 0; i < 520; i++) {
      const x = rnd() * TS, y = rnd() * TS, r = k * (1.5 + rnd() * 6), d = rnd() < 0.5;
      const gr = g2.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, d ? 'rgba(30,50,12,0.16)' : 'rgba(205,210,120,0.13)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g2.fillStyle = gr; g2.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // small clumps of darker and sunlit grass, a little bigger than a person's foot, so the lawn reads as grass and not as noise
    for (let i = 0; i < N * N * 5; i++) {
      const x = rnd() * TS, y = rnd() * TS, t = at(x, y); if (t < 0 || t > 1) continue;
      const r = k * (0.12 + rnd() * 0.22), d = rnd() < 0.55;
      const gr = g2.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, d ? 'rgba(40,62,18,0.22)' : 'rgba(176,190,96,0.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g2.fillStyle = gr; g2.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // grass blades, dirt specks, flowers
    const nBl = TS * TS / 30;
    for (let i = 0; i < nBl; i++) {
      const x = rnd() * TS, y = rnd() * TS, t = at(x, y);
      if (t <= 1 && t >= 0) { const l = rnd(); g2.strokeStyle = l > 0.55 ? `rgba(168,186,98,${0.1 + rnd() * 0.14})` : `rgba(44,66,22,${0.1 + rnd() * 0.14})`; g2.lineWidth = TS / 1600; g2.beginPath(); g2.moveTo(x, y); g2.lineTo(x + (rnd() - 0.5) * k * 0.15, y - k * (0.08 + rnd() * 0.12)); g2.stroke(); if (rnd() < 0.003) { g2.fillStyle = ['#f2e86a', '#ffffff', '#e86ab0', '#9ad0ff'][rnd() * 4 | 0]; g2.fillRect(x, y, k * 0.09, k * 0.09); } }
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
    this.waterMat = new THREE.MeshStandardMaterial({ color: '#2a7099', emissive: '#08283a', roughness: 0.24, metalness: 0, transparent: true, opacity: 0.82, normalMap: nm, normalScale: new THREE.Vector2(0.45, 0.45) });
    const m = new THREE.Mesh(geo, this.waterMat); m.renderOrder = 1; m.receiveShadow = true; w.add(m);
  },
  // ---------- trees, rocks, bushes ----------
  propGeos() {
    if (this.pg) return this.pg;
    const M = this.M.bind(this);
    const trunk = new THREE.CylinderGeometry(0.045, 0.075, 0.5, 6);
    const ico = (r, d) => new THREE.IcosahedronGeometry(r, d || 0);
    const pg = {};
    // a tree is two meshes, the trunk and the crown, so the season can colour the leaves alone
    pg.broad = this.merge([
      { g: ico(0.36, 1), m: M(0, 0.72, 0, 0, 0, 0, 1, 0.85, 1), c: '#3f7a2c', sh: 0.25 },
      { g: ico(0.24, 1), m: M(0.18, 0.9, 0.08), c: '#4f8f34', sh: 0.25 },
      { g: ico(0.22, 1), m: M(-0.16, 0.62, -0.1), c: '#356b25', sh: 0.25 },
    ]);
    pg.broadT = this.merge([{ g: trunk, m: M(0, 0.25, 0), c: '#6b4a2b' }]);
    pg.pine = this.merge([
      { g: new THREE.ConeGeometry(0.36, 0.5, 7), m: M(0, 0.5, 0), c: '#2c5a34', sh: 0.2 },
      { g: new THREE.ConeGeometry(0.29, 0.45, 7), m: M(0, 0.78, 0), c: '#32663a', sh: 0.2 },
      { g: new THREE.ConeGeometry(0.2, 0.38, 7), m: M(0, 1.02, 0), c: '#3a7342', sh: 0.2 },
    ]);
    pg.pineT = this.merge([{ g: trunk, m: M(0, 0.2, 0, 0, 0, 0, 0.8, 0.8, 0.8), c: '#5a3d22' }]);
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
    const kinds = { broad: [], broadT: [], pine: [], pineT: [], stone: [], gold: [], berry: [], iron: [], fish: [] };
    G.res.forEach((r, i) => {
      const k = r.t === 'tree' ? ((r.x * 7 + r.y * 13) % 5 < 2 ? 'pine' : 'broad') : r.t;
      if (kinds[k]) kinds[k].push(i);
      if (k === 'broad' || k === 'pine') kinds[k + 'T'].push(i);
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
    this.updateProps(true); this.seaKey = null; // the season's tint goes on again
  },
  updateProps(first) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    for (const im of this.props) {
      const { list, k } = im.userData;
      list.forEach((ri, n) => {
        const r = G.res[ri];
        const hidden = !r || r.a <= 0 || (R.pid >= 0 && !R.seenAt(r.x, r.y));
        const R0 = mulberry32(ri * 977 + 13); const rr = R0();
        const sc = hidden ? 0.0001 : (k === 'broad' || k === 'pine' || k === 'broadT' || k === 'pineT' ? 0.85 + rr * 0.45 : 0.9 + rr * 0.3) * (k === 'stone' || k === 'gold' || k === 'iron' ? 0.75 + 0.25 * Math.min(1, r.a / (RT[r.t].amt || 1)) : 1);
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
        if (this.look && this.look.snow > 0.02) c.lerp(this.WHITE || (this.WHITE = new THREE.Color('#eef3fa')), 0.7 * this.look.snow);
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
    // ---- architectural parts: the model's front (+z) and right (+x) sides face the camera ----
    const R90 = Math.PI / 2, PI = Math.PI, W0 = st.wl, R0 = st.rl;
    const glass = ['#2a1d12', '#2a1d12', '#2a1d12', '#33465a', '#3f6078', '#7ff0ff'][e], dark = e === 5 ? '#22323c' : '#24170c';
    const WOOD = '#8a6238', WOODD = '#5e3f22', THATCH = '#cfae62', STONE = '#a29b8e', STONEL = '#c4bdae', PLASTER = '#eee4cf', BRICK = '#a5533a', STEEL = '#8d969e', STEELD = '#5d666e', CONC = '#b9b6ae', WHITE = '#eef3f8', CYAN = '#57e8ff', GOLD = '#e8c048', COPPER = '#5f9a86';
    const add = (g2, m, c, sh2) => P.push({ g: g2, m, c, sh: sh2 == null ? 0.05 : sh2 });
    const nrm = ry => [Math.sin(ry || 0), Math.cos(ry || 0)];
    const shaft = (r1, r2, h, x, y, z, c, seg) => add(new THREE.CylinderGeometry(r1, r2, h, seg || 8, 1, true), M(x, y + h / 2, z), c, 0.04);
    const roofG = (w, d, h, r) => { // hip roof: r = ridge length / w (1 = gable, 0 = pyramid); ridge along x
      const x = w / 2, z = d / 2, rx = x * r, A = [-x, 0, -z], B = [x, 0, -z], C = [x, 0, z], D = [-x, 0, z], R1 = [-rx, h, 0], R2 = [rx, h, 0];
      const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute([D, C, R2, D, R2, R1, B, A, R1, B, R1, R2, C, B, R2, A, D, R1].flat(), 3)); g2.computeVertexNormals(); return g2;
    };
    const roof = (w, d, h, x, y, z, c, r, ry) => add(roofG(w, d, h, r == null ? 1 : r), M(x, y, z, 0, ry || 0, 0), c, 0.07);
    const hipR = (w, d, h, x, y, z, c) => w >= d ? roof(w, d, h, x, y, z, c, (w - d) / w) : roof(d, w, h, x, y, z, c, (d - w) / d, R90);
    const frus = (w, d, h, k, x, y, z, c, sh2) => { const g2 = new THREE.CylinderGeometry(Math.SQRT1_2 * k, Math.SQRT1_2, 1, 4, 1); g2.rotateY(PI / 4); add(g2, M(x, y + h / 2, z, 0, 0, 0, w, h, d), c, sh2 == null ? 0.06 : sh2); };
    const lathe = (pts, x, y, z, c, seg, sh2) => add(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg || 8), M(x, y, z), c, sh2 == null ? 0.04 : sh2);
    const ext = (pts, dep, x, y, z, ry, c, sh2) => { const g2 = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), { depth: dep, bevelEnabled: false, curveSegments: 1 }); g2.translate(0, 0, -dep / 2); add(g2, M(x, y, z, 0, ry || 0, 0), c, sh2 == null ? 0.05 : sh2); };
    const ball = (r, x, y, z, c, seg) => add(new THREE.SphereGeometry(r, seg || 8, Math.max(4, (seg || 8) - 2)), M(x, y, z), c, 0);
    const torus = (R, r, x, y, z, c, seg) => add(new THREE.TorusGeometry(R, r, 4, seg || 16), M(x, y, z, R90, 0, 0), c, 0);
    const arcG = (r, d, seg) => { const g2 = new THREE.CylinderGeometry(r, r, d, seg || 8, 1, false, -R90, PI); g2.rotateX(-R90); return g2; }; // half disc above, axis along z
    const vault = (r, len, x, y, z, ry, c, seg) => add(arcG(r, len, seg), M(x, y, z, 0, ry || 0, 0), c, 0.05);
    const arch = (x, y, z, w, h, d, ry, c) => { const r = w / 2, hh = Math.max(0.01, h - r); add(new THREE.BoxGeometry(w, hh, d), M(x, y + hh / 2, z, 0, ry || 0, 0), c, 0); add(arcG(r, d, 6), M(x, y + hh, z, 0, ry || 0, 0), c, 0); };
    const adoor = (x, z, w, h, ry, fr, y) => { const [nx, nz] = nrm(ry); y = y || 0; if (fr) arch(x - nx * 0.005, y, z - nz * 0.005, w + 0.08, h + 0.05, 0.03, ry, fr); arch(x + nx * 0.012, y, z + nz * 0.012, w, h, 0.03, ry, dark); };
    const sdoor = (x, z, w, h, ry, fr, y) => { const [nx, nz] = nrm(ry); y = y || 0; if (fr) add(new THREE.BoxGeometry(w + 0.07, h + 0.04, 0.03), M(x - nx * 0.005, y + (h + 0.04) / 2, z - nz * 0.005, 0, ry || 0, 0), fr, 0); add(new THREE.BoxGeometry(w, h, 0.03), M(x + nx * 0.012, y + h / 2, z + nz * 0.012, 0, ry || 0, 0), e === 5 ? '#2fb7d0' : dark, 0); };
    // a row of n windows on a face: (cx, cz) the face centre, ry the way it faces; kind 0 plain, 1 arched, 2 with shutters, 3 with a light frame
    const wrow = (cx, cz, ry, n, span, y, ww, wh, kind, c) => {
      const ux = Math.cos(ry || 0), uz = -Math.sin(ry || 0), [nx, nz] = nrm(ry);
      for (let i = 0; i < n; i++) {
        const u = n === 1 ? 0 : -span / 2 + span * i / (n - 1), x = cx + ux * u, z = cz + uz * u;
        if (kind === 3) add(new THREE.BoxGeometry(ww + 0.04, wh + 0.04, 0.025), M(x, y + wh / 2, z, 0, ry || 0, 0), e >= 4 ? '#f2f2ee' : STONEL, 0);
        if (kind === 1) arch(x + nx * 0.008, y, z + nz * 0.008, ww, wh, 0.025, ry, c || glass); else add(new THREE.BoxGeometry(ww, wh, 0.03), M(x + nx * 0.008, y + wh / 2, z + nz * 0.008, 0, ry || 0, 0), c || glass, 0);
        if (kind === 2) for (const sd of [-1, 1]) add(new THREE.BoxGeometry(ww * 0.42, wh, 0.02), M(x + ux * sd * ww * 0.72 + nx * 0.01, y + wh / 2, z + uz * sd * ww * 0.72 + nz * 0.01, 0, ry || 0, 0), shutC, 0);
      }
    };
    const column = (x, y, z, h, r, c) => { box(r * 2.6, 0.035, r * 2.6, x, y, z, c, 0); shaft(r * 1.08, r, h - 0.07, x, y + 0.035, z, c, 8); box(r * 2.7, 0.04, r * 2.7, x, y + h - 0.04, z, c, 0); };
    const colsX = (n, x0, x1, z, y, h, r, c) => { for (let i = 0; i < n; i++) column(x0 + (x1 - x0) * i / (n - 1), y, z, h, r, c); };
    const colsZ = (n, z0, z1, x, y, h, r, c) => { for (let i = 0; i < n; i++) column(x, y, z0 + (z1 - z0) * i / (n - 1), h, r, c); };
    const cren = (w, d, x, y, z, c, sz, hh) => { // merlons round the top edge of a w x d block
      sz = sz || 0.1; hh = hh || sz * 1.1; const nx = Math.max(2, Math.round(w / (sz * 2))), nz = Math.max(2, Math.round(d / (sz * 2)));
      for (let i = 0; i < nx; i++) { const u = -w / 2 + sz / 2 + (w - sz) * i / (nx - 1); box(sz, hh, sz * 0.8, x + u, y, z + d / 2 - sz * 0.4, c, 0.1); box(sz, hh, sz * 0.8, x + u, y, z - d / 2 + sz * 0.4, c, 0.1); }
      for (let i = 1; i < nz - 1; i++) { const u = -d / 2 + sz / 2 + (d - sz) * i / (nz - 1); box(sz * 0.8, hh, sz, x + w / 2 - sz * 0.4, y, z + u, c, 0.1); box(sz * 0.8, hh, sz, x - w / 2 + sz * 0.4, y, z + u, c, 0.1); }
    };
    const crenR = (r, x, y, z, c, n, sz) => { sz = sz || 0.08; for (let i = 0; i < n; i++) { const a = i / n * PI * 2; add(new THREE.BoxGeometry(sz, sz * 1.1, sz * 0.7), M(x + Math.cos(a) * r, y + sz * 0.55, z + Math.sin(a) * r, 0, -a + R90, 0), c, 0.1); } };
    const banner = (x, y, z, ry, w, h) => { const [nx, nz] = nrm(ry); add(new THREE.BoxGeometry(w, h, 0.015), M(x + nx * 0.02, y - h / 2, z + nz * 0.02, 0, ry || 0, 0), col, 0); add(new THREE.BoxGeometry(w * 0.5, w * 0.5, 0.016), M(x + nx * 0.02, y - h, z + nz * 0.02, 0, ry || 0, PI / 4), col, 0); add(new THREE.BoxGeometry(w + 0.05, 0.02, 0.025), M(x + nx * 0.03, y, z + nz * 0.03, 0, ry || 0, 0), e >= 3 ? GOLD : '#3a2a1a', 0); };
    const chim = (x, y, z, h, c) => { box(0.1, h, 0.1, x, y, z, c || '#8a5040', 0.08); box(0.13, 0.03, 0.13, x, y + h, z, '#555', 0); };
    const timber = (cx, cz, ry, w, y0, h, n, c) => { // half-timbering on a face
      const ux = Math.cos(ry || 0), uz = -Math.sin(ry || 0), [nx, nz] = nrm(ry); c = c || '#4a3020'; const ox = nx * 0.012, oz = nz * 0.012;
      for (let i = 0; i <= n; i++) { const u = -w / 2 + w * i / n; add(new THREE.BoxGeometry(0.035, h, 0.02), M(cx + ux * u + ox, y0 + h / 2, cz + uz * u + oz, 0, ry || 0, 0), c, 0); }
      for (const yy of [y0 + 0.02, y0 + h - 0.02]) add(new THREE.BoxGeometry(w, 0.035, 0.02), M(cx + ox, yy, cz + oz, 0, ry || 0, 0), c, 0);
      for (let i = 0; i < n; i++) { const u = -w / 2 + w * (i + 0.5) / n, len = Math.hypot(w / n, h) * 0.95; add(new THREE.BoxGeometry(0.03, len, 0.018), M(cx + ux * u + ox, y0 + h / 2, cz + uz * u + oz, 0, ry || 0, (i % 2 ? 1 : -1) * Math.atan2(w / n, h)), c, 0); }
    };
    const steps = (n, w, x, z, ry, c, sd) => { const [nx, nz] = nrm(ry); sd = sd || 0.07; for (let i = 0; i < n; i++) add(new THREE.BoxGeometry(w, 0.04 * (n - i), sd), M(x + nx * sd * i, 0.02 * (n - i), z + nz * sd * i, 0, ry || 0, 0), c || STONEL, 0.05); };
    const post = (x, z, h, c, r) => shaft(r || 0.025, r || 0.03, h, x, 0, z, c || WOODD, 5);
    const fenceX = (x0, x1, z, h, n, c) => { for (let i = 0; i < n; i++) post(x0 + (x1 - x0) * i / (n - 1), z, h, c, 0.018); box(Math.abs(x1 - x0), 0.025, 0.02, (x0 + x1) / 2, h * 0.75, z, c || WOODD, 0); };
    const fenceZ = (z0, z1, x, h, n, c) => { for (let i = 0; i < n; i++) post(x, z0 + (z1 - z0) * i / (n - 1), h, c, 0.018); box(0.02, 0.025, Math.abs(z1 - z0), x, h * 0.75, (z0 + z1) / 2, c || WOODD, 0); };
    const stakes = (pts, h, c) => { for (const [x, z] of pts) { shaft(0.045, 0.05, h, x, 0, z, c || '#7a5232', 5); add(new THREE.ConeGeometry(0.045, 0.1, 5), M(x, h + 0.05, z), '#a07a48', 0); } };
    const hay = (x, z, r, h) => lathe([[r, 0], [r * 1.02, h * 0.45], [r * 0.7, h * 0.85], [0, h]], x, 0, z, '#d8b860', 8, 0.12);
    const amph = (x, z, s2, c) => lathe([[0.03 * s2, 0], [0.07 * s2, 0.06 * s2], [0.08 * s2, 0.14 * s2], [0.04 * s2, 0.22 * s2], [0.035 * s2, 0.27 * s2], [0.05 * s2, 0.29 * s2]], x, 0, z, c || '#b8643a', 7);
    const sack = (x, z, y) => add(new THREE.SphereGeometry(0.09, 6, 4), M(x, (y || 0) + 0.07, z, 0, 0, 0, 1, 0.8, 1), '#cdb88c', 0.1);
    const pole = (x, y, z, h, c) => shaft(0.018, 0.022, h, x, y, z, c || '#5a4a3a', 5);
    const flame = (x, z, y) => { add(new THREE.ConeGeometry(0.06, 0.16, 5), M(x, (y || 0) + 0.1, z), '#ff9a3a', 0); add(new THREE.ConeGeometry(0.035, 0.1, 5), M(x, (y || 0) + 0.12, z), '#ffe07a', 0); };
    const firepit = (x, z) => { for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; box(0.06, 0.05, 0.06, x + Math.cos(a) * 0.11, 0, z + Math.sin(a) * 0.11, '#7a7064', 0.2); } flame(x, z); };
    const hut = (x, z, r, h, c) => { shaft(r, r * 1.04, h, x, 0, z, c || '#8a6a42', 10); lathe([[r * 1.45, 0], [r * 1.15, h * 0.35], [r * 1.05, h * 0.4], [r * 0.55, h * 1.0], [r * 0.12, h * 1.45], [0, h * 1.5]], x, h * 0.9, z, THATCH, 10, 0.12); sdoor(x, z + r, r * 0.45, h * 0.75, 0); };
    const totem = (x, z, h) => { const n = 4, hh = h / n; for (let i = 0; i < n; i++) shaft(0.07, 0.075, hh, x, i * hh, z, ['#8a5a32', '#a8743e', '#7a4a2a', '#9a6a3a'][i], 6); box(0.36, 0.06, 0.06, x, h * 0.78, z, col, 0); box(0.09, 0.05, 0.04, x, h * 0.55, z + 0.065, col, 0); add(new THREE.ConeGeometry(0.09, 0.14, 6), M(x, h + 0.07, z), col, 0); };
    const tent = (x, z, r, h, c) => { lathe([[r, 0], [r * 0.6, h * 0.45], [0.02, h], [0, h]], x, 0, z, c || '#b89a6a', 7, 0.1); for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4; add(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 4), M(x + Math.cos(a) * 0.04, h + 0.05, z + Math.sin(a) * 0.04, Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4), WOODD, 0); } sdoor(x, z + r * 0.72, r * 0.35, h * 0.45, 0); };
    const dummy = (x, z) => { post(x, z, 0.36, WOODD, 0.02); add(new THREE.CylinderGeometry(0.06, 0.07, 0.16, 6), M(x, 0.3, z), '#d8b860', 0.1); box(0.26, 0.03, 0.03, x, 0.3, z, WOODD, 0); ball(0.045, x, 0.42, z, '#d8b860', 6); };
    const target = (x, z, ry) => { const [nx, nz] = nrm(ry); post(x - nx * 0.06, z - nz * 0.06, 0.3, WOODD, 0.015); add(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 10), M(x, 0.24, z, R90, ry || 0, 0, 1, 1, 1), '#d8b860', 0.1); add(new THREE.CylinderGeometry(0.1, 0.1, 0.065, 10), M(x, 0.24, z, R90, ry || 0, 0), '#f2ead8', 0); add(new THREE.CylinderGeometry(0.045, 0.045, 0.07, 8), M(x, 0.24, z, R90, ry || 0, 0), col, 0); };
    const rack = (x, z, ry) => { const ux = Math.cos(ry || 0), uz = -Math.sin(ry || 0); for (const s2 of [-0.18, 0.18]) post(x + ux * s2, z + uz * s2, 0.3, WOODD, 0.015); add(new THREE.BoxGeometry(0.42, 0.025, 0.025), M(x, 0.26, z, 0, ry || 0, 0), WOODD, 0); for (let i = 0; i < 5; i++) { const u = -0.14 + i * 0.07; add(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 4), M(x + ux * u, 0.21, z + uz * u, 0.25, ry || 0, 0), '#6a5a4a', 0); add(new THREE.ConeGeometry(0.018, 0.06, 4), M(x + ux * u, 0.44, z + uz * u - 0.05, 0.25, ry || 0, 0), '#cfd3d6', 0); } };
    const blade = (x, y, z, ry, a, L, c) => { const g1 = new THREE.BoxGeometry(0.022, L, 0.02); g1.translate(0, L / 2, 0); add(g1, M(x, y, z, 0, ry, a), WOODD, 0); const g2 = new THREE.BoxGeometry(0.11, L * 0.8, 0.012); g2.translate(0.065, L * 0.58, 0); add(g2, M(x, y, z, 0, ry, a), c || '#efe6d2', 0); };
    const sails = (x, y, z, ry, L, c) => { for (let i = 0; i < 4; i++) blade(x, y, z, ry, PI / 4 + i * R90, L, c); ball(0.04, x, y, z, WOODD, 6); };
    const wheel = (x, y, z, ry, r, c, n) => { add(new THREE.TorusGeometry(r, 0.025, 4, 12), M(x, y, z, 0, ry || 0, 0), c || WOODD, 0); for (let i = 0; i < (n || 4); i++) add(new THREE.BoxGeometry(r * 2, 0.025, 0.025), M(x, y, z, 0, ry || 0, i * PI / (n || 4)), c || WOODD, 0); };
    const dish = (x, y, z, r, c) => { lathe([[0, 0], [r * 0.5, r * 0.08], [r, r * 0.35]], x, y, z, c || '#e8eef4', 10, 0); };
    const solar = (x, z, w, d) => { post(x, z, 0.12, STEELD, 0.015); add(new THREE.BoxGeometry(w, 0.02, d), M(x, 0.15, z, -0.5, 0, 0), '#26406e', 0); add(new THREE.BoxGeometry(w + 0.02, 0.012, d + 0.02), M(x, 0.14, z, -0.5, 0, 0), '#c8d3de', 0); };
    const lamp = (x, z, h) => { pole(x, 0, z, h || 0.35, '#3a3a3a'); ball(0.03, x, (h || 0.35) + 0.02, z, e >= 4 ? '#fff2b0' : '#ffb84a', 6); };
    const tree = (x, z, s2) => { s2 = s2 || 1; shaft(0.025 * s2, 0.03 * s2, 0.14 * s2, x, 0, z, '#6a4a2a', 5); ball(0.12 * s2, x, 0.22 * s2, z, '#4f8a3a', 7); };
    const hedge = (w, d, x, z) => box(w, 0.1, d, x, 0, z, '#4f7f36', 0.15);
    const cross = (x, y, z, ry, s2, c) => { add(new THREE.BoxGeometry(0.06 * s2, 0.2 * s2, 0.025), M(x, y, z, 0, ry || 0, 0), c || '#dd3333', 0); add(new THREE.BoxGeometry(0.2 * s2, 0.06 * s2, 0.025), M(x, y, z, 0, ry || 0, 0), c || '#dd3333', 0); };
    const clock = (x, y, z, ry, r) => { add(new THREE.CylinderGeometry(r, r, 0.02, 12), M(x, y, z, R90, ry || 0, 0), '#f4efe2', 0); const [nx, nz] = nrm(ry); add(new THREE.BoxGeometry(0.015, r * 0.8, 0.01), M(x + nx * 0.012, y + r * 0.3, z + nz * 0.012, 0, ry || 0, 0), '#222', 0); add(new THREE.BoxGeometry(r * 0.6, 0.015, 0.01), M(x + nx * 0.012 + Math.cos(ry || 0) * r * 0.25, y, z + nz * 0.012 - Math.sin(ry || 0) * r * 0.25, 0, ry || 0, 0), '#222', 0); torus(r, 0.012, x, y, z, GOLD, 12); P[P.length - 1].m = M(x, y, z, 0, ry || 0, 0); };
    const cupola = (x, y, z, r, c) => { for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; shaft(0.012, 0.012, r * 1.1, x + Math.cos(a) * r * 0.8, y, z + Math.sin(a) * r * 0.8, '#f2ead8', 4); } add(new THREE.CylinderGeometry(r, r, 0.03, 8), M(x, y + r * 1.1 + 0.015, z), '#f2ead8', 0); lathe([[r, 0], [r * 0.9, r * 0.45], [r * 0.55, r * 0.85], [0.02, r * 1.05], [0.015, r * 1.5], [0, r * 1.55]], x, y + r * 1.1 + 0.03, z, c || COPPER, 8); };
    const spire = (r, h, x, y, z, c, seg) => add(new THREE.ConeGeometry(r, h, seg || 8), M(x, y + h / 2, z), c, 0.06);
    const shutC = t === 'house' || t === 'tc' ? col : e >= 3 ? '#556b5a' : '#6a4a2e';
    switch (t) {
      case 'house': {
        if (e === 0) {
          pad(0.95, '#7a6a48');
          hut(0.15, -0.2, 0.42, 0.32);
          hut(-0.55, 0.4, 0.22, 0.2);
          for (const x of [0.45, 0.85]) post(x, 0.55, 0.36, WOODD, 0.02); box(0.48, 0.02, 0.02, 0.65, 0.34, 0.55, WOODD, 0); box(0.3, 0.22, 0.015, 0.65, 0.12, 0.555, '#b08a5a', 0.15); box(0.14, 0.08, 0.016, 0.65, 0.2, 0.565, col, 0);
          firepit(0.05, 0.7);
          for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(0.04, 0.04, 0.36, 6), M(-0.75 + i * 0.03, 0.04 + i * 0.07, -0.55 + (i % 2) * 0.09, R90, 0, 0), '#7a5232', 0.1);
          flag(-0.8, 0, 0.0, 0.6); break;
        }
        if (e === 1) {
          pad(0.95, '#b9a57c');
          box(1.25, 0.42, 0.85, 0, 0, -0.15, W0);
          for (const [w, d, x, z] of [[1.25, 0.04, 0, 0.26], [1.25, 0.04, 0, -0.56], [0.04, 0.85, 0.6, -0.15]]) box(w, 0.07, d, x, 0.42, z, shade(W0, -0.06), 0);
          box(0.55, 0.3, 0.45, -0.33, 0.42, -0.33, shade(W0, -0.04)); box(0.6, 0.04, 0.5, -0.33, 0.72, -0.33, '#a07a50', 0);
          for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 5), M(-0.5 + i * 0.25, 0.37, 0.3, R90, 0, 0), WOODD, 0);
          for (const [x, z] of [[0.15, -0.05], [0.55, -0.05], [0.15, -0.5], [0.55, -0.5]]) post(x, z, 0.3, WOODD, 0.015), P[P.length - 1].m = M(x, 0.57, z);
          add(new THREE.BoxGeometry(0.52, 0.02, 0.56), M(0.35, 0.73, -0.27, 0.12, 0, 0), col, 0);
          sdoor(-0.2, 0.26, 0.2, 0.3, 0, '#7a5232'); wrow(0.35, 0.27, 0, 2, 0.3, 0.2, 0.08, 0.08, 0); wrow(0.63, -0.15, R90, 2, 0.4, 0.2, 0.08, 0.08, 0);
          for (let i = 0; i < 5; i++) box(0.03, 0.02, 0.03, 0.78, 0.08 + i * 0.09, 0.1 - i * 0.002, WOODD, 0); add(new THREE.BoxGeometry(0.02, 0.5, 0.02), M(0.76, 0.24, 0.06, 0, 0, 0.2), WOODD, 0); add(new THREE.BoxGeometry(0.02, 0.5, 0.02), M(0.76, 0.24, 0.16, 0, 0, 0.2), WOODD, 0);
          amph(0.55, 0.55, 1); amph(0.7, 0.5, 0.8); amph(-0.6, 0.55, 0.9, '#c8884a');
          tree(-0.75, -0.75, 1.1); break;
        }
        if (e === 2) {
          pad(0.95, '#7d7052');
          box(1.1, 0.3, 0.72, -0.05, 0, -0.2, STONE, 0.12);
          box(1.2, 0.32, 0.82, -0.05, 0.3, -0.2, PLASTER, 0.04);
          timber(-0.05, 0.21, 0, 1.2, 0.3, 0.32, 4); timber(0.55, -0.2, R90, 0.82, 0.3, 0.32, 3);
          roof(1.34, 1.02, 0.55, -0.05, 0.62, -0.2, R0);
          box(1.36, 0.03, 0.05, -0.05, 1.16, -0.2, col, 0);
          ext([[-0.2, 0], [0.2, 0], [0, 0.32]], 0.3, -0.25, 0.62, 0.22, 0, PLASTER); roof(0.3, 0.48, 0.34, -0.25, 0.62, 0.18, R0, 1, R90);
          wrow(-0.25, 0.37, 0, 1, 0, 0.72, 0.1, 0.12, 0);
          chim(0.35, 0.8, -0.45, 0.5, STONE);
          adoor(0.25, 0.16, 0.2, 0.28, 0, STONEL); wrow(-0.35, 0.162, 0, 1, 0, 0.1, 0.12, 0.1, 0); wrow(0.5, 0.215, 0, 1, 0, 0.4, 0.12, 0.12, 2); wrow(0.605, -0.2, R90, 2, 0.4, 0.4, 0.12, 0.12, 2);
          fenceX(-0.9, 0.9, 0.85, 0.16, 8); fenceZ(-0.85, 0.85, 0.88, 0.16, 7);
          hedge(0.3, 0.1, -0.6, 0.45); box(0.1, 0.08, 0.1, 0.65, 0, 0.45, '#7a5232'); break;
        }
        if (e === 3) {
          pad(0.95, '#a8a08a');
          box(1.2, 0.12, 0.82, 0, 0, -0.2, shade(W0, -0.15)); box(1.16, 0.62, 0.78, 0, 0.12, -0.2, W0, 0.03);
          box(1.24, 0.05, 0.86, 0, 0.72, -0.2, '#f8f4ea', 0); box(1.2, 0.03, 0.82, 0, 0.4, -0.2, '#f8f4ea', 0);
          for (const x of [-0.56, 0.56]) box(0.06, 0.6, 0.06, x, 0.12, 0.2, '#d8ccb0', 0.05);
          frus(1.2, 0.84, 0.32, 0.72, 0, 0.77, -0.2, R0); hipR(0.86, 0.6, 0.1, 0, 1.09, -0.2, shade(R0, 0.1));
          for (const x of [-0.3, 0.3]) { box(0.14, 0.16, 0.12, x, 0.8, 0.13, W0, 0); roof(0.16, 0.16, 0.08, x, 0.96, 0.13, R0, 1, R90); wrow(x, 0.195, 0, 1, 0, 0.82, 0.08, 0.1, 0); }
          chim(-0.5, 0.85, -0.4, 0.42, '#9a5a44'); chim(0.5, 0.85, -0.4, 0.42, '#9a5a44');
          wrow(0, 0.205, 0, 3, 0.7, 0.5, 0.11, 0.16, 2); wrow(0.33, 0.205, 0, 1, 0, 0.18, 0.11, 0.15, 2); wrow(-0.33, 0.205, 0, 1, 0, 0.18, 0.11, 0.15, 2); wrow(0.585, -0.2, R90, 2, 0.4, 0.5, 0.11, 0.16, 2);
          adoor(0, 0.2, 0.17, 0.3, 0, '#d8ccb0', 0.0); roof(0.06, 0.28, 0.08, 0, 0.36, 0.22, '#f8f4ea', 1, R90); steps(2, 0.3, 0, 0.27, 0);
          hedge(0.35, 0.1, -0.55, 0.55); hedge(0.35, 0.1, 0.55, 0.55); lamp(0.85, 0.85); break;
        }
        if (e === 4) {
          pad(0.95, '#8f948a'); box(1.8, 0.02, 0.5, 0, 0.04, 0.6, '#6f9a4a', 0.1);
          box(1.0, 0.62, 0.6, -0.2, 0, -0.35, BRICK, 0.06); box(0.5, 0.62, 0.55, 0.5, 0, -0.1, BRICK, 0.06);
          box(1.02, 0.03, 0.62, -0.2, 0.31, -0.35, '#e8e2d8', 0); box(0.52, 0.03, 0.57, 0.5, 0.31, -0.1, '#e8e2d8', 0);
          roof(1.12, 0.74, 0.32, -0.2, 0.62, -0.35, '#5f646a'); roof(0.66, 0.6, 0.32, 0.5, 0.62, -0.05, '#5f646a', 1, R90);
          chim(-0.55, 0.62, -0.5, 0.55, '#8a4030');
          box(0.5, 0.03, 0.3, -0.2, 0.36, 0.08, '#f2f2ee', 0); for (const x of [-0.42, 0.02]) post(x, 0.2, 0.36, '#f2f2ee', 0.018);
          sdoor(-0.2, -0.05, 0.16, 0.27, 0, '#f2f2ee'); box(0.1, 0.27, 0.035, -0.2, 0, -0.035, col, 0);
          wrow(-0.2, -0.045, 0, 2, 0.6, 0.4, 0.13, 0.14, 3); wrow(0.5, 0.18, 0, 2, 0.22, 0.12, 0.1, 0.14, 3); wrow(0.5, 0.18, 0, 1, 0, 0.42, 0.14, 0.13, 3); wrow(0.755, -0.1, R90, 2, 0.3, 0.2, 0.1, 0.14, 3);
          fenceX(-0.95, 0.95, 0.92, 0.12, 12, '#f2f2ee');
          box(0.3, 0.08, 0.16, 0.55, 0.04, 0.55, col); box(0.17, 0.07, 0.14, 0.53, 0.12, 0.55, '#3f6078', 0); for (const [x, z] of [[0.45, 0.47], [0.65, 0.47], [0.45, 0.63], [0.65, 0.63]]) add(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 8), M(x, 0.05, z, R90, 0, 0), '#222', 0);
          tree(-0.75, 0.5, 1.2); break;
        }
        pad(0.95, '#c8d2dc'); torus(0.72, 0.03, 0, 0.05, -0.1, col, 20);
        cyl(0.62, 0.66, 0.1, 0, 0.04, -0.1, '#dfe6ee', 16);
        lathe([[0.6, 0], [0.6, 0.1], [0.56, 0.24], [0.45, 0.38], [0.25, 0.48], [0, 0.51]], 0, 0.14, -0.1, WHITE, 14);
        shaft(0.603, 0.603, 0.06, 0, 0.18, -0.1, CYAN, 14);
        box(0.26, 0.24, 0.3, 0, 0.04, 0.5, '#dfe6ee'); sdoor(0, 0.655, 0.14, 0.2, 0); box(0.28, 0.03, 0.32, 0, 0.28, 0.5, col, 0);
        lathe([[0.18, 0], [0.18, 0.08], [0.12, 0.16], [0, 0.2]], 0.55, 0.04, -0.55, WHITE, 10); shaft(0.182, 0.182, 0.03, 0.55, 0.1, -0.55, CYAN, 10);
        solar(0.65, 0.4, 0.3, 0.2); solar(-0.6, 0.45, 0.3, 0.2);
        pole(-0.2, 0.6, -0.2, 0.35, '#c8d3de'); ball(0.04, -0.2, 0.97, -0.2, CYAN, 6); dish(0.25, 0.62, -0.25, 0.12);
        break;
      }
      case 'store': {
        if (e === 0) {
          pad(0.95, '#7a6a48');
          for (const [x, z] of [[-0.65, -0.5], [0.45, -0.5], [-0.65, 0.15], [0.45, 0.15], [-0.1, -0.5], [-0.1, 0.15]]) post(x, z, 0.3, WOODD, 0.035);
          box(1.25, 0.05, 0.8, -0.1, 0.3, -0.17, WOOD); box(1.1, 0.34, 0.66, -0.1, 0.35, -0.17, '#9a7a50', 0.12);
          for (let i = 0; i < 7; i++) box(0.02, 0.34, 0.67, -0.6 + i * 0.165, 0.35, -0.17, '#7a5a38', 0);
          roof(1.4, 0.98, 0.42, -0.1, 0.69, -0.17, THATCH);
          sdoor(-0.1, 0.16, 0.2, 0.22, 0, null, 0.36);
          for (let i = 0; i < 5; i++) box(0.03, 0.02, 0.03, -0.1, 0.06 + i * 0.065, 0.32 + i * 0.03, WOODD, 0); for (const sd of [-0.08, 0.08]) add(new THREE.BoxGeometry(0.02, 0.4, 0.02), M(-0.1 + sd, 0.18, 0.38, -0.45, 0, 0), WOODD, 0);
          for (const [x, z] of [[0.55, 0.55], [0.72, 0.42], [0.4, 0.72]]) lathe([[0.07, 0], [0.1, 0.06], [0.09, 0.14], [0.1, 0.15]], x, 0.04, z, '#b0884a', 8, 0.1);
          for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 6), M(-0.55, 0.06 + Math.floor(i / 3) * 0.08, 0.5 + (i % 3) * 0.1 - Math.floor(i / 3) * 0.05, 0, 0, R90), '#7a5232', 0.1);
          for (let i = 0; i < 4; i++) box(0.12, 0.08, 0.1, 0.75, i * 0.02, -0.7 + i * 0.13, '#8a8070', 0.25);
          flag(0.75, 0, 0.0, 0.7); break;
        }
        if (e === 1) {
          pad(0.95, '#b9a57c');
          box(1.56, 0.45, 1.0, -0.1, 0, -0.25, W0);
          for (let i = 0; i < 3; i++) { vault(0.26, 1.04, -0.62 + i * 0.52, 0.45, -0.25, 0, R0, 8); add(new THREE.CylinderGeometry(0.262, 0.262, 0.03, 8, 1, false, -R90, PI), M(-0.62 + i * 0.52, 0.45, 0.25, -R90, 0, 0), shade(W0, 0.08), 0); }
          box(1.6, 0.05, 1.04, -0.1, 0.42, -0.25, shade(W0, 0.08), 0);
          sdoor(-0.1, 0.25, 0.3, 0.34, 0, '#f0e2c0'); box(0.42, 0.06, 0.06, -0.1, 0.36, 0.28, WOODD, 0);
          wrow(-0.62, 0.255, 0, 1, 0, 0.22, 0.08, 0.1, 0); wrow(0.42, 0.255, 0, 1, 0, 0.22, 0.08, 0.1, 0); wrow(0.685, -0.25, R90, 3, 0.6, 0.22, 0.08, 0.1, 0);
          banner(0.42, 0.42, 0.25, 0, 0.14, 0.14);
          for (let i = 0; i < 5; i++) amph(-0.7 + i * 0.13, 0.5 + (i % 2) * 0.08, 1.1, i % 2 ? '#c8884a' : '#b8643a');
          sack(0.45, 0.55); sack(0.6, 0.52); sack(0.52, 0.66); sack(0.52, 0.58, 0.1); crate(0.8, 0.7, 0.16); break;
        }
        if (e === 2) {
          pad(0.95, '#857759');
          box(1.52, 0.14, 0.96, -0.1, 0, -0.25, STONE, 0.15);
          box(1.46, 0.48, 0.9, -0.1, 0.14, -0.25, '#7a5634', 0.08);
          for (let i = 0; i < 10; i++) box(0.015, 0.48, 0.01, -0.8 + i * 0.155, 0.14, 0.205, '#5a3e24', 0); for (let i = 0; i < 6; i++) box(0.01, 0.48, 0.015, 0.635, 0.14, -0.65 + i * 0.16, '#5a3e24', 0);
          roof(1.62, 1.12, 0.6, -0.1, 0.62, -0.25, R0); box(1.64, 0.035, 0.05, -0.1, 1.22, -0.25, col, 0);
          ext([[-0.45, 0], [0.45, 0], [0, 0.48]], 0.02, 0.64, 0.62, -0.25, R90, '#7a5634');
          sdoor(0.65, -0.25, 0.16, 0.2, R90, null, 0.7); box(0.36, 0.05, 0.05, 0.8, 1.02, -0.25, WOODD, 0); shaft(0.006, 0.006, 0.3, 0.95, 0.7, -0.25, '#d8c8a0', 4); box(0.12, 0.12, 0.12, 0.95, 0.6, -0.25, '#9a7442', 0.15);
          sdoor(-0.2, 0.2, 0.46, 0.44, 0, WOODD, 0.14); for (const r of [0.62, -0.62]) add(new THREE.BoxGeometry(0.025, 0.58, 0.02), M(-0.2, 0.36, 0.225, 0, 0, r), '#9a7442', 0);
          banner(0.4, 0.58, 0.205, 0, 0.13, 0.18);
          crate(0.45, 0.5, 0.18); crate(0.6, 0.62, 0.14); crate(0.45, 0.5, 0.0001); P.push({ g: new THREE.BoxGeometry(0.13, 0.13, 0.13), m: M(0.46, 0.245, 0.5, 0, 0.4, 0), c: '#8a6438', sh: 0.1 });
          barrel(0.8, 0.45); barrel(0.85, 0.65); sack(-0.6, 0.5); sack(-0.45, 0.55); sack(-0.53, 0.62, 0.1); break;
        }
        if (e === 3) {
          pad(0.95, '#a89c84');
          box(1.2, 0.85, 1.0, -0.15, 0, -0.3, '#b5674a', 0.05);
          box(1.24, 0.1, 1.04, -0.15, 0, -0.3, STONEL, 0.05); box(1.24, 0.04, 1.04, -0.15, 0.45, -0.3, STONEL, 0);
          roof(1.0, 1.18, 0.5, -0.15, 0.85, -0.3, R0, 1, R90);
          const sg = [[-0.6, 0], [0.6, 0], [0.6, 0.12], [0.45, 0.12], [0.45, 0.26], [0.3, 0.26], [0.3, 0.4], [0.15, 0.4], [0.15, 0.56], [-0.15, 0.56], [-0.15, 0.4], [-0.3, 0.4], [-0.3, 0.26], [-0.45, 0.26], [-0.45, 0.12], [-0.6, 0.12]];
          ext(sg, 0.06, -0.15, 0.85, 0.22, 0, '#b5674a'); box(0.32, 0.03, 0.08, -0.15, 1.41, 0.22, STONEL, 0); ball(0.04, -0.15, 1.47, 0.22, GOLD, 6);
          wrow(-0.15, 0.255, 0, 1, 0, 1.0, 0.14, 0.18, 0, dark); box(0.04, 0.04, 0.4, -0.15, 1.24, 0.42, WOODD, 0); shaft(0.006, 0.006, 0.4, -0.15, 0.84, 0.6, '#d8c8a0', 4); box(0.12, 0.12, 0.12, -0.15, 0.72, 0.6, '#9a7442', 0.15);
          wrow(-0.15, 0.205, 0, 3, 0.75, 0.55, 0.12, 0.18, 2); wrow(0.455, -0.3, R90, 3, 0.6, 0.55, 0.12, 0.18, 2); wrow(0.455, -0.3, R90, 3, 0.6, 0.15, 0.12, 0.16, 2);
          adoor(-0.45, 0.205, 0.2, 0.32, 0, STONEL); adoor(0.15, 0.205, 0.2, 0.32, 0, STONEL);
          crate(0.6, 0.45, 0.18); crate(0.7, 0.68, 0.16); barrel(0.38, 0.62); barrel(0.82, 0.25); sack(-0.6, 0.55); sack(-0.4, 0.6); break;
        }
        if (e === 4) {
          pad(0.95, '#8c9096');
          box(1.28, 0.14, 1.36, -0.25, 0, -0.25, BRICK, 0.08);
          vault(0.64, 1.3, -0.25, 0.14, -0.25, 0, '#a8b0b8', 10);
          for (let i = 0; i < 6; i++) vault(0.648, 0.025, -0.25, 0.14, -0.85 + i * 0.24, 0, '#7f878f', 10);
          sdoor(-0.25, 0.41, 0.52, 0.48, 0, '#5d666e'); for (let i = 0; i < 6; i++) box(0.5, 0.012, 0.01, -0.25, 0.06 + i * 0.08, 0.45, '#4a5258', 0); box(0.58, 0.04, 0.04, -0.25, 0.52, 0.44, col, 0);
          box(0.46, 0.4, 0.42, 0.68, 0, -0.6, '#c9c4b8'); box(0.48, 0.03, 0.44, 0.68, 0.4, -0.6, '#555', 0); wrow(0.68, -0.385, 0, 2, 0.22, 0.2, 0.12, 0.12, 3); sdoor(0.915, -0.6, 0.12, 0.24, R90);
          box(0.55, 0.12, 0.5, 0.45, 0, 0.35, CONC); for (let i = 0; i < 3; i++) box(0.22, 0.04, 0.2, 0.35 + (i % 2) * 0.25, 0.12 + Math.floor(i / 2) * 0.12, 0.3, '#b08a5a', 0.1), crate(0.35 + (i % 2) * 0.25, 0.3, 0.0001);
          box(0.16, 0.16, 0.16, 0.35, 0.16, 0.3, '#9a7442', 0.1); box(0.16, 0.16, 0.16, 0.6, 0.16, 0.32, '#9a7442', 0.1);
          for (const [x, z, c] of [[0.85, 0.65, '#2c6e9b'], [0.85, 0.82, '#c0392b'], [0.68, 0.82, '#2c6e9b']]) cyl(0.07, 0.07, 0.2, x, 0.04, z, c, 10);
          flag(0.9, 0.04, 0.05, 0.8); break;
        }
        pad(0.95, '#c8d2dc');
        for (const [x, z, h] of [[-0.55, -0.55, 1.1], [0.05, -0.6, 0.9], [-0.6, 0.05, 0.8]]) { cyl(0.28, 0.28, h, x, 0.04, z, WHITE, 6); shaft(0.285, 0.285, 0.05, x, 0.04 + h * 0.7, z, CYAN, 6); cone(0.28, 0.16, x, 0.04 + h, z, '#c8d3de', 6); shaft(0.285, 0.285, 0.03, x, 0.04 + h * 0.25, z, col, 6); }
        for (let i = 0; i < 4; i++) box(0.36, 0.2, 0.2, 0.4 + (i % 2) * 0.0, 0.04 + Math.floor(i / 2) * 0.2, 0.15 + (i % 2) * 0.22, i === 1 ? col : i === 2 ? '#dfe6ee' : '#9aa8b4', 0.04);
        box(0.12, 0.08, 0.12, 0.65, 0.04, 0.65, STEELD); add(new THREE.BoxGeometry(0.05, 0.4, 0.05), M(0.65, 0.3, 0.6, -0.3, 0, 0), '#c8d3de', 0); add(new THREE.BoxGeometry(0.04, 0.32, 0.04), M(0.65, 0.5, 0.42, 0.9, 0, 0), '#c8d3de', 0); ball(0.04, 0.65, 0.48, 0.3, CYAN, 6);
        torus(0.3, 0.02, 0.1, 0.06, 0.65, CYAN, 12); break;
      }
      case 'farm': {
        pad(0.95, '#7d6a46');
        for (let i = 0; i < 3; i++) P.push({ g: new THREE.CylinderGeometry(0.12, 0.12, 0.18, 10), m: M(0.55 + (i % 2) * 0.22, 0.12, 0.6 + Math.floor(i / 2) * 0.2, R90, 0, 0), c: '#d8b860' });
        if (e === 0) {
          for (const [x, z] of [[-0.35, -0.45], [0.25, -0.45], [-0.35, 0.05], [0.25, 0.05]]) post(x, z, 0.32, WOODD, 0.03);
          box(0.74, 0.04, 0.64, -0.05, 0.32, -0.2, WOOD); lathe([[0.32, 0], [0.34, 0.25], [0.3, 0.3]], -0.05, 0.36, -0.2, '#9a7650', 10, 0.12); lathe([[0.5, 0], [0.32, 0.16], [0.08, 0.42], [0, 0.46]], -0.05, 0.64, -0.2, THATCH, 10, 0.12);
          hay(-0.6, 0.55, 0.16, 0.36); hay(-0.3, 0.68, 0.13, 0.3); hay(0.62, -0.55, 0.15, 0.32);
          for (const x of [0.3, 0.75]) post(x, 0.2, 0.32, WOODD, 0.015); box(0.5, 0.02, 0.02, 0.52, 0.3, 0.2, WOODD, 0); for (let i = 0; i < 4; i++) box(0.04, 0.16, 0.03, 0.35 + i * 0.11, 0.13, 0.2, '#c9a860', 0.2);
          post(-0.75, -0.2, 0.42, WOODD, 0.02); box(0.3, 0.03, 0.03, -0.75, 0.32, -0.2, WOODD, 0); ball(0.05, -0.75, 0.46, -0.2, '#d8b860', 6); box(0.14, 0.1, 0.02, -0.75, 0.22, -0.19, col, 0);
          break;
        }
        if (e === 1) {
          box(0.8, 0.38, 0.6, -0.3, 0, -0.4, W0); box(0.84, 0.05, 0.64, -0.3, 0.38, -0.4, shade(W0, 0.08), 0);
          for (const [x, z] of [[-0.05, -0.15], [0.35, -0.15], [-0.05, -0.65], [0.35, -0.65]]) post(x, z, 0.36, WOODD, 0.015);
          add(new THREE.BoxGeometry(0.46, 0.02, 0.56), M(0.15, 0.37, -0.4, 0.1, 0, 0), col, 0);
          sdoor(-0.45, -0.095, 0.16, 0.26, 0); wrow(-0.15, -0.095, 0, 1, 0, 0.2, 0.08, 0.08, 0);
          for (const [x, z, r] of [[0.55, -0.55, 0.2], [0.65, -0.05, 0.17], [-0.65, 0.25, 0.18]]) { lathe([[r, 0], [r * 1.05, r * 0.6], [r * 0.85, r * 1.3], [r * 0.4, r * 1.8], [0, r * 2.0]], x, 0.04, z, '#d4b88a', 10, 0.1); box(r * 0.5, r * 0.5, 0.03, x, 0.04 + r * 1.1, z + r * 0.85, dark, 0); }
          cyl(0.3, 0.3, 0.02, -0.1, 0.04, 0.35, '#c8b48a', 12); post(-0.1, 0.35, 0.3, WOODD, 0.02); add(new THREE.BoxGeometry(0.5, 0.025, 0.025), M(-0.1, 0.25, 0.35, 0, 0.5, 0), WOODD, 0);
          break;
        }
        if (e <= 3) {
          box(0.95, 0.42, 0.7, -0.15, 0, -0.35, e === 2 ? '#8a6a44' : '#a8402c', 0.08);
          if (e === 2) timber(-0.15, 0.0, 0, 0.95, 0, 0.42, 4);
          roof(1.08, 0.86, 0.42, -0.15, 0.42, -0.35, e === 2 ? THATCH : '#5a4a3a');
          sdoor(-0.15, 0.0, 0.34, 0.32, 0, e === 2 ? WOODD : '#f2ead8'); for (const r of [0.75, -0.75]) add(new THREE.BoxGeometry(0.022, 0.44, 0.015), M(-0.15, 0.16, 0.03, 0, 0, r), e === 2 ? '#9a7442' : '#f2ead8', 0);
          sdoor(0.33, -0.35, 0.14, 0.14, R90, null, 0.5);
          if (e === 2) { // post windmill
            const mx = 0.55, mz = -0.45; for (const a of [0, 2.1, 4.2]) add(new THREE.BoxGeometry(0.03, 0.4, 0.03), M(mx + Math.cos(a) * 0.12, 0.17, mz + Math.sin(a) * 0.12, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5), WOODD, 0);
            post(mx, mz, 0.5, WOODD, 0.04); box(0.3, 0.38, 0.32, mx, 0.45, mz, WOOD, 0.1); roof(0.34, 0.36, 0.16, mx, 0.83, mz, '#6a4a2a', 1, R90); sails(mx + 0.17, 0.72, mz + 0.17, PI / 4, 0.48);
          } else { // tower mill
            const mx = 0.55, mz = -0.45; frus(0.45, 0.45, 0.85, 0.7, mx, 0, mz, '#e8e0cc'); add(new THREE.CylinderGeometry(0.2, 0.2, 0.2, 8), M(mx, 0.95, mz), '#5c6672', 0); cone(0.22, 0.18, mx, 1.05, mz, '#5c6672', 8); sdoor(mx, mz + 0.22, 0.12, 0.2, 0); sails(mx + 0.17, 0.95, mz + 0.17, PI / 4, 0.55, '#f2ead8'); box(0.08, 0.06, 0.02, mx + 0.23, 0.6, mz, col, 0); P[P.length - 1].m = M(mx + 0.2, 0.6, mz + 0.02, 0, R90, 0);
          }
          hay(-0.65, 0.4, 0.14, 0.3); hay(-0.35, 0.5, 0.12, 0.26);
          fenceX(-0.95, 0.3, 0.92, 0.14, 8); flag(-0.85, 0, -0.2, 0.6); break;
        }
        if (e === 4) {
          const gp = [[-0.42, 0], [0.42, 0], [0.42, 0.42], [0.3, 0.66], [0, 0.78], [-0.3, 0.66], [-0.42, 0.42]];
          ext(gp, 0.95, -0.2, 0, -0.35, R90, '#a8402c', 0.06);
          ext([[-0.45, 0.4], [-0.32, 0.67], [0, 0.8], [0.32, 0.67], [0.45, 0.4], [0.45, 0.44], [0.32, 0.71], [0, 0.84], [-0.32, 0.71], [-0.45, 0.44]], 1.0, -0.2, 0, -0.35, R90, '#4a4a4a');
          sdoor(0.285, -0.35, 0.36, 0.36, R90, '#f2ead8'); for (const r of [0.8, -0.8]) add(new THREE.BoxGeometry(0.022, 0.48, 0.015), M(0.305, 0.18, -0.35, 0, R90, r), '#f2ead8', 0);
          sdoor(0.285, -0.35, 0.14, 0.12, R90, '#f2ead8', 0.5); wrow(-0.2, 0.075, 0, 2, 0.5, 0.25, 0.1, 0.12, 3);
          cyl(0.2, 0.2, 1.25, -0.72, 0.04, 0.3, '#dfe3e8', 12); dome(0.2, -0.72, 1.29, 0.3, '#b8c0c8'); for (let i = 1; i < 5; i++) shaft(0.205, 0.205, 0.02, -0.72, 0.04 + i * 0.25, 0.3, '#9aa3ac', 12); shaft(0.206, 0.206, 0.05, -0.72, 0.9, 0.3, col, 12);
          const px = 0.62, pz = 0.25; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new THREE.BoxGeometry(0.02, 0.95, 0.02), M(px + a * 0.06, 0.47, pz + b * 0.06, b * 0.1, 0, -a * 0.1), STEELD, 0);
          wheel(px + 0.05, 0.95, pz + 0.05, PI / 4, 0.17, '#c8ccd2', 6); box(0.2, 0.04, 0.02, px - 0.08, 0.95, pz - 0.08, STEELD, 0); P[P.length - 1].m = M(px - 0.08, 0.95, pz - 0.08, 0, PI / 4, 0);
          break;
        }
        for (const [x, z, r] of [[-0.4, -0.4, 0.42], [0.45, -0.45, 0.3]]) { lathe([[r, 0], [r * 0.95, r * 0.35], [r * 0.7, r * 0.75], [r * 0.35, r * 0.95], [0, r]], x, 0.04, z, '#a8e8c8', 12, 0.02); for (let i = 0; i < 3; i++) add(new THREE.TorusGeometry(r * (0.98 - i * 0.18), 0.012, 3, 14, PI), M(x, 0.04, z, 0, i * PI / 3, 0), '#e8eef4', 0); box(r * 1.2, 0.08, r * 1.2, x, 0.04, z, '#5aa04a', 0.2); }
        cyl(0.2, 0.2, 1.3, -0.55, 0.04, 0.4, WHITE, 8); for (let i = 0; i < 4; i++) shaft(0.205, 0.205, 0.12, -0.55, 0.15 + i * 0.28, 0.4, '#5fc04a', 8); cone(0.2, 0.15, -0.55, 1.34, 0.4, col, 8); ball(0.04, -0.55, 1.52, 0.4, CYAN, 6);
        torus(0.25, 0.02, 0.1, 0.06, 0.25, CYAN, 12); break;
      }
      case 'tc': {
        if (e === 0) {
          pad(1.45, '#7a6646');
          shaft(0.95, 1.0, 0.45, 0, 0, -0.15, '#8a6a42', 14);
          for (let i = 0; i < 14; i++) { const a = i / 14 * PI * 2; shaft(0.035, 0.035, 0.48, Math.cos(a) * 1.0, 0, -0.15 + Math.sin(a) * 1.0, '#6b4a2b', 4); }
          lathe([[1.3, 0], [1.02, 0.26], [0.97, 0.29], [0.66, 0.6], [0.6, 0.62], [0.3, 0.92], [0.12, 1.05], [0, 1.08]], 0, 0.42, -0.15, THATCH, 14, 0.12);
          shaft(0.12, 0.12, 0.12, 0, 1.45, -0.15, '#5e3f22', 6);
          ext([[-0.2, 0], [0.2, 0], [0.2, 0.25], [0, 0.38], [-0.2, 0.25]], 0.5, 0, 0, 0.95, 0, '#8a6a42'); roof(0.56, 0.56, 0.2, 0, 0.25, 0.97, THATCH, 1, R90); sdoor(0, 1.21, 0.2, 0.26, 0);
          for (const sd of [-1, 1]) { const g1 = new THREE.TorusGeometry(0.34, 0.035, 4, 8, PI * 0.85); add(g1, M(sd * 0.16, 0.04, 1.32, 0, R90, R90 * 0.15), '#efe6cf', 0); }
          hut(-1.0, 0.85, 0.26, 0.24); hut(1.05, 0.75, 0.24, 0.22); hut(-1.05, -1.0, 0.24, 0.22);
          totem(1.2, 1.25, 0.8); totem(-0.5, 1.3, 0.6); firepit(0.55, 1.25);
          for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(0.35, 0.025, 0.25), M(1.15, 0.15 + i * 0.01, -0.85 + i * 0.32, 0.5, 0.3, 0), '#b08a5a', 0.15);
          flag(0, 1.5, -0.15, 0.55); break;
        }
        if (e === 1) {
          pad(1.45, '#bfae86');
          frus(2.75, 2.6, 0.18, 0.96, 0, 0, -0.1, shade(W0, -0.08));
          box(2.1, 0.56, 1.2, 0, 0.18, -0.5, W0); box(2.2, 0.08, 1.3, 0, 0.74, -0.5, shade(W0, 0.1), 0);
          cren(2.2, 1.3, 0, 0.82, -0.5, shade(W0, -0.05), 0.09, 0.08);
          colsX(7, -0.95, 0.95, 0.25, 0.18, 0.56, 0.045, '#f4ead0'); box(2.1, 0.08, 0.28, 0, 0.74, 0.2, '#f4ead0', 0); box(2.1, 0.03, 0.29, 0, 0.7, 0.2, col, 0);
          box(2.1, 0.04, 0.28, 0, 0.18, 0.2, '#e8dcbc', 0);
          adoor(0, 0.105, 0.26, 0.38, 0, GOLD, 0.18); wrow(0, 0.105, 0, 2, 1.2, 0.36, 0.1, 0.16, 0);
          frus(1.1, 0.9, 0.3, 0.82, 0, 0.82, -0.55, W0); frus(0.8, 0.65, 0.28, 0.8, 0, 1.12, -0.55, shade(W0, 0.05)); box(0.42, 0.24, 0.36, 0, 1.4, -0.55, '#f4ead0'); hipR(0.5, 0.44, 0.14, 0, 1.64, -0.55, R0);
          banner(0, 1.36, -0.37, 0, 0.18, 0.2);
          for (const x of [-0.9, 0.9]) { frus(0.13, 0.13, 0.75, 0.6, x, 0.18, 0.75, '#e8dcbc'); frus(0.08, 0.08, 0.1, 0, x, 0.93, 0.75, GOLD); }
          for (let i = 0; i < 4; i++) box(0.6, 0.045, 0.09, 0, 0.045 * i, 1.18 - i * 0.08, '#e8dcbc', 0);
          for (const x of [-1.15, 1.15]) { cyl(0.09, 0.07, 0.12, x, 0.18, 0.2, '#9a7a50', 8); flame(x, 0.2, 0.3); }
          flag(0.85, 0.82, -0.9, 0.6); flag(-0.85, 0.82, -0.9, 0.6); break;
        }
        if (e === 2) {
          pad(1.45, '#8f887a');
          box(2.0, 0.42, 1.25, -0.35, 0, -0.35, STONE, 0.12);
          for (let i = 0; i < 5; i++) adoor(-1.15 + i * 0.4, 0.275, 0.24, 0.34, 0, STONEL);
          adoor(0.655, -0.35, 0.24, 0.34, R90, STONEL);
          box(2.1, 0.46, 1.35, -0.35, 0.42, -0.35, PLASTER, 0.04);
          timber(-0.35, 0.325, 0, 2.1, 0.42, 0.46, 8); timber(0.7, -0.35, R90, 1.35, 0.42, 0.46, 5);
          wrow(-0.35, 0.33, 0, 5, 1.6, 0.55, 0.12, 0.18, 0); wrow(0.705, -0.35, R90, 3, 0.8, 0.55, 0.12, 0.18, 0);
          roof(2.24, 1.5, 0.72, -0.35, 0.88, -0.35, R0); box(2.26, 0.04, 0.06, -0.35, 1.6, -0.35, col, 0);
          for (const x of [-0.95, -0.35]) { ext([[-0.16, 0], [0.16, 0], [0, 0.3]], 0.28, x, 0.88, 0.37, 0, PLASTER); roof(0.32, 0.4, 0.32, x, 0.88, 0.32, R0, 1, R90); wrow(x, 0.515, 0, 1, 0, 0.92, 0.09, 0.13, 0); }
          const bx = 1.0, bz = 0.35;
          box(0.62, 1.55, 0.62, bx, 0, bz, STONE, 0.1); box(0.68, 0.06, 0.68, bx, 1.55, bz, STONEL, 0); for (const [fx, fz, r] of [[bx, bz + 0.315, 0], [bx + 0.315, bz, R90]]) { adoor(fx, fz, 0.22, 0.32, r, STONEL, 0.0); arch(fx + (r ? 0.01 : 0), 1.15, fz + (r ? 0 : 0.01), 0.16, 0.28, 0.03, r, dark); clock(fx + (r ? 0.015 : 0), 0.85, fz + (r ? 0 : 0.015), r, 0.12); }
          cren(0.68, 0.68, bx, 1.61, bz, STONE, 0.09); spire(0.36, 0.85, bx, 1.61, bz, R0, 4); P[P.length - 1].m = M(bx, 1.61 + 0.425, bz, 0, PI / 4, 0);
          ball(0.04, bx, 2.48, bz, GOLD, 6); flag(bx, 2.5, bz, 0.4);
          lathe([[0.22, 0], [0.24, 0.14], [0.2, 0.15]], -0.8, 0.04, 0.95, STONEL, 10); cyl(0.19, 0.19, 0.13, -0.8, 0.04, 0.95, '#4a8ab8', 10); post(-0.8, 0.95, 0.35, STONE, 0.03);
          banner(-0.55, 0.85, 0.335, 0, 0.13, 0.25); banner(0.15, 0.85, 0.335, 0, 0.13, 0.25); break;
        }
        if (e === 3) {
          pad(1.45, '#b8ae98');
          box(1.5, 0.35, 1.1, 0, 0, -0.35, shade(W0, -0.1)); box(1.5, 0.55, 1.1, 0, 0.35, -0.35, W0, 0.03); box(1.58, 0.06, 1.18, 0, 0.9, -0.35, '#f8f4ea', 0); box(1.54, 0.03, 1.14, 0, 0.35, -0.35, '#f8f4ea', 0);
          for (let i = 0; i < 5; i++) adoor(-0.6 + i * 0.3, 0.205, 0.18, 0.28, 0, '#f4efe2');
          wrow(0, 0.205, 0, 5, 1.2, 0.48, 0.12, 0.24, 1); for (let i = 0; i < 5; i++) roof(0.18, 0.04, 0.06, -0.6 + i * 0.3, 0.8, 0.23, '#f8f4ea', 1, 0);
          frus(1.58, 1.18, 0.34, 0.75, 0, 0.96, -0.35, R0);
          for (const sd of [-1, 1]) { const wx = sd * 1.1; box(0.62, 0.75, 1.0, wx, 0, -0.45, W0, 0.03); box(0.66, 0.05, 1.04, wx, 0.75, -0.45, '#f8f4ea', 0); frus(0.66, 1.04, 0.34, 0.6, wx, 0.8, -0.45, R0); wrow(wx, 0.055, 0, 2, 0.3, 0.42, 0.11, 0.2, 2); wrow(wx, 0.055, 0, 1, 0, 0.08, 0.12, 0.2, 2); }
          wrow(1.415, -0.45, R90, 3, 0.6, 0.42, 0.11, 0.2, 2);
          box(0.62, 0.12, 0.2, 0, 0.9, 0.12, '#f8f4ea', 0); roof(0.2, 0.66, 0.22, 0, 1.02, 0.12, '#f8f4ea', 1, R90); banner(0, 0.84, 0.215, 0, 0.18, 0.22);
          const ty = 1.3; box(0.46, 0.52, 0.46, 0, 0.96, -0.4, W0); box(0.5, 0.04, 0.5, 0, ty + 0.18, -0.4, '#f8f4ea', 0); clock(0, ty, -0.165, 0, 0.13); clock(0.235, ty, -0.4, R90, 0.13);
          cupola(0, ty + 0.22, -0.4, 0.2, COPPER); flag(0, ty + 0.75, -0.4, 0.45);
          lathe([[0.3, 0], [0.32, 0.1], [0.28, 0.12]], 0, 0.04, 0.95, STONEL, 12); cyl(0.27, 0.27, 0.1, 0, 0.04, 0.95, '#5a9ac8', 12); lathe([[0.04, 0], [0.04, 0.2], [0.1, 0.22], [0.02, 0.3], [0, 0.32]], 0, 0.1, 0.95, STONEL, 8);
          for (const x of [-0.8, 0.8]) lamp(x, 0.85, 0.4); steps(3, 0.7, 0, 0.23, 0); break;
        }
        if (e === 4) {
          pad(1.45, '#9a9a94');
          box(2.3, 0.85, 1.2, 0, 0, -0.45, BRICK, 0.06); box(2.36, 0.07, 1.26, 0, 0.85, -0.45, '#e8e2d8', 0); box(2.32, 0.12, 1.22, 0, 0, -0.45, '#d8d2c8', 0); box(2.32, 0.03, 1.22, 0, 0.42, -0.45, '#e8e2d8', 0);
          for (const yy of [0.18, 0.55]) { wrow(-0.72, 0.155, 0, 3, 0.6, yy, 0.12, 0.2, 3); wrow(0.72, 0.155, 0, 3, 0.6, yy, 0.12, 0.2, 3); wrow(1.155, -0.45, R90, 3, 0.75, yy, 0.12, 0.2, 3); }
          box(0.9, 0.08, 0.42, 0, 0.0, 0.3, '#e8e2d8'); colsX(4, -0.36, 0.36, 0.42, 0.08, 0.68, 0.04, '#f2efe8'); box(0.92, 0.08, 0.42, 0, 0.76, 0.3, '#f2efe8', 0); roof(0.42, 0.96, 0.24, 0, 0.84, 0.3, '#f2efe8', 1, R90);
          sdoor(0, 0.16, 0.22, 0.38, 0, '#d8d2c8', 0.08); steps(3, 0.9, 0, 0.53, 0);
          const tz = -0.55; box(0.56, 1.55, 0.56, 0, 0.85, tz, BRICK, 0.06); box(0.62, 0.06, 0.62, 0, 2.0, tz, '#e8e2d8', 0); for (const [fx, fz, r] of [[0, tz + 0.285, 0], [0.285, tz, R90]]) { clock(fx, 1.75, fz, r, 0.16); wrow(fx, fz, r, 1, 0, 1.15, 0.1, 0.3, 1); }
          lathe([[0.3, 0], [0.28, 0.12], [0.2, 0.3], [0.06, 0.45], [0.02, 0.6], [0, 0.62]], 0, 2.06, tz, COPPER, 8);
          for (const x of [-1.05, 1.05]) { pole(x, 0, 0.95, 1.1, '#cfd3d6'); box(0.3, 0.18, 0.015, x + 0.16, 0.88, 0.95, col, 0); }
          hedge(0.6, 0.12, -0.75, 0.75); hedge(0.6, 0.12, 0.75, 0.75); break;
        }
        pad(1.45, '#c8d2dc');
        lathe([[1.4, 0], [1.4, 0.08], [1.2, 0.14], [1.1, 0.2]], 0, 0.04, 0, '#dfe6ee', 16); torus(1.25, 0.025, 0, 0.17, 0, CYAN, 24);
        for (let i = 0; i < 3; i++) { const a = PI / 4 + i * 2 * PI / 3; ext([[-0.28, 0], [0.28, 0], [0.18, 0.32], [-0.18, 0.32]], 0.9, Math.sin(a) * 0.7, 0.2, Math.cos(a) * 0.7, a, WHITE); box(0.38, 0.05, 0.92, Math.sin(a) * 0.7, 0.4, Math.cos(a) * 0.7, CYAN, 0); P[P.length - 1].m = M(Math.sin(a) * 0.7, 0.42, Math.cos(a) * 0.7, 0, a, 0); }
        lathe([[0.55, 0], [0.5, 0.3], [0.38, 0.6], [0.24, 1.3], [0.12, 2.0], [0.03, 2.45], [0, 2.5]], 0, 0.2, 0, WHITE, 10);
        shaft(0.5, 0.48, 0.12, 0, 0.45, 0, CYAN, 10); shaft(0.25, 0.24, 0.1, 0, 1.4, 0, CYAN, 10);
        torus(0.55, 0.035, 0, 1.2, 0, col, 20); torus(0.38, 0.03, 0, 1.75, 0, col, 16); ball(0.08, 0, 2.75, 0, CYAN, 8);
        sdoor(0, 0.53, 0.2, 0.3, 0, null, 0.2);
        break;
      }
      case 'bar': {
        if (e === 0) {
          pad(1.45, '#7a6646');
          tent(-0.65, -0.65, 0.42, 0.75, '#b89a6a'); tent(0.35, -0.85, 0.36, 0.65, '#a88a5a'); tent(-0.95, 0.35, 0.34, 0.6, '#c0a070');
          const ps = []; for (let i = 0; i < 12; i++) ps.push([-1.35 + i * 0.245, -1.35]); for (let i = 1; i < 11; i++) ps.push([-1.35, -1.35 + i * 0.245]); stakes(ps, 0.45);
          firepit(0.2, 0.15); totem(0.9, -0.2, 0.95); rack(0.75, 0.75, 0); dummy(0.15, 0.95); dummy(-0.35, 1.05);
          for (let i = 0; i < 3; i++) box(0.3, 0.04, 0.08, -0.2 + i * 0.05, 0.04, 0.45 + i * 0.1, '#7a5a38', 0.1);
          flag(1.2, 0, 0.3, 0.9); break;
        }
        if (e === 1) {
          pad(1.45, '#bfae86');
          box(2.2, 0.55, 0.85, -0.15, 0, -0.95, W0); box(0.85, 0.55, 1.2, -0.85, 0, 0.05, W0);
          cren(2.2, 0.85, -0.15, 0.55, -0.95, shade(W0, -0.06), 0.09, 0.09); cren(0.85, 1.2, -0.85, 0.55, 0.05, shade(W0, -0.06), 0.09, 0.09);
          box(1.3, 0.05, 0.4, 0.33, 0.5, -0.33, shade(W0, 0.1), 0); colsX(5, -0.25, 0.92, -0.17, 0, 0.5, 0.04, '#f4ead0');
          sdoor(0.3, -0.52, 0.22, 0.34, 0); wrow(0.3, -0.52, 0, 2, 1.0, 0.25, 0.08, 0.12, 0); wrow(-0.42, 0.05, R90, 3, 0.8, 0.25, 0.08, 0.12, 0);
          for (let i = 0; i < 4; i++) { add(new THREE.CylinderGeometry(0.09, 0.09, 0.025, 10), M(-0.25 + i * 0.38, 0.38, -0.51, R90, 0, 0), '#c8a040', 0); ball(0.025, -0.25 + i * 0.38, 0.38, -0.49, col, 5); }
          box(1.5, 0.015, 1.4, 0.55, 0.04, 0.55, '#d8c494', 0.2); dummy(0.3, 0.55); dummy(0.75, 0.7); dummy(1.1, 0.35); rack(1.2, 1.05, 0);
          pole(-0.2, 0, 0.95, 1.2, '#8a6a3a'); ball(0.07, -0.2, 1.24, 0.95, GOLD, 8); box(0.34, 0.03, 0.03, -0.2, 1.1, 0.95, GOLD, 0); box(0.3, 0.32, 0.015, -0.2, 0.75, 0.96, col, 0);
          flag(-1.15, 0.55, -1.2, 0.6); break;
        }
        if (e === 2) {
          pad(1.45, '#857759');
          box(2.2, 0.42, 0.95, -0.15, 0, -0.85, STONE, 0.12); box(2.26, 0.4, 1.0, -0.15, 0.42, -0.85, PLASTER, 0.04);
          timber(-0.15, -0.35, 0, 2.26, 0.42, 0.4, 9); timber(0.98, -0.85, R90, 1.0, 0.42, 0.4, 4);
          roof(2.4, 1.24, 0.6, -0.15, 0.82, -0.85, R0); box(2.42, 0.04, 0.06, -0.15, 1.42, -0.85, col, 0);
          adoor(0.3, -0.37, 0.28, 0.38, 0, STONEL); wrow(-0.15, -0.37, 0, 4, 1.8, 0.12, 0.08, 0.16, 1); wrow(-0.15, -0.33, 0, 6, 1.9, 0.5, 0.1, 0.14, 0);
          const tx = -1.0, tz = 0.95; shaft(0.25, 0.27, 1.1, tx, 0, tz, STONE, 10); shaft(0.3, 0.27, 0.12, tx, 1.0, tz, STONE, 10); crenR(0.27, tx, 1.12, tz, STONE, 8, 0.08); spire(0.3, 0.45, tx, 1.12, tz, R0, 8); for (let i = 0; i < 2; i++) box(0.04, 0.12, 0.02, tx + 0.18, 0.4 + i * 0.35, tz + 0.18, dark, 0), P[P.length - 1].m = M(tx + 0.18, 0.46 + i * 0.35, tz + 0.19, 0, PI / 4, 0);
          fenceX(-0.7, 1.4, 1.38, 0.2, 10); fenceZ(-0.2, 1.38, 1.4, 0.2, 8);
          target(0.95, -0.05, 0); target(1.25, -0.05, 0); dummy(0.2, 0.7); dummy(0.55, 0.95); rack(-0.3, 0.2, 0);
          banner(-0.8, 0.8, -0.33, 0, 0.14, 0.3); banner(0.85, 0.8, -0.33, 0, 0.14, 0.3); flag(tx, 1.57, tz, 0.5); break;
        }
        if (e === 3) {
          pad(1.45, '#a89c84');
          box(2.5, 0.3, 0.95, 0, 0, -0.85, shade(W0, -0.12)); box(2.5, 0.5, 0.95, 0, 0.3, -0.85, W0, 0.03); box(2.56, 0.05, 1.0, 0, 0.8, -0.85, '#f8f4ea', 0); box(2.52, 0.03, 0.97, 0, 0.3, -0.85, '#f8f4ea', 0);
          hipR(2.5, 0.95, 0.45, 0, 0.85, -0.85, R0);
          box(0.7, 0.85, 0.06, 0, 0, -0.36, '#f4efe2', 0); roof(0.12, 0.8, 0.25, 0, 0.85, -0.33, '#f4efe2', 1, R90); P[P.length - 1].m = M(0, 0.85, -0.36, 0, R90, 0);
          adoor(0, -0.33, 0.22, 0.38, 0, '#d8ccb0'); wrow(0, -0.37, 0, 8, 2.2, 0.08, 0.1, 0.16, 0); P.splice(P.length - 8 + 3, 2); wrow(0, -0.37, 0, 8, 2.2, 0.45, 0.1, 0.22, 2);
          box(2.6, 0.012, 1.4, 0, 0.04, 0.55, '#c8bc9c', 0.2);
          for (const x of [-1.0, 1.0]) { box(0.2, 0.42, 0.2, x, 0.04, 1.15, '#f4efe2', 0.02); for (let i = 0; i < 3; i++) box(0.205, 0.05, 0.205, x, 0.1 + i * 0.12, 1.15, col, 0); hipR(0.26, 0.26, 0.14, x, 0.46, 1.15, R0); sdoor(x, 1.25, 0.1, 0.28, 0, null, 0.04); }
          pole(0, 0.04, 0.55, 1.5, '#cfd3d6'); box(0.4, 0.24, 0.015, 0.21, 1.25, 0.55, col, 0); ball(0.035, 0, 1.56, 0.55, GOLD, 6); box(0.4, 0.06, 0.4, 0, 0.04, 0.55, STONEL, 0);
          for (const x of [-0.6, 0.6]) { add(new THREE.CylinderGeometry(0.035, 0.05, 0.36, 8), M(x, 0.18, 0.95, 0.4, 0, 0), '#3a3a3a', 0); for (const sd of [-0.07, 0.07]) add(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 8), M(x + sd, 0.12, 1.0, 0, 0, R90), WOODD, 0); }
          break;
        }
        if (e === 4) {
          pad(1.45, '#8c9096');
          box(2.4, 0.95, 0.9, 0, 0, -0.9, BRICK, 0.06); box(2.44, 0.06, 0.94, 0, 0.95, -0.9, '#d8d2c8', 0); box(2.44, 0.03, 0.94, 0, 0.32, -0.9, '#d8d2c8', 0); box(2.44, 0.03, 0.94, 0, 0.64, -0.9, '#d8d2c8', 0);
          for (const yy of [0.1, 0.4, 0.72]) wrow(0, -0.445, 0, 9, 2.1, yy, 0.12, 0.17, 3); P.splice(P.length - 9 * 3 * 2 + 8, 2); sdoor(0, -0.44, 0.26, 0.3, 0, '#d8d2c8');
          wrow(1.205, -0.9, R90, 3, 0.6, 0.4, 0.12, 0.17, 3); wrow(1.205, -0.9, R90, 3, 0.6, 0.72, 0.12, 0.17, 3);
          for (const [x, z] of [[0.7, -1.1], [1.0, -1.1], [0.7, -0.8], [1.0, -0.8]]) shaft(0.015, 0.015, 0.3, x, 1.0, z, STEELD, 4); cyl(0.2, 0.2, 0.28, 0.85, 1.3, -0.95, '#9aa3ac', 10); cone(0.21, 0.1, 0.85, 1.58, -0.95, '#7d858d', 10);
          box(2.6, 0.012, 1.45, 0, 0.04, 0.55, '#7d7a72', 0.15);
          for (let i = 0; i < 4; i++) { add(new THREE.TorusGeometry(0.07, 0.03, 4, 8), M(-1.0 + i * 0.22, 0.07, 0.4 + (i % 2) * 0.18, R90, 0, 0), '#222', 0); add(new THREE.TorusGeometry(0.07, 0.03, 4, 8), M(-1.0 + i * 0.22, 0.07, 0.75 - (i % 2) * 0.18, R90, 0, 0), '#222', 0); }
          box(0.6, 0.4, 0.06, 0.2, 0.04, 0.7, '#9a7442', 0.1); for (const x of [0.75, 1.15]) post(x, 0.45, 0.6, STEELD, 0.02); box(0.45, 0.025, 0.025, 0.95, 0.58, 0.45, STEELD, 0); for (let i = 0; i < 4; i++) box(0.03, 0.03, 0.4, 0.8 + i * 0.1, 0.5, 0.65, STEELD, 0), P[P.length - 1].m = M(0.8 + i * 0.1, 0.32, 0.65, 0.9, 0, 0);
          pole(-1.2, 0.04, 1.2, 1.6, '#cfd3d6'); box(0.4, 0.24, 0.015, -0.99, 1.35, 1.2, col, 0);
          box(0.36, 0.14, 0.22, 0.4, 0.04, 1.15, '#5a6a4a'); box(0.2, 0.1, 0.2, 0.33, 0.18, 1.15, '#4a5a3a'); for (const [x, z] of [[0.28, 1.04], [0.52, 1.04], [0.28, 1.26], [0.52, 1.26]]) add(new THREE.CylinderGeometry(0.045, 0.045, 0.035, 8), M(x, 0.08, z, R90, 0, 0), '#222', 0);
          break;
        }
        pad(1.45, '#c8d2dc');
        ext([[-1.2, 0], [1.2, 0], [1.2, 0.55], [0.9, 0.85], [-0.9, 0.85], [-1.2, 0.55]], 0.9, 0, 0.04, -0.9, 0, WHITE);
        box(2.0, 0.06, 0.92, 0, 0.62, -0.9, CYAN, 0); box(2.42, 0.04, 0.92, 0, 0.3, -0.9, col, 0);
        sdoor(0, -0.44, 0.3, 0.36, 0, null, 0.04); wrow(0, -0.445, 0, 6, 1.9, 0.14, 0.16, 0.1, 0); P.splice(P.length - 6 + 2, 2);
        box(2.6, 0.012, 1.45, 0, 0.04, 0.55, '#aab6c2', 0.05); torus(0.45, 0.025, 0.35, 0.06, 0.55, CYAN, 20); torus(0.25, 0.02, 0.35, 0.065, 0.55, col, 16);
        for (const [x, z] of [[0.95, 0.3], [0.95, 0.85]]) { post(x, z, 0.35, '#c8d3de', 0.02); add(new THREE.TorusGeometry(0.11, 0.015, 4, 12), M(x, 0.4, z, 0, R90 / 2, 0), CYAN, 0); }
        pole(-1.0, 0.89, -1.0, 0.8, '#c8d3de'); dish(-1.0, 1.0, -1.0, 0.18); ball(0.035, -1.0, 1.7, -1.0, CYAN, 6);
        lathe([[0.28, 0], [0.28, 0.05]], -0.85, 0.04, 0.85, '#9aa8b4', 12); torus(0.24, 0.02, -0.85, 0.1, 0.85, col, 16); flag(1.25, 0.04, -0.2, 0.8);
        break;
      }
      case 'fac': {
        if (e <= 1) {
          pad(1.45, '#8a7356');
          for (const x of [-1.2, -0.4, 0.4]) for (const z of [-1.2, -0.2]) post(x, z, 0.6, WOODD, 0.04);
          box(1.7, 0.05, 1.1, -0.4, 0.58, -0.7, WOODD, 0); roof(1.85, 1.3, 0.42, -0.4, 0.6, -0.7, e === 1 ? R0 : THATCH);
          for (const x of [-0.95, -0.15]) { box(0.06, 0.06, 0.7, x, 0.12, -0.7, WOOD, 0); } box(0.85, 0.05, 0.06, -0.55, 0.12, -0.55, WOOD, 0); box(0.85, 0.05, 0.06, -0.55, 0.12, -0.85, WOOD, 0); add(new THREE.BoxGeometry(0.06, 0.55, 0.05), M(-0.55, 0.38, -0.7, 0, 0, -0.7), WOOD, 0); box(0.12, 0.06, 0.12, -0.36, 0.55, -0.7, '#8a8070');
          for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 6), M(0.0 + (i % 3) * 0.11, 0.06 + Math.floor(i / 3) * 0.09, 0.85, 0, 0, R90), '#7a5232', 0.1);
          const cx2 = 0.95, cz2 = 0.35; for (const s2 of [-1, 1]) add(new THREE.BoxGeometry(0.04, 1.2, 0.04), M(cx2, 0.58, cz2 + s2 * 0.15, s2 * 0.12, 0, 0), WOODD, 0); add(new THREE.BoxGeometry(0.04, 0.04, 0.32), M(cx2, 1.15, cz2), WOODD, 0);
          add(new THREE.BoxGeometry(0.05, 0.05, 0.9), M(cx2 - 0.15, 1.15, cz2 - 0.3, 0, PI / 4, 0), WOODD, 0); shaft(0.006, 0.006, 0.6, cx2 - 0.45, 0.55, cz2 - 0.6, '#d8c8a0', 3); box(0.12, 0.12, 0.12, cx2 - 0.45, 0.43, cz2 - 0.6, '#8a8070');
          wheel(cx2 + 0.12, 0.32, cz2, R90, 0.28, WOODD, 4);
          { const kx = -0.65, kz = 0.65; box(0.6, 0.06, 0.06, kx, 0.1, kz - 0.14, WOOD, 0); box(0.6, 0.06, 0.06, kx, 0.1, kz + 0.14, WOOD, 0); for (const sd of [-0.14, 0.14]) for (const dx of [-0.22, 0.22]) add(new THREE.CylinderGeometry(0.08, 0.08, 0.03, 8), M(kx + dx, 0.08, kz + sd * 1.25, R90, 0, 0), WOODD, 0); for (const sd of [-0.12, 0.12]) add(new THREE.BoxGeometry(0.05, 0.36, 0.05), M(kx + 0.05, 0.28, kz + sd, 0, 0, 0.35), WOOD, 0); box(0.05, 0.05, 0.3, kx + 0.1, 0.42, kz, WOODD, 0); add(new THREE.BoxGeometry(0.04, 0.6, 0.04), M(kx - 0.05, 0.38, kz, 0, 0, 0.9), WOODD, 0); lathe([[0, 0], [0.07, 0.02], [0.07, 0.06]], kx - 0.3, 0.22, kz, WOODD, 6); ball(0.045, kx - 0.3, 0.27, kz, '#8a8070', 6); }
          box(0.5, 0.06, 0.25, 0.15, 0.22, 0.25, WOOD, 0); for (const [a1, b1] of [[-0.2, -0.1], [0.2, -0.1], [-0.2, 0.1], [0.2, 0.1]]) post(0.15 + a1, 0.25 + b1, 0.22, WOODD, 0.015); box(0.15, 0.04, 0.06, 0.05, 0.28, 0.25, '#8a8070', 0);
          banner(-0.4, 0.58, -0.13, 0, 0.14, 0.2); flag(-1.25, 0.6, -1.25, 0.5); break;
        }
        if (e === 2) {
          pad(1.45, '#857759');
          box(1.8, 0.75, 1.1, -0.35, 0, -0.7, STONE, 0.12); roof(1.95, 1.3, 0.55, -0.35, 0.75, -0.7, R0); box(1.97, 0.04, 0.06, -0.35, 1.3, -0.7, col, 0);
          adoor(-0.35, -0.15, 0.6, 0.62, 0, STONEL); for (let i = 0; i < 4; i++) box(0.01, 0.4, 0.01, -0.55 + i * 0.13, 0, -0.13, '#5a3e24', 0); wrow(0.555, -0.7, R90, 2, 0.6, 0.35, 0.1, 0.18, 1); wrow(-0.35, -0.145, 0, 2, 1.3, 0.35, 0.1, 0.18, 1);
          chim(-1.0, 0.75, -1.05, 0.85, STONE); box(0.16, 0.06, 0.16, -1.0, 1.6, -1.05, '#555', 0);
          const tx = 0.35, tz = 0.55; for (const s2 of [-1, 1]) { add(new THREE.BoxGeometry(0.05, 0.85, 0.05), M(tx - 0.2, 0.42, tz + s2 * 0.12, s2 * 0.15, 0, 0.2), WOOD, 0); add(new THREE.BoxGeometry(0.05, 0.85, 0.05), M(tx + 0.2, 0.42, tz + s2 * 0.12, s2 * 0.15, 0, -0.2), WOOD, 0); }
          box(0.7, 0.05, 0.05, tx, 0.06, tz - 0.17, WOOD, 0); box(0.7, 0.05, 0.05, tx, 0.06, tz + 0.17, WOOD, 0); add(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), M(tx, 0.82, tz, R90, 0, 0), WOODD, 0); add(new THREE.BoxGeometry(1.1, 0.045, 0.045), M(tx + 0.1, 0.9, tz, 0, 0, 0.35), WOOD, 0); box(0.18, 0.18, 0.18, tx - 0.3, 0.6, tz, '#8a8070', 0.1);
          wheel(1.15, 0.35, -0.2, R90, 0.3, WOODD, 4); for (const s2 of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.7, 0.04), M(1.15, 0.35, -0.2 + s2 * 0.12, s2 * -0.1, 0, 0), WOODD, 0);
          for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 6), M(-1.0 + (i % 3) * 0.11, 0.06 + Math.floor(i / 3) * 0.09, 0.9, 0, 0, R90), '#7a5232', 0.1);
          flag(0.5, 0.75, -1.15, 0.6); break;
        }
        if (e === 3) {
          pad(1.45, '#9a8e78');
          box(1.9, 0.8, 1.2, -0.3, 0, -0.65, '#b5674a', 0.05); box(1.94, 0.06, 1.24, -0.3, 0.8, -0.65, STONEL, 0); hipR(1.9, 1.2, 0.45, -0.3, 0.86, -0.65, R0);
          for (const [x, z] of [[-0.9, -0.95], [-0.3, -0.95]]) { shaft(0.1, 0.13, 1.55, x, 0, z, '#9a5a44', 8); shaft(0.13, 0.13, 0.06, x, 1.5, z, '#555', 8); }
          adoor(-0.3, -0.05, 0.5, 0.55, 0, STONEL); wrow(-0.3, -0.045, 0, 4, 1.6, 0.45, 0.11, 0.2, 1); P.splice(P.length - 8 + 2, 4); wrow(0.655, -0.65, R90, 3, 0.8, 0.4, 0.11, 0.22, 1);
          box(0.12, 0.25, 1.3, 0.85, 0, -0.55, '#5a9ac8', 0); box(0.2, 0.28, 0.06, 0.85, 0, -1.2, STONE);
          const wg = new THREE.CylinderGeometry(0.42, 0.42, 0.12, 12, 1, true); add(wg, M(0.78, 0.45, -0.55, 0, 0, R90), WOODD, 0); for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.14, 0.86, 0.06), M(0.78, 0.45, -0.55, i * PI / 6, 0, 0), WOOD, 0); cyl(0.05, 0.05, 0.3, 0.7, 0.45, -0.55, '#555', 6); P[P.length - 1].m = M(0.7, 0.45, -0.55, 0, 0, R90);
          for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(0.045, 0.06, 0.55, 8), M(-0.9 + (i % 3) * 0.13, 0.08 + Math.floor(i / 3) * 0.1, 0.65, R90, 0, 0), '#3a3a3a', 0);
          for (let i = 0; i < 6; i++) ball(0.05, 0.2 + (i % 3) * 0.1, 0.09 + Math.floor(i / 3) * 0.08, 0.95, '#2a2a2a', 6);
          box(0.4, 0.04, 0.4, 0.55, 0.04, 0.7, '#7a6a5a'); flag(0.4, 0.86, -1.15, 0.6); banner(-0.75, 0.75, -0.045, 0, 0.14, 0.25); break;
        }
        if (e === 4) {
          pad(1.45, '#8c9096');
          box(2.2, 0.6, 1.3, -0.2, 0, -0.6, BRICK, 0.06);
          ext([[-0.65, 0], [-0.65, 0.32], [-0.325, 0], [-0.325, 0.32], [0, 0], [0, 0.32], [0.325, 0], [0.325, 0.32], [0.65, 0]], 2.2, -0.2, 0.6, -0.6, R90, '#6a7078');
          for (let i = 0; i < 4; i++) box(2.18, 0.26, 0.015, -0.2, 0.63, -1.25 + i * 0.325, '#8fc0d8', 0);
          sdoor(-0.2, 0.05, 0.6, 0.48, 0, '#d8d2c8'); for (let i = 0; i < 5; i++) box(0.58, 0.012, 0.01, -0.2, 0.07 + i * 0.09, 0.083, '#4a5258', 0); wrow(-0.2, 0.055, 0, 4, 1.8, 0.2, 0.16, 0.22, 3); P.splice(P.length - 8 + 2, 4);
          wrow(0.905, -0.6, R90, 4, 1.0, 0.2, 0.14, 0.25, 3);
          for (const [x, z, h] of [[-1.0, -1.05, 2.0], [-0.55, -1.05, 1.7]]) { shaft(0.12, 0.16, h, x, 0, z, '#8a4030', 8); for (let k = 1; k < 4; k++) shaft(0.165 - k * 0.01, 0.165 - k * 0.01, 0.05, x, h * k / 4, z, '#d8d2c8', 8); shaft(0.13, 0.13, 0.08, x, h, z, '#333', 8); }
          for (const z of [0.35, 1.2]) for (const x of [0.75, 1.3]) add(new THREE.BoxGeometry(0.05, 0.9, 0.05), M(x, 0.45, z), '#c8a020', 0); for (const z of [0.35, 1.2]) box(0.6, 0.06, 0.06, 1.02, 0.9, z, '#c8a020', 0); box(0.06, 0.08, 0.95, 1.02, 0.96, 0.78, '#c8a020', 0); shaft(0.006, 0.006, 0.4, 1.02, 0.55, 0.75, '#333', 3); box(0.1, 0.06, 0.1, 1.02, 0.5, 0.75, '#555');
          for (let i = 0; i < 3; i++) box(0.28, 0.18, 0.2, 0.0 + i * 0.32, 0.04, 0.75, ['#8d969e', '#6a7078', '#9a7442'][i], 0.08);
          const wx = 0.6, wz = -1.15; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) shaft(0.015, 0.015, 0.4, wx + a * 0.1, 0.6, wz + b * 0.1, STEELD, 4); cyl(0.17, 0.17, 0.25, wx, 1.0, wz, '#9a7442', 10); cone(0.18, 0.1, wx, 1.25, wz, '#6a5a4a', 10);
          banner(0.6, 0.55, 0.055, 0, 0.14, 0.2); flag(0.88, 0.04, 1.3, 0.7); break;
        }
        pad(1.45, '#c8d2dc');
        ext([[-0.8, 0], [0.8, 0], [0.78, 0.25], [0.6, 0.55], [0.3, 0.72], [0, 0.76], [-0.3, 0.72], [-0.6, 0.55], [-0.78, 0.25]], 2.2, -0.2, 0.04, -0.6, R90, WHITE);
        for (let i = 0; i < 5; i++) { const g1 = new THREE.TorusGeometry(0.79, 0.02, 3, 12, PI); add(g1, M(-1.2 + i * 0.5, 0.04, -0.6, 0, R90, 0), CYAN, 0); }
        sdoor(-0.2, 0.2, 0.6, 0.45, 0, col, 0.04);
        for (const [x, z] of [[0.4, 0.7], [-0.6, 0.75]]) { cyl(0.1, 0.12, 0.1, x, 0.04, z, STEELD, 8); add(new THREE.BoxGeometry(0.06, 0.42, 0.06), M(x, 0.32, z + 0.05, 0.4, 0, 0), '#e8eef4', 0); add(new THREE.BoxGeometry(0.05, 0.36, 0.05), M(x, 0.55, z + 0.28, 1.6, 0, 0), '#e8eef4', 0); ball(0.04, x, 0.55, z + 0.46, col, 6); }
        box(1.5, 0.08, 0.2, -0.1, 0.04, 1.05, STEELD); for (let i = 0; i < 3; i++) box(0.16, 0.12, 0.14, -0.6 + i * 0.4, 0.12, 1.05, i === 1 ? col : '#dfe6ee', 0.03);
        const px = 1.1, pz = -1.1; lathe([[0.14, 0], [0.08, 0.3], [0.05, 0.9], [0.0, 1.0]], px, 0.04, pz, '#c8d3de', 6); ball(0.1, px, 1.1, pz, CYAN, 8); torus(0.16, 0.015, px, 0.9, pz, col, 12);
        flag(1.25, 0.04, 0.2, 0.7); break;
      }
      case 'tower': {
        box(0.75, 0.04, 0.75, 0, 0, 0, '#8a7356', 0.1);
        const h = e === 0 ? 1.3 : 1.4; let top = h;
        if (e === 0) {
          for (const [x, z] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) post(x, z, h, '#6b4a2b', 0.045);
          for (const yy of [0.35, 0.8]) for (const [a, b, r] of [[0, 0.25, 0], [0.25, 0, R90]]) add(new THREE.BoxGeometry(0.62, 0.03, 0.03), M(a, yy, b, 0, r, yy < 0.5 ? 0.6 : -0.6), WOODD, 0);
          box(0.72, 0.06, 0.72, 0, h, 0, '#8a6a42'); for (let i = 0; i < 6; i++) { box(0.035, 0.2, 0.035, -0.32 + i * 0.13, h, 0.34, '#6b4a2b', 0); box(0.035, 0.2, 0.035, 0.34, h, -0.32 + i * 0.13, '#6b4a2b', 0); } box(0.72, 0.03, 0.03, 0, h + 0.18, 0.34, WOODD, 0); box(0.03, 0.03, 0.72, 0.34, h + 0.18, 0, WOODD, 0);
          for (let i = 0; i < 8; i++) box(0.12, 0.02, 0.03, 0.0, 0.1 + i * 0.16, 0.36, WOODD, 0); for (const sd of [-0.06, 0.06]) box(0.02, h, 0.02, sd, 0, 0.36, WOODD, 0);
          if (!lv) { for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) post(x, z, 0.32, WOODD, 0.015), P[P.length - 1].m = M(x, h + 0.22, z); lathe([[0.55, 0], [0.2, 0.25], [0, 0.38]], 0, h + 0.36, 0, THATCH, 8, 0.12); }
          top = h + 0.06;
        } else if (e === 1) {
          frus(0.7, 0.7, h, 0.8, 0, 0, 0, W0, 0.05); box(0.62, 0.08, 0.62, 0, h, 0, shade(W0, 0.1), 0); cren(0.62, 0.62, 0, h + 0.08, 0, W0, 0.1, 0.1);
          for (const yy of [0.35, 0.75]) { box(0.05, 0.14, 0.02, 0, yy, 0.31 - yy * 0.035, dark, 0); box(0.02, 0.14, 0.05, 0.31 - yy * 0.035, yy, 0, dark, 0); }
          box(0.4, 0.04, 0.16, 0, h - 0.35, 0.33, WOODD, 0); for (const x of [-0.18, 0.18]) add(new THREE.BoxGeometry(0.03, 0.16, 0.03), M(x, h - 0.4, 0.32, -0.6, 0, 0), WOODD, 0); sdoor(0, 0.27, 0.1, 0.16, 0, null, h - 0.33);
          sdoor(0, 0.355, 0.14, 0.24, 0); banner(0.305, h - 0.08, 0, R90, 0.12, 0.3); top = h + 0.08;
        } else if (e === 2) {
          shaft(0.3, 0.34, h, 0, 0, 0, STONE, 12); add(new THREE.CylinderGeometry(0.36, 0.31, 0.12, 12), M(0, h + 0.02, 0), STONEL, 0.05); for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2 + 0.3; box(0.05, 0.1, 0.05, Math.cos(a) * 0.32, h - 0.12, Math.sin(a) * 0.32, STONEL, 0); }
          box(0.7, 0.01, 0.7, 0, h + 0.08, 0, STONE, 0); P[P.length - 1].g = new THREE.CylinderGeometry(0.35, 0.35, 0.02, 12); crenR(0.33, 0, h + 0.08, 0, STONE, 10, 0.09);
          for (const yy of [0.35, 0.8]) { box(0.035, 0.16, 0.03, 0.22, yy, 0.24, dark, 0); P[P.length - 1].m = M(0.23, yy + 0.08, 0.235, 0, PI / 4, 0); }
          adoor(0, 0.33, 0.14, 0.24, 0, STONEL); const sx = 0.22, sz = -0.2; shaft(0.11, 0.12, h * 0.75, sx, 0, sz, STONE, 8); spire(0.14, 0.3, sx, h * 0.75, sz, R0, 8);
          box(0.68, 0.06, 0.06, 0, h - 0.28, 0, col, 0); P[P.length - 1].g = new THREE.CylinderGeometry(0.345, 0.345, 0.05, 12, 1, true); top = h + 0.1;
        } else if (e === 3) {
          frus(0.76, 0.76, 0.35, 0.82, 0, 0, 0, STONEL, 0.05); box(0.56, h - 0.3, 0.56, 0, 0.3, 0, W0, 0.03); box(0.62, 0.05, 0.62, 0, h, 0, '#f8f4ea', 0);
          for (const [x, z] of [[-0.27, 0.27], [0.27, 0.27], [0.27, -0.27]]) box(0.05, h - 0.3, 0.05, x, 0.3, z, '#d8ccb0', 0);
          wrow(0, 0.285, 0, 1, 0, 0.8, 0.1, 0.2, 1); wrow(0.285, 0, R90, 1, 0, 0.8, 0.1, 0.2, 1); wrow(0.285, 0, R90, 1, 0, 0.45, 0.08, 0.12, 0); sdoor(0, 0.385, 0.13, 0.22, 0, '#d8ccb0');
          for (let i = 0; i < 4; i++) for (const [a, b] of [[i * 0.15 - 0.22, 0.29], [0.29, i * 0.15 - 0.22]]) post(a, b, 0.1, '#f8f4ea', 0.012), P[P.length - 1].m = M(a, h + 0.1, b); box(0.6, 0.025, 0.025, 0, h + 0.15, 0.29, '#f8f4ea', 0); box(0.025, 0.025, 0.6, 0.29, h + 0.15, 0, '#f8f4ea', 0);
          if (!lv) cupola(0, h + 0.05, 0, 0.18, R0); box(0.6, 0.05, 0.03, 0, h - 0.15, 0.285, col, 0); box(0.03, 0.05, 0.6, 0.285, h - 0.15, 0, col, 0); top = h + 0.05;
        } else if (e === 4) {
          lathe([[0.3, 0], [0.24, 0.4], [0.2, h - 0.2], [0.32, h - 0.05], [0.34, h]], 0, 0, 0, CONC, 8, 0.05); add(new THREE.CylinderGeometry(0.35, 0.35, 0.06, 8), M(0, h + 0.03, 0), '#8a8e94', 0);
          for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2; post(Math.cos(a) * 0.33, Math.sin(a) * 0.33, 0.12, STEELD, 0.01); P[P.length - 1].m = M(Math.cos(a) * 0.33, h + 0.12, Math.sin(a) * 0.33); }
          torus(0.33, 0.012, 0, h + 0.18, 0, STEELD, 12); shaft(0.205, 0.205, 0.06, 0, h * 0.55, 0, col, 8);
          for (let i = 0; i < 6; i++) box(0.1, 0.015, 0.02, 0.0, 0.15 + i * 0.2, 0.27 - i * 0.012, '#555', 0); sdoor(0, 0.29, 0.13, 0.22, 0, '#8a8e94');
          if (!lv) { cyl(0.07, 0.09, 0.12, 0.15, h + 0.06, 0.1, '#444', 8); add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), M(0.19, h + 0.15, 0.16, 1.0, 0.5, 0), '#fff2b0', 0); } pole(-0.2, h + 0.06, -0.2, 0.45, '#cfd3d6'); top = h + 0.06;
        } else {
          lathe([[0.3, 0], [0.18, 0.3], [0.12, h - 0.2], [0.26, h - 0.05], [0.28, h]], 0, 0, 0, WHITE, 8, 0.03); add(new THREE.CylinderGeometry(0.29, 0.29, 0.05, 10), M(0, h + 0.025, 0), '#c8d3de', 0);
          for (const yy of [0.45, 0.85]) shaft(0.165 - yy * 0.05, 0.17 - yy * 0.05, 0.05, 0, yy, 0, CYAN, 8); torus(0.3, 0.02, 0, h - 0.15, 0, col, 14); for (const a of [0, 2.1, 4.2]) add(new THREE.BoxGeometry(0.04, 0.5, 0.12), M(Math.cos(a) * 0.2, 0.25, Math.sin(a) * 0.2, 0, -a, 0, 1, 1, 1), '#c8d3de', 0);
          if (!lv) { pole(0, h + 0.05, 0, 0.3, '#c8d3de'); ball(0.1, 0, h + 0.42, 0, CYAN, 10); torus(0.16, 0.015, 0, h + 0.42, 0, col, 12); } top = h + 0.05;
        }
        if (lv) { const tt = top; if (lv === 1) box(0.45, 0.06, 0.08, 0.05, tt, 0, '#5a3d22'); else if (lv === 2) { cyl(0.1, 0.12, 0.08, 0, tt, 0, '#4a3a2a'); P.push({ g: new THREE.CylinderGeometry(0.055, 0.07, 0.5, 10), m: M(0.2, tt + 0.1, 0, 0, 0, -1.35), c: '#2a2a2a' }); } else { box(0.4, 0.2, 0.25, 0.05, tt, 0, e >= 5 ? '#dfe6ee' : '#4d5640'); for (let i = 0; i < 3; i++) P.push({ g: new THREE.CylinderGeometry(0.035, 0.035, 0.06, 8), m: M(0.26, tt + 0.06 + i * 0.06, 0, 0, 0, Math.PI / 2), c: e >= 5 ? '#57e8ff' : '#d33' }); } }
        flag(-0.22, top, -0.22, 0.45);
        break;
      }
      case 'market': {
        const stallC = ['#c0392b', '#2c6e9b', '#e0a030', '#3a9a5a'];
        const stall = (x, z, sc, ry) => { box(0.4, 0.18, 0.3, x, 0, z, '#8a6438'); for (const [dx, dz] of [[-0.2, -0.15], [0.2, -0.15], [-0.2, 0.15], [0.2, 0.15]]) post(x + dx, z + dz, 0.42, '#5a3d1a', 0.012); for (let k = 0; k < 4; k++) P.push({ g: new THREE.BoxGeometry(0.12, 0.025, 0.42), m: M(x - 0.18 + k * 0.12, 0.44, z, 0.28, 0, 0), c: k % 2 ? '#f2ead8' : sc, sh: 0 }); for (let i = 0; i < 4; i++) ball(0.035, x - 0.12 + i * 0.08, 0.2, z, ['#e0584a', '#f2c84a', '#7ab43a', '#d07a2a'][i], 6); };
        if (e <= 1) {
          pad(0.95, '#c4b08a');
          box(1.5, 0.08, 0.5, -0.1, 0, -0.65, '#e4d6b4'); box(1.3, 0.48, 0.25, -0.1, 0.08, -0.78, W0); colsX(6, -0.75, 0.55, -0.45, 0.08, 0.45, 0.035, '#f4ead0'); box(1.5, 0.06, 0.55, -0.1, 0.53, -0.65, '#f4ead0', 0); roof(1.56, 0.6, 0.18, -0.1, 0.59, -0.65, R0); box(1.5, 0.025, 0.05, -0.1, 0.52, -0.38, col, 0);
          stall(0.45, 0.15, stallC[0]); stall(-0.35, 0.35, stallC[1]); stall(0.55, 0.65, stallC[2]);
          for (let i = 0; i < 4; i++) amph(-0.75 + i * 0.12, 0.75, 1, i % 2 ? '#c8884a' : '#b8643a'); flag(-0.85, 0.08, -0.4, 0.8); break;
        }
        if (e === 2) {
          pad(0.95, '#9a8c70');
          const hx = -0.25, hz = -0.35;
          for (const [x, z] of [[-0.6, 0], [0.1, 0], [-0.6, -0.7], [0.1, -0.7], [-0.25, 0], [-0.25, -0.7]]) box(0.1, 0.32, 0.1, hx + x + 0.25, 0, hz + z + 0.35, STONE, 0.1);
          box(0.85, 0.06, 0.85, hx, 0.32, hz, STONEL, 0); box(0.9, 0.38, 0.9, hx, 0.38, hz, PLASTER, 0.04); timber(hx, hz + 0.455, 0, 0.9, 0.38, 0.38, 3); timber(hx + 0.455, hz, R90, 0.9, 0.38, 0.38, 3);
          wrow(hx, hz + 0.46, 0, 2, 0.4, 0.5, 0.1, 0.14, 0); roof(1.04, 1.04, 0.42, hx, 0.76, hz, R0, 0); box(0.14, 0.18, 0.14, hx, 1.1, hz, WOOD, 0); spire(0.12, 0.2, hx, 1.28, hz, R0, 4); P[P.length - 1].m = M(hx, 1.38, hz, 0, PI / 4, 0); ball(0.03, hx, 1.5, hz, GOLD, 5);
          stall(-0.3, -0.35, stallC[3]);
          stall(0.6, -0.55, stallC[0]); stall(0.55, 0.35, stallC[1]); stall(-0.4, 0.6, stallC[2]);
          barrel(0.15, 0.7); barrel(0.3, 0.78); sack(0.85, 0.75); flag(-0.85, 0.06, 0.2, 0.8); break;
        }
        if (e === 3) {
          pad(0.95, '#b0a68e');
          box(1.6, 0.55, 0.6, -0.1, 0, -0.6, W0, 0.03); for (let i = 0; i < 5; i++) adoor(-0.7 + i * 0.3, -0.295, 0.2, 0.36, 0, '#d8ccb0');
          box(1.66, 0.05, 0.66, -0.1, 0.55, -0.6, '#f8f4ea', 0); frus(1.66, 0.66, 0.24, 0.7, -0.1, 0.6, -0.6, R0);
          box(0.26, 0.25, 0.26, -0.1, 0.75, -0.6, W0); clock(-0.1, 0.88, -0.465, 0, 0.08); cupola(-0.1, 1.0, -0.6, 0.12, COPPER);
          stall(0.4, 0.1, stallC[0]); stall(-0.45, 0.2, stallC[1]); stall(0.5, 0.7, stallC[2]); stall(-0.35, 0.75, stallC[3]);
          lamp(0.85, -0.1, 0.42); flag(0.8, 0.6, -0.8, 0.5); banner(0.55, 0.5, -0.295, 0, 0.12, 0.2); break;
        }
        if (e === 4) {
          pad(0.95, '#8c9096');
          box(1.6, 0.75, 0.75, -0.1, 0, -0.55, BRICK, 0.06); box(1.64, 0.1, 0.79, -0.1, 0.75, -0.55, '#e8e2d8', 0);
          box(1.5, 0.34, 0.03, -0.1, 0.02, -0.165, '#8fc0d8', 0); for (let i = 0; i < 6; i++) box(0.03, 0.34, 0.04, -0.85 + i * 0.3, 0.02, -0.16, '#3a3a3a', 0);
          for (let k = 0; k < 8; k++) P.push({ g: new THREE.BoxGeometry(0.2, 0.02, 0.28), m: M(-0.8 + k * 0.2, 0.42, -0.06, 0.45, 0, 0), c: k % 2 ? '#f2f2ee' : col, sh: 0 });
          box(0.9, 0.16, 0.03, -0.1, 0.52, -0.16, '#f2f2ee', 0); box(0.84, 0.1, 0.035, -0.1, 0.55, -0.155, col, 0);
          wrow(-0.1, -0.165, 0, 4, 1.2, 0.6, 0.12, 0.1, 3); wrow(0.705, -0.55, R90, 2, 0.4, 0.3, 0.14, 0.25, 3);
          box(0.4, 0.4, 0.4, 0.55, 0, 0.5, '#e8e2d8'); box(0.46, 0.04, 0.46, 0.55, 0.4, 0.5, col, 0); box(0.3, 0.16, 0.03, 0.55, 0.15, 0.71, '#8fc0d8', 0);
          for (let i = 0; i < 3; i++) { box(0.18, 0.26, 0.12, -0.6 + i * 0.24, 0, 0.6, ['#c0392b', '#f2c84a', '#2c6e9b'][i]); }
          lamp(0.0, 0.85, 0.5); break;
        }
        pad(0.95, '#c8d2dc');
        lathe([[0.55, 0], [0.55, 0.3], [0.45, 0.42], [0, 0.46]], -0.3, 0.04, -0.3, WHITE, 12); shaft(0.555, 0.555, 0.12, -0.3, 0.12, -0.3, CYAN, 12);
        for (let i = 0; i < 3; i++) { const a = i * 2.1; box(0.18, 0.18, 0.18, -0.3 + Math.cos(a) * 0.55, 0.75 + i * 0.07, -0.3 + Math.sin(a) * 0.55, i === 0 ? col : '#dfe6ee', 0.03); }
        torus(0.55, 0.02, -0.3, 0.78, -0.3, CYAN, 18); torus(0.45, 0.02, -0.3, 0.85, -0.3, col, 16);
        for (const [x, z, c] of [[0.55, 0.2, stallC[0]], [0.1, 0.65, stallC[1]], [0.65, 0.7, col]]) { box(0.3, 0.16, 0.22, x, 0.04, z, '#dfe6ee'); box(0.3, 0.02, 0.22, x, 0.2, z, CYAN, 0); box(0.04, 0.3, 0.04, x - 0.13, 0.2, z - 0.09, '#c8d3de', 0); box(0.34, 0.03, 0.26, x, 0.5, z, c, 0); }
        break;
      }
      case 'univ': {
        if (e <= 1) {
          pad(0.95, '#c4b08a');
          box(1.5, 0.5, 0.42, -0.15, 0, -0.7, W0); box(0.42, 0.5, 1.2, -0.75, 0, -0.1, W0); box(0.42, 0.5, 0.6, 0.39, 0, -0.4, W0);
          for (const [w, d, x, z] of [[1.56, 0.48, -0.15, -0.7], [0.48, 1.26, -0.75, -0.1], [0.48, 0.66, 0.39, -0.4]]) box(w, 0.05, d, x, 0.5, z, shade(W0, 0.1), 0);
          box(1.0, 0.015, 0.9, -0.05, 0.04, 0.0, '#e4d6b4', 0); colsX(4, -0.45, 0.15, -0.42, 0.04, 0.42, 0.03, '#f4ead0'); colsZ(3, -0.25, 0.35, -0.48, 0.04, 0.42, 0.03, '#f4ead0');
          box(0.7, 0.04, 0.12, -0.15, 0.46, -0.44, '#f4ead0', 0); box(0.12, 0.04, 0.7, -0.5, 0.46, 0.05, '#f4ead0', 0);
          wrow(0.605, -0.4, R90, 2, 0.3, 0.22, 0.08, 0.14, 0); wrow(-0.15, -0.485, 0, 2, 0.4, 0.22, 0.08, 0.14, 0); wrow(-0.75, 0.505, 0, 1, 0, 0.0, 0.18, 0.3, 0, dark);
          const tx = 0.45, tz = 0.4; frus(0.5, 0.5, 0.55, 0.85, tx, 0, tz, shade(W0, -0.05)); frus(0.4, 0.4, 0.45, 0.8, tx, 0.55, tz, W0); box(0.38, 0.05, 0.38, tx, 1.0, tz, '#f4ead0', 0);
          for (let i = 0; i < 6; i++) box(0.12, 0.03, 0.05, tx, i * 0.09, tz + 0.27 - i * 0.022, '#e4d6b4', 0); sdoor(tx, tz + 0.235, 0.1, 0.2, 0, null, 0.55); banner(tx + 0.21, 0.9, tz, R90, 0.11, 0.25);
          ball(0.06, tx, 1.18, tz, GOLD, 8); for (let i = 0; i < 3; i++) add(new THREE.TorusGeometry(0.13, 0.008, 3, 12), M(tx, 1.18, tz, i * 1.0, i * 0.7, 0), '#b8903a', 0); post(tx, tz, 0.12, '#b8903a', 0.015); P[P.length - 1].m = M(tx, 1.11, tz);
          for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 6), M(-0.2 + i * 0.04, 0.06 + i * 0.07, 0.75, 0, 0.3, R90), '#efe2c0', 0); tree(0.0, 0.1, 0.9);
          flag(-0.85, 0.55, -0.85, 0.6); break;
        }
        if (e === 2) {
          pad(0.95, '#857759');
          box(1.6, 0.55, 0.45, 0, 0, -0.65, STONE, 0.1); box(0.45, 0.55, 1.1, -0.6, 0, -0.1, STONE, 0.1);
          roof(1.7, 0.6, 0.35, 0, 0.55, -0.65, R0); roof(1.2, 0.6, 0.35, -0.6, 0.55, -0.05, R0, 1, R90);
          box(1.1, 0.25, 0.25, 0.25, 0, -0.3, STONEL, 0); for (let i = 0; i < 4; i++) arch(-0.1 + i * 0.25, 0, -0.17, 0.16, 0.22, 0.02, 0, dark); roof(1.15, 0.3, 0.12, 0.25, 0.25, -0.3, R0);
          wrow(0, -0.42, 0, 4, 1.2, 0.3, 0.09, 0.18, 1); P.splice(P.length - 8 * 1, 8); wrow(-0.37, -0.1, R90, 3, 0.7, 0.28, 0.09, 0.18, 1);
          const tx = 0.55, tz = 0.45; box(0.4, 1.25, 0.4, tx, 0, tz, STONE, 0.1); for (const [fx, fz, r] of [[tx, tz + 0.205, 0], [tx + 0.205, tz, R90]]) { arch(fx, 0.85, fz, 0.15, 0.3, 0.02, r, dark); clock(fx + (r ? 0.005 : 0), 0.6, fz + (r ? 0 : 0.005), r, 0.09); }
          adoor(tx, tz + 0.2, 0.16, 0.26, 0, STONEL); cren(0.44, 0.44, tx, 1.25, tz, STONE, 0.08); spire(0.26, 0.55, tx, 1.25, tz, R0, 4); P[P.length - 1].m = M(tx, 1.25 + 0.275, tz, 0, PI / 4, 0);
          for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) box(0.18, 0.07, 0.18, 0.05 + i * 0.3, 0.04, 0.05 + j * 0.3, '#5a8a3a', 0.2); tree(0.2, 0.2, 0.9);
          flag(tx, 1.8, tz, 0.4); banner(-0.37, 0.5, 0.3, R90, 0.12, 0.2); break;
        }
        if (e === 3) {
          pad(0.95, '#b0a68e');
          box(1.7, 0.6, 0.9, 0, 0, -0.45, W0, 0.03); box(1.76, 0.05, 0.96, 0, 0.6, -0.45, '#f8f4ea', 0); box(1.74, 0.1, 0.94, 0, 0, -0.45, shade(W0, -0.12));
          wrow(0, 0.005, 0, 6, 1.4, 0.3, 0.1, 0.2, 1); P.splice(P.length - 12 + 4, 4); wrow(0.855, -0.45, R90, 3, 0.6, 0.3, 0.1, 0.2, 1);
          colsX(4, -0.24, 0.24, 0.12, 0, 0.55, 0.035, '#f8f4ea'); box(0.62, 0.06, 0.25, 0, 0.55, 0.06, '#f8f4ea', 0); roof(0.25, 0.66, 0.2, 0, 0.61, 0.06, '#f8f4ea', 1, R90); sdoor(0, 0.0, 0.16, 0.3, 0, null, 0.0);
          hipR(1.7, 0.9, 0.28, 0, 0.65, -0.45, R0);
          box(0.4, 0.4, 0.4, 0, 0.65, -0.45, W0, 0.03); box(0.44, 0.04, 0.44, 0, 1.05, -0.45, '#f8f4ea', 0); clock(0, 0.85, -0.245, 0, 0.12); clock(0.205, 0.85, -0.45, R90, 0.12); for (const [a1, b1] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) ball(0.03, a1, 1.1, -0.45 + b1, '#f8f4ea', 5); cupola(0, 1.09, -0.45, 0.13, R0);
          const ox = 0.62, oz = 0.55; shaft(0.2, 0.2, 0.3, ox, 0, oz, STONEL, 10); dome(0.21, ox, 0.3, oz, '#d8dce0'); box(0.08, 0.2, 0.43, ox, 0.33, oz, '#2a3038', 0); P[P.length - 1].m = M(ox + 0.03, 0.4, oz + 0.03, 0.5, PI / 4, 0); add(new THREE.CylinderGeometry(0.03, 0.04, 0.3, 6), M(ox + 0.08, 0.5, oz + 0.08, 0.8, PI / 4, 0), '#7a6a3a', 0);
          hedge(0.5, 0.1, -0.5, 0.55); lamp(-0.15, 0.7, 0.35); flag(-0.8, 0.65, -0.8, 0.5); banner(-0.5, 0.5, 0.005, 0, 0.12, 0.2); break;
        }
        if (e === 4) {
          pad(0.95, '#8c9096');
          box(1.6, 0.85, 0.8, -0.1, 0, -0.5, BRICK, 0.06); for (const yy of [0.3, 0.6]) box(1.64, 0.03, 0.84, -0.1, yy, -0.5, '#e8e2d8', 0);
          roof(1.7, 0.92, 0.38, -0.1, 0.85, -0.5, '#5f646a'); for (let i = 0; i < 3; i++) { ext([[-0.1, 0], [0.1, 0], [0, 0.18]], 0.2, -0.6 + i * 0.5, 0.85, -0.12, 0, BRICK); }
          for (const yy of [0.06, 0.36, 0.64]) wrow(-0.1, -0.095, 0, 6, 1.35, yy, 0.1, 0.2, yy > 0.5 ? 1 : 3);
          wrow(0.705, -0.5, R90, 3, 0.55, 0.36, 0.1, 0.2, 3);
          const tx = 0.6, tz = 0.35; box(0.42, 1.55, 0.42, tx, 0, tz, BRICK, 0.06); for (const [fx, fz, r] of [[tx, tz + 0.215, 0], [tx + 0.215, tz, R90]]) { clock(fx, 1.35, fz, r, 0.13); wrow(fx, fz, r, 1, 0, 0.55, 0.1, 0.4, 1); }
          for (const [a, b] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) spire(0.04, 0.2, tx + a, 1.55, tz + b, '#e8e2d8', 4);
          spire(0.24, 0.6, tx, 1.55, tz, '#5f646a', 4); P[P.length - 1].m = M(tx, 1.85, tz, 0, PI / 4, 0); sdoor(tx, tz + 0.21, 0.16, 0.3, 0, '#e8e2d8');
          tree(-0.7, 0.55, 1.2); tree(-0.25, 0.7, 1.0); lamp(0.05, 0.4, 0.35); flag(-0.85, 0.85, -0.85, 0.5); banner(-0.6, 0.6, -0.095, 0, 0.12, 0.22); break;
        }
        pad(0.95, '#c8d2dc');
        ext([[-0.8, 0], [0.8, 0], [0.8, 0.3], [0.5, 0.55], [-0.5, 0.55], [-0.8, 0.3]], 0.9, -0.1, 0.04, -0.45, 0, WHITE); box(1.2, 0.05, 0.92, -0.1, 0.46, -0.45, CYAN, 0);
        wrow(-0.1, 0.005, 0, 5, 1.2, 0.14, 0.14, 0.12, 0);
        shaft(0.32, 0.32, 0.25, -0.3, 0.6, -0.5, '#dfe6ee', 12); dome(0.33, -0.3, 0.85, -0.5, '#e8eef4'); box(0.09, 0.3, 0.5, -0.3, 0.88, -0.5, '#22323c', 0); P[P.length - 1].m = M(-0.24, 1.0, -0.4, 0.6, PI / 4, 0);
        const dx = 0.6, dz = 0.45; for (const s2 of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.45, 0.04), M(dx + s2 * 0.08, 0.25, dz, 0, 0, s2 * 0.25), '#c8d3de', 0); add(new THREE.LatheGeometry([[0, 0], [0.18, 0.04], [0.32, 0.14]].map(p => new THREE.Vector2(p[0], p[1])), 12), M(dx, 0.48, dz, 0.7, PI / 4, 0), '#e8eef4', 0); P[P.length - 1].m = M(dx, 0.48, dz, -0.7, 0, -0.7);
        torus(0.2, 0.02, -0.6, 0.06, 0.55, col, 12); ball(0.08, -0.6, 0.3, 0.55, CYAN, 8); flag(0.85, 0.04, -0.85, 0.7); break;
      }
      case 'spyh': { // a narrow, dark house with a lookout tower: shutters closed, one lamp lit
        if (e <= 3) {
          const SL = '#6e6a72', WL = e === 3 ? '#8a7c6a' : '#7e705e', TB = '#3a2a1c', SLATE = '#4e5560';
          pad(0.95, '#6e6252');
          box(1.25, 0.5, 0.85, -0.25, 0, -0.2, SL, 0.08); box(1.35, 0.5, 0.95, -0.25, 0.5, -0.2, WL, 0.06);
          for (const x of [-0.85, -0.5, -0.15, 0.2, 0.37]) box(0.05, 0.5, 0.02, x, 0.5, 0.275, TB, 0); box(1.36, 0.05, 0.02, -0.25, 0.74, 0.275, TB, 0); box(1.36, 0.05, 0.02, -0.25, 0.97, 0.275, TB, 0);
          roof(1.45, 1.05, 0.62, -0.25, 1.0, -0.2, SLATE);
          chim(-0.7, 1.15, -0.45, 0.35, '#4a4448');
          wrow(-0.25, 0.276, 0, 3, 0.7, 0.62, 0.12, 0.18, 2, '#2a1d12'); wrow(-0.25, 0.226, 0, 2, 0.6, 0.12, 0.11, 0.16, 0, '#1a1410');
          adoor(0.2, 0.226, 0.2, 0.32, 0, SL); flame(0.36, 0.25, 0.28); box(0.04, 0.12, 0.04, 0.36, 0.28, 0.25, '#2a2a2a', 0);
          box(0.42, 1.35, 0.42, 0.62, 0, -0.45, SL, 0.08); box(0.5, 0.06, 0.5, 0.62, 1.35, -0.45, '#4a4a50', 0);
          for (const [x, z] of [[0.41, -0.66], [0.83, -0.66], [0.41, -0.24], [0.83, -0.24]]) shaft(0.02, 0.02, 0.3, x, 1.41, z, TB, 4);
          roof(0.56, 0.56, 0.4, 0.62, 1.71, -0.45, SLATE, 0);
          win(0.62, 1.55, -0.235, 0, '#ffcf6a'); win(0.62, 1.0, -0.235, 0, '#1a1410'); win(0.62, 0.6, -0.235, 0, '#1a1410');
          banner(0.62, 1.32, -0.235, 0, 0.16, 0.3);
          crate(-0.75, 0.55, 0.16); barrel(-0.5, 0.6); barrel(-0.42, 0.72); crate(0.75, 0.5, 0.12);
          hedge(1.0, 0.12, -0.25, 0.78); break;
        }
        pad(0.95, '#5a5e64');
        box(1.3, 0.9, 1.0, -0.2, 0, -0.25, '#5e646c', 0.03); for (const yy of [0.18, 0.5]) box(1.32, 0.2, 1.02, -0.2, yy, -0.25, e === 5 ? '#2a5a70' : '#20262e', 0);
        box(1.34, 0.05, 1.04, -0.2, 0.9, -0.25, '#4a5058', 0); sdoor(0.15, 0.255, 0.2, 0.3, 0, '#4a5058');
        shaft(0.03, 0.04, 1.6, 0.65, 0, -0.6, '#8a9098', 6); for (const yy of [0.6, 1.0, 1.4]) box(0.24, 0.02, 0.02, 0.65, yy, -0.6, '#8a9098', 0);
        ball(0.04, 0.65, 1.64, -0.6, '#ff3b30');
        P.push({ g: new THREE.SphereGeometry(0.28, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2.4), m: M(-0.4, 1.05, -0.3, -0.9, 0.6, 0), c: '#d8dcde' }); shaft(0.03, 0.03, 0.18, -0.4, 0.9, -0.3, '#8a9098', 5);
        box(0.6, 0.3, 0.04, 0.4, 0, 0.75, '#5e646c', 0); box(0.04, 0.3, 0.5, 0.7, 0, 0.5, '#5e646c', 0);
        win(-0.6, 0.62, 0.255, 0, e === 5 ? '#7ff0ff' : '#ffcf6a'); flag(-0.85, 0.04, 0.6, 0.8); break;
      }
      case 'hosp': {
        if (e <= 2) {
          pad(0.95, '#9a8c70');
          box(1.5, 0.55, 0.7, -0.1, 0, -0.5, '#e8dfcc', 0.04); box(0.6, 0.55, 0.55, 0.55, 0, 0.05, '#e8dfcc', 0.04);
          roof(1.62, 0.84, 0.45, -0.1, 0.55, -0.5, R0); roof(0.68, 0.7, 0.4, 0.55, 0.55, 0.12, R0, 1, R90);
          box(0.95, 0.3, 0.28, -0.35, 0, -0.01, STONEL, 0.05); for (let i = 0; i < 4; i++) arch(-0.7 + i * 0.23, 0, 0.135, 0.15, 0.26, 0.02, 0, dark); roof(1.0, 0.32, 0.12, -0.35, 0.3, -0.01, R0);
          adoor(0.55, 0.33, 0.16, 0.26, 0, STONEL); wrow(-0.1, -0.145, 0, 4, 1.1, 0.36, 0.08, 0.14, 1); wrow(0.855, 0.05, R90, 2, 0.3, 0.25, 0.08, 0.14, 1);
          ext([[-0.12, 0], [0.12, 0], [0.12, 0.2], [0, 0.32], [-0.12, 0.2]], 0.16, -0.1, 0.92, -0.5, 0, '#e8dfcc'); arch(-0.1, 0.96, -0.42, 0.1, 0.14, 0.02, 0, dark);
          box(0.18, 0.18, 0.02, 0.55, 0.55, 0.47, '#f2ead8', 0); cross(0.55, 0.64, 0.485, 0, 0.7);
          for (let i = 0; i < 3; i++) box(0.22, 0.06, 0.4, -0.7 + i * 0.3, 0.04, 0.6, '#6a9a4a', 0.2);
          pole(0.85, 0, 0.75, 0.8); box(0.3, 0.2, 0.015, 1.0, 0.68, 0.75, '#f2f2ee', 0); cross(1.0, 0.68, 0.76, 0, 0.6, col); break;
        }
        if (e === 3) {
          pad(0.95, '#b0a68e');
          box(1.7, 0.7, 0.6, 0, 0, -0.6, '#f4f0e6', 0.03); for (const x of [-0.6, 0.6]) box(0.45, 0.7, 0.55, x, 0, 0.0, '#f4f0e6', 0.03);
          box(1.76, 0.05, 0.66, 0, 0.7, -0.6, '#d8ccb0', 0); hipR(1.76, 0.66, 0.3, 0, 0.75, -0.6, R0); for (const x of [-0.6, 0.6]) { box(0.5, 0.05, 0.6, x, 0.7, 0.0, '#d8ccb0', 0); hipR(0.5, 0.6, 0.25, x, 0.75, 0.0, R0); wrow(x, 0.28, 0, 2, 0.22, 0.4, 0.09, 0.18, 2); wrow(x, 0.28, 0, 1, 0, 0.08, 0.12, 0.2, 2); }
          wrow(0, -0.295, 0, 3, 0.5, 0.4, 0.09, 0.18, 2); adoor(0, -0.295, 0.2, 0.32, 0, '#d8ccb0'); roof(0.06, 0.32, 0.1, 0, 0.36, -0.28, '#d8ccb0', 1, R90);
          wrow(0.855, -0.6, R90, 2, 0.3, 0.4, 0.09, 0.18, 2);
          box(0.3, 0.3, 0.02, 0, 0.75, -0.28, '#f4f0e6', 0); cross(0, 0.88, -0.265, 0, 0.8); cupola(0, 1.0, -0.6, 0.12, COPPER);
          lathe([[0.15, 0], [0.16, 0.08], [0.13, 0.09]], 0, 0.04, 0.45, STONEL, 10); hedge(0.4, 0.1, -0.1, 0.8); tree(0.6, 0.7); flag(-0.85, 0.75, -0.85, 0.5); break;
        }
        if (e === 4) {
          pad(0.95, '#8c9096');
          box(1.4, 1.0, 0.9, -0.2, 0, -0.45, '#f2f2ee', 0.03); for (const yy of [0.2, 0.45, 0.7]) { box(1.42, 0.14, 0.92, -0.2, yy, -0.45, '#6a9ac0', 0); box(1.44, 0.04, 0.94, -0.2, yy + 0.16, -0.45, '#f2f2ee', 0); }
          box(1.42, 0.06, 0.92, -0.2, 1.0, -0.45, '#d8dcde', 0); cyl(0.3, 0.3, 0.02, -0.3, 1.06, -0.45, '#4a4f55', 14); box(0.04, 0.005, 0.2, -0.38, 1.08, -0.45, '#f2f2ee', 0); box(0.04, 0.005, 0.2, -0.22, 1.08, -0.45, '#f2f2ee', 0); box(0.16, 0.005, 0.04, -0.3, 1.08, -0.45, '#f2f2ee', 0); torus(0.3, 0.012, -0.3, 1.08, -0.45, '#e8c048', 16);
          box(0.4, 0.3, 0.4, 0.15, 1.06, -0.7, '#d8dcde'); box(0.42, 0.42, 0.03, -0.2, 0.55, 0.005, '#f2f2ee', 0); cross(-0.2, 0.76, 0.025, 0, 1.2);
          box(0.6, 0.04, 0.5, 0.45, 0.32, 0.3, '#f2f2ee', 0); for (const [x, z] of [[0.2, 0.52], [0.7, 0.52]]) post(x, z, 0.32, '#d8dcde', 0.02); sdoor(0.45, 0.005, 0.3, 0.3, 0, '#d8dcde');
          box(0.36, 0.16, 0.18, 0.45, 0.04, 0.3, '#f2f2ee'); box(0.12, 0.12, 0.18, 0.6, 0.2, 0.3, '#f2f2ee'); box(0.37, 0.03, 0.19, 0.45, 0.12, 0.3, '#dd3333', 0); for (const [x, z] of [[0.33, 0.21], [0.57, 0.21], [0.33, 0.39], [0.57, 0.39]]) add(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 8), M(x, 0.08, z, R90, 0, 0), '#222', 0);
          tree(-0.75, 0.6, 1.1); flag(-0.85, 0.04, 0.2, 0.8); break;
        }
        pad(0.95, '#c8d2dc');
        lathe([[0.75, 0], [0.75, 0.15], [0.68, 0.35], [0.5, 0.55], [0.25, 0.68], [0, 0.7]], -0.1, 0.04, -0.3, WHITE, 14); shaft(0.752, 0.752, 0.08, -0.1, 0.12, -0.3, CYAN, 14);
        box(0.26, 0.26, 0.04, -0.1, 0.45, 0.32, '#f2f2ee', 0); P[P.length - 1].m = M(-0.1, 0.52, 0.32, -0.6, 0, 0); cross(-0.1, 0.53, 0.34, 0, 0.9, '#ff3b4a'); P[P.length - 1].m = M(-0.1, 0.53, 0.345, -0.6, 0, 0); P[P.length - 2].m = M(-0.1, 0.53, 0.345, -0.6, 0, 0);
        box(0.3, 0.26, 0.3, -0.1, 0.04, 0.5, '#dfe6ee'); sdoor(-0.1, 0.655, 0.16, 0.2, 0, null, 0.04);
        for (const [x, z] of [[0.65, 0.35], [0.7, -0.6]]) { lathe([[0.16, 0], [0.16, 0.1], [0.1, 0.2], [0, 0.22]], x, 0.04, z, WHITE, 10); shaft(0.162, 0.162, 0.03, x, 0.1, z, '#ff3b4a', 10); }
        torus(0.82, 0.025, -0.1, 0.06, -0.3, col, 22); pole(0.85, 0.04, 0.85, 0.6, '#c8d3de'); ball(0.05, 0.85, 0.7, 0.85, '#ff3b4a', 6); break;
      }
      case 'fort': {
        if (e <= 2) {
          const wl2 = e === 2 ? '#9d978c' : e === 1 ? shade(W0, -0.05) : '#8a6238', hh = 0.6;
          pad(1.45, '#7a7060');
          if (e === 0) { const ps = []; for (let i = 0; i < 12; i++) { ps.push([-1.35 + i * 0.245, -1.35], [-1.35 + i * 0.245, 1.35]); } for (let i = 1; i < 11; i++) ps.push([-1.35, -1.35 + i * 0.245], [1.35, -1.35 + i * 0.245]); stakes(ps, 0.6); box(0.8, 0.7, 0.8, 0, 0, 0, WOOD); roof(0.95, 0.95, 0.4, 0, 0.7, 0, THATCH); flag(0, 1.1, 0, 0.5); break; }
          for (const [w, d, x, z] of [[2.3, 0.2, 0, -1.15], [2.3, 0.2, 0, 1.15], [0.2, 2.3, -1.15, 0], [0.2, 2.3, 1.15, 0]]) { box(w, hh, d, x, 0, z, wl2, 0.12); cren(w, d, x, hh, z, wl2, 0.1); }
          for (const [x, z] of [[-1.15, -1.15], [1.15, -1.15], [-1.15, 1.15], [1.15, 1.15]]) { if (e === 2) { shaft(0.27, 0.3, hh + 0.4, x, 0, z, wl2, 10); add(new THREE.CylinderGeometry(0.31, 0.31, 0.04, 10), M(x, hh + 0.42, z), STONEL, 0); spire(0.34, 0.5, x, hh + 0.44, z, R0, 10); box(0.035, 0.14, 0.03, x + 0.2, 0.5, z + 0.2, dark, 0); P[P.length - 1].m = M(x + 0.21, 0.55, z + 0.21, 0, PI / 4, 0); } else { box(0.5, hh + 0.35, 0.5, x, 0, z, wl2, 0.1); cren(0.5, 0.5, x, hh + 0.35, z, wl2, 0.1); } }
          const kz = -0.25; box(1.0, 1.35, 0.95, 0, 0, kz, shade(wl2, 0.05), 0.1); cren(1.0, 0.95, 0, 1.35, kz, wl2, 0.11);
          for (const [x, z] of [[-0.5, kz + 0.475], [0.5, kz + 0.475], [0.5, kz - 0.475], [-0.5, kz - 0.475]]) { shaft(0.12, 0.12, 0.3, x, 1.2, z, wl2, 8); spire(0.15, 0.3, x, 1.5, z, e === 2 ? R0 : shade(W0, -0.15), 8); }
          if (e === 2) roof(0.8, 0.75, 0.5, 0, 1.35, kz, R0, 0.2); wrow(0, kz + 0.48, 0, 3, 0.5, 0.85, 0.08, 0.18, 1); wrow(0.505, kz, R90, 3, 0.5, 0.85, 0.08, 0.18, 1); banner(0, 0.7, kz + 0.48, 0, 0.18, 0.35); banner(0.5, 0.7, kz, R90, 0.18, 0.35);
          box(0.7, 0.85, 0.42, 0, 0, 1.15, wl2, 0.12); cren(0.7, 0.42, 0, 0.85, 1.15, wl2, 0.1); adoor(0, 1.37, 0.3, 0.5, 0, STONEL); for (let i = 0; i < 4; i++) box(0.015, 0.35, 0.02, -0.1 + i * 0.065, 0.0, 1.385, '#3a3a3a', 0); for (const x of [-0.25, 0.25]) banner(x, 0.75, 1.37, 0, 0.1, 0.25);
          flag(0, e === 2 ? 1.85 : 1.45, kz, 0.6); flag(1.15, e === 2 ? 1.5 : 1.05, -1.15, 0.4); break;
        }
        if (e === 3) {
          pad(1.45, '#6f7a52');
          const sp = []; for (let i = 0; i < 4; i++) { const a = i * R90; const p1 = [Math.cos(a) * 1.45, Math.sin(a) * 1.45], a2 = a + PI / 4; sp.push(p1, [Math.cos(a2 - 0.3) * 0.95, Math.sin(a2 - 0.3) * 0.95], [Math.cos(a2) * 1.45 * 0.9, Math.sin(a2) * 1.45 * 0.9], [Math.cos(a2 + 0.3) * 0.95, Math.sin(a2 + 0.3) * 0.95]); }
          const sh2 = new THREE.Shape(sp.map(p => new THREE.Vector2(p[0], p[1]))); const hole = new THREE.Path(sp.map(p => new THREE.Vector2(p[0] * 0.78, p[1] * 0.78))); sh2.holes.push(hole);
          const sg = new THREE.ExtrudeGeometry(sh2, { depth: 0.42, bevelEnabled: false }); sg.rotateX(-R90); add(sg, M(0, 0.04, 0, 0, PI / 4, 0), '#a49a86', 0.08);
          const tg = new THREE.ExtrudeGeometry(sh2, { depth: 0.04, bevelEnabled: false }); tg.rotateX(-R90); add(tg, M(0, 0.46, 0, 0, PI / 4, 0, 1.0, 1, 1.0), '#6f8a4a', 0.1);
          box(1.1, 0.55, 0.8, 0, 0.04, -0.1, W0, 0.03); hipR(1.16, 0.86, 0.4, 0, 0.59, -0.1, R0); wrow(0, 0.305, 0, 4, 0.8, 0.25, 0.08, 0.16, 0); wrow(0.555, -0.1, R90, 3, 0.5, 0.25, 0.08, 0.16, 0); chim(0.3, 0.7, -0.3, 0.3, '#9a5a44');
          for (let i = 0; i < 4; i++) { const a = i * R90 + PI / 4; const x = Math.cos(a) * 1.2, z = Math.sin(a) * 1.2; add(new THREE.CylinderGeometry(0.035, 0.05, 0.36, 8), M(x * 1.05, 0.55, z * 1.05, R90, -a + R90, 0), '#2a2a2a', 0); P[P.length - 1].m = M(x * 1.0, 0.55, z * 1.0, 0, -a, R90); box(0.12, 0.08, 0.16, x * 0.92, 0.46, z * 0.92, WOODD, 0); }
          const gz = 1.05; box(0.45, 0.5, 0.3, 0, 0.04, gz, '#b8ae98', 0.06); roof(0.5, 0.35, 0.15, 0, 0.54, gz, '#a49a86'); adoor(0, gz + 0.155, 0.22, 0.36, 0, STONEL, 0.04); banner(0.18, 0.5, gz + 0.155, 0, 0.08, 0.18);
          pole(0, 0.04, -0.75, 1.5, '#cfd3d6'); box(0.4, 0.24, 0.015, 0.21, 1.3, -0.75, col, 0); for (const [x, z] of [[-0.5, 0.55], [0.6, 0.45]]) for (let i = 0; i < 3; i++) ball(0.045, x + i * 0.09, 0.08, z, '#2a2a2a', 6);
          break;
        }
        if (e === 4) {
          pad(1.45, '#7d806e');
          const hx = [[-1.35, 0], [-0.7, -1.2], [0.7, -1.2], [1.35, 0], [0.7, 1.2], [-0.7, 1.2]];
          const sh2 = new THREE.Shape(hx.map(p => new THREE.Vector2(p[0], p[1]))); sh2.holes.push(new THREE.Path(hx.map(p => new THREE.Vector2(p[0] * 0.82, p[1] * 0.82))));
          const sg = new THREE.ExtrudeGeometry(sh2, { depth: 0.45, bevelEnabled: false }); sg.rotateX(-R90); add(sg, M(0, 0.04, 0), CONC, 0.06);
          for (const [x, z] of hx) { cyl(0.22, 0.26, 0.55, x * 0.95, 0.04, z * 0.95, '#9a988e', 8); box(0.2, 0.04, 0.04, x * 0.95 + 0.2, 0.42, z * 0.95 + 0.05, '#2a2a2a', 0); add(new THREE.CylinderGeometry(0.02, 0.025, 0.3, 6), M(x * 0.95 + (x > 0 ? 0.18 : -0.18) * 0, 0.52, z * 0.95, R90, Math.atan2(x, z), 0), '#3a3a3a', 0); }
          frus(1.0, 0.8, 0.5, 0.85, 0, 0.04, -0.15, '#8f9284'); box(0.8, 0.05, 0.08, 0, 0.3, 0.26, '#222', 0); box(0.08, 0.05, 0.6, 0.47, 0.3, -0.15, '#222', 0);
          for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.16, 0.08, 0.1), M(-0.5 + i * 0.17, 0.08, 0.7, 0, 0, 0), '#b8a878', 0.2);
          for (const [a, b] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) add(new THREE.BoxGeometry(0.02, 0.9, 0.02), M(0.75 + a * 0.4, 0.95, -0.55 + b * 0.4, b, 0, -a), STEELD, 0); box(0.36, 0.04, 0.08, 0.75, 1.42, -0.55, '#c8ccd2', 0); P[P.length - 1].m = M(0.75, 1.42, -0.55, 0, 0.7, 0);
          sdoor(0, 1.13, 0.35, 0.32, 0, '#5d666e', 0.04); pole(-0.3, 0.54, -0.15, 1.0, '#cfd3d6'); box(0.36, 0.22, 0.015, -0.11, 1.3, -0.15, col, 0);
          box(0.5, 0.12, 0.3, -0.6, 0.04, 0.2, '#5a6a4a'); add(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 6), M(-0.4, 0.22, 0.2, 0, 0, R90), '#4a5a3a', 0); box(0.25, 0.08, 0.2, -0.6, 0.16, 0.2, '#4a5a3a');
          break;
        }
        pad(1.45, '#aab6c2');
        const hx = []; for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; hx.push([Math.cos(a) * 1.42, Math.sin(a) * 1.42]); }
        const sh2 = new THREE.Shape(hx.map(p => new THREE.Vector2(p[0], p[1]))); sh2.holes.push(new THREE.Path(hx.map(p => new THREE.Vector2(p[0] * 0.85, p[1] * 0.85))));
        const sg = new THREE.ExtrudeGeometry(sh2, { depth: 0.5, bevelEnabled: false }); sg.rotateX(-R90); add(sg, M(0, 0.04, 0), WHITE, 0.03);
        const sg2 = new THREE.ExtrudeGeometry(sh2, { depth: 0.06, bevelEnabled: false }); sg2.rotateX(-R90); add(sg2, M(0, 0.36, 0, 0, 0, 0, 1.005, 1, 1.005), CYAN, 0);
        for (const [x, z] of hx) { cyl(0.2, 0.24, 0.7, x, 0.04, z, '#dfe6ee', 8); dome(0.2, x, 0.74, z, '#c8d3de'); add(new THREE.CylinderGeometry(0.025, 0.025, 0.35, 6), M(x + 0.1, 0.8, z + 0.1, 0, PI / 4, R90), STEELD, 0); shaft(0.205, 0.245, 0.06, x, 0.5, z, col, 8); }
        cyl(0.5, 0.55, 0.6, 0, 0.04, 0, '#dfe6ee', 12); lathe([[1.15, 0], [1.1, 0.35], [0.9, 0.7], [0.55, 0.95], [0, 1.05]], 0, 0.04, 0, '#7ff0ff', 16, 0); P[P.length - 1].sh = 0;
        pole(0, 0.64, 0, 0.75, '#c8d3de'); ball(0.07, 0, 1.45, 0, col, 8); sdoor(0, 1.28, 0.36, 0.35, 0, col, 0.04);
        break;
      }
      case 'temple': {
        if (e <= 1) {
          pad(0.95, '#bfae8c');
          if (e === 0) { for (let i = 0; i < 9; i++) { const a = i / 9 * PI * 2; frus(0.16, 0.12, 0.5 + (i % 3) * 0.1, 0.7, Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72, '#8f887c', 0.15); } box(0.8, 0.08, 0.2, 0, 0.6, -0.72, '#8f887c'); box(0.5, 0.25, 0.3, 0, 0, 0, '#a09888', 0.15); flame(0, 0, 0.25); flag(0.85, 0, 0.85, 0.8); break; }
          frus(1.75, 1.45, 0.2, 0.9, 0, 0, -0.1, '#d8ccb0'); box(1.5, 0.06, 1.2, 0, 0.2, -0.1, '#e4d8bc', 0);
          box(0.95, 0.55, 0.7, 0, 0.26, -0.2, '#e8dcc0');
          const cc = '#f4ecda'; colsX(6, -0.62, 0.62, 0.38, 0.26, 0.55, 0.045, cc); colsX(6, -0.62, 0.62, -0.58, 0.26, 0.55, 0.045, cc); for (let j = 1; j < 4; j++) { column(-0.62, 0.26, 0.38 - j * 0.24, 0.55, 0.045, cc); column(0.62, 0.26, 0.38 - j * 0.24, 0.55, 0.045, cc); }
          box(1.42, 0.1, 1.12, 0, 0.81, -0.1, '#efe4cc', 0); box(1.43, 0.03, 1.13, 0, 0.84, -0.1, col, 0);
          roof(1.18, 1.46, 0.28, 0, 0.91, -0.1, R0, 1, R90); ext([[-0.7, 0], [0.7, 0], [0, 0.27]], 0.03, 0, 0.91, 0.47, 0, '#f4ecda'); ext([[-0.18, 0.04], [0.18, 0.04], [0, 0.17]], 0.035, 0, 0.91, 0.475, 0, col);
          for (const x of [-0.7, 0.7]) ball(0.04, x, 0.95, 0.47, GOLD, 6); ball(0.045, 0, 1.2, 0.47, GOLD, 6);
          sdoor(0, 0.15, 0.2, 0.34, 0, GOLD, 0.26); steps(3, 0.6, 0, 0.62, 0);
          for (const x of [-0.75, 0.75]) { cyl(0.06, 0.09, 0.2, x, 0.04, 0.8, '#b8903a', 8); flame(x, 0.8, 0.22); } flag(0.85, 0.04, -0.85, 0.8); break;
        }
        if (e === 2) {
          pad(0.95, '#8f887a');
          box(0.7, 0.65, 1.4, -0.25, 0, -0.25, STONE, 0.1); roof(1.4, 0.82, 0.55, -0.25, 0.65, -0.25, R0, 1, R90);
          for (let i = 0; i < 3; i++) { box(0.1, 0.5, 0.14, 0.16, 0, -0.75 + i * 0.4, shade(STONE, -0.08), 0.05); frus(0.1, 0.14, 0.12, 0.3, 0.16, 0.5, -0.75 + i * 0.4, shade(STONE, -0.08)); }
          wrow(0.105, -0.35, R90, 3, 0.8, 0.22, 0.08, 0.3, 1); shaft(0.32, 0.32, 0.65, -0.25, 0, -0.95, STONE, 8); P.pop(); lathe([[0.34, 0], [0.34, 0.65], [0.3, 0.75], [0, 0.95]], -0.25, 0, -0.95, R0, 8); P[P.length - 1].m = M(-0.25, 0, -1.0 + 0.05, 0, 0, 0, 1, 1, 0.7);
          const tz = 0.62; box(0.6, 1.2, 0.5, -0.25, 0, tz, STONE, 0.1); cren(0.6, 0.5, -0.25, 1.2, tz, STONE, 0.08); spire(0.27, 0.85, -0.25, 1.2, tz, R0, 8); for (const [x, z] of [[-0.52, tz + 0.22], [0.02, tz + 0.22]]) spire(0.04, 0.22, x, 1.2, z, STONE, 4);
          adoor(-0.25, tz + 0.25, 0.22, 0.38, 0, STONEL); add(new THREE.CylinderGeometry(0.12, 0.12, 0.02, 12), M(-0.25, 0.7, tz + 0.26, R90, 0, 0), '#3a6aa8', 0); torus(0.12, 0.02, -0.25, 0.7, tz + 0.26, STONEL, 12); P[P.length - 1].m = M(-0.25, 0.7, tz + 0.265);
          arch(-0.25, 0.95, tz + 0.255, 0.14, 0.2, 0.02, 0, dark); arch(0.055, 0.95, tz, 0.14, 0.2, 0.02, R90, dark);
          cross(-0.25, 2.12, tz, 0, 0.6, GOLD); cross(-0.25, 2.12, tz, R90, 0.6, GOLD); banner(0.055, 0.6, tz, R90, 0.14, 0.3);
          for (let i = 0; i < 3; i++) { frus(0.1, 0.06, 0.18, 0.7, 0.55 + (i % 2) * 0.2, 0.04, 0.3 + i * 0.22, '#9a958c'); } flag(0.75, 0.04, -0.75, 0.7); break;
        }
        if (e === 3) {
          pad(0.95, '#b0a68e');
          box(1.3, 0.6, 1.3, 0, 0, -0.2, W0, 0.03); box(1.36, 0.05, 1.36, 0, 0.6, -0.2, '#f8f4ea', 0); box(1.34, 0.1, 1.34, 0, 0, -0.2, shade(W0, -0.12));
          for (const [x, z] of [[-0.65, 0.45], [0.65, 0.45], [0.65, -0.85]]) box(0.06, 0.6, 0.06, x, 0, z, '#d8ccb0', 0);
          shaft(0.42, 0.42, 0.32, 0, 0.65, -0.2, W0, 12); for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2 + 0.2; box(0.04, 0.32, 0.04, Math.cos(a) * 0.43, 0.65, -0.2 + Math.sin(a) * 0.43, '#f8f4ea', 0); }
          for (let i = 0; i < 3; i++) arch(Math.cos(0.3 + i * 0.5) * 0.425, 0.71, -0.2 + Math.sin(0.3 + i * 0.5) * 0.425, 0.08, 0.16, 0.02, R90 - 0.3 - i * 0.5, glass);
          lathe([[0.45, 0], [0.43, 0.14], [0.36, 0.3], [0.24, 0.42], [0.1, 0.48], [0, 0.49]], 0, 0.97, -0.2, COPPER, 12); cupola(0, 1.44, -0.2, 0.08, COPPER); cross(0, 1.78, -0.2, PI / 4, 0.45, GOLD);
          colsX(4, -0.36, 0.36, 0.62, 0, 0.6, 0.04, '#f8f4ea'); box(0.9, 0.06, 0.35, 0, 0.6, 0.6, '#f8f4ea', 0); roof(0.36, 0.94, 0.24, 0, 0.66, 0.6, '#f8f4ea', 1, R90); ext([[-0.14, 0.03], [0.14, 0.03], [0, 0.12]], 0.02, 0, 0.66, 0.78, 0, col);
          adoor(0, 0.455, 0.22, 0.4, 0, '#d8ccb0'); wrow(0.655, -0.2, R90, 3, 0.8, 0.22, 0.1, 0.24, 1);
          for (const x of [-0.55, 0.55]) { box(0.22, 0.95, 0.22, x, 0, 0.32, W0, 0.03); cupola(x, 0.95, 0.32, 0.1, R0); } steps(3, 0.9, 0, 0.8, 0);
          flag(-0.85, 0.04, -0.85, 0.8); break;
        }
        if (e === 4) {
          pad(0.95, '#8c9096');
          box(0.9, 0.7, 1.5, -0.2, 0, -0.2, '#c9c4b8', 0.04); roof(1.55, 1.0, 0.55, -0.2, 0.7, -0.2, '#5f646a', 1, R90);
          for (let i = 0; i < 4; i++) { box(0.08, 0.7, 0.1, 0.27, 0, -0.85 + i * 0.4, '#b8b2a6', 0.03); } wrow(0.255, -0.25, R90, 3, 0.8, 0.12, 0.12, 0.45, 1);
          ext([[-0.45, 0], [0.45, 0], [0.45, 0.7], [0, 1.25], [-0.45, 0.7]], 0.1, -0.2, 0, 0.58, 0, '#d8d4ca'); arch(-0.2, 0.1, 0.64, 0.4, 0.75, 0.02, 0, '#7fb0d8'); for (let i = 0; i < 3; i++) box(0.015, 0.5, 0.025, -0.33 + i * 0.13, 0.1, 0.65, '#555', 0); sdoor(-0.2, 0.63, 0.2, 0.28, 0, '#d8d4ca');
          const tx = 0.55, tz = 0.4; frus(0.32, 0.32, 1.75, 0.6, tx, 0, tz, '#d8d4ca', 0.03); for (let i = 0; i < 3; i++) box(0.04, 0.35, 0.02, tx, 0.8 + i * 0.0, tz + 0.12, dark, 0); P.splice(P.length - 2, 2); cross(tx, 1.95, tz, PI / 4, 0.8, GOLD); clock(tx, 1.35, tz + 0.115, 0, 0.07);
          banner(-0.2, 1.3, 0.64, 0, 0.12, 0.2); hedge(0.5, 0.1, -0.7, 0.8); tree(0.7, -0.55); flag(-0.8, 0.04, -0.85, 0.7); break;
        }
        pad(0.95, '#c8d2dc');
        lathe([[0.8, 0], [0.8, 0.12], [0.6, 0.18], [0.55, 0.4], [0.45, 0.46]], 0, 0.04, 0, '#dfe6ee', 8); shaft(0.56, 0.6, 0.18, 0, 0.18, 0, CYAN, 8);
        lathe([[0.4, 0], [0.32, 0.6], [0.18, 1.3], [0.06, 1.9], [0, 2.1]], 0, 0.5, 0, WHITE, 6, 0.02);
        for (let i = 0; i < 3; i++) { const a = i * 2.1; add(new THREE.BoxGeometry(0.05, 1.3, 0.16), M(Math.cos(a) * 0.3, 1.0, Math.sin(a) * 0.3, 0, -a, Math.cos(a) * 0.1), CYAN, 0); }
        torus(0.5, 0.025, 0, 1.6, 0, col, 18); torus(0.32, 0.02, 0, 2.0, 0, GOLD, 14); ball(0.07, 0, 2.7, 0, '#ffffff', 8);
        sdoor(0, 0.46, 0.2, 0.3, 0, null, 0.22); steps(3, 0.4, 0, 0.62, 0, '#dfe6ee');
        flag(0.85, 0.04, -0.85, 0.7); break;
      }
      case 'wall': case 'gate': { // the placing ghost: a straight piece, or a closed gate with its towers
        if (t === 'wall') { P.push(...this.wallParts(e, 3, 0)); break; }
        P.push(...this.gateParts(e, ci, true, true, 0));
        for (const sg of [1, -1]) for (const q of this.leafParts(e, sg)) { q.m.premultiply(M(-sg * this.GATE.hx, 0, this.GATE.hz)); P.push(q); }
        break;
      }
      case 'dock': {
        const dk = e >= 4 ? (e === 5 ? '#dfe6ee' : '#8a8e94') : e === 1 || e === 3 ? '#b0a690' : '#9a7442';
        box(2.0, 0.08, 2.0, 0, 0, 0, dk, 0.15);
        if (e <= 2 && e !== 1) for (let i = 0; i < 10; i++) box(0.012, 0.085, 2.0, -0.9 + i * 0.2, 0, 0, shade(dk, -0.2), 0);
        for (const [x, z] of [[-0.95, 0.95], [0.95, 0.95], [0.95, -0.95], [0.95, 0.1], [0.1, 0.95]]) cyl(0.05, 0.05, 0.4, x, -0.3, z, e >= 4 ? '#6a6e74' : '#5a3d1a', 6);
        for (const [x, z] of [[0.9, 0.55], [0.55, 0.9], [0.9, -0.4]]) cyl(0.04, 0.05, 0.1, x, 0.08, z, e === 5 ? CYAN : '#3a3a3a', 6);
        if (e === 0) {
          hut(-0.45, -0.45, 0.32, 0.26);
          for (let i = 0; i < 2; i++) { lathe([[0.0, -0.3], [0.08, -0.15], [0.09, 0.15], [0.0, 0.3]], 0.35 + i * 0.25, 0.12, 0.35, '#7a5232', 6); P[P.length - 1].m = M(0.35 + i * 0.25, 0.14, 0.4, R90, 0, 0, 1, 1, 0.5); }
          for (const x of [-0.8, -0.6]) post(x, 0.5, 0.4, WOODD, 0.02); box(0.3, 0.02, 0.02, -0.7, 0.36, 0.5, WOODD, 0); for (let i = 0; i < 3; i++) box(0.02, 0.18, 0.02, -0.78 + i * 0.08, 0.2, 0.5, '#b0b0a0', 0);
          flag(-0.8, 0.08, 0.85, 0.6); break;
        }
        if (e === 1) {
          box(0.95, 0.5, 0.85, -0.45, 0.08, -0.45, W0); for (let i = 0; i < 2; i++) vault(0.24, 0.89, -0.69 + i * 0.48, 0.58, -0.45, 0, R0, 8);
          sdoor(-0.45, -0.02, 0.24, 0.3, 0, '#f0e2c0', 0.08);
          const lx = 0.6, lz = -0.6; frus(0.34, 0.34, 0.95, 0.65, lx, 0.08, lz, '#e4d6b4'); box(0.26, 0.04, 0.26, lx, 1.03, lz, '#f4ead0', 0); for (const [a, b] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]]) post(lx + a, lz + b, 0.16, '#f4ead0', 0.015), P[P.length - 1].m = M(lx + a, 1.15, lz + b); roof(0.28, 0.28, 0.12, lx, 1.23, lz, R0, 0); flame(lx, lz, 1.06);
          for (let i = 0; i < 4; i++) amph(0.1 + i * 0.12, 0.6, 1); flag(-0.8, 0.08, 0.6, 0.7); banner(-0.1, 0.5, -0.02, 0, 0.12, 0.18); break;
        }
        if (e === 2) {
          box(0.9, 0.42, 0.95, -0.45, 0.08, -0.4, '#7a5634', 0.08); timber(-0.45, 0.08, 0, 0.9, 0.08, 0.42, 3); roof(0.98, 1.12, 0.5, -0.45, 0.5, -0.4, R0, 1, R90); adoor(-0.45, 0.085, 0.36, 0.34, 0, WOODD, 0.08);
          const cx2 = 0.55, cz2 = -0.5; wheel(cx2, 0.4, cz2, PI / 4, 0.28, WOODD, 4); for (const s2 of [-1, 1]) add(new THREE.BoxGeometry(0.04, 1.2, 0.04), M(cx2 + s2 * 0.08, 0.65, cz2 - s2 * 0.08, 0, PI / 4, s2 * 0.1), WOODD, 0); add(new THREE.BoxGeometry(0.05, 0.05, 0.85), M(cx2 + 0.15, 1.2, cz2 + 0.15, 0.3, PI / 4, 0), WOODD, 0); shaft(0.006, 0.006, 0.5, cx2 + 0.38, 0.6, cz2 + 0.38, '#d8c8a0', 3); box(0.12, 0.12, 0.12, cx2 + 0.38, 0.48, cz2 + 0.38, '#9a7442', 0.15);
          crate(0.35, 0.55, 0.16); barrel(0.62, 0.68); barrel(0.2, 0.75); flag(-0.8, 0.08, 0.6, 0.7); break;
        }
        if (e === 3) {
          box(0.9, 0.6, 0.9, -0.45, 0.08, -0.45, '#b5674a', 0.05); roof(0.95, 0.95, 0.4, -0.45, 0.68, -0.45, R0, 0); wrow(-0.45, 0.005, 0, 2, 0.4, 0.45, 0.1, 0.14, 2); adoor(-0.45, 0.005, 0.24, 0.34, 0, STONEL, 0.08);
          const lx = 0.55, lz = -0.55; lathe([[0.22, 0], [0.16, 1.1], [0.2, 1.12]], lx, 0.08, lz, '#f4efe2', 10); for (let i = 0; i < 3; i++) shaft(0.2 - i * 0.022, 0.21 - i * 0.022, 0.12, lx, 0.2 + i * 0.35, lz, '#c0392b', 10); shaft(0.13, 0.13, 0.16, lx, 1.2, lz, '#ffe07a', 8); P[P.length - 1].sh = 0; cone(0.17, 0.14, lx, 1.36, lz, '#3a3a3a', 10); torus(0.2, 0.015, lx, 1.2, lz, '#3a3a3a', 12);
          crate(0.35, 0.55, 0.16); barrel(0.62, 0.68); for (let i = 0; i < 3; i++) add(new THREE.TorusGeometry(0.05, 0.015, 4, 8), M(0.05 + i * 0.1, 0.1, 0.65, R90, 0, 0), '#d8c8a0', 0); flag(-0.8, 0.08, 0.6, 0.7); break;
        }
        if (e === 4) {
          box(0.9, 0.55, 0.9, -0.45, 0.08, -0.45, '#9aa0a8', 0.05); box(0.94, 0.04, 0.94, -0.45, 0.63, -0.45, '#6a7078', 0); sdoor(-0.45, 0.005, 0.5, 0.42, 0, '#5d666e', 0.08); for (let i = 0; i < 5; i++) box(0.48, 0.01, 0.01, -0.45, 0.12 + i * 0.08, 0.025, '#4a5258', 0);
          const gx = 0.5; for (const z of [-0.85, -0.25]) for (const x of [gx - 0.3, gx + 0.3]) box(0.05, 1.0, 0.05, x, 0.08, z, '#d8a020', 0); for (const z of [-0.85, -0.25]) box(0.65, 0.07, 0.07, gx, 1.08, z, '#d8a020', 0); box(0.09, 0.09, 1.4, gx, 1.15, -0.25, '#d8a020', 0); box(0.15, 0.1, 0.15, gx, 1.05, 0.2, '#555'); shaft(0.006, 0.006, 0.45, gx, 0.6, 0.2, '#333', 3);
          for (let i = 0; i < 3; i++) box(0.36, 0.18, 0.16, 0.2, 0.08 + (i === 2 ? 0.18 : 0), 0.45 + (i % 2) * 0.18, [col, '#3a8a5a', '#c0392b'][i], 0.05);
          flag(-0.8, 0.08, 0.6, 0.7); break;
        }
        ext([[-0.45, 0], [0.45, 0], [0.45, 0.35], [0.25, 0.55], [-0.45, 0.55]], 0.9, -0.45, 0.08, -0.45, 0, WHITE); box(0.92, 0.04, 0.92, -0.45, 0.4, -0.45, CYAN, 0); sdoor(-0.45, 0.005, 0.4, 0.3, 0, col, 0.08);
        const ax = 0.55, az = -0.5; cyl(0.12, 0.15, 0.2, ax, 0.08, az, STEELD, 8); add(new THREE.BoxGeometry(0.07, 0.8, 0.07), M(ax, 0.6, az + 0.1, 0.3, 0, 0), '#e8eef4', 0); add(new THREE.BoxGeometry(0.06, 0.07, 0.7), M(ax, 0.97, az + 0.5), '#e8eef4', 0); ball(0.05, ax, 0.9, az + 0.82, CYAN, 6);
        torus(0.25, 0.02, 0.2, 0.1, 0.55, CYAN, 14); flag(-0.8, 0.08, 0.6, 0.7); break;
      }
      case 'airport': {
        const e5 = e >= 5;
        pad(1.45, e5 ? '#b8c2cc' : '#7d848b');
        box(2.9, 0.025, 0.72, 0, 0.04, 0.95, e5 ? '#3a4450' : '#3d4248', 0.04); for (const sd of [-0.32, 0.32]) box(2.9, 0.005, 0.025, 0, 0.065, 0.95 + sd, '#f2f2e8', 0);
        for (let i = -4; i <= 4; i++) box(0.18, 0.005, 0.04, i * 0.3, 0.065, 0.95, '#f2f2e8', 0); for (let i = 0; i < 4; i++) { box(0.03, 0.005, 0.18, -1.35 + i * 0.06, 0.065, 0.95, '#f2f2e8', 0); box(0.03, 0.005, 0.18, 1.17 + i * 0.06, 0.065, 0.95, '#f2f2e8', 0); }
        for (let i = 0; i < 10; i++) for (const sd of [-0.37, 0.37]) ball(0.018, -1.35 + i * 0.3, 0.07, 0.95 + sd, e5 ? CYAN : i % 2 ? '#ffd35a' : '#ff6a3a', 4);
        box(0.5, 0.02, 0.4, -0.35, 0.04, 0.42, e5 ? '#3a4450' : '#3d4248', 0.04);
        const hx = -0.5, hz = -0.55;
        if (!e5) {
          ext([[-0.62, 0], [0.62, 0], [0.6, 0.22], [0.5, 0.42], [0.3, 0.58], [0, 0.64], [-0.3, 0.58], [-0.5, 0.42], [-0.6, 0.22]], 1.3, hx, 0.04, hz, 0, '#9aa3ac', 0.03);
          for (let i = 0; i < 5; i++) ext([[-0.63, 0], [-0.6, 0.22], [-0.5, 0.42], [-0.3, 0.58], [0, 0.64], [0.3, 0.58], [0.5, 0.42], [0.6, 0.22], [0.63, 0], [0.61, 0], [0.58, 0.21], [0.48, 0.4], [0.29, 0.56], [0, 0.62], [-0.29, 0.56], [-0.48, 0.4], [-0.58, 0.21], [-0.61, 0]], 0.03, hx, 0.04, hz - 0.6 + i * 0.3, 0, '#6f7880', 0);
          ext([[-0.48, 0], [0.48, 0], [0.48, 0.3], [0.38, 0.4], [0.2, 0.48], [0, 0.5], [-0.2, 0.48], [-0.38, 0.4], [-0.48, 0.3]], 0.02, hx, 0.04, hz + 0.655, 0, '#2a3038', 0);
          box(0.98, 0.04, 0.03, hx, 0.5, hz + 0.67, col, 0);
        } else {
          lathe([[0.75, 0], [0.72, 0.2], [0.6, 0.42], [0.38, 0.58], [0, 0.65]], hx, 0.04, hz, WHITE, 10); P[P.length - 1].m = M(hx, 0.04, hz, 0, 0, 0, 1, 1, 0.9); shaft(0.755, 0.755, 0.05, hx, 0.16, hz, CYAN, 10); P[P.length - 1].m = M(hx, 0.185, hz, 0, 0, 0, 1, 1, 0.9);
          arch(hx, 0.04, hz + 0.66, 0.6, 0.45, 0.04, 0, '#22323c'); torus(0.3, 0.02, hx, 0.34, hz + 0.68, col, 12); P[P.length - 1].m = M(hx, 0.34, hz + 0.68, 0, 0, 0);
        }
        // a plane parked in front of the hangar
        const pxx = hx, pzz = 0.35, pc = e5 ? '#f2f6fa' : '#c8ccd2';
        add(new THREE.CylinderGeometry(0.05, 0.035, 0.6, 8), M(pxx, 0.16, pzz, R90, 0, 0), pc, 0); cone(0.05, 0.1, pxx, 0.16, pzz + 0.3, pc, 8); P[P.length - 1].m = M(pxx, 0.16, pzz + 0.35, R90, 0, 0);
        box(0.7, 0.015, 0.13, pxx, 0.15, pzz + 0.02, pc, 0); box(0.26, 0.012, 0.07, pxx, 0.17, pzz - 0.25, pc, 0); box(0.012, 0.12, 0.08, pxx, 0.17, pzz - 0.26, col, 0);
        const tx = 0.95, tz = -0.75;
        if (!e5) {
          box(0.5, 0.35, 0.4, tx - 0.15, 0.04, tz + 0.15, '#c8ccd2'); wrow(tx - 0.15, tz + 0.355, 0, 3, 0.3, 0.2, 0.08, 0.1, 3); sdoor(tx + 0.105, tz + 0.15, 0.12, 0.22, R90, null, 0.04);
          shaft(0.12, 0.15, 1.0, tx, 0.04, tz, '#dfe3e8', 8); lathe([[0.15, 0], [0.26, 0.06], [0.26, 0.08]], tx, 1.02, tz, '#c8ccd2', 8); shaft(0.25, 0.22, 0.18, tx, 1.1, tz, '#6fb4d0', 8); add(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 8), M(tx, 1.3, tz), '#5a6068', 0); pole(tx, 1.31, tz, 0.25, '#c8ccd2'); ball(0.025, tx, 1.57, tz, '#ff3b3b', 5);
          const rx = tx - 0.3, rz = tz - 0.35; post(rx, rz, 0.4, STEELD, 0.02); add(new THREE.BoxGeometry(0.3, 0.12, 0.02), M(rx, 0.44, rz, -0.3, PI / 4, 0), '#e8eef4', 0);
        } else {
          lathe([[0.2, 0], [0.09, 0.4], [0.07, 0.95], [0.24, 1.05], [0.28, 1.15], [0.2, 1.25], [0, 1.28]], tx, 0.04, tz, WHITE, 10); shaft(0.27, 0.27, 0.06, tx, 1.12, tz, CYAN, 10); torus(0.3, 0.02, tx, 0.7, tz, col, 14); pole(tx, 1.3, tz, 0.25, '#c8d3de');
        }
        pole(1.2, 0.04, 0.35, 0.5, '#cfd3d6'); add(new THREE.ConeGeometry(0.05, 0.22, 6), M(1.31, 0.5, 0.35, 0, 0, R90), '#ff7a2a', 0);
        for (let i = 0; i < 2; i++) { cyl(0.13, 0.13, 0.2, 1.15 - i * 0.3, 0.04, -0.15, '#e8e4dc', 10); dome(0.13, 1.15 - i * 0.3, 0.24, -0.15, '#e8e4dc'); }
        flag(0.45, 0.04, -1.25, 0.8); break;
      }
      case 'spaceport': {
        pad(1.45, '#9aa3ac');
        const lx = 0.45, lz = 0.4;
        lathe([[0.7, 0], [0.7, 0.06], [0.6, 0.1], [0.42, 0.12]], lx, 0.04, lz, '#6f7880', 20); cyl(0.42, 0.42, 0.13, lx, 0.04, lz, '#3a4048', 16); torus(0.5, 0.015, lx, 0.13, lz, '#ffd35a', 20); P[P.length - 1].m = M(lx, 0.135, lz, R90, 0, 0);
        for (let i = 0; i < 4; i++) { const a = i * R90 + PI / 4; box(0.06, 0.12, 0.3, lx + Math.cos(a) * 0.32, 0.13, lz + Math.sin(a) * 0.32, '#8a929a', 0); P[P.length - 1].m = M(lx + Math.cos(a) * 0.32, 0.19, lz + Math.sin(a) * 0.32, 0, -a, 0); }
        lathe([[0.1, 0], [0.11, 0.08], [0.11, 1.25], [0.1, 1.4], [0.07, 1.6], [0.03, 1.72], [0, 1.76]], lx, 0.2, lz, '#f4f6f8', 10);
        shaft(0.112, 0.112, 0.08, lx, 0.65, lz, col, 10); shaft(0.112, 0.112, 0.04, lx, 1.25, lz, '#2a2a2a', 10);
        for (const a of [0, 2.1, 4.2]) { add(new THREE.BoxGeometry(0.02, 0.3, 0.15), M(lx + Math.cos(a) * 0.15, 0.34, lz + Math.sin(a) * 0.15, 0, -a, 0), col, 0); }
        for (const [a, r] of [[0.5, 0.06], [2.6, 0.06]]) { lathe([[r, 0], [r, 0.8], [0, 0.95]], lx + Math.cos(a) * 0.17, 0.2, lz + Math.sin(a) * 0.17, '#e8eef4', 8); }
        const gx = lx + 0.4, gz = lz - 0.15; for (const [a, b] of [[-0.07, -0.07], [0.07, -0.07], [-0.07, 0.07], [0.07, 0.07]]) shaft(0.012, 0.012, 2.0, gx + a, 0.04, gz + b, '#c0392b', 4); for (let k = 0; k < 8; k++) box(0.15, 0.015, 0.15, gx, 0.2 + k * 0.25, gz, '#8a929a', 0); for (const yy of [0.9, 1.5]) box(0.3, 0.03, 0.04, gx - 0.17, yy, gz + 0.05, '#8a929a', 0); ball(0.03, gx, 2.07, gz, '#ff3b3b', 5);
        const bx = -0.75, bz = -0.2;
        box(0.95, 0.42, 1.6, bx, 0.04, bz, '#eef3f8', 0.04); box(0.97, 0.05, 1.62, bx, 0.3, bz, CYAN, 0); wrow(bx + 0.48, bz, R90, 4, 1.2, 0.12, 0.16, 0.1, 0, CYAN);
        dome(0.38, bx, 0.46, bz - 0.25, '#8fe6f2'); dish(bx + 0.1, 0.46, bz + 0.45, 0.22); P[P.length - 1].m = M(bx + 0.1, 0.5, bz + 0.45, -0.5, 0, -0.5); pole(bx - 0.25, 0.46, bz + 0.55, 0.5, '#c8d3de');
        sdoor(bx, bz + 0.81, 0.24, 0.26, 0, col, 0.04);
        for (let i = 0; i < 2; i++) { ball(0.16, -0.6 + i * 0.4, 0.42, 1.05, '#f2f2ee', 10); for (const [a, b] of [[-0.1, 0], [0.1, 0], [0, 0.1], [0, -0.1]]) post(-0.6 + i * 0.4 + a, 1.05 + b, 0.3, STEELD, 0.012); }
        box(0.5, 0.02, 0.04, 0.2, 0.05, 0.95, '#ffd35a', 0);
        flag(-1.25, 0.04, 1.25, 0.8); flag(1.25, 0.04, -1.25, 0.8); break;
      }
      case 'wonder': {
        pad(1.45, '#bfae8c');
        if (e <= 1) {
          const stc = ['#d8c49a', '#c8b48a'], tiers = [[2.7, 0.3], [2.15, 0.3], [1.6, 0.3], [1.1, 0.3]];
          let y = 0.04; tiers.forEach(([w, h], i) => { frus(w, w, h, (w - 0.08) / w, 0, y, 0, stc[i % 2], 0.08); box(w - 0.035, 0.05, w - 0.035, 0, y + h * 0.5, 0, i % 2 ? GOLD : col, 0); y += h; });
          for (let i = 0; i < 10; i++) box(0.36, 0.06, 0.12, 0, 0.04 + i * 0.12, 1.32 - i * 0.065, '#e8d8b0', 0);
          box(0.75, 0.45, 0.6, 0, y, 0, '#f2e6c8'); colsX(4, -0.3, 0.3, 0.32, y, 0.45, 0.03, '#f8f0dc'); box(0.8, 0.06, 0.7, 0, y + 0.45, 0, '#f8f0dc', 0); roof(0.8, 0.7, 0.22, 0, y + 0.51, 0, GOLD, 0.2); sdoor(0, 0.305, 0.16, 0.28, 0, GOLD, y);
          for (const [x, z] of [[-1.2, 1.2], [1.2, 1.2], [1.2, -1.2], [-1.2, -1.2]]) { frus(0.16, 0.16, 0.9, 0.55, x, 0.04, z, '#e8d8b0'); frus(0.09, 0.09, 0.14, 0, x, 0.94, z, GOLD); }
          for (const x of [-0.6, 0.6]) { cyl(0.07, 0.1, 0.12, x, y - 0.3, 0.55, '#b8903a', 8); flame(x, 0.55, y - 0.18); }
          flag(0.25, y + 0.73, 0, 0.6); flag(-0.25, y + 0.73, 0, 0.6); break;
        }
        if (e === 2) {
          const sc = '#b8b2a6', sd2 = '#a49e92';
          box(0.75, 0.95, 2.3, -0.25, 0.04, -0.15, sc, 0.08); roof(2.3, 0.95, 0.7, -0.25, 0.99, -0.15, '#5c6672', 1, R90);
          box(2.2, 0.85, 0.6, -0.25, 0.04, -0.3, sc, 0.08); roof(2.2, 0.8, 0.6, -0.25, 0.89, -0.3, '#5c6672', 1);
          lathe([[0.4, 0], [0.4, 0.95], [0.3, 1.15], [0, 1.4]], -0.25, 0.04, -1.25, sc, 8); P[P.length - 1].m = M(-0.25, 0.04, -1.2, 0, 0, 0, 1, 1, 0.55);
          for (let i = 0; i < 4; i++) for (const sd of [-1, 1]) { const zz = -0.95 + i * 0.5; if (zz > -0.55 && zz < 0.0) continue; box(0.12, 0.8, 0.18, -0.25 + sd * 0.47, 0.04, zz, sd2, 0.05); frus(0.12, 0.18, 0.25, 0.3, -0.25 + sd * 0.47, 0.84, zz, sd2); add(new THREE.BoxGeometry(0.05, 0.36, 0.05), M(-0.25 + sd * 0.4, 0.95, zz, 0, 0, sd * 0.75), sd2, 0); }
          wrow(0.13, -0.15, R90, 2, 0.9, 0.3, 0.1, 0.45, 1, '#4a6aa8'); wrow(-0.25, 0.005, 0, 4, 1.6, 0.25, 0.12, 0.4, 1, '#4a6aa8'); P.splice(P.length - 8 + 2, 4);
          const fz = 1.0; for (const sd of [-1, 1]) { const tx = -0.25 + sd * 0.42; box(0.4, 1.7, 0.4, tx, 0.04, fz, sc, 0.08); box(0.44, 0.06, 0.44, tx, 1.74, fz, '#c8c2b6', 0); spire(0.22, 0.85, tx, 1.8, fz, '#5c6672', 8); for (const [a, b] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) spire(0.035, 0.22, tx + a, 1.8, fz + b, sc, 4); arch(tx, 1.15, fz + 0.205, 0.14, 0.38, 0.02, 0, dark); arch(tx + 0.205 * sd, 1.15, fz, 0.14, 0.38, 0.02, R90, dark); banner(tx, 1.05, fz + 0.205, 0, 0.12, 0.3); }
          box(0.44, 1.2, 0.3, -0.25, 0.04, fz - 0.05, sc); ext([[-0.22, 0], [0.22, 0], [0, 0.28]], 0.3, -0.25, 1.24, fz - 0.05, 0, sc); adoor(-0.25, fz + 0.105, 0.24, 0.48, 0, '#c8c2b6', 0.04);
          add(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 12), M(-0.25, 0.85, fz + 0.115, R90, 0, 0), '#3a6aa8', 0); torus(0.15, 0.025, -0.25, 0.85, fz + 0.12, '#c8c2b6', 12); P[P.length - 1].m = M(-0.25, 0.85, fz + 0.12);
          box(0.5, 0.5, 0.5, -0.25, 1.15, -0.3, sc); cren(0.5, 0.5, -0.25, 1.65, -0.3, sc, 0.07); spire(0.3, 1.2, -0.25, 1.65, -0.3, '#5c6672', 8); ball(0.05, -0.25, 2.88, -0.3, GOLD, 6); cross(-0.25, 3.0, -0.3, PI / 4, 0.7, GOLD);
          flag(1.2, 0.04, 1.2, 1.1); flag(1.2, 0.04, -1.2, 1.1); break;
        }
        if (e === 3) {
          box(2.5, 0.12, 2.5, 0, 0.04, 0, '#d8ccb0', 0.05); box(1.6, 0.75, 1.6, 0, 0.16, 0, W0, 0.03); box(1.68, 0.07, 1.68, 0, 0.91, 0, '#f8f4ea', 0);
          for (const [fx, fz, r] of [[0, 0.805, 0], [0.805, 0, R90]]) { wrow(fx, fz, r, 4, 1.1, 0.5, 0.1, 0.25, 1); }
          shaft(0.62, 0.62, 0.45, 0, 0.98, 0, W0, 16); for (let i = 0; i < 16; i++) { const a = i / 16 * PI * 2; column(Math.cos(a) * 0.68, 0.98, Math.sin(a) * 0.68, 0.45, 0.03, '#f8f4ea'); } add(new THREE.CylinderGeometry(0.74, 0.74, 0.06, 16), M(0, 1.46, 0), '#f8f4ea', 0);
          lathe([[0.66, 0], [0.64, 0.2], [0.56, 0.42], [0.42, 0.6], [0.22, 0.73], [0, 0.77]], 0, 1.49, 0, COPPER, 16);
          cupola(0, 2.24, 0, 0.12, COPPER); ball(0.05, 0, 2.66, 0, GOLD, 6);
          colsX(6, -0.55, 0.55, 1.0, 0.16, 0.7, 0.045, '#f8f4ea'); box(1.3, 0.08, 0.4, 0, 0.86, 0.88, '#f8f4ea', 0); roof(0.4, 1.34, 0.3, 0, 0.94, 0.88, '#f8f4ea', 1, R90); ext([[-0.2, 0.04], [0.2, 0.04], [0, 0.15]], 0.02, 0, 0.94, 1.085, 0, col); adoor(0, 0.805, 0.26, 0.48, 0, '#d8ccb0', 0.16); steps(3, 1.2, 0, 1.12, 0);
          for (const [x, z] of [[-1.05, -1.05], [1.05, -1.05], [1.05, 1.05], [-1.05, 1.05]]) { shaft(0.13, 0.15, 1.3, x, 0.16, z, W0, 8); add(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 8), M(x, 1.48, z), '#f8f4ea', 0); cupola(x, 1.5, z, 0.11, R0); }
          for (const [x, z] of [[-1.05, 1.05], [1.05, 1.05]]) banner(x + (x > 0 ? 0.02 : 0), 1.2, z + 0.14, 0, 0.12, 0.35);
          flag(0, 2.7, 0, 0.5); break;
        }
        if (e === 4) {
          box(2.6, 0.18, 2.6, 0, 0.04, 0, '#c9c4b8', 0.04); for (const [fx, fz, r] of [[0, 1.305, 0], [1.305, 0, R90]]) for (let i = 0; i < 5; i++) { const u = -1.0 + i * 0.5; arch(fx + (r ? 0 : u), 0.04, fz - (r ? u : 0), 0.2, 0.14, 0.02, r, '#7a7468'); }
          const lg = (a) => { const x0 = Math.cos(a) * 1.0, z0 = Math.sin(a) * 1.0, x1 = Math.cos(a) * 0.32, z1 = Math.sin(a) * 0.32; const L = Math.hypot(x0 - x1, 1.3, z0 - z1); const g1 = new THREE.BoxGeometry(0.16, L, 0.16); const m = new THREE.Matrix4().lookAt(new THREE.Vector3(x0, 0.22, z0), new THREE.Vector3(x1, 1.52, z1), new THREE.Vector3(0, 1, 0)); g1.rotateX(R90); g1.applyMatrix4(m); add(g1, M((x0 + x1) / 2, (0.22 + 1.52) / 2, (z0 + z1) / 2), '#6e5a4a', 0.05); };
          for (let i = 0; i < 4; i++) lg(PI / 4 + i * R90);
          for (let i = 0; i < 4; i++) { const a = PI / 4 + i * R90, b = a + R90; const g1 = new THREE.TorusGeometry(0.5, 0.04, 4, 10, PI); add(g1, M((Math.cos(a) + Math.cos(b)) * 0.5 * 0.95, 0.22, (Math.sin(a) + Math.sin(b)) * 0.5 * 0.95, 0, -((a + b) / 2) + R90, 0), '#6e5a4a', 0); }
          box(0.95, 0.08, 0.95, 0, 1.52, 0, '#5a4a3e'); for (let i = 0; i < 4; i++) { const a = PI / 4 + i * R90; box(0.08, 0.16, 0.08, Math.cos(a) * 0.45, 1.6, Math.sin(a) * 0.45, '#5a4a3e', 0); }
          frus(0.75, 0.75, 1.4, 0.35, 0, 1.6, 0, '#6e5a4a', 0.05); for (let i = 1; i < 5; i++) { const w = 0.75 * (1 - (1 - 0.35) * i / 5); box(w + 0.05, 0.03, w + 0.05, 0, 1.6 + i * 0.28, 0, '#5a4a3e', 0); }
          box(0.36, 0.1, 0.36, 0, 3.0, 0, '#5a4a3e'); ball(0.2, 0, 3.22, 0, '#bfe0ee', 10); torus(0.21, 0.02, 0, 3.22, 0, col, 14); lathe([[0.06, 0], [0.03, 0.4], [0.01, 0.6], [0, 0.62]], 0, 3.4, 0, '#6e5a4a', 6); ball(0.04, 0, 4.03, 0, '#ff3b3b', 6);
          for (const [x, z] of [[-1.2, 1.2], [1.2, -1.2]]) { pole(x, 0.22, z, 0.8, '#cfd3d6'); box(0.3, 0.2, 0.015, x + 0.16, 0.8, z, col, 0); }
          box(0.8, 0.02, 0.8, 0, 1.56, 0, col, 0); P[P.length - 1].m = M(0, 1.585, 0, 0, 0, 0, 1.22, 1, 1.22); break;
        }
        lathe([[1.4, 0], [1.4, 0.1], [1.15, 0.18], [1.0, 0.35], [0.7, 0.45], [0.6, 0.5]], 0, 0.04, 0, '#dfe6ee', 16); torus(1.25, 0.03, 0, 0.2, 0, CYAN, 24);
        for (let i = 0; i < 4; i++) { const a = PI / 4 + i * R90; add(new THREE.BoxGeometry(0.12, 0.25, 1.0), M(Math.cos(a) * 0.75, 0.3, Math.sin(a) * 0.75, 0, -a + R90, 0), WHITE, 0.03); P[P.length - 1].m = M(Math.cos(a) * 0.75, 0.28, Math.sin(a) * 0.75, 0, -a + R90, 0); box(0.13, 0.03, 1.0, 0, 0, 0, CYAN, 0); P[P.length - 1].m = M(Math.cos(a) * 0.75, 0.42, Math.sin(a) * 0.75, 0, -a + R90, 0); }
        lathe([[0.45, 0], [0.3, 0.5], [0.16, 1.4], [0.09, 2.6], [0.05, 3.6], [0, 3.8]], 0, 0.5, 0, WHITE, 8, 0.02);
        for (const [y2, R2, c] of [[1.4, 0.7, CYAN], [2.2, 0.5, col], [3.0, 0.35, CYAN]]) { torus(R2, 0.035, 0, y2, 0, c, 20); for (let i = 0; i < 3; i++) { const a = i * 2.1 + y2; add(new THREE.BoxGeometry(R2, 0.02, 0.02), M(Math.cos(a) * R2 / 2, y2, Math.sin(a) * R2 / 2, 0, -a, 0), '#c8d3de', 0); } }
        ball(0.14, 0, 4.4, 0, CYAN, 10); torus(0.22, 0.015, 0, 4.4, 0, '#ffffff', 14); P[P.length - 1].m = M(0, 4.4, 0, 0.6, 0, 0.4);
        flag(1.2, 0.04, 1.2, 1.0); flag(-1.2, 0.04, -1.2, 1.0); break;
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
    const seen = new Set(), walls = [];
    for (const e of G.ents) {
      if (e.k !== 2) continue;
      const vis = R.entVisible(e); if (!vis) continue;
      if (e.t === 'wall') { const o0 = this.bobj.get(e.id); if (o0) { this.scene.remove(o0); this.bobj.delete(e.id); } walls.push(e); continue; }
      seen.add(e.id);
      const ep = G.players[e.o] ? G.players[e.o].e : 0, ci = G.players[e.o] ? G.players[e.o].col : 0, lv = e.t === 'tower' ? (e.lv || 0) : 0;
      const key = e.t + ep + '_' + ci + '_' + lv + '_' + e.s + '_' + e.x + '_' + e.y;
      let o = this.bobj.get(e.id);
      if (e.tiles) { // bridges are built from their own tiles
        if (!o) { o = new THREE.Mesh(this.bridgeGeo(e, ep), mat); o.castShadow = true; o.receiveShadow = true; o.userData.key = key; this.scene.add(o); this.bobj.set(e.id, o); }
        const p2 = e.done ? 1 : clamp(e.prog || 0, 0, 1); o.scale.set(1, 0.15 + 0.85 * p2, 1);
        continue;
      }
      if (e.t === 'gate') { this.syncGate(e, ep, ci, o); continue; }
      if (!o || o.userData.key !== key) {
        if (o) this.scene.remove(o);
        o = new THREE.Mesh(this.proto(e.t, ep, ci, lv), mat);
        o.castShadow = true; o.receiveShadow = true; o.userData.key = key;
        o.position.set(e.x + e.s / 2, 0, e.y + e.s / 2);
        this.scene.add(o); this.bobj.set(e.id, o);
      }
      // rises while under construction
      const p = e.done ? 1 : clamp(e.prog || 0, 0, 1);
      // a city centre that grew from a storehouse with no room keeps the storehouse's ground
      const k = e.s / (BT[e.t].s || e.s);
      // people living inside show: a farm with 5 or more stands taller, a storehouse grows step by step up to 50
      const n = e.gar && e.gar.length ? e.gar.length : (e.garN || 0);
      let gw = 1, gh = 1;
      if (e.t === 'farm' && n >= 5) { gh = n >= 15 ? 1.45 : 1.25; gw = n >= 15 ? 1.06 : 1.03; }
      if (e.t === 'store' && n > 0) { const st = n >= 40 ? 4 : n >= 25 ? 3 : n >= 10 ? 2 : 1; gh = 1 + 0.18 * st; gw = 1 + 0.04 * st; }
      o.scale.set(k * gw, (0.08 + 0.92 * p) * k * gh, k * gw);
    }
    for (const [id, o] of this.bobj) if (!seen.has(id)) { this.scene.remove(o); this.bobj.delete(id); }
    this.syncWalls(walls, mat);
  },
  // wild animals: deer (brown, pale belly and rump, antlers) and grey wolves (low head, bushy tail); legs trot while they move
  syncAnimals() {
    if (!this.A) {
      const mat = this.stdMat({ roughness: 0.9, flatShading: true }), cap = 96;
      const mk = g => { const im = new THREE.InstancedMesh(g, mat, cap); im.castShadow = true; im.frustumCulled = false; im.count = 0; this.scene.add(im); return im; };
      const cyl = (r1, r2, h) => new THREE.CylinderGeometry(r1, r2, h, 6).translate(0, -h / 2, 0);
      this.A = {
        body: mk(new THREE.SphereGeometry(0.5, 10, 7)),
        belly: mk(new THREE.SphereGeometry(0.5, 8, 6)),
        neck: mk(new THREE.CylinderGeometry(0.035, 0.05, 0.2, 6).translate(0, 0.1, 0)),
        head: mk(new THREE.SphereGeometry(0.5, 8, 6)),
        snout: mk(new THREE.ConeGeometry(0.035, 0.1, 6).rotateZ(-Math.PI / 2)),
        ear: mk(new THREE.ConeGeometry(0.02, 0.06, 4)),
        leg: mk(cyl(0.016, 0.011, 1)),
        tail: mk(new THREE.ConeGeometry(0.03, 0.16, 5).rotateZ(Math.PI / 2 + 0.6)),
        antler: mk(new THREE.CylinderGeometry(0.006, 0.01, 0.16, 4).translate(0, 0.08, 0)),
        rump: mk(new THREE.SphereGeometry(0.035, 6, 5)),
      };
    }
    const A = this.A, m = new THREE.Matrix4(), base = new THREE.Matrix4(), loc = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    for (const k in A) A[k].count = 0;
    const put = (im, x, y, z, rx, ry, rz, sx, sy, sz, c) => {
      if (im.count >= 96) return;
      e.set(rx || 0, ry || 0, rz || 0); q.setFromEuler(e); p.set(x, y, z); sc.set(sx, sy, sz); loc.compose(p, q, sc);
      m.multiplyMatrices(base, loc); im.setMatrixAt(im.count, m); col.set(c); im.setColorAt(im.count, col); im.count++;
    };
    for (const a of G.ani || []) {
      if (a.st === 'gone' || (R.pid >= 0 && !R.visible(a.x, a.y))) continue;
      const deer = a.t === 'deer', dead = a.st === 'dead', h = R3.height(a.x, a.y);
      e.set(dead ? Math.PI / 2 : 0, -(a.f || 0), 0, 'YXZ'); q.setFromEuler(e); p.set(a.x, h + (dead ? 0.12 : 0), a.y); sc.set(1, 1, 1); base.compose(p, q, sc);
      const L = deer ? 0.42 : 0.36, H = deer ? 0.3 : 0.2, fur = deer ? '#8b5a30' : '#75716b', pale = deer ? '#e2c89c' : '#b7b0a5', dark = deer ? '#4a2e18' : '#3e3a36';
      const run = a.st === 'flee' || a.st === 'hunt', sw = a.mv && !dead ? Math.sin(R.time * (run ? 16 : 8) + a.id) * (run ? 0.6 : 0.35) : 0;
      put(A.body, 0, H + 0.07, 0, 0, 0, 0, L, deer ? 0.17 : 0.15, deer ? 0.15 : 0.14, fur);
      put(A.belly, 0, H + 0.03, 0, 0, 0, 0, L * 0.75, 0.08, 0.11, pale);
      // neck and head: a deer holds its head high, a wolf low and forward
      const nx = L * 0.42, ny = H + 0.1;
      put(A.neck, nx, ny, 0, 0, 0, deer ? -0.45 : -1.1, 1, deer ? 1.3 : 0.9, 1, fur);
      const hx = nx + (deer ? 0.1 : 0.17), hy = ny + (deer ? 0.2 : 0.07);
      put(A.head, hx, hy, 0, 0, 0, 0, 0.12, 0.08, 0.08, fur);
      put(A.snout, hx + 0.07, hy - 0.015, 0, 0, 0, 0, 1, 1, 1, deer ? '#5a3a22' : dark);
      for (const z of [-0.03, 0.03]) put(A.ear, hx - 0.02, hy + 0.05, z, deer ? z * 6 : 0, 0, 0, 1, 1, 1, deer ? fur : dark);
      if (deer) for (const z of [-0.025, 0.025]) { put(A.antler, hx - 0.01, hy + 0.04, z, z * 14, 0, -0.35, 1, 1, 1, '#d8c7a0'); put(A.antler, hx + 0.02, hy + 0.1, z, z * 20, 0, 0.6, 0.6, 0.6, 0.6, '#d8c7a0'); put(A.antler, hx - 0.05, hy + 0.12, z, z * 20, 0, -0.9, 0.55, 0.55, 0.55, '#d8c7a0'); }
      // legs swing in pairs
      for (const [lx, lz, ph] of [[L * 0.3, -0.05, 1], [L * 0.3, 0.05, -1], [-L * 0.3, -0.05, -1], [-L * 0.3, 0.05, 1]]) put(A.leg, lx, H + 0.02, lz, 0, 0, sw * ph, 1, H + 0.02, 1, deer ? '#6a4426' : '#5d5955');
      if (deer) put(A.rump, -L * 0.5, H + 0.09, 0, 0, 0, 0, 1, 1, 1, '#f4ecdc');
      else put(A.tail, -L * 0.5, H + 0.07, 0, 0, 0, 0, 1, 1, 1, fur);
    }
    for (const k in A) { A[k].instanceMatrix.needsUpdate = true; if (A[k].instanceColor) A[k].instanceColor.needsUpdate = true; }
  },
  // seasons, blended slowly into the next: the ground whitens under snow, goes golden in autumn and fresh in spring,
  // broadleaf trees turn orange and then bare, snow settles on every tree and on the fields, and the river's ice grows out
  // from the banks and melts back to them (the same order as the game's ice, so the picture matches where troops can walk)
  SEA_GROUND: ['#f2fff0', '#ffffff', '#f0d9a8', '#d4dce6'],
  syncSeason() {
    if (!this.terr || !G) return;
    const lk = seasonLook(G.t), key = Math.round(lk.snow * 40) + '_' + Math.round(lk.gold * 40) + '_' + Math.round(lk.fresh * 40) + '_' + (this.terr.id || 0);
    this.look = lk;
    if (this.seaKey !== key) {
      this.seaKey = key;
      const m = this.terr.material, C = this.SEA_GROUND, a = new THREE.Color(C[lk.s]), b = new THREE.Color(C[(lk.s + 1) % 4]);
      if (m && m.color) m.color.copy(a.lerp(b, lk.k));
      if (m && m.emissive) m.emissive.setRGB(0.55 * lk.snow, 0.59 * lk.snow, 0.64 * lk.snow);
      this.tintProps(lk);
    }
    // the ice: a flat sheet over the river's box, shaped by a soft picture (iceField in sim.js) that reaches a little under
    // the banks, so it meets the shore with no strip of water; it lies a little above the water sheet (-0.1) so they never flicker
    const IF = iceField(G.t);
    if (IF && (!this.ice || this.ice.userData.F0 !== IF.R + '_' + IF.x0 + '_' + IF.y0 + '_' + IF.w + '_' + IF.h + '_' + G.seed)) {
      if (this.ice) { this.scene.remove(this.ice); this.ice.geometry.dispose(); this.ice.material.alphaMap && this.ice.material.alphaMap.dispose(); }
      const R = IF.R, g = new THREE.PlaneGeometry(IF.w / R, IF.h / R); g.rotateX(-Math.PI / 2); g.translate(IF.x0 / R + IF.w / R / 2, -0.075, IF.y0 / R + IF.h / R / 2);
      const tex = new THREE.DataTexture(new Uint8Array(IF.w * IF.h * 4), IF.w, IF.h, THREE.RGBAFormat);
      tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.flipY = false;
      const mat = this.stdMat({ color: '#e6f4fc', roughness: 0.22, metalness: 0.05, transparent: true, depthWrite: false, alphaMap: tex, side: THREE.DoubleSide });
      this.ice = new THREE.Mesh(g, mat); this.ice.receiveShadow = true; this.ice.renderOrder = 1;
      this.ice.userData = { F0: IF.R + '_' + IF.x0 + '_' + IF.y0 + '_' + IF.w + '_' + IF.h + '_' + G.seed, ver: -1 };
      this.scene.add(this.ice);
    }
    if (this.ice) {
      this.ice.visible = !!IF;
      if (IF && this.ice.userData.ver !== IF.ver) {
        const a = IF.a3(), tex = this.ice.material.alphaMap, D = tex.image.data, W = IF.w, H = IF.h;
        // the plane's texture runs top row = far edge after rotateX; write rows so cell (u,v) lands on tile (u,v)
        for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) { const k = v * W + u, o = ((H - 1 - v) * W + u) * 4, x = Math.round(a[k] * 0.93); D[o] = D[o + 1] = D[o + 2] = x; D[o + 3] = 255; }
        tex.needsUpdate = true; this.ice.userData.ver = IF.ver;
      }
    }
  },
  // trees and berry bushes take the season's colour: each instance's own shade times the season's tint
  // multipliers on the leaves' colour (in linear light, where leaf green is mostly green): a autumn, w winter
  SEA_TINT: { broad: { a: [9.5, 0.9, 0.7], w: [10, 2.9, 22] }, pine: { a: [1, 1, 1], w: [7, 2.4, 7.5] }, berry: { a: [2, 0.9, 0.8], w: [6, 2.2, 12] } },
  tintProps(lk) {
    if (!this.props) return;
    const c = new THREE.Color();
    for (const im of this.props) {
      const { list, k } = im.userData; if (!im.instanceColor || !(k === 'broad' || k === 'pine' || k === 'berry')) continue;
      list.forEach((ri, n) => {
        const R0 = mulberry32(ri * 977 + 13); R0(); R0(); R0(); const v = 0.85 + R0() * 0.3, g0 = v * (0.95 + R0() * 0.1), b0 = v * 0.95;
        // the leaves' own colour times a tint: orange in autumn, grey-white (bare, snowed on) in winter; pines keep green under some snow
        const T = this.SEA_TINT[k], au = lk.gold, wi = lk.snow;
        const r = v * (1 + (T.a[0] - 1) * au + (T.w[0] - 1) * wi), g = g0 * (1 + (T.a[1] - 1) * au + (T.w[1] - 1) * wi), b = b0 * (1 + (T.a[2] - 1) * au + (T.w[2] - 1) * wi);
        c.setRGB(r, g, b); im.setColorAt(n, c);
      });
      im.instanceColor.needsUpdate = true;
    }
  },
  // ---------- walls and gates ----------
  // A wall piece is a thin wall that reaches out to its joined neighbours (mask 1 +x, 2 -x, 4 +z, 8 -z), all pieces of one kind
  // drawn as instances of one mesh. Heights in tiles: a person stands about 1.16, a rider up to 1.6. Walls stand taller than a
  // person: a log palisade, mud brick, stone with merlons both sides, a lighter wall on a sloped foot, concrete with barbed wire, white panels.
  WALL: { H: [1.45, 1.38, 1.45, 1.5, 1.55, 1.6], T: [0.3, 0.42, 0.48, 0.5, 0.34, 0.3] },
  // gate: wall T thick, the gateway 0.8 wide; an arch springs at Hs (top Hs + r), the gate wall Hg, end towers Ht; leaves hang at z hz
  GATE: { T: 0.6, Hs: 1.5, r: 0.4, Hg: 2.25, Ht: 2.8, hx: 0.365, hz: 0.1 },
  wallParts(ep, mask, dmg) {
    const P = [], M = this.M.bind(this), H0 = this.WALL.H[ep], T = this.WALL.T[ep], t = T / 2;
    const ad = (g, m, c, sh) => P.push({ g, m, c, sh: sh == null ? 0.08 : sh });
    const box = (w, h, d, x, y, z, c, sh) => ad(new THREE.BoxGeometry(w, h, d), M(x, y + h / 2, z), c, sh);
    const jit = a => Math.sin(a * 91.7 + 3.1) * 0.5 + 0.5;
    const STOPS = [-0.375, -0.125, 0.125, 0.375];
    const straight = mask === 3 || mask === 12, segs = [];
    if (straight) segs.push([mask === 3 ? 'x' : 'z', -0.5, 0.5]);
    else { if (mask & 1) segs.push(['x', t, 0.5]); if (mask & 2) segs.push(['x', -0.5, -t]); if (mask & 4) segs.push(['z', t, 0.5]); if (mask & 8) segs.push(['z', -0.5, -t]); }
    let si = 0;
    for (const [ax, a0, a1] of segs) {
      const H = H0 * (dmg && si++ % 2 ? 0.84 : 1), len = a1 - a0, mid = (a0 + a1) / 2;
      const sb = (l, w, d, y, h, c, sh, a, ww) => { a = a == null ? mid : a; ww = ww || 0; box(ax === 'x' ? l : d, h, ax === 'x' ? d : l, ax === 'x' ? a : ww, y, ax === 'x' ? ww : a, c, sh); };
      const stops = STOPS.filter(a => a > a0 + 0.04 && a < a1 - 0.04).filter((a, i) => !dmg || i % 2 === 0);
      if (ep === 0) {
        sb(len, 0, T + 0.14, 0, 0.08, '#6e5a3a', 0.15);
        for (let k = 0; k < 8; k++) {
          const a = -0.4375 + k * 0.125; if (a < a0 - 0.01 || a > a1 + 0.01) continue;
          const broken = dmg && k % 3 === 1, h = broken ? H0 * 0.5 : H0 - 0.12 + jit(a * (ax === 'x' ? 1 : 1.7)) * 0.16, x = ax === 'x' ? a : 0, z = ax === 'x' ? 0 : a;
          ad(new THREE.CylinderGeometry(0.064, 0.07, h, 6), M(x, h / 2 + 0.04, z, broken ? 0.12 : 0, k * 0.7, 0), k % 2 ? '#7a5232' : '#6b4629', 0.12);
          if (!broken) ad(new THREE.ConeGeometry(0.064, 0.17, 6), M(x, h + 0.04 + 0.085, z, 0, k * 0.7, 0), '#a07a4a', 0.08);
        }
        continue;
      }
      if (ep === 1) {
        sb(len, 0, T + 0.05, 0, 0.12, '#a88a5e', 0.1); sb(len, 0, T, 0.12, H - 0.12, '#c9a676', 0.12); sb(len, 0, T + 0.03, H - 0.05, 0.05, '#d6b88a', 0.05);
        for (const a of stops) { sb(0.13, 0, T * 0.56, H, 0.17, '#c9a676', 0.1, a); sb(0.065, 0, T * 0.28, H + 0.17, 0.08, '#c9a676', 0.1, a); }
        continue;
      }
      if (ep === 2 || ep === 3) {
        if (ep === 2) sb(len, 0, T + 0.08, 0, 0.18, '#8a8478', 0.14); else sb(len, 0, T + 0.18, 0, 0.36, '#a69d8a', 0.12);
        const z0 = ep === 2 ? 0.18 : 0.36, c = ep === 2 ? '#9a917f' : '#b4ab98';
        sb(len, 0, T, z0, H - z0, c, 0.16); sb(len, 0, T + 0.04, H - 0.24, 0.05, ep === 2 ? '#aaa290' : '#c4bcaa', 0.04);
        for (const sw of [-1, 1]) {
          const w = sw * (t - 0.055);
          if (ep === 3) sb(len, 0, 0.11, H, 0.1, c, 0.1, mid, w);
          for (const a of stops) sb(ep === 2 ? 0.15 : 0.18, 0, 0.11, ep === 2 ? H : H + 0.1, ep === 2 ? 0.24 : 0.13, c, 0.12, a, w);
        }
        continue;
      }
      if (ep === 4) {
        sb(len, 0, T + 0.06, 0, 0.1, '#8e9095', 0.06); sb(len, 0, T, 0.1, H - 0.1, '#a9a8a2', 0.05); sb(len, 0, T + 0.05, H, 0.06, '#bebdb6', 0.03);
        for (const a of [-0.25, 0, 0.25]) if (a > a0 + 0.02 && a < a1 - 0.02) sb(0.014, 0, T + 0.008, 0.12, H - 0.14, '#8a8984', 0);
        for (const a of STOPS) if (a > a0 && a < a1) sb(0.025, 0, 0.025, H + 0.06, 0.3, '#4a4e54', 0, a);
        for (const y of [H + 0.13, H + 0.22, H + 0.31]) sb(len, 0, 0.012, y, 0.012, '#5d636a', 0);
        continue;
      }
      sb(len, 0, T + 0.04, 0, 0.1, '#9aa6b2', 0.04); sb(len, 0, T, 0.1, H - 0.1, '#e2e8ee', 0.03);
      sb(len, 0, T + 0.012, H * 0.62, 0.05, '#57e8ff', 0); sb(len, 0, T + 0.03, H, 0.07, '#c8d2dc', 0.03); sb(len, 0, 0.04, H + 0.07, 0.02, '#9ff6ff', 0);
    }
    if (!straight) { // the stronger post at an end, a corner or a crossing
      const H = H0;
      if (ep === 0) { ad(new THREE.CylinderGeometry(0.1, 0.115, H + 0.3, 8), M(0, (H + 0.3) / 2, 0), '#6e4a2c', 0.1); ad(new THREE.ConeGeometry(0.13, 0.24, 8), M(0, H + 0.42, 0), '#a07a48', 0.06); }
      else if (ep === 1) { const a = T + 0.12; box(a, H + 0.22, a, 0, 0, 0, '#c09c6c', 0.1); if (!dmg) for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.1, 0.15, 0.1, x * (a / 2 - 0.05), H + 0.22, z * (a / 2 - 0.05), '#c09c6c', 0.1); }
      else if (ep === 2) { const a = T + 0.16; box(a, H + 0.28, a, 0, 0, 0, '#948b79', 0.14); box(a + 0.06, 0.07, a + 0.06, 0, H + 0.22, 0, '#a39a88', 0.06); if (!dmg) for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.13, 0.2, 0.13, x * (a / 2 - 0.035), H + 0.29, z * (a / 2 - 0.035), '#948b79', 0.12); }
      else if (ep === 3) { const r = T / 2 + 0.09; ad(new THREE.CylinderGeometry(r, r * 1.08, H + 0.22, 12), M(0, (H + 0.22) / 2, 0), '#b4ab98', 0.12); ad(new THREE.ConeGeometry(r * 1.12, 0.28, 12), M(0, H + 0.36, 0), '#6f7c8a', 0.06); }
      else if (ep === 4) { const a = T + 0.1; box(a, H + 0.2, a, 0, 0, 0, '#b3b2ab', 0.05); box(0.025, 0.2, 0.025, 0, H + 0.2, 0, '#3a3a3a', 0); box(0.12, 0.07, 0.12, 0, H + 0.38, 0, '#fff2b0', 0); }
      else { const a = T + 0.1; box(a, H + 0.36, a, 0, 0, 0, '#dfe6ee', 0.03); box(0.16, 0.16, 0.16, 0, H + 0.36, 0, '#57e8ff', 0); }
    }
    if (dmg) for (const [x, z, s] of [[0.2, t + 0.12, 0.09], [-0.16, t + 0.16, 0.07], [t + 0.13, -0.2, 0.08]]) ad(new THREE.BoxGeometry(s, s * 0.7, s * 1.2), M(x, s * 0.35, z, 0.3, x * 9, 0.2), ep === 0 ? '#6b4629' : ep >= 4 ? '#8e9095' : '#8d877c', 0.2);
    return P;
  },
  wallGeo(ep, mask, dmg) {
    const key = 'W' + ep + '_' + mask + '_' + dmg; let g = this.protos.get(key);
    if (!g) { g = this.merge(this.wallParts(ep, mask, dmg)); this.protos.set(key, g); }
    return g;
  },
  // all wall pieces, one instanced mesh per kind (age, joins, damage); a piece someone stands just behind is drawn see-through
  syncWalls(list, mat) {
    const WI = this.WI || (this.WI = new Map()), by = new Map();
    for (const e of list) {
      const ep = G.players[e.o] ? G.players[e.o].e : 0, dmg = e.done && e.hp < maxHp(e) * 0.45 ? 1 : 0, fade = e.done && R.wallHides(e);
      const key = ep + '_' + R.wallMask(e) + '_' + dmg + (fade ? '_f' : '');
      let a = by.get(key); if (!a) { a = []; by.set(key, a); } a.push(e);
    }
    for (const [key, im] of WI) if (!by.has(key)) im.count = 0;
    const m = this.wm4 || (this.wm4 = new THREE.Matrix4());
    for (const [key, a] of by) {
      let im = WI.get(key);
      if (!im || im.userData.cap < a.length) {
        const cap = Math.max(32, 1 << Math.ceil(Math.log2(a.length + 1))), k = key.split('_'), fade = k[3] === 'f';
        if (im) { this.scene.remove(im); im.dispose(); }
        im = new THREE.InstancedMesh(this.wallGeo(+k[0], +k[1], +k[2]), fade ? this.fadeMat() : mat, cap);
        im.userData.cap = cap; im.castShadow = true; im.receiveShadow = !fade; im.frustumCulled = false; if (fade) im.renderOrder = 2;
        this.scene.add(im); WI.set(key, im);
      }
      for (let i = 0; i < a.length; i++) { const e = a[i], p = e.done ? 1 : clamp(e.prog || 0, 0, 1); m.makeScale(1, 0.08 + 0.92 * p, 1); m.setPosition(e.x + 0.5, 0, e.y + 0.5); im.setMatrixAt(i, m); }
      im.count = a.length; im.instanceMatrix.needsUpdate = true;
    }
  },
  fadeMat() { return this.mat('bldF', () => this.stdMat({ vertexColors: true, flatShading: true, roughness: 0.8, transparent: true, opacity: 0.32, depthWrite: false })); },
  // the gate's fixed parts in its own frame: x along the wall, z across it (+z faces the viewer); endA/endB carry a tower
  gateParts(ep, ci, endA, endB, dmg) {
    const P = [], M = this.M.bind(this), Q = this.GATE, T = Q.T, t = T / 2, Hs = Q.Hs, r = Q.r, Hg = Q.Hg, Ht = Q.Ht, col = COLORS[ci].c;
    const ad = (g, m, c, sh) => P.push({ g, m, c, sh: sh == null ? 0.08 : sh });
    const box = (w, h, d, x, y, z, c, sh) => ad(new THREE.BoxGeometry(w, h, d), M(x, y + h / 2, z), c, sh);
    const arch = ep >= 1 && ep <= 3, stone = ['#7a5232', '#c9a676', '#9a917f', '#b4ab98', '#a9a8a2', '#e2e8ee'][ep], STOPS = [-0.375, -0.125, 0.125, 0.375].filter((u, i) => !dmg || i % 2 === 0);
    const tower = sg => { // lower part beside the gateway, a turret above the wall top with the owner's colour
      if (ep === 0) {
        const x = sg * 0.56; ad(new THREE.CylinderGeometry(0.15, 0.16, Ht - 0.15, 9), M(x, (Ht - 0.15) / 2, 0), '#6e4a2c', 0.12);
        ad(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 9), M(x, Hg - 0.1, 0), col, 0); ad(new THREE.ConeGeometry(0.21, 0.36, 9), M(x, Ht + 0.03, 0), '#a8824e', 0.06);
        ad(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 4), M(x, Ht + 0.4, 0), '#3a2a1a', 0); box(0.22, 0.12, 0.012, x + 0.11, Ht + 0.46, 0, col, 0); return;
      }
      const lo = sg < 0 ? [-0.62, -0.4] : [0.4, 0.62], hi = sg < 0 ? [-0.63, -0.29] : [0.29, 0.63], cx = (hi[0] + hi[1]) / 2, w2 = hi[1] - hi[0];
      box(lo[1] - lo[0], Hg, 0.8, (lo[0] + lo[1]) / 2, 0, 0, stone, 0.12);
      box(w2, Ht - Hg + 0.02, 0.84, cx, Hg - 0.02, 0, stone, 0.12);
      box(w2 + 0.02, 0.07, 0.86, cx, Hg + 0.16, 0, col, 0);
      box(0.15, 0.34, 0.012, cx, Ht - 0.42, 0.426, col, 0);
      if (ep <= 3) box(0.04, 0.24, 0.012, cx, Hg + 0.3, 0.424, '#1e1610', 0);
      if (ep === 1) { if (!dmg) for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1]]) box(0.09, 0.14, 0.09, cx + x * (w2 / 2 - 0.045), Ht, z * 0.375, stone, 0.1); }
      else if (ep === 2 || ep === 3) { const g = new THREE.ConeGeometry(0.62, ep === 2 ? 0.5 : 0.42, 4); g.rotateY(Math.PI / 4); ad(g, M(cx, Ht + (ep === 2 ? 0.25 : 0.21), 0, 0, 0, 0, (w2 + 0.06) / 0.877, 1, 0.9 / 0.877), ep === 2 ? '#8a3a2a' : '#4a5a6a', 0.08); }
      else if (ep === 4) { box(w2 + 0.04, 0.06, 0.88, cx, Ht, 0, '#c4c3bc', 0.03); box(0.025, 0.22, 0.025, cx, Ht + 0.06, 0.3, '#3a3a3a', 0); box(0.12, 0.07, 0.09, cx, Ht + 0.28, 0.33, '#fff2b0', 0); }
      else { box(w2, 0.06, 0.84, cx, Ht, 0, '#c8d2dc', 0.02); box(0.14, 0.14, 0.14, cx, Ht + 0.06, 0, '#57e8ff', 0); }
    };
    if (ep === 0) {
      // two posts, a lintel log over the gateway and pointed logs on it
      for (const x of [-0.44, 0.44]) ad(new THREE.CylinderGeometry(0.065, 0.07, 2.05, 7), M(x, 1.025, 0), '#6b4629', 0.12);
      ad(new THREE.CylinderGeometry(0.075, 0.075, 1.02, 7), M(0, 1.98, 0, 0, 0, Math.PI / 2), '#5e3f22', 0.1);
      for (let k = 0; k < 8; k++) { const x = -0.4375 + k * 0.125; if (dmg && k % 3 === 1) continue; const h = 0.38 + Math.sin(k * 91.7) * 0.06; ad(new THREE.CylinderGeometry(0.06, 0.065, h, 6), M(x, 2.0 + h / 2, 0), k % 2 ? '#7a5232' : '#6b4629', 0.12); ad(new THREE.ConeGeometry(0.06, 0.15, 6), M(x, 2.0 + h + 0.075, 0), '#a07a4a', 0.08); }
    } else {
      // the gate wall with the gateway cut out of it
      const sh = new THREE.Shape(); sh.moveTo(-0.5, 0); sh.lineTo(-0.4, 0);
      if (arch) { sh.lineTo(-0.4, Hs); sh.absarc(0, Hs, r, Math.PI, 0, true); } else { sh.lineTo(-0.4, 1.95); sh.lineTo(0.4, 1.95); }
      sh.lineTo(0.4, 0); sh.lineTo(0.5, 0); sh.lineTo(0.5, Hg); sh.lineTo(-0.5, Hg); sh.lineTo(-0.5, 0);
      const g = new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: false, curveSegments: 12 }); g.translate(0, 0, -t); ad(g, M(0, 0, 0), stone, 0.12);
      if (arch) { // a ring of lighter voussoirs round the arch and a keystone, on the front
        const rg = new THREE.Shape(); rg.moveTo(-0.47, Hs); rg.absarc(0, Hs, 0.47, Math.PI, 0, true); rg.lineTo(0.4, Hs); rg.absarc(0, Hs, r, 0, Math.PI, false); rg.lineTo(-0.47, Hs);
        const g2 = new THREE.ExtrudeGeometry(rg, { depth: 0.03, bevelEnabled: false, curveSegments: 12 }); ad(g2, M(0, 0, t), ep === 1 ? '#dcc196' : ep === 2 ? '#b2aa98' : '#cbc3b0', 0.1);
        box(0.08, 0.12, 0.04, 0, Hs + r - 0.02, t + 0.01, ep === 1 ? '#e4cba0' : '#c4bcaa', 0);
        for (const x of [-0.45, 0.45]) box(0.1, ep === 2 ? 0.18 : 0.12, T + 0.06, x, 0, 0, ep === 1 ? '#a88a5e' : '#8a8478', 0.1);
      } else if (ep === 4) { for (let i = 0; i < 8; i++) box(0.05, 0.12, 0.01, -0.375 + i * 0.107, 2.02, t + 0.005, i % 2 ? '#2a2a2a' : '#e8c040', 0); }
      else { for (const x of [-0.41, 0.41]) box(0.02, 1.95, 0.012, x, 0, t + 0.005, '#57e8ff', 0); box(0.84, 0.02, 0.012, 0, 1.95, t + 0.005, '#57e8ff', 0); }
      box(1.0, 0.06, T + 0.02, 0, Hg - 0.2, 0, col, 0); // the owner's colour along the top
      if (ep === 1) for (const u of STOPS) { box(0.13, 0.16, 0.2, u, Hg, 0, stone, 0.1); box(0.065, 0.07, 0.1, u, Hg + 0.16, 0, stone, 0.1); }
      else if (ep === 2 || ep === 3) for (const sw of [-1, 1]) for (const u of STOPS) box(0.15, 0.24, 0.11, u, Hg, sw * (t - 0.055), stone, 0.12);
      else if (ep === 4) box(1.0, 0.06, T + 0.04, 0, Hg, 0, '#c4c3bc', 0.03);
      else { box(1.0, 0.06, T + 0.03, 0, Hg, 0, '#c8d2dc', 0.03); box(1.0, 0.02, 0.04, 0, Hg + 0.06, 0, '#9ff6ff', 0); }
    }
    if (endA) tower(-1); if (endB) tower(1);
    if (dmg) for (const [x, z, s] of [[0.45, t + 0.15, 0.1], [-0.46, t + 0.18, 0.08], [0.1, -t - 0.15, 0.09]]) ad(new THREE.BoxGeometry(s, s * 0.7, s * 1.2), M(x, s * 0.35, z, 0.3, x * 9, 0.2), ep === 0 ? '#6b4629' : ep >= 4 ? '#8e9095' : '#8d877c', 0.2);
    return P;
  },
  // one leaf, hinged at the origin and reaching along +x (sg 1, the left leaf) or -x (sg -1, the right one)
  leafParts(ep, sg) {
    const P = [], M = this.M.bind(this), Q = this.GATE, W = Q.hx, arch = ep >= 1 && ep <= 3;
    const ad = (g, m, c, sh) => P.push({ g, m, c, sh: sh == null ? 0.06 : sh });
    const box = (w, h, d, x, y, z, c, sh, rz) => ad(new THREE.BoxGeometry(w, h, d), M(x * sg, y + h / 2, z, 0, 0, (rz || 0) * sg), c, sh);
    const top = s => arch ? Q.Hs + Math.sqrt(Math.max(0, Q.r * Q.r - (W - s) * (W - s))) - 0.03 : ep === 0 ? 1.88 : 1.92;
    const pts = [[0, 0.02], [W, 0.02]]; for (let i = 0; i <= 8; i++) { const s = W - W * i / 8; pts.push([s, top(s)]); }
    const shp = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0] * sg, p[1])));
    const g = new THREE.ExtrudeGeometry(shp, { depth: 0.06, bevelEnabled: false, curveSegments: 1 }); g.translate(0, 0, -0.03);
    const body = ['#7a5232', '#6e4626', '#6e4626', '#6a4424', '#6a737c', '#e8eef4'][ep];
    ad(g, M(0, 0, 0), body, 0.1);
    const fz = 0.036, dark = ep >= 4 ? '#3e454c' : '#2e2a26';
    if (ep <= 3) for (const f of [0.25, 0.5, 0.75]) box(0.008, top(W * f) - 0.06, 0.006, W * f, 0.03, fz - 0.003, '#3a2414', 0);
    if (ep === 0) { for (const y of [0.3, 1.45]) box(W - 0.04, 0.08, 0.025, W / 2, y, fz, '#4e341c', 0.05); const L = Math.hypot(W - 0.08, 1.15); box(0.06, L, 0.022, W / 2, 0.38 + 1.15 / 2 - L / 2, fz, '#4e341c', 0.05, -Math.atan2(W - 0.08, 1.15)); }
    else if (ep <= 3) { for (const y of [0.25, 0.8, 1.3]) box(W - 0.02, 0.05, 0.016, W / 2, y, fz, dark, 0); const tr = new THREE.TorusGeometry(0.035, 0.008, 4, 10); ad(tr, M((W - 0.06) * sg, 0.72, fz + 0.01), dark, 0); }
    else if (ep === 4) { for (const y of [0.04, 0.95, 1.82]) box(W - 0.02, 0.05, 0.016, W / 2, y, fz, dark, 0); const L = Math.hypot(W - 0.04, 0.85); for (const y0 of [0.07, 0.97]) for (const d of [1, -1]) box(0.03, L, 0.012, W / 2, y0 + 0.425 - L / 2, fz, dark, 0, d * Math.atan2(W - 0.04, 0.85)); }
    else { box(W - 0.1, 1.5, 0.012, W / 2, 0.2, fz, '#7ff0ff', 0); box(0.02, 1.86, 0.014, W - 0.01, 0.02, fz, '#57e8ff', 0); }
    for (const y of [0.3, 1.35]) box(0.06, 0.08, 0.08, 0.0, y, 0, dark, 0); // hinges
    return P;
  },
  // the bar across the shut leaves of a locked gate: an oak beam with iron ends, a red and white barrier in the modern ages
  barParts(ep) {
    const P = [], M = this.M.bind(this), z = this.GATE.hz + 0.08, y = 0.82;
    const box = (w, h, d, x, yy, zz, c, sh) => P.push({ g: new THREE.BoxGeometry(w, h, d), m: M(x, yy + h / 2, zz), c, sh: sh == null ? 0.05 : sh });
    for (const x of [-0.3, -0.12, 0.12, 0.3]) box(0.05, 0.22, 0.05, x, y - 0.06, z - 0.035, '#25221f', 0);
    if (ep >= 4) for (let i = 0; i < 8; i++) box(0.11, 0.11, 0.08, -0.385 + i * 0.11, y, z, i % 2 ? '#f2f2ee' : '#d83a2a', 0);
    else { box(0.88, 0.11, 0.08, 0, y, z, '#5a3a1e', 0.1); for (const x of [-0.41, 0.41]) box(0.06, 0.125, 0.09, x, y - 0.008, z, '#2e2a26', 0); }
    box(0.07, 0.08, 0.03, 0, y - 0.1, z + 0.05, '#d8b040', 0); // padlock
    return P;
  },
  gateGeo(kind, ep, a, b, c, d) {
    const key = 'G' + kind + ep + '_' + a + '_' + b + '_' + c + '_' + d; let g = this.protos.get(key);
    if (!g) { g = this.merge(kind === 's' ? this.gateParts(ep, a, b, c, d) : kind === 'l' ? this.leafParts(ep, a) : this.barParts(ep)); this.protos.set(key, g); }
    return g;
  },
  // a gate piece: the fixed parts, two leaves that swing open to the back when the owner's or an ally's people come near
  // (never for enemies; never while locked), and a bar across them while it is locked
  syncGate(e, ep, ci, o) {
    const gi = R.gateInfo(e), Q = this.GATE;
    // turned a quarter for a wall along z (local +x then runs to world -z), so the two ends swap
    const la = gi.ax ? gi.endA : gi.endB, lb = gi.ax ? gi.endB : gi.endA, dmg = e.done && e.hp < maxHp(e) * 0.45 ? 1 : 0;
    const key = 'gate' + ep + '_' + ci + '_' + gi.ax + la + lb + dmg;
    const mat = this.mat('bld', () => this.stdMat({ vertexColors: true, flatShading: true, roughness: 0.8 }));
    if (!o || o.userData.key !== key) {
      if (o) this.scene.remove(o);
      const grp = new THREE.Group(), mk = (geo, par) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; (par || grp).add(m); return m; };
      const ms = [mk(this.gateGeo('s', ep, ci, la, lb, dmg))];
      const leaf = sg => { const p = new THREE.Group(); p.position.set(-sg * Q.hx, 0, Q.hz); grp.add(p); ms.push(mk(this.gateGeo('l', ep, sg), p)); return p; };
      grp.userData.L = leaf(1); grp.userData.R = leaf(-1);
      const bar = mk(this.gateGeo('b', ep)); ms.push(bar); grp.userData.bar = bar;
      grp.rotation.y = gi.ax ? 0 : Math.PI / 2;
      grp.position.set(e.x + 0.5, 0, e.y + 0.5);
      grp.userData.key = key; grp.userData.ms = ms; grp.userData.fade = false;
      this.scene.add(grp); this.bobj.set(e.id, grp); o = grp;
    }
    const p = e.done ? 1 : clamp(e.prog || 0, 0, 1);
    o.scale.set(1, 0.08 + 0.92 * p, 1);
    const k = e.done ? R.gateK(e) : 0, a = k * k * (3 - 2 * k) * Math.PI / 2;
    o.userData.L.rotation.y = a; o.userData.R.rotation.y = -a;
    o.userData.L.visible = o.userData.R.visible = e.done;
    o.userData.bar.visible = e.done && !!(e.lk || e.lkN) && k < 0.05;
    // see-through while someone stands hidden just behind it (but not in the gateway's own way through, seen through the open arch)
    const f = e.done && R.gateHides(e, gi, k);
    if (f !== o.userData.fade) { o.userData.fade = f; const fm = f ? this.fadeMat() : mat; for (const m of o.userData.ms) m.material = fm; }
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
      hbody: mk(new THREE.SphereGeometry(0.5, 12, 8).scale(0.25, 0.27, 0.7)),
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
    t.e.set(rx || 0, ry || 0, rz || 0, this.eo || 'XYZ'); t.q.setFromEuler(t.e); t.v.set(x, y, z); t.s.set(sx || 1, sy || sx || 1, sz || sx || 1);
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
  // each people keeps the team colour but dresses its own way
  outfit(d, ci, id) { return this.peopleStyle(this.outfit0(d, ci, id), d, ci, id || 0); },
  peopleStyle(o, d, ci, id) {
    const P = this.ppl, e = d.e || 0, r = d.role, col = COLORS[ci].c;
    if (!(P >= 0) || r === 'spy' || r === 'prs' || r === 'prp' || d.big || d.naval || d.air) return o;
    const bare = o.gear === 'hair' || o.gear === 'band' || o.gear === 'cap' || o.gear === 'fur' || o.gear === 'wild';
    const wrk = r === 'wrk', space = e >= 5;
    if (P === 0) { // builders: leather apron, tool belt with pouch, ochre cap
      o.belt = '#5a3a1e'; o.pouch = true; o.straps = o.straps || '#6a4626';
      if (wrk || !o.apron) o.apron = { c: space ? '#7a8490' : '#7a5030', len: wrk ? 0.34 : 0.2, m: 'L', bib: wrk };
      if (bare) { o.gear = 'cap'; o.hatC = space ? '#e0a020' : '#b8862e'; }
      if (o.legs && !space) o.legs = o.shin = '#6a4a2e';
    } else if (P === 1) { // farmers: straw hat, undyed linen vest, rope belt
      o.belt = '#b89a5a';
      if (bare) { o.gear = 'cap'; o.hatC = '#d8b860'; }
      if (!space) o.vest = { c: '#cdb88c', m: 'L' }; if (!wrk && !space) o.cloak = o.cloak || '#7a8a3a';
      if (o.legs && !space) o.legs = o.shin = '#6e6438';
    } else if (P === 2) { // warriors: dark red cloak, black leather, shoulder guards
      o.cloak = space ? '#4a1a1a' : '#6a1c16'; o.belt = '#1a1410'; o.straps = o.straps || '#1a1410';
      if (!wrk && !o.paul) o.paul = space ? '#8a96a2' : '#5a4a3a';
      if (o.legs && !space) o.legs = o.shin = '#2a2220';
      o.beard = e <= 3 && id % 2 === 0;
    } else if (P === 3) { // horsemen: fur hat, long sash in the team colour, tall boots
      if (bare || (e <= 2 && (o.gear === 'helmet' || o.gear === 'hard'))) { o.gear = 'fur'; o.hatC = '#5a3a22'; }
      if (!wrk) o.cloak = o.cloak || '#6a4a2a';
      o.tab = { c: col, w: 0.06, long: true }; o.boot = '#1e140c';
      if (o.legs && !space) o.legs = o.shin = '#5a4632';
      if (wrk && !o.vest) o.vest = { c: '#6a4a2a', m: 'L' };
    } else if (P === 4) { // seafarers: navy jacket, white trousers, headband
      if (bare) { o.gear = 'band'; }
      o.belt = '#2a3a5a';
      if (!space) { o.vest = { c: '#24365a', m: 'C' }; o.legs = o.shin = '#e8e2d0'; }
      o.boot = '#1a1a22';
    } else if (P === 5) { // scholars: long coat, gold belt, dark trousers
      o.belt = '#c8a040'; o.skirt = { c: shade(o.top || col, -0.2), len: wrk ? 0.3 : 0.26, coat: true };
      if (o.legs && !space) o.legs = o.shin = '#3a3a48';
      if (bare && !wrk) { o.gear = 'cap'; o.hatC = '#2a2a3a'; }
    }
    return o;
  },
  outfit0(d, ci, id) {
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
    if (r === 'spy') { Object.assign(o, { top: '#2c2a30', sleeve: '#2c2a30', fore: '#2c2a30', legs: '#232126', shin: '#232126', boot: '#151210', cloak: '#1c1b20', belt: '#3a2c20', tab: { c: col, w: 0.03 }, skirt: null, vest: null, apron: null, hatC: '#1c1b20', beard: false }); return o; }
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
  // ---------- how a person moves ----------
  // A pose is a set of joint angles. Signs: thigh/arm pitch + swings back, − forward; knee + bends the shin back;
  // elbow − bends the forearm forward; arm roll lifts the arm out to the side; yaw turns a limb or the body round
  // the vertical. The hips are set so the lower foot always stands on the ground, so knees and strides make the
  // body rise and sink by themselves. st carries each person's own clocks: wp walk phase (follows the ground covered),
  // cu fight phase (0 right at a blow, 1 at the next), die 0..1 while falling.
  pose(d, anim, act, carry, ride, id, st) {
    const t = R.time, idp = (id || 0) * 1.618, S = st || {}, e = d.e || 0, r = d.role;
    const lerp = (a, b, k) => a + (b - a) * k, sm = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
    const P = { lr: 0, rr: 0, ll: 0, rl: 0, lk: 0.06, rk: 0.06, lf: 0, rf: 0, la: 0.06, ra: 0.06, le: -0.22, re: -0.22, lz: -0.1, rz: 0.1, ly: 0, ry: 0,
      px: 0, pyaw: 0, proll: 0, lean: 0.02, tyaw: 0, troll: 0, hp: 0, hy: 0, hr: 0, tool: null, ltool: null, aim: null, flut: 0, two: false, swing: 0 };
    // fight pose: k = 1 fully wound up, 0 at the blow, a little below 0 in the follow-through, 0.3 on guard
    const fightK = u => {
      if (u > 1) return 0.3;
      if (u < 0.1) return -0.14 * Math.sin(u / 0.1 * Math.PI);
      if (u < 0.5) return 0.3 * sm((u - 0.1) / 0.4);
      if (u < 0.8) return 0.3 + 0.035 * Math.sin((u - 0.5) / 0.3 * Math.PI * 2);
      if (u < 0.95) { const x = (u - 0.8) / 0.15; return 0.3 + 0.7 * (1 - (1 - x) * (1 - x)); }
      const x = (u - 0.95) / 0.05; return 1 - x * x;
    };
    // work swing: slow lift, fast blow, small bounce
    const workK = (u, wu, sk) => {
      if (u < wu) return sm(u / wu);
      if (u < wu + sk) { const x = (u - wu) / sk; return 1 - x * x; }
      return 0.07 * Math.sin((u - wu - sk) / (1 - wu - sk) * Math.PI);
    };
    if (ride) {
      P.ll = P.rl = -1.05; P.lk = P.rk = 1.35; P.lr = -0.42; P.rr = 0.42; P.lz = -0.16; P.rz = 0.16; P.lean = 0.05 + (S.rb || 0) * 1.5;
      P.la = P.ra = -0.55; P.le = P.re = -0.75; P.ly = 0.25; P.ry = -0.25; // hands forward on the reins
    } else if (anim === 1) {
      // walking: long easy strides, knees fold in the swing, toes push off, hips sway and turn, shoulders turn against them
      const p = S.wp || 0, amp = S.amp || 0.46, cyc = (q) => {
        const s = Math.sin(q), bump = Math.max(0, -Math.cos(q + 0.5));
        return [amp * s, 0.07 + (0.5 + amp * 0.75) * Math.pow(bump, 1.2) + 0.12 * Math.max(0, Math.sin(q + 1.9)), 0.45 * Math.max(0, s) * bump - 0.2 * Math.max(0, -s) * (1 - bump)];
      };
      const L = cyc(p), Rr = cyc(p + Math.PI), sL = Math.sin(p), cL = Math.cos(p);
      P.ll = L[0]; P.lk = L[1]; P.lf = L[2]; P.rl = Rr[0]; P.rk = Rr[1]; P.rf = Rr[2];
      P.pyaw = -0.14 * sL; P.px = -0.014 * cL; P.proll = -0.05 * cL;
      P.tyaw = 0.24 * sL; P.troll = 0.035 * cL; P.lean = 0.07 + (amp - 0.46) * 0.25;
      P.la = -0.42 * sL * amp / 0.46 + 0.04; P.ra = 0.42 * sL * amp / 0.46 + 0.04;
      P.le = -0.24 - 0.4 * Math.max(0, -P.la); P.re = -0.24 - 0.4 * Math.max(0, -P.ra);
      P.hp = -P.lean * 0.7 + 0.03 * Math.cos(2 * p); P.hy = -(P.pyaw + P.tyaw) * 0.7; P.flut = 0.18 + 0.05 * Math.cos(2 * p);
    } else {
      // standing: weight on one leg, the other knee easy, hips and shoulders tilt against each other, breathing, a look round now and then
      const w = Math.sin(t * 0.45 + idp) * 0.8 + Math.sin(t * 0.17 + idp * 3) * 0.2, br = Math.sin(t * 1.8 + idp);
      P.lk = 0.05 + 0.17 * Math.max(0, -w); P.rk = 0.05 + 0.17 * Math.max(0, w); P.ll = -0.07 * Math.max(0, -w); P.rl = -0.07 * Math.max(0, w);
      P.lf = 0.08 * Math.max(0, -w); P.rf = 0.08 * Math.max(0, w);
      P.px = -0.012 * w; P.proll = -0.045 * w; P.troll = 0.06 * w; P.pyaw = 0.05 * w;
      P.lean = 0.015 + 0.012 * br; P.la = 0.05 + 0.03 * Math.sin(t * 0.7 + idp); P.ra = 0.05 + 0.03 * Math.sin(t * 0.63 + idp * 2);
      P.le = -0.22 - 0.04 * br; P.re = -0.24 - 0.04 * br; P.lz = -0.1 - 0.02 * br; P.rz = 0.1 + 0.02 * br;
      const g = Math.sin(t * 0.21 + idp * 2); P.hy = 0.5 * g * g * g - P.pyaw; P.hp = -0.04 + 0.04 * Math.sin(t * 0.37 + idp); P.hr = -0.05 * w;
    }
    if (carry && !ride && anim !== 3) { // the load hugged to the chest in both arms; the arms barely swing
      const b = anim === 1 ? Math.sin(S.wp || 0) * 0.06 : 0;
      P.ra = -0.55 + b; P.la = -0.55 - b; P.re = P.le = -1.45; P.ry = -0.5; P.ly = 0.5; P.rz = 0.25; P.lz = -0.25; P.lean -= 0.02; P.hp -= 0.05;
    }
    if (anim === 3 && !ride) {
      const rate = act === 'build' ? 7.5 : act === 'wood' ? 5 : act === 'farm' ? 4.4 : act === 'food' ? 3 : 5.4;
      const wph = t * rate + idp, u = (wph / (Math.PI * 2)) % 1;
      if (act === 'food') { // picking: bent over the bush, hands taking turns
        P.lean = 0.45; P.lk = P.rk = 0.42; P.ll = -0.15; P.rl = 0.1; P.ra = -1.15 + 0.3 * Math.sin(wph); P.la = -0.95 + 0.3 * Math.sin(wph + Math.PI);
        P.re = -0.45 + 0.2 * Math.sin(wph + 1); P.le = -0.45 + 0.2 * Math.sin(wph + 4); P.ry = -0.2; P.ly = 0.2; P.hp = 0.25; P.hy = 0.1 * Math.sin(wph * 0.5);
      } else if (act === 'build') { // hammering on one knee bent, the other hand holding the work
        const k = workK(u, 0.55, 0.16); P.swing = k;
        P.lean = 0.4 - 0.08 * k; P.ll = -0.35; P.lk = 0.85; P.rl = 0.25; P.rk = 0.55; P.lf = -0.2; P.rf = 0.3;
        P.ra = lerp(-0.95, -2.25, k); P.re = lerp(-0.55, -1.6, k); P.rz = 0.2; P.la = -0.8; P.le = -0.65; P.ly = 0.25; P.tyaw = 0.08 * k;
        P.tool = lerp(Math.PI / 2 + 0.55, -0.15, k); P.hp = 0.3; P.hy = -0.1;
      } else { // two hands on a pick, an axe or a hoe: lift, strike, bounce
        const k = workK(u, 0.6, 0.14), wood = act === 'wood', farm = act === 'farm'; P.swing = k; P.two = true;
        P.ll = -0.22; P.rl = 0.18; P.lk = lerp(0.38, 0.12, k); P.rk = lerp(0.3, 0.1, k);
        if (wood) {
          P.tyaw = lerp(-0.35, 0.55, k); P.ra = lerp(-1.15, -2.35, k); P.re = lerp(-0.15, -0.95, k); P.rz = lerp(0.15, 0.5, k);
          P.la = lerp(-1.05, -2.2, k); P.le = lerp(-0.25, -1.0, k); P.ly = 0.55; P.ry = -0.1; P.lean = lerp(0.28, 0.0, k); P.tool = lerp(Math.PI / 2 + 0.35, -0.35, k);
        } else if (farm) {
          P.ra = lerp(-0.75, -1.95, k); P.re = lerp(-0.2, -0.8, k); P.la = lerp(-0.65, -1.85, k); P.le = lerp(-0.4, -0.95, k); P.ly = 0.5; P.ry = -0.25;
          P.lean = lerp(0.4, 0.12, k); P.tool = lerp(Math.PI / 2 + 0.95, 0.15, k);
        } else {
          P.ra = lerp(-0.85, -2.75, k); P.re = lerp(-0.15, -0.9, k); P.la = lerp(-0.75, -2.65, k); P.le = lerp(-0.25, -1.0, k); P.ly = 0.5; P.ry = -0.28;
          P.lean = lerp(0.34, -0.07, k); P.tyaw = lerp(0, 0.12, k); P.tool = lerp(Math.PI / 2 + 0.75, -0.5, k);
        }
        P.hp = lerp(0.3, -0.12, k); P.hy = -P.tyaw * 0.6; P.pyaw = 0; P.proll = 0; P.px = 0;
      }
    }
    // fighting: wind-up, blow and follow-through timed to the real blows; between blows a guard stance
    const fight = S.cu != null && S.cu >= 0 ? S.cu : anim === 2 ? ((t * 1.3 + idp) % 1) : -1;
    if (fight >= 0 && anim !== 1 && anim !== 3) {
      const k = fightK(fight), shoot = !!d.proj, spear = !shoot && (r === 'pik' || (r === 'inf' && (e === 3 || e === 5)) || r === 'spy');
      P.swing = k; P.hy = 0; P.hp = 0.05; P.pyaw = 0; P.px = 0;
      if (!ride) { P.ll = -0.3; P.rl = 0.32; P.lk = 0.28; P.rk = 0.32; P.proll = 0; P.lf = -0.05; P.rf = 0.1; }
      if (r === 'prs' || r === 'prp') { // staff raised high while preaching or healing
        const g = 0.5 + 0.5 * Math.sin(t * 3 + idp); P.ra = -2.4 - 0.25 * g; P.re = -0.25; P.rz = 0.25; P.tool = 0.05; P.la = -1.2 - 0.4 * g; P.le = -0.3; P.lz = -0.5; P.hp = -0.2; P.lean = -0.04;
        if (!ride) { P.ll = -0.1; P.rl = 0.1; P.lk = P.rk = 0.08; }
      } else if (shoot && r === 'rng' && e === 1) { // bow: left arm out, string drawn to the cheek, loosed at the shot
        const dr = fight > 1 ? 0.4 : fight < 0.12 ? 0 : fight < 0.55 ? 0.15 : sm((fight - 0.55) / 0.35);
        P.tyaw = 0.55; P.hy = -0.5; P.la = -1.55; P.le = -0.04; P.ly = -0.45; P.lz = -0.1; P.ra = -1.5; P.re = lerp(-0.4, -2.35, dr); P.ry = -0.55 - 0.2 * dr; P.rz = 0.25;
        P.ltool = 0; P.lean = 0.02 - (fight < 0.1 ? 0.04 : 0);
      } else if (shoot && e === 0) { // sling: an overhand throw
        P.ra = lerp(-0.7, -2.9, k); P.re = lerp(-0.1, -1.1, k); P.rz = lerp(0.1, 0.4, k); P.tyaw = lerp(-0.4, 0.45, k); P.la = lerp(-0.4, -1.1, k); P.le = -0.4; P.lean = lerp(0.3, -0.05, k);
      } else if (shoot) { // a gun at the shoulder, kicking back at each shot
        const kick = fight < 0.14 ? Math.sin(fight / 0.14 * Math.PI) : 0;
        // right hand at the shoulder, left hand under the barrel (angles found by reaching for those two points)
        P.tyaw = 0.25; P.hy = -0.25; P.ra = -0.7 + 0.12 * kick; P.ry = -0.6; P.rz = 0.4; P.re = -2.35; P.la = -1.35 + 0.15 * kick; P.ly = 0.7; P.lz = -0.2; P.le = -0.45;
        P.aim = [Math.PI / 2 + 0.15 - 0.35 * kick, -0.23]; P.hr = 0.16; P.hp = 0.14; P.lean = 0.06 - 0.08 * kick;
      } else if (spear) { // thrust: drawn back, then driven forward with a lunge
        P.ra = lerp(-1.3, -0.65, k); P.re = lerp(-0.05, -1.45, k); P.ry = -0.2; P.la = lerp(-1.4, -1.0, k); P.le = lerp(-0.2, -0.7, k); P.ly = 0.5;
        P.lean = lerp(0.36, -0.02, k); P.tool = Math.PI / 2 - 0.1; P.tyaw = lerp(-0.1, 0.2, k); if (r !== 'spy') P.aim = [Math.PI / 2 - 0.06 + 0.1 * k, -P.tyaw - 0.1];
        if (!ride) { P.ll = -0.15 - 0.4 * (1 - Math.max(0, k)); P.lk = 0.15 + 0.4 * (1 - Math.max(0, k)); }
      } else { // a blade, club or tool: raised over the shoulder, brought down hard, shield kept up
        P.ra = lerp(-0.55, -2.7, k); P.re = lerp(-0.05, -0.85, k); P.rz = lerp(0.12, 0.38, k); P.tyaw = lerp(-0.32, 0.42, k); P.lean = lerp(0.3, -0.02, k);
        P.la = -0.62 + 0.1 * k; P.le = -1.2; P.ly = 0.55; P.lz = -0.2; P.tool = k <= 0.3 ? lerp(2.3, 0.7, k / 0.3) : lerp(0.7, -0.8, (k - 0.3) / 0.7);
        if (!ride) { P.ll = -0.3 - 0.12 * (1 - Math.max(0, k)); }
      }
      if (ride) { P.ll = P.rl = -1.05; P.lk = P.rk = 1.35; P.lean += 0.04; }
    }
    if (S.die > 0) { // struck down: knees give, arms fly loose, head drops back
      const k = S.die, b = Math.sin(Math.min(1, k) * Math.PI);
      P.lk = 0.75 * b + 0.22 * k; P.rk = 0.6 * b + 0.12 * k; P.ll = -0.45 * b - 0.12 * k; P.rl = -0.3 * b - 0.05 * k; P.lf = P.rf = 0.2 * k;
      P.la = lerp(0.05, 0.25, k); P.lz = -0.15 - 1.0 * k; P.ra = lerp(0.05, -2.75, k); P.rz = 0.1 + 0.35 * k; P.ly = P.ry = 0;
      P.le = P.re = -0.3; P.lean = lerp(0.05, -0.2, k); P.tyaw = 0.15 * k; P.hp = -0.4 * k; P.hy = 0.45 * k; P.hr = 0; P.tool = null; P.ltool = null; P.aim = null;
    }
    return P;
  },
  human(base, d, ci, anim, ph, act, carry, ride, id, st) {
    const o = this.outfit(d, ci, id || 0), SK = this.skin || '#e5b48c', HC = this.hair, near = this.near, e = d.e || 0;
    const P = this.pose(d, anim, act, carry, ride, id, st), toolA = anim === 3 ? act : null;
    if (st && st.die > 0) carry = null;
    const y0 = ride ? 0.31 : 0;
    // the foot that reaches lower carries the body: hips stand at the height of that leg
    const ext = (a, k) => 0.2 * Math.cos(a) + 0.205 * Math.cos(a + k);
    const hipY = ride ? y0 + 0.44 + (st && st.rb || 0) : 0.035 + Math.max(ext(P.ll, P.lk), ext(P.rl, P.rk));
    const t = this.tmp, pb = new THREE.Matrix4(), tb = new THREE.Matrix4();
    t.e.set(0, P.pyaw, P.proll, 'YXZ'); t.q.setFromEuler(t.e); pb.compose(t.v.set(P.px, hipY, 0), t.q, t.s.set(1, 1, 1)); pb.premultiply(base);
    // legs: thigh, shin, boot or bare foot
    for (const [x, a2, k2, f2, r2] of [[-0.052, P.ll, P.lk, P.lf, P.lr], [0.052, P.rl, P.rk, P.rf, P.rr]]) {
      const th = this.put(o.legs ? 'thighC' : 'thighS', pb, x, 0, 0, a2, 0, r2, 1, 1, 1, o.legs || SK); if (!th) continue;
      const sh = this.put(o.shinM ? 'shinM' : o.shin ? 'shinC' : 'shinS', th.clone(), 0, -0.2, 0, k2, 0, 0, 1, 1, 1, o.shin || SK); if (!sh) continue;
      const foot = sh.clone();
      if (o.shaft && o.boot) this.put('shaftL', foot, 0, -0.14, 0, 0, 0, 0, 1, 1, 1, o.boot);
      this.put(o.boot ? 'bootL' : 'footS', foot, 0, -0.205, 0, ride ? -k2 - a2 + 0.6 : -k2 - a2 + f2, 0, 0, 1, 1, 1, o.boot || SK);
    }
    t.e.set(P.lean, P.tyaw, P.troll, 'YXZ'); t.q.setFromEuler(t.e); tb.compose(t.v.set(0, 0.09, 0), t.q, t.s.set(1, 1, 1)); tb.premultiply(pb);
    const lean = P.lean;
    this.put('hipsC', pb, 0, 0, 0, 0, 0, 0, 1.08, 1, 0.78, o.legs || o.top);
    // body: shirt, mail or plate, a little wider than deep
    this.put(o.topM === 'M' ? 'torsoM' : o.topM === 'P' ? 'torsoP' : 'torsoC', tb, 0, 0, 0, 0, 0, 0, 1.2, 1, 0.74, o.top);
    if (o.vest) this.put(o.vest.m === 'L' ? 'vestL' : 'vestC', tb, 0, 0, 0, 0, 0, 0, 1.2, 1, 0.76, o.vest.c);
    // tunic skirt or coat tails, apron, tabard, cloak: they hang straight and swing a little with the stride
    const sw = anim === 1 ? Math.sin((st && st.wp || 0)) * 0.06 : 0;
    if (o.skirt) { const len = ride ? Math.min(o.skirt.len, 0.1) : o.skirt.len; this.put(o.skirt.m === 'L' ? 'skirtL' : 'skirtC', tb, 0, 0.0, 0, -lean * 0.7 + Math.abs(sw) * 0.5, -P.tyaw * 0.5, -P.troll, 1.2 * (o.skirt.coat ? 1.04 : 1), len, 0.82, o.skirt.c); }
    if (o.apron) this.put(o.apron.m === 'L' ? 'apronL' : 'apronC', tb, 0, o.apron.bib ? 0.15 : 0.03, 0.002, -lean * 0.5 - Math.abs(sw), -P.tyaw * 0.3, sw * 0.5, 1.2, o.apron.len, 0.8, o.apron.c);
    if (o.tab) {
      const len = (o.tab.long ? 0.36 : 0.26) - (ride ? 0.1 : 0);
      for (const z of o.tab.side ? [0.082] : [0.083, -0.083]) this.put('strapC', tb, o.tab.side ? -0.05 : 0, 0.16 - len / 2, z, z > 0 ? -lean * 0.3 : 0, 0, 0, o.tab.w, len, 0.006, o.tab.c);
    }
    if (o.cloak && !ride) this.put('cloakC', tb, 0, 0.165, -0.008, 0.08 + lean * 0.3 + P.flut + Math.max(0, -P.swing) * 0.1, 0, sw * 0.4, 1.05, 0.52 - (anim === 1 ? 0.03 : 0), 0.85, o.cloak);
    if (o.straps) { for (const s of [-1, 1]) this.put('strapL', tb, s * 0.035, 0.09, 0.0, 0, 0, s * 0.45, 0.016, 0.23, 0.17, o.straps); }
    if (o.belt) { this.put('beltL', tb, 0, 0.005, 0, 0, 0, 0, 1.25, 1, 0.84, o.belt); if (!this.far) this.put('buckle', tb, 0, 0.005, 0.073, 0, 0, 0, 1, 1, 1, '#c9b27a'); }
    if (o.pouch && !this.far) this.put('pouchL', tb, 0.085, -0.015, 0.03, sw, 0.5, 0, 1, 1, 1, '#6a4a2a');
    // neck and head: the head turns and nods on the neck
    this.put('neckS', tb, 0, 0.19, 0.003, 0, 0, 0, 1, 1, 1, SK);
    const hb = new THREE.Matrix4(); t.e.set(P.hp, P.hy, P.hr, 'YXZ'); t.q.setFromEuler(t.e); hb.compose(t.v.set(0, 0.2, 0), t.q, t.s.set(1.07, 1.07, 1.07)); hb.premultiply(tb); // a touch larger than life so faces read at game zoom
    hb.multiply(new THREE.Matrix4().makeTranslation(0, 0.072, 0.01));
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
    // arms: shoulder, upper arm, forearm, hand (the arm swings forward or back, lifts out to the side and turns round)
    const pa = o.sleeveM ? 'uarmM' : o.sleeve ? 'uarmC' : 'uarmS', fa = o.fore ? 'farmC' : 'farmS';
    const arm = (x, a2, el, zr, yw) => {
      if (!this.far) this.put(o.sleeveM ? 'deltM' : o.sleeve ? 'deltC' : 'deltS', tb, x * 0.93, 0.142, -0.004, 0, 0, 0, 1, 1, 1, o.sleeve || SK);
      if (o.paul) this.put(o.paulP ? 'pauldP' : 'pauldM', tb, x * 0.95, 0.152, -0.004, 0, 0, x > 0 ? -0.35 : 0.35, 1.25, 1, 1.15, o.paul);
      this.eo = 'YXZ'; const up = this.put(pa, tb, x, 0.145, -0.004, a2, yw || 0, zr, 1, 1, 1, o.sleeve || SK); this.eo = null; if (!up) return null;
      const l0 = this.put(fa, up.clone(), 0, -0.158, 0, el, 0, 0, 1, 1, 1, o.fore || SK); if (!l0) return null; const lo = l0.clone();
      if (o.fore && e >= 2 && !this.far) this.put('cuffC', lo, 0, -0.13, 0, 0, 0, 0, 0.72, 0.8, 0.72, shade(o.fore, -0.12));
      const hm = lo.clone(); this.put('handS', hm, 0, -0.165, 0, 0, 0, 0, 1, 1, 1, SK); return hm;
    };
    const rH = arm(0.122, P.ra, P.re, P.rz, P.ry), lH = arm(-0.122, P.la, P.le, P.lz, P.ly);
    if (!rH || (st && st.die > 0)) return;
    const hand = new THREE.Matrix4().makeTranslation(0, -0.165, 0).premultiply(rH);
    // what the right hand holds is turned so it points the way the pose wants it in the body, whatever the arm does
    const RT = a => a - (P.ra + P.re), W = (a) => P.tool != null ? P.tool : a;
    // a gun at aim: placed at the right hand but turned in the body's own frame, butt back against the shoulder
    const aimM = (back) => { const hp = new THREE.Vector3(0, 0, 0).applyMatrix4(hand).applyMatrix4(new THREE.Matrix4().copy(tb).invert());
      t.e.set(P.aim[0], P.aim[1], 0, 'YXZ'); t.q.setFromEuler(t.e); const m = new THREE.Matrix4().compose(hp, t.q, t.s.set(1, 1, 1)).premultiply(tb); return m.multiply(new THREE.Matrix4().makeTranslation(0, -back, 0)); };
    // a shield on the left arm: wooden rim, painted face in the team colour, metal boss
    const shield = (s) => {
      const z = 0.09 + Math.max(0, -P.la - 0.6) * 0.06, yw = 0.15 + P.ly * 0.5;
      this.put('shield', tb, -0.205, 0.12, z - 0.008, Math.PI / 2 - 0.12, yw, 0.3, 1.12 * s, 1, 1.12 * s, '#5a3e22');
      this.put('shield', tb, -0.205, 0.12, z, Math.PI / 2 - 0.12, yw, 0.3, s, 1.1, s, shade(COLORS[ci].c, -0.08));
      if (!this.far) this.put('sack', tb, -0.205 + Math.sin(yw) * 0.02, 0.12, z + 0.02, 0, 0, 0, 0.3 * s, 0.3 * s, 0.22 * s, '#b8b0a0');
    };
    if (d.role === 'wrk') {
      if (toolA && toolA !== 'food') {
        const tl = this.put('tool', hand, 0, 0, 0, RT(W(Math.PI / 2)), 0, 0, 1, toolA === 'build' ? 0.6 : 1, 1, '#7a5432');
        if (tl) { const head = new THREE.Matrix4().makeTranslation(0, toolA === 'build' ? 0.3 : 0.48, 0).premultiply(tl); this.put('blade', head, 0, 0, 0, 0, 0, 0, toolA === 'farm' ? 0.6 : 1, 1, 1, toolA === 'wood' ? '#c7ced5' : '#9aa1a7'); }
      } else if (P.tool != null) { // a worker fighting swings the tool in hand
        const tl = this.put('tool', hand, 0, 0, 0, RT(P.tool), 0, 0, 1, 0.8, 1, '#7a5432'); if (tl) this.put('blade', new THREE.Matrix4().makeTranslation(0, 0.38, 0).premultiply(tl), 0, 0, 0, 0, 0, 0, 0.8, 1, 1, '#9aa1a7');
      } else if (anim !== 1 && !carry && toolA !== 'food') { this.put('tool', hand, 0, 0, 0, RT(2.35), 0, 0, 1, 0.8, 1, '#7a5432'); }
      if (carry) this.put('sack', tb, 0, 0.075, 0.125, 0.2, 0, 0, 1.25, 0.95, 1.0, carry === 'wood' ? '#8a5a32' : carry === 'gold' ? '#f5c518' : carry === 'stone' ? '#a8a49c' : carry === 'iron' ? '#6e747a' : '#c0392b');
      if (toolA === 'food') { this.put('sack', base, -0.16, 0.05, 0.12, 0, 0, 0, 0.85, 0.6, 0.85, '#a2783e'); this.put('sack', base, -0.16, 0.085, 0.12, 0, 0, 0, 0.6, 0.25, 0.6, '#b8302a'); }
      return;
    }
    // soldiers keep e (the epoch) from above
    if (d.role === 'spy') { this.put('blade', hand, 0, -0.05, 0, RT(W(0.25)), 0, 0, 0.35, 0.55, 0.35, '#c3cbd2'); return; }
    if (d.role === 'prs' || d.role === 'prp') { const tl = this.put('tool', hand, 0, -0.15, 0, RT(W(0.05)), 0, 0, 1.2, 1.9, 1.2, '#6e4b2a'); if (tl) this.put('sack', new THREE.Matrix4().makeTranslation(0, 0.95, 0).premultiply(tl), 0, 0, 0, 0, 0, 0, 0.6, 0.6, 0.6, d.role === 'prp' ? '#5ab0ff' : e >= 4 ? '#ff4040' : '#ffe27a'); return; }
    if (d.role === 'pik') {
      if (e === 4) { const tl = this.put('tool', hand, 0, -0.12, 0, RT(W(Math.PI / 2)), 0, 0, 3.4, 1.0, 3.4, '#4a5438'); if (tl) this.put('sack', new THREE.Matrix4().makeTranslation(0, 0.52, 0).premultiply(tl), 0, 0, 0, 0, 0, 0, 0.75, 1.1, 0.75, '#7a2a1a'); return; }
      const pl = e === 3 ? 3.2 : 2.6, tl = P.aim ? this.put('tool', aimM(pl * 0.2), 0, 0, 0, 0, 0, 0, 1.1, pl, 1.1, e === 5 ? '#c3cfdb' : '#6e4b2a') : this.put('tool', hand, 0, -0.25, 0, RT(W(0.18)), 0, 0, 1.1, pl, 1.1, e === 5 ? '#c3cfdb' : '#6e4b2a');
      if (tl) { const hd = new THREE.Matrix4().makeTranslation(0, 0.5, 0).premultiply(tl); this.put('blade', hd, 0, 0, 0, 0, 0, Math.PI / 4, 0.35, 0.6, 1, e === 5 ? '#57e8ff' : '#c3cbd2'); }
      if (e === 1 || e === 2) shield(1.3);
      return;
    }
    if (d.role === 'inf' && e === 0) { const tl = this.put('tool', hand, 0, -0.05, 0, RT(W(1.0)), 0, 0, 2.2, 0.8, 2.2, '#6e4b2a'); if (tl) this.put('sack', new THREE.Matrix4().makeTranslation(0, 0.4, 0).premultiply(tl), 0, 0, 0, 0, 0, 0, 0.8, 0.9, 0.8, '#7a5232'); return; }
    if (d.role === 'inf' || d.role === 'hro') {
      if (e === 0 || e === 3 || e === 5) { const sl = e === 3 ? 1.6 : 1.8, tl = P.aim ? this.put('tool', aimM(sl * 0.18), 0, 0, 0, 0, 0, 0, 1.2, sl, 1.2, e === 5 ? '#c3cfdb' : '#6e4b2a') : this.put('tool', hand, 0, -0.1, 0, RT(W(1.1)), 0, 0, 1.2, sl, 1.2, e === 5 ? '#c3cfdb' : '#6e4b2a'); if (tl) { const hd = new THREE.Matrix4().makeTranslation(0, e === 3 ? 0.8 : 0.9, 0).premultiply(tl); this.put('blade', hd, 0, 0, 0, 0, 0, Math.PI / 4, 0.5, 0.9, 1, e === 5 ? '#57e8ff' : '#c3cbd2'); } }
      else if (e === 4) { if (P.aim) this.put('tool', aimM(0.12), 0, 0, 0, 0, 0, 0, 1.7, 1.15, 1.7, '#3c4430'); else this.put('tool', hand, 0, 0, 0, RT(W(1.4)), 0, 0, 1.7, 1.15, 1.7, '#3c4430'); }
      else { this.put('tool', hand, 0, 0, 0, RT(W(2.45)), 0, 0, 1.4, 0.74, 0.55, '#d8dde2'); if (!this.far) this.put('blade', hand, 0, 0, 0, RT(W(2.45)), 0, 0, 0.55, 0.3, 0.9, '#6a4a2a'); shield(0.92); }
    } else if (d.role === 'rng') {
      if (e === 1) {
        if (P.ltool != null && lH) { // the bow in the left hand, upright
          const lh = new THREE.Matrix4().makeTranslation(0, -0.165, 0).premultiply(lH), LT = P.ltool - (P.la + P.le);
          this.put('tool', lh, 0, 0, 0, LT - 0.2, 0, 0, 0.8, 0.72, 0.8, '#8a5e32'); this.put('tool', lh, 0, 0, 0, LT + Math.PI + 0.2, 0, 0, 0.8, 0.72, 0.8, '#8a5e32');
        } else this.put('tool', tb, -0.22, 0.0, 0.08, 0, 0, 0, 1, 1.6, 1, '#8a5e32');
      }
      else if (e === 0) this.put('sack', hand, 0, 0, 0, 0, 0, 0, 0.4, 0.4, 0.4, '#77736a');
      else { const gl = e === 2 ? 0.95 : 1.15, gc = e === 5 ? '#c3cfdb' : e === 2 ? '#5a3d22' : '#2a2a2a';
        if (P.aim) { const m = aimM(0.12); this.put('tool', m, 0, 0, 0, 0, 0, 0, 1.15, gl, 1.15, gc); if (e >= 2 && e <= 4 && !this.far) this.put('tool', m, 0, 0, 0, 0, 0, 0, 2.2, 0.32, 2.4, e === 2 ? '#7a5232' : '#5a3d22'); }
        else this.put('tool', hand, 0, 0, 0, RT(W(1.4)), 0, 0, 1.5, gl, 1.5, gc); }
    }
  },
  // a horse: barrel body with chest and haunches, a deep neck, a long head, jointed legs with hooves, mane and tail.
  // Walking it trots (diagonal pairs), the body rises and dips twice a stride and the head nods; standing it shifts,
  // swishes its tail and now and then lowers its head. this.rideB tells the rider how far the back moved.
  horse(base, ph, moving, col, e) {
    const id = this.curId || 0, t = R.time;
    const coats = ['#7a4a2a', '#8e5a30', '#4a3020', '#2e241e', '#b9b1a4', '#9a7a58'];
    const br = e === 2 && id % 3 === 0 ? '#c9c0b2' : coats[id % coats.length], dk = shade(br, -0.45), legC = id % 4 === 1 ? shade(br, -0.25) : shade(br, -0.12);
    const p = ph, s = moving ? Math.sin(p) : 0, bob = moving ? 0.022 * Math.cos(2 * p) : 0.004 * Math.sin(t * 1.6 + id), pitch = moving ? 0.035 * Math.sin(2 * p) : 0;
    const graze = moving ? 0 : Math.max(0, Math.sin(t * 0.13 + id * 1.7) * 1.6 - 0.8); // 0..0.8 when the head goes down
    this.rideB = bob;
    const b = new THREE.Matrix4(); { const tt = this.tmp; tt.e.set(pitch, 0, 0); tt.q.setFromEuler(tt.e); b.compose(tt.v.set(0, bob, 0), tt.q, tt.s.set(1, 1, 1)); b.premultiply(base); }
    // body: barrel, chest and haunches
    this.put('hbody', b, 0, 0.51, 0, 0, 0, 0, 0.74, 0.95, 0.84, br);
    this.put('hbody', b, 0, 0.53, 0.18, 0, 0, 0, 0.78, 1.02, 0.46, br);
    this.put('hbody', b, 0, 0.54, -0.19, 0, 0, 0, 0.84, 1.0, 0.48, shade(br, 0.04));
    // neck rising forward, head hanging from it
    const nk = this.put('hneck', b, 0, 0.57, 0.27, 0.62 + graze * 1.3 + (moving ? 0.07 * Math.sin(2 * p + 0.6) : 0.03 * Math.sin(t * 0.9 + id)), 0, 0, 0.7, 1.05, 1.3, br);
    if (nk) {
      const nm = nk.clone();
      this.put('vbody', nm, 0, 0.18, -0.055, 0, 0, 0, 0.022, 0.34, 0.05, dk); // mane
      const hd = this.put('hhead', nm.clone(), 0, 0.33, 0.07, 0.32 + graze * 0.3, 0, 0, 0.95, 1.0, 1.1, br);
      if (hd) { const hm = hd.clone(); for (const x of [-0.025, 0.025]) this.put('hleg', hm, x, 0.055, -0.1, -0.3, 0, x * 6, 0.45, 0.17, 0.45, br); }
    }
    // legs: upper leg, lower leg bending at the knee or hock, and a dark hoof
    const amp = moving ? 0.5 : 0, shift = moving ? 0 : 0.06 * Math.sin(t * 0.5 + id);
    for (const [x, z, o, front] of [[-0.075, 0.22, 0, 1], [0.075, 0.22, Math.PI, 1], [-0.075, -0.21, Math.PI, 0], [0.075, -0.21, 0, 0]]) {
      const q = p + o, sw = Math.sin(q) * amp + (x > 0 ? shift : -shift) * (front ? 1 : -1), lift = moving ? Math.max(0, -Math.cos(q)) : 0;
      const up = this.put('hleg', b, x, 0.47, z, sw, 0, 0, 1.25, 0.58, 1.35, front ? legC : shade(legC, 0.05)); if (!up) continue;
      const lo = this.put('hleg', up.clone(), 0, -0.19, 0, front ? 0.9 * lift : -0.75 * lift, 0, 0, 0.72, 0.62, 0.75, legC); if (!lo) continue;
      this.put('hleg', lo.clone(), 0, -0.205, 0.004, front ? -0.9 * lift - sw : 0.75 * lift - sw, 0, 0, 0.95, 0.1, 1.05, '#2a221c');
    }
    this.put('tool', b, 0, 0.58, -0.36, 2.55 + (moving ? 0.12 * s : 0.18 * Math.sin(t * 2.3 + id)), 0, moving ? 0 : 0.25 * Math.sin(t * 1.7 + id), 2.2, 0.62, 2.0, dk); // tail
    // saddle cloth in the team colour, saddle on top
    this.put('vbody', b, 0, 0.63, -0.02, 0, 0, 0, 0.21, 0.025, 0.3, e === 0 ? '#8b6b44' : col);
    this.put('vbody', b, 0, 0.65, -0.02, 0, 0, 0, 0.14, 0.035, 0.18, '#4a3018');
    if (e === 2) for (const x of [-0.1, 0.1]) this.put('vbody', b, x, 0.53, -0.01, 0, 0, x * 1.5, 0.01, 0.15, 0.34, shade(col, -0.1)); // caparison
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
    this.frameN = (this.frameN || 0) + 1; if (!this.lastU) { this.lastU = new Map(); this.fallen = []; }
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
      let mv = 0;
      if (e._px != null) { const dx = e.x - e._px, dy = e.y - e._py; mv = Math.sqrt(dx * dx + dy * dy); if (mv > 1e-3) e._hd = Math.atan2(dx, dy); }
      e._px = e.x; e._py = e.y;
      if (e.anim === 2 || e.anim === 3) { const tg = e.tgt != null ? G.m.get(e.tgt) : null; if (tg) { const [tx, ty] = entCenter(tg); e._hd = Math.atan2(tx - e.x, ty - e.y); } }
      const hd = e._hd == null ? (e.id * 1.3) % 6.28 : e._hd;
      e._sh = e._sh == null ? hd : e._sh + Math.atan2(Math.sin(hd - e._sh), Math.cos(hd - e._sh)) * Math.min(1, R.dt * 10);
      const horse = d.big && (d.role === 'cav' || (d.role === 'har' && d.e <= 3));
      const sc = d.big ? (horse ? 1.18 : 1) : d.hero ? 1.5 : 1.28;
      q.setFromAxisAngle(up, e._sh); v.set(e.x, d.naval ? -0.1 : R3.height(e.x, e.y), e.y); s.set(sc, sc, sc);
      base.compose(v, q, s);
      const moving = e.anim === 1;
      // the walking clock follows the ground actually covered, so feet don't slide; faster walkers take longer strides
      const dt0 = Math.max(R.dt || 0.016, 0.001), spd = mv / dt0;
      e._spd = e._spd == null ? spd : e._spd + (Math.min(spd, 6) - e._spd) * Math.min(1, dt0 * 6);
      const amp = clamp(0.3 + (e._spd / sc) * 0.16, 0.34, 0.62), cycle = (horse ? 2.2 : 4 * 0.405 * Math.sin(amp)) * sc;
      if (moving) e._wp = (e._wp || e.id) + Math.max(mv / cycle * Math.PI * 2, dt0 * 2.5);
      // blows: anim 2 starts at each blow, so the swing is timed from the last one and the next is expected one cooldown later
      if (e.anim === 2 && e._a2 !== 1) e._hitT = t;
      e._a2 = e.anim === 2 ? 1 : 0;
      const since = e._hitT != null ? t - e._hitT : 99, cdT = d.cd || 1.2;
      const st = this.st || (this.st = {}); st.wp = e._wp || 0; st.amp = amp; st.cu = !moving && e.anim !== 3 && since < cdT * 1.7 ? since / cdT : -1; st.die = 0; st.rb = 0;
      const ph = moving && horse ? e._wp : t * (d.role === 'cav' ? 9 : 8) + e.id * 1.7;
      this.hair = HAIR[e.id % 6]; this.skin = SKIN[(e.id * 7) % 5]; { const pl = G.players[e.o]; this.ppl = pl && pl.ppl != null ? pl.ppl : -1; }
      this.curId = e.id;
      if (d.big) {
        this.rideB = 0;
        const ride = this.vehicle(base, d, ci, ph, moving, e.anim === 2);
        if (ride) { st.rb = this.rideB || 0; const rb = new THREE.Matrix4().makeTranslation(0, ride === 'ride0' ? 0.05 : 0.0, ride === 'ride0' ? -0.25 : -0.04).premultiply(base); this.human(rb, d.role === 'cav' || d.role === 'har' ? Object.assign({}, d, { role: d.role === 'cav' ? 'inf' : 'rng' }) : d, ci, e.anim === 2 ? 2 : 0, ph, null, null, ride === 'ride', e.id, st); }
      } else {
        this.human(base, d, ci, e.anim, ph, e.act, e.anim !== 3 && e.carryA > 0.5 ? e.carry : null, false, e.id, st);
        // remember who stood where, so a fall can be shown when the unit dies
        if (!d.naval && !d.air) { let m = this.lastU.get(e.id); if (!m) { m = {}; this.lastU.set(e.id, m); } m.t = e.t; m.o = e.o; m.x = e.x; m.y = e.y; m.sh = e._sh; m.f = this.frameN; m.ci = ci; m.ppl = this.ppl; }
      }
    }
    this.syncFallen(base, q, v, s, up, HAIR, SKIN);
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
  // people who die topple over: the knees give, the body falls back or to the side, lies a while and sinks into the ground
  syncFallen(base, q, v, s, up, HAIR, SKIN) {
    const t = R.time, fn = this.frameN;
    if (this.lastU.size) for (const [id, m] of this.lastU) {
      if (m.f === fn) continue;
      this.lastU.delete(id);
      if (m.f !== fn - 1 || G.m.get(id)) continue; // only a unit that was on screen last frame and is gone now
      let hit = false; for (const p of FX.list) if (p.k === 'corpse' && p.t < 0.6 && p.o === m.o && Math.abs(p.x - m.x) < 0.35 && Math.abs(p.y - m.y) < 0.35) { hit = true; break; }
      if (hit && this.fallen.length < 40) this.fallen.push({ id, t: m.t, ci: m.ci, ppl: m.ppl, x: m.x, y: m.y, sh: m.sh, t0: t, side: (id % 3) - 1 });
    }
    const keep = [], m4 = new THREE.Matrix4(), e4 = new THREE.Euler(), q2 = new THREE.Quaternion();
    for (const f of this.fallen) {
      const age = t - f.t0; if (age > 6 || age < 0 || !G) continue; keep.push(f);
      const d = UT[f.t]; if (!d) continue;
      if (R.pid >= 0 && !R.visible(f.x, f.y)) continue;
      const k = clamp(age / 0.75, 0, 1), fall = k * k * (3 - 2 * k) * (k < 1 ? 1 : 1), bounce = age > 0.75 && age < 0.95 ? Math.sin((age - 0.75) / 0.2 * Math.PI) * 0.06 : 0;
      const sink = age > 4.6 ? (age - 4.6) / 1.4 * 0.16 : 0, sc = d.hero ? 1.5 : 1.28;
      // fall backwards (or a little to one side), turning about the feet
      e4.set(-(fall * 1.45 - bounce), f.sh, f.side * 0.35 * fall, 'YXZ'); q2.setFromEuler(e4);
      const fw = 0.42 * fall * sc; // the feet slip forward so the body comes to lie over the spot where it fell
      v.set(f.x + Math.sin(f.sh) * fw, R3.height(f.x, f.y) + 0.06 * fall * sc - sink, f.y + Math.cos(f.sh) * fw); s.set(sc, sc, sc); base.compose(v, q2, s);
      this.hair = HAIR[f.id % 6]; this.skin = SKIN[(f.id * 7) % 5]; this.ppl = f.ppl;
      const st = this.st; st.wp = 0; st.cu = -1; st.die = Math.max(0.01, k); st.rb = 0;
      this.human(base, d, f.ci, 0, 0, null, null, false, f.id, st);
    }
    this.fallen = keep;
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
    this.sun.position.set(tx - 12, 32, tz + 24); this.sun.target.position.set(tx, 0, tz); this.sun.target.updateMatrixWorld();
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
    try { this.syncSeason(); } catch (e) { }
    try { this.syncAnimals(); } catch (e) { }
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
