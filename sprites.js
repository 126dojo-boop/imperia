'use strict';
// ---- procedural sprites: units, buildings, resources (all original art) ----
// cache scale: lower on phones, whose browsers cap total canvas memory and then silently draw nothing
const SS = (typeof matchMedia !== 'undefined' && matchMedia('(pointer:coarse)').matches) ? 2 : 3;
const SPR = new Map();
let SPR_PX = 0;
const SPR_MAX = SS === 2 ? 14e6 : 40e6; // pixels kept in the cache before it is cleared
// older phone browsers lack roundRect
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) { r = Math.min(typeof r === 'number' ? r : (r && r[0]) || 0, Math.abs(w) / 2, Math.abs(h) / 2); this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath(); };
}
function sprite(key, w, h, ax, ay, fn) {
  let s = SPR.get(key);
  if (s) return s;
  if (SPR_PX > SPR_MAX) { for (const v of SPR.values()) { v.c.width = v.c.height = 0; } SPR.clear(); SPR_PX = 0; }
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * SS); c.height = Math.ceil(h * SS);
  SPR_PX += c.width * c.height;
  const x = c.getContext('2d');
  if (!x) { s = { c, w, h, ax, ay }; SPR.set(key, s); return s; }
  x.scale(SS, SS); x.translate(ax, ay);
  x.lineJoin = 'round'; x.lineCap = 'round';
  fn(x);
  s = { c, w, h, ax, ay };
  SPR.set(key, s);
  return s;
}
// fine material grain (generated once), multiplied over faces
let GRAIN = null, GRAINP = null;
function grainPat(c) {
  if (!GRAIN) {
    const g = document.createElement('canvas'); g.width = g.height = 96;
    const x = g.getContext('2d'), d = x.createImageData(96, 96), r = mulberry32(4242);
    const cell = []; for (let i = 0; i < 12 * 12; i++) cell.push(r());
    for (let y = 0; y < 96; y++) for (let xx = 0; xx < 96; xx++) {
      const cx = xx / 8, cy = y / 8, ix = Math.floor(cx), iy = Math.floor(cy), fx = cx - ix, fy = cy - iy;
      const v = (a, b) => cell[(b % 12) * 12 + (a % 12)];
      const n = (v(ix, iy) * (1 - fx) + v(ix + 1, iy) * fx) * (1 - fy) + (v(ix, iy + 1) * (1 - fx) + v(ix + 1, iy + 1) * fx) * fy;
      const val = 200 + n * 40 + r() * 25 - 12;
      const i = (y * 96 + xx) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = clamp(val, 0, 255); d.data[i + 3] = 255;
    }
    x.putImageData(d, 0, 0); GRAIN = g;
  }
  if (!GRAINP) GRAINP = c.createPattern(GRAIN, 'repeat'); // made once: a new pattern per fill keeps a copy of the tile each time
  return GRAINP;
}
function grain(c, pts, alpha) {
  c.save(); c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.closePath(); c.clip();
  c.globalCompositeOperation = 'multiply'; c.globalAlpha = alpha == null ? 0.55 : alpha; c.fillStyle = grainPat(c); c.fillRect(-200, -300, 400, 500);
  c.restore();
}
function hull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// cast shadow of a footprint diamond (half extents a,b) of height h, sun from the upper left
function castShadow(c, a, b, h, alpha) {
  const dx = h * 0.62, dy = h * 0.26;
  const base = [[-a, 0], [0, b], [a, 0], [0, -b]];
  const pts = hull(base.concat(base.map(p => [p[0] + dx, p[1] + dy])));
  const g = c.createLinearGradient(0, 0, dx, dy); g.addColorStop(0, `rgba(10,20,5,${alpha})`); g.addColorStop(1, `rgba(10,20,5,${alpha * 0.55})`);
  P(c, pts, g);
}
function shade(hex, f) { // f<0 darker, f>0 lighter
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  return '#' + ((1 << 24) + (Math.round(r) << 16) + (Math.round(g) << 8) + Math.round(b)).toString(16).slice(1);
}
function P(c, pts, fill, stroke, lw) {
  c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 1; c.stroke(); }
}
function L(c, x1, y1, x2, y2, col, w) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.strokeStyle = col; c.lineWidth = w || 1; c.stroke(); }
function E(c, x, y, rx, ry, fill, stroke, lw) { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 1; c.stroke(); } }
function C(c, x, y, r, fill, stroke, lw) { E(c, x, y, r, r, fill, stroke, lw); }

// ---------- resources ----------
function treeSprite(v, e) {
  const kind = v % 6;
  return sprite('tree' + kind, 84, 76, 30, 64, c => {
    c.save(); c.translate(14, 4); c.rotate(0.38); E(c, 0, 0, 22, 7, 'rgba(10,25,5,0.3)'); c.restore(); E(c, 1, 1, 9, 4, 'rgba(10,25,5,0.25)');
    if (kind < 3) { // broadleaf
      const base = ['#2f6b25', '#3b7a2a', '#2c5e2a'][kind];
      const rr = mulberry32(kind * 977 + 13);
      const tg = c.createLinearGradient(-3, 0, 3, 0); tg.addColorStop(0, '#7a5838'); tg.addColorStop(1, '#4a3220');
      c.fillStyle = tg; c.beginPath(); c.moveTo(-3, 1); c.lineTo(-2, -16); c.lineTo(2, -16); c.lineTo(3.2, 1); c.closePath(); c.fill();
      for (let i = 0; i < 4; i++) L(c, -1 + i * 0.8, -1, -1.2 + i * 0.7, -13, 'rgba(30,20,10,0.35)', 0.5);
      L(c, 0, -11, -6, -18, '#5a3d22', 2); L(c, 0, -13, 6, -20, '#5a3d22', 2);
      const blobs = [];
      for (let i = 0; i < 26; i++) { const a = rr() * Math.PI * 2, r = Math.sqrt(rr()) * 13; blobs.push([Math.cos(a) * r * 1.1, -31 + Math.sin(a) * r * 0.9 - (r < 6 ? 4 : 0), 4.5 + rr() * 4]); }
      blobs.sort((p, q) => p[1] - q[1]);
      for (const b of blobs) C(c, b[0], b[1] + 1.5, b[2] + 1, shade(base, -0.45));
      for (const b of blobs) { const g = c.createRadialGradient(b[0] - b[2] * 0.4, b[1] - b[2] * 0.5, 0.5, b[0], b[1], b[2]); const l = (b[0] + 14) / 28 - (b[1] + 31) / 30; g.addColorStop(0, shade(base, clamp(0.28 - l * 0.15, 0, 0.4))); g.addColorStop(1, shade(base, -0.2 - l * 0.1)); C(c, b[0], b[1], b[2], g); }
      for (let i = 0; i < 18; i++) { const x = (rr() - 0.6) * 22, y = -42 + rr() * 22; C(c, x, y, 0.9, 'rgba(220,255,160,0.35)'); }
    } else { // conifer
      const base = ['#1f4f2a', '#285c2f', '#1d4426'][kind - 3];
      c.fillStyle = '#4a3220'; c.fillRect(-2, -10, 4, 11);
      for (let i = 0; i < 5; i++) {
        const y = -6 - i * 9, w = 15 - i * 2.6;
        const zig = (x0, x1, yy, n) => { const pts = []; for (let k = 0; k <= n; k++) pts.push([x0 + (x1 - x0) * k / n, yy + (k % 2 ? -2 : 1)]); return pts; };
        P(c, [[0, y - 17]].concat(zig(-w, w, y, 8)), shade(base, -0.2), 'rgba(10,30,15,0.5)', 0.5);
        P(c, [[0, y - 17]].concat(zig(-w, 0, y, 4)), shade(base, 0.12));
        L(c, -w * 0.5, y - 4, -1, y - 13, 'rgba(200,255,200,0.18)', 0.8);
      }
      C(c, -3, -46, 1.5, 'rgba(255,255,255,0.15)');
    }
  });
}
// the same tree in another season, drawn over the green one with the season's strength: 'a' autumn leaves, 'w' bare branches and snow
function treeSeason(v, w) {
  const kind = v % 6, base = treeSprite(v);
  return sprite('tree' + kind + w, 84, 76, 30, 64, c => {
    c.drawImage(base.c, -30, -64, 84, 76);
    c.save(); c.beginPath(); c.rect(-40, -66, 84, 58); c.clip(); c.globalCompositeOperation = 'source-atop';
    if (w === 'a') {
      const rr = mulberry32(kind * 31 + 5);
      c.fillStyle = 'rgba(214,120,28,0.62)'; c.fillRect(-40, -66, 84, 58);
      for (let i = 0; i < 22; i++) C(c, (rr() - 0.5) * 28, -44 + rr() * 26, 1.6 + rr() * 2.2, rr() < 0.5 ? 'rgba(190,60,20,0.55)' : 'rgba(250,200,60,0.5)');
    } else {
      if (kind < 3) { c.fillStyle = 'rgba(120,96,74,0.55)'; c.fillRect(-40, -66, 84, 58); }
      const g = c.createLinearGradient(0, -60, 0, -14);
      g.addColorStop(0, 'rgba(250,252,255,0.95)'); g.addColorStop(0.45, 'rgba(240,246,255,0.7)'); g.addColorStop(1, 'rgba(235,242,255,0.05)');
      c.fillStyle = g; c.fillRect(-40, -66, 84, 58);
    }
    c.restore();
  });
}
// a berry bush under snow
function bushSnow() {
  const base = bushSprite();
  return sprite('berryw', 34, 26, 17, 18, c => {
    c.drawImage(base.c, -17, -18, 34, 26);
    c.save(); c.beginPath(); c.rect(-17, -18, 34, 17); c.clip(); c.globalCompositeOperation = 'source-atop';
    const g = c.createLinearGradient(0, -17, 0, -2); g.addColorStop(0, 'rgba(250,252,255,0.95)'); g.addColorStop(1, 'rgba(235,242,255,0.2)');
    c.fillStyle = g; c.fillRect(-17, -18, 34, 17); c.restore();
  });
}
function bushSprite() {
  return sprite('berry', 34, 26, 17, 18, c => {
    E(c, 3, 2, 13, 5, 'rgba(10,25,5,0.3)');
    for (const b of [[-6, -5, 7], [5, -6, 7], [0, -10, 7]]) C(c, b[0], b[1], b[2], '#2d6a2a');
    for (const b of [[-7, -6, 5], [4, -7, 5], [-1, -11, 5]]) C(c, b[0], b[1], b[2], '#3f8a35');
    for (const b of [[-7, -3], [-3, -9], [3, -4], [6, -9], [0, -13], [-9, -8], [8, -3]]) { C(c, b[0], b[1], 1.8, '#c4172b'); C(c, b[0] - 0.5, b[1] - 0.6, 0.6, '#ff8a8a'); }
  });
}
function rockSprite(kind, v) {
  const k = v % 3;
  return sprite(kind + k, 50, 36, 25, 22, c => {
    E(c, 4, 3, 20, 7, 'rgba(10,20,5,0.3)');
    const g = kind === 'gold', fe = kind === 'iron';
    const rocks = [[[-16, 0], [-12, -12], [-2, -16], [6, -10], [4, 2]], [[0, 2], [4, -12], [14, -14], [19, -4], [15, 4]], [[-6, 4], [-4, -6], [6, -6], [8, 5]]];
    rocks.forEach((r, i) => {
      if (k === 1 && i === 2) return;
      P(c, r, fe ? '#5a4a44' : g ? '#7b7468' : '#8e8a82', '#3a302c', 1);
      P(c, [r[0], r[1], r[2], [(r[0][0] + r[3][0]) / 2, (r[0][1] + r[3][1]) / 2 - 2]], fe ? '#7a6660' : g ? '#9d9585' : '#b3aea5');
    });
    if (g) for (const p of [[-8, -8], [-3, -12], [8, -8], [12, -10], [2, -2], [-12, -3], [15, -6]]) { P(c, [[p[0] - 2, p[1]], [p[0], p[1] - 2.5], [p[0] + 2.2, p[1]], [p[0], p[1] + 1.8]], '#f5c518', '#a77d00', 0.5); C(c, p[0] - 0.5, p[1] - 0.8, 0.7, '#fff6c0'); }
    else if (fe) for (const p of [[-9, -8], [-4, -12], [8, -9], [12, -6], [1, -3], [-12, -2]]) { P(c, [[p[0] - 2.4, p[1]], [p[0] - 0.4, p[1] - 2], [p[0] + 2.4, p[1] - 0.6], [p[0] + 0.6, p[1] + 1.6]], '#a9b3bd', '#4a525a', 0.5); L(c, p[0] - 1.5, p[1] + 1.5, p[0] + 2, p[1] + 2.5, 'rgba(170,80,40,0.8)', 1.1); }
    else for (const p of [[-9, -9], [10, -9], [0, -2]]) L(c, p[0], p[1], p[0] + 4, p[1] + 1.5, 'rgba(60,55,50,0.6)', 1);
  });
}

// ---------- units (v2: jointed figures, 4-frame walk, work and attack poses) ----------
const SKIN = '#e5b48c', SKIN_D = '#b98258', OUT = 'rgba(25,15,8,0.75)';
function seg(c, x1, y1, x2, y2, col, w) {
  c.lineCap = 'round';
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.strokeStyle = OUT; c.lineWidth = w + 1.1; c.stroke();
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.strokeStyle = col; c.lineWidth = w; c.stroke();
}
function polar(x, y, a, l) { return [x + Math.sin(a) * l, y + Math.cos(a) * l]; }
// leg: hip -> knee -> foot; a = thigh angle (0 = straight down, + forward), k = knee bend (>=0)
function limb(c, x1, y1, x2, y2, col, w) { // shaded limb: outline, base, light strip
  c.lineCap = 'round';
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.strokeStyle = OUT; c.lineWidth = w + 1.2; c.stroke();
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.strokeStyle = col; c.lineWidth = w; c.stroke();
  c.beginPath(); c.moveTo(x1 - w * 0.22, y1); c.lineTo(x2 - w * 0.22, y2); c.strokeStyle = 'rgba(255,255,255,0.16)'; c.lineWidth = w * 0.32; c.stroke();
}
function leg(c, hx, hy, a, k, pants, boot, bare) {
  const [kx, ky] = polar(hx, hy, a, 4.8), [fx, fy] = polar(kx, ky, a - k, 4.6);
  limb(c, hx, hy, kx, ky, pants, 3.4);
  limb(c, kx, ky, fx, fy, bare ? SKIN_D : shade(pants, -0.12), bare ? 2.6 : 3.0);
  // boot / sandal with a sole and a toe highlight
  c.beginPath(); c.ellipse(fx + 1.1, fy + 0.15, 2.5, 1.35, 0, 0, Math.PI * 2); c.fillStyle = boot; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.7; c.stroke();
  L(c, fx - 1, fy + 1.1, fx + 3.2, fy + 1.1, 'rgba(0,0,0,0.45)', 0.6); C(c, fx + 2.3, fy - 0.3, 0.5, 'rgba(255,255,255,0.3)');
  return [fx, fy];
}
// arm: shoulder -> elbow -> hand; angles from straight down, + forward
function armJ(c, sx, sy, a, e, sleeve, glove, bare) {
  const [ex, ey] = polar(sx, sy, a, 4.4), [hx, hy] = polar(ex, ey, a + e, 4.0);
  limb(c, sx, sy, ex, ey, sleeve, 3.0); limb(c, ex, ey, hx, hy, bare ? SKIN : shade(sleeve, -0.08), bare ? 2.3 : 2.6);
  const g = c.createRadialGradient(hx - 0.5, hy - 0.5, 0.2, hx, hy, 1.8); g.addColorStop(0, glove ? shade(glove, 0.2) : '#f6cfa8'); g.addColorStop(1, glove || SKIN_D);
  C(c, hx, hy, 1.6, g, OUT, 0.55);
  return [hx, hy];
}
// outfit details per worker epoch: drawn over the torso
function torsoJ(c, col, sash, belt, w, fit) {
  w = w || 10;
  const top = -19.2, bot = -8.4;
  const g = c.createLinearGradient(-w / 2, top, w / 2, bot);
  g.addColorStop(0, shade(col, 0.28)); g.addColorStop(0.5, col); g.addColorStop(1, shade(col, -0.32));
  c.beginPath(); c.moveTo(-w / 2 + 0.3, -17); c.quadraticCurveTo(-w / 2 - 0.2, top + 0.2, -w / 2 + 2.6, top); c.lineTo(w / 2 - 2.6, top); c.quadraticCurveTo(w / 2 + 0.2, top + 0.2, w / 2 - 0.3, -17);
  c.lineTo(w / 2 - 0.4, bot); c.quadraticCurveTo(0, bot + 1.1, -w / 2 + 0.4, bot); c.closePath();
  c.fillStyle = g; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.8; c.stroke();
  // cloth folds and a rim light on the lit side
  L(c, -1.2, -16.5, -1.8, -10, 'rgba(0,0,0,0.14)', 0.8); L(c, 2.2, -15.5, 2.6, -10.5, 'rgba(0,0,0,0.1)', 0.6);
  L(c, -w / 2 + 0.9, -17, -w / 2 + 1.1, -10, 'rgba(255,255,255,0.18)', 0.8);
  if (fit) fit(c, w, top, bot);
  if (sash) { L(c, -w / 2 + 1, top + 0.8, w / 2 - 1, -10.6, shade(sash, -0.35), 2.6); L(c, -w / 2 + 1, top + 0.5, w / 2 - 1, -10.9, sash, 1.8); }
  if (belt) { L(c, -w / 2 + 0.5, -10, w / 2 - 0.5, -10, belt, 1.7); c.fillStyle = '#d8b24a'; c.fillRect(-0.9, -10.9, 1.8, 1.7); }
}
function headJ(c, gear, col, y) {
  y = y == null ? -23 : y;
  limb(c, 0, -19, 0.2, -20.4, SKIN_D, 2.6);
  const g = c.createRadialGradient(-1.2, y - 1.4, 0.6, 0, y, 4.6);
  g.addColorStop(0, '#f8d4ae'); g.addColorStop(0.7, SKIN); g.addColorStop(1, SKIN_D);
  C(c, 0, y, 4.3, g, OUT, 0.7);
  E(c, -2.9, y + 0.2, 0.9, 1.3, SKIN_D); // ear
  C(c, 2.3, y - 0.5, 0.65, '#2a1a10'); C(c, 2.5, y - 0.7, 0.2, '#fff'); // eye
  L(c, 1.6, y - 1.7, 3.1, y - 1.8, 'rgba(60,35,20,0.8)', 0.6); // brow
  P(c, [[3.9, y - 0.2], [4.9, y + 0.9], [3.8, y + 1.2]], SKIN_D); // nose
  L(c, 2.4, y + 2.2, 3.5, y + 2.0, '#9a5a40', 0.6); // mouth
  c.beginPath(); c.arc(0, y, 4.3, 0.2, 1.4); c.strokeStyle = 'rgba(120,60,30,0.25)'; c.lineWidth = 1; c.stroke(); // jaw shade
  head(c, y, gear, col);
}
function head(c, y, gear, col) {
  c.save(); c.translate(0, y); c.scale(1.15, 1.15); c.translate(0, -y);
  switch (gear) {
    case 'hair': P(c, [[-3.9, y - 0.2], [-3.3, y - 3.4], [0, y - 4.7], [3.4, y - 3.4], [3.6, y - 1.6], [1, y - 2.6], [-1.6, y - 1.6]], '#3b2614', OUT, 0.5); L(c, -1.5, y - 3.8, 1.8, y - 4.1, 'rgba(255,255,255,0.18)', 0.6); break;
    case 'wild': P(c, [[-4.2, y + 0.8], [-4, y - 3], [-1.6, y - 5], [1.6, y - 5.1], [4, y - 3.3], [3.8, y - 1.8], [1.4, y - 2.8], [-1.2, y - 2], [-2.6, y + 1.2]], '#4a2e16', OUT, 0.5); L(c, -3, y - 4, -4.6, y - 2.4, '#4a2e16', 0.9); break;
    case 'band': P(c, [[-3.9, y - 0.2], [-3.3, y - 3.4], [0, y - 4.7], [3.4, y - 3.4], [3.6, y - 1.6], [1, y - 2.6], [-1.6, y - 1.6]], '#2e1d0e', OUT, 0.5); L(c, -4, y - 2.2, 3.9, y - 2.6, col, 1.2); L(c, -4, y - 2.2, -5.6, y - 0.4, col, 0.9); break;
    case 'hood': c.beginPath(); c.moveTo(-4.6, y + 2.4); c.quadraticCurveTo(-5.2, y - 5.6, 0.5, y - 5.6); c.quadraticCurveTo(4.6, y - 5.2, 4.2, y - 1.6); c.lineTo(2.2, y - 2.6); c.quadraticCurveTo(-1.6, y - 2.2, -2.4, y + 2.6); c.closePath(); c.fillStyle = '#7a5a36'; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.5; c.stroke(); L(c, -3.6, y - 3.6, 0, y - 4.8, 'rgba(255,255,255,0.15)', 0.7); break;
    case 'fur': c.beginPath(); c.ellipse(0, y - 2.5, 4.5, 2.8, 0, Math.PI, 0); c.fillStyle = '#8b6b44'; c.fill(); for (let i = -3; i <= 3; i += 1.5) L(c, i, y - 2.2, i + 0.6, y - 0.6, '#6a4e2e', 0.7); break;
    case 'bronze': P(c, [[-4.3, y + 0.2], [-3.9, y - 3.8], [0, y - 5.4], [3.9, y - 3.8], [4.3, y + 0.2], [3, y - 1.2], [-3, y - 1.2]], '#d1a443', '#6e4f12', 0.6); L(c, -2, y - 4.4, 2, y - 4.6, '#f3d47a', 0.7); P(c, [[-0.6, y - 5.4], [1, y - 5.4], [-1, y - 9.5], [-3.2, y - 8.5]], col, OUT, 0.4); break;
    case 'steel': P(c, [[-4.3, y + 0.8], [-4.1, y - 3.8], [0, y - 5.5], [4.1, y - 3.8], [4.3, y + 0.8], [3.2, y - 0.6], [-3.2, y - 0.6]], '#a8b1ba', '#3d444b', 0.6); L(c, 2.5, y - 3.2, 2.5, y + 1.2, '#3d444b', 1.1); L(c, -2, y - 4.5, 1, y - 4.8, '#e6edf3', 0.7); break;
    case 'tricorn': P(c, [[-5.6, y - 2], [-1, y - 6.4], [5.6, y - 2.2], [0, y - 3.4]], '#23201c', OUT, 0.4); L(c, -5, y - 2.2, 5, y - 2.3, col, 1); break;
    case 'helmet': c.beginPath(); c.ellipse(0, y - 1.3, 4.7, 3.9, 0, Math.PI * 1.02, Math.PI * 1.98); c.fillStyle = '#56633e'; c.fill(); c.strokeStyle = '#2a3220'; c.lineWidth = 0.6; c.stroke(); L(c, -4.7, y - 0.7, 4.8, y - 0.7, '#2a3220', 1.1); L(c, -1.5, y - 4.2, 1.5, y - 4.4, '#7f8f5c', 0.7); break;
    case 'visor': C(c, 0, y - 0.4, 4.5, '#eef3f8', '#6a7784', 0.6); P(c, [[-0.5, y - 1.8], [4.4, y - 2.1], [4.2, y + 1], [-0.4, y + 0.9]], '#36d3ee', '#1b7f93', 0.4); L(c, 0.6, y - 1.4, 3, y - 1.5, '#d9fbff', 0.6); L(c, -4, y - 2, -2, y - 4, col, 1); break;
    case 'cap': c.beginPath(); c.ellipse(0, y - 2.4, 4.3, 2.6, 0, Math.PI, 0); c.fillStyle = '#4a3a2a'; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.5; c.stroke(); P(c, [[-5.2, y - 2.2], [5.4, y - 2.4], [4.6, y - 1.4], [-4.6, y - 1.3]], '#3a2c1e'); L(c, -4, y - 2.8, 4, y - 3, col, 0.9); break;
    case 'hard': c.beginPath(); c.ellipse(0, y - 1.8, 4.4, 3.4, 0, Math.PI, 0); c.fillStyle = '#f0c020'; c.fill(); c.strokeStyle = '#8a6a00'; c.lineWidth = 0.6; c.stroke(); L(c, -5, y - 1.7, 5.4, y - 1.6, '#c99a10', 1.1); L(c, -1.5, y - 4.6, 1.8, y - 4.6, '#fff1a0', 0.7); break;
  }
  c.restore();
}
// pose tables
const WALK = [ // thigh front/back, knee front/back, arm front/back, bob
  { lf: 0.5, kf: 0.1, lb: -0.45, kb: 0.55, af: -0.45, ab: 0.45, bob: 0 },
  { lf: 0.15, kf: 0.45, lb: -0.1, kb: 0.2, af: -0.1, ab: 0.1, bob: -0.7 },
  { lf: -0.45, kf: 0.55, lb: 0.5, kb: 0.1, af: 0.45, ab: -0.45, bob: 0 },
  { lf: -0.1, kf: 0.2, lb: 0.15, kb: 0.45, af: 0.1, ab: -0.1, bob: -0.7 },
];
const STAND = { lf: 0.12, kf: 0.05, lb: -0.12, kb: 0.05, af: 0.15, ab: -0.15, bob: 0 };
// pose name -> { frame } ; returns animation info
function figure(c, o) {
  // o: pose {lf,kf,lb,kb,bob,lean}, body colors, armsFn(c) draws arms + tools after torso
  const p = o.pose || STAND;
  c.save(); c.translate(4, 0.9); c.rotate(0.3); E(c, 0, 0, 10.5, 3.1, 'rgba(0,0,0,0.3)'); E(c, -2, 0, 5, 1.8, 'rgba(0,0,0,0.15)'); c.restore();
  c.save(); c.translate(0, p.bob || 0);
  if (p.lean) { c.translate(0, -9); c.rotate(p.lean); c.translate(0, 9); }
  if (o.back) o.back(c);
  leg(c, -0.8, -9, p.lb, p.kb, shade(o.pants, -0.15), o.boot, o.bareLegs);
  if (o.backArm) o.backArm(c);
  leg(c, 1.0, -9, p.lf, p.kf, o.pants, o.boot, o.bareLegs);
  torsoJ(c, o.body, o.sash, o.belt, o.tw, o.fit);
  headJ(c, o.gear, o.col);
  if (o.front) o.front(c);
  c.restore();
}

// ---------- workers ----------
const WORK_ACTS = ['', 'food', 'wood', 'stone', 'gold', 'farm', 'build', 'iron'];
function workerTool(c, act, e, f, slv, bare) {
  // f = work frame 0..3 ; draws both arms and the tool
  slv = slv || '#8b6a43';
  const swing = { wood: [-2.7, -2.0, -0.1, 0.45], stone: [-2.6, -1.9, 0.1, 0.5], gold: [-2.6, -1.9, 0.1, 0.5], iron: [-2.6, -1.9, 0.1, 0.5], farm: [-1.6, -1.1, 0.5, 0.8], build: [-2.2, -1.6, 0.2, 0.0] }[act];
  if (swing) {
    const a = swing[f];
    // both hands on the handle
    const [hx, hy] = armJ(c, 0.8, -17.6, a, 0.25, slv, null, bare);
    armJ(c, -0.6, -17.6, a + 0.15, 0.35, shade(slv, -0.1), null, bare);
    const len = act === 'build' ? 7 : act === 'farm' ? 12.5 : 11.5;
    const [tx, ty] = polar(hx, hy, a + 0.25, len);
    seg(c, hx - Math.sin(a) * 1.5, hy - Math.cos(a) * 1.5, tx, ty, '#7a5432', 1.4);
    const n = a + 0.25 + Math.PI / 2;
    if (act === 'wood') { // axe head
      const b1 = polar(tx, ty, n, 2.4), b2 = polar(tx, ty, n, -1), b3 = polar(tx, ty, a + 0.25, -3);
      P(c, [b2, b1, [b1[0] + Math.sin(a) * -3, b1[1] + Math.cos(a) * -3], b3], e < 1 ? '#8d8a82' : '#c7ced5', OUT, 0.5);
    } else if (act === 'stone' || act === 'gold' || act === 'iron') { // pick
      const p1 = polar(tx, ty, n, 4), p2 = polar(tx, ty, n, -4);
      c.beginPath(); c.moveTo(p1[0], p1[1]); c.quadraticCurveTo(tx + Math.sin(a) * 1.5, ty + Math.cos(a) * 1.5, p2[0], p2[1]); c.strokeStyle = OUT; c.lineWidth = 2.2; c.stroke(); c.strokeStyle = e < 1 ? '#8d8a82' : '#b9c1c8'; c.lineWidth = 1.4; c.stroke();
    } else if (act === 'farm') { // hoe
      const h1 = polar(tx, ty, n, 3);
      seg(c, tx, ty, h1[0], h1[1], '#9aa1a7', 1.6);
    } else { // hammer
      const h1 = polar(tx, ty, n, 2), h2 = polar(tx, ty, n, -2);
      seg(c, h1[0], h1[1], h2[0], h2[1], '#8b9096', 2.6);
    }
    return;
  }
  // foraging: one hand reaching to the bush, basket on the hip
  const r = [0.9, 1.3, 1.1, 0.7][f];
  E(c, -3.5, -10.5, 3.4, 2.4, '#a2783e', OUT, 0.5); L(c, -6.4, -11.5, -0.8, -11.5, '#7a5530', 0.8);
  C(c, -4.6, -12.4, 0.9, '#c4172b'); C(c, -2.8, -12.6, 0.9, '#c4172b');
  armJ(c, 0.8, -17.6, r, 0.5, slv, null, bare);
  armJ(c, -0.6, -17.6, -0.3, 0.9, shade(slv, -0.1), null, bare);
}
function workerGear(e) { return ['wild', 'band', 'hood', 'cap', 'hard', 'visor'][e]; }
// worker clothing per epoch; the team colour is always the main colour of the clothes
function workerOutfit(e, col) {
  const dark = shade(col, -0.25);
  switch (e) {
    case 0: return { body: shade(col, -0.12), pants: '#7a5a3a', boot: '#5a3d22', belt: '#8a6a3a', bareLegs: true, bareArms: true,
      fit: (c, w, t) => { c.beginPath(); c.moveTo(-w / 2 - 0.6, t + 4.5); for (let i = 0; i <= 6; i++) { const x = -w / 2 - 0.6 + (w + 1.2) * i / 6; c.lineTo(x, t + 4.5 + (i % 2 ? 1.6 : 0)); } c.lineTo(w / 2 + 0.4, t + 0.5); c.quadraticCurveTo(0, t - 1.8, -w / 2 - 0.4, t + 0.5); c.closePath(); c.fillStyle = '#8b6a44'; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.5; c.stroke(); for (let i = -3; i <= 3; i += 1.5) L(c, i, t + 0.5, i + 0.4, t + 3.8, 'rgba(60,40,20,0.5)', 0.6); } };
    case 1: return { body: '#eadfc4', pants: '#d8cbb0', boot: '#8a5a30', belt: col, bareLegs: true, bareArms: true,
      fit: (c, w, t, b) => { L(c, -w / 2 + 0.5, b - 0.6, w / 2 - 0.5, b - 0.6, col, 1.6); P(c, [[-w / 2 + 0.6, t + 0.4], [-w / 2 + 3.4, t + 0.4], [w / 2 - 0.6, b - 1.5], [w / 2 - 2.6, b - 1.5]], shade(col, 0.05), OUT, 0.4); } };
    case 2: return { body: col, pants: '#5a4632', boot: '#3a2616', belt: '#3a2a1a',
      fit: (c, w, t, b) => { P(c, [[-w / 2 + 1.6, t + 4], [w / 2 - 1.6, t + 4], [w / 2 - 1, b + 2.2], [-w / 2 + 1, b + 2.2]], '#8a6a44', OUT, 0.5); L(c, -w / 2 + 1.6, t + 4, -w / 2 + 2.6, t + 0.6, '#5a4228', 0.8); L(c, w / 2 - 1.6, t + 4, w / 2 - 2.6, t + 0.6, '#5a4228', 0.8); } };
    case 3: return { body: '#efe8d8', pants: '#4a3c2c', boot: '#2a1d12', belt: '#2a1d12',
      fit: (c, w, t, b) => { P(c, [[-w / 2 + 0.3, t + 1], [-0.6, t + 3.5], [-0.6, b], [-w / 2 + 0.5, b]], col, OUT, 0.5); P(c, [[w / 2 - 0.3, t + 1], [0.6, t + 3.5], [0.6, b], [w / 2 - 0.5, b]], dark, OUT, 0.5); for (let k = 0; k < 3; k++) C(c, 1.3, t + 5 + k * 2.4, 0.45, '#d8b24a'); } };
    case 4: return { body: col, pants: '#34548a', boot: '#2a2420', belt: null,
      fit: (c, w, t, b) => { P(c, [[-w / 2 + 1.8, t + 5], [w / 2 - 1.8, t + 5], [w / 2 - 0.8, b + 0.5], [-w / 2 + 0.8, b + 0.5]], '#3a5e96', OUT, 0.5); L(c, -w / 2 + 2, t + 5, -w / 2 + 2.4, t + 0.3, '#3a5e96', 1.2); L(c, w / 2 - 2, t + 5, w / 2 - 2.4, t + 0.3, '#2e4c7a', 1.2); C(c, -w / 2 + 2.1, t + 5, 0.5, '#d8d8d8'); C(c, w / 2 - 2.1, t + 5, 0.5, '#d8d8d8'); P(c, [[-1.6, t + 7], [1.6, t + 7], [1.6, t + 9.2], [-1.6, t + 9.2]], '#2e4c7a'); } };
    default: return { body: '#e6edf4', pants: '#c8d2dc', boot: '#8a96a2', belt: '#8a96a2',
      fit: (c, w, t, b) => { P(c, [[-w / 2 + 0.4, t + 1], [-w / 2 + 3, t + 1], [-w / 2 + 3, b], [-w / 2 + 0.6, b]], col, OUT, 0.4); L(c, 1, t + 1.5, 1, b - 0.5, '#57e8ff', 0.8); C(c, 2.6, t + 4, 0.8, '#57e8ff'); } };
  }
}
function drawWorker(c, e, ci, pose, f, act) {
  const col = COLORS[ci].c, o = workerOutfit(e, col);
  const base = { body: o.body, pants: o.pants, boot: o.boot, sash: null, belt: o.belt, gear: workerGear(e), col, fit: o.fit, bareLegs: o.bareLegs, tw: 10 };
  const slv = shade(o.body, -0.06);
  if (pose === 'work') {
    const lean = act === 'food' ? 0.32 : act === 'farm' ? 0.15 : act === 'build' ? 0.12 : 0;
    figure(c, Object.assign(base, { pose: { lf: 0.3, kf: 0.25 + lean, lb: -0.25, kb: 0.2 + lean, bob: lean * 2, lean }, front: c => workerTool(c, act, e, f, slv, o.bareArms) }));
    return;
  }
  const p = (pose === 'walk' && WALK[f]) || STAND;
  figure(c, Object.assign(base, {
    pose: p,
    backArm: c => armJ(c, -0.6, -17.6, p.ab, 0.3, shade(o.body, -0.22), null, o.bareArms),
    front: c => {
      const [hx, hy] = armJ(c, 0.8, -17.6, p.af, 0.35, slv, null, o.bareArms);
      if (pose === 'idle') { // tool resting on the shoulder
        seg(c, hx, hy, hx - 5, hy - 11, '#7a5432', 1.6);
        P(c, [[hx - 5.6, hy - 11.6], [hx - 1.8, hy - 14], [hx - 2.8, hy - 9.6]], e < 1 ? '#8d8a82' : '#c7ced5', OUT, 0.5);
      }
    },
  }));
}

// ---------- soldiers ----------
const SOLDIER = {
  spy: [null, null, { body: '#2c2a30', gear: 'hood', pants: '#232126' }, { body: '#2c2a30', gear: 'hood', pants: '#232126' }, { body: '#26262c', gear: 'hood', pants: '#1c1c20' }, { body: '#20232a', gear: 'hood', pants: '#181a1e' }],
  prp: [{ body: '#4a3a6a', gear: 'hood', pants: '#3a2a5a' }, { body: '#4a3a6a', gear: 'hood', pants: '#3a2a5a' }, { body: '#3a2a5a', gear: 'hood', pants: '#2a1a4a' }, { body: '#2a2a4a', gear: 'hood', pants: '#1a1a3a' }, { body: '#3a4a6a', gear: 'cap', pants: '#2a3a5a' }, { body: '#dfe6ee', gear: 'visor', pants: '#9aa7b4' }],
  prs: [{ body: '#d8c8a0', gear: 'hood', pants: '#a89870' }, { body: '#f2ead8', gear: 'band', pants: '#d8ccb0' }, { body: '#5a4a3a', gear: 'hood', pants: '#4a3a2a' }, { body: '#2a2a30', gear: 'hair', pants: '#2a2a30' }, { body: '#f4f6f8', gear: 'cap', pants: '#dfe4ea' }, { body: '#e8f4ff', gear: 'visor', pants: '#c8d8e8' }],
  hro: [{ body: '#8b6b44', gear: 'fur', pants: '#6a4e2e' }, { body: null, gear: 'bronze', pants: '#6e3a20' }, { body: null, gear: 'steel', pants: '#4a5058' }, { body: null, gear: 'tricorn', pants: '#e8e2d0' }, { body: null, gear: 'helmet', pants: '#3c4430' }, { body: null, gear: 'visor', pants: '#8a96a4' }],
  inf: [{ body: '#8b6b44', gear: 'fur', pants: '#6a4e2e' }, { body: '#b5482d', gear: 'bronze', pants: '#6e3a20' }, { body: '#6e7780', gear: 'steel', pants: '#4a5058' }, { body: null, gear: 'tricorn', pants: '#e8e2d0' }, { body: '#5a6644', gear: 'helmet', pants: '#4a5438' }, { body: '#dfe6ee', gear: 'visor', pants: '#b8c4d0' }],
  pik: [{ body: '#7a5a34', gear: 'hair', pants: '#5a4026' }, { body: '#a83a26', gear: 'bronze', pants: '#d8c8a0' }, { body: '#7d6a4a', gear: 'bronze', pants: '#5a4a38' }, { body: '#3a3a48', gear: 'steel', pants: '#2a2a30' }, { body: '#4f5a3c', gear: 'helmet', pants: '#3e4630' }, { body: '#c8d6e4', gear: 'visor', pants: '#8a9aac' }],
  rng: [{ body: '#9a7a4e', gear: 'hair', pants: '#6a4e2e' }, { body: '#4f7d3a', gear: 'cap', pants: '#5a4632' }, { body: '#5d6b4f', gear: 'steel', pants: '#4a4a3c' }, { body: null, gear: 'tricorn', pants: '#e8e2d0' }, { body: '#5a6644', gear: 'helmet', pants: '#4a5438' }, { body: '#dfe6ee', gear: 'visor', pants: '#b8c4d0' }],
};
function weapon(c, role, e, hx, hy, atk, col) {
  const metal = '#c3cbd2';
  if (role === 'prp') { seg(c, hx, hy + 8, hx + 1, hy - 20, '#3a2a1a', 1.4); C(c, hx + 1, hy - 21, atk ? 3.6 : 2.6, atk ? '#b8f0ff' : '#5ab0ff'); return; }
  if (role === 'spy') { seg(c, hx, hy + 1, hx + 4, hy - 4, '#c3cbd2', 1.1); C(c, hx, hy + 1, 1.2, '#3a2a1a'); return; } // a short dagger
  if (role === 'prs') { // staff with a light, or a medical case later on
    if (e >= 4) { c.fillStyle = '#f4f6f8'; c.fillRect(hx - 3, hy - 1, 7, 6); c.fillStyle = '#d33'; c.fillRect(hx - 0.5, hy, 2, 4); c.fillRect(hx - 1.5, hy + 1, 4, 2); return; }
    seg(c, hx, hy + 8, hx + 1, hy - 18, '#6e4b2a', 1.3); C(c, hx + 1, hy - 19, atk ? 3.2 : 2.2, atk ? '#fff6a0' : '#ffd86a'); return;
  }
  if (role === 'hro') { weapon(c, 'inf', Math.max(1, Math.min(e, 2)), hx, hy, atk, col); return; }
  if (role === 'pik') { // long spears and pikes, then a rocket tube, then an ion lance
    if (e === 4) { seg(c, hx - 10, hy - 3, hx + 8, hy - 6, '#4a5438', 4); C(c, hx + 8.5, hy - 6, 2, '#222'); P(c, [[hx + 8, hy - 8], [hx + 12, hy - 6], [hx + 8, hy - 4]], '#8a2a1a'); if (atk) { C(c, hx + 11, hy - 6.5, 3, '#ffd35a'); C(c, hx - 12, hy - 2.5, 3, 'rgba(220,220,220,0.7)'); } return; }
    const a = atk ? 1.45 : 2.2, len = e === 3 ? 27 : 22, wood = e === 5 ? '#c3cfdb' : '#6e4b2a';
    const t = polar(hx, hy, a, len), b = polar(hx, hy, a, -7); seg(c, b[0], b[1], t[0], t[1], wood, 1.3);
    const tip = polar(t[0], t[1], a, 4.5); P(c, [polar(t[0], t[1], a + Math.PI / 2, 1.6), tip, polar(t[0], t[1], a - Math.PI / 2, 1.6)], e === 5 ? '#57e8ff' : '#b8c0c8', OUT, 0.4);
    if (e === 5) C(c, tip[0], tip[1], 3.5, 'rgba(87,232,255,0.3)');
    return;
  }
  if (role === 'inf') {
    if (e === 0) { const a = atk ? 0.9 : -2.2; const t = polar(hx, hy, a, 11); seg(c, hx, hy, t[0], t[1], '#6e4b2a', 2); C(c, t[0], t[1], 2.6, '#7a5232', OUT, 0.5); }
    else if (e <= 2) { const a = atk ? 1.2 : -2.5; const t = polar(hx, hy, a, 9); seg(c, hx, hy, t[0], t[1], metal, 1.6); L(c, hx, hy, t[0], t[1], '#ffffff', 0.4); const g = polar(hx, hy, a + Math.PI / 2, 2); seg(c, g[0], g[1], 2 * hx - g[0], 2 * hy - g[1], '#7a5a2a', 1.2); }
    else if (e === 3) { const a = atk ? 0.9 : -2.9; const t = polar(hx, hy, a, 16), b = polar(hx, hy, a, -6); seg(c, b[0], b[1], t[0], t[1], '#5a3d22', 1.3); const n = a + Math.PI / 2; P(c, [t, polar(t[0], t[1], n, 3.5), polar(t[0], t[1], a, -4)], metal, OUT, 0.4); P(c, [t, polar(t[0], t[1], a, 3)], null, metal, 1); }
    else if (e === 4) { seg(c, hx - 9, hy - 3, hx + 6, hy - 5, '#3c4430', 3.6); C(c, hx + 6.5, hy - 5, 1.8, '#222'); if (atk) { C(c, hx + 9, hy - 5.5, 2.8, '#ffd35a'); C(c, hx - 11, hy - 2.5, 2.4, 'rgba(220,220,220,0.7)'); } }
    else { const a = atk ? 1.0 : -2.8; const t = polar(hx, hy, a, 15), b = polar(hx, hy, a, -5); seg(c, b[0], b[1], t[0], t[1], '#c3cfdb', 1.4); E(c, t[0], t[1], 2.2, 3.2, atk ? '#ffffff' : '#57e8ff'); C(c, t[0], t[1], 4.5, 'rgba(87,232,255,0.25)'); }
  } else {
    if (e === 0) { const a = atk ? 2.6 : 0.3; const t = polar(hx, hy, a, 5); L(c, hx, hy, t[0], t[1], '#6b4a2b', 0.8); C(c, t[0], t[1], 1.4, '#77736a', OUT, 0.4); }
    else if (e === 1) { c.beginPath(); c.arc(hx - 0.5, hy, 8, -1.25, 1.25); c.strokeStyle = OUT; c.lineWidth = 2.2; c.stroke(); c.strokeStyle = '#8a5e32'; c.lineWidth = 1.4; c.stroke(); const pull = atk ? 0 : 3.5; L(c, hx - 0.5 + 8 * Math.cos(-1.25), hy + 8 * Math.sin(-1.25), hx - pull, hy, '#eee', 0.5); L(c, hx - pull, hy, hx - 0.5 + 8 * Math.cos(1.25), hy + 8 * Math.sin(1.25), '#eee', 0.5); if (!atk) L(c, hx - pull, hy, hx + 9, hy, '#7a5432', 0.9); }
    else if (e === 2) { seg(c, hx - 9, hy + 1, hx + 4, hy - 1, '#5a3d22', 2.2); seg(c, hx + 2, hy - 5, hx + 3, hy + 4, '#3a2a1a', 1.2); }
    else if (e === 3) { seg(c, hx - 10, hy + 2, hx + 9, hy - 2.5, '#4a3220', 1.6); L(c, hx + 2, hy - 1, hx + 9, hy - 2.5, '#666', 1.1); if (atk) { C(c, hx + 11, hy - 3, 2.6, '#ffe08a'); C(c, hx + 14, hy - 4, 3.4, 'rgba(230,230,230,0.65)'); } }
    else if (e === 4) { seg(c, hx - 7, hy + 1, hx + 7, hy - 1.5, '#1e1e1e', 2); seg(c, hx - 1, hy, hx - 1, hy + 3.5, '#1e1e1e', 1.3); if (atk) C(c, hx + 9, hy - 2, 2.2, '#ffd35a'); }
    else { seg(c, hx - 7, hy + 1, hx + 7, hy - 1.5, '#b8c4d0', 2.4); L(c, hx, hy - 0.4, hx + 7, hy - 1.5, '#38d7f0', 1); if (atk) { C(c, hx + 9, hy - 2, 2.8, '#9ff4ff'); C(c, hx + 9, hy - 2, 5, 'rgba(120,240,255,0.3)'); } }
  }
}
function shield(c, e, col, x, y) {
  if (e === 1) { const g = c.createRadialGradient(x - 1.5, y - 1.5, 0.5, x, y, 5.5); g.addColorStop(0, shade(col, 0.35)); g.addColorStop(1, shade(col, -0.2)); C(c, x, y, 5.4, g, OUT, 0.8); C(c, x, y, 3.6, null, '#e0b84a', 0.8); C(c, x, y, 1.3, '#e8c25a'); }
  else if (e === 2) { P(c, [[x - 4, y - 5.5], [x + 3.5, y - 5.5], [x + 3.5, y + 1.5], [x - 0.3, y + 6.5], [x - 4, y + 1.5]], col, OUT, 0.8); L(c, x - 0.3, y - 4.5, x - 0.3, y + 5, '#f2f2f2', 1.4); L(c, x - 3.2, y - 1.5, x + 2.8, y - 1.5, '#f2f2f2', 1.4); }
}
function drawSoldier(c, role, e, ci, pose, f) {
  const col = COLORS[ci].c, s = SOLDIER[role][e];
  const body = s.body || col;
  const atk = pose === 'atk';
  const p = pose === 'walk' ? (WALK[f] || STAND) : atk ? { lf: 0.4, kf: 0.2, lb: -0.35, kb: 0.3, af: 0, ab: 0, bob: 0 } : STAND;
  const armA = atk ? (f === 0 ? -1.2 : 0.9) : role === 'rng' ? 1.2 : p.af;
  figure(c, {
    pose: p, body, pants: s.pants, boot: '#231710', gear: s.gear, col,
    sash: e === 3 ? '#f2f2f2' : (e === 4 ? null : col), belt: e >= 4 ? '#2a2a20' : '#3a2a1a', tw: role === 'inf' && e === 2 ? 9.2 : 8.6,
    backArm: c => { const [hx, hy] = armJ(c, -0.4, -17, role === 'rng' ? 1.35 : (atk ? 0.4 : p.ab), role === 'rng' ? 0.1 : 0.4, shade(body, -0.22)); if ((role === 'inf' || role === 'pik') && (e === 1 || e === 2)) shield(c, e, col, hx - 1.5, hy - 1); },
    front: c => {
      const [hx, hy] = armJ(c, 0.6, -17, role === 'rng' ? (e === 1 ? 1.5 : 1.3) : armA, role === 'rng' ? 0.15 : 0.45, shade(body, -0.05));
      weapon(c, role, e, hx, hy, atk && f === 1, col);
    },
  });
}

// ---------- mounted & machines ----------
function horseJ(c, f, coat, cloth, moving) {
  // a horse in profile facing +x: jointed legs (knee in front, hock behind), a canter when moving
  const ph = moving ? f / 4 : 0, F = ph * TAU, dark = shade(coat, -0.32), bob = moving ? -Math.abs(Math.sin(F)) * 0.9 : 0;
  E(c, 0, 0.4, 13.5, 3.6, 'rgba(0,0,0,0.3)');
  const hoof = (Hp, a) => { const pts = [rotP([-0.9, -0.5], a, Hp[0], Hp[1]), rotP([0.9, -0.5], a, Hp[0], Hp[1]), rotP([1.3, 0.8], a, Hp[0], Hp[1]), rotP([-1.0, 0.8], a, Hp[0], Hp[1])]; P(c, pts, '#1c140c', OUT, 0.4); };
  const legF = (x, off, cc) => { // front: forearm, knee, cannon, fetlock, pastern
    const q = F + off, sw = moving ? 0.42 * Math.sin(q) : 0.04, fl = moving ? 1.25 * Math.max(0, Math.cos(q)) : 0;
    const top = [x, -9.6 + bob], k = polar(top[0], top[1], sw, 4.6), ft = polar(k[0], k[1], sw - fl, 3.9), hf = polar(ft[0], ft[1], sw - fl * 0.6 + 0.25, 1.4);
    limb2(c, top, k, 2.9, 1.9, cc, null); limb2(c, k, ft, 1.5, 1.25, shade(cc, -0.05), null); limb2(c, ft, hf, 1.3, 1.2, shade(cc, -0.1), null); hoof(hf, -(sw - fl * 0.6) * 0.6);
  };
  const legH = (x, off, cc) => { // hind: gaskin back to the hock, cannon down
    const q = F + off, sw = moving ? 0.38 * Math.sin(q) : 0.0, fl = moving ? 0.9 * Math.max(0, Math.cos(q)) : 0;
    const top = [x, -10.2 + bob], hk = polar(top[0], top[1], sw - 0.45 + fl * 0.5, 5.0), ft = polar(hk[0], hk[1], sw + 0.12 + fl * 0.4, 3.9), hf = polar(ft[0], ft[1], sw + 0.4, 1.3);
    limb2(c, [top[0] + 0.6, top[1] - 1.2], hk, 4.0, 1.8, cc, null); limb2(c, hk, ft, 1.5, 1.25, shade(cc, -0.05), null); limb2(c, ft, hf, 1.3, 1.2, shade(cc, -0.1), null); hoof(hf, -sw * 0.5);
  };
  // far legs first, darker
  legH(-6.2, 0.0, dark); legF(6.4, 1.3, dark);
  // tail, swinging with the gait
  const tw = moving ? Math.sin(F + 1) * 1.6 : 0.4;
  for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(-10.6, -15.2 + bob); c.quadraticCurveTo(-14.6 - i * 0.3, -13.5 + bob + i * 0.3, -14.2 - tw - i * 0.5, -6.8 + i * 0.4); c.strokeStyle = i ? shade(coat, -0.5 + i * 0.06) : OUT; c.lineWidth = i ? 1.3 - i * 0.18 : 2.4; c.stroke(); }
  // barrel, chest and rump as one body
  c.beginPath(); c.moveTo(-10.8, -14.6 + bob); c.quadraticCurveTo(-11.6, -9.2 + bob, -8.2, -8.6 + bob); c.quadraticCurveTo(-1, -6.9 + bob, 6.2, -8.4 + bob);
  c.quadraticCurveTo(10.6, -9.2 + bob, 10.8, -13.2 + bob); c.quadraticCurveTo(9.5, -16.6 + bob, 5.5, -16.9 + bob); c.quadraticCurveTo(-1, -16.2 + bob, -5, -17.2 + bob); c.quadraticCurveTo(-10, -17.6 + bob, -10.8, -14.6 + bob); c.closePath();
  const bg = c.createLinearGradient(0, -17.5 + bob, 0, -7 + bob); bg.addColorStop(0, shade(coat, 0.22)); bg.addColorStop(0.55, coat); bg.addColorStop(1, shade(coat, -0.3));
  c.fillStyle = bg; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.7; c.stroke();
  c.save(); c.clip(); c.globalCompositeOperation = 'multiply'; c.globalAlpha = 0.35; c.fillStyle = grainPat(c); c.fillRect(-12, -18 + bob, 24, 12); c.restore();
  c.beginPath(); c.moveTo(-9.6, -15.4 + bob); c.quadraticCurveTo(-6.5, -12 + bob, -7.8, -9.4 + bob); c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 0.6; c.stroke(); // haunch
  c.beginPath(); c.moveTo(7.6, -15.6 + bob); c.quadraticCurveTo(6.2, -12.2 + bob, 7.4, -9.2 + bob); c.stroke(); // shoulder
  C(c, -6.5, -15.2 + bob, 1.6, 'rgba(255,255,255,0.12)');
  if (cloth) { c.beginPath(); c.moveTo(-7.5, -16.6 + bob); c.lineTo(5.5, -16.6 + bob); c.quadraticCurveTo(6.8, -12, 5.8, -8.6 + bob); c.lineTo(-7.8, -8.6 + bob); c.quadraticCurveTo(-8.8, -12.5, -7.5, -16.6 + bob); c.closePath(); fillShape(c, cloth, 'C', [-9, -17 + bob, 7, -8.5 + bob], 0.55); L(c, -7.6, -10.0 + bob, 6.0, -10.0 + bob, '#e8c25a', 0.7); }
  else { P(c, [[-4.5, -17 + bob], [3, -17 + bob], [2.5, -13.5 + bob], [-4, -13.5 + bob]], '#5a3a1e', OUT, 0.45); L(c, -0.5, -14, -0.8, -10.5 + bob, '#3a2410', 0.5); }
  // neck and head
  const nk = [[5.6, -16.4 + bob], [8.4, -21.6 + bob], [11.0, -24.6 + bob], [13.3, -25.4 + bob], [14.6, -24.0 + bob], [18.6, -20.4 + bob], [18.4, -18.6 + bob], [16.8, -18.0 + bob], [14.0, -19.4 + bob], [12.6, -16.6 + bob], [10.4, -11.4 + bob]];
  c.beginPath(); c.moveTo(nk[0][0], nk[0][1]); for (let i = 1; i < nk.length; i++) c.lineTo(nk[i][0], nk[i][1]); c.closePath();
  const ng = c.createLinearGradient(8, -25 + bob, 14, -14 + bob); ng.addColorStop(0, shade(coat, 0.2)); ng.addColorStop(1, shade(coat, -0.25)); c.fillStyle = ng; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.6; c.stroke();
  P(c, [[12.4, -25.2 + bob], [12.8, -27.6 + bob], [13.9, -25.4 + bob]], shade(coat, -0.15), OUT, 0.4); // ear
  C(c, 14.4, -22.6 + bob, 0.55, '#120c08'); C(c, 14.55, -22.75 + bob, 0.15, '#fff'); C(c, 17.7, -19.6 + bob, 0.35, '#120c08'); // eye, nostril
  L(c, 14.2, -19.8 + bob, 16.2, -18.6 + bob, 'rgba(0,0,0,0.25)', 0.4); // jaw
  for (let i = 0; i < 6; i++) { const t = i / 5, x = 6.2 + t * 6.2, y = -16.8 - t * 8.2 + bob; L(c, x, y, x - 1.8 - (moving ? Math.sin(F + i) * 0.5 : 0), y + 2.2, shade(coat, -0.55), 1.0); } // mane
  L(c, 17.5, -19.0 + bob, 3.6, -18.6 + bob, '#2a1a0e', 0.35); // rein
  legH(-7.8, 0.6, coat); legF(8.2, 2.0, coat);
}
function riderJ(c, body, gear, col, front) {
  c.save(); c.translate(-0.5, -9.5);
  seg(c, 0.5, -9, 2.8, -4.5, shade(body, -0.3), 2.6); seg(c, 2.8, -4.5, 2.2, 0.5, '#2a1d12', 2.2);
  torsoJ(c, body, col, '#3a2a1a', 8); headJ(c, gear, col);
  if (front) front(c);
  c.restore();
}
function wheel(c, x, y, r, rot, col) {
  C(c, x, y, r, null, OUT, 2.4); C(c, x, y, r, null, col, 1.5);
  for (let i = 0; i < 6; i++) { const a = rot + i * Math.PI / 3; L(c, x, y, x + Math.cos(a) * r, y + Math.sin(a) * r, col, 0.8); }
  C(c, x, y, 1, col);
}
// a person on horseback (or standing in a chariot) drawn with the same body as the foot soldiers
// cl = whose clothes (role and epoch), wk / sk = weapon and shield; ph = phase of the cycle
function rider2(c, ci, cl, ce, wk, sk, pose, ph, hipY, stand) {
  const col = COLORS[ci].c, d = { role: cl, e: ce, key: cl + ce + 'r', wk, sk: sk || null };
  const o = outfit2(d, col, pplOf(ci), hsh('r' + cl + ce + ':' + ci)), mv = pose === 'walk', f = ph * TAU;
  const P = personPose(d, o, pose === 'atk' ? 'atk' : 'idle', pose === 'atk' ? ph : 0.25 + (mv ? Math.sin(f) * 0.1 : 0), null, col);
  if (stand) { P.legs = stanceLegs(0.25, 0.12); P.noShadow = true; P.lean = (P.lean || 0) * 0.6 + 0.06; }
  else { P.ride = true; P.hipY = hipY - (mv ? Math.abs(Math.sin(f)) * 1.0 : 0); P.legs = [[1.3, 1.9, 0.35], [1.2, 1.8, 0.3]]; P.lean = (P.lean || 0) * 0.5 + (mv ? 0.12 : 0.04); P.noShadow = true; P.flap = mv ? 0.7 : 0.2; }
  drawPerson(c, o, P, col);
}
function drawCav(c, e, ci, pose, f) {
  const col = COLORS[ci].c, atk = pose === 'atk', moving = pose === 'walk', ph = atk ? f / 2 : f / 4;
  const ride = (cl, ce, wk, sk) => { c.save(); c.translate(-0.5, 0); c.scale(0.95, 0.95); rider2(c, ci, cl, ce, wk, sk, pose, ph, -18.4); c.restore(); };
  if (e === 1) {
    E(c, 0, 0.5, 17, 4.5, 'rgba(0,0,0,0.3)');
    c.save(); c.translate(8, -0.5); horseJ(c, f, '#7a5232', null, moving); c.restore();
    seg(c, -2, -8.5, 6, -11, '#5a3d1a', 1.4);
    c.save(); c.translate(-8.5, -5.2); c.scale(0.92, 0.92); rider2(c, ci, 'inf', 1, 'spear', null, pose, ph, 0, true); c.restore();
    P(c, [[-14.5, -13], [-2.5, -13], [-1.5, -5], [-14.5, -5]], '#a87a3e', OUT, 0.7);
    P(c, [[-13.5, -13], [-6, -13], [-6, -9.5], [-13.5, -9.5]], col);
    wheel(c, -8.5, -4.2, 4.8, moving ? f * 0.5 : 0, '#3a2a12');
    return;
  }
  if (e === 2 || e === 3) {
    horseJ(c, f, e === 2 ? '#d9d3c7' : '#5b3a22', e === 2 ? col : null, moving);
    if (e === 2) ride('inf', 2, 'pike', 'kite'); else ride('inf', 3, 'musket', null);
    return;
  }
  if (e === 4) { // tank
    E(c, 0, 1.2, 20, 6.5, 'rgba(0,0,0,0.38)');
    P(c, [[-18, -3], [-10, 3.4], [13, 3.4], [19, -3], [11, -9.5], [-12, -9.5]], '#2e3426', OUT, 0.8);
    for (let i = 0; i < 7; i++) { const x = -13 + i * 4.3 + (moving ? (f % 2) * 2 : 0); C(c, x, -0.5, 2.1, '#3b4232', '#1a1e14', 0.6); }
    const hg = c.createLinearGradient(0, -15, 0, -9); hg.addColorStop(0, '#6b7856'); hg.addColorStop(1, '#46513a');
    P(c, [[-15, -9.5], [11, -9.5], [15.5, -14], [-10.5, -14.5]], hg, OUT, 0.7);
    for (let i = -8; i < 12; i += 4) L(c, i, -10, i + 3, -14, 'rgba(0,0,0,0.15)', 0.6);
    P(c, [[-7.5, -14.2], [6.5, -14.2], [8.5, -19.5], [-4.5, -21.5], [-9, -18.5]], '#56623f', OUT, 0.7);
    L(c, -6, -19, 5, -20, 'rgba(255,255,255,0.2)', 0.8);
    const rec = atk && f === 1 ? 2 : 0; seg(c, 6, -17.5, 22 - rec, -19.5, '#38402c', 2.6); C(c, 22.5 - rec, -19.6, 1.6, '#222');
    P(c, [[-6, -20.5], [-2, -20.5], [-2, -18.5], [-6, -18.5]], col);
    if (atk && f === 1) { C(c, 26, -20, 4.2, '#ffd35a'); C(c, 30, -21, 4.6, 'rgba(200,200,200,0.6)'); }
    return;
  }
  // mech walker
  E(c, 0, 0.5, 14, 4.5, 'rgba(0,0,0,0.32)');
  const g = moving ? [4, 1.5, -4, -1.5][f] : 0;
  seg(c, -5, -16, -7 + g, -8, '#7d8995', 3); seg(c, -7 + g, -8, -5 + g, 0, '#7d8995', 3);
  seg(c, 5, -16, 7 - g, -8, '#a9b5c1', 3); seg(c, 7 - g, -8, 5 - g, 0, '#a9b5c1', 3);
  const mg = c.createLinearGradient(-10, -30, 10, -16); mg.addColorStop(0, '#ffffff'); mg.addColorStop(1, '#b9c6d3');
  P(c, [[-10, -16], [10, -16], [12.5, -26], [-9, -30.5]], mg, OUT, 0.8);
  P(c, [[-2, -27.5], [9.5, -25.5], [9.5, -21], [-2, -22]], '#38d7f0', '#1b7f93', 0.5); L(c, 0, -26, 7, -24.8, '#d9fbff', 0.7);
  P(c, [[-9, -19.5], [9.5, -19.5], [9.5, -17], [-9, -17]], col);
  seg(c, 10, -21, 22, -22, '#b8c4d0', 2.6); C(c, 22.5, -22, 1.8, atk && f === 1 ? '#ffffff' : '#57e8ff'); if (atk && f === 1) C(c, 24, -22, 4.5, 'rgba(120,240,255,0.35)');
}
// mounted archers, carbineers, armoured cars and hover gunners
function drawHar(c, e, ci, pose, f) {
  const col = COLORS[ci].c, atk = pose === 'atk', moving = pose === 'walk', rot = moving ? f * 0.5 : 0, ph = atk ? f / 2 : f / 4;
  if (e <= 3) {
    horseJ(c, f, e === 1 ? '#8a6038' : e === 2 ? '#5b3a22' : '#2e2016', e === 3 ? null : col, moving);
    c.save(); c.translate(-0.5, 0); c.scale(0.95, 0.95); rider2(c, ci, 'rng', e, ['', 'bow', 'xbow', 'musket'][e], null, pose, ph, -18.4); c.restore();
    return;
  }
  if (e === 4) { // armoured car with a turret
    E(c, 0, 1.2, 18, 5.5, 'rgba(0,0,0,0.34)');
    P(c, [[-16, -4], [14, -4], [17, -10], [12, -15], [-14, -15], [-17, -9]], '#5d6a48', OUT, 0.8);
    for (const x of [-10, 9]) { C(c, x, -3, 3.6, '#1e1e1e', OUT, 0.6); C(c, x, -3, 1.4, '#555'); }
    P(c, [[-6, -15], [6, -15], [7, -20], [-5, -21]], '#6b7856', OUT, 0.7);
    seg(c, 5, -18, 18 - (atk && f === 1 ? 2 : 0), -19, '#2e3426', 1.8);
    P(c, [[-14, -12], [-9, -12], [-9, -9.5], [-14, -9.5]], col);
    if (atk && f === 1) C(c, 20, -19, 3, '#ffd35a');
    return;
  }
  E(c, 0, -4, 13, 3.4, 'rgba(56,215,240,0.4)');
  P(c, [[-12, -8], [10, -8], [13, -13], [-10, -15]], '#e4ecf4', OUT, 0.8);
  c.save(); c.translate(0, -11); torsoJ(c, '#dfe6ee', col, '#8a9aac', 7); headJ(c, 'visor', col); c.restore();
  seg(c, 2, -22, 16, -24, '#b8c4d0', 1.8); C(c, 16.5, -24, 1.4, atk && f === 1 ? '#fff' : '#57e8ff');
  P(c, [[-11, -11], [-6, -11], [-6, -9], [-11, -9]], col);
}
// anti-aircraft guns: barrels pointing at the sky
function drawAA(c, e, ci, pose, f) {
  const col = COLORS[ci].c, atk = pose === 'atk', moving = pose === 'walk', rot = moving ? f * 0.5 : 0;
  E(c, 0, 1.2, 17, 5, 'rgba(0,0,0,0.34)');
  if (e === 4) {
    P(c, [[-15, -4], [13, -4], [15, -10], [-13, -10]], '#4d5640', OUT, 0.8);
    for (const x of [-10, -3, 4, 10]) { C(c, x, -3, 2.6, '#1e1e1e', OUT, 0.5); }
    E(c, 0, -12, 7, 3.5, '#5c6650', OUT, 0.7);
    for (const dx of [-2, 2]) seg(c, dx, -13, dx + 9, -31, '#2e3426', 1.8);
    P(c, [[-13, -9], [-8, -9], [-8, -6.5], [-13, -6.5]], col);
    if (atk && f === 1) { C(c, 0, -33, 3.2, '#ffd35a'); C(c, 12, -33, 3.2, '#ffd35a'); }
  } else {
    E(c, 0, -5, 14, 3.6, 'rgba(56,215,240,0.35)');
    P(c, [[-13, -7], [11, -7], [14, -12], [-11, -13]], '#e4ecf4', OUT, 0.8);
    c.save(); c.translate(1, -18); c.rotate(-0.5); E(c, 0, 0, 8, 3.5, '#c9d4df', OUT, 0.7); C(c, 0, 0, 2.2, atk && f === 1 ? '#fff' : '#57e8ff'); c.restore();
    seg(c, 0, -12, 1, -17, '#9aa7b4', 2);
    P(c, [[-11, -10], [-6, -10], [-6, -8], [-11, -8]], col);
    if (atk && f === 1) C(c, 6, -26, 5, 'rgba(120,240,255,0.4)');
  }
}
function drawSiege(c, e, ci, pose, f) {
  const col = COLORS[ci].c, atk = pose === 'atk', moving = pose === 'walk';
  E(c, 0, 1.2, 18, 5.5, 'rgba(0,0,0,0.34)');
  const rot = moving ? f * 0.5 : 0;
  if (e === 2) {
    P(c, [[-14.5, -6], [12.5, -6], [14.5, -10.5], [-12.5, -10.5]], '#93693c', OUT, 0.8);
    for (let x = -10; x < 12; x += 5) L(c, x, -6.4, x + 2, -10.2, 'rgba(60,40,20,0.35)', 0.7);
    wheel(c, -9, -3.5, 4.2, rot, '#4a3218'); wheel(c, 8.5, -3.5, 4.2, rot, '#4a3218');
    seg(c, -2, -10, 2, -21, '#6e4b2a', 2.2); seg(c, 4, -10, 2, -21, '#6e4b2a', 2.2);
    const a = atk && f === 1 ? -0.15 : 0.95;
    const ex = -2 + Math.cos(Math.PI + a) * 18, ey = -17 + Math.sin(Math.PI + a) * 18;
    seg(c, 7, -12, ex, ey, '#7a5a3a', 2); E(c, ex, ey, 3, 1.8, '#4a3218', OUT, 0.5); if (!(atk && f === 1)) C(c, ex, ey - 1.6, 2, '#8a8780', OUT, 0.4);
    P(c, [[-12.5, -10.5], [-8, -10.5], [-8, -8], [-12.5, -8]], col);
  } else if (e === 3) {
    P(c, [[-12, -6], [6, -6], [8, -9.5], [-10, -9.5]], '#7a5232', OUT, 0.8);
    wheel(c, -2, -4.5, 6, rot, '#3a2412');
    const rec = atk && f === 1 ? 2 : 0;
    const bg = c.createLinearGradient(0, -17, 0, -8); bg.addColorStop(0, '#5a5a5a'); bg.addColorStop(1, '#1e1e1e');
    c.save(); c.translate(-6 - rec, -9.5); c.rotate(-0.2); c.beginPath(); c.roundRect(0, -3, 23, 5.6, 2.6); c.fillStyle = bg; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.7; c.stroke(); L(c, 2, -1.8, 21, -1.8, 'rgba(255,255,255,0.3)', 0.7); c.restore();
    P(c, [[-12, -9.5], [-9, -9.5], [-9, -7], [-12, -7]], col);
    if (atk && f === 1) { C(c, 21, -15, 4.6, '#ffd35a'); C(c, 26, -16.5, 5.6, 'rgba(220,220,220,0.6)'); }
  } else if (e === 4) {
    P(c, [[-17, -4], [16, -4], [16, -12.5], [-17, -12.5]], '#4d5640', OUT, 0.8);
    P(c, [[8, -12.5], [16, -12.5], [16, -19], [10, -19]], '#5c6650', OUT, 0.8); P(c, [[11, -18], [15, -18], [15, -14.5], [11, -14.5]], '#9fc4d6');
    for (const x of [-12, -5, 4, 11]) { C(c, x, -3, 2.9, '#1e1e1e', OUT, 0.5); C(c, x, -3, 1.1, '#555'); }
    c.save(); c.translate(-6, -13); c.rotate(atk ? -0.55 : -0.35); P(c, [[-9, -1.5], [11, -1.5], [11, -9.5], [-9, -9.5]], '#3a4130', OUT, 0.8); for (let i = 0; i < 4; i++) C(c, 11, -2.8 - i * 2, 0.9, i < (atk && f === 1 ? 2 : 4) ? '#d33' : '#222'); c.restore();
    P(c, [[-16, -12], [-11, -12], [-11, -9.5], [-16, -9.5]], col);
  } else {
    E(c, 0, -4.5, 15, 3.8, 'rgba(56,215,240,0.4)');
    const hg = c.createLinearGradient(0, -16, 0, -8); hg.addColorStop(0, '#ffffff'); hg.addColorStop(1, '#bcc8d4');
    P(c, [[-14.5, -8], [12.5, -8], [15.5, -13.5], [-12.5, -15.5]], hg, OUT, 0.8);
    P(c, [[-6, -15.5], [6, -15.5], [8, -20.5], [-4, -22.5]], '#c9d4df', OUT, 0.8);
    seg(c, 4, -18.5, 22, -24, '#b8c4d0', 3.4); C(c, 22.5, -24.2, 2.4, atk && f === 1 ? '#fff' : '#57e8ff'); if (atk && f === 1) C(c, 22.5, -24.2, 6, 'rgba(120,240,255,0.35)');
    P(c, [[-12.5, -12], [-6, -12], [-6, -10], [-12.5, -10]], col);
  }
}
// ---------- water things: docks, ships, fish ----------
// aircraft: drawn high above their shadow
function drawPlane(c, role, e, ci, pose, f) {
  if (role === 'hel') {
    const col = COLORS[ci].c, body = e === 5 ? '#e8eef4' : '#5d6a48';
    E(c, 0, 2, 14, 3.6, 'rgba(0,0,0,0.25)'); c.translate(0, -22 + Math.sin(f * 1.57) * 1);
    if (e === 5) { E(c, 0, -6, 16, 6, body, 'rgba(0,0,0,0.6)', 0.7); E(c, 0, -2, 12, 2.5, 'rgba(87,232,255,0.7)'); E(c, 5, -9, 4, 2, '#57e8ff'); P(c, [[-8, -7], [-2, -7], [-2, -5], [-8, -5]], col); return; }
    seg(c, -20, -6, -4, -6, body, 2.4); P(c, [[-22, -11], [-19, -11], [-18, -5], [-21, -5]], shade(body, -0.1));
    E(c, 2, -6, 10, 5.5, body, 'rgba(0,0,0,0.6)', 0.7); E(c, 7, -7, 4, 3, '#2a3a4a');
    L(c, -4, 0, 9, 0, '#2a2a2a', 1); L(c, 0, -1, 0, 1, '#2a2a2a', 1);
    seg(c, 2, -12, 2, -15, '#333', 1.2); const sp = (f % 2) * 0.6; c.save(); c.translate(2, -15.5); c.scale(1, 0.25); c.rotate(sp); L(c, -18, 0, 18, 0, 'rgba(40,40,40,0.75)', 2); L(c, 0, -18, 0, 18, 'rgba(40,40,40,0.45)', 2); c.restore();
    P(c, [[-3, -6], [2, -6], [2, -3.5], [-3, -3.5]], col);
    if (pose === 'atk' && f === 2) C(c, 14, -4, 2.4, 'rgba(255,200,90,0.9)');
    return;
  }
  if (role === 'sft' || role === 'scr') {
    const col = COLORS[ci].c, big = role === 'scr', s = big ? 1.7 : 1.05;
    E(c, 0, 2, 16 * s, 4 * s, 'rgba(0,0,0,0.22)'); c.translate(0, -36 + Math.sin(f * 1.57) * 1.2); c.scale(s, s);
    if (big) { P(c, [[-20, -2], [18, -6], [22, -3], [18, 1], [-20, 4]], '#dfe6ee', 'rgba(0,0,0,0.6)', 0.7); P(c, [[-12, -4], [8, -7], [10, -11], [-8, -9]], '#c9d4df', 'rgba(0,0,0,0.5)', 0.6); E(c, -21, 1, 3, 2.6, '#57e8ff'); E(c, -21, -3, 2.4, 2, '#57e8ff'); L(c, -16, 0, 16, -3, col, 1.6); }
    else { P(c, [[-16, -2], [18, -6], [-12, -12]], '#eef3f8', 'rgba(0,0,0,0.6)', 0.7); P(c, [[-16, -2], [18, -6], [-10, 4]], '#c9d4df', 'rgba(0,0,0,0.5)', 0.6); E(c, 6, -6, 3, 1.4, '#57e8ff'); E(c, -17, -2, 3, 1.8, 'rgba(87,232,255,0.85)'); P(c, [[-8, -6], [-2, -6.5], [-2, -4.5], [-8, -4]], col); }
    if (pose === 'atk' && f === 2) C(c, 22, -4, 3, 'rgba(160,240,255,0.9)');
    return;
  }
  const col = COLORS[ci].c, bmb = role === 'bmb', s = bmb ? 1.25 : 1, body = e === 5 ? '#e8eef4' : bmb ? '#5d6650' : '#7d8a96';
  E(c, 0, 2, 16 * s, 4 * s, 'rgba(0,0,0,0.25)'); // shadow on the ground
  c.translate(0, -30 + Math.sin(f * 1.57) * 1.2); c.scale(s, s);
  P(c, [[-4, -14], [3, -14], [20, 0], [3, 3], [-4, 3], [-18, -2]], shade(body, -0.15), 'rgba(0,0,0,0.5)', 0.6); // wings
  P(c, [[-20, -4], [14, -9], [20, -7], [16, -4], [-18, 0]], body, 'rgba(0,0,0,0.6)', 0.7); // fuselage
  P(c, [[-20, -4], [-24, -14], [-18, -13], [-15, -5]], shade(body, -0.1), 'rgba(0,0,0,0.5)', 0.5); // tail
  E(c, 10, -8, 3.4, 1.6, e === 5 ? '#57e8ff' : '#2a3a4a');
  P(c, [[-4, -8], [4, -9.5], [4, -7], [-4, -5.5]], col);
  if (bmb) for (const x of [-6, 0, 6]) C(c, x, 1, 1.6, '#222');
  if (e === 5) { E(c, -21, -3, 3, 1.6, 'rgba(87,232,255,0.8)'); } else if (pose === 'walk' || pose === 'idle') { L(c, 20, -12, 20, -2, 'rgba(255,255,255,0.5)', 1); }
  if (pose === 'atk' && f === 2) C(c, 22, -7, 2.6, 'rgba(255,220,120,0.9)');
}
function drawSub(c, e, ci, pose, f) {
  const col = COLORS[ci].c, hc = e === 5 ? '#3a4652' : '#2e343a';
  c.globalAlpha = pose === 'walk' ? 0.5 : 0.25; E(c, 0, 3, 22, 6, 'rgba(230,245,255,0.6)'); c.globalAlpha = 1;
  E(c, 0, 0, 20, 4, hc, 'rgba(0,0,0,0.7)', 0.8); E(c, 0, -1.5, 18, 1.6, shade(hc, 0.2));
  P(c, [[-4, -2], [5, -2], [4, -10], [-2, -10]], shade(hc, 0.1), 'rgba(0,0,0,0.6)', 0.6); L(c, 1, -10, 1, -15, '#555', 1);
  P(c, [[-3, -6], [3, -6], [3, -4], [-3, -4]], col);
  if (e === 5) E(c, -18, 0, 3, 1.6, 'rgba(87,232,255,0.7)');
  if (pose === 'atk' && f === 2) E(c, 22, 1, 6, 1.4, 'rgba(255,255,255,0.7)');
}
function drawShip(c, role, e, ci, pose, f) {
  const col = COLORS[ci].c, bob = Math.sin(f * 1.57) * 0.8, big = role === 'nav' || role === 'bsh';
  if (role === 'sub') return drawSub(c, e, ci, pose, f);
  if (role === 'bsh') c.scale(1.25, 1.25);
  c.translate(0, bob);
  // wake
  c.globalAlpha = pose === 'walk' ? 0.55 : 0.3; E(c, 0, 4, big ? 26 : 17, big ? 8 : 6, 'rgba(230,245,255,0.6)'); c.globalAlpha = 1;
  const L1 = big ? 21 : 14, H1 = big ? 7 : 5;
  const hullC = e >= 4 ? '#5d666f' : e === 5 ? '#e8eef4' : '#7a5232', deck = e >= 4 ? '#9aa4ae' : '#b08a5a';
  const hull = [[-L1, -2], [L1 + 4, -3], [L1 - 2, H1], [-L1 + 3, H1]];
  P(c, hull, e === 5 ? '#e8eef4' : hullC, 'rgba(15,10,5,0.7)', 0.8);
  P(c, [[-L1, -2], [L1 + 4, -3], [L1 - 1, -6], [-L1 + 1, -6]], deck, 'rgba(0,0,0,0.3)', 0.5);
  L(c, -L1 + 2, 1, L1, 0.5, col, 1.6); // team stripe
  if (role === 'trn') { // flat deck with cargo and a small cabin
    cubAt(c, 8, -6, 8, 7, e >= 4 ? '#9aa4ae' : '#8a6438');
    for (const [x, y] of [[-14, -6], [-7, -6], [-11, -11]]) cubAt(c, x, y, 6, 5, e >= 4 ? '#6a7a5a' : '#b08a5a');
    if (e <= 2) { L(c, 2, -6, 2, -30, '#4a3420', 1.6); P(c, [[-8, -28], [12, -28], [13, -12], [-9, -12]], '#e8dcc0', 'rgba(60,40,20,0.6)', 0.6); }
    flagSmall(c, 12, -13, col);
    return;
  }
  if (role === 'fsh') {
    if (e >= 3) { cubAt(c, -4, -6, 8, 7, e >= 4 ? '#c8ccd2' : '#8a6438'); }
    L(c, 4, -6, 9, -24, '#5a3d1a', 1.4); L(c, 9, -24, 18, -6, 'rgba(60,40,20,0.7)', 0.6);
    for (let i = 0; i < 4; i++) L(c, 12 + i * 2, -10 + i * 1.5, 16 + i * 2, -2, 'rgba(230,230,210,0.6)', 0.5);
    if (pose === 'work') { E(c, 22, 4, 6, 2, 'rgba(255,255,255,0.5)'); C(c, 21, 2, 1.4, '#c0c8d0'); }
    if (e <= 2) { L(c, -6, -6, -14, 4, '#6b4a2b', 1.2); L(c, 0, -6, 6, 5, '#6b4a2b', 1.2); }
    flagSmall(c, -L1 + 3, -6, col);
    return;
  }
  if (role === 'bsh') {
    if (e === 3) { for (let r = 0; r < 2; r++) for (let i = -3; i <= 3; i++) { c.fillStyle = '#1a1410'; c.fillRect(i * 5.4 - 1.2, -1 - r * 3.5, 2.4, 2.2); } for (const [x, hh] of [[-10, 42], [2, 52], [14, 40]]) { L(c, x, -6, x, -hh, '#3a2a1a', 2); P(c, [[x - 9, -hh + 4], [x + 9, -hh + 4], [x + 10, -12], [x - 10, -12]], '#f4efe2', 'rgba(60,40,20,0.6)', 0.6); L(c, x - 9, -hh + 16, x + 9, -hh + 16, col, 2); } flagSmall(c, 2, -52, col); }
    else { const hc = e === 5 ? '#dfe6ee' : '#7d858d'; cubAt(c, -10, -6, 16, 10, hc); cubAt(c, -5, -16, 8, 8, shade(hc, 0.08)); for (const x of [-18, 12]) { E(c, x, -8, 4.5, 2.6, shade(hc, -0.15), OUT, 0.5); seg(c, x + 2, -9, x + 11, -10.5, e === 5 ? '#b8c4d0' : '#2a2e32', 2.4); } L(c, -1, -24, -1, -36, '#3a3e42', 1.2); if (e === 5) E(c, 0, H1 + 1, L1 - 4, 2, 'rgba(87,232,255,0.6)'); P(c, [[-10, -8], [-4, -8], [-4, -6], [-10, -6]], col); }
    if (pose === 'atk' && f === 2) { C(c, 24, -11, 3.4, 'rgba(255,220,120,0.9)'); }
    return;
  }
  if (e <= 2) { // oars or sails
    if (e === 1) for (let i = -2; i <= 2; i++) { const s2 = pose === 'walk' ? Math.sin(f * 1.57 + i) * 3 : 0; L(c, i * 6, 0, i * 6 - 4 + s2, H1 + 7, '#6b4a2b', 1.1); }
    L(c, 0, -6, 0, -44, '#4a3420', 2);
    P(c, [[-12, -40], [12, -40], [14, -14], [-14, -14]], e === 1 ? '#e8dcc0' : '#f2ead8', 'rgba(60,40,20,0.6)', 0.7);
    P(c, [[-12, -32], [12, -32], [13, -26], [-13, -26]], col);
    if (e === 2) { L(c, 12, -6, 12, -34, '#4a3420', 1.4); P(c, [[12, -32], [22, -12], [12, -12]], '#f2ead8', 'rgba(60,40,20,0.6)', 0.6); }
    flagSmall(c, 0, -44, col);
  } else if (e === 3) { // frigate with gun ports and three sails
    for (let i = -3; i <= 3; i++) { c.fillStyle = '#1a1410'; c.fillRect(i * 5.4 - 1.2, -1, 2.4, 2.4); }
    for (const [x, hh] of [[-9, 40], [2, 48], [13, 36]]) { L(c, x, -6, x, -hh, '#3a2a1a', 1.8); P(c, [[x - 8, -hh + 4], [x + 8, -hh + 4], [x + 9, -12], [x - 9, -12]], '#f4efe2', 'rgba(60,40,20,0.6)', 0.6); L(c, x - 8, -hh + 14, x + 8, -hh + 14, col, 2); }
    flagSmall(c, 2, -48, col);
  } else if (e === 4) { // steel destroyer
    cubAt(c, -8, -6, 14, 9, '#7d858d'); cubAt(c, -4, -15, 7, 6, '#8d959d');
    L(c, 6, -9, 22, -10, '#2a2e32', 2.4); E(c, 6, -9, 4, 2.5, '#6a7278');
    L(c, -2, -21, -2, -32, '#3a3e42', 1.2); L(c, -6, -28, 2, -28, '#3a3e42', 1);
    P(c, [[-10, -8], [-4, -8], [-4, -6], [-10, -6]], col);
  } else { // plasma cruiser
    cubAt(c, -10, -6, 18, 8, '#dfe6ee'); E(c, 0, -15, 9, 4, '#8fe6f2', 'rgba(40,120,140,0.6)', 0.6);
    L(c, 8, -10, 24, -12, '#b8c4d0', 2.6); C(c, 24, -12, 1.6, '#57e8ff');
    E(c, 0, H1 + 1, L1 - 4, 2, 'rgba(87,232,255,0.6)');
    P(c, [[-12, -8], [-6, -8], [-6, -6], [-12, -6]], col);
  }
  if (pose === 'atk' && f === 2) { C(c, 24, -10, 3, 'rgba(255,220,120,0.9)'); }
}
// a little box drawn in screen space (used by ships)
function cubAt(c, x, y, w, h, col) { P(c, [[x, y], [x + w, y], [x + w, y - h], [x, y - h]], col, 'rgba(0,0,0,0.35)', 0.5); P(c, [[x, y - h], [x + w, y - h], [x + w + 3, y - h - 2], [x + 3, y - h - 2]], shade(col, 0.15)); }
function fishSprite(v) {
  const k = v % 2;
  return sprite('fish' + k, 50, 28, 25, 16, c => {
    for (const [x, y, r] of [[-6, 2, 9], [8, -2, 7]]) { c.strokeStyle = 'rgba(220,240,255,0.55)'; c.lineWidth = 1; c.beginPath(); c.ellipse(x, y, r, r * 0.42, 0, 0, Math.PI * 2); c.stroke(); }
    const fish = (x, y, s, fl) => { c.save(); c.translate(x, y); c.scale(fl ? -s : s, s); E(c, 0, 0, 5, 1.8, 'rgba(40,70,90,0.85)'); P(c, [[4, 0], [8, -2.5], [8, 2.5]], 'rgba(40,70,90,0.85)'); c.restore(); };
    fish(-5, 2, 1, k); fish(8, -2, 0.8, !k); C(c, 12, -6, 1, 'rgba(255,255,255,0.7)'); C(c, -12, -3, 0.8, 'rgba(255,255,255,0.6)');
  });
}
// =================== people in 2D: human proportions, jointed motion, layered clothes ===================
// figure space: ground at y = 0, the figure faces +x and is about 31 tall (head about a fifth of that)
// angles: 0 = straight down, + = toward the front (+x), PI = straight up
const LIMB = { th: 6.3, sh: 6.0, ua: 5.3, fa: 4.8 };
const SKIN2 = ['#e8b690', '#d9a27a', '#c48a62', '#9e6a48', '#efc7a2', '#b87c56'];
const HAIR2 = ['#2e1e12', '#4a2e16', '#1a1410', '#6a4626', '#3a2a1e', '#7a5a34'];
const TAU = Math.PI * 2;
function hsh(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
// the people (0..5) of the player who plays this colour, -1 if unknown
function pplOf(ci) {
  try { if (typeof G !== 'undefined' && G && G.players) for (const p of G.players) if (p && p.col === ci) return p.ppl != null && p.ppl >= 0 ? p.ppl | 0 : -1; } catch (e) { }
  return -1;
}
function mixC(a, b, t) {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const r = Math.round((x >> 16) * (1 - t) + (y >> 16) * t), g = Math.round(((x >> 8) & 255) * (1 - t) + ((y >> 8) & 255) * t), bl = Math.round((x & 255) * (1 - t) + (y & 255) * t);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
}
function bump(x, c, w) { let d = x - c; d -= Math.round(d / TAU) * TAU; return Math.exp(-d * d / (2 * w * w)); }
function rotP(p, a, ox, oy) { const cs = Math.cos(a), sn = Math.sin(a); return [ox + p[0] * cs - p[1] * sn, oy + p[0] * sn + p[1] * cs]; }
function lerpP(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
// two-bone reach: elbow on the clockwise side of shoulder -> target (elbows drop and point back, as real ones do)
function ik(S, T, l1, l2) {
  const dx = T[0] - S[0], dy = T[1] - S[1], d = Math.hypot(dx, dy) || 1e-3, dm = clamp(d, Math.abs(l1 - l2) + 0.05, (l1 + l2) * 0.995), ux = dx / d, uy = dy / d;
  const ca = clamp((l1 * l1 + dm * dm - l2 * l2) / (2 * l1 * dm), -1, 1), sa = Math.sqrt(1 - ca * ca);
  return [[S[0] + (ux * ca - uy * sa) * l1, S[1] + (ux * sa + uy * ca) * l1], [S[0] + ux * dm, S[1] + uy * dm]];
}
// cyclic smooth blend through 4 key poses at phase 0, .25, .5, .75 (frames 0..3 land exactly on them)
function kfAt(K, ph) {
  const n = K.length, x = (((ph % 1) + 1) % 1) * n, i = Math.floor(x), t = x - i;
  const p0 = K[(i + n - 1) % n], p1 = K[i % n], p2 = K[(i + 1) % n], p3 = K[(i + 2) % n], o = {};
  for (const k in p1) {
    const b = p1[k], cc = p2[k] != null ? p2[k] : b, a = p0[k] != null ? p0[k] : b, d = p3[k] != null ? p3[k] : cc;
    o[k] = 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t * t + (-a + 3 * b - 3 * cc + d) * t * t * t);
  }
  return o;
}
// ---- drawing primitives: tapered, shaded limbs with cloth / leather / metal surfaces ----
function capPath(c, a, b, w1, w2) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1e-3, nx = -dy / l, ny = dx / l, an = Math.atan2(ny, nx);
  c.beginPath();
  c.moveTo(a[0] + nx * w1 / 2, a[1] + ny * w1 / 2); c.lineTo(b[0] + nx * w2 / 2, b[1] + ny * w2 / 2);
  c.arc(b[0], b[1], w2 / 2, an, an - Math.PI, true);
  c.lineTo(a[0] - nx * w1 / 2, a[1] - ny * w1 / 2);
  c.arc(a[0], a[1], w1 / 2, an + Math.PI, an, true);
  c.closePath();
}
// small texture tiles made once (woven cloth, mail rings, fur, straw), filled as a pattern: one fill per surface
const TEXT = {}, TEXP = {};
function texTile(m) {
  if (TEXT[m] !== undefined) return TEXT[m];
  const n = m === 'M' || m === 'F' ? 8 : 6, t = document.createElement('canvas'); t.width = t.height = n;
  const x = t.getContext('2d'); if (!x) { TEXT[m] = null; return null; }
  const r = mulberry32(m.charCodeAt(0) * 97), px = (X, Y, cc) => { x.fillStyle = cc; x.fillRect(X, Y, 1, 1); };
  if (m === 'C') { for (let Y = 0; Y < n; Y++) for (let X = 0; X < n; X++) { const v = (X % 3 === 0 ? -0.045 : 0.015) + (Y % 3 === 0 ? 0.03 : -0.01) + (r() - 0.5) * 0.04; px(X, Y, v < 0 ? 'rgba(0,0,0,' + (-v).toFixed(3) + ')' : 'rgba(255,255,255,' + v.toFixed(3) + ')'); } }
  else if (m === 'M') { x.lineWidth = 0.9; for (const [cx, cy] of [[4, 2], [0, 6], [8, 6]]) { x.beginPath(); x.arc(cx, cy, 1.7, 0, TAU); x.strokeStyle = 'rgba(25,28,34,0.55)'; x.stroke(); px(cx - 1, cy - 2, 'rgba(255,255,255,0.55)'); } }
  else if (m === 'F') { x.lineWidth = 0.7; for (let k = 0; k < 10; k++) { const X = r() * n, Y = r() * n, l = 1.5 + r() * 2; for (const o of [0, -n]) { x.beginPath(); x.moveTo(X + o * 0, Y + o); x.quadraticCurveTo(X + 0.6, Y + o + l * 0.5, X + 0.3 + r() * 0.6, Y + o + l); x.strokeStyle = k % 3 ? 'rgba(30,20,10,0.22)' : 'rgba(255,240,210,0.2)'; x.stroke(); } } }
  else if (m === 'S') { x.lineWidth = 0.8; for (let k = -n; k < n; k += 2) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k + n, n); x.strokeStyle = 'rgba(120,90,30,0.35)'; x.stroke(); } }
  TEXT[m] = t; return t;
}
const TEXK = { C: 5, M: 10.5, F: 6.5, S: 9 };
function texFill(c, m, x0, y0, x1, y1) {
  const t = texTile(m); if (!t) return;
  const pat = TEXP[m] || (TEXP[m] = c.createPattern(t, 'repeat')); if (!pat) return;
  const k = TEXK[m]; c.save(); c.scale(1 / k, 1 / k); c.fillStyle = pat; c.fillRect(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k); c.restore();
}
function surf(c, m, x0, y0, x1, y1) { // texture over the current clip
  if (m === 'P') { // polished plate: a bright band and a dark core
    const g = c.createLinearGradient(x0, y0, x1, y0 + (x1 - x0) * 0.4); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.3, 'rgba(255,255,255,0.45)'); g.addColorStop(0.42, 'rgba(255,255,255,0)'); g.addColorStop(0.75, 'rgba(0,0,0,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(x0, y0, x1 - x0, y1 - y0); return;
  }
  if (m === 'M') { texFill(c, 'M', x0, y0, x1, y1); return; }
  c.save(); c.globalCompositeOperation = 'multiply'; c.globalAlpha = m === 'L' ? 0.6 : m === 'F' ? 0.7 : 0.32; c.fillStyle = grainPat(c); c.fillRect(x0, y0, x1 - x0, y1 - y0); c.restore();
  if (m === 'L') { C(c, x0 + (x1 - x0) * 0.3, y0 + (y1 - y0) * 0.35, 0.4, 'rgba(255,235,200,0.12)'); C(c, x0 + (x1 - x0) * 0.7, y0 + (y1 - y0) * 0.7, 0.35, 'rgba(255,235,200,0.1)'); return; }
  texFill(c, m === 'F' || m === 'S' ? m : 'C', x0, y0, x1, y1);
}
function limb2(c, a, b, w1, w2, col, m) {
  capPath(c, a, b, w1, w2);
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1e-3; let nx = -dy / l, ny = dx / l;
  if (nx * -0.6 + ny * -0.8 < 0) { nx = -nx; ny = -ny; }
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, w = Math.max(w1, w2) / 2;
  const g = c.createLinearGradient(mx + nx * w, my + ny * w, mx - nx * w, my - ny * w);
  g.addColorStop(0, shade(col, m === 'P' ? 0.5 : 0.26)); g.addColorStop(0.38, col); g.addColorStop(1, shade(col, -0.36));
  c.fillStyle = g; c.fill();
  if (m) { c.save(); c.clip(); const x0 = Math.min(a[0], b[0]) - w, y0 = Math.min(a[1], b[1]) - w; surf(c, m, x0, y0, Math.max(a[0], b[0]) + w, Math.max(a[1], b[1]) + w); c.restore(); capPath(c, a, b, w1, w2); }
  c.strokeStyle = OUT; c.lineWidth = 0.5; c.stroke();
}
function fillShape(c, col, m, bx, lw, grad) { // fill the current path shaded and textured, then outline it
  const [x0, y0, x1, y1] = bx;
  const g = c.createLinearGradient(x0, y0, x1, y1 + (y1 - y0) * 0.2);
  g.addColorStop(0, shade(col, m === 'P' ? 0.4 : 0.22)); g.addColorStop(0.45, col); g.addColorStop(1, shade(col, -0.34));
  c.fillStyle = grad || g; c.fill();
  c.strokeStyle = OUT; c.lineWidth = lw || 0.55; c.stroke(); // outline first: the texture pass below replaces the current path
  if (m) { c.save(); c.clip(); surf(c, m, x0 - 1, y0 - 1, x1 + 1, y1 + 1); c.restore(); }
}
function pathPts(c, pts, close) { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); if (close !== false) c.closePath(); }
function bboxOf(pts) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; } return [x0, y0, x1, y1]; }

// ---- what each person wears: era first, then the player's people on top; the team colour always shows ----
function outfit2(d, col, ppl, salt) {
  const r = d.role, e = d.e || 0, v = (salt % 1000) / 1000;
  const tone = c0 => shade(c0, (v - 0.5) * 0.14), earth = ['#6a5038', '#5a4632', '#7a6448', '#4a3a2a', '#6e5a40'][salt % 5];
  const o = { top: col, topM: 'C', sleeve: col, fore: col, legs: earth, shin: earth, boot: '#3a2616', shaft: false, sandal: false, skirt: null, vest: null, apron: null, tab: null, cloak: null, belt: '#4a3420', pouch: false, tools: false, straps: null, gear: 'hair', hatC: '#3a2c1e', paul: null, beard: false, cuff: null, glove: null, tw: 1, armband: null };
  o.skin = SKIN2[salt % SKIN2.length]; o.hair = HAIR2[(salt >>> 3) % HAIR2.length];
  if (r === 'wrk') {
    o.gear = workerGear(e); o.beard = e <= 3 && salt % 3 === 0; o.pouch = e >= 1;
    if (e === 0) Object.assign(o, { top: tone(col), sleeve: null, fore: null, legs: null, shin: null, boot: null, skirt: { c: '#8b6a44', len: 3.6, m: 'L' }, vest: { c: '#8b6a44', m: 'F' }, belt: '#5a3d22', pouch: false });
    else if (e === 1) Object.assign(o, { top: tone('#eadfc4'), sleeve: tone('#eadfc4'), fore: null, legs: null, shin: null, boot: '#8a5a30', sandal: true, skirt: { c: tone('#e2d6b8'), len: 4.6 }, belt: col, tab: { c: col, w: 1.1 }, hatC: col });
    else if (e === 2) Object.assign(o, { top: tone(col), sleeve: tone(shade(col, -0.1)), fore: tone(shade(col, -0.1)), skirt: { c: tone(col), len: 3 }, apron: { c: '#8a6a44', len: 6.5, m: 'L' }, shaft: true, hatC: '#7a5a36' });
    else if (e === 3) Object.assign(o, { top: tone('#efe8d8'), sleeve: '#efe8d8', fore: '#efe8d8', vest: { c: col, m: 'C' }, legs: '#4a3c2c', shin: '#4a3c2c', boot: '#2a1d12', shaft: true, hatC: '#3a2c1e' });
    else if (e === 4) Object.assign(o, { top: tone(col), sleeve: tone(col), fore: null, cuff: tone(col), legs: '#34548a', shin: '#34548a', apron: { c: '#3a5e96', len: 2, m: 'C', bib: true }, straps: '#2e4c7a', boot: '#2a2420', shaft: true, belt: null, hatC: '#f0c020', glove: '#c89a5a' });
    else Object.assign(o, { top: '#e6edf4', topM: 'P', sleeve: '#e6edf4', fore: '#e6edf4', legs: '#c8d2dc', shin: '#c8d2dc', boot: '#8a96a2', shaft: true, tab: { c: col, w: 1.4, side: true }, belt: '#8a96a2', glove: '#8a96a2', armband: col });
  } else {
    const s = (SOLDIER[r] || SOLDIER.inf)[e] || SOLDIER.inf[0] || { body: col, gear: 'hair', pants: earth };
    o.gear = s.gear; o.beard = e <= 3 && salt % 4 === 0; o.legs = o.shin = s.pants;
    if (r === 'spy') Object.assign(o, { top: '#2c2a30', sleeve: '#2c2a30', fore: '#2c2a30', legs: '#232126', shin: '#232126', boot: '#151210', shaft: true, cloak: '#1c1b20', belt: '#3a2c20', tab: { c: col, w: 0.6 }, hatC: '#1c1b20', beard: false, glove: '#151210' });
    else if (r === 'prs' || r === 'prp') { Object.assign(o, { top: s.body, sleeve: s.body, fore: s.body, skirt: { c: s.body, len: 10.5 }, belt: e >= 4 ? null : col, tab: e >= 4 ? null : { c: col, w: 1 }, boot: '#3a2a1a', hatC: shade(s.body, -0.08) }); if (e >= 4 && r === 'prs') o.cross = true; if (r === 'prp') o.cloak = shade(s.body, -0.2); }
    else if (e === 0) Object.assign(o, { top: tone(col), sleeve: null, fore: null, legs: null, shin: null, boot: null, skirt: { c: '#8b6b44', len: 3.8, m: 'L' }, vest: r === 'inf' || r === 'hro' ? { c: '#8b6b44', m: 'F' } : null, belt: '#5a3d22', hatC: '#8b6b44' });
    else if (e === 1) {
      if (r === 'rng') Object.assign(o, { top: tone(col), sleeve: tone(col), fore: null, legs: null, shin: null, boot: '#8a5a30', sandal: true, skirt: { c: '#d8c8a0', len: 3.8 }, straps: '#5a3d22', hatC: '#4f7d3a' });
      else Object.assign(o, { top: '#c8964a', topM: 'P', sleeve: col, fore: null, legs: null, shin: '#c8964a', shinM: 'P', boot: '#8a5a30', sandal: true, skirt: { c: col, len: 3.6, pleat: true }, belt: '#6a4420', paul: r === 'pik' ? null : '#c8964a', hatC: '#d1a443', tw: 1.06 });
    } else if (e === 2) {
      if (r === 'rng') Object.assign(o, { top: tone(col), vest: { c: '#5a4228', m: 'L' }, legs: '#4a4a3c', shin: '#4a4a3c', shaft: true, skirt: { c: tone(col), len: 2.6 }, straps: '#3a2a1a' });
      else if (r === 'pik') Object.assign(o, { top: tone(col), sleeve: tone(shade(col, -0.08)), fore: tone(shade(col, -0.08)), skirt: { c: tone(col), len: 3.4 }, legs: '#5a4a38', shin: '#5a4a38', shaft: true, vest: { c: '#7d6a4a', m: 'L' } });
      else Object.assign(o, { top: '#8d949b', topM: 'M', sleeve: '#8d949b', sleeveM: 'M', fore: '#6e7780', tab: { c: col, w: 3.6, long: true }, legs: '#4a5058', shin: '#7d858c', shinM: 'P', paul: '#a8b1ba', glove: '#3a3028', tw: 1.06 });
    } else if (e === 3) Object.assign(o, { top: col, sleeve: col, fore: col, cuff: '#f2efe6', skirt: { c: col, len: 5, coat: true }, legs: '#e8e2d0', shin: '#e8e2d0', boot: '#1a1612', shaft: true, straps: '#f2efe6', belt: '#f2efe6', hatC: '#23201c' });
    else if (e === 4) Object.assign(o, { top: mixC(col, '#5a6644', 0.25), sleeve: mixC(col, '#5a6644', 0.25), fore: mixC(col, '#5a6644', 0.25), legs: '#4a5438', shin: '#4a5438', boot: '#22201c', shaft: true, straps: '#3a3a2a', belt: '#3a3a2a', pouch: true, hatC: '#56633e', armband: col });
    else Object.assign(o, { top: '#dfe6ee', topM: 'P', sleeve: '#dfe6ee', sleeveM: 'P', fore: '#dfe6ee', legs: '#b8c4d0', shin: '#dfe6ee', shinM: 'P', boot: '#8a96a2', shaft: true, tab: { c: col, w: 1.6 }, paul: col, belt: '#6a7684', hatC: '#eef3f8', glove: '#8a96a2', tw: 1.05 });
    if (r === 'hro') { // a commander: cape in the team colour with gold edging, gilded trim, a tall plume
      o.cloak = col; o.cloakTrim = '#e8c25a'; o.hero = true; o.paul = e >= 5 ? '#e8c25a' : e >= 1 ? '#d8b24a' : o.paul; o.belt = '#c8a040'; o.tw = (o.tw || 1) * 1.08; o.beard = e <= 3;
      if (e === 3) o.straps = '#e8c25a';
      if (e === 4) { o.vest = { c: '#3c4430', m: 'C' }; o.gear = 'cap'; o.hatC = '#3c4430'; o.cap2 = true; }
    }
  }
  return pplStyle(o, d, col, ppl, salt);
}
function pplStyle(o, d, col, P, salt) {
  const e = d.e || 0, r = d.role;
  if (!(P >= 0) || r === 'spy' || r === 'prs' || r === 'prp') return o;
  const bare = o.gear === 'hair' || o.gear === 'band' || o.gear === 'cap' || o.gear === 'fur' || o.gear === 'wild';
  const wrk = r === 'wrk', space = e >= 5;
  o.ppl = P;
  if (P === 0) { // builders: leather apron, tool belt, ochre cap
    o.belt = '#5a3a1e'; o.pouch = true; o.tools = wrk; o.straps = o.straps || '#6a4626';
    if (wrk || !o.apron) o.apron = { c: space ? '#7a8490' : '#7a5030', len: wrk ? 7 : 4, m: 'L', bib: wrk };
    if (wrk && o.vest && o.vest.m !== 'C') o.vest = null;
    if (bare) { o.gear = 'cap'; o.hatC = space ? '#e0a020' : '#b8862e'; }
    if (o.legs && !space) o.legs = o.shin = '#6a4a2e';
  } else if (P === 1) { // farmers: straw hat, undyed linen vest, rope belt
    o.belt = '#b89a5a'; o.rope = true;
    if (bare) { o.gear = 'straw'; o.hatC = '#d8b860'; }
    if (!space) o.vest = { c: '#cdb88c', m: 'C' }; if (!wrk && !space && !o.cloak) o.cloak = '#7a8a3a';
    if (o.legs && !space) o.legs = o.shin = '#6e6438';
  } else if (P === 2) { // warriors: dark red cloak, black leather, shoulder guards
    if (!o.hero) o.cloak = space ? '#4a1a1a' : '#6a1c16'; o.belt = '#1a1410'; o.straps = o.straps || '#1a1410';
    if (!o.paul) o.paul = space ? '#8a96a2' : '#3a2e26';
    if (!wrk && o.topM === 'C' && !space) o.vest = { c: '#221c1a', m: 'L' };
    if (o.legs && !space) o.legs = o.shin = '#2a2220';
    o.beard = e <= 3 && salt % 2 === 0;
  } else if (P === 3) { // horsemen: fur hat, long sash in the team colour, tall boots
    if (bare || (e <= 2 && (o.gear === 'helmet' || o.gear === 'hard'))) { o.gear = 'fur'; o.hatC = '#5a3a22'; }
    if (!wrk && !o.hero && !o.cloak) o.cloak = '#6a4a2a';
    o.tab = { c: col, w: 2.1, long: true, sash: true }; o.boot = '#1e140c'; o.shaft = true; o.tall = true; o.sandal = false;
    if (!o.legs) o.legs = '#5a4632'; if (!o.shin) o.shin = '#5a4632';
    if (o.legs && !space) o.legs = o.shin = '#5a4632';
    if (wrk && !o.vest) o.vest = { c: '#6a4a2a', m: 'F' };
  } else if (P === 4) { // seafarers: navy jacket, white trousers, headband
    if (bare) o.gear = 'band';
    o.belt = '#2a3a5a'; o.boot = o.boot || '#1a1a22'; o.sandal = false;
    if (!space) { o.vest = { c: '#24365a', m: 'C', jacket: true }; o.legs = o.shin = '#e8e2d0'; if (o.sleeve) { o.sleeve = '#24365a'; o.cuff = col; } }
    o.band = col;
  } else if (P === 5) { // scholars: long coat, gold belt, dark trousers
    o.belt = '#c8a040'; o.skirt = { c: shade(o.top === '#c8964a' ? col : o.top || col, -0.2), len: wrk ? 7.5 : 6, coat: true };
    if (o.legs && !space) o.legs = o.shin = '#3a3a48';
    if (!o.legs) { o.legs = o.shin = '#3a3a48'; o.boot = o.boot || '#2a2218'; o.sandal = false; }
    if (bare && !wrk) { o.gear = 'cap'; o.hatC = '#2a2a3a'; }
  }
  return o;
}

// ---- body parts ----
function shoePts(bare) {
  return bare ? [[-0.8, -0.2], [-0.7, 0.8], [2.0, 0.95], [2.5, 0.65], [1.8, 0.05], [0.4, -0.5]]
    : [[-1.0, -0.5], [-1.05, 0.95], [2.7, 0.95], [3.0, 0.5], [2.3, -0.2], [0.6, -0.9]];
}
function legChain(hx, hy, th, k, ft) {
  const kn = polar(hx, hy, th, LIMB.th), an = polar(kn[0], kn[1], th - k, LIMB.sh);
  return { hip: [hx, hy], kn, an, ft, th, k };
}
function soleY(J, bare) { let m = -1e9; for (const p of shoePts(bare)) { const q = rotP(p, J.ft, J.an[0], J.an[1]); if (q[1] > m) m = q[1]; } return m; }
function drawLeg(c, J, o, far) {
  const dk = far ? -0.2 : 0, sk = shade(o.skin, dk - 0.04);
  const thc = o.legs ? shade(o.legs, dk) : sk, shc = o.shin ? shade(o.shin, dk) : sk;
  limb2(c, J.hip, J.kn, 3.35, 2.6, thc, o.legs ? 'C' : null);
  limb2(c, J.kn, J.an, 2.6, 1.75, shc, o.shinM || (o.shin ? 'C' : null));
  if (o.shinM) { const m = lerpP(J.kn, J.an, 0.12); C(c, m[0], m[1], 1.15, shade(o.shin, dk + 0.15), OUT, 0.4); }
  if (o.shaft && o.boot) { // boot shaft up the shin, with a turned cuff
    const top = lerpP(J.kn, J.an, o.tall ? 0.08 : 0.42); limb2(c, top, J.an, o.tall ? 2.5 : 2.15, 1.85, shade(o.boot, dk), 'L');
    const nx = Math.cos(J.th - J.k) * 1.2, ny = -Math.sin(J.th - J.k) * 1.2; L(c, top[0] - nx, top[1] - ny, top[0] + nx, top[1] + ny, shade(o.boot, dk + 0.25), 0.55);
  }
  const bare = !o.boot, pts = shoePts(bare).map(p => rotP(p, J.ft, J.an[0], J.an[1]));
  pathPts(c, pts); fillShape(c, bare ? sk : shade(o.boot, dk), bare ? null : 'L', bboxOf(pts), 0.5);
  if (!bare) { const a = rotP([-1, 0.9], J.ft, J.an[0], J.an[1]), b = rotP([2.8, 0.9], J.ft, J.an[0], J.an[1]); L(c, a[0], a[1], b[0], b[1], 'rgba(0,0,0,0.55)', 0.5); const h = rotP([2.2, -0.05], J.ft, J.an[0], J.an[1]); C(c, h[0], h[1], 0.35, 'rgba(255,255,255,0.28)'); }
  if (o.sandal) { for (const t of [0.2, 1.3]) { const a = rotP([t, -0.6], J.ft, J.an[0], J.an[1]), b = rotP([t + 0.3, 0.9], J.ft, J.an[0], J.an[1]); L(c, a[0], a[1], b[0], b[1], '#5a3a1e', 0.45); } }
}
// arm from shoulder S: either angles {a, e} or a target point T for the hand
function armChain(S, spec) {
  if (spec.T) { const [E2, H] = ik(S, spec.T, LIMB.ua, LIMB.fa); return { S, E: E2, H }; }
  const E2 = polar(S[0], S[1], spec.a, LIMB.ua), H = polar(E2[0], E2[1], spec.a + spec.e, LIMB.fa);
  return { S, E: E2, H };
}
function drawArm(c, A, o, far, after) {
  const dk = far ? -0.2 : 0, sk = shade(o.skin, dk);
  const up = o.sleeve ? shade(o.sleeve, dk) : sk, lo = o.fore ? shade(o.fore, dk) : sk;
  limb2(c, A.S, A.E, 2.65, 2.2, up, o.sleeveM || (o.sleeve ? 'C' : null));
  if (o.paul && !far) { // shoulder guard
    const p = lerpP(A.S, A.E, 0.18); c.beginPath(); c.ellipse(p[0], p[1] - 0.2, 1.9, 1.55, Math.atan2(A.E[1] - A.S[1], A.E[0] - A.S[0]), 0, TAU);
    fillShape(c, o.paul, 'P', [p[0] - 2, p[1] - 2, p[0] + 2, p[1] + 2], 0.45); L(c, p[0] - 1.4, p[1] + 0.5, p[0] + 1.3, p[1] + 0.9, 'rgba(0,0,0,0.25)', 0.35);
  }
  if (o.armband && !far) { const p = lerpP(A.S, A.E, 0.55), q = lerpP(A.S, A.E, 0.72); limb2(c, p, q, 2.2, 2.1, o.armband, null); }
  limb2(c, A.E, A.H, 2.2, 1.7, lo, o.fore ? (o.sleeveM && o.fore === o.sleeve ? o.sleeveM : 'C') : null);
  if (o.sleeve && !o.fore) { const p = lerpP(A.E, A.H, 0.08); C(c, p[0], p[1], 1.15, shade(o.cuff || o.sleeve, dk - 0.05), OUT, 0.35); }
  else if (o.cuff && o.fore) { const p = lerpP(A.E, A.H, 0.82); C(c, p[0], p[1], 0.95, shade(o.cuff, dk), OUT, 0.3); }
  if (after) after(c, A);
  const g = c.createRadialGradient(A.H[0] - 0.4, A.H[1] - 0.4, 0.15, A.H[0], A.H[1], 1.3), hc = o.glove || o.skin;
  g.addColorStop(0, shade(hc, dk + 0.2)); g.addColorStop(1, shade(hc, dk - 0.25));
  C(c, A.H[0], A.H[1], 1.2, g, OUT, 0.45);
}
// torso path in its own frame: hips at 0, shoulders near -10.4
function torsoPath(c, w) {
  c.beginPath(); c.moveTo(-2.7 * w, 0.8);
  c.quadraticCurveTo(-3.05 * w, -3.4, -2.55 * w, -5.4);
  c.quadraticCurveTo(-3.3 * w, -8.3, -2.4 * w, -9.9);
  c.quadraticCurveTo(-0.6 * w, -10.95, 1.5 * w, -10.45);
  c.quadraticCurveTo(3.0 * w, -9.7, 3.15 * w, -7.7);
  c.quadraticCurveTo(3.25 * w, -5.8, 2.6 * w, -4.5);
  c.quadraticCurveTo(2.95 * w, -1.9, 2.85 * w, 0.8);
  c.quadraticCurveTo(0, 1.7, -2.7 * w, 0.8); c.closePath();
}
function drawTorso(c, o, breath) {
  const w = (o.tw || 1) * 1.08;
  c.save(); c.translate(0, 0); c.scale(1, 1 + (breath || 0) * 0.02);
  torsoPath(c, w);
  const g = c.createLinearGradient(-2.6, -10.5, 3.4, 0.5);
  g.addColorStop(0, shade(o.top, o.topM === 'P' ? 0.45 : 0.24)); g.addColorStop(0.42, o.top); g.addColorStop(1, shade(o.top, -0.36));
  fillShape(c, o.top, o.topM, [-3.3 * w, -11, 3.3 * w, 1.6], 0.6, g);
  // folds under the chest and along the side, a rim of light on the back
  if (o.topM === 'C' || o.topM === 'L') { c.beginPath(); c.moveTo(1.6, -7.2); c.quadraticCurveTo(0.4, -5.4, 1.2, -3.4); c.strokeStyle = 'rgba(0,0,0,0.16)'; c.lineWidth = 0.4; c.stroke(); c.beginPath(); c.moveTo(-1.2, -8.6); c.quadraticCurveTo(-1.8, -6, -1.4, -3.8); c.stroke(); }
  if (o.topM === 'P') { L(c, 0.2, -10.2, 0.6, -4.6, 'rgba(0,0,0,0.22)', 0.35); L(c, -2.3 * w, -5.6, 2.6 * w, -5.2, 'rgba(0,0,0,0.25)', 0.35); L(c, -2.3 * w, -3.4, 2.7 * w, -3.1, 'rgba(0,0,0,0.22)', 0.35); }
  c.beginPath(); c.moveTo(-2.5 * w, -9.6); c.quadraticCurveTo(-3.15 * w, -7.6, -2.6 * w, -5.6); c.strokeStyle = 'rgba(255,255,255,0.2)'; c.lineWidth = 0.45; c.stroke();
  if (o.vest) { // vest or jacket over the shirt: back panel and an open front
    const jk = o.vest.jacket;
    c.save(); torsoPath(c, w); c.clip();
    pathPts(c, [[-3.6 * w, 1.2], [-3.6 * w, -11], [jk ? -0.9 : -0.5, -10.8], [jk ? -0.6 : -0.2, -6], [jk ? -0.9 : -0.5, 1.2]]); fillShape(c, o.vest.c, o.vest.m, [-3.6, -11, 1, 1.2], 0.45);
    pathPts(c, [[jk ? 2.5 : 2.3, 1.2], [jk ? 2.7 : 2.6, -6], [jk ? 2.4 : 2.3, -10.6], [3.6 * w, -10], [3.6 * w, 1.2]]); fillShape(c, shade(o.vest.c, -0.05), o.vest.m, [1.9, -11, 3.6, 1.2], 0.45);
    if (jk) { for (let k = 0; k < 3; k++) C(c, 2.75, -8.5 + k * 2.2, 0.32, '#d8c070'); L(c, 2.4, -10.6, 3.2, -8.8, 'rgba(255,255,255,0.35)', 0.45); L(c, -0.9, -10.8, -0.2, -8.6, 'rgba(255,255,255,0.35)', 0.45); }
    c.restore();
  }
  if (o.cross) { c.fillStyle = '#d33'; c.fillRect(-0.2, -8.6, 1.4, 4); c.fillRect(-1.1, -7.3, 3.2, 1.4); }
  if (o.apron && o.apron.bib) { pathPts(c, [[0.7, -7.6], [2.9 * w, -7.8], [3.0 * w, -3.6], [0.4, -3.6]]); fillShape(c, o.apron.c, o.apron.m, [-0.6, -8.4, 3, -3.6], 0.45); if (o.straps) { L(c, 0.9, -7.5, -1.2, -10.3, o.straps, 0.65); } }
  if (o.straps && !(o.apron && o.apron.bib)) { L(c, -2.2 * w, -9.8, 2.6 * w, -3.8, shade(o.straps, -0.3), 1.0); L(c, -2.2 * w, -9.8, 2.6 * w, -3.8, o.straps, 0.6); }
  if (o.tab) {
    const t = o.tab;
    if (t.sash || t.long && t.w < 2) { // a sash over the shoulder, ends hanging at the hip
      L(c, 1.5, -10.3, -2.1 * w, -3.4, shade(t.c, -0.35), t.w + 0.5); L(c, 1.5, -10.3, -2.1 * w, -3.4, t.c, t.w); L(c, 1.1, -9.6, -1.6, -4.6, 'rgba(255,255,255,0.25)', 0.3);
    } else if (t.side) { pathPts(c, [[-1.8, -10.2], [-1.8 + t.w, -10.3], [-1.8 + t.w, 0.5], [-1.8, 0.6]]); fillShape(c, t.c, null, [-2, -10, 0, 0], 0.4); }
    else if (t.long) { pathPts(c, [[0.4, -10.3], [0.4 + t.w * 0.75, -10.2], [0.6 + t.w * 0.8, 0.6], [0.3, 0.8]]); fillShape(c, t.c, 'C', [0.3, -10.3, 3.4, 0.8], 0.45); L(c, 1.5, -9.6, 1.6, -0.6, 'rgba(255,255,255,0.15)', 0.5); }
    else { L(c, 0.9, -10.2, 0.9, -1.2, shade(t.c, -0.3), t.w + 0.5); L(c, 0.9, -10.2, 0.9, -1.2, t.c, t.w); }
  }
  c.restore();
}
function drawBelt(c, o) {
  if (!o.belt) return;
  const w = o.tw || 1;
  if (o.rope) { c.beginPath(); c.moveTo(-2.9 * w, -3.6); c.quadraticCurveTo(0, -2.8, 2.9 * w, -3.6); c.strokeStyle = shade(o.belt, -0.35); c.lineWidth = 1.1; c.stroke(); c.strokeStyle = o.belt; c.lineWidth = 0.7; c.stroke(); for (let x = -2.4; x < 2.8; x += 0.7) L(c, x, -3.75 + Math.abs(x) * 0.05, x + 0.35, -3.1, 'rgba(90,60,20,0.6)', 0.2); L(c, 2.4, -3.3, 2.8, -1.4, o.belt, 0.5); return; }
  pathPts(c, [[-2.95 * w, -4.4], [2.75 * w, -4.6], [2.95 * w, -3.2], [-2.85 * w, -3.0]]); fillShape(c, o.belt, 'L', [-3, -4.6, 3, -3], 0.4);
  P(c, [[2.0, -4.6], [3.0, -4.65], [3.05, -3.1], [2.05, -3.05]], o.belt === '#c8a040' ? '#f4d478' : '#c8a24a', 'rgba(60,40,10,0.7)', 0.3);
  if (o.pouch) { c.beginPath(); c.ellipse(-2.4, -2.4, 1.25, 1.6, 0.2, 0, TAU); fillShape(c, '#7a5a36', 'L', [-3.7, -4, -1.1, -0.8], 0.4); L(c, -3.4, -3.3, -1.4, -3.0, 'rgba(0,0,0,0.35)', 0.35); }
  if (o.tools) { L(c, -1.0, -3.6, -0.6, 0.2, '#6e4b2a', 0.6); P(c, [[-1.9, 0.0], [0.4, 0.1], [0.3, 0.8], [-1.8, 0.8]], '#8b9096', OUT, 0.3); L(c, 0.8, -3.6, 1.3, -0.6, '#9aa1a7', 0.45); }
}
// skirts, tunic tails, coat tails, aprons hang in world space and follow the thighs
function drawSkirt(c, o, hip, lean, legs, s, front) {
  const tf = Math.max(legs[0].th, legs[1].th), tb = Math.min(legs[0].th, legs[1].th), w = o.tw || 1;
  const top = [rotP([-2.9 * w, -3.4], lean, hip[0], hip[1]), rotP([2.95 * w, -3.6], lean, hip[0], hip[1])];
  const len = s.len, fl = 0.18 + len * 0.02;
  const fb = polar(hip[0] + 2.3, hip[1], Math.max(tf + fl, 0.15), len), bb = polar(hip[0] - 2.4, hip[1], Math.min(tb - fl, -0.12), len);
  if (s.coat) { // two tails behind, open in front: a short front panel
    const mid = polar(hip[0] + 0.6, hip[1], (tf + tb) / 2, len * 1.02);
    if (!front) { pathPts(c, [top[0], [top[0][0] + 1.5, top[0][1] - 0.3], [mid[0] + 0.6, mid[1]], mid, bb]); fillShape(c, s.c, 'C', bboxOf([top[0], bb, mid]), 0.5); L(c, top[0][0] + 1.3, top[0][1], mid[0], mid[1] - 0.2, 'rgba(0,0,0,0.25)', 0.4); }
    else { const fr = polar(hip[0] + 2.2, hip[1], Math.max(tf, 0.1), len * 0.55); pathPts(c, [[top[1][0] - 1.6, top[1][1] + 0.1], top[1], fr, [fr[0] - 1.5, fr[1] - 0.6]]); fillShape(c, shade(s.c, 0.04), 'C', bboxOf([top[1], fr]), 0.45); L(c, top[1][0] - 0.2, top[1][1] + 0.3, fr[0] - 0.1, fr[1] - 0.2, o.cuff || 'rgba(255,255,255,0.35)', 0.4); }
    return;
  }
  if (front) return;
  const pts = [top[0], top[1], [top[1][0] + 0.25, top[1][1] + 1.2], fb, [ (fb[0] + bb[0]) / 2, Math.max(fb[1], bb[1]) + 0.5], bb];
  c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); c.lineTo(pts[1][0], pts[1][1]); c.quadraticCurveTo(pts[2][0], pts[2][1], fb[0], fb[1]); c.quadraticCurveTo(pts[4][0], pts[4][1], bb[0], bb[1]); c.closePath();
  fillShape(c, s.c, s.m || 'C', bboxOf(pts), 0.5);
  const n = s.pleat ? 6 : 3; // pleats / folds
  for (let i = 1; i < n; i++) { const t = i / n, a = lerpP(top[0], top[1], t), b = lerpP(bb, fb, t); L(c, a[0], a[1] + 0.6, b[0], b[1] - 0.2, 'rgba(0,0,0,' + (s.pleat ? 0.25 : 0.14) + ')', 0.35); }
  if (s.m === 'L') for (let i = 0; i <= 5; i++) { const b = lerpP(bb, fb, i / 5); L(c, b[0], b[1] - 0.6, b[0] + 0.15, b[1] + 0.1, 'rgba(40,25,10,0.6)', 0.3); }
}
function drawApron(c, o, hip, lean, legs) {
  const a = o.apron, w = o.tw || 1, tf = Math.max(legs[0].th, legs[1].th);
  const t1 = rotP([0.2, -3.8], lean, hip[0], hip[1]), t2 = rotP([3.0 * w, -4.0], lean, hip[0], hip[1]);
  const b2 = polar(hip[0] + 3.1, hip[1], Math.max(tf, 0) * 0.8 + 0.08, a.len), b1 = [b2[0] - 3.0, b2[1] + 0.2];
  pathPts(c, [t1, t2, b2, b1]); fillShape(c, a.c, a.m, bboxOf([t1, t2, b1, b2]), 0.45);
  L(c, t1[0] + 0.3, t1[1] + 0.8, b1[0] + 0.6, b1[1] - 0.5, 'rgba(0,0,0,0.18)', 0.35);
}
function drawCloak(c, o, hip, lean, flap, ride) {
  const nb = rotP([-2.6, -10.0], lean, hip[0], hip[1]), nf = rotP([0.6, -10.6], lean, hip[0], hip[1]);
  const len = ride ? 9 : 12.5, by = hip[1] + len - 10 * Math.cos(lean) + 0.4;
  const b1 = [hip[0] - 4.2 - flap * 3.2, by - flap * 1.6], b2 = [hip[0] + 0.4 - flap * 1.2, by + 0.4];
  c.beginPath(); c.moveTo(nf[0], nf[1]); c.quadraticCurveTo(nb[0] - 1.6, nb[1] + 0.5, nb[0] - 0.4, nb[1] + 0.2);
  c.quadraticCurveTo(b1[0] - 0.6, (nb[1] + b1[1]) / 2, b1[0], b1[1]);
  c.quadraticCurveTo((b1[0] + b2[0]) / 2, b2[1] + 0.9, b2[0], b2[1]);
  c.quadraticCurveTo(hip[0] - 1.6, hip[1] - 4, nf[0], nf[1]); c.closePath();
  fillShape(c, o.cloak, 'C', [b1[0], nf[1], hip[0] + 1, b2[1]], 0.55);
  for (let i = 1; i < 4; i++) { const t = i / 4; L(c, nb[0] - 0.3 + t * 0.6, nb[1] + 1.5, b1[0] + (b2[0] - b1[0]) * t, b1[1] + (b2[1] - b1[1]) * t - 0.4, 'rgba(0,0,0,0.2)', 0.4); }
  if (o.cloakTrim) { c.beginPath(); c.moveTo(b1[0], b1[1]); c.quadraticCurveTo((b1[0] + b2[0]) / 2, b2[1] + 0.9, b2[0], b2[1]); c.strokeStyle = o.cloakTrim; c.lineWidth = 0.7; c.stroke(); }
}
// head in profile-three-quarter view; (x, y) is the centre of the skull
function head2(c, o, x, y, gear, col) {
  const sk = o.skin, g = c.createRadialGradient(x - 0.9, y - 1.2, 0.3, x, y, 3.4);
  g.addColorStop(0, shade(sk, 0.2)); g.addColorStop(0.65, sk); g.addColorStop(1, shade(sk, -0.28));
  // skull, cheek and jaw as one shape
  c.beginPath(); c.moveTo(x - 2.6, y + 0.6); c.quadraticCurveTo(x - 2.9, y - 3.0, x + 0.2, y - 3.05); c.quadraticCurveTo(x + 2.75, y - 2.9, x + 2.75, y - 0.6);
  c.lineTo(x + 3.35, y + 0.55); c.lineTo(x + 2.8, y + 0.85); c.quadraticCurveTo(x + 2.95, y + 2.2, x + 2.2, y + 2.6); c.quadraticCurveTo(x + 0.6, y + 3.0, x - 0.6, y + 2.1); c.quadraticCurveTo(x - 2.3, y + 2.0, x - 2.6, y + 0.6); c.closePath();
  c.fillStyle = g; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.5; c.stroke();
  c.beginPath(); c.moveTo(x - 0.4, y + 2.3); c.quadraticCurveTo(x + 1.4, y + 2.9, x + 2.4, y + 2.2); c.strokeStyle = 'rgba(90,45,20,0.22)'; c.lineWidth = 0.55; c.stroke(); // jaw shadow
  E(c, x - 0.5, y + 0.4, 0.62, 0.9, shade(sk, -0.2), 'rgba(80,40,20,0.4)', 0.25); // ear
  const vis = gear !== 'visor';
  if (vis) {
    E(c, x + 1.85, y - 0.25, 0.42, 0.34, '#f4efe6'); C(c, x + 2.0, y - 0.22, 0.27, '#2a1a10'); C(c, x + 2.06, y - 0.3, 0.08, '#fff'); // eye
    L(c, x + 1.3, y - 0.95, x + 2.55, y - 1.0, shade(o.hair, -0.1), 0.42); // brow
    L(c, x + 2.25, y + 1.6, x + 2.9, y + 1.52, '#9a5a40', 0.35); // mouth
    C(c, x + 1.7, y + 0.95, 0.5, 'rgba(220,110,90,0.18)'); // cheek
  }
  if (o.beard && vis) { c.beginPath(); c.moveTo(x + 0.2, y + 1.1); c.quadraticCurveTo(x + 0.5, y + 3.0, x + 2.0, y + 2.85); c.quadraticCurveTo(x + 2.85, y + 2.5, x + 2.8, y + 1.85); c.lineTo(x + 2.25, y + 1.95); c.quadraticCurveTo(x + 1.3, y + 1.9, x + 0.9, y + 1.0); c.closePath(); c.fillStyle = shade(o.hair, 0.12); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 0.25; c.stroke(); }
  hat2(c, o, x, y, gear, col);
}
function hairCap(c, o, x, y, wild) {
  c.beginPath(); c.moveTo(x + 2.5, y - 1.3); c.quadraticCurveTo(x + 2.6, y - 3.2, x + 0.2, y - 3.45); c.quadraticCurveTo(x - 3.0, y - 3.3, x - 3.0, y + 0.2);
  c.quadraticCurveTo(x - 2.9, y + (wild ? 3.4 : 1.6), x - 1.6, y + (wild ? 2.6 : 1.4)); c.quadraticCurveTo(x - 1.5, y - 0.6, x - 0.2, y - 1.7); c.quadraticCurveTo(x + 1.2, y - 1.9, x + 2.5, y - 1.3); c.closePath();
  const g = c.createLinearGradient(x - 2, y - 3.5, x + 1, y + 1); g.addColorStop(0, shade(o.hair, 0.25)); g.addColorStop(1, shade(o.hair, -0.2));
  c.fillStyle = g; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.4; c.stroke();
  for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(x + 1.6 - i * 1.1, y - 3.0 + i * 0.15); c.quadraticCurveTo(x - 0.6 - i * 0.9, y - 2.6 + i * 0.4, x - 1.8 - i * 0.3, y - 0.8 + i * 0.6); c.strokeStyle = 'rgba(255,255,255,0.14)'; c.lineWidth = 0.22; c.stroke(); }
  if (wild) for (let i = 0; i < 4; i++) L(c, x - 2.6 + i * 0.3, y + 0.5 + i * 0.6, x - 3.5 + i * 0.2, y + 1.2 + i * 0.7, shade(o.hair, -0.1), 0.45);
}
function hat2(c, o, x, y, gear, col) {
  const hc = o.hatC || '#3a2c1e';
  const dome = (r1, r2, cy, fill, m, out) => { c.beginPath(); c.ellipse(x, y + cy, r1, r2, 0, Math.PI, 0); c.closePath(); fillShape(c, fill, m, [x - r1, y + cy - r2, x + r1, y + cy], out || 0.45); };
  switch (gear) {
    case 'hair': hairCap(c, o, x, y); break;
    case 'wild': hairCap(c, o, x, y, true); break;
    case 'band': hairCap(c, o, x, y); { const b = o.band || col; c.beginPath(); c.moveTo(x - 2.9, y - 1.0); c.quadraticCurveTo(x, y - 2.6, x + 2.7, y - 1.6); c.strokeStyle = shade(b, -0.35); c.lineWidth = 1.1; c.stroke(); c.strokeStyle = b; c.lineWidth = 0.75; c.stroke(); L(c, x - 2.9, y - 1.0, x - 4.4, y + 0.6, b, 0.6); L(c, x - 2.9, y - 1.0, x - 4.0, y + 1.6, shade(b, -0.15), 0.5); } break;
    case 'hood': { c.beginPath(); c.moveTo(x + 0.9, y + 3.1); c.quadraticCurveTo(x + 1.5, y + 0.6, x + 1.25, y - 0.4); c.quadraticCurveTo(x + 1.7, y - 2.0, x + 2.9, y - 2.2); c.quadraticCurveTo(x + 2.2, y - 4.4, x - 0.3, y - 4.2); c.quadraticCurveTo(x - 3.6, y - 3.6, x - 3.5, y - 0.6); c.quadraticCurveTo(x - 3.6, y + 2.6, x - 2.8, y + 3.6); c.closePath(); fillShape(c, o.hatC && o.hatC !== '#3a2c1e' ? o.hatC : '#6a4e2e', 'C', [x - 4, y - 4.6, x + 3.2, y + 3.6], 0.45); } break;
    case 'cap': if (!o.cap2) hairCap(c, o, x, y); dome(2.95, 2.3, -1.2, hc, 'C'); P(c, [[x + 1.0, y - 1.5], [x + 4.2, y - 1.15], [x + 4.0, y - 0.7], [x + 0.9, y - 0.9]], shade(hc, -0.25), OUT, 0.35); C(c, x - 0.1, y - 3.4, 0.4, shade(hc, -0.2)); if (o.cap2) { L(c, x - 2.8, y - 1.6, x + 1, y - 1.7, col, 0.7); } break;
    case 'straw': hairCap(c, o, x, y); { c.beginPath(); c.ellipse(x + 0.3, y - 1.5, 5.4, 1.25, -0.05, 0, TAU); fillShape(c, hc, 'S', [x - 5, y - 2.8, x + 5.7, y - 0.2], 0.4); dome(2.6, 2.3, -1.9, shade(hc, 0.06), 'S'); L(c, x - 2.5, y - 2.1, x + 2.6, y - 2.2, shade(col, -0.1), 0.6); } break;
    case 'fur': { c.beginPath(); c.moveTo(x - 3.2, y - 0.6); c.quadraticCurveTo(x - 3.6, y - 5.6, x + 0.1, y - 5.8); c.quadraticCurveTo(x + 3.5, y - 5.6, x + 3.1, y - 0.9); c.quadraticCurveTo(x, y - 1.8, x - 3.2, y - 0.6); c.closePath(); fillShape(c, hc, 'F', [x - 3.6, y - 6, x + 3.5, y - 0.6], 0.45); c.beginPath(); c.moveTo(x - 3.3, y - 0.4); c.quadraticCurveTo(x, y - 1.9, x + 3.2, y - 0.8); c.strokeStyle = shade(hc, 0.25); c.lineWidth = 1.1; c.stroke(); } break;
    case 'bronze': { hairCap(c, o, x, y); c.beginPath(); c.moveTo(x - 2.9, y + 1.4); c.quadraticCurveTo(x - 3.4, y - 3.6, x + 0.2, y - 3.7); c.quadraticCurveTo(x + 3.2, y - 3.5, x + 3.0, y - 0.9); c.lineTo(x + 1.6, y - 0.6); c.lineTo(x + 1.5, y + 1.7); c.lineTo(x + 0.3, y + 1.8); c.lineTo(x - 0.3, y - 0.4); c.lineTo(x - 1.6, y + 1.6); c.closePath(); fillShape(c, '#d1a443', 'P', [x - 3.4, y - 3.7, x + 3.2, y + 1.8], 0.5);
      // horsehair crest in the team colour
      c.beginPath(); c.moveTo(x + 1.6, y - 3.5); c.quadraticCurveTo(x - 0.6, y - 7.2, x - 4.8, y - 4.4); c.quadraticCurveTo(x - 2.2, y - 5.2, x - 2.4, y - 3.4); c.closePath(); fillShape(c, o.hero ? shade(col, 0.1) : col, 'C', [x - 4.8, y - 7.2, x + 1.6, y - 3.4], 0.4); for (let i = 0; i < 4; i++) L(c, x + 0.9 - i * 1.3, y - 4.0 - (i < 2 ? i * 0.9 : (3 - i) * 0.9), x - 0.2 - i * 1.2, y - 3.2, 'rgba(0,0,0,0.25)', 0.25); } break;
    case 'steel': { c.beginPath(); c.moveTo(x - 3.0, y + 1.0); c.quadraticCurveTo(x - 3.3, y - 3.8, x + 0.1, y - 3.9); c.quadraticCurveTo(x + 3.3, y - 3.7, x + 3.0, y - 0.4); c.lineTo(x - 0.2, y - 0.7); c.lineTo(x - 0.5, y + 1.4); c.closePath(); fillShape(c, '#a8b1ba', 'P', [x - 3.3, y - 3.9, x + 3.2, y + 1.4], 0.5); P(c, [[x + 2.3, y - 1.0], [x + 2.9, y - 1.0], [x + 2.9, y + 1.3], [x + 2.4, y + 1.2]], '#7d868f', OUT, 0.3); L(c, x - 3.0, y - 0.8, x + 2.9, y - 0.6, '#5d656d', 0.5); for (let i = -2; i <= 2; i++) C(c, x + i * 1.2, y - 0.7, 0.18, '#e6edf3'); if (o.hero) { c.beginPath(); c.moveTo(x - 0.4, y - 3.8); c.quadraticCurveTo(x - 2.4, y - 7.8, x - 5.4, y - 6.4); c.quadraticCurveTo(x - 2.8, y - 5.6, x - 2.4, y - 3.4); c.closePath(); fillShape(c, col, 'C', [x - 5.4, y - 7.8, x, y - 3.4], 0.4); } } break;
    case 'tricorn': hairCap(c, o, x, y); { P(c, [[x - 4.4, y - 1.6], [x - 1.2, y - 4.7], [x + 1.6, y - 4.6], [x + 4.4, y - 1.4], [x + 0.6, y - 2.4], [x - 1.6, y - 2.2]], '#23201c', OUT, 0.4); L(c, x - 4.2, y - 1.7, x + 4.2, y - 1.5, o.hero ? '#e8c25a' : '#f2efe6', 0.5); C(c, x + 1.1, y - 3.0, 0.65, col, OUT, 0.25); if (o.hero) { c.beginPath(); c.moveTo(x - 0.8, y - 4.4); c.quadraticCurveTo(x - 3, y - 7.4, x - 5.2, y - 5.4); c.quadraticCurveTo(x - 2.6, y - 5.4, x - 1.6, y - 4.0); c.closePath(); fillShape(c, '#f2efe6', 'C', [x - 5.2, y - 7.4, x, y - 4], 0.35); } } break;
    case 'helmet': { dome(3.35, 3.0, -0.6, '#56633e', 'L', 0.5); L(c, x - 3.4, y - 0.6, x + 3.5, y - 0.55, '#2a3220', 0.8); L(c, x - 2.6, y - 2.0, x + 1.0, y - 2.1, o.band || col, 0.6); L(c, x + 0.6, y - 0.4, x + 1.6, y + 2.4, '#3a3a2a', 0.3); } break;
    case 'visor': { C(c, x, y - 0.3, 3.4, null); c.beginPath(); c.arc(x, y - 0.3, 3.45, 0, TAU); fillShape(c, '#eef3f8', 'P', [x - 3.5, y - 3.8, x + 3.5, y + 3.1], 0.5); c.beginPath(); c.moveTo(x + 0.3, y - 1.8); c.quadraticCurveTo(x + 3.7, y - 2.0, x + 3.4, y + 0.8); c.quadraticCurveTo(x + 2.0, y + 1.6, x + 0.2, y + 0.9); c.closePath(); const vg = c.createLinearGradient(x, y - 2, x + 3, y + 1); vg.addColorStop(0, '#9ff4ff'); vg.addColorStop(1, '#1b7f93'); c.fillStyle = vg; c.fill(); c.strokeStyle = '#155f6e'; c.lineWidth = 0.35; c.stroke(); L(c, x + 1.0, y - 1.2, x + 2.6, y - 1.3, 'rgba(255,255,255,0.8)', 0.35); c.beginPath(); c.arc(x, y - 0.3, 3.0, Math.PI * 1.05, Math.PI * 1.6); c.strokeStyle = col; c.lineWidth = 0.9; c.stroke(); } break;
    case 'hard': hairCap(c, o, x, y); dome(3.2, 2.7, -1.0, '#f0c020', 'P', 0.5); P(c, [[x - 3.6, y - 1.0], [x + 4.0, y - 1.0], [x + 3.8, y - 0.4], [x - 3.4, y - 0.45]], '#c99a10', OUT, 0.3); L(c, x - 0.2, y - 3.6, x + 0.4, y - 1.2, '#d8a810', 0.7); break;
    default: hairCap(c, o, x, y);
  }
}
// ---- held things: tools and weapons; H = the hand that grips, W = the direction (same angle rule as limbs) ----
function along(H, W, d) { return [H[0] + Math.sin(W) * d, H[1] + Math.cos(W) * d]; }
function side(Pt, W, d) { return [Pt[0] + Math.sin(W + Math.PI / 2) * d, Pt[1] + Math.cos(W + Math.PI / 2) * d]; }
function shaft(c, a, b, col, w) { limb2(c, a, b, w, w * 0.9, col, null); L(c, lerpP(a, b, 0.1)[0], lerpP(a, b, 0.1)[1], lerpP(a, b, 0.9)[0], lerpP(a, b, 0.9)[1], 'rgba(255,240,210,0.18)', w * 0.25); }
function metalPoly(c, pts, col) { pathPts(c, pts); fillShape(c, col, 'P', bboxOf(pts), 0.4); }
const STONE_T = '#8d8a82', BRONZE_T = '#d1a44a', IRON_T = '#a9b1b8', STEEL_T = '#c6ced6';
function toolMetal(e) { return e <= 0 ? STONE_T : e === 1 ? BRONZE_T : e <= 3 ? IRON_T : STEEL_T; }
function lash(c, Pt, W) { for (let i = -1; i <= 1; i++) { const p = along(Pt, W, i * 0.45); const a = side(p, W, -0.9), b = side(p, W, 0.9); L(c, a[0], a[1], b[0], b[1], '#a07a4a', 0.35); } }
function drawTool(c, act, e, H, W) {
  const wood = e >= 5 ? '#dfe6ee' : '#7a5432', lead = W - Math.PI / 2; // lead: the side that moves first in the swing
  const len = act === 'build' ? 6.5 : act === 'farm' ? 12 : 10.5;
  shaft(c, along(H, W, -1.6), along(H, W, len), wood, act === 'build' ? 1.0 : 1.05);
  const T = along(H, W, len - 0.6), m = toolMetal(e);
  const ld = (p, d) => [p[0] + Math.sin(lead) * d, p[1] + Math.cos(lead) * d];
  if (act === 'wood') { // axe: a wedge on the leading side, a flat poll behind
    const a = along(T, W, 1.3), b = along(T, W, -1.3);
    const pts = e <= 0 ? [a, ld(a, 1.6), ld(along(T, W, 0.2), 2.8), ld(b, 1.6), b] : [along(T, W, 0.8), ld(along(T, W, 1.8), 3.0), ld(along(T, W, -1.9), 3.0), along(T, W, -0.8), ld(T, -1.0)];
    metalPoly(c, pts, m); if (e <= 0) lash(c, T, W); else { const e1 = ld(along(T, W, 1.8), 3.0), e2 = ld(along(T, W, -1.9), 3.0); L(c, e1[0], e1[1], e2[0], e2[1], e >= 5 ? '#57e8ff' : 'rgba(255,255,255,0.8)', 0.4); }
  } else if (act === 'stone' || act === 'gold' || act === 'iron') { // pick: a curved head, long point leading
    const p1 = ld(along(T, W, -1.2), 4.4), p2 = ld(along(T, W, -1.0), -3.2);
    c.beginPath(); c.moveTo(p1[0], p1[1]); c.quadraticCurveTo(along(T, W, 1.0)[0], along(T, W, 1.0)[1], p2[0], p2[1]); c.strokeStyle = OUT; c.lineWidth = 1.9; c.stroke(); c.strokeStyle = m; c.lineWidth = 1.2; c.stroke(); c.strokeStyle = 'rgba(255,255,255,0.45)'; c.lineWidth = 0.35; c.stroke();
    if (e <= 0) lash(c, T, W);
  } else if (act === 'farm') { // hoe: a flat blade turned toward the ground
    const b1 = ld(along(T, W, 0.2), 0.2), b2 = ld(along(T, W, -0.4), 3.2), b3 = ld(along(T, W, -1.8), 3.0);
    metalPoly(c, [T, b1, b2, b3, along(T, W, -1.2)], m);
  } else { // mallet / hammer: a heavy block across the handle
    const a = ld(T, 1.9), b = ld(T, -1.5);
    limb2(c, a, b, 2.0, 2.0, e <= 0 ? '#8a6a44' : m, e <= 0 ? 'L' : 'P');
  }
}
function smear(c, S, W0, W1, r, col) {
  c.save(); c.globalAlpha = 0.28; c.beginPath();
  const n = 8; for (let i = 0; i <= n; i++) { const p = along(S, W0 + (W1 - W0) * i / n, r); if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }
  for (let i = n; i >= 0; i--) { const p = along(S, W0 + (W1 - W0) * i / n, r * (0.82 + 0.1 * i / n)); c.lineTo(p[0], p[1]); }
  c.closePath(); c.fillStyle = col || '#ffffff'; c.fill(); c.restore();
}
function flash(c, Pt, r, col) {
  const g = c.createRadialGradient(Pt[0], Pt[1], 0, Pt[0], Pt[1], r); g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, col || '#ffd35a'); g.addColorStop(1, 'rgba(255,160,40,0)');
  c.fillStyle = g; c.beginPath(); c.arc(Pt[0], Pt[1], r, 0, TAU); c.fill();
}
function puff(c, Pt, r) { for (let i = 0; i < 3; i++) C(c, Pt[0] - i * r * 0.7, Pt[1] - i * r * 0.25, r * (0.7 + i * 0.25), 'rgba(225,225,220,' + (0.55 - i * 0.14) + ')'); }
function blade(c, kind, H, W, e, col) {
  if (kind === 'club') { const t = along(H, W, 8.5); limb2(c, along(H, W, -1.4), t, 1.1, 2.3, '#6e4b2a', 'L'); C(c, t[0], t[1], 1.6, '#7a5232', OUT, 0.4); C(c, along(H, W, 5)[0], along(H, W, 5)[1], 0.4, '#4a3220'); return; }
  if (kind === 'halberd') {
    shaft(c, along(H, W, -6), along(H, W, 16), '#6e4b2a', 1.05);
    const T = along(H, W, 14.2), lead = W - Math.PI / 2, ld = (p, d) => [p[0] + Math.sin(lead) * d, p[1] + Math.cos(lead) * d];
    metalPoly(c, [along(T, W, 1.6), ld(along(T, W, 2.4), 3.0), ld(along(T, W, -1.6), 3.1), along(T, W, -1.0)], IRON_T);
    metalPoly(c, [along(T, W, 1.4), along(T, W, 4.6), side(along(T, W, 1.6), W, 0.5)], IRON_T);
    metalPoly(c, [along(T, W, 0.6), ld(along(T, W, 0.2), -2.4), along(T, W, -0.4)], IRON_T);
    return;
  }
  const grip = e === 1 ? '#6a4a2a' : '#3a2a1a';
  limb2(c, along(H, W, -1.6), along(H, W, 1.0), 1.0, 1.0, grip, 'L');
  C(c, along(H, W, -1.8)[0], along(H, W, -1.8)[1], 0.6, kind === 'esword' ? '#c3cfdb' : '#c8a24a', OUT, 0.3);
  const g1 = side(along(H, W, 1.0), W, 1.7), g2 = side(along(H, W, 1.0), W, -1.7);
  limb2(c, g1, g2, 0.7, 0.7, kind === 'esword' ? '#c3cfdb' : e === 1 ? BRONZE_T : '#c8a24a', 'P');
  if (kind === 'esword') {
    const a = along(H, W, 1.4), b = along(H, W, 11.5);
    c.save(); c.globalAlpha = 0.35; limb2(c, a, b, 2.8, 2.2, '#57e8ff', null); c.restore();
    limb2(c, a, b, 1.1, 0.8, '#e8fdff', null); return;
  }
  const len = kind === 'dagger' ? 4.5 : kind === 'swordB' ? 8.5 : kind === 'sabre' ? 10 : 10.5, mc = kind === 'swordB' ? BRONZE_T : STEEL_T;
  const base = along(H, W, 1.0), tip = along(H, W, len + 1);
  let pts;
  if (kind === 'swordB') pts = [side(base, W, 0.5), side(along(H, W, 6.5), W, 1.05), tip, side(along(H, W, 6.5), W, -1.05), side(base, W, -0.5)];
  else if (kind === 'sabre') { const cv = W + 0.18; const t2 = along(along(H, W, 5.5), cv, 5.2); pts = [side(base, W, 0.55), side(along(H, W, 5.5), W, 0.7), t2, side(along(H, W, 5.5), W, -0.35), side(base, W, -0.45)]; }
  else pts = [side(base, W, 0.62), side(along(H, W, len - 1.2), W, 0.48), tip, side(along(H, W, len - 1.2), W, -0.48), side(base, W, -0.62)];
  metalPoly(c, pts, mc);
  if (kind !== 'dagger') { const f1 = along(H, W, 1.6), f2 = along(H, W, len - 1.6); L(c, f1[0], f1[1], f2[0], f2[1], 'rgba(60,60,70,0.35)', 0.25); }
}
function spearW(c, kind, H, W, e) {
  const back = kind === 'pike' ? 9 : kind === 'sarissa' ? 8 : 6, fwd = kind === 'pike' ? 18 : kind === 'sarissa' ? 16 : kind === 'ilance' ? 12 : 13;
  const wood = kind === 'ilance' ? '#dfe6ee' : '#6e4b2a';
  shaft(c, along(H, W, -back), along(H, W, fwd), wood, kind === 'pike' || kind === 'sarissa' ? 0.95 : 1.0);
  const T = along(H, W, fwd);
  if (kind === 'ilance') { const t = along(T, W, 3.5); metalPoly(c, [side(T, W, 0.9), t, side(T, W, -0.9)], '#c3cfdb'); C(c, t[0], t[1], 2.4, 'rgba(87,232,255,0.35)'); C(c, t[0], t[1], 0.8, '#e8fdff'); return; }
  const m = e <= 0 ? STONE_T : e === 1 ? BRONZE_T : IRON_T, t = along(T, W, 3.6);
  metalPoly(c, [side(along(T, W, 0.3), W, 0.4), side(along(T, W, 1.6), W, 0.95), t, side(along(T, W, 1.6), W, -0.95), side(along(T, W, 0.3), W, -0.4)], m);
  if (e <= 0) lash(c, along(T, W, 0.2), W); else { const s1 = along(T, W, 0.2), s2 = along(T, W, -0.6); limb2(c, s1, s2, 1.0, 1.0, shade(m, -0.15), 'P'); }
  if (e === 1) { const b = along(H, W, -back); C(c, b[0], b[1], 0.65, BRONZE_T, OUT, 0.3); }
}
// guns: B = the butt against the shoulder, W = where it points
function gunW(c, kind, B, W, e, loaded) {
  if (kind === 'xbow') {
    limb2(c, B, along(B, W, 9.5), 1.5, 1.2, '#6a4826', 'L');
    const P0 = along(B, W, 7.8), t1 = side(along(P0, W, -0.8), W, 3.6), t2 = side(along(P0, W, -0.8), W, -3.6);
    c.beginPath(); c.moveTo(t1[0], t1[1]); c.quadraticCurveTo(along(P0, W, 0.8)[0], along(P0, W, 0.8)[1], t2[0], t2[1]); c.strokeStyle = OUT; c.lineWidth = 1.5; c.stroke(); c.strokeStyle = '#8a8f96'; c.lineWidth = 0.9; c.stroke();
    const nk = loaded ? along(B, W, 4.6) : along(P0, W, -0.2);
    L(c, t1[0], t1[1], nk[0], nk[1], '#eee', 0.3); L(c, nk[0], nk[1], t2[0], t2[1], '#eee', 0.3);
    if (loaded) { const a = along(B, W, 4.6), b = along(B, W, 10.5); L(c, a[0], a[1], b[0], b[1], '#5a3d22', 0.55); }
    return along(B, W, 10);
  }
  if (kind === 'tube') {
    const a = along(B, W, -6.5), b = along(B, W, 7);
    limb2(c, a, b, 2.4, 2.4, '#4a5438', 'L'); limb2(c, along(B, W, -1), along(B, W, 0.6), 2.9, 2.9, '#3a4430', null);
    const gp = side(along(B, W, 1.6), W, -1.8); L(c, along(B, W, 1.6)[0], along(B, W, 1.6)[1], gp[0], gp[1], '#2a2a20', 0.8);
    if (loaded) { const w1 = along(b, W, 0.2), w2 = along(b, W, 2.6); metalPoly(c, [side(w1, W, 1.0), w2, side(w1, W, -1.0)], '#7a3a22'); }
    return along(b, W, 1.5);
  }
  const L1 = kind === 'musket' ? 15 : kind === 'rifle' ? 12 : kind === 'smg' ? 9 : kind === 'pistol' ? 4 : 11.5;
  if (kind === 'pistol') { limb2(c, B, along(B, W, 3.8), 1.0, 0.8, '#2a2a2a', 'P'); const g = side(along(B, W, 0.6), W, -1.6); L(c, along(B, W, 0.5)[0], along(B, W, 0.5)[1], g[0], g[1], '#5a3d22', 0.9); return along(B, W, 4.3); }
  if (kind === 'lrifle') {
    limb2(c, B, along(B, W, L1), 1.7, 1.2, '#d8e0e8', 'P');
    const s1 = along(B, W, 3), s2 = along(B, W, L1 - 1); L(c, s1[0], s1[1], s2[0], s2[1], '#38d7f0', 0.45);
    const m1 = side(along(B, W, 5), W, -1.0), m2 = side(along(B, W, 6.5), W, -2.0); L(c, m1[0], m1[1], m2[0], m2[1], '#8a96a2', 1.0);
    return along(B, W, L1 + 0.4);
  }
  // wooden stock, then the metal barrel
  const stockEnd = kind === 'musket' ? 7 : kind === 'smg' ? 3 : 4.5, wood = kind === 'smg' || kind === 'rifle' && e >= 4 ? '#3a3a30' : '#6a4826';
  limb2(c, B, along(B, W, stockEnd), 1.9, 1.3, wood, kind === 'musket' ? 'L' : 'L');
  limb2(c, along(B, W, stockEnd - 0.4), along(B, W, L1), kind === 'musket' ? 0.75 : 0.95, kind === 'musket' ? 0.7 : 0.85, '#3d3d40', 'P');
  if (kind === 'rifle' || kind === 'smg') { const m1 = side(along(B, W, stockEnd + 1.2), W, -0.6), m2 = side(along(B, W, stockEnd + 1.9), W, -2.6); limb2(c, m1, m2, 0.9, 0.8, '#2a2a2a', null); }
  if (kind === 'musket') { const lk = along(B, W, 6.6); C(c, lk[0], lk[1], 0.45, '#8a8f96'); }
  return along(B, W, L1 + 0.3);
}
function bowW(c, H, W, pull) { // the bow in the hand at H, aimed along W; pull = where the string is drawn to (or null)
  const t1 = side(H, W, 6.2), t2 = side(H, W, -6.2), mid = along(H, W, 2.4);
  c.beginPath(); c.moveTo(t1[0], t1[1]); c.quadraticCurveTo(mid[0] + (t1[0] - H[0]) * 0.15, mid[1] + (t1[1] - H[1]) * 0.15, H[0], H[1]); c.quadraticCurveTo(mid[0] + (t2[0] - H[0]) * 0.15, mid[1] + (t2[1] - H[1]) * 0.15, t2[0], t2[1]);
  c.strokeStyle = OUT; c.lineWidth = 1.6; c.stroke(); c.strokeStyle = '#8a5e32'; c.lineWidth = 1.0; c.stroke(); c.strokeStyle = 'rgba(255,230,190,0.35)'; c.lineWidth = 0.3; c.stroke();
  const s = pull || along(H, W, -0.6);
  L(c, t1[0], t1[1], s[0], s[1], '#efe8d8', 0.3); L(c, s[0], s[1], t2[0], t2[1], '#efe8d8', 0.3);
  if (pull) { const tip = along(H, W, 2.2); L(c, s[0], s[1], tip[0], tip[1], '#6a4826', 0.5); metalPoly(c, [side(tip, W, 0.5), along(tip, W, 1.3), side(tip, W, -0.5)], IRON_T); L(c, s[0], s[1], along(s, W, 1.2)[0], along(s, W, 1.2)[1], '#e8e2d0', 0.8); }
}
function staffW(c, H, W, kind, e, glow) {
  const top = along(H, W, 8), bot = along(H, W, -9.5), wood = kind === 'prp' && e >= 4 ? '#8a8f96' : '#6e4b2a';
  shaft(c, bot, top, wood, 0.95);
  const col = kind === 'prp' ? (e >= 5 ? '#57e8ff' : e === 4 ? '#9fd8ff' : '#b48cff') : '#ffd86a';
  const p = along(top, W, 1.2), r = 1.4 + glow * 1.6;
  const g = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 2.2); g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, col); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.beginPath(); c.arc(p[0], p[1], r * 2.2, 0, TAU); c.fill();
  C(c, p[0], p[1], 1.0, shade(col, 0.4), OUT, 0.3);
  if (kind === 'prs' && e <= 1) { L(c, top[0], top[1], top[0] - 1.2, top[1] + 1.6, '#e8e2d0', 0.5); L(c, top[0], top[1], top[0] + 1.0, top[1] + 1.8, '#c4172b', 0.4); } // feathers on a shaman's staff
}
function shield2(c, kind, Pt, col, e, hero) {
  if (kind === 'round') {
    const g = c.createRadialGradient(Pt[0] - 1.4, Pt[1] - 1.6, 0.4, Pt[0], Pt[1], 5.4); g.addColorStop(0, shade(col, 0.35)); g.addColorStop(1, shade(col, -0.3));
    c.beginPath(); c.ellipse(Pt[0], Pt[1], 3.7, 5.0, 0, 0, TAU); c.fillStyle = g; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.6; c.stroke();
    c.beginPath(); c.ellipse(Pt[0], Pt[1], 3.15, 4.4, 0, 0, TAU); c.strokeStyle = hero ? '#f4d478' : BRONZE_T; c.lineWidth = 0.8; c.stroke();
    c.beginPath(); c.ellipse(Pt[0] + 0.2, Pt[1], 1.1, 1.4, 0, 0, TAU); fillShape(c, BRONZE_T, 'P', [Pt[0] - 1, Pt[1] - 1.4, Pt[0] + 1.3, Pt[1] + 1.4], 0.35);
    return;
  }
  if (kind === 'big') { // hoplite aspis
    const g = c.createRadialGradient(Pt[0] - 2, Pt[1] - 2, 0.5, Pt[0], Pt[1], 7); g.addColorStop(0, shade(BRONZE_T, 0.3)); g.addColorStop(1, shade(BRONZE_T, -0.35));
    c.beginPath(); c.ellipse(Pt[0], Pt[1], 4.5, 6.6, 0, 0, TAU); c.fillStyle = g; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.6; c.stroke();
    c.beginPath(); c.ellipse(Pt[0], Pt[1], 3.4, 5.3, 0, 0, TAU); c.fillStyle = col; c.fill();
    P(c, [[Pt[0] - 0.4, Pt[1] - 3.2], [Pt[0] + 1.6, Pt[1]], [Pt[0] - 0.4, Pt[1] + 3.2], [Pt[0] - 2.2, Pt[1]]], '#f2efe6');
    return;
  }
  if (kind === 'energy') { c.save(); c.globalAlpha = 0.45; c.beginPath(); c.ellipse(Pt[0], Pt[1], 3.2, 5.6, 0, 0, TAU); c.fillStyle = '#9ff4ff'; c.fill(); c.restore(); c.beginPath(); c.ellipse(Pt[0], Pt[1], 3.2, 5.6, 0, 0, TAU); c.strokeStyle = col; c.lineWidth = 0.6; c.stroke(); return; }
  // kite / heater shield with the team colour quartered
  const pts = [[Pt[0] - 3.2, Pt[1] - 5.2], [Pt[0] + 3.0, Pt[1] - 5.2], [Pt[0] + 3.1, Pt[1] + 0.8], [Pt[0] - 0.1, Pt[1] + 6.4], [Pt[0] - 3.3, Pt[1] + 0.8]];
  pathPts(c, pts); fillShape(c, col, 'C', bboxOf(pts), 0.6);
  c.save(); pathPts(c, pts); c.clip(); c.fillStyle = '#f2efe6'; c.fillRect(Pt[0] - 0.7, Pt[1] - 6, 1.4, 13); c.fillRect(Pt[0] - 4, Pt[1] - 2.4, 8, 1.4); c.restore();
  pathPts(c, pts); c.strokeStyle = hero ? '#f4d478' : '#8d949b'; c.lineWidth = 0.7; c.stroke();
}
// which weapon a soldier carries
function weaponKind(r, e) {
  if (r === 'inf') return ['club', 'swordB', 'sword', 'halberd', 'rifle', 'esword'][e];
  if (r === 'pik') return ['spear', 'spear', 'sarissa', 'pike', 'tube', 'ilance'][e];
  if (r === 'rng') return ['sling', 'bow', 'xbow', 'musket', 'smg', 'lrifle'][e];
  if (r === 'hro') return [null, 'swordB', 'sword', 'sabre', 'pistol', 'esword'][e] || 'sword';
  if (r === 'spy') return 'dagger';
  if (r === 'prs') return e >= 4 ? 'medic' : 'staff';
  if (r === 'prp') return 'staff';
  return 'club';
}
function shieldKind(r, e) {
  if (r === 'inf') return e === 1 ? 'round' : e === 2 ? 'kite' : e === 5 ? 'energy' : null;
  if (r === 'pik') return e === 1 ? 'big' : e === 2 ? 'round' : null;
  if (r === 'hro') return e === 1 ? 'round' : e === 2 ? 'kite' : null;
  return null;
}
const WCLASS = { club: 'swing', swordB: 'swing', sword: 'swing', sabre: 'swing', esword: 'swing', dagger: 'swing', halberd: 'chop', spear: 'thrust', sarissa: 'thrust', pike: 'thrust', ilance: 'gun', rifle: 'gun', smg: 'gun', musket: 'gun', lrifle: 'gun', xbow: 'gun', pistol: 'pistol', tube: 'tube', bow: 'bow', sling: 'sling', staff: 'staff', medic: 'medic' };

// ---- poses ----
function gaitLegs(ph, amp, crouch) {
  const f = ph * TAU, cr = crouch || 0;
  const l = q => [amp * Math.sin(q) + 0.04 + cr * 0.5, 0.07 + cr + 1.05 * (amp / 0.45) * bump(q, -0.35, 0.62) + 0.2 * bump(q, 2.2, 0.4), 0.55 * bump(q, -0.95, 0.4) + 0.12 * bump(q, 0.2, 0.5) - 0.3 * bump(q, 1.6, 0.35)];
  return [l(f), l(f + Math.PI)];
}
function stanceLegs(lunge, crouch) {
  const u = lunge || 0, k = crouch || 0;
  return [[0.12 + 0.42 * u + k * 0.75, 0.06 + 0.5 * u + k * 1.5, 0], [-0.12 - 0.32 * u + k * 0.55, 0.06 + 0.12 * u + k * 1.35, 0]];
}
const KF_WORK = {
  wood: [{ a: 3.4, e: 0.35, lean: -0.1, k: 0.04, off: 0.2 }, { a: 2.7, e: 0.25, lean: 0.03, k: 0.07, off: 0.2 }, { a: 1.45, e: 0.08, lean: 0.2, k: 0.13, off: 0.12 }, { a: 1.2, e: 0.5, lean: 0.14, k: 0.11, off: 0.3 }],
  stone: [{ a: 3.5, e: 0.55, lean: -0.08, k: 0.03, off: 0.45 }, { a: 2.6, e: 0.18, lean: 0.12, k: 0.08, off: 0.25 }, { a: 0.8, e: 0.06, lean: 0.34, k: 0.16, off: -0.3 }, { a: 1.15, e: 0.6, lean: 0.26, k: 0.13, off: 0.1 }],
  farm: [{ a: 2.9, e: 0.35, lean: 0.04, k: 0.05, off: 0.3 }, { a: 2.0, e: 0.15, lean: 0.16, k: 0.09, off: 0.05 }, { a: 0.85, e: 0.1, lean: 0.32, k: 0.15, off: -0.35 }, { a: 0.4, e: 0.55, lean: 0.24, k: 0.12, off: -0.25 }],
  build: [{ a: 2.75, e: 1.05, lean: 0.22, k: 0.34, off: 0.35 }, { a: 2.05, e: 0.6, lean: 0.26, k: 0.36, off: 0.3 }, { a: 1.25, e: 0.15, lean: 0.33, k: 0.38, off: 0.15 }, { a: 1.6, e: 0.55, lean: 0.29, k: 0.37, off: 0.3 }],
  food: [{ a: 1.15, e: 0.35, lean: 0.44, k: 0.17, off: 0 }, { a: 1.45, e: 0.1, lean: 0.5, k: 0.19, off: 0 }, { a: 0.85, e: 0.95, lean: 0.44, k: 0.17, off: 0 }, { a: 0.25, e: 1.7, lean: 0.38, k: 0.15, off: 0 }],
};
KF_WORK.gold = KF_WORK.iron = KF_WORK.stone;
const KF_ATK = {
  swing: [{ a: 3.15, e: 0.8, lean: -0.02, u: 0.12, off: 0.45 }, { a: 3.75, e: 1.0, lean: -0.1, u: 0.05, off: 0.5 }, { a: 1.45, e: 0.08, lean: 0.2, u: 0.6, off: 0.12 }, { a: 0.85, e: 0.35, lean: 0.14, u: 0.42, off: 0.2 }],
  chop: [{ a: 3.35, e: 0.6, lean: -0.06, u: 0.12, off: 0.3 }, { a: 3.8, e: 0.8, lean: -0.12, u: 0.05, off: 0.35 }, { a: 1.5, e: 0.1, lean: 0.22, u: 0.6, off: 0.08 }, { a: 1.1, e: 0.3, lean: 0.16, u: 0.45, off: 0.12 }],
  thrust: [{ dx: 1.0, dy: 3.5, lean: 0.02, u: 0.15 }, { dx: -0.8, dy: 3.7, lean: -0.07, u: 0.05 }, { dx: 7.2, dy: 2.4, lean: 0.24, u: 0.62 }, { dx: 4.2, dy: 3.0, lean: 0.14, u: 0.4 }],
  gun: [{ rec: 0, lean: 0.04 }, { rec: 0.08, lean: 0.04 }, { rec: 1, lean: -0.04 }, { rec: 0.4, lean: 0.01 }],
  sling: [{ a: 3.6, e: 0.3, lean: -0.06, u: 0.2 }, { a: 4.5, e: 0.2, lean: -0.1, u: 0.1 }, { a: 1.9, e: 0.1, lean: 0.18, u: 0.55 }, { a: 0.9, e: 0.35, lean: 0.12, u: 0.4 }],
  staff: [{ a: 2.3, e: 0.5, g: 0.5, lean: -0.02 }, { a: 2.8, e: 0.3, g: 0.8, lean: -0.06 }, { a: 3.0, e: 0.2, g: 1.3, lean: -0.08 }, { a: 2.6, e: 0.4, g: 0.9, lean: -0.04 }],
};
const DIE = [{ rot: 0.3, k: 0.45, a: 2.2, lean: -0.15 }, { rot: 0.95, k: 0.85, a: 2.9, lean: -0.1 }, { rot: 1.42, k: 0.35, a: 3.1, lean: 0 }, { rot: 1.57, k: 0.12, a: 3.3, lean: 0 }];

// build the pose and the things held for one frame
function personPose(d, o, pose, ph, act, col) {
  const r = d.role, e = d.e || 0, P = { lean: 0.02, legs: stanceLegs(0), head: 0, breath: 0, flap: 0 };
  const f = ph * TAU;
  if (pose === 'walk') {
    const spy = r === 'spy', carry = act === 'carry';
    P.legs = gaitLegs(ph, spy ? 0.38 : carry ? 0.36 : 0.45, spy ? 0.18 : 0); P.lean = spy ? 0.2 : carry ? 0.14 : 0.08; P.head = -P.lean * 0.5 + Math.sin(2 * f) * 0.02; P.flap = 0.45 + 0.15 * Math.sin(2 * f);
    P.swing = Math.sin(f); P.walk = true;
  } else if (pose === 'idle') {
    const b = Math.sin(f); P.breath = b; P.lean = 0.02 + b * 0.008; P.head = b * 0.02; P.flap = 0.05 + 0.04 * b; P.swing = 0;
  }
  const armFree = (sw, sgn) => ({ a: sgn * -0.4 * sw + 0.04, e: 0.28 + 0.42 * Math.max(0, sgn * -sw) });
  // ---------- workers ----------
  if (r === 'wrk') {
    if (pose === 'work' && KF_WORK[act]) {
      const k = kfAt(KF_WORK[act], ph);
      P.lean = k.lean; P.legs = act === 'food' ? stanceLegs(0.25, k.k) : stanceLegs(0.3, k.k); P.flap = 0.15;
      P.head = act === 'food' ? -0.25 : -k.lean * 0.4;
      if (act === 'food') { // reach into the bush, pull, drop into the basket on the hip
        P.armN = { a: k.a, e: k.e };
        P.armF = J => ({ T: rotP([-1.6, -3.4], J.lean, J.hip[0], J.hip[1]) });
        P.shield = (c, A) => { c.beginPath(); c.ellipse(A.H[0] - 0.6, A.H[1] + 1.4, 2.6, 1.9, 0, 0, TAU); fillShape(c, '#a2783e', 'S', [A.H[0] - 3.2, A.H[1] - 0.5, A.H[0] + 2, A.H[1] + 3.3], 0.45); for (const [dx, dy] of [[-1.2, -0.1], [0.3, -0.3], [-0.4, -0.7]]) C(c, A.H[0] + dx, A.H[1] + dy, 0.6, '#c4172b', 'rgba(60,0,0,0.5)', 0.2); };
        P.tool = (c, A) => { if (ph > 0.4 && ph < 0.95) C(c, A.H[0] + 0.5, A.H[1] + 0.6, 0.6, '#c4172b', 'rgba(60,0,0,0.5)', 0.2); };
        return P;
      }
      const W = k.a + k.e + k.off;
      P.armN = { a: k.a, e: k.e };
      P.armF = J => ({ T: along(J.AN.H, W, act === 'build' ? -1.2 : -2.8) });
      if (act === 'build') { // the far hand steadies a post while the near one hammers
        P.armF = J => ({ T: [J.hip[0] + 7.5, J.hip[1] + 3.2] });
        P.farItem = (c, A) => { const t = [A.H[0] + 0.3, A.H[1] - 2.2], b = [A.H[0] + 0.6, 0.2]; limb2(c, t, b, 1.6, 1.6, '#9a7442', 'L'); L(c, t[0] - 0.5, t[1] + 0.2, t[0] + 0.9, t[1] + 0.2, '#6e4b2a', 0.35); };
      }
      P.tool = (c, A) => { drawTool(c, act, e, A.H, W); if (ph > 0.3 && ph < 0.56) smear(c, A.S, W + 0.9, W, act === 'build' ? 9 : 14, '#fff8e8'); };
      return P;
    }
    if (pose === 'walk' && act === 'carry') { // a load on the back: both hands hold it over the shoulder
      P.armN = J => ({ T: rotP([-0.6, -11.6], J.lean, J.hip[0], J.hip[1]) });
      P.armF = J => ({ T: rotP([-3.6, -9.8], J.lean, J.hip[0], J.hip[1]) });
      return P;
    }
    // idle and walking: the tool rests on the shoulder
    const sw = P.swing || 0;
    P.armN = { a: 0.1 + sw * 0.05, e: 2.5 };
    P.armF = armFree(sw, -1);
    const ta = act && KF_WORK[act] ? act : (e >= 1 && e <= 3 ? 'stone' : 'wood');
    P.tool = (c, A) => drawTool(c, ta, e, A.H, 4.3 + sw * 0.04);
    return P;
  }
  // ---------- soldiers, healers, prophets, spies, heroes ----------
  const wk = d.wk || weaponKind(r, e), cls = WCLASS[wk] || 'swing', sk = d.sk !== undefined ? d.sk : shieldKind(r, e), hero = !!o.hero;
  const sw = P.swing || 0;
  if (sk) { P.armF = { a: 0.9 + sw * 0.08, e: 0.75 }; P.shield = (c, A) => shield2(c, sk, [A.H[0] + 0.8, A.H[1] - 0.6], col, e, hero); }
  else P.armF = armFree(sw, -1);
  if (hero) P.back = (c, J) => { // the commander's standard behind the shoulders
    const b = rotP([-2.2, -2], J.lean, J.hip[0], J.hip[1]), t = [b[0] - 1.3, b[1] - 28];
    shaft(c, b, t, '#5a3d22', 0.7);
    const wv = Math.sin(f) * 0.8 + (pose === 'walk' ? 0.6 : 0);
    c.beginPath(); c.moveTo(t[0], t[1] + 0.5); c.quadraticCurveTo(t[0] - 3.5, t[1] - 0.2 + wv, t[0] - 7.5, t[1] + 1.0 + wv * 0.5); c.lineTo(t[0] - 7.0, t[1] + 6.2 + wv * 0.5); c.quadraticCurveTo(t[0] - 3.5, t[1] + 5.0 + wv, t[0], t[1] + 6.4); c.closePath();
    fillShape(c, col, 'C', [t[0] - 7.5, t[1], t[0], t[1] + 6.5], 0.5);
    c.strokeStyle = '#e8c25a'; c.lineWidth = 0.45; c.stroke();
    P_star(c, t[0] - 3.6, t[1] + 3.3 + wv * 0.6, 1.4, '#f4d478');
    C(c, t[0], t[1] - 0.4, 0.7, '#e8c25a', OUT, 0.3);
  };
  if (r === 'rng' && e >= 1 && e <= 2) P.back = (c, J) => { const b = rotP([-2.0, -9.6], J.lean, J.hip[0], J.hip[1]), t = rotP([-3.6, -2.6], J.lean, J.hip[0], J.hip[1]); limb2(c, b, t, 1.8, 2.2, '#6a4826', 'L'); for (let i = 0; i < 3; i++) { const p = lerpP(b, t, -0.05 + i * 0.03); L(c, p[0] + i * 0.4, p[1], p[0] + 0.6 + i * 0.4, p[1] - 2.4, e === 2 ? '#5a3d22' : '#e8e2d0', 0.45); } };
  if (pose === 'atk' || pose === 'idle' || pose === 'walk') {
    const atk = pose === 'atk';
    if (cls === 'swing' || cls === 'chop') {
      if (atk) {
        const k = kfAt(KF_ATK[cls], ph), W = k.a + k.e + k.off;
        P.lean = k.lean; P.legs = stanceLegs(k.u, 0.06); P.flap = 0.3 + k.u * 0.5; P.head = -k.lean * 0.3;
        P.armN = { a: k.a, e: k.e };
        if (cls === 'chop') P.armF = J => ({ T: along(J.AN.H, W, -4) });
        else if (!sk) P.armF = { a: -0.5 - k.u * 0.4, e: 0.5 };
        P.tool = (c, A) => { blade(c, wk, A.H, W, e, col); if (ph > 0.3 && ph < 0.56) smear(c, A.S, W + 1.0, W, cls === 'chop' ? 25 : wk === 'dagger' ? 13 : 19, wk === 'esword' ? '#9ff4ff' : '#ffffff'); };
      } else if (cls === 'chop') { // halberd upright beside the body
        P.armN = { a: 0.5 + sw * 0.05, e: 1.25 }; const W = Math.PI - 0.08 - sw * 0.03;
        P.tool = (c, A) => blade(c, wk, A.H, W, e, col);
      } else {
        P.armN = hero && pose === 'idle' ? { a: 0.55, e: 1.55 } : { a: 0.25 - sw * 0.12, e: 0.55 + Math.max(0, sw) * 0.2 };
        const W = hero && pose === 'idle' ? Math.PI - 0.05 : 2.55;
        P.tool = (c, A) => blade(c, wk, A.H, W + (hero && pose === 'idle' ? 0 : 0.0), e, col);
      }
      return P;
    }
    if (cls === 'thrust') {
      const over = r === 'pik' && e === 1; // hoplites strike overhand
      if (atk) {
        const k = kfAt(KF_ATK.thrust, ph), W = over ? 1.45 : 1.63;
        P.lean = k.lean; P.legs = stanceLegs(k.u, 0.08); P.flap = 0.3 + k.u * 0.4;
        P.armN = J => ({ T: [J.SN[0] + k.dx, J.SN[1] + (over ? k.dy - 6.2 : k.dy)] });
        if (!sk) P.armF = J => ({ T: along(J.AN.H, W, -5.2) });
        P.tool = (c, A) => spearW(c, wk, A.H, W, e);
      } else {
        P.armN = { a: 0.45 + sw * 0.05, e: 1.2 }; const W = Math.PI - 0.16 - sw * 0.03;
        P.tool = (c, A) => spearW(c, wk, A.H, W, e);
      }
      return P;
    }
    if (cls === 'gun' || cls === 'tube' || cls === 'pistol') {
      const k = atk ? kfAt(KF_ATK.gun, ph) : { rec: 0, lean: 0.04 }, fire = atk && Math.abs(ph - 0.5) < 0.13;
      if (atk) { P.lean = k.lean; P.legs = stanceLegs(0.35, 0.07); }
      let aim = atk ? 1.6 + k.rec * 0.07 : pose === 'walk' ? 2.35 : 2.45;
      if (cls === 'tube') aim = atk ? 1.62 + k.rec * 0.05 : 1.75;
      const butt = J => {
        if (cls === 'tube') return rotP([0.7, -10.6], J.lean, J.hip[0], J.hip[1]);
        if (cls === 'pistol') return null;
        const base = atk ? [-0.2 - k.rec * 0.9, -8.6] : [-0.2, -4.6];
        return rotP(base, J.lean, J.hip[0], J.hip[1]);
      };
      if (cls === 'pistol') {
        P.armN = atk ? { a: 1.62 - k.rec * 0.15, e: 0.05 } : { a: 0.3 - sw * 0.1, e: 0.6 };
        P.tool = (c, A) => { const W = atk ? 1.62 + 0.0 - k.rec * 0.15 : 0.95; const m = gunW(c, 'pistol', A.H, W, e, true); if (fire) flash(c, m, 3.2); };
        return P;
      }
      P.armN = J => { J.B = butt(J); return { T: along(J.B, aim, cls === 'tube' ? 3.4 : wk === 'smg' ? 5.2 : 6.6) }; };
      P.armF = J => ({ T: cls === 'tube' ? along(J.B, aim, -0.6) : along(J.B, aim, 2.1) });
      P.under = (c, J) => { const m = gunW(c, wk, J.B, aim, e, !fire); J.M = m; }; // the gun lies under the near arm
      P.fx = (c, J) => {
        if (!fire || !J.M) return;
        if (wk === 'lrifle' || wk === 'ilance') { flash(c, J.M, 4.5, '#9ff4ff'); }
        else if (wk === 'xbow') { }
        else { flash(c, J.M, wk === 'musket' ? 4.2 : 3.4); if (wk === 'musket' || wk === 'tube') puff(c, along(J.M, aim, 1.8), 1.8); }
        if (wk === 'tube') puff(c, along(J.B, aim, -8.5), 2.2);
      };
      return P;
    }
    if (cls === 'bow') {
      const drawn = atk ? ph < 0.4 : false, rel = atk && ph >= 0.4 && ph < 0.7, W = atk ? 1.66 : Math.PI - 0.1;
      if (atk) { P.lean = -0.02; P.legs = stanceLegs(0.35, 0.05); P.head = 0.06; P.armN = { a: 1.68, e: 0.02 }; }
      else P.armN = { a: 0.28 - sw * 0.1, e: 0.35 };
      if (atk) P.armF = J => ({ T: drawn ? [J.headC[0] + 1.0, J.headC[1] + 2.4] : rel ? [J.headC[0] - 1.6, J.headC[1] + 1.4] : rotP([-2.6, -8.6], J.lean, J.hip[0], J.hip[1]) });
      P.tool = (c, A, J) => bowW(c, A.H, W, drawn && J ? J.AF.H : null);
      return P;
    }
    if (cls === 'sling') {
      if (atk) {
        const k = kfAt(KF_ATK.sling, ph); P.lean = k.lean; P.legs = stanceLegs(k.u, 0.05); P.armN = { a: k.a, e: k.e }; P.armF = { a: 1.2, e: 0.2 };
        P.tool = (c, A) => { const W = k.a + k.e + 0.5, st = along(A.H, W, 4.2); L(c, A.H[0], A.H[1], st[0], st[1], '#8a6a44', 0.35); if (ph < 0.4 || ph > 0.8) C(c, st[0], st[1], 0.8, '#77736a', OUT, 0.3); if (ph > 0.3 && ph < 0.56) smear(c, A.S, W + 1.1, W, 13, '#ffffff'); };
      } else {
        P.armN = { a: 0.2 - sw * 0.2, e: 0.4 };
        P.tool = (c, A) => { const st = along(A.H, 0.2, 3.5); L(c, A.H[0], A.H[1], st[0], st[1], '#8a6a44', 0.35); C(c, st[0], st[1], 0.8, '#77736a', OUT, 0.3); };
      }
      return P;
    }
    if (cls === 'staff') {
      const k = atk ? kfAt(KF_ATK.staff, ph) : { a: 0.6 + sw * 0.1, e: 0.95, g: 0.2 + (P.breath || 0) * 0.08 };
      if (atk) { P.lean = k.lean; P.head = 0.12; if (r === 'prp') P.armF = { a: k.a - 0.3, e: k.e + 0.2 }; }
      P.armN = { a: k.a, e: k.e };
      const W = atk ? Math.PI - 0.15 : Math.PI - 0.12 + sw * 0.05;
      P.tool = (c, A) => staffW(c, A.H, W, r, e, k.g);
      return P;
    }
    if (cls === 'medic') {
      if (atk) { P.lean = 0.36; P.legs = stanceLegs(0.3, 0.32); P.armN = { a: 1.15 + Math.sin(f) * 0.1, e: 0.15 }; P.armF = { a: 0.9, e: 0.5 }; }
      else P.armN = { a: 0.15 - sw * 0.12, e: 0.25 };
      P.tool = (c, A) => {
        if (atk) { const g = Math.abs(Math.sin(f)); C(c, A.H[0] + 1.8, A.H[1] + 0.4, 1.8 + g, e >= 5 ? 'rgba(87,232,255,0.4)' : 'rgba(255,255,255,0.4)'); }
        c.fillStyle = OUT; c.fillRect(A.H[0] - 2.1, A.H[1] + 0.2, 4.2, 3.2); c.fillStyle = '#f4f6f8'; c.fillRect(A.H[0] - 1.8, A.H[1] + 0.5, 3.6, 2.6); c.fillStyle = '#d33'; c.fillRect(A.H[0] - 0.35, A.H[1] + 0.8, 0.7, 2); c.fillRect(A.H[0] - 1, A.H[1] + 1.45, 2, 0.7);
      };
      return P;
    }
  }
  return P;
}
function P_star(c, x, y, r, col) { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } c.closePath(); c.fillStyle = col; c.fill(); }

// draw one person: o = clothes, P = pose
function drawPerson(c, o, P, col) {
  const lean = P.lean || 0, br = (P.breath || 0) * 0.22;
  const LN = legChain(0.45, 0, P.legs[0][0], P.legs[0][1], P.legs[0][2]), LF = legChain(-0.45, 0, P.legs[1][0], P.legs[1][1], P.legs[1][2]);
  const bare = !o.boot, hy = P.ride ? P.hipY : -Math.max(soleY(LN, bare), soleY(LF, bare)), hx = P.hipX || 0;
  for (const J of [LN, LF]) for (const k of ['hip', 'kn', 'an']) J[k] = [J[k][0] + hx, J[k][1] + hy];
  const hip = [hx, hy], tr = p => rotP(p, lean, hip[0], hip[1]);
  const J = { hip, lean, LN, LF, SN: tr([0.95, -9.3 - br]), SF: tr([-1.15, -9.5 - br]), neck: tr([0.35, -10.3 - br]) };
  J.headC = rotP([0.75, -13.5 - br], lean + (P.head || 0) * 0.6, hip[0], hip[1]);
  // shadow on the ground, cast toward the lower right like the buildings'
  if (!P.ride && !P.noShadow) { c.save(); c.translate(hx + 3, 0.8); c.rotate(0.3); E(c, 0, 0, 9.5, 2.8, 'rgba(0,0,0,0.26)'); E(c, -2.5, -0.1, 4.5, 1.6, 'rgba(0,0,0,0.14)'); c.restore(); }
  if (o.hero && !P.ride && !P.noShadow) { c.beginPath(); c.ellipse(hx + 0.5, 0.2, 8.5, 2.9, 0, 0, TAU); c.strokeStyle = 'rgba(255,214,90,0.55)'; c.lineWidth = 0.7; c.stroke(); }
  if (o.cloak) drawCloak(c, o, hip, lean, P.flap || 0, P.ride);
  if (P.back) P.back(c, J);
  const specN = typeof P.armN === 'function' ? P.armN(J) : (P.armN || { a: 0.05, e: 0.25 });
  J.AN = armChain(J.SN, specN);
  const specF = typeof P.armF === 'function' ? P.armF(J) : (P.armF || { a: -0.05, e: 0.25 });
  J.AF = armChain(J.SF, specF);
  drawArm(c, J.AF, o, true, P.farItem);
  if (!P.ride) drawLeg(c, LF, o, true);
  drawLeg(c, LN, o, false);
  if (o.skirt && !o.skirt.coat) drawSkirt(c, o, hip, lean, [LN, LF], o.skirt, false);
  if (o.skirt && o.skirt.coat) drawSkirt(c, o, hip, lean, [LN, LF], o.skirt, false);
  c.save(); c.translate(hip[0], hip[1]); c.rotate(lean); drawTorso(c, o, P.breath); drawBelt(c, o); c.restore();
  if (o.skirt && o.skirt.coat) drawSkirt(c, o, hip, lean, [LN, LF], o.skirt, true);
  if (o.apron && !(o.apron.bib && o.apron.len < 3)) drawApron(c, o, hip, lean, [LN, LF]);
  // neck and head
  limb2(c, J.neck, [J.headC[0] - 0.3, J.headC[1] + 2.0], 1.9, 1.7, shade(o.skin, -0.12), null);
  c.save(); c.translate(J.headC[0], J.headC[1]); c.rotate(P.head || 0); c.scale(1.1, 1.1); head2(c, o, 0, 0, o.gear, col); c.restore();
  if (P.shield) P.shield(c, J.AF, J);
  if (P.under) P.under(c, J);
  drawArm(c, J.AN, o, false, P.tool ? (cc, A) => P.tool(cc, A, J) : null);
  if (P.fx) P.fx(c, J);
  return J;
}
// a person of unit type d for colour ci in a pose; ph = phase 0..1 of the cycle
function drawHuman(c, d, ci, pose, ph, act) {
  const col = COLORS[ci].c, ppl = pplOf(ci), o = outfit2(d, col, ppl, hsh(d.key + ':' + ci));
  if (pose === 'die') {
    const k = DIE[Math.min(3, Math.round(ph * 4))] || DIE[3];
    const P = { lean: k.lean, legs: [[0.25, k.k, 0], [-0.1, k.k * 0.8, 0]], head: -0.3, armN: { a: k.a, e: 0.4 }, armF: { a: k.a + 0.4, e: 0.5 }, flap: 0.2, noShadow: true };
    E(c, 0, 0.6, 4 + k.rot * 6, 1.6 + k.rot * 0.8, 'rgba(0,0,0,0.25)');
    c.save(); c.translate(k.rot / 1.57 * 12.5, 0); c.rotate(-k.rot); c.translate(0, k.rot > 1.3 ? 1.2 : 0);
    drawPerson(c, o, P, col); c.restore();
    return;
  }
  const P = personPose(d, o, pose, ph, act, col);
  drawPerson(c, o, P, col);
}
// a corpse falling and lying where a person died: render can call this from its 'corpse' effect (returns false if it does not apply)
function drawCorpse2D(c, p, ix, iy) {
  if (!p || p.big || typeof G === 'undefined' || !G || !G.players) return false;
  const pl = G.players[p.o]; if (!pl) return false;
  const key = p.u && UT[p.u] ? p.u : 'inf' + (pl.e || 0), d = UT[key];
  if (!d || d.big || d.naval || d.air || !isPerson(d)) return false;
  const fr = p.t < 0.45 ? Math.floor(p.t / 0.15) : 3, s = unitSprite(key, pl.col, 'die', fr, null, 4);
  const k = p.t / (p.d || 6); c.save(); c.globalAlpha = Math.min(1, (1 - k) * 3);
  if (p.f < 0) { c.translate(ix, iy); c.scale(-1, 1); c.drawImage(s.c, -s.ax, -s.ay, s.w, s.h); } else c.drawImage(s.c, ix - s.ax, iy - s.ay, s.w, s.h);
  c.restore(); return true;
}
function isPerson(d) { return !!d && (d.role === 'wrk' || d.role === 'inf' || d.role === 'pik' || d.role === 'rng' || d.role === 'prs' || d.role === 'prp' || d.role === 'spy' || d.role === 'hro'); }

function drawUnit(c, key, ci, pose, f, act, ph) {
  const d = UT[key];
  if (isPerson(d)) { const k = d.role === 'hro' ? 1.3 * 1.12 : 1.3; c.scale(k, k); drawHuman(c, d, ci, pose, ph || 0, act); return; }
  c.scale(1.32, 1.32);
  if (d.role === 'har') drawHar(c, d.e, ci, pose, f);
  else if (d.role === 'aa') drawAA(c, d.e, ci, pose, f);
  else if (d.role === 'cav') drawCav(c, d.e, ci, pose, f);
  else if (d.naval) drawShip(c, d.role, d.e, ci, pose, f);
  else if (d.air) drawPlane(c, d.role, d.e, ci, pose, f);
  else drawSiege(c, d.e, ci, pose, f);
}
// pose: 'idle' | 'walk' | 'atk' | 'work' | 'die' ; f = frame ; act = work activity ('carry' while walking with a load)
// n = frames in the cycle (optional): people are drawn from the phase f / n, so render may ask for more frames without changes here
// defaults: walk and work 4, attack 2, idle 1 (still), die 4 (falling, then lying)
const PFR = { walk: 4, work: 4, atk: 2, idle: 1, die: 4 };
// people take a few ms each to draw: past a small budget per frame, reuse a frame already made for the same unit
// for a moment instead of building more, so a battle that suddenly needs many new frames does not stutter
const SPR_ALT = new Map(), SPR_BUD = { t: 0, used: 0 };
function sprNow() { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
function unitSprite(key, ci, pose, f, act, n) {
  pose = pose || 'idle';
  const d = UT[key];
  if (!isPerson(d)) {
    if (pose === 'die') pose = 'idle';
    f = Number.isFinite(f) ? ((Math.floor(f) % 4) + 4) % 4 : 0;
    if (pose === 'atk') f &= 1;
    const big = d.big;
    // aircraft fly high over their shadow (the big cruiser is wide too): a taller, wider canvas, so no plane is cut off at the top
    if (d.air) return sprite('u' + key + ci + pose + f + (act || ''), 112, 100, 56, 80, c => drawUnit(c, key, ci, pose, f, act));
    return sprite('u' + key + ci + pose + f + (act || ''), big ? 86 : 64, big ? 76 : 64, big ? 40 : 30, big ? 56 : 54, c => drawUnit(c, key, ci, pose, f, act));
  }
  const N = n > 0 ? Math.floor(n) : (PFR[pose] || 4);
  f = Number.isFinite(f) ? Math.floor(f) : 0;
  let ph;
  if (pose === 'die') ph = clamp(f, 0, 3) / 4;
  else ph = (((f % N) + N) % N) / N;
  const q = Math.round(ph * 24) % 24, a = pose === 'work' ? (act || 'build') : pose === 'walk' && act === 'carry' ? 'carry' : '';
  const hero = d.role === 'hro', pik = d.role === 'pik', w = hero ? 80 : pik ? 92 : 68, h = hero ? 92 : 66, ax = hero ? 38 : pik ? 35 : 32, ay = hero ? 82 : 56;
  const base = 'p' + key + '_' + ci + '_' + pplOf(ci), k = base + pose + q + a;
  let s = SPR.get(k);
  if (s) return s;
  const t0 = sprNow();
  if (t0 - SPR_BUD.t > 30) { SPR_BUD.t = t0; SPR_BUD.used = 0; }
  if (!SPR_BUD.off && SPR_BUD.used > 7) { const alt = SPR_ALT.get(base + pose + a) || SPR_ALT.get(base); if (alt && alt.c.width && SPR.has(alt.k)) return alt; }
  s = sprite(k, w, h, ax, ay, c => drawUnit(c, key, ci, pose, f, a, ph));
  s.k = k; SPR_BUD.used += sprNow() - t0;
  SPR_ALT.set(base + pose + a, s); SPR_ALT.set(base, s);
  return s;
}

// epoch colours, also used by the 3D buildings
const BSTYLE = [
  { wl: '#9a7650', wr: '#755738', top: '#a98457', roof: 'cone', rl: '#d6b766', rr: '#a88a40' },
  { wl: '#e0c896', wr: '#bba06e', top: '#ead7ad', roof: 'flat', rl: '#c45a3a', rr: '#9a4028' },
  { wl: '#b0aba1', wr: '#8b867d', top: '#c2bdb2', roof: 'hip', rl: '#b2452f', rr: '#86321f' },
  { wl: '#efe8d6', wr: '#cdc4ae', top: '#f4efe2', roof: 'hip', rl: '#5c6672', rr: '#414a55' },
  { wl: '#b0603f', wr: '#8a452b', top: '#9ea4aa', roof: 'flat', rl: '#7d858d', rr: '#5f666d' },
  { wl: '#eef3f8', wr: '#c8d3de', top: '#f6f9fc', roof: 'dome', rl: '#5fd4e6', rr: '#2fa6bd' },
];
// rally-point flag (render.js)
function flag(c, x, y, h, col) {
  L(c, x, y, x, y - h, '#3a2a1a', 1.2);
  c.beginPath(); c.moveTo(x, y - h); c.quadraticCurveTo(x + 6, y - h + 1, x + 11, y - h + 2.5); c.lineTo(x, y - h + 6); c.closePath();
  c.fillStyle = col; c.fill(); c.strokeStyle = shade(col, -0.4); c.lineWidth = 0.5; c.stroke();
}
// ==== 2D BUILDINGS BEGIN ====
// 2D buildings: all original art, drawn in tile units around the footprint centre
const B2D = (() => {
  const TL = Math.hypot(HW, HH); // screen px per tile along a footprint edge
  let rnd = Math.random;
  const R = (a, b) => a + (b - a) * rnd();
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const path = (c, pts) => { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.closePath(); };
  const clip = (c, pts, fn) => { c.save(); path(c, pts); c.clip(); fn(); c.restore(); };
  const LN = (c, a, b, col, w) => L(c, a[0], a[1], b[0], b[1], col, w);
  const OUTL = 'rgba(28,18,10,0.55)';
  // batched line segments: add many, stroke once
  function SG() { const a = []; return { add(p, q) { a.push(p, q); }, go(c, col, w) { if (!a.length) return; c.beginPath(); for (let i = 0; i < a.length; i += 2) { c.moveTo(a[i][0], a[i][1]); c.lineTo(a[i + 1][0], a[i + 1][1]); } c.strokeStyle = col; c.lineWidth = w; c.stroke(); a.length = 0; } }; }
  // ---------- materials ----------
  const M = {
    wattle: { c: '#8f7048', t: 'wattle' }, log: { c: '#8a6440', t: 'log' }, plank: { c: '#8c6a44', t: 'plank' }, plankR: { c: '#a8402c', t: 'plank' }, plankD: { c: '#5e4630', t: 'plank' },
    adobe: { c: '#d9be8c', t: 'adobe' }, mud: { c: '#c9a676', t: 'adobe' }, lime: { c: '#e9dcbc', t: 'ashlar' }, sand: { c: '#d8c49a', t: 'ashlar' },
    stone: { c: '#a9a396', t: 'stone' }, stoneD: { c: '#8d877c', t: 'stone' }, ashlar: { c: '#bdb4a2', t: 'ashlar' }, grey: { c: '#9a9890', t: 'ashlar' },
    timber: { c: '#eee3cc', t: 'timber', f: '#4b3222' }, timberD: { c: '#6e6a70', t: 'timber', f: '#2c2420' },
    plaster: { c: '#efe7d4', t: 'plaster' }, cream: { c: '#ead8b0', t: 'plaster' }, whiteP: { c: '#f4f1ea', t: 'plaster' },
    brick: { c: '#a9503a', t: 'brick' }, brickD: { c: '#8a3e2c', t: 'brick' }, brickY: { c: '#c79a64', t: 'brick' },
    conc: { c: '#b9b8b1', t: 'conc' }, concD: { c: '#8e9095', t: 'conc' }, metal: { c: '#a9b0b6', t: 'metal' }, metalR: { c: '#b84a36', t: 'metal' },
    fut: { c: '#eef3f8', t: 'fut' }, futD: { c: '#3a4350', t: 'fut' }, glass: { c: '#5aa8c8', t: 'glass' }, dark: { c: '#4b4a52', t: 'plaster' },
  };
  const RF = {
    thatch: { c: '#cfb06a', t: 'thatch' }, thatchD: { c: '#b39050', t: 'thatch' }, tile: { c: '#bd4b30', t: 'tile' }, tileO: { c: '#cf6a3c', t: 'tile' },
    slate: { c: '#5d6774', t: 'slate' }, slateD: { c: '#444b55', t: 'slate' }, shingle: { c: '#7a5a3e', t: 'slate' }, metal: { c: '#8e979f', t: 'seam' },
    copper: { c: '#5f9e88', t: 'seam' }, tar: { c: '#55575a', t: 'seam' }, fut: { c: '#e8eef4', t: 'seam' }, red: { c: '#a8342a', t: 'seam' },
    lime: { c: '#e4d6b4', t: 'flat' },
  };
  // ---------- face textures (u along the face 0..1, v height px) ----------
  function fq(c, F, u, v, w, h, fill, st, lw) { P(c, [F.f(u, v), F.f(u + w, v), F.f(u + w, v + h), F.f(u, v + h)], fill, st, lw); }
  function fl(c, F, u1, v1, u2, v2, col, w) { LN(c, F.f(u1, v1), F.f(u2, v2), col, w); }
  // courses of blocks: tone variation on some blocks, joints and highlights stroked once
  function blocks(c, F, col, rh, w0, w1, vary, jc, rand) {
    const lp = TL * F.len, jo = [], hi = [], mv = (pp, a, b) => pp.push(a, b), st = (pp, col_) => { c.beginPath(); for (let i = 0; i < pp.length; i += 2) { c.moveTo(pp[i][0], pp[i][1]); c.lineTo(pp[i + 1][0], pp[i + 1][1]); } c.strokeStyle = col_; c.lineWidth = 0.45; c.stroke(); };
    let r = 0;
    for (let v = 0; v < F.h + rh; v += rh, r++) {
      let u = rand ? -R(0, w1) / lp : (r % 2 ? -w0 / 2 / lp : 0);
      mv(jo, F.f(0, v), F.f(1, v)); mv(hi, F.f(0, v + rh - 0.5), F.f(1, v + rh - 0.5));
      while (u < 1) { const w = (rand ? R(w0, w1) : w0) / lp; if (rnd() < 0.45) fq(c, F, u, v, w, rh, shade(col, R(-vary, vary * 0.7))); mv(jo, F.f(u, v), F.f(u, v + rh)); u += w; }
    }
    st(jo, jc); st(hi, 'rgba(255,255,255,0.12)');
  }
  const TEX = {
    wattle(c, F, m, col) {
      const du = 6 / (TL * F.len);
      for (let u = du * 0.5; u < 1; u += du) fl(c, F, u, 0, u, F.h, 'rgba(50,32,14,0.35)', 0.8);
      for (let v = 1.6; v < F.h; v += 2.2) { const a = F.f(0, v), b = F.f(1, v); c.beginPath(); c.moveTo(a[0], a[1]); const n = Math.max(2, Math.round(1 / du)); for (let i = 1; i <= n; i++) { const p = F.f(i / n, v + (i % 2 ? 0.7 : -0.2)); c.lineTo(p[0], p[1]); } c.strokeStyle = 'rgba(60,40,18,0.28)'; c.lineWidth = 0.6; c.stroke(); }
      for (let i = 0; i < 10; i++) { const p = F.f(R(0, 1), R(1, F.h - 1)); E(c, p[0], p[1], R(2, 5), R(1.2, 2.5), 'rgba(185,150,105,0.25)'); }
    },
    log(c, F, m, col) {
      const rh = 3.3;
      for (let v = 0; v < F.h; v += rh) {
        fq(c, F, 0, v, 1, rh, shade(col, R(-0.08, 0.06)));
        fl(c, F, 0, v + rh - 0.7, 1, v + rh - 0.7, 'rgba(255,235,200,0.22)', 0.7); fl(c, F, 0, v + 0.2, 1, v + 0.2, 'rgba(30,15,5,0.5)', 0.8);
        if (!F.side) { const p = F.f(1, v + rh / 2); C(c, p[0] + 0.6, p[1], 1.55, '#c49a62', 'rgba(60,35,15,0.7)', 0.4); }
      }
    },
    plank(c, F, m, col) {
      const du = 3.2 / (TL * F.len);
      const a = SG(); for (let u = 0; u < 1; u += du) { if (rnd() < 0.5) fq(c, F, u, 0, du, F.h, shade(col, R(-0.07, 0.05))); a.add(F.f(u, 0), F.f(u, F.h)); } a.go(c, 'rgba(25,12,4,0.45)', 0.5);
      fl(c, F, 0, F.h * 0.5, 1, F.h * 0.5, 'rgba(25,12,4,0.25)', 0.6);
    },
    stone(c, F, m, col) { blocks(c, F, col, 3.6, 5, 10, 0.2, 'rgba(40,32,24,0.38)', true); },
    ashlar(c, F, m, col) { blocks(c, F, col, 4, 10, 10, 0.08, 'rgba(60,50,35,0.25)', false); },
    adobe(c, F, m, col) {
      for (let i = 0; i < 16; i++) { const p = F.f(R(0, 1), R(1, F.h)); E(c, p[0], p[1], R(2, 6), R(1, 2.6), i % 2 ? 'rgba(255,245,220,0.12)' : 'rgba(120,80,40,0.08)'); }
      for (let v = 5; v < F.h; v += 5.5) fl(c, F, 0, v + R(-0.4, 0.4), 1, v, 'rgba(130,95,55,0.12)', 0.6);
      fq(c, F, 0, 0, 1, 2.4, 'rgba(110,75,40,0.25)');
    },
    plaster(c, F, m, col) {
      for (let i = 0; i < 12; i++) { const p = F.f(R(0, 1), R(2, F.h)); E(c, p[0], p[1], R(2, 6), R(1, 3), i % 2 ? 'rgba(255,255,255,0.07)' : 'rgba(90,70,40,0.06)'); }
      if (F.h > 6 && !m.noPlinth) fq(c, F, 0, 0, 1, 2.6, shade('#9a948a', F.side ? -0.2 : 0), 'rgba(0,0,0,0.2)', 0.4);
    },
    timber(c, F, m, col) {
      TEX.plaster(c, F, { noPlinth: 1 }, col);
      const fc = F.side ? shade(m.f, -0.2) : m.f, bays = Math.max(2, Math.round(F.len * TL / 11)), fls = m.fl || [];
      const lv = [0.9].concat(fls, [F.h - 0.8]);
      for (const v of lv) fl(c, F, 0, v, 1, v, fc, 1.5);
      for (let i = 0; i <= bays; i++) fl(c, F, i / bays, 0, i / bays, F.h, fc, 1.3);
      for (let k = 0; k < lv.length - 1; k++) for (let i = 0; i < bays; i++) if ((i + k) % 2 === 0 && lv[k + 1] - lv[k] > 5) { fl(c, F, i / bays, lv[k], (i + 0.5) / bays, lv[k + 1], fc, 1); fl(c, F, (i + 1) / bays, lv[k], (i + 0.5) / bays, lv[k + 1], fc, 1); }
    },
    brick(c, F, m, col) {
      const rh = 2, bw = 5 / (TL * F.len); let r = 0;
      for (let i = 0; i < 30; i++) fq(c, F, R(0, 1), Math.floor(R(0, F.h / rh)) * rh, bw, rh, shade(col, R(-0.15, 0.1)));
      const a = SG(), b = SG(); for (let v = rh; v < F.h; v += rh, r++) { a.add(F.f(0, v), F.f(1, v)); for (let u = (r % 2) * bw / 2; u < 1; u += bw) b.add(F.f(u, v - rh), F.f(u, v)); } a.go(c, 'rgba(230,210,190,0.35)', 0.45); b.go(c, 'rgba(230,210,190,0.25)', 0.35);
    },
    conc(c, F, m, col) {
      const du = 0.22 / F.len;
      for (let u = du; u < 1; u += du) fl(c, F, u, 0, u, F.h, 'rgba(0,0,0,0.12)', 0.5);
      for (let v = 8; v < F.h; v += 8) fl(c, F, 0, v, 1, v, 'rgba(0,0,0,0.1)', 0.5);
      for (let i = 0; i < 6; i++) { const u = R(0, 1); fq(c, F, u, 0, 0.02, F.h * R(0.3, 0.8), 'rgba(60,60,60,0.06)'); }
    },
    metal(c, F, m, col) {
      const du = 1.5 / (TL * F.len);
      for (let u = 0, k = 0; u < 1; u += du, k++) fl(c, F, u, 0, u, F.h, k % 2 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.2)', 0.6);
    },
    fut(c, F, m, col) {
      const du = 0.25 / F.len;
      for (let u = du; u < 1; u += du) fl(c, F, u, 0, u, F.h, 'rgba(90,110,130,0.18)', 0.5);
      if (F.h > 8) { fl(c, F, 0, F.h * 0.62, 1, F.h * 0.62, 'rgba(70,220,240,0.85)', 1.1); fl(c, F, 0, F.h * 0.62 + 1.2, 1, F.h * 0.62 + 1.2, 'rgba(255,255,255,0.6)', 0.5); }
    },
    glass(c, F, m, col) {
      const du = 0.12 / F.len;
      for (let u = du; u < 1; u += du) fl(c, F, u, 0, u, F.h, 'rgba(220,240,255,0.35)', 0.5);
      for (let v = 5; v < F.h; v += 5) fl(c, F, 0, v, 1, v, 'rgba(30,50,70,0.45)', 0.6);
      const a = F.f(0.1, 0), b = F.f(0.5, F.h); c.save(); c.globalAlpha = 0.18; P(c, [F.f(0.15, 0), F.f(0.35, 0), F.f(0.6, F.h), F.f(0.4, F.h)], '#ffffff'); c.restore();
    },
  };
  // paint one face of a volume; pts override for gable triangles
  function paint(c, F, m, pts) {
    pts = pts || F.pts;
    const col = F.tone != null ? shade(m.c, F.tone) : F.side ? shade(m.c, -0.22) : shade(m.c, 0.03);
    const t = F.f(0, F.h), b = F.f(0, 0);
    const g = c.createLinearGradient(0, t[1], 0, b[1]); g.addColorStop(0, shade(col, 0.07)); g.addColorStop(1, shade(col, -0.1));
    P(c, pts, g);
    clip(c, pts, () => { if (TEX[m.t]) TEX[m.t](c, F, m, col); const a0 = F.f(0, 0), a1 = F.f(1, 0); L(c, a0[0], a0[1] - 1, a1[0], a1[1] - 1, 'rgba(0,0,0,0.28)', 2.2); });
    P(c, pts, null, OUTL, 0.6);
  }
  function faces(x0, y0, x1, y1, z0, h) {
    const Lf = (u, v) => W(x0 + (x1 - x0) * u, y1, z0 + v), Rf = (u, v) => W(x1, y1 - (y1 - y0) * u, z0 + v);
    return { L: { f: Lf, len: x1 - x0, h, pts: [Lf(0, 0), Lf(1, 0), Lf(1, h), Lf(0, h)], side: 0 }, R: { f: Rf, len: y1 - y0, h, pts: [Rf(0, 0), Rf(1, 0), Rf(1, h), Rf(0, h)], side: 1 } };
  }
  // a block: x0..x1, y0..y1 tiles, base z0 px, height h px; returns its two visible faces
  function bx(c, x0, y0, x1, y1, z0, h, m, top) {
    const F = faces(x0, y0, x1, y1, z0, h);
    paint(c, F.L, m); paint(c, F.R, m);
    if (top !== false) { const tp = [W(x0, y0, z0 + h), W(x1, y0, z0 + h), W(x1, y1, z0 + h), W(x0, y1, z0 + h)]; P(c, tp, top || shade(m.c, 0.1), OUTL, 0.5); }
    LN(c, F.L.f(1, 0), F.L.f(1, h), 'rgba(255,255,255,0.22)', 0.7);
    return F;
  }
  // extruded convex polygon (tile coords, any winding): visible side faces then the top; returns the faces drawn
  function prism(c, pts, z0, h, m, top) {
    let ar = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; ar += p[0] * q[1] - q[0] * p[1]; }
    const sg = ar > 0 ? 1 : -1, out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, nx = sg * dy / l, ny = -sg * dx / l;
      if (nx + ny <= 0.001) continue;
      out.push({ f: (u, v) => W(p[0] + dx * u, p[1] + dy * u, z0 + v), len: l, h, tone: 0.03 * ny - 0.22 * nx + (nx > 0 && ny > 0 ? 0.02 : 0), side: nx > ny ? 1 : 0, d: p[0] + q[0] + p[1] + q[1], pts: [W(p[0], p[1], z0), W(q[0], q[1], z0), W(q[0], q[1], z0 + h), W(p[0], p[1], z0 + h)] });
    }
    out.sort((a, b) => a.d - b.d);
    for (const F of out) paint(c, F, m);
    if (top !== false) P(c, pts.map(p => W(p[0], p[1], z0 + h)), top || shade(m.c, 0.1), OUTL, 0.5);
    return out;
  }
  // ---------- roofs ----------
  function rpaint(c, pts, Q, m, tone) {
    const col = shade(m.c, tone);
    const e0 = Q(0, 0), e1 = Q(1, 0), r0 = Q(0.5, 0), r1 = Q(0.5, 1), sl = Math.max(1, Math.hypot(e1[0] - e0[0], e1[1] - e0[1])), tl = Math.max(1, Math.hypot(r1[0] - r0[0], r1[1] - r0[1]));
    const g = c.createLinearGradient(r1[0], r1[1], r0[0], r0[1]); g.addColorStop(0, shade(col, 0.08)); g.addColorStop(1, shade(col, -0.08));
    P(c, pts, g);
    clip(c, pts, () => {
      const t = m.t;
      if (t === 'tile' || t === 'slate') {
        const ch = t === 'tile' ? 2.8 : 2.3, sw = t === 'tile' ? 2.6 : 3.6, s1 = SG(), s2 = SG(), s3 = SG(); let k = 0;
        for (let tt = 0; tt < 1; tt += ch / tl, k++) {
          const t2 = Math.min(1, tt + ch / tl);
          s1.add(Q(0, tt), Q(1, tt)); s2.add(lerp(Q(0, tt), Q(0, t2), 0.35), lerp(Q(1, tt), Q(1, t2), 0.35));
          for (let s = (k % 2) * sw / sl / 2; s < 1; s += sw / sl) { s3.add(Q(s, tt), Q(s, t2)); if (rnd() < 0.06) P(c, [Q(s, tt), Q(s + sw / sl, tt), Q(s + sw / sl, t2), Q(s, t2)], rnd() < 0.5 ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.08)'); }
        }
        s1.go(c, 'rgba(20,8,4,0.42)', 0.7); s2.go(c, t === 'tile' ? 'rgba(255,220,190,0.2)' : 'rgba(220,230,240,0.12)', 0.6); s3.go(c, 'rgba(20,8,4,0.25)', 0.45);
      } else if (t === 'thatch') {
        const n = Math.round(sl * tl / 7);
        const d1 = SG(), d2 = SG(); for (let i = 0; i < n; i++) { const s = rnd(), tt = rnd(), a = Q(s, tt), b = Q(s + R(-0.01, 0.01), Math.max(0, tt - R(0.06, 0.14))); (rnd() < 0.5 ? d1 : d2).add(a, b); } d1.go(c, 'rgba(90,60,20,0.35)', 0.6); d2.go(c, 'rgba(255,240,190,0.3)', 0.6);
        for (let tt = 0.2; tt < 1; tt += 5 / tl) LN(c, Q(0, tt), Q(1, tt), 'rgba(100,70,25,0.3)', 0.9);
        LN(c, Q(0, 0.02), Q(1, 0.02), 'rgba(70,45,15,0.6)', 1.6);
      } else if (t === 'seam') {
        for (let s = 0, k = 0; s < 1; s += 3.6 / sl, k++) { LN(c, Q(s, 0), Q(s, 1), 'rgba(0,0,0,0.22)', 0.6); LN(c, Q(s + 0.8 / sl, 0), Q(s + 0.8 / sl, 1), 'rgba(255,255,255,0.22)', 0.5); }
      } else if (t === 'flat') {
        for (let i = 0; i < sl * tl / 20; i++) { const p = Q(rnd(), rnd()); C(c, p[0], p[1], 0.5, 'rgba(0,0,0,0.12)'); }
      }
    });
    P(c, pts, null, 'rgba(25,12,6,0.55)', 0.6);
  }
  // loft between two rectangles (r = [x0,y0,x1,y1]); r1 may be a ridge line or a point: hip, pyramid, mansard part
  function loft(c, r0, z0, r1, z1, m, faceTop) {
    const A = (x, y, z) => W(x, y, z);
    const e = { b: [[r0[0], r0[1]], [r0[2], r0[1]], [r1[0], r1[1]], [r1[2], r1[1]]], l: [[r0[0], r0[3]], [r0[0], r0[1]], [r1[0], r1[3]], [r1[0], r1[1]]], f: [[r0[0], r0[3]], [r0[2], r0[3]], [r1[0], r1[3]], [r1[2], r1[3]]], r: [[r0[2], r0[3]], [r0[2], r0[1]], [r1[2], r1[3]], [r1[2], r1[1]]] };
    const tone = { b: 0.14, l: 0.02, f: 0.04, r: -0.2 };
    for (const k of ['b', 'l', 'f', 'r']) {
      const [a0, a1, b0, b1] = e[k];
      const Q = (s, t) => { const p = [a0[0] + (a1[0] - a0[0]) * s, a0[1] + (a1[1] - a0[1]) * s], q = [b0[0] + (b1[0] - b0[0]) * s, b0[1] + (b1[1] - b0[1]) * s]; return A(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, z0 + (z1 - z0) * t); };
      const pts = [Q(0, 0), Q(1, 0), Q(1, 1), Q(0, 1)];
      if (Math.abs(pts[2][0] - pts[3][0]) + Math.abs(pts[2][1] - pts[3][1]) < 0.01) pts.pop();
      rpaint(c, pts, Q, m, tone[k]);
    }
    LN(c, A(r0[0], r0[3], z0), A(r1[0], r1[3], z1), 'rgba(255,255,255,0.2)', 0.8);
    LN(c, A(r0[2], r0[3], z0), A(r1[2], r1[3], z1), 'rgba(255,255,255,0.25)', 0.9);
    LN(c, A(r0[0], r0[3], z0), A(r0[2], r0[3], z0), 'rgba(20,10,5,0.6)', 1.1); LN(c, A(r0[2], r0[3], z0), A(r0[2], r0[1], z0), 'rgba(20,10,5,0.6)', 1.1);
    if (faceTop) P(c, [A(r1[0], r1[1], z1), A(r1[2], r1[1], z1), A(r1[2], r1[3], z1), A(r1[0], r1[3], z1)], faceTop, OUTL, 0.5);
  }
  function hip(c, x0, y0, x1, y1, z, rh, m, ov) {
    ov = ov == null ? 0.07 : ov; const X0 = x0 - ov, Y0 = y0 - ov, X1 = x1 + ov, Y1 = y1 + ov, dx = X1 - X0, dy = Y1 - Y0;
    eaveShadow(c, x0, y0, x1, y1, z, 'both');
    const zE = z - rh * ov / (Math.min(dx, dy) / 2);
    const r1 = dx >= dy ? [X0 + dy / 2, (Y0 + Y1) / 2, X1 - dy / 2, (Y0 + Y1) / 2] : [(X0 + X1) / 2, Y0 + dx / 2, (X0 + X1) / 2, Y1 - dx / 2];
    loft(c, [X0, Y0, X1, Y1], zE, r1, z + rh, m);
  }
  function mansard(c, x0, y0, x1, y1, z, h1, rh2, m, top) {
    const ov = 0.05, X0 = x0 - ov, Y0 = y0 - ov, X1 = x1 + ov, Y1 = y1 + ov, d = Math.min(X1 - X0, Y1 - Y0) * 0.2;
    eaveShadow(c, x0, y0, x1, y1, z, 'both');
    loft(c, [X0, Y0, X1, Y1], z - 1, [X0 + d, Y0 + d, X1 - d, Y1 - d], z + h1, m);
    if (rh2) hip(c, X0 + d, Y0 + d, X1 - d, Y1 - d, z + h1, rh2, top || shadeM(m, -0.15), 0); else { const A = (x, y) => W(x, y, z + h1); P(c, [A(X0 + d, Y0 + d), A(X1 - d, Y0 + d), A(X1 - d, Y1 - d), A(X0 + d, Y1 - d)], shade(m.c, 0.1), OUTL, 0.5); }
    LN(c, W(X0 + d, Y1 - d, z + h1), W(X1 - d, Y1 - d, z + h1), 'rgba(255,255,255,0.35)', 0.9); LN(c, W(X1 - d, Y1 - d, z + h1), W(X1 - d, Y0 + d, z + h1), 'rgba(255,255,255,0.25)', 0.9);
  }
  const shadeM = (m, f) => ({ c: shade(m.c, f), t: m.t });
  function eaveShadow(c, x0, y0, x1, y1, z, which) {
    if (which !== 'R') P(c, [W(x0, y1, z), W(x1, y1, z), W(x1, y1, z - 3.5), W(x0, y1, z - 3.5)], 'rgba(0,0,0,0.22)');
    if (which !== 'L') P(c, [W(x1, y1, z), W(x1, y0, z), W(x1, y0, z - 3.5), W(x1, y1, z - 3.5)], 'rgba(0,0,0,0.22)');
  }
  // gable roof; ridge along x (ax 'x', gable end on the right face) or y (gable end on the left face); wm = wall material of the gable end
  function gable(c, x0, y0, x1, y1, z, rh, m, wm, ax, ov, o) {
    ov = ov == null ? 0.08 : ov; o = o || {};
    const A = (x, y, zz) => W(x, y, zz);
    if (ax !== 'y') {
      const ym = (y0 + y1) / 2, hw = (y1 - y0) / 2, zE = z - rh * ov / hw, X0 = x0 - ov, X1 = x1 + ov;
      eaveShadow(c, x0, y0, x1, y1, z, 'L');
      const back = [A(X0, y0 - ov, zE), A(X1, y0 - ov, zE), A(X1, ym, z + rh), A(X0, ym, z + rh)];
      rpaint(c, back, (s, t) => A(X0 + (X1 - X0) * s, y0 - ov + (ym - y0 + ov) * t, zE + (z + rh - zE) * t), m, 0.14);
      if (wm) { const F = { f: (u, v) => A(x1, y1 - (y1 - y0) * u, z + v), len: y1 - y0, h: rh, side: 1 }; paint(c, F, wm, [A(x1, y1, z), A(x1, y0, z), A(x1, ym, z + rh)]); if (o.gw) o.gw(F); }
      const front = [A(X0, y1 + ov, zE), A(X1, y1 + ov, zE), A(X1, ym, z + rh), A(X0, ym, z + rh)];
      rpaint(c, front, (s, t) => A(X0 + (X1 - X0) * s, y1 + ov - (y1 + ov - ym) * t, zE + (z + rh - zE) * t), m, 0.03);
      const bc = o.barge || shade(m.c, -0.35);
      LN(c, A(X1, y1 + ov, zE), A(X1, ym, z + rh), bc, 1.6); LN(c, A(X1, ym, z + rh), A(X1, y0 - ov, zE), shade(bc, -0.2), 1.6);
      LN(c, A(X0, ym, z + rh), A(X1, ym, z + rh), shade(m.c, 0.3), 1.4); LN(c, A(X0, y1 + ov, zE), A(X1, y1 + ov, zE), 'rgba(20,10,5,0.6)', 1.1);
    } else {
      const xm = (x0 + x1) / 2, hw = (x1 - x0) / 2, zE = z - rh * ov / hw, Y0 = y0 - ov, Y1 = y1 + ov;
      eaveShadow(c, x0, y0, x1, y1, z, 'R');
      const back = [A(x0 - ov, Y0, zE), A(x0 - ov, Y1, zE), A(xm, Y1, z + rh), A(xm, Y0, z + rh)];
      rpaint(c, back, (s, t) => A(x0 - ov + (xm - x0 + ov) * t, Y1 - (Y1 - Y0) * s, zE + (z + rh - zE) * t), m, 0.1);
      if (wm) { const F = { f: (u, v) => A(x0 + (x1 - x0) * u, y1, z + v), len: x1 - x0, h: rh, side: 0 }; paint(c, F, wm, [A(x0, y1, z), A(x1, y1, z), A(xm, y1, z + rh)]); if (o.gw) o.gw(F); }
      const front = [A(x1 + ov, Y1, zE), A(x1 + ov, Y0, zE), A(xm, Y0, z + rh), A(xm, Y1, z + rh)];
      rpaint(c, front, (s, t) => A(x1 + ov - (x1 + ov - xm) * t, Y1 - (Y1 - Y0) * s, zE + (z + rh - zE) * t), m, -0.2);
      const bc = o.barge || shade(m.c, -0.3);
      LN(c, A(x0 - ov, Y1, zE), A(xm, Y1, z + rh), bc, 1.6); LN(c, A(xm, Y1, z + rh), A(x1 + ov, Y1, zE), shade(bc, -0.15), 1.6);
      LN(c, A(xm, Y0, z + rh), A(xm, Y1, z + rh), shade(m.c, 0.3), 1.4); LN(c, A(x1 + ov, Y1, zE), A(x1 + ov, Y0, zE), 'rgba(20,10,5,0.6)', 1.1);
    }
  }
  // barrel vault along x or y on top of a block
  function vault(c, x0, y0, x1, y1, z, m, ax, endM) {
    const n = 12, ar = [], br = [];
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * i / n, cs = Math.cos(a), sn = Math.sin(a);
      if (ax === 'y') { const r = (x1 - x0) / 2, xm = (x0 + x1) / 2, h = r * TL * 0.95; ar.push(W(xm + r * cs, y0, z + h * sn)); br.push(W(xm + r * cs, y1, z + h * sn)); }
      else { const r = (y1 - y0) / 2, ym = (y0 + y1) / 2, h = r * TL * 0.95; ar.push(W(x0, ym + r * cs, z + h * sn)); br.push(W(x1, ym + r * cs, z + h * sn)); }
    }
    const shp = hull(ar.concat(br));
    const g = c.createLinearGradient(shp[0][0], 0, shp[shp.length >> 1][0], 0);
    const col = m.c; g.addColorStop(0, shade(col, 0.1)); g.addColorStop(1, shade(col, -0.25));
    const gg = ax === 'y' ? c.createLinearGradient(ar[0][0], 0, ar[n][0], 0) : c.createLinearGradient(ar[n][0], ar[n][1], ar[0][0], ar[0][1]);
    gg.addColorStop(0, shade(col, ax === 'y' ? -0.25 : 0.12)); gg.addColorStop(0.55, shade(col, 0.05)); gg.addColorStop(1, shade(col, ax === 'y' ? 0.12 : -0.22));
    P(c, shp, gg);
    clip(c, shp, () => {
      for (let i = 1; i < n; i++) LN(c, ar[i], br[i], i % 2 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.14)', 0.6);
      if (m.t === 'tile' || m.t === 'seam' || m.t === 'slate') for (let k = 1; k < 10; k++) { const t = k / 10; const pts = ar.map((p, i) => lerp(p, br[i], t)); c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (const p of pts) c.lineTo(p[0], p[1]); c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 0.6; c.stroke(); }
    });
    P(c, shp, null, OUTL, 0.6);
    // the near end
    const end = br; P(c, end, endM ? shade(endM.c, ax === 'y' ? 0.02 : -0.2) : shade(col, -0.12), OUTL, 0.7);
    c.beginPath(); c.moveTo(end[0][0], end[0][1]); for (const p of end) c.lineTo(p[0], p[1]); c.strokeStyle = shade(col, 0.25); c.lineWidth = 1.4; c.stroke();
    return end;
  }
  // ---------- round things ----------
  const RX = r => r * HW * Math.SQRT2, RY = r => r * HH * Math.SQRT2;
  function cyl(c, x, y, r, z0, h, m, o) {
    o = o || {};
    const p = W(x, y, z0), rx = RX(r), ry = RY(r), top = p[1] - h;
    const body = () => { c.beginPath(); c.ellipse(p[0], p[1], rx, ry, 0, 0, Math.PI); c.lineTo(p[0] - rx, top); c.ellipse(p[0], top, rx, ry, 0, Math.PI, 0, true); c.closePath(); };
    const g = c.createLinearGradient(p[0] - rx, 0, p[0] + rx, 0); g.addColorStop(0, shade(m.c, 0.12)); g.addColorStop(0.35, shade(m.c, 0.02)); g.addColorStop(1, shade(m.c, -0.32));
    body(); c.fillStyle = g; c.fill();
    c.save(); body(); c.clip();
    const at = (a, v) => [p[0] + rx * Math.cos(a), p[1] + ry * Math.sin(a) - v]; // a in 0..PI is the front half
    if (m.t === 'stone' || m.t === 'ashlar' || m.t === 'brick' || m.t === 'adobe') {
      const rh = m.t === 'brick' ? 2 : m.t === 'adobe' ? 6 : 3.6, n = Math.max(6, Math.round(rx / (m.t === 'brick' ? 2.5 : 4)));
      for (let v = rh, k = 0; v < h; v += rh, k++) { c.beginPath(); for (let i = 0; i <= 16; i++) { const q = at(Math.PI * i / 16, v); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.strokeStyle = 'rgba(40,30,20,0.3)'; c.lineWidth = 0.5; c.stroke();
        if (m.t !== 'adobe') for (let i = 0; i < n; i++) { const a = Math.PI * (i + (k % 2) * 0.5) / n; LN(c, at(a, v - rh), at(a, v), 'rgba(40,30,20,0.25)', 0.45); } }
    } else if (m.t === 'plank' || m.t === 'log' || m.t === 'wattle' || m.t === 'metal') {
      const n = Math.max(6, Math.round(rx / 2.2));
      for (let i = 1; i < n; i++) { const a = Math.PI * i / n; LN(c, at(a, 0), at(a, h), 'rgba(40,25,10,0.3)', 0.6); }
      if (m.t === 'wattle') for (let v = 2; v < h; v += 2.4) { c.beginPath(); for (let i = 0; i <= 16; i++) { const q = at(Math.PI * i / 16, v + (i % 2) * 0.6); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.strokeStyle = 'rgba(60,40,18,0.25)'; c.lineWidth = 0.6; c.stroke(); }
    } else if (m.t === 'fut') {
      for (const f of o.bands || [0.62]) { c.beginPath(); for (let i = 0; i <= 16; i++) { const q = at(Math.PI * i / 16, h * f); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.strokeStyle = 'rgba(70,220,240,0.9)'; c.lineWidth = 1.2; c.stroke(); }
    }
    if (o.band) { c.beginPath(); for (let i = 0; i <= 16; i++) { const q = at(Math.PI * i / 16, o.band[0]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.strokeStyle = o.band[1]; c.lineWidth = o.band[2] || 2; c.stroke(); }
    c.beginPath(); c.ellipse(p[0], p[1], rx, ry, 0, 0, Math.PI); c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 2; c.stroke();
    c.restore();
    body(); c.strokeStyle = OUTL; c.lineWidth = 0.6; c.stroke();
    if (o.top !== false) E(c, p[0], top, rx, ry, o.top || shade(m.c, 0.12), OUTL, 0.5);
    return { at, p, rx, ry, top };
  }
  function cone(c, x, y, r, z, h, m, o) {
    o = o || {};
    const p = W(x, y, z), rx = RX(r), ry = RY(r), ap = [p[0], p[1] - h];
    const shp = () => { c.beginPath(); c.moveTo(p[0] - rx, p[1]); c.ellipse(p[0], p[1], rx, ry, 0, Math.PI, 0, true); c.lineTo(ap[0], ap[1]); c.closePath(); };
    const g = c.createLinearGradient(p[0] - rx, 0, p[0] + rx, 0); g.addColorStop(0, shade(m.c, 0.14)); g.addColorStop(0.4, shade(m.c, 0.02)); g.addColorStop(1, shade(m.c, -0.3));
    shp(); c.fillStyle = g; c.fill();
    c.save(); shp(); c.clip();
    const at = (a, t) => [p[0] + rx * Math.cos(a) * (1 - t), p[1] + ry * Math.sin(a) * (1 - t) - h * t];
    if (m.t === 'thatch') {
      const d1 = SG(), d2 = SG(); for (let i = 0; i < rx * h / 5; i++) { const a = R(0, Math.PI), t = R(0, 0.95), q = at(a, t), q2 = at(a + R(-0.03, 0.03), Math.max(0, t - R(0.06, 0.14))); (rnd() < 0.5 ? d1 : d2).add(q, q2); } d1.go(c, 'rgba(90,60,20,0.35)', 0.6); d2.go(c, 'rgba(255,240,190,0.3)', 0.6);
      for (let t = 0.18; t < 0.9; t += 0.16) { c.beginPath(); for (let i = 0; i <= 16; i++) { const q = at(Math.PI * i / 16, t); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.strokeStyle = 'rgba(100,70,25,0.35)'; c.lineWidth = 0.9; c.stroke(); }
    } else if (m.t === 'tile' || m.t === 'slate') {
      for (let t = 0.08; t < 0.95; t += 0.09) { c.beginPath(); for (let i = 0; i <= 16; i++) { const q = at(Math.PI * i / 16, t); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.strokeStyle = 'rgba(20,8,4,0.35)'; c.lineWidth = 0.6; c.stroke(); }
      for (let i = 1; i < 12; i++) LN(c, at(Math.PI * i / 12, 0), ap, 'rgba(20,8,4,0.15)', 0.5);
    } else if (m.t === 'seam') for (let i = 1; i < 10; i++) LN(c, at(Math.PI * i / 10, 0), ap, 'rgba(255,255,255,0.2)', 0.6);
    c.restore();
    shp(); c.strokeStyle = OUTL; c.lineWidth = 0.6; c.stroke();
    c.beginPath(); c.ellipse(p[0], p[1], rx, ry, 0, 0, Math.PI); c.strokeStyle = shade(m.c, -0.45); c.lineWidth = 1.2; c.stroke();
    return ap;
  }
  function dome(c, x, y, r, z, h, m, o) {
    o = o || {};
    const p = W(x, y, z), rx = RX(r), ry = RY(r);
    const shp = () => { c.beginPath(); c.ellipse(p[0], p[1], rx, ry, 0, 0, Math.PI); c.ellipse(p[0], p[1], rx, h, 0, Math.PI, 0); c.closePath(); };
    const g = c.createRadialGradient(p[0] - rx * 0.35, p[1] - h * 0.65, 1, p[0], p[1] - h * 0.3, rx * 1.15);
    g.addColorStop(0, shade(m.c, 0.4)); g.addColorStop(0.5, m.c); g.addColorStop(1, shade(m.c, -0.35));
    shp(); c.fillStyle = g; c.fill();
    c.save(); shp(); c.clip();
    if (o.ribs !== false) for (let i = 1; i < (o.ribs || 8); i++) { const a = Math.PI * i / (o.ribs || 8), cx = p[0] - rx * Math.cos(a); c.beginPath(); c.ellipse(p[0], p[1], Math.abs(rx * Math.cos(a)), h, 0, cx < p[0] ? Math.PI : -Math.PI / 2, cx < p[0] ? Math.PI * 1.5 : 0); c.strokeStyle = 'rgba(0,0,0,0.16)'; c.lineWidth = 0.6; c.stroke(); }
    if (o.rings) for (let k = 1; k < 4; k++) { c.beginPath(); c.ellipse(p[0], p[1] - h * k / 4, rx * Math.sqrt(1 - (k / 4) ** 2), ry * Math.sqrt(1 - (k / 4) ** 2), 0, 0, Math.PI); c.strokeStyle = 'rgba(0,0,0,0.14)'; c.lineWidth = 0.6; c.stroke(); }
    c.restore();
    shp(); c.strokeStyle = OUTL; c.lineWidth = 0.6; c.stroke();
    return [p[0], p[1] - h];
  }
  // ---------- openings on a face ----------
  const WS = [ // window styles by epoch: frame, glass top, glass bottom, muntin, sill
    { fr: '#4a3420', g0: '#3a2a1a', g1: '#120a04' },
    { fr: '#8a6a44', g0: '#3e2c1c', g1: '#140c06' },
    { fr: '#4a3626', g0: '#4e5560', g1: '#1c2026', mun: 1 },
    { fr: '#f1ece0', g0: '#7a95b0', g1: '#2c3a4a', mun: 1, sill: 1 },
    { fr: '#eee8dc', g0: '#8fb2c8', g1: '#36506a', mun: 1, sill: 1 },
    { fr: '#c8d6e2', g0: '#9ff4ff', g1: '#1f9fb8' },
  ];
  function arcPts(F, u, v, w, h, arch) {
    const pts = [F.f(u, v), F.f(u + w, v)], rr = arch ? Math.min(h * 0.6, w * TL * F.len / 2) : 0;
    if (!arch) { pts.push(F.f(u + w, v + h), F.f(u, v + h)); return pts; }
    pts.push(F.f(u + w, v + h - rr));
    for (let i = 1; i < 8; i++) { const a = Math.PI * i / 8; pts.push(F.f(u + w / 2 + w / 2 * Math.cos(a), v + h - rr + rr * Math.sin(a))); }
    pts.push(F.f(u, v + h - rr));
    return pts;
  }
  function win(c, F, u, v, w, h, e, o) {
    o = o || {}; const s = WS[e], fr = F.side ? shade(o.fr || s.fr, -0.2) : (o.fr || s.fr);
    if (o.sh) { fq(c, F, u - w * 0.42, v, w * 0.4, h, F.side ? shade(o.sh, -0.25) : o.sh, 'rgba(0,0,0,0.4)', 0.4); fq(c, F, u + w * 1.02, v, w * 0.4, h, F.side ? shade(o.sh, -0.25) : o.sh, 'rgba(0,0,0,0.4)', 0.4); }
    const outer = arcPts(F, u - w * 0.12, v - 0.8, w * 1.24, h + 1.6, o.arch);
    P(c, outer, fr);
    const inner = arcPts(F, u, v, w, h, o.arch), a = F.f(u, v + h), b = F.f(u, v);
    const g = c.createLinearGradient(a[0], a[1], b[0], b[1]); const lit = o.lit != null ? o.lit : e >= 3 && rnd() < 0.4;
    if (lit) { g.addColorStop(0, '#ffe7a8'); g.addColorStop(1, '#d48a36'); } else { g.addColorStop(0, o.g0 || s.g0); g.addColorStop(1, o.g1 || s.g1); }
    P(c, inner, g);
    if (s.mun && !o.noMun) { fl(c, F, u + w / 2, v, u + w / 2, v + h, fr, 0.6); fl(c, F, u, v + h * 0.55, u + w, v + h * 0.55, fr, 0.6); }
    if (e >= 3 && !lit) P(c, [F.f(u + w * 0.1, v + h * 0.3), F.f(u + w * 0.35, v + h * 0.95), F.f(u + w * 0.5, v + h * 0.95), F.f(u + w * 0.25, v + h * 0.3)], 'rgba(255,255,255,0.16)');
    if (s.sill || o.sill) fq(c, F, u - w * 0.2, v - 1.6, w * 1.4, 1.2, shade(fr, -0.1));
    if (o.hood) fq(c, F, u - w * 0.2, v + h + 0.8, w * 1.4, 1.4, shade(o.hood, F.side ? -0.2 : 0));
  }
  function winRow(c, F, n, v, h, e, o) { o = o || {}; const m = o.m == null ? 0.12 : o.m, w = o.w || Math.min(0.11, (1 - 2 * m) / n * 0.5); for (let i = 0; i < n; i++) { if (o.skip && o.skip.includes(i)) continue; const u = m + (1 - 2 * m) * (i + 0.5) / n - w / 2; win(c, F, u, v, w, h, e, o); } }
  function doorF(c, F, u, w, h, e, o) {
    o = o || {}; const fr = o.fr || ['#4a3420', '#7a5a34', '#5e554a', '#e6e0d2', '#ece6da', '#b8c6d2'][e];
    P(c, arcPts(F, u - w * 0.14, 0, w * 1.28, h + 1.6, o.arch), F.side ? shade(fr, -0.2) : fr);
    const pts = arcPts(F, u, 0, w, h, o.arch), a = F.f(u, h), b = F.f(u, 0);
    const g = c.createLinearGradient(a[0], a[1], b[0], b[1]);
    const dc = o.col || (e === 5 ? '#39c6de' : e === 4 ? '#3a4652' : e === 3 ? '#4a3020' : '#5a3a20');
    g.addColorStop(0, shade(dc, F.side ? -0.1 : 0.1)); g.addColorStop(1, shade(dc, -0.4)); P(c, pts, g);
    if (o.open) P(c, arcPts(F, u + w * 0.08, 0, w * 0.84, h - 1, o.arch), '#140b05');
    else if (e <= 3) { clip(c, pts, () => { for (let k = 1; k < 4; k++) fl(c, F, u + w * k / 4, 0, u + w * k / 4, h, 'rgba(0,0,0,0.3)', 0.5); fl(c, F, u, h * 0.3, u + w, h * 0.3, 'rgba(0,0,0,0.3)', 0.7); fl(c, F, u, h * 0.7, u + w, h * 0.7, 'rgba(0,0,0,0.3)', 0.7); }); const k = F.f(u + w * 0.78, h * 0.45); C(c, k[0], k[1], 0.6, '#e0c060'); }
    else if (e === 5) { const m = F.f(u + w / 2, 0), n = F.f(u + w / 2, h); LN(c, m, n, 'rgba(255,255,255,0.6)', 0.6); }
    else { fl(c, F, u + w / 2, 0, u + w / 2, h, 'rgba(255,255,255,0.3)', 0.6); fq(c, F, u + w * 0.1, h * 0.45, w * 0.3, h * 0.4, 'rgba(160,200,230,0.5)'); fq(c, F, u + w * 0.6, h * 0.45, w * 0.3, h * 0.4, 'rgba(160,200,230,0.5)'); }
    if (o.step) { const s0 = F.f(u - w * 0.25, 0), s1 = F.f(u + w * 1.25, 0), d = F.side ? [-2.2, 1.1] : [2.2, 1.1]; P(c, [s0, s1, [s1[0] + d[0] * (F.side ? -1 : 1) * 0, s1[1] + 2.4], [s0[0], s0[1] + 2.4]], '#9a9488', 'rgba(0,0,0,0.3)', 0.5); }
  }
  function banner(c, F, u, v, w, h, col, o) { // hanging team banner with a light emblem
    o = o || {}; const cc = F.side ? shade(col, -0.2) : col;
    const pts = [F.f(u, v + h), F.f(u + w, v + h), F.f(u + w, v + h * 0.12), F.f(u + w / 2, v), F.f(u, v + h * 0.12)];
    P(c, pts, cc, shade(col, -0.5), 0.5);
    fl(c, F, u - w * 0.15, v + h, u + w * 1.15, v + h, '#c9a24a', 1.1);
    const m = F.f(u + w / 2, v + h * 0.58); if (o.emb !== false) { C(c, m[0], m[1], Math.min(2.2, w * TL * F.len * 0.25), 'rgba(255,255,255,0.75)'); }
    clip(c, pts, () => fq(c, F, u, v, w * 0.3, h, 'rgba(255,255,255,0.12)'));
  }
  function clock(c, F, u, v, r) { const p = F.f(u, v); E(c, p[0], p[1], r * 0.8, r, '#f4efe0', '#3a3028', 0.7); L(c, p[0], p[1], p[0], p[1] - r * 0.7, '#2a2018', 0.7); L(c, p[0], p[1], p[0] + r * 0.45, p[1] + r * 0.1, '#2a2018', 0.7); }
  // ---------- ground ----------
  function ground(c, x0, y0, x1, y1, col, kind, o) {
    o = o || {};
    const pts = [W(x0, y0), W(x1, y0), W(x1, y1), W(x0, y1)];
    P(c, pts, col, o.edge || 'rgba(0,0,0,0.18)', 0.8);
    clip(c, pts, () => {
      if (kind === 'cobble' || kind === 'flag' || kind === 'tile') {
        const st = kind === 'cobble' ? 0.11 : kind === 'flag' ? 0.16 : 0.25;
        const g = SG();
        for (let y = y0; y < y1; y += st) { g.add(W(x0, y), W(x1, y)); for (let x = x0 + ((Math.round((y - y0) / st) % 2) * st / 2) - st; x < x1; x += st) { if (rnd() < 0.5) P(c, [W(x, y), W(x + st, y), W(x + st, y + st), W(x, y + st)], shade(col, R(-0.08, 0.06))); g.add(W(x, y), W(x, y + st)); } }
        g.go(c, kind === 'tile' ? 'rgba(255,255,255,0.18)' : 'rgba(40,30,20,0.25)', 0.45);
      } else if (kind === 'dirt') {
        for (let i = 0; i < 40; i++) { const p = W(R(x0, x1), R(y0, y1)); E(c, p[0], p[1], R(1, 4), R(0.5, 2), rnd() < 0.5 ? 'rgba(60,40,20,0.15)' : 'rgba(255,240,200,0.1)'); }
        for (let i = 0; i < 14; i++) { const p = W(R(x0, x1), R(y0, y1)); C(c, p[0], p[1], R(0.5, 1.1), 'rgba(140,130,115,0.7)'); }
      } else if (kind === 'grass') {
        for (let i = 0; i < 60; i++) { const p = W(R(x0, x1), R(y0, y1)); L(c, p[0], p[1], p[0] + R(-0.6, 0.6), p[1] - R(1, 2.2), rnd() < 0.5 ? 'rgba(40,90,20,0.6)' : 'rgba(150,200,90,0.5)', 0.6); }
      } else if (kind === 'gravel') {
        for (let i = 0; i < 90; i++) { const p = W(R(x0, x1), R(y0, y1)); C(c, p[0], p[1], 0.45, rnd() < 0.5 ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.25)'); }
      } else if (kind === 'conc') {
        for (let x = Math.ceil(x0 / 0.5) * 0.5; x < x1; x += 0.5) LN(c, W(x, y0), W(x, y1), 'rgba(0,0,0,0.14)', 0.5);
        for (let y = Math.ceil(y0 / 0.5) * 0.5; y < y1; y += 0.5) LN(c, W(x0, y), W(x1, y), 'rgba(0,0,0,0.14)', 0.5);
      } else if (kind === 'fut') {
        for (let x = Math.ceil(x0 / 0.5) * 0.5; x < x1; x += 0.5) LN(c, W(x, y0), W(x, y1), 'rgba(255,255,255,0.5)', 0.5);
        for (let y = Math.ceil(y0 / 0.5) * 0.5; y < y1; y += 0.5) LN(c, W(x0, y), W(x1, y), 'rgba(255,255,255,0.5)', 0.5);
      } else if (kind === 'plank') {
        for (let x = x0; x < x1; x += 0.1) { P(c, [W(x, y0), W(x + 0.1, y0), W(x + 0.1, y1), W(x, y1)], shade(col, R(-0.08, 0.06)), 'rgba(30,18,8,0.4)', 0.5); }
      }
    });
    if (o.curb) { LN(c, W(x0, y1), W(x1, y1), o.curb, 1.6); LN(c, W(x1, y1), W(x1, y0), shade(o.curb, -0.2), 1.6); }
    return pts;
  }
  function diskG(c, x, y, r, col, o) { o = o || {}; const p = W(x, y); E(c, p[0], p[1], RX(r), RY(r), col, o.st || 'rgba(0,0,0,0.25)', o.lw || 0.8); if (o.ring) { E(c, p[0], p[1], RX(r) * 0.86, RY(r) * 0.86, null, o.ring, 1.2); } }
  // path strip between two tile points
  function pathG(c, a, b, w, col, kind) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2;
    const q = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
    const pts = q.map(p => W(p[0], p[1]));
    P(c, pts, col);
    clip(c, pts, () => {
      if (kind === 'stones') for (let t = 0; t < 1; t += 0.11 / l) { const p = W(a[0] + dx * t + R(-0.3, 0.3) * nx * 2, a[1] + dy * t + R(-0.3, 0.3) * ny * 2); E(c, p[0], p[1], R(1.6, 2.6), R(0.9, 1.4), shade('#a8a090', R(-0.1, 0.1)), 'rgba(0,0,0,0.3)', 0.4); }
      else if (kind === 'cobble') for (let t = 0; t < 1; t += 0.06 / l) for (let s = -1; s <= 1; s += 0.5) { const p = W(a[0] + dx * t + s * nx * 0.8, a[1] + dy * t + s * ny * 0.8); E(c, p[0], p[1], 1.4, 0.8, shade(col, R(-0.1, 0.08)), 'rgba(0,0,0,0.25)', 0.3); }
      else for (let i = 0; i < l * 30; i++) { const t = rnd(), p = W(a[0] + dx * t + R(-1, 1) * nx, a[1] + dy * t + R(-1, 1) * ny); C(c, p[0], p[1], 0.5, 'rgba(0,0,0,0.12)'); }
    });
    LN(c, pts[0], pts[1], 'rgba(0,0,0,0.18)', 0.7); LN(c, pts[2], pts[3], 'rgba(255,255,255,0.15)', 0.7);
  }
  // shadows of blocks / cylinders, all filled once (sun from the upper left)
  const SH = [];
  function shBox(x0, y0, x1, y1, h) { const dx = h * 0.62, dy = h * 0.26, b = [W(x0, y0), W(x1, y0), W(x1, y1), W(x0, y1)]; SH.push(hull(b.concat(b.map(p => [p[0] + dx, p[1] + dy])))); }
  function shCyl(x, y, r, h) { const p = W(x, y), pts = []; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; pts.push([p[0] + RX(r) * Math.cos(a), p[1] + RY(r) * Math.sin(a)]); pts.push([p[0] + RX(r) * Math.cos(a) + h * 0.62, p[1] + RY(r) * Math.sin(a) + h * 0.26]); } SH.push(hull(pts)); }
  function shFlush(c, a) { if (!SH.length) return; c.beginPath(); for (const pts of SH) { c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.closePath(); } c.fillStyle = `rgba(12,22,6,${a || 0.3})`; c.fill('nonzero'); SH.length = 0; }
  // ---------- props ----------
  function flagP(c, x, y, z, h, col, o) {
    o = o || {}; const p = W(x, y, z);
    L(c, p[0] + 0.5, p[1], p[0] + 0.5, p[1] - h, 'rgba(0,0,0,0.35)', 1.4); L(c, p[0], p[1], p[0], p[1] - h, o.pole || '#d8d2c4', 1.2); C(c, p[0], p[1] - h - 0.8, 1.1, '#e8c860');
    const fw = o.w || 12, fh = o.fh || 7, t = p[1] - h + 0.5;
    c.beginPath(); c.moveTo(p[0], t); c.bezierCurveTo(p[0] + fw * 0.35, t - 1.6, p[0] + fw * 0.65, t + 1.6, p[0] + fw, t + 0.4); c.lineTo(p[0] + fw, t + fh + 0.4); c.bezierCurveTo(p[0] + fw * 0.65, t + fh + 1.6, p[0] + fw * 0.35, t + fh - 1.6, p[0], t + fh); c.closePath();
    const g = c.createLinearGradient(p[0], 0, p[0] + fw, 0); g.addColorStop(0, shade(col, 0.15)); g.addColorStop(0.5, shade(col, -0.15)); g.addColorStop(1, shade(col, 0.05));
    c.fillStyle = g; c.fill(); c.strokeStyle = shade(col, -0.5); c.lineWidth = 0.5; c.stroke();
  }
  function tree(c, x, y, s, col) { s = s || 1; const p = W(x, y); shCyl(x, y, 0.12 * s, 14 * s); L(c, p[0], p[1], p[0], p[1] - 6 * s, '#5a3d22', 1.6 * s); const cc = col || '#4f8a2c'; for (const [dx, dy, r] of [[0, -9, 5], [-3, -7, 3.6], [3, -7, 3.6], [0, -12, 3.5]]) C(c, p[0] + dx * s, p[1] + dy * s, r * s, shade(cc, dy < -10 ? 0.12 : dx < 0 ? 0.04 : -0.12), 'rgba(20,40,10,0.4)', 0.4); }
  function bush(c, x, y, col) { const p = W(x, y); E(c, p[0], p[1] - 2, 4, 2.6, col || '#5a8f34', 'rgba(20,40,10,0.45)', 0.5); E(c, p[0] - 1, p[1] - 3, 2, 1.2, 'rgba(255,255,255,0.15)'); }
  function barrel(c, x, y, col) { const p = W(x, y); const cc = col || '#7a5232'; c.fillStyle = cc; c.fillRect(p[0] - 2.6, p[1] - 7, 5.2, 7); E(c, p[0], p[1], 2.6, 1.2, shade(cc, -0.3)); E(c, p[0], p[1] - 7, 2.6, 1.2, shade(cc, 0.25), 'rgba(0,0,0,0.4)', 0.4); L(c, p[0] - 2.6, p[1] - 2, p[0] + 2.6, p[1] - 2, 'rgba(30,30,30,0.6)', 0.7); L(c, p[0] - 2.6, p[1] - 5, p[0] + 2.6, p[1] - 5, 'rgba(30,30,30,0.6)', 0.7); }
  function crate(c, x, y, s, col) { s = s || 0.1; const F = bx(c, x - s, y - s, x + s, y + s, 0, s * 34, { c: col || '#a07a48', t: 'plank' }); fl(c, F.L, 0, 0, 1, F.L.h, 'rgba(40,20,5,0.5)', 0.6); fl(c, F.R, 0, 0, 1, F.R.h, 'rgba(40,20,5,0.5)', 0.6); }
  function sack(c, x, y, col) { const p = W(x, y); E(c, p[0], p[1] - 2.8, 3.6, 3.2, col || '#cdb88c', 'rgba(60,40,20,0.5)', 0.5); E(c, p[0], p[1] - 6, 1.4, 1, shade(col || '#cdb88c', -0.2)); }
  function pot(c, x, y, col) { const p = W(x, y); E(c, p[0], p[1] - 3, 2.6, 3.2, col || '#b8643a', 'rgba(50,20,10,0.6)', 0.5); c.fillStyle = shade(col || '#b8643a', -0.2); c.fillRect(p[0] - 1, p[1] - 7.4, 2, 1.8); E(c, p[0] - 0.8, p[1] - 4, 0.8, 1.4, 'rgba(255,255,255,0.2)'); }
  function logpile(c, x, y, n) { for (let i = 0; i < n; i++) { const p = W(x + (i % 3) * 0.09, y - (i % 3) * 0.09, Math.floor(i / 3) * 3); L(c, p[0] - 6, p[1] - 3, p[0] + 2, p[1] + 1, '#6e4a2c', 3); L(c, p[0] - 6, p[1] - 3.6, p[0] + 2, p[1] + 0.4, 'rgba(255,230,190,0.25)', 0.7); E(c, p[0] + 2, p[1] + 1, 1.4, 1.6, '#c9a06a', 'rgba(60,35,15,0.6)', 0.4); } }
  function hay(c, x, y) { const p = W(x, y); E(c, p[0], p[1] - 3, 5, 3.6, '#d8b860', 'rgba(110,80,20,0.6)', 0.6); for (let i = 0; i < 5; i++) L(c, p[0] - 4 + i * 2, p[1] - 1, p[0] - 3 + i * 2, p[1] - 5.5, 'rgba(140,100,30,0.4)', 0.5); }
  function fence(c, pts, col, h) { h = h || 5; for (let i = 0; i < pts.length - 1; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[i + 1]; const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) * 6)); for (let k = 0; k <= n; k++) { const p = W(x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n); L(c, p[0], p[1], p[0], p[1] - h, col, 1.1); } for (const f of [0.75, 0.35]) LN(c, W(x1, y1, h * f), W(x2, y2, h * f), col, 0.8); } }
  function stakes(c, pts, h) { for (let i = 0; i < pts.length - 1; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[i + 1], n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) * 9)); for (let k = 0; k < n; k++) { const p = W(x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n), hh = h + (k % 3) - 1; c.fillStyle = k % 2 ? '#7a5232' : '#8f6440'; c.fillRect(p[0] - 1.6, p[1] - hh, 3.2, hh); P(c, [[p[0] - 1.6, p[1] - hh], [p[0], p[1] - hh - 3], [p[0] + 1.6, p[1] - hh]], '#a8845a'); L(c, p[0] + 1.6, p[1] - hh, p[0] + 1.6, p[1], 'rgba(0,0,0,0.3)', 0.6); } } }
  function lamp(c, x, y, e) { const p = W(x, y); L(c, p[0], p[1], p[0], p[1] - 12, '#2a2a2a', 1); E(c, p[0], p[1] - 13, 1.6, 1.8, e >= 4 ? '#fff6c0' : '#ffd36a', '#2a2a2a', 0.5); }
  function fire(c, x, y) { const f = W(x, y); for (let k = 0; k < 7; k++) C(c, f[0] + Math.cos(k) * 3.6, f[1] + Math.sin(k) * 1.8, 1.1, '#8a8070'); E(c, f[0], f[1] - 1.5, 2.6, 2.2, '#e8762a'); E(c, f[0], f[1] - 2.8, 1.3, 2, '#ffd86a'); }
  function fountain(c, x, y, r, e) { const p = W(x, y); E(c, p[0], p[1], RX(r), RY(r), '#b8b2a4', OUTL, 0.6); E(c, p[0], p[1] - 2.5, RX(r), RY(r), '#d0cabc', OUTL, 0.5); E(c, p[0], p[1] - 2.5, RX(r) * 0.82, RY(r) * 0.82, e === 5 ? '#7fe6f2' : '#5aa0c8'); E(c, p[0] - 1, p[1] - 3, RX(r) * 0.3, RY(r) * 0.25, 'rgba(255,255,255,0.4)'); c.fillStyle = '#c8c2b4'; c.fillRect(p[0] - 1.2, p[1] - 9, 2.4, 7); E(c, p[0], p[1] - 9, 3, 1.2, '#d8d2c4', OUTL, 0.4); L(c, p[0], p[1] - 10, p[0] - 2, p[1] - 13, 'rgba(200,235,255,0.8)', 0.8); L(c, p[0], p[1] - 10, p[0] + 2, p[1] - 13, 'rgba(200,235,255,0.8)', 0.8); }
  function col_(c, x, y, z, h, r, colr) { const p = W(x, y, z), rx = RX(r); const g = c.createLinearGradient(p[0] - rx, 0, p[0] + rx, 0); g.addColorStop(0, shade(colr, 0.15)); g.addColorStop(1, shade(colr, -0.3)); c.fillStyle = g; c.fillRect(p[0] - rx, p[1] - h, rx * 2, h); c.fillStyle = shade(colr, 0.1); c.fillRect(p[0] - rx - 0.8, p[1] - h, rx * 2 + 1.6, 1.4); c.fillRect(p[0] - rx - 0.8, p[1] - 1.4, rx * 2 + 1.6, 1.4); for (let i = -1; i <= 1; i++) L(c, p[0] + i * rx * 0.5, p[1] - h + 1.5, p[0] + i * rx * 0.5, p[1] - 1.5, 'rgba(0,0,0,0.12)', 0.4); }
  function chim(c, x, y, z, h, m) { bx(c, x - 0.06, y - 0.06, x + 0.06, y + 0.06, z, h, m || M.brickD, '#3a3030'); bx(c, x - 0.075, y - 0.075, x + 0.075, y + 0.075, z + h, 1.6, { c: '#6a6460', t: 'conc' }); }
  // merlons along the top of a block (back edges first)
  function merlons(c, x0, y0, x1, y1, z, m, o) {
    o = o || {}; const w = o.w || 0.09, st = o.st || 0.2, h = o.h || 4, d = 0.07;
    const mp = { c: m.c, t: 'plain' }, row = (pts) => { for (const [x, y] of pts) bx(c, x - w / 2, y - w / 2, x + w / 2, y + w / 2, z, h, mp); };
    const along = (a, b, fixed, isX) => { const out = []; const n = Math.max(1, Math.round((b - a) / st)); for (let i = 0; i <= n; i++) { const t = a + (b - a) * i / n; out.push(isX ? [t, fixed] : [fixed, t]); } return out; };
    row(along(x0 + d, x1 - d, y0 + d, true)); row(along(y0 + d, y1 - d, x0 + d, false).slice(1));
    const fy = along(x0 + d, x1 - d, y1 - d, true), fx = along(y0 + d, y1 - d, x1 - d, false).reverse();
    row(fy.concat(fx.slice(1)).sort((p, q) => (p[0] + p[1]) - (q[0] + q[1])));
  }
  function stepsF(c, x0, y0, x1, y1, z, n, m, dir) { // stairs rising toward -y (dir 'y') or -x (dir 'x') up to height z
    for (let i = 0; i < n; i++) { const h = z * (i + 1) / n, t = i / n; if (dir === 'x') bx(c, x0, y0, x1 - (x1 - x0) * t, y1, 0, h, m, shade(m.c, 0.15)); else bx(c, x0, y0, x1, y1 - (y1 - y0) * t, 0, h, m, shade(m.c, 0.15)); }
  }
  return { TL, M, RF, WS, prism, bx, faces, paint, fq, fl, gable, hip, mansard, loft, vault, cyl, cone, dome, win, winRow, doorF, banner, clock, ground, diskG, pathG, shBox, shCyl, shFlush, flagP, tree, bush, barrel, crate, sack, pot, logpile, hay, fence, stakes, lamp, fire, fountain, col_, chim, merlons, stepsF, eaveShadow, lerp, LN, R, seed(s) { rnd = mulberry32(s); }, rnd: () => rnd() };
})();
const B2T = (() => {
  const K = B2D, { M, RF } = K;
  const { bx, gable, hip, mansard, vault, cyl, cone, dome, win, winRow, doorF, banner, clock, ground, diskG, pathG, shBox, shCyl, shFlush, flagP, tree, bush, barrel, crate, sack, pot, logpile, hay, fence, stakes, lamp, fire, fountain, col_, chim, merlons, stepsF, fq, fl, LN, R, faces, paint } = K;
  const Wt = (x, y, z) => W(x, y, z);
  // door on a cylinder wall, centred at angle a (PI/2 = facing the viewer)
  function cylDoor(c, cy, a, hw, h, col, arch) {
    const pts = []; const n = 6;
    for (let i = 0; i <= n; i++) pts.push(cy.at(a - hw + 2 * hw * i / n, 0));
    for (let i = n; i >= 0; i--) { const t = i / n, u = a - hw + 2 * hw * t; pts.push(cy.at(u, h - (arch ? (1 - Math.sin(Math.PI * t)) * h * 0.25 : 0) - (arch ? h * 0.1 : 0))); }
    P(c, pts, col || '#1e1208', 'rgba(0,0,0,0.5)', 0.6);
    return pts;
  }
  function cylWin(c, cy, a, hw, v, h, e) { const pts = []; for (let i = 0; i <= 4; i++) pts.push(cy.at(a - hw + 2 * hw * i / 4, v)); for (let i = 4; i >= 0; i--) pts.push(cy.at(a - hw + 2 * hw * i / 4, v + h)); P(c, pts, e >= 5 ? '#5fe0f0' : e >= 3 ? '#2c3a4a' : '#1c1208', 'rgba(0,0,0,0.45)', 0.5); }
  // a dormer standing on the front (+y) slope of a gable roof along x
  function dormer(c, x0, x1, yf, zf, h, rh, depth, wm, rm, e, lit) {
    const yb = yf - depth, A = (x, y, z) => W(x, y, z);
    const F = { f: (u, v) => A(x0 + (x1 - x0) * u, yf, zf + v), len: x1 - x0, h, side: 0 };
    paint(c, F, wm, [A(x0, yf, zf), A(x1, yf, zf), A(x1, yf, zf + h), A(x0, yf, zf + h)]);
    const FR = { f: (u, v) => A(x1, yf - depth * u, zf + v), len: depth, h, side: 1 };
    paint(c, FR, wm, [A(x1, yf, zf), A(x1, yb, zf + h), A(x1, yf, zf + h)]);
    win(c, F, 0.25, 1.2, 0.5, h - 2.6, e, { lit });
    gable(c, x0, yb, x1, yf, zf + h, rh, rm, wm, 'y', 0.04);
  }
  function totem(c, x, y, h, col) {
    const p = Wt(x, y, 0); c.fillStyle = '#6a4626'; c.fillRect(p[0] - 1.8, p[1] - h, 3.6, h); L(c, p[0] + 1.8, p[1] - h, p[0] + 1.8, p[1], 'rgba(0,0,0,0.35)', 0.8);
    for (let k = 0; k < 3; k++) { const y0 = p[1] - h + 3 + k * (h / 3.4); c.fillStyle = ['#c0392b', '#e8b84a', '#2a2a2a'][k]; c.fillRect(p[0] - 1.8, y0, 3.6, 1.6); C(c, p[0] - 0.6, y0 + 3.4, 0.6, '#f0e0c0'); C(c, p[0] + 0.8, y0 + 3.4, 0.6, '#f0e0c0'); }
    P(c, [[p[0] - 1.8, p[1] - h + 2], [p[0] - 7, p[1] - h - 1], [p[0] - 1.8, p[1] - h + 5]], col, shade(col, -0.5), 0.4); P(c, [[p[0] + 1.8, p[1] - h + 2], [p[0] + 7, p[1] - h - 1], [p[0] + 1.8, p[1] - h + 5]], shade(col, -0.2), shade(col, -0.5), 0.4);
    P(c, [[p[0] - 2.4, p[1] - h], [p[0], p[1] - h - 4], [p[0] + 2.4, p[1] - h]], '#8a6038');
  }
  function tusks(c, a, b, h) { for (const d of [0, 1.8]) { const p = Wt(a[0], a[1]), q = Wt(b[0], b[1]); c.beginPath(); c.moveTo(p[0] + d, p[1]); c.quadraticCurveTo((p[0] + q[0]) / 2 + d, Math.min(p[1], q[1]) - h * 1.6, q[0] + d, q[1]); c.strokeStyle = d ? 'rgba(120,110,90,0.6)' : '#f2ead6'; c.lineWidth = 2.2; c.stroke(); } }
  function obelisk(c, x, y, z, h, col) { bx(c, x - 0.06, y - 0.06, x + 0.06, y + 0.06, z, h, { c: col, t: 'ashlar' }); const t = Wt(x, y, z + h); P(c, [[t[0] - 3.4, t[1]], [t[0], t[1] - 6], [t[0], t[1] + 1.7]], shade(col, 0.15)); P(c, [[t[0], t[1] + 1.7], [t[0], t[1] - 6], [t[0] + 3.4, t[1]]], shade(col, -0.2)); }
  function brazier(c, x, y, z) { const p = Wt(x, y, z); c.fillStyle = '#5a4a3a'; c.fillRect(p[0] - 0.8, p[1] - 8, 1.6, 8); E(c, p[0], p[1] - 8, 2.6, 1.2, '#7a6248'); E(c, p[0], p[1] - 9.6, 1.6, 2.2, '#ffb340'); E(c, p[0], p[1] - 10.2, 0.8, 1.4, '#fff0a0'); }
  function bed(c, x0, y0, x1, y1, fl_) { ground(c, x0, y0, x1, y1, '#4d7a2e', 'grass', { edge: '#6a5a40' }); if (fl_) for (let i = 0; i < 8; i++) { const p = Wt(R(x0 + 0.03, x1 - 0.03), R(y0 + 0.03, y1 - 0.03)); C(c, p[0], p[1] - 1, 0.9, ['#e05a4a', '#f2d24a', '#f4f0f0', '#d07ad8'][i % 4]); } }

  // ================= TOWN CENTRE =================
  function tc(c, e, col) {
    if (e === 0) {
      ground(c, -1.42, -1.42, 1.42, 1.42, '#8a7350', 'dirt');
      pathG(c, [0.35, 0.35], [1.25, 1.25], 0.5, '#73603e', 'stones');
      shCyl(-0.2, -0.2, 0.95, 50); shCyl(0.95, -0.75, 0.4, 24); shCyl(-0.95, 0.8, 0.38, 22); shFlush(c, 0.3);
      stakes(c, [[-1.38, 0.5], [-1.38, -1.38], [0.5, -1.38]], 9);
      { const h = cyl(c, 0.95, -0.8, 0.3, 0, 9, M.wattle, { top: false }); cylDoor(c, h, Math.PI * 0.6, 0.35, 7); cone(c, 0.95, -0.8, 0.42, 9, 20, RF.thatch); }
      // the great round hall
      const hall = cyl(c, -0.2, -0.2, 0.86, 0, 15, M.wattle, { top: false });
      cylDoor(c, hall, Math.PI / 2, 0.2, 12, '#1a1006', true);
      { const a = hall.at(Math.PI / 2 - 0.24, 0), b = hall.at(Math.PI / 2 + 0.24, 0); L(c, a[0], a[1], a[0], a[1] - 14, '#5a3c20', 2); L(c, b[0], b[1], b[0], b[1] - 14, '#5a3c20', 2); }
      cone(c, -0.2, -0.2, 1.04, 15, 46, RF.thatch);
      { const t = Wt(-0.2, -0.2, 61); P(c, [[t[0] - 4, t[1] + 4], [t[0], t[1] - 3], [t[0] + 4, t[1] + 4]], '#a88a48', 'rgba(60,40,10,0.6)', 0.5); L(c, t[0] - 3, t[1] - 4, t[0] + 3, t[1] + 2, '#6a4626', 1.2); L(c, t[0] + 3, t[1] - 4, t[0] - 3, t[1] + 2, '#6a4626', 1.2); }
      // porch roof over the door
      { const p = hall.at(Math.PI / 2, 15); P(c, [[p[0] - 9, p[1] + 4], [p[0], p[1] - 4], [p[0] + 9, p[1] + 4], [p[0], p[1] + 7]], '#b8954e', 'rgba(70,45,15,0.7)', 0.6); }
      tusks(c, [0.5, 0.25], [0.25, 0.5], 12);
      { const hide = [Wt(-1.15, -0.05, 3), Wt(-0.85, 0.25, 3), Wt(-0.85, 0.25, 13), Wt(-1.15, -0.05, 13)]; for (const q of [Wt(-1.18, -0.08), Wt(-0.82, 0.28)]) L(c, q[0], q[1], q[0], q[1] - 15, '#5a3c20', 1.4); P(c, hide, '#b08458', 'rgba(60,35,15,0.7)', 0.6); }
      { const h = cyl(c, -0.95, 0.8, 0.28, 0, 8, M.wattle, { top: false }); cylDoor(c, h, Math.PI / 2, 0.35, 6); cone(c, -0.95, 0.8, 0.4, 8, 18, RF.thatchD); }
      fire(c, 1.0, 0.05);
      totem(c, 0.58, 1.02, 24, col); totem(c, 1.02, 0.58, 24, col);
      flagP(c, -0.2, -0.2, 64, 12, col, { pole: '#6a4626' });
      return;
    }
    if (e === 1) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#cbb486', 'flag');
      pathG(c, [-0.2, 1.1], [-0.2, 1.45], 0.75, '#bfa676', 'cobble');
      shBox(-1.35, -1.35, 1.05, 0.75, 8); shBox(-1.2, -1.2, 0.9, 0.15, 34); shBox(-0.85, -0.95, 0.45, -0.15, 52); shFlush(c, 0.3);
      bx(c, -1.35, -1.35, 1.05, 0.75, 0, 6, M.lime, '#e2d4b0');
      const H = bx(c, -1.2, -1.2, 0.9, 0.15, 6, 24, M.adobe, false);
      winRow(c, H.R, 4, 12, 5, 1, { w: 0.06 }); banner(c, H.R, 0.2, 6, 0.1, 16, col); banner(c, H.R, 0.7, 6, 0.1, 16, col);
      P(c, [Wt(-1.2, -1.2, 30), Wt(0.9, -1.2, 30), Wt(0.9, 0.15, 30), Wt(-1.2, 0.15, 30)], '#c4a878', 'rgba(0,0,0,0.3)', 0.5);
      // upper tier and the shrine
      const U = bx(c, -0.85, -0.95, 0.45, -0.15, 30, 16, M.adobe, '#c8ab7a');
      winRow(c, U.L, 3, 5, 6, 1, { w: 0.05 }); winRow(c, U.R, 2, 5, 6, 1, { w: 0.07 });
      merlons(c, -0.85, -0.95, 0.45, -0.15, 46, M.adobe, { h: 2.6, st: 0.13, w: 0.06 });
      bx(c, -0.42, -0.72, 0.02, -0.38, 46, 9, M.lime);
      hip(c, -0.42, -0.72, 0.02, -0.38, 55, 9, RF.tile, 0.04);
      merlons(c, -1.2, -1.2, 0.9, 0.15, 30, M.adobe, { h: 2.8, st: 0.14, w: 0.065 });
      // colonnade in front of the hall
      doorF(c, H.L, 0.42, 0.16, 16, 1, { open: 1 });
      bx(c, -1.2, 0.15, 0.9, 0.62, 6, 1.6, M.lime, '#ece2c8');
      for (let i = 0; i < 7; i++) col_(c, -1.08 + i * 0.3, 0.52, 7.6, 19.5, 0.055, '#f1e8d0');
      const T = bx(c, -1.24, 0.12, 0.94, 0.66, 27, 4.5, M.lime, '#efe4c8');
      fq(c, T.L, 0, 1, 1, 2.2, shade(col, -0.1)); fq(c, T.R, 0, 1, 1, 2.2, shade(col, -0.3));
      stepsF(c, -0.55, 0.75, 0.15, 1.12, 6, 4, M.lime, 'y');
      obelisk(c, 0.92, 0.6, 6, 26, '#e6d8b4'); obelisk(c, 0.92, -1.2, 6, 26, '#e6d8b4');
      brazier(c, -0.65, 1.05, 0); brazier(c, 0.25, 1.05, 0);
      flagP(c, -0.2, -0.55, 64, 14, col);
      return;
    }
    if (e === 2) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#9a9284', 'cobble');
      pathG(c, [-0.3, 0.6], [-0.3, 1.45], 0.42, '#7e776c', 'cobble');
      shBox(-1.33, -1.08, 0.78, 0.28, 50); shBox(-0.55, 0.1, -0.05, 0.6, 80); shFlush(c, 0.3);
      // hall: stone arcade below, timber upper floor, steep tiled roof
      const G = bx(c, -1.3, -1.05, 0.75, 0.25, 0, 14, M.stone, false);
      for (let i = 0; i < 6; i++) { if (i === 2 || i === 3) continue; doorF(c, G.L, 0.06 + i * 0.155, 0.1, 11, 2, { arch: 1, open: 1, fr: '#8a8274' }); }
      doorF(c, G.R, 0.3, 0.2, 10, 2, { arch: 1 }); win(c, G.R, 0.68, 4, 0.12, 6, 2);
      const U = bx(c, -1.33, -1.08, 0.78, 0.28, 14, 13, M.timber, false);
      winRow(c, U.L, 6, 3.5, 6, 2, { w: 0.05, skip: [2, 3] }); winRow(c, U.R, 3, 3.5, 6, 2, { w: 0.1 });
      banner(c, U.L, 0.1, 0, 0.05, 11, col); banner(c, U.L, 0.85, 0, 0.05, 11, col);
      gable(c, -1.33, -1.08, 0.78, 0.28, 27, 30, RF.tile, M.timber, 'x', 0.08, { gw: F => { win(c, F, 0.44, 6, 0.12, 8, 2); } });
      { const zf = 27 + 30 * (0.28 + 0.08 - 0.02) / (0.68 + 0.08) - 1; dormer(c, -1.1, -0.85, 0.02, zf, 7, 6, 0.2, M.timber, RF.tile, 2); dormer(c, 0.25, 0.5, 0.02, zf, 7, 6, 0.2, M.timber, RF.tile, 2); }
      chim(c, 0.45, -0.55, 50, 8, M.stoneD);
      // the clock tower on the front of the hall
      const T = bx(c, -0.55, 0.1, -0.05, 0.6, 0, 58, M.ashlar, false);
      doorF(c, T.L, 0.3, 0.4, 13, 2, { arch: 1, step: 1 }); win(c, T.L, 0.4, 22, 0.2, 9, 2, { arch: 1 }); win(c, T.R, 0.4, 22, 0.2, 9, 2, { arch: 1 });
      clock(c, T.L, 0.5, 38, 4.4); clock(c, T.R, 0.5, 38, 4.4);
      win(c, T.L, 0.3, 46, 0.14, 7, 2, { arch: 1 }); win(c, T.L, 0.56, 46, 0.14, 7, 2, { arch: 1 }); win(c, T.R, 0.3, 46, 0.14, 7, 2, { arch: 1 }); win(c, T.R, 0.56, 46, 0.14, 7, 2, { arch: 1 });
      bx(c, -0.58, 0.07, -0.02, 0.63, 55, 3, M.ashlar);
      hip(c, -0.55, 0.1, -0.05, 0.6, 58, 24, RF.tile, 0.05);
      fountain(c, -1.0, 0.95, 0.24, 2); lamp(c, 0.95, 0.75, 2);
      barrel(c, 1.0, 0.45); crate(c, 1.12, 0.2, 0.08);
      flagP(c, -0.3, 0.35, 82, 12, col);
      return;
    }
    if (e === 3) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#d4ccb6', 'gravel');
      bed(c, -1.3, 0.35, -0.75, 1.3, 1); bed(c, -0.05, 0.75, 0.45, 1.3, 1);
      pathG(c, [-0.2, 0.35], [-0.2, 1.4], 0.45, '#c2b89e', 'cobble');
      shBox(-1.35, -1.15, 0.95, 0.05, 50); shBox(0.55, -0.6, 1.25, 0.95, 40); shFlush(c, 0.28);
      const sh = shade(col, -0.25);
      const Mn = bx(c, -1.35, -1.15, 0.95, 0.05, 0, 30, M.cream, false);
      for (const F of [Mn.L, Mn.R]) { fq(c, F, 0, 14.5, 1, 1.6, '#f4efe2'); fq(c, F, 0, 28, 1, 2.4, '#f6f2e8'); }
      winRow(c, Mn.L, 8, 3.5, 8.5, 3, { w: 0.04, sh, skip: [3, 4] }); winRow(c, Mn.L, 8, 17.5, 8.5, 3, { w: 0.04, sh, skip: [3, 4] });
      winRow(c, Mn.R, 3, 3.5, 8.5, 3, { w: 0.07, sh }); winRow(c, Mn.R, 3, 17.5, 8.5, 3, { w: 0.07, sh });
      mansard(c, -1.35, -1.15, 0.95, 0.05, 30, 12, 5, RF.slate);
      { const F = { f: (u, v) => Wt(-1.35 + 0.05 + 2.3 * u, 0.05 - 0.04, 30 + v), len: 2.3, h: 10, side: 0 }; for (const u of [0.12, 0.3, 0.7, 0.88]) win(c, F, u, 2, 0.03, 5.5, 3, { lit: false }); }
      // central pavilion with a pediment
      const Pv = bx(c, -0.6, -0.2, 0.2, 0.35, 0, 34, M.ashlar, false);
      doorF(c, Pv.L, 0.4, 0.2, 13, 3, { arch: 1, step: 1 }); win(c, Pv.L, 0.42, 19, 0.16, 10, 3, { arch: 1 });
      for (const u of [0.08, 0.27, 0.73, 0.92]) fq(c, Pv.L, u - 0.03, 0, 0.06, 34, '#f4efe4', 'rgba(0,0,0,0.15)', 0.4);
      win(c, Pv.L, 0.15, 19, 0.06, 9, 3, { sh }); win(c, Pv.L, 0.8, 19, 0.06, 9, 3, { sh });
      winRow(c, Pv.R, 1, 19, 9, 3, { w: 0.25 });
      gable(c, -0.62, -0.4, 0.22, 0.37, 34, 13, RF.slate, M.whiteP, 'y', 0.05, { gw: F => { const p = F.f(0.5, 5); E(c, p[0], p[1], 2.6, 2.6, '#7a95b0', '#f4efe2', 1); } });
      // cupola with a clock
      { const cy = cyl(c, -0.2, -0.6, 0.17, 46, 10, M.whiteP, { top: false }); cylWin(c, cy, Math.PI / 2, 0.25, 3, 5, 3); const q = cy.at(Math.PI / 2, 6); E(c, q[0], q[1], 2.4, 2.8, '#f4efe0', '#3a3028', 0.6); dome(c, -0.2, -0.6, 0.2, 56, 9, RF.slate); const t = Wt(-0.2, -0.6, 65); c.fillStyle = '#f4efe2'; c.fillRect(t[0] - 1.2, t[1] - 4, 2.4, 4); E(c, t[0], t[1] - 4.5, 1.8, 1.5, '#5d6774'); }
      // right wing
      const Wg = bx(c, 0.55, -0.6, 1.25, 0.95, 0, 26, M.cream, false);
      for (const F of [Wg.L, Wg.R]) { fq(c, F, 0, 12.5, 1, 1.4, '#f4efe2'); fq(c, F, 0, 24, 1, 2, '#f6f2e8'); }
      winRow(c, Wg.L, 2, 3, 7.5, 3, { w: 0.09, sh }); winRow(c, Wg.L, 2, 15, 7.5, 3, { w: 0.09, sh });
      winRow(c, Wg.R, 4, 3, 7.5, 3, { w: 0.05, sh }); winRow(c, Wg.R, 4, 15, 7.5, 3, { w: 0.05, sh });
      hip(c, 0.55, -0.6, 1.25, 0.95, 26, 14, RF.slate, 0.06);
      chim(c, 0.9, 0.5, 34, 7, M.plaster); chim(c, -1.1, -0.75, 39, 6, M.plaster);
      fountain(c, -0.95, 0.15, 0.2, 3); lamp(c, 0.05, 0.6, 3); lamp(c, -0.45, 0.6, 3);
      tree(c, -1.3, 1.25, 0.9); bush(c, 0.5, 1.2);
      flagP(c, -0.2, -0.6, 70, 12, col);
      return;
    }
    if (e === 4) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#a9aaa6', 'conc');
      ground(c, -1.4, 0.5, -0.75, 1.4, '#5a8a36', 'grass'); ground(c, 0.35, 0.85, 1.4, 1.4, '#5a8a36', 'grass');
      pathG(c, [-0.28, 0.75], [-0.28, 1.45], 0.55, '#c8c6be', 'flat');
      shBox(-1.35, -1.15, 0.95, 0.1, 40); shBox(-0.5, -0.75, -0.05, -0.3, 76); shFlush(c, 0.28);
      const Mn = bx(c, -1.35, -1.15, 0.95, 0.1, 0, 34, M.brick, false);
      for (const F of [Mn.L, Mn.R]) { fq(c, F, 0, 0, 1, 3, '#d8d2c4'); fq(c, F, 0, 11.5, 1, 1.1, '#ece6da'); fq(c, F, 0, 22.5, 1, 1.1, '#ece6da'); }
      for (const v of [4.5, 14, 25]) { winRow(c, Mn.L, 9, v, 6.5, 4, { w: 0.035, skip: v < 10 ? [3, 4, 5] : [4] }); winRow(c, Mn.R, 4, v, 6.5, 4, { w: 0.06 }); }
      bx(c, -1.38, -1.18, 0.98, 0.13, 34, 3, M.whiteP, '#55575a');
      merlons(c, -1.38, -1.18, 0.98, 0.13, 37, M.whiteP, { h: 1.6, st: 0.08, w: 0.05 });
      // clock tower
      const T = bx(c, -0.5, -0.75, -0.05, -0.3, 37, 24, M.brick, false);
      fq(c, T.L, 0, 0, 0.08, 24, '#ece6da'); fq(c, T.L, 0.92, 0, 0.08, 24, '#ece6da'); fq(c, T.R, 0.92, 0, 0.08, 24, '#d8d2c4');
      clock(c, T.L, 0.5, 15, 4.6); clock(c, T.R, 0.5, 15, 4.6);
      bx(c, -0.53, -0.78, -0.02, -0.27, 61, 2.5, M.whiteP);
      { const cy = cyl(c, -0.275, -0.525, 0.16, 63.5, 7, M.whiteP, { top: false }); cylWin(c, cy, Math.PI / 2, 0.3, 1.5, 4, 4); dome(c, -0.275, -0.525, 0.18, 70.5, 8, RF.copper, { ribs: 6 }); }
      // portico with columns and a pediment
      stepsF(c, -0.72, 0.1, 0.17, 0.78, 4.5, 3, M.conc, 'y');
      doorF(c, Mn.L, 0.4, 0.12, 13, 4, { step: 0 });
      for (let i = 0; i < 4; i++) col_(c, -0.62 + i * 0.22, 0.42, 4.5, 21, 0.05, '#f4f0e6');
      const Tb = bx(c, -0.72, 0.08, 0.17, 0.52, 25.5, 4, M.whiteP, '#e8e2d6');
      gable(c, -0.72, 0.08, 0.17, 0.52, 29.5, 9, RF.slateD, M.whiteP, 'y', 0.04, { gw: F => { const p = F.f(0.5, 3.4); E(c, p[0], p[1], 2.2, 2.2, shade(col, -0.1), '#c8c2b4', 0.6); } });
      lamp(c, -0.75, 0.95, 4); lamp(c, 0.2, 0.95, 4); tree(c, -1.15, 1.15, 1); tree(c, 1.15, 1.15, 0.9);
      flagP(c, 1.05, 0.75, 0, 34, col, { pole: '#e8e8e8' });
      return;
    }
    // e5: a white tower on a ring platform
    ground(c, -1.45, -1.45, 1.45, 1.45, '#c6ced8', 'fut');
    diskG(c, 0, 0, 1.38, '#e4eaf0', { ring: 'rgba(60,210,235,0.9)' });
    shCyl(-0.75, 0.35, 0.45, 18); shCyl(0.35, -0.75, 0.45, 18); shCyl(0, 0, 0.62, 70); shFlush(c, 0.25);
    for (const [x, y] of [[0.35, -0.75], [-0.75, 0.35]]) { const p = cyl(c, x, y, 0.42, 0, 13, M.fut, { top: false, bands: [0.55] }); dome(c, x, y, 0.42, 13, 7, RF.fut, { ribs: false }); cylWin(c, p, Math.PI / 2, 0.5, 4, 3, 5); }
    const b = cyl(c, 0, 0, 0.62, 0, 16, M.fut, { bands: [0.7], top: '#dfe8f0' });
    cylDoor(c, b, Math.PI / 2, 0.22, 11, '#39c6de');
    cyl(c, 0, 0, 0.5, 16, 14, M.glass, { top: '#e8eef4' });
    cyl(c, 0, 0, 0.42, 30, 14, M.fut, { band: [7, col, 2.2], top: '#e8eef4' });
    { const p = Wt(0, 0, 52); c.beginPath(); c.ellipse(p[0], p[1], K.TL * 0.98 * 1.12, K.TL * 0.49 * 1.12, 0, Math.PI, 0); c.strokeStyle = 'rgba(60,210,235,0.85)'; c.lineWidth = 2.4; c.stroke(); }
    cyl(c, 0, 0, 0.3, 44, 16, M.glass, { top: '#f4f8fc' });
    dome(c, 0, 0, 0.3, 60, 6, RF.fut, { ribs: false });
    { const p = Wt(0, 0, 52); c.beginPath(); c.ellipse(p[0], p[1], K.TL * 0.98 * 1.12, K.TL * 0.49 * 1.12, 0, 0, Math.PI); c.strokeStyle = 'rgba(60,210,235,0.95)'; c.lineWidth = 2.4; c.stroke(); c.strokeStyle = 'rgba(200,250,255,0.7)'; c.lineWidth = 0.8; c.stroke(); }
    { const t = Wt(0, 0, 66); L(c, t[0], t[1], t[0], t[1] - 14, '#c8d3de', 1.4); C(c, t[0], t[1] - 15, 2.2, col); C(c, t[0], t[1] - 15, 4, 'rgba(255,255,255,0.25)'); }
  }

  // ================= HOUSE (2x2) =================
  function house(c, e, col) {
    if (e === 0) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#8a7350', 'dirt');
      pathG(c, [0.25, 0.3], [0.85, 0.85], 0.32, '#73603e', 'stones');
      shCyl(0.1, -0.2, 0.5, 34); shCyl(-0.55, 0.45, 0.3, 22); shFlush(c, 0.3);
      fence(c, [[0.92, -0.6], [0.92, 0.3]], '#6a4a2a', 5);
      const h = cyl(c, 0.1, -0.2, 0.46, 0, 11, M.wattle, { top: false });
      cylDoor(c, h, Math.PI / 2, 0.25, 9, '#1a1006', true);
      cone(c, 0.1, -0.2, 0.6, 11, 28, RF.thatch);
      { const t = Wt(0.1, -0.2, 39); L(c, t[0] - 3, t[1] - 3, t[0] + 3, t[1] + 2, '#6a4626', 1.1); L(c, t[0] + 3, t[1] - 3, t[0] - 3, t[1] + 2, '#6a4626', 1.1); }
      const s = cyl(c, -0.55, 0.45, 0.24, 0, 7, M.wattle, { top: false }); cylDoor(c, s, Math.PI * 0.45, 0.35, 6);
      cone(c, -0.55, 0.45, 0.35, 7, 17, RF.thatchD);
      fire(c, 0.45, 0.6);
      { for (const q of [Wt(0.55, -0.75), Wt(0.85, -0.45)]) L(c, q[0], q[1], q[0], q[1] - 11, '#5a3c20', 1.2); P(c, [Wt(0.55, -0.75, 4), Wt(0.85, -0.45, 4), Wt(0.85, -0.45, 10), Wt(0.55, -0.75, 10)], '#a87a50', 'rgba(60,35,15,0.6)', 0.5); }
      pot(c, -0.1, 0.55, '#8a5a3a');
      flagP(c, -0.82, -0.1, 0, 16, col, { pole: '#6a4626', w: 9, fh: 5 });
      return;
    }
    if (e === 1) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#cdb88a', 'dirt');
      pathG(c, [-0.1, 0.25], [-0.1, 0.92], 0.3, '#bfa676', 'cobble');
      shBox(-0.6, -0.65, 0.45, 0.25, 26); shFlush(c, 0.3);
      bx(c, -0.92, -0.92, -0.82, 0.6, 0, 6, M.mud); bx(c, -0.82, -0.92, 0.6, -0.82, 0, 6, M.mud);
      const H = bx(c, -0.6, -0.65, 0.45, 0.25, 0, 18, M.adobe, false);
      doorF(c, H.L, 0.42, 0.16, 11, 1, { open: 1 }); win(c, H.L, 0.12, 11, 0.08, 4, 1); win(c, H.L, 0.78, 11, 0.08, 4, 1); win(c, H.R, 0.3, 11, 0.12, 4, 1); win(c, H.R, 0.7, 6, 0.1, 7, 1);
      for (const F of [H.L, H.R]) for (let u = 0.08; u < 1; u += 0.14) { const p = F.f(u, 16); C(c, p[0], p[1], 0.9, '#5a3c20'); }
      P(c, [Wt(-0.6, -0.65, 18), Wt(0.45, -0.65, 18), Wt(0.45, 0.25, 18), Wt(-0.6, 0.25, 18)], '#c4a878', 'rgba(0,0,0,0.3)', 0.5);
      bx(c, -0.6, -0.65, 0.45, -0.58, 18, 2.5, M.adobe); bx(c, -0.6, -0.58, -0.53, 0.25, 18, 2.5, M.adobe);
      bx(c, -0.53, 0.18, 0.45, 0.25, 18, 2.5, M.adobe); bx(c, 0.38, -0.58, 0.45, 0.18, 18, 2.5, M.adobe);
      // shade cloth on poles over the roof
      for (const [x, y] of [[-0.5, -0.55], [0.1, -0.55], [-0.5, 0.0], [0.1, 0.0]]) { const a = Wt(x, y, 18), b = Wt(x, y, 28); LN(c, a, b, '#5a3c20', 1.1); }
      P(c, [Wt(-0.55, -0.6, 28), Wt(0.15, -0.6, 28), Wt(0.15, 0.05, 26), Wt(-0.55, 0.05, 26)], col, shade(col, -0.5), 0.5);
      for (let k = 1; k < 4; k++) LN(c, Wt(-0.55 + 0.175 * k, -0.6, 28), Wt(-0.55 + 0.175 * k, 0.05, 26), 'rgba(255,255,255,0.35)', 1.2);
      { const a = Wt(0.6, 0.0, 0), b = Wt(0.47, -0.2, 21); LN(c, a, b, '#6a4626', 1); LN(c, [a[0] + 3, a[1] - 1], [b[0] + 3, b[1] - 1], '#6a4626', 1); for (let t = 0.15; t < 1; t += 0.17) LN(c, K.lerp(a, b, t), [K.lerp(a, b, t)[0] + 3, K.lerp(a, b, t)[1] - 1], '#6a4626', 0.8); }
      pot(c, 0.55, 0.45); pot(c, 0.7, 0.32, '#c8783e'); pot(c, -0.6, 0.6, '#a85a34');
      return;
    }
    if (e === 2) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#7a8a4a', 'grass');
      bed(c, 0.25, 0.45, 0.85, 0.85, 1);
      pathG(c, [-0.1, 0.4], [-0.1, 0.92], 0.28, '#8a8276', 'stones');
      shBox(-0.6, -0.6, 0.45, 0.4, 40); shFlush(c, 0.3);
      fence(c, [[-0.9, 0.92], [-0.3, 0.92]], '#6a4a2a'); fence(c, [[0.1, 0.92], [0.92, 0.92], [0.92, 0.1]], '#6a4a2a');
      const B = bx(c, -0.6, -0.6, 0.45, 0.4, 0, 8, M.stone, false);
      doorF(c, B.L, 0.42, 0.18, 7.5, 2, { arch: 1 }); win(c, B.R, 0.3, 3, 0.12, 4, 2);
      const U = bx(c, -0.63, -0.63, 0.48, 0.43, 8, 10, M.timber, false);
      win(c, U.L, 0.2, 2.5, 0.12, 5.5, 2); win(c, U.L, 0.68, 2.5, 0.12, 5.5, 2); win(c, U.R, 0.25, 2.5, 0.11, 5.5, 2); win(c, U.R, 0.65, 2.5, 0.11, 5.5, 2);
      chim(c, 0.2, -0.45, 18, 16, M.stoneD);
      gable(c, -0.63, -0.63, 0.48, 0.43, 18, 20, RF.tile, M.timber, 'y', 0.09, { gw: F => win(c, F, 0.42, 3, 0.16, 6, 2) });
      barrel(c, 0.75, -0.2); { const p = Wt(-0.8, 0.3); L(c, p[0], p[1], p[0], p[1] - 9, '#5a3c20', 1.2); }
      flagP(c, 0.75, 0.35, 0, 18, col, { pole: '#6a4626', w: 9, fh: 5 });
      return;
    }
    if (e === 3) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#7c9450', 'grass');
      pathG(c, [-0.07, 0.3], [-0.07, 0.92], 0.26, '#cfc6b0', 'flat');
      bed(c, 0.25, 0.5, 0.8, 0.8, 1); bush(c, -0.55, 0.6); bush(c, -0.35, 0.7);
      shBox(-0.6, -0.6, 0.45, 0.3, 40); shFlush(c, 0.28);
      fence(c, [[-0.92, 0.92], [-0.22, 0.92]], '#f2efe6', 4); fence(c, [[0.08, 0.92], [0.92, 0.92], [0.92, 0.0]], '#f2efe6', 4);
      const sh = shade(col, -0.25), H = bx(c, -0.6, -0.6, 0.45, 0.3, 0, 22, M.cream, false);
      for (const F of [H.L, H.R]) { fq(c, F, 0, 10.5, 1, 1.2, '#f4efe2'); fq(c, F, 0, 0, 0.05, 22, '#f4efe4'); fq(c, F, 0.95, 0, 0.05, 22, '#f4efe4'); }
      doorF(c, H.L, 0.44, 0.13, 8.5, 3, { step: 1, col: shade(col, -0.45) }); fq(c, H.L, 0.4, 9.2, 0.21, 1.2, '#f4efe2');
      win(c, H.L, 0.16, 2.5, 0.08, 6, 3, { sh }); win(c, H.L, 0.76, 2.5, 0.08, 6, 3, { sh }); winRow(c, H.L, 3, 13, 6, 3, { w: 0.08, sh });
      winRow(c, H.R, 2, 2.5, 6, 3, { w: 0.1, sh }); winRow(c, H.R, 2, 13, 6, 3, { w: 0.1, sh });
      hip(c, -0.6, -0.6, 0.45, 0.3, 22, 15, RF.slate, 0.07);
      chim(c, -0.35, -0.35, 28, 10, M.brick); chim(c, 0.2, -0.05, 26, 10, M.brick);
      lamp(c, 0.2, 0.75, 3);
      return;
    }
    if (e === 4) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#6a9a3e', 'grass');
      pathG(c, [-0.2, 0.3], [-0.2, 0.92], 0.24, '#c8c6be', 'flat'); pathG(c, [0.35, 0.2], [0.35, 0.92], 0.34, '#8e9095', 'flat');
      shBox(-0.65, -0.65, 0.2, 0.15, 34); shBox(0.2, -0.45, 0.65, 0.15, 16); shFlush(c, 0.28);
      fence(c, [[-0.92, 0.92], [-0.35, 0.92]], '#f4f2ec', 4); fence(c, [[-0.92, -0.6], [-0.92, 0.92]], '#f4f2ec', 4);
      const H = bx(c, -0.65, -0.65, 0.2, 0.15, 0, 16, M.brick, false);
      fq(c, H.L, 0, 0, 1, 2.2, '#cfc9bc'); fq(c, H.R, 0, 0, 1, 2.2, '#b8b2a6');
      doorF(c, H.L, 0.48, 0.16, 9.5, 4); win(c, H.L, 0.12, 4, 0.2, 7, 4); win(c, H.R, 0.2, 4, 0.18, 7, 4); win(c, H.R, 0.62, 4, 0.18, 7, 4);
      gable(c, -0.65, -0.65, 0.2, 0.15, 16, 16, RF.slateD, M.plank, 'y', 0.08, { gw: F => win(c, F, 0.42, 3, 0.16, 6, 4), barge: '#f2efe6' });
      // garage with a flat roof
      const G = bx(c, 0.2, -0.45, 0.65, 0.15, 0, 11, M.brick, '#55575a');
      fq(c, G.L, 0.12, 0, 0.76, 8.5, '#e8e4da', 'rgba(0,0,0,0.3)', 0.4); for (let v = 1.5; v < 8; v += 1.6) fl(c, G.L, 0.12, v, 0.88, v, 'rgba(0,0,0,0.18)', 0.5);
      // porch
      bx(c, -0.45, 0.15, 0.05, 0.42, 0, 1.6, M.conc); for (const x of [-0.42, 0.02]) col_(c, x, 0.39, 1.6, 9, 0.02, '#f4f2ec');
      bx(c, -0.48, 0.13, 0.08, 0.45, 10.6, 1.8, M.whiteP, '#6a6e72');
      chim(c, -0.45, -0.45, 20, 12, M.brick);
      tree(c, -0.65, 0.55, 1.05); { const p = Wt(0.75, 0.75); L(c, p[0], p[1], p[0], p[1] - 6, '#444', 0.9); P(c, [[p[0] - 1.8, p[1] - 6], [p[0] + 1.8, p[1] - 6], [p[0] + 1.8, p[1] - 9], [p[0] - 1.8, p[1] - 9]], col); }
      { const q = Wt(0.38, 0.62); P(c, [[q[0] - 8, q[1] - 2], [q[0] + 2, q[1] + 3], [q[0] + 8, q[1]], [q[0] - 2, q[1] - 5]], shade(col, -0.15), 'rgba(0,0,0,0.5)', 0.5); P(c, [[q[0] - 4, q[1] - 4], [q[0] + 1, q[1] - 1.5], [q[0] + 4.5, q[1] - 3], [q[0] - 0.5, q[1] - 5.5]], '#9ec6e0'); }
      return;
    }
    ground(c, -0.95, -0.95, 0.95, 0.95, '#c6ced8', 'fut');
    diskG(c, 0.05, -0.05, 0.8, '#e4eaf0', { ring: 'rgba(60,210,235,0.8)' });
    shCyl(0.05, -0.1, 0.6, 30); shFlush(c, 0.25);
    { const p = cyl(c, -0.55, 0.45, 0.24, 0, 4, M.fut, { top: false }); dome(c, -0.55, 0.45, 0.24, 4, 10, RF.fut, { ribs: false }); }
    const b = cyl(c, 0.05, -0.1, 0.58, 0, 6, M.fut, { top: false, bands: [] });
    dome(c, 0.05, -0.1, 0.58, 6, 24, RF.fut, { ribs: 6 });
    { const p = Wt(0.05, -0.1, 14); c.beginPath(); c.ellipse(p[0], p[1], K.TL * 0.58 * 1.12 * 0.96, K.TL * 0.58 * 0.56 * 0.96, 0, 0.15, Math.PI - 0.15); c.strokeStyle = '#5fd4e6'; c.lineWidth = 3.4; c.stroke(); c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 0.8; c.stroke(); }
    cylDoor(c, b, Math.PI / 2, 0.2, 9, '#39c6de');
    { const t = Wt(0.05, -0.1, 30); L(c, t[0], t[1], t[0], t[1] - 10, '#c8d3de', 1.2); C(c, t[0], t[1] - 11, 1.8, col); }
    { const p = Wt(0.7, -0.6, 0); P(c, [[p[0] - 7, p[1] - 6], [p[0] + 5, p[1] - 9], [p[0] + 7, p[1] - 4], [p[0] - 5, p[1] - 1]], '#2a4a7a', '#8aa0b8', 0.6); L(c, p[0], p[1], p[0], p[1] - 5, '#8aa0b8', 1); }
  }
  // ================= STOREHOUSE (2x2) =================
  function store(c, e, col) {
    if (e === 0) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#8a7350', 'dirt');
      shBox(-0.55, -0.5, 0.45, 0.3, 32); shFlush(c, 0.3);
      for (const [x, y] of [[-0.5, -0.45], [0.4, -0.45], [-0.5, 0.25], [0.4, 0.25]]) { const p = Wt(x, y), q = Wt(x, y, 8); LN(c, p, q, '#4e341c', 2.4); }
      bx(c, -0.55, -0.5, 0.45, 0.3, 7, 2, M.plank);
      const H = bx(c, -0.5, -0.45, 0.4, 0.25, 9, 11, M.log, false);
      doorF(c, H.R, 0.35, 0.3, 8, 0, { open: 1 });
      gable(c, -0.5, -0.45, 0.4, 0.25, 20, 14, RF.thatch, M.wattle, 'x', 0.12);
      { const a = Wt(0.62, 0.05, 0), b = Wt(0.47, -0.1, 9); LN(c, a, b, '#6a4626', 1); LN(c, [a[0] + 3, a[1] + 1], [b[0] + 3, b[1] + 1], '#6a4626', 1); }
      logpile(c, -0.45, 0.65, 6);
      { const sp = Wt(0.55, 0.6); for (let i = 0; i < 6; i++) C(c, sp[0] + (i % 3) * 3 - 3, sp[1] - Math.floor(i / 3) * 2.5, 2.1, shade('#8f8a80', (i % 2) * 0.1), 'rgba(0,0,0,0.3)', 0.4); }
      sack(c, 0.1, 0.55, '#b89a6a'); sack(c, 0.22, 0.65, '#c8aa78');
      flagP(c, -0.85, 0.0, 0, 16, col, { pole: '#6a4626', w: 9, fh: 5 });
      return;
    }
    if (e === 1) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#cdb88a', 'flag');
      shBox(-0.65, -0.65, 0.5, 0.35, 32); shFlush(c, 0.3);
      const H = bx(c, -0.65, -0.65, 0.5, 0.35, 0, 15, M.adobe, false);
      doorF(c, H.L, 0.12, 0.13, 10, 1, { open: 1, arch: 1 }); doorF(c, H.L, 0.45, 0.13, 10, 1, { open: 1, arch: 1 }); doorF(c, H.L, 0.78, 0.13, 10, 1, { open: 1, arch: 1 });
      win(c, H.R, 0.45, 10, 0.1, 3, 1);
      const w = 1.15 / 3; for (let i = 0; i < 3; i++) vault(c, -0.65 + i * w, -0.65, -0.65 + (i + 1) * w, 0.35, 15, RF.tileO, 'y', M.adobe);
      pot(c, 0.65, 0.5); pot(c, 0.75, 0.35, '#c8783e'); pot(c, 0.58, 0.68, '#a85a34'); pot(c, 0.8, 0.6);
      sack(c, -0.5, 0.7); sack(c, -0.35, 0.75, '#bfa878');
      flagP(c, 0.8, -0.6, 0, 22, col);
      return;
    }
    if (e === 2) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#9a9284', 'cobble');
      shBox(-0.65, -0.6, 0.5, 0.35, 44); shFlush(c, 0.3);
      bx(c, -0.68, -0.63, 0.53, 0.38, 0, 3, M.stone);
      const H = bx(c, -0.65, -0.6, 0.5, 0.35, 3, 18, M.plank, false);
      for (const F of [H.L, H.R]) { const n = F === H.L ? 4 : 3; for (let i = 0; i <= n; i++) fq(c, F, i / n - 0.02, 0, 0.04, 18, '#5a3c22'); for (let i = 0; i < n; i++) { fl(c, F, i / n, 0, (i + 1) / n, 18, '#5a3c22', 1); } fq(c, F, 0, 8.5, 1, 1.4, '#5a3c22'); }
      doorF(c, H.R, 0.28, 0.44, 13, 2, { col: '#5a3a1e' }); { const a = H.R.f(0.28, 0), b = H.R.f(0.72, 13), a2 = H.R.f(0.72, 0), b2 = H.R.f(0.28, 13); LN(c, a, b, '#3a2412', 0.9); LN(c, a2, b2, '#3a2412', 0.9); }
      win(c, H.L, 0.2, 11, 0.1, 4, 2); win(c, H.L, 0.7, 11, 0.1, 4, 2);
      gable(c, -0.65, -0.6, 0.5, 0.35, 21, 18, RF.tile, M.plank, 'x', 0.1, { gw: F => { fq(c, F, 0.38, 2, 0.24, 8, '#2a1808', '#5a3c22', 0.8); } });
      { const a = Wt(0.5, -0.125, 36), b = Wt(0.75, -0.125, 36); LN(c, a, b, '#5a3c22', 2); LN(c, b, [b[0], b[1] + 16], 'rgba(40,30,20,0.8)', 0.6); crate(c, 0.75, -0.125, 0.07); }
      crate(c, 0.75, 0.55, 0.1); crate(c, 0.55, 0.75, 0.08, '#8a6438'); barrel(c, -0.4, 0.62); barrel(c, -0.25, 0.7); sack(c, 0.05, 0.65); sack(c, 0.2, 0.72, '#bfa878');
      flagP(c, -0.86, 0.55, 0, 26, col);
      return;
    }
    if (e === 3) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#a8a090', 'cobble');
      shBox(-0.65, -0.55, 0.45, 0.35, 56); shFlush(c, 0.3);
      const H = bx(c, -0.65, -0.55, 0.45, 0.35, 0, 30, M.brick, false);
      for (const v of [3, 12, 21]) { winRow(c, H.L, 4, v, 6, 3, { w: 0.08, hood: '#e8e0d0' }); }
      for (const v of [0, 10.5, 21]) { fq(c, H.R, 0.36, v, 0.28, v ? 7.5 : 9, '#3a2416', '#e8e0d0', 0.8); }
      // stepped gable on the right face
      { const y0 = -0.55, y1 = 0.35, n = 4, A = (y, z) => W(0.45, y, z), pts = [A(y1, 30)]; for (let i = 0; i < n; i++) { const yy = y1 - (y1 - y0) / 2 * (i / n), z = 30 + 22 * (i + 1) / n, yy2 = y1 - (y1 - y0) / 2 * ((i + 1) / n); pts.push(A(yy, z), A(yy2, z)); } const mid = pts.length; for (let i = n - 1; i >= 0; i--) { const yy = y0 + (y1 - y0) / 2 * (i / n), yy2 = y0 + (y1 - y0) / 2 * ((i + 1) / n), z = 30 + 22 * (i + 1) / n; pts.push(A(yy2, z), A(yy, z)); } pts.push(A(y0, 30));
        gable(c, -0.65, -0.55, 0.45, 0.35, 30, 20, RF.slate, null, 'x', 0.04);
        const F = { f: (u, v) => A(y1 - (y1 - y0) * u, 30 + v), len: y1 - y0, h: 22, side: 1 }; K.paint(c, F, M.brick, pts); win(c, F, 0.42, 6, 0.16, 7, 3); }
      { const a = Wt(0.45, -0.1, 47), b = Wt(0.68, -0.1, 47); LN(c, a, b, '#3a2a1a', 1.8); LN(c, b, [b[0], b[1] + 28], 'rgba(30,20,10,0.8)', 0.6); }
      barrel(c, 0.62, 0.55); barrel(c, 0.75, 0.45); barrel(c, 0.7, 0.68); crate(c, -0.4, 0.62, 0.1); crate(c, -0.2, 0.7, 0.08, '#8a6438'); sack(c, 0.15, 0.7);
      flagP(c, -0.88, 0.5, 0, 28, col);
      return;
    }
    if (e === 4) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#9ea2a6', 'conc');
      shBox(-0.75, -0.55, 0.55, 0.4, 24); shFlush(c, 0.28);
      bx(c, -0.75, -0.55, 0.55, 0.4, 0, 3, M.conc);
      const end = vault(c, -0.72, -0.52, 0.52, 0.37, 3, { c: '#a9b0b6', t: 'seam' }, 'x', M.metal);
      { const F = { f: (u, v) => W(0.52, 0.37 - 0.89 * u, 3 + v), len: 0.89, h: 14, side: 1 }; fq(c, F, 0.25, 0, 0.5, 11, '#d8dde2', 'rgba(0,0,0,0.4)', 0.5); for (let v = 1.2; v < 11; v += 1.4) fl(c, F, 0.25, v, 0.75, v, 'rgba(0,0,0,0.2)', 0.5); fq(c, F, 0.25, 11.2, 0.5, 1.4, shade(col, -0.1)); }
      const O = bx(c, -0.7, 0.42, -0.25, 0.8, 0, 10, M.conc, '#6a6e72'); win(c, O.L, 0.15, 3, 0.4, 4.5, 4); doorF(c, O.R, 0.35, 0.3, 7.5, 4);
      for (let i = 0; i < 3; i++) barrel(c, 0.5 + i * 0.12, 0.62 - i * 0.06, ['#2a5ab0', '#c0392b', '#2a5ab0'][i]);
      bx(c, 0.05, 0.55, 0.35, 0.85, 0, 1.4, M.plank); crate(c, 0.13, 0.63, 0.07); crate(c, 0.27, 0.77, 0.07, '#8a6438');
      flagP(c, -0.9, 0.55, 0, 30, col, { pole: '#e8e8e8' });
      return;
    }
    ground(c, -0.95, -0.95, 0.95, 0.95, '#c6ced8', 'fut');
    shCyl(-0.45, -0.45, 0.28, 40); shCyl(0.2, -0.55, 0.26, 36); shCyl(-0.55, 0.15, 0.26, 32); shFlush(c, 0.25);
    for (const [x, y, h] of [[-0.45, -0.45, 38], [0.2, -0.55, 34], [-0.55, 0.15, 30]]) { cyl(c, x, y, 0.25, 0, h, M.fut, { bands: [0.3, 0.75], top: false }); dome(c, x, y, 0.25, h, 6, RF.fut, { ribs: false }); }
    { const a = Wt(-0.45, -0.45, 30), b = Wt(0.2, -0.55, 28); LN(c, a, b, '#c8d3de', 2); }
    const B = bx(c, 0.15, 0.1, 0.7, 0.6, 0, 12, M.fut, '#e8eef4'); fq(c, B.L, 0.2, 0, 0.6, 9, '#39c6de', 'rgba(0,0,0,0.3)', 0.4); win(c, B.R, 0.2, 5, 0.6, 4, 5);
    fq(c, B.L, 0, 11, 1, 1, col);
  }
  // ================= FARM (the farmstead in the middle of its fields) =================
  function farm(c, e, col) {
    if (e === 0) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#8a7350', 'dirt');
      shCyl(0, -0.1, 0.45, 34); shFlush(c, 0.3);
      for (const [x, y] of [[-0.3, -0.35], [0.25, -0.35], [-0.3, 0.15], [0.25, 0.15]]) { const p = Wt(x, y), q = Wt(x, y, 8); LN(c, p, q, '#4e341c', 2.2); }
      bx(c, -0.38, -0.48, 0.33, 0.25, 7, 1.8, M.plank);
      const g = cyl(c, -0.02, -0.11, 0.3, 8.8, 9, M.wattle, { top: false }); cylDoor(c, g, Math.PI / 2, 0.25, 6);
      cone(c, -0.02, -0.11, 0.44, 17.8, 20, RF.thatch);
      hay(c, 0.6, 0.5); hay(c, 0.75, 0.3); hay(c, -0.6, 0.55);
      { const b = Wt(0.35, 0.7); E(c, b[0], b[1] - 3, 5, 3, '#a07a48', '#5a3d1a', 0.6); for (let i = 0; i < 4; i++) C(c, b[0] - 3 + i * 2, b[1] - 5, 1.1, '#e8c64e'); }
      flagP(c, -0.75, -0.3, 0, 15, col, { pole: '#6a4626', w: 8, fh: 5 });
      return;
    }
    if (e === 1) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#cdb88a', 'dirt');
      diskG(c, 0.45, 0.45, 0.35, '#bfa676', { st: '#9a8460' });
      shBox(-0.6, -0.65, 0.2, 0.05, 22); shCyl(0.55, -0.45, 0.25, 22); shFlush(c, 0.3);
      const H = bx(c, -0.6, -0.65, 0.2, 0.05, 0, 14, M.adobe, '#c4a878');
      doorF(c, H.L, 0.4, 0.2, 9, 1, { open: 1 }); win(c, H.R, 0.4, 8, 0.15, 3, 1);
      for (const [x, y] of [[-0.55, 0.05], [0.15, 0.05]]) LN(c, Wt(x, y + 0.25, 0), Wt(x, y + 0.25, 12), '#5a3c20', 1.1);
      P(c, [Wt(-0.62, 0.05, 13), Wt(0.22, 0.05, 13), Wt(0.22, 0.32, 11), Wt(-0.62, 0.32, 11)], col, shade(col, -0.5), 0.5);
      for (const [x, y] of [[0.55, -0.45], [0.62, 0.05]]) { cyl(c, x, y, 0.2, 0, 5, M.mud, { top: false }); dome(c, x, y, 0.2, 5, 14, { c: '#c9a676' }, { ribs: false, rings: 1 }); }
      sack(c, -0.5, 0.45); sack(c, -0.35, 0.55, '#bfa878'); pot(c, -0.7, 0.3);
      { const p = Wt(0.45, 0.45); L(c, p[0], p[1], p[0], p[1] - 8, '#6a4626', 1.4); L(c, p[0], p[1] - 7, p[0] + 9, p[1] - 4, '#6a4626', 1); }
      return;
    }
    if (e === 2) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#8a7a50', 'dirt');
      shBox(-0.6, -0.55, 0.4, 0.25, 34); shFlush(c, 0.3);
      const H = bx(c, -0.6, -0.55, 0.4, 0.25, 0, 13, M.plank, false);
      doorF(c, H.R, 0.25, 0.5, 10, 2, { col: '#5a3a1e' }); { const a = H.R.f(0.25, 0), b = H.R.f(0.75, 10), a2 = H.R.f(0.75, 0), b2 = H.R.f(0.25, 10); LN(c, a, b, '#3a2412', 0.8); LN(c, a2, b2, '#3a2412', 0.8); }
      win(c, H.L, 0.3, 6, 0.1, 4, 2); win(c, H.L, 0.65, 6, 0.1, 4, 2);
      gable(c, -0.6, -0.55, 0.4, 0.25, 13, 20, RF.thatch, M.plank, 'x', 0.12);
      // post mill
      { const x = -0.55, y = 0.55; const p = Wt(x, y); L(c, p[0], p[1], p[0], p[1] - 14, '#5a3c20', 2.2); L(c, p[0] - 5, p[1] + 1, p[0], p[1] - 6, '#5a3c20', 1.2); L(c, p[0] + 5, p[1] + 1, p[0], p[1] - 6, '#5a3c20', 1.2);
        bx(c, x - 0.12, y - 0.12, x + 0.12, y + 0.12, 14, 12, M.plank); gable(c, x - 0.12, y - 0.12, x + 0.12, y + 0.12, 26, 6, RF.shingle, M.plank, 'y', 0.03);
        const hb = Wt(x + 0.05, y + 0.13, 22); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4, tx = hb[0] + Math.cos(a) * 17, ty = hb[1] + Math.sin(a) * 14; L(c, hb[0], hb[1], tx, ty, '#5a3c20', 1.2); const nx = Math.cos(a + Math.PI / 2) * 3, ny = Math.sin(a + Math.PI / 2) * 3; P(c, [[hb[0] + (tx - hb[0]) * 0.25, hb[1] + (ty - hb[1]) * 0.25], [tx, ty], [tx + nx, ty + ny], [hb[0] + (tx - hb[0]) * 0.25 + nx, hb[1] + (ty - hb[1]) * 0.25 + ny]], 'rgba(240,230,205,0.85)', '#5a3c20', 0.5); } C(c, hb[0], hb[1], 1.4, '#3a2a1a'); }
      hay(c, 0.65, 0.5); hay(c, 0.5, 0.7); hay(c, 0.75, 0.75);
      flagP(c, 0.75, -0.45, 0, 18, col, { pole: '#6a4626', w: 9, fh: 5 });
      return;
    }
    if (e === 3) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#8a8a58', 'dirt');
      shBox(-0.6, -0.5, 0.35, 0.4, 36); shCyl(0.55, -0.5, 0.22, 50); shFlush(c, 0.3);
      const H = bx(c, -0.6, -0.5, 0.35, 0.4, 0, 15, M.plankR, false);
      for (const F of [H.L, H.R]) { fq(c, F, 0, 14, 1, 1, '#f2ead8'); }
      doorF(c, H.L, 0.28, 0.44, 11, 2, { col: '#8a2a1a', fr: '#f2ead8' }); { const a = H.L.f(0.28, 0), b = H.L.f(0.72, 11), a2 = H.L.f(0.72, 0), b2 = H.L.f(0.28, 11); LN(c, a, b, '#f2ead8', 0.9); LN(c, a2, b2, '#f2ead8', 0.9); }
      win(c, H.R, 0.4, 7, 0.18, 4, 3, { lit: false });
      gable(c, -0.6, -0.5, 0.35, 0.4, 15, 18, RF.slateD, M.plankR, 'y', 0.08, { gw: F => fq(c, F, 0.42, 3, 0.16, 6, '#2a1808', '#f2ead8', 0.7), barge: '#f2ead8' });
      // tower mill
      { const x = 0.55, y = -0.5, cy = cyl(c, x, y, 0.2, 0, 30, M.whiteP, { top: false }); cylDoor(c, cy, Math.PI / 2, 0.3, 6); cylWin(c, cy, Math.PI / 2, 0.15, 16, 4, 2); cone(c, x, y, 0.23, 30, 9, RF.shingle);
        const hb = Wt(x + 0.13, y + 0.13, 30); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.25, tx = hb[0] + Math.cos(a) * 18, ty = hb[1] + Math.sin(a) * 16; L(c, hb[0], hb[1], tx, ty, '#5a3c20', 1.2); const nx = Math.cos(a + Math.PI / 2) * 3.4, ny = Math.sin(a + Math.PI / 2) * 3.4; P(c, [[hb[0] + (tx - hb[0]) * 0.25, hb[1] + (ty - hb[1]) * 0.25], [tx, ty], [tx + nx, ty + ny], [hb[0] + (tx - hb[0]) * 0.25 + nx, hb[1] + (ty - hb[1]) * 0.25 + ny]], 'rgba(245,240,225,0.9)', '#6a4a2a', 0.5); } C(c, hb[0], hb[1], 1.5, '#3a2a1a'); }
      hay(c, 0.6, 0.55); hay(c, 0.75, 0.38); fence(c, [[-0.9, 0.6], [-0.9, 0.9], [-0.3, 0.9]], '#6a4a2a');
      flagP(c, -0.85, 0.45, 0, 18, col, { w: 9, fh: 5 });
      return;
    }
    if (e === 4) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#8e8a68', 'gravel');
      shBox(-0.6, -0.5, 0.3, 0.4, 36); shCyl(0.55, -0.5, 0.24, 46); shFlush(c, 0.3);
      cyl(c, 0.55, -0.5, 0.24, 0, 36, M.metal, { top: false, band: [33, '#e8eef2', 1.6] }); dome(c, 0.55, -0.5, 0.24, 36, 8, RF.metal, { ribs: 6 });
      const H = bx(c, -0.6, -0.5, 0.3, 0.4, 0, 14, M.plankR, false);
      fq(c, H.L, 0, 13.2, 1, 1, '#f2ead8'); fq(c, H.R, 0, 13.2, 1, 1, '#f2ead8');
      doorF(c, H.L, 0.28, 0.44, 11, 2, { col: '#8a2a1a', fr: '#f2ead8' }); { const a = H.L.f(0.28, 0), b = H.L.f(0.72, 11), a2 = H.L.f(0.72, 0), b2 = H.L.f(0.28, 11); LN(c, a, b, '#f2ead8', 0.9); LN(c, a2, b2, '#f2ead8', 0.9); }
      // gambrel roof: steep lower slopes, shallow upper ones
      { const A = (x, y, z) => W(x, y, z), x0 = -0.6, x1 = 0.3, y0 = -0.5, y1 = 0.4, ov = 0.06, xm = (x0 + x1) / 2, z = 14;
        const pr = [[x0 - ov, z - 2], [x0 + 0.12, z + 10], [xm, z + 16], [x1 - 0.12, z + 10], [x1 + ov, z - 2]];
        const slab = (i, tone) => { const a = pr[i], b = pr[i + 1]; const pts = [A(a[0], y0 - ov, a[1]), A(a[0], y1 + ov, a[1]), A(b[0], y1 + ov, b[1]), A(b[0], y0 - ov, b[1])]; K.loft && 0; P(c, pts, shade('#55595e', tone), 'rgba(0,0,0,0.45)', 0.6); for (let t = 0.1; t < 1; t += 0.12) LN(c, A(a[0], y0 - ov + (y1 - y0 + 2 * ov) * t, a[1]), A(b[0], y0 - ov + (y1 - y0 + 2 * ov) * t, b[1]), 'rgba(255,255,255,0.12)', 0.5); };
        slab(0, 0.1); slab(1, 0.18);
        const F = { f: (u, v) => A(x0 + (x1 - x0) * u, y1, z + v), len: x1 - x0, h: 16, side: 0 }; K.paint(c, F, M.plankR, [A(x0, y1, z), A(x0 + 0.12 + ov * 0.3, y1, z + 10), A(xm, y1, z + 16), A(x1 - 0.12 - ov * 0.3, y1, z + 10), A(x1, y1, z)]); fq(c, F, 0.4, 3, 0.2, 7, '#2a1808', '#f2ead8', 0.7);
        slab(3, -0.25); slab(2, -0.15); LN(c, A(xm, y0 - ov, z + 16), A(xm, y1 + ov, z + 16), '#8a9096', 1.2);
        LN(c, A(x0 - ov, y1 + ov, z - 2), A(x0 + 0.12, y1 + ov, z + 10), '#f2ead8', 1.2); LN(c, A(x0 + 0.12, y1 + ov, z + 10), A(xm, y1 + ov, z + 16), '#f2ead8', 1.2); LN(c, A(xm, y1 + ov, z + 16), A(x1 - 0.12, y1 + ov, z + 10), '#f2ead8', 1.2); LN(c, A(x1 - 0.12, y1 + ov, z + 10), A(x1 + ov, y1 + ov, z - 2), '#f2ead8', 1.2); }
      // wind pump
      { const p = Wt(0.6, 0.55); L(c, p[0] - 4, p[1], p[0], p[1] - 30, '#8a929a', 1); L(c, p[0] + 4, p[1], p[0], p[1] - 30, '#8a929a', 1); for (let v = 6; v < 28; v += 6) L(c, p[0] - 4 + v / 7.5, p[1] - v, p[0] + 4 - v / 7.5, p[1] - v, '#8a929a', 0.6); E(c, p[0] - 1, p[1] - 31, 6, 6.5, null, '#c8ced4', 1.4); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; L(c, p[0] - 1, p[1] - 31, p[0] - 1 + Math.cos(a) * 6, p[1] - 31 + Math.sin(a) * 6.5, '#c8ced4', 0.8); } P(c, [[p[0] + 1, p[1] - 31], [p[0] + 8, p[1] - 33], [p[0] + 8, p[1] - 29]], '#8a929a'); }
      hay(c, -0.45, 0.65); hay(c, -0.28, 0.72);
      return;
    }
    ground(c, -0.95, -0.95, 0.95, 0.95, '#c6ced8', 'fut');
    shCyl(0.5, -0.5, 0.2, 60); shFlush(c, 0.25);
    for (const [x, y, r] of [[-0.3, -0.35, 0.42], [0.2, 0.35, 0.32]]) { cyl(c, x, y, r, 0, 3, M.fut, { top: false, bands: [] }); const p = Wt(x, y, 3); dome(c, x, y, r, 3, r * 40, { c: '#8fd8e0' }, { ribs: 6, rings: 1 }); for (let i = 0; i < 5; i++) C(c, p[0] + (i - 2) * r * 14, p[1] - 4 - (i % 2) * 3, 2.4, 'rgba(70,150,60,0.7)'); }
    { const x = 0.5, y = -0.5, h = 52, cy = cyl(c, x, y, 0.18, 0, h, M.fut, { top: false, bands: [0.2, 0.4, 0.6, 0.8] }); dome(c, x, y, 0.18, h, 6, { c: '#3a9a4a' }, { ribs: false }); }
    flagP(c, -0.82, 0.55, 0, 18, col, { pole: '#e8e8e8', w: 9, fh: 5 });
  }
  // ================= MARKET (2x2) =================
  function stall(c, x, y, sc, e, goods) {
    const t = bx(c, x - 0.16, y - 0.12, x + 0.16, y + 0.12, 0, 5, e >= 4 ? M.conc : M.plank, '#8a6438');
    for (const [px, py] of [[-0.18, 0.14], [0.18, 0.14], [0.18, -0.14], [-0.18, -0.14]]) LN(c, Wt(x + px, y + py, 0), Wt(x + px, y + py, py > 0 ? 11 : 13), '#4e341c', 0.9);
    const g = Wt(x, y, 5); for (let i = 0; i < 5; i++) C(c, g[0] - 5 + i * 2.5, g[1] - 1 - (i % 2), 1.5, (goods || ['#e0584a', '#f2c84a', '#7ab43a', '#d07a2a', '#c8a050'])[i % 5], 'rgba(0,0,0,0.25)', 0.3);
    const A = (u, v, z) => Wt(x + u, y + v, z), aw = [A(-0.22, -0.18, 14), A(0.22, -0.18, 14), A(0.22, 0.2, 11), A(-0.22, 0.2, 11)];
    P(c, aw, sc, 'rgba(0,0,0,0.4)', 0.5);
    for (let k = 1; k < 6; k += 2) { const u0 = -0.22 + 0.0733 * k; P(c, [A(u0, -0.18, 14), A(u0 + 0.0733, -0.18, 14), A(u0 + 0.0733, 0.2, 11), A(u0, 0.2, 11)], '#f4efe2'); }
    for (let k = 0; k < 6; k++) { const a = A(-0.22 + 0.0733 * k, 0.2, 11), b = A(-0.22 + 0.0733 * (k + 1), 0.2, 11); P(c, [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 2]], k % 2 ? '#f4efe2' : sc); }
  }
  function market(c, e, col) {
    if (e === 0) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#8a7350', 'dirt');
      shBox(-0.85, -0.85, 0.3, -0.2, 22); shFlush(c, 0.3);
      for (const [x, y] of [[-0.8, -0.8], [0.25, -0.8], [-0.8, -0.25], [0.25, -0.25]]) LN(c, Wt(x, y), Wt(x, y, 12), '#4e341c', 2);
      gable(c, -0.85, -0.85, 0.3, -0.2, 12, 12, RF.thatch, null, 'x', 0.1);
      { const p = Wt(-0.3, -0.5); for (let i = 0; i < 4; i++) pot(c, -0.55 + i * 0.18, -0.45, ['#8a5a3a', '#a86a3a', '#7a4a2a', '#9a6a40'][i]); }
      for (const [x, y, cc] of [[0.45, 0.2, '#b08458'], [-0.25, 0.5, '#8a6a42']]) { P(c, [Wt(x - 0.25, y - 0.18), Wt(x + 0.25, y - 0.18), Wt(x + 0.25, y + 0.18), Wt(x - 0.25, y + 0.18)], cc, 'rgba(40,20,5,0.5)', 0.5); const g = Wt(x, y); for (let i = 0; i < 4; i++) C(c, g[0] - 4 + i * 2.6, g[1] - 1, 1.6, ['#e0584a', '#7ab43a', '#c8a050', '#e8d8b0'][i], 'rgba(0,0,0,0.3)', 0.3); }
      stall(c, 0.55, -0.45, '#a8402c', 0); hay(c, 0.7, 0.65); logpile(c, -0.75, 0.6, 3);
      flagP(c, -0.85, 0.1, 0, 18, col, { pole: '#6a4626', w: 9, fh: 5 });
      return;
    }
    if (e === 1) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#cdb88a', 'flag');
      shBox(-0.9, -0.9, 0.75, -0.25, 26); shFlush(c, 0.3);
      const H = bx(c, -0.9, -0.9, 0.75, -0.55, 0, 18, M.adobe, false);
      winRow(c, H.L, 4, 0, 11, 1, { w: 0.08, lit: false, g0: '#3a2a1a', g1: '#100804' }); win(c, H.R, 0.3, 8, 0.4, 4, 1);
      bx(c, -0.9, -0.55, 0.75, -0.25, 0, 1.5, M.lime);
      for (let i = 0; i < 6; i++) col_(c, -0.82 + i * 0.3, -0.32, 1.5, 15, 0.035, '#f1e8d0');
      bx(c, -0.92, -0.92, 0.77, -0.23, 16.5, 3, M.lime, '#d8c49a');
      fq(c, faces(-0.92, -0.92, 0.77, -0.23, 16.5, 3).L, 0, 0.6, 1, 1.6, shade(col, -0.1));
      stall(c, -0.5, 0.25, '#2c6e9b', 1); stall(c, 0.2, 0.05, '#c0392b', 1); stall(c, 0.45, 0.6, '#e0a030', 1);
      pot(c, -0.75, 0.6); pot(c, -0.6, 0.72, '#c8783e'); pot(c, 0.8, -0.05);
      flagP(c, 0.85, -0.85, 0, 26, col);
      return;
    }
    if (e === 2 || e === 3) {
      ground(c, -0.95, -0.95, 0.95, 0.95, e === 2 ? '#9a9284' : '#a8a090', 'cobble');
      shBox(-0.85, -0.85, 0.2, 0.0, 44); shFlush(c, 0.3);
      // open hall on stone piers, upper floor above
      const x0 = -0.85, y0 = -0.85, x1 = 0.2, y1 = 0.0;
      P(c, [Wt(x0, y0), Wt(x1, y0), Wt(x1, y1), Wt(x0, y1)], 'rgba(30,20,10,0.35)');
      for (let i = 0; i < 4; i++) bx(c, x0 + i * 0.3, y0, x0 + i * 0.3 + 0.09, y0 + 0.09, 0, 11, M.ashlar);
      for (let i = 0; i < 3; i++) bx(c, x0, y0 + 0.3 + i * 0.27, x0 + 0.09, y0 + 0.39 + i * 0.27, 0, 11, M.ashlar);
      for (let i = 0; i < 3; i++) stall(c, x0 + 0.25 + i * 0.3, y0 + 0.4, ['#c0392b', '#2c6e9b', '#e0a030'][i], e);
      for (let i = 0; i < 4; i++) bx(c, x0 + 0.06 + i * 0.315, y1 - 0.09, x0 + 0.15 + i * 0.315, y1, 0, 11, M.ashlar);
      for (let i = 0; i < 2; i++) bx(c, x1 - 0.09, y0 + 0.25 + i * 0.3, x1, y0 + 0.34 + i * 0.3, 0, 11, M.ashlar);
      const U = bx(c, x0 - 0.03, y0 - 0.03, x1 + 0.03, y1 + 0.03, 11, 11, e === 2 ? M.timber : M.cream, false);
      winRow(c, U.L, 4, 2.5, 5.5, e, { w: 0.06 }); winRow(c, U.R, 3, 2.5, 5.5, e, { w: 0.07 });
      banner(c, U.L, 0.45, -1, 0.08, 10, col);
      hip(c, x0 - 0.03, y0 - 0.03, x1 + 0.03, y1 + 0.03, 22, 16, e === 2 ? RF.tile : RF.slate, 0.08);
      if (e === 3) { const cy = cyl(c, -0.32, -0.42, 0.1, 34, 6, M.whiteP, { top: false }); cylWin(c, cy, Math.PI / 2, 0.4, 1.5, 3.5, 3); dome(c, -0.32, -0.42, 0.12, 40, 6, RF.copper, { ribs: 4 }); }
      stall(c, 0.55, -0.4, '#2c8a4a', e); stall(c, 0.6, 0.35, '#c0392b', e); stall(c, -0.35, 0.55, '#e0a030', e);
      barrel(c, 0.2, 0.75); sack(c, 0.0, 0.7); crate(c, 0.82, 0.05, 0.08);
      flagP(c, -0.32, -0.42, e === 3 ? 46 : 44, 12, col);
      return;
    }
    if (e === 4) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#a9aaa6', 'conc');
      shBox(-0.85, -0.85, 0.4, -0.05, 34); shFlush(c, 0.28);
      const H = bx(c, -0.85, -0.85, 0.4, -0.05, 0, 24, M.brick, false);
      fq(c, H.L, 0, 0, 1, 11, '#3a3e44'); for (let i = 0; i < 3; i++) { fq(c, H.L, 0.06 + i * 0.32, 1.5, 0.26, 8, '#9ec6e0', '#e8e4da', 0.8); }
      winRow(c, H.L, 4, 14.5, 5.5, 4, { w: 0.08 }); winRow(c, H.R, 3, 14.5, 5.5, 4, { w: 0.1 }); fq(c, H.R, 0.2, 0, 0.6, 9, '#9ec6e0', '#e8e4da', 0.8);
      bx(c, -0.88, -0.88, 0.43, -0.02, 24, 2.5, M.whiteP, '#55575a');
      fq(c, H.L, 0.25, 19.8, 0.5, 3.2, col, 'rgba(0,0,0,0.4)', 0.4);
      // striped awning along the shop front
      { const A = (x, y, z) => Wt(x, y, z), aw = [A(-0.85, -0.05, 12), A(0.4, -0.05, 12), A(0.4, 0.2, 8), A(-0.85, 0.2, 8)]; P(c, aw, '#c0392b'); for (let k = 0; k < 10; k += 2) P(c, [A(-0.85 + 0.125 * k, -0.05, 12), A(-0.85 + 0.125 * (k + 1), -0.05, 12), A(-0.85 + 0.125 * (k + 1), 0.2, 8), A(-0.85 + 0.125 * k, 0.2, 8)], '#f4efe2'); P(c, aw, null, 'rgba(0,0,0,0.4)', 0.5); }
      stall(c, 0.6, -0.3, '#2c6e9b', 4); stall(c, -0.3, 0.6, '#e0a030', 4);
      crate(c, 0.25, 0.4, 0.07); crate(c, 0.4, 0.5, 0.07, '#8a6438'); lamp(c, 0.75, 0.65, 4);
      { const k = Wt(0.6, 0.35); bx(c, 0.5, 0.25, 0.75, 0.45, 0, 10, M.conc, '#2a5ab0'); }
      flagP(c, -0.9, 0.3, 0, 26, col, { pole: '#e8e8e8' });
      return;
    }
    ground(c, -0.95, -0.95, 0.95, 0.95, '#c6ced8', 'fut');
    diskG(c, -0.1, -0.1, 0.75, '#e4eaf0', { ring: 'rgba(60,210,235,0.8)' });
    shCyl(-0.1, -0.1, 0.45, 30); shFlush(c, 0.25);
    const b = cyl(c, -0.1, -0.1, 0.45, 0, 10, M.fut, { top: false, bands: [0.5] }); cylDoor(c, b, Math.PI / 2, 0.25, 8, '#39c6de');
    cyl(c, -0.1, -0.1, 0.38, 10, 6, M.glass, { top: '#e8eef4' });
    { const p = Wt(-0.1, -0.1, 26); c.beginPath(); c.ellipse(p[0], p[1], 30, 15, 0, 0, Math.PI * 2); c.strokeStyle = 'rgba(60,210,235,0.9)'; c.lineWidth = 2; c.stroke(); for (const [dx, dy, cc] of [[-12, -6, '#5fd4e6'], [10, -10, '#2d6fe8'], [2, 4, '#ff6a5a']]) { P(c, [[p[0] + dx, p[1] + dy - 4], [p[0] + dx + 4, p[1] + dy - 2], [p[0] + dx + 4, p[1] + dy + 2], [p[0] + dx, p[1] + dy + 4], [p[0] + dx - 4, p[1] + dy + 2], [p[0] + dx - 4, p[1] + dy - 2]], cc, 'rgba(255,255,255,0.7)', 0.5); } }
    for (const [x, y, cc] of [[0.55, 0.3, '#2d6fe8'], [0.3, 0.6, '#ff6a5a'], [0.65, -0.3, '#5fd4e6']]) { const k = bx(c, x - 0.1, y - 0.1, x + 0.1, y + 0.1, 0, 7, M.fut, cc); }
    flagP(c, -0.85, 0.5, 0, 20, col, { pole: '#e8e8e8' });
  }
  // training props
  function dummy(c, x, y) { const q = Wt(x, y); L(c, q[0], q[1], q[0], q[1] - 10, '#6a4a2a', 1.3); E(c, q[0], q[1] - 9.5, 2.4, 3.2, '#d8b860', '#8a6a20', 0.5); C(c, q[0], q[1] - 14, 1.7, '#d8b860', '#8a6a20', 0.5); L(c, q[0] - 4, q[1] - 9, q[0] + 4, q[1] - 9, '#6a4a2a', 1.2); }
  function target(c, x, y) { const q = Wt(x, y); L(c, q[0] - 2, q[1], q[0], q[1] - 6, '#6a4a2a', 1); L(c, q[0] + 2, q[1], q[0], q[1] - 6, '#6a4a2a', 1); E(c, q[0], q[1] - 7, 3.6, 4.2, '#f2ead8', '#5a3a20', 0.6); E(c, q[0], q[1] - 7, 2.3, 2.7, '#c0392b'); E(c, q[0], q[1] - 7, 1, 1.2, '#f2d24a'); }
  function rack(c, x, y) { const a = Wt(x - 0.15, y + 0.15), b = Wt(x + 0.15, y - 0.15); LN(c, [a[0], a[1] - 7], [b[0], b[1] - 7], '#5a3a20', 1.2); for (const p of [a, b]) L(c, p[0], p[1], p[0], p[1] - 8, '#5a3a20', 1.2); for (let i = 0; i < 5; i++) { const p = K.lerp(a, b, 0.1 + i * 0.2); L(c, p[0] - 1, p[1] + 1, p[0] + 1, p[1] - 15, '#8a6a42', 0.7); P(c, [[p[0] + 0.4, p[1] - 15], [p[0] + 1.6, p[1] - 18.5], [p[0] + 2, p[1] - 15]], '#c8ccd0'); } }
  function cannon(c, x, y, a) { const p = Wt(x, y); for (const d of [-3, 3]) { C(c, p[0] + d, p[1] - 2.5, 2.6, '#5a3c20', '#2a1a0a', 0.5); C(c, p[0] + d, p[1] - 2.5, 0.7, '#2a1a0a'); } c.save(); c.translate(p[0], p[1] - 4); c.rotate(a || -0.35); c.beginPath(); c.roundRect(-3, -1.8, 13, 3.6, 1.8); c.fillStyle = '#2e3236'; c.fill(); c.restore(); }
  function tent(c, x, y, r, h, m) { const ap = cone(c, x, y, r, 0, h, m); const p = Wt(x, y); P(c, [[p[0] - 2.4, p[1] + RYp(r) * 0.95], [p[0], p[1] + RYp(r) * 0.95 - h * 0.5], [p[0] + 2.4, p[1] + RYp(r) * 0.95]], '#2a1808'); LN(c, ap, [ap[0] - 3, ap[1] - 4], '#5a3c20', 1); LN(c, ap, [ap[0] + 3, ap[1] - 4], '#5a3c20', 1); }
  const RYp = r => r * HH * Math.SQRT2;
  const HIDE = { c: '#b89268', t: 'seam' };
  // ================= BARRACKS (3x3) =================
  function bar(c, e, col) {
    if (e === 0) {
      ground(c, -1.42, -1.42, 1.42, 1.42, '#8a7350', 'dirt');
      shCyl(-0.8, -0.6, 0.45, 30); shCyl(0.3, -0.95, 0.42, 28); shCyl(-0.9, 0.5, 0.38, 26); shFlush(c, 0.3);
      stakes(c, [[-1.38, 1.1], [-1.38, -1.38], [1.1, -1.38]], 13);
      tent(c, 0.3, -0.95, 0.42, 28, HIDE); tent(c, -0.8, -0.6, 0.45, 32, HIDE); tent(c, -0.9, 0.5, 0.38, 26, { c: '#a8805a', t: 'seam' });
      fire(c, 0.1, 0.1); rack(c, 0.75, -0.2);
      dummy(c, 0.55, 0.65); dummy(c, 0.95, 0.35); dummy(c, 0.2, 0.95);
      logpile(c, -0.3, 0.9, 4);
      totem(c, 1.15, 1.15, 22, col);
      flagP(c, -0.8, -0.6, 32, 10, col, { pole: '#6a4626', w: 9, fh: 5 });
      return;
    }
    if (e === 1) {
      ground(c, -1.42, -1.42, 1.42, 1.42, '#cdb88a', 'dirt');
      shBox(-1.35, -1.35, 0.85, -0.45, 30); shFlush(c, 0.3);
      bx(c, -1.42, -1.42, -1.3, 1.1, 0, 10, M.mud); bx(c, -1.3, -1.42, 1.1, -1.3, 0, 10, M.mud);
      merlons(c, -1.42, -1.42, -1.3, 1.1, 10, M.mud, { h: 2.4, st: 0.15, w: 0.07 });
      const H = bx(c, -1.3, -1.3, 0.85, -0.5, 0, 22, M.adobe, false);
      winRow(c, H.R, 2, 12, 5, 1, { w: 0.08 }); banner(c, H.R, 0.4, 5, 0.18, 14, col);
      P(c, [Wt(-1.3, -1.3, 22), Wt(0.85, -1.3, 22), Wt(0.85, -0.5, 22), Wt(-1.3, -0.5, 22)], '#c4a878', 'rgba(0,0,0,0.3)', 0.5);
      merlons(c, -1.3, -1.3, 0.85, -0.5, 22, M.adobe, { h: 3, st: 0.22, w: 0.08 });
      doorF(c, H.L, 0.46, 0.1, 12, 1, { open: 1 });
      bx(c, -1.3, -0.5, 0.85, -0.2, 0, 1.4, M.lime);
      for (let i = 0; i < 7; i++) col_(c, -1.2 + i * 0.32, -0.26, 1.4, 14, 0.04, '#f1e8d0');
      bx(c, -1.32, -0.52, 0.87, -0.18, 15.4, 3, M.lime, '#d8c49a');
      dummy(c, 0.0, 0.5); dummy(c, 0.35, 0.3); dummy(c, -0.35, 0.7); target(c, 0.95, 0.75); target(c, 1.1, 0.45); rack(c, -0.9, 0.4);
      flagP(c, 1.1, -1.1, 0, 30, col);
      return;
    }
    if (e === 2) {
      ground(c, -1.42, -1.42, 1.42, 1.42, '#8f8670', 'dirt');
      ground(c, -1.4, -1.4, 0.95, -0.4, '#9a9284', 'cobble');
      shBox(-1.3, -1.25, 0.6, -0.45, 46); shCyl(0.95, -0.95, 0.34, 60); shFlush(c, 0.3);
      const G = bx(c, -1.3, -1.25, 0.6, -0.45, 0, 12, M.stone, false);
      for (let i = 0; i < 5; i++) if (i !== 2) win(c, G.L, 0.08 + i * 0.2, 4, 0.06, 5, 2, { arch: 1 });
      doorF(c, G.L, 0.46, 0.08, 10, 2, { arch: 1 }); win(c, G.R, 0.4, 4, 0.2, 5, 2);
      const U = bx(c, -1.33, -1.28, 0.63, -0.42, 12, 10, M.timber, false);
      winRow(c, U.L, 6, 2.5, 5, 2, { w: 0.04 }); win(c, U.R, 0.4, 2.5, 0.2, 5, 2);
      banner(c, U.L, 0.22, -2, 0.05, 10, col); banner(c, U.L, 0.73, -2, 0.05, 10, col);
      gable(c, -1.33, -1.28, 0.63, -0.42, 22, 20, RF.tile, M.timber, 'x', 0.08);
      chim(c, -1.0, -0.85, 36, 8, M.stoneD);
      const T = cyl(c, 0.95, -0.95, 0.34, 0, 46, M.stone, { top: '#9a948a', band: [40, col, 2.4] });
      for (const [a, v] of [[1.2, 16], [1.9, 28], [1.4, 32]]) cylWin(c, T, a, 0.07, v, 6, 2);
      cylDoor(c, T, Math.PI / 2, 0.28, 10, '#3a2412', true);
      { for (let i = 0; i < 10; i++) { const a = Math.PI * 2 * i / 10, x = 0.95 + Math.cos(a) * 0.3, y = -0.95 + Math.sin(a) * 0.3; if (Math.sin(a + Math.PI / 4) < -0.2) bx(c, x - 0.045, y - 0.045, x + 0.045, y + 0.045, 46, 4, M.stone); } for (let i = 0; i < 10; i++) { const a = Math.PI * 2 * i / 10, x = 0.95 + Math.cos(a) * 0.3, y = -0.95 + Math.sin(a) * 0.3; if (Math.sin(a + Math.PI / 4) >= -0.2) bx(c, x - 0.045, y - 0.045, x + 0.045, y + 0.045, 46, 4, M.stone); } }
      fence(c, [[-1.38, 1.38], [1.38, 1.38], [1.38, -0.2]], '#6a4a2a', 6);
      dummy(c, -0.5, 0.3); dummy(c, -0.1, 0.55); dummy(c, -0.8, 0.75); target(c, 0.75, 0.45); target(c, 1.0, 0.1); rack(c, 0.3, 0.95);
      flagP(c, 0.95, -0.95, 50, 14, col);
      return;
    }
    if (e === 3) {
      ground(c, -1.42, -1.42, 1.42, 1.42, '#d4ccb6', 'gravel');
      shBox(-1.35, -1.3, 1.0, -0.45, 40); shFlush(c, 0.28);
      const H = bx(c, -1.35, -1.3, 1.0, -0.45, 0, 26, M.plaster, false);
      for (const F of [H.L, H.R]) { fq(c, F, 0, 12, 1, 1.4, '#f6f2e8'); fq(c, F, 0, 24, 1, 2, '#f6f2e8'); }
      winRow(c, H.L, 10, 3.5, 7, 3, { w: 0.03, skip: [4, 5] }); winRow(c, H.L, 10, 15, 7, 3, { w: 0.03 }); winRow(c, H.R, 3, 3.5, 7, 3, { w: 0.08 }); winRow(c, H.R, 3, 15, 7, 3, { w: 0.08 });
      doorF(c, H.L, 0.46, 0.08, 10, 3, { arch: 1, step: 1 });
      hip(c, -1.35, -1.3, 1.0, -0.45, 26, 16, RF.slate, 0.06);
      gable(c, -0.35, -0.9, 0.05, -0.45, 26, 9, RF.slate, M.whiteP, 'y', 0.04, { gw: F => { const p = F.f(0.5, 3); E(c, p[0], p[1], 2, 2, shade(col, -0.1), '#c8c2b4', 0.5); } });
      chim(c, -0.9, -0.95, 34, 7, M.plaster); chim(c, 0.6, -0.95, 34, 7, M.plaster);
      for (const [x, y] of [[-0.55, 0.0], [0.25, 0.0]]) { const S = bx(c, x - 0.1, y - 0.1, x + 0.1, y + 0.1, 0, 13, { c: '#efe8d6', t: 'plank' }, false); fq(c, S.L, 0, 0, 1, 13, 'rgba(0,0,0,0)'); for (let k = 0; k < 4; k++) fq(c, S.L, 0, k * 3.2, 1, 1.6, col); doorF(c, S.L, 0.2, 0.6, 9, 3, { col: '#2a2018' }); hip(c, x - 0.1, y - 0.1, x + 0.1, y + 0.1, 13, 5, { c: col, t: 'seam' }, 0.03); }
      cannon(c, 0.85, 0.55, -0.3); cannon(c, 0.45, 0.95, -0.3); { for (let i = 0; i < 5; i++) { const p = Wt(1.05, 0.95); C(c, p[0] - 2 + (i % 3) * 2.2, p[1] - 1.5 - Math.floor(i / 3) * 1.8, 1.2, '#2a2a2a'); } }
      flagP(c, -0.5, 0.8, 0, 36, col, { pole: '#f4f2ec' });
      return;
    }
    if (e === 4) {
      ground(c, -1.42, -1.42, 1.42, 1.42, '#9ea2a6', 'conc');
      ground(c, -1.2, -0.3, 1.2, 1.3, '#7e8286', 'gravel');
      shBox(-1.35, -1.35, 0.95, -0.55, 50); shFlush(c, 0.28);
      const H = bx(c, -1.35, -1.35, 0.95, -0.55, 0, 40, M.brick, false);
      for (const F of [H.L, H.R]) { fq(c, F, 0, 0, 1, 3, '#c8c4bc'); for (const v of [10, 19.5, 29]) fq(c, F, 0, v, 1, 1, '#d8d2c4'); }
      for (const v of [4.5, 13.5, 23, 32.5]) { winRow(c, H.L, 10, v, 5, 4, { w: 0.03, skip: v < 10 ? [4, 5] : [] }); winRow(c, H.R, 3, v, 5, 4, { w: 0.07 }); }
      doorF(c, H.L, 0.44, 0.12, 9, 4); fq(c, H.L, 0.4, 9.5, 0.2, 2, col);
      bx(c, -1.38, -1.38, 0.98, -0.52, 40, 2.5, M.conc, '#55575a');
      { const p = Wt(0.6, -1.0, 42.5); bx(c, 0.45, -1.15, 0.75, -0.85, 42.5, 6, M.conc, '#7a7e84'); }
      for (let i = 0; i < 6; i++) { const p = Wt(-0.8 + (i % 3) * 0.22, 0.1 + Math.floor(i / 3) * 0.22); E(c, p[0], p[1] - 1.2, 3.4, 1.8, '#222', '#000', 0.4); E(c, p[0], p[1] - 1.4, 1.5, 0.8, '#7e8286'); }
      { const B = bx(c, 0.1, 0.55, 0.55, 0.65, 0, 9, M.plank, '#8a6438'); }
      { const x = 0.7, y = 0.1, J = bx(c, x - 0.16, y - 0.1, x + 0.16, y + 0.1, 2, 6, { c: '#5a6640', t: 'conc' }, '#4a5434'); bx(c, x - 0.06, y - 0.08, x + 0.1, y + 0.08, 8, 4, { c: '#5a6640', t: 'conc' }, '#4a5434'); for (const [dx, dy] of [[-0.11, 0.1], [0.11, 0.1]]) { const p = Wt(x + dx, y + dy, 2); C(c, p[0], p[1], 2, '#1a1a1a'); } }
      for (let i = 0; i < 4; i++) { const a = Wt(0.95, -0.2 + i * 0.3), b = Wt(1.2, -0.2 + i * 0.3); L(c, a[0], a[1], a[0], a[1] - 9, '#55595e', 1); L(c, b[0], b[1], b[0], b[1] - 9, '#55595e', 1); LN(c, [a[0], a[1] - 9], [b[0], b[1] - 9], '#55595e', 1.2); }
      flagP(c, -1.15, 1.15, 0, 34, col, { pole: '#e8e8e8' });
      return;
    }
    ground(c, -1.42, -1.42, 1.42, 1.42, '#c6ced8', 'fut');
    shBox(-1.35, -1.35, 0.95, -0.4, 34); shFlush(c, 0.25);
    const H = bx(c, -1.35, -1.35, 0.95, -0.4, 0, 16, M.fut, false);
    winRow(c, H.L, 6, 4, 5, 5, { w: 0.06 }); fq(c, H.R, 0.25, 0, 0.5, 12, '#39c6de', 'rgba(0,0,0,0.3)', 0.5);
    vault(c, -1.35, -1.35, 0.95, -0.4, 16, RF.fut, 'x', M.fut);
    fq(c, H.L, 0, 13.5, 1, 1.4, col);
    for (const [x, y, r] of [[-0.5, 0.45, 0.35], [0.5, 0.35, 0.28], [0.0, 1.0, 0.25]]) { const p = Wt(x, y); E(c, p[0], p[1], RXp(r), RYp(r), null, 'rgba(60,210,235,0.9)', 1.6); E(c, p[0], p[1], RXp(r) * 0.6, RYp(r) * 0.6, null, 'rgba(60,210,235,0.6)', 1); E(c, p[0], p[1] - 8, RXp(r) * 0.4, RYp(r) * 0.4, null, 'rgba(120,240,255,0.5)', 1); }
    flagP(c, 1.1, 1.0, 0, 30, col, { pole: '#e8e8e8' });
  }
  const RXp = r => r * HW * Math.SQRT2;
  // ================= WORKSHOP (3x3) =================
  function bigWheel(c, x, y, z, r, col) { const p = Wt(x, y, z); E(c, p[0], p[1], r * 0.55, r, null, col || '#5a3c20', 1.8); E(c, p[0], p[1], r * 0.45, r * 0.82, null, col || '#5a3c20', 0.8); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; L(c, p[0], p[1], p[0] + Math.cos(a) * r * 0.5, p[1] + Math.sin(a) * r * 0.95, col || '#5a3c20', 0.9); } C(c, p[0], p[1], 1.4, '#3a2412'); }
  function bench(c, x, y) { bx(c, x - 0.22, y - 0.08, x + 0.22, y + 0.08, 4, 1.5, M.plank, '#9a7442'); for (const [dx, dy] of [[-0.2, 0.06], [0.2, 0.06], [0.2, -0.06]]) LN(c, Wt(x + dx, y + dy), Wt(x + dx, y + dy, 4), '#4e341c', 1); const p = Wt(x, y, 5.5); L(c, p[0] - 3, p[1], p[0] + 2, p[1] - 1.5, '#8a8e94', 1.2); }
  function fac(c, e, col) {
    if (e <= 1) {
      ground(c, -1.42, -1.42, 1.42, 1.42, e ? '#c2a878' : '#8a7350', 'dirt');
      shBox(-1.3, -1.3, 0.5, -0.1, 26); shFlush(c, 0.28);
      const ps = [[-1.25, -1.25], [-0.4, -1.25], [0.45, -1.25], [-1.25, -0.15], [-0.4, -0.15], [0.45, -0.15]];
      for (const [x, y] of ps.slice(0, 3)) LN(c, Wt(x, y), Wt(x, y, 17), '#4e341c', 2.2);
      bench(c, -0.6, -0.8); logpile(c, -1.0, -0.6, 5); bigWheel(c, 0.15, -0.75, 9, 9);
      for (const [x, y] of ps.slice(3)) LN(c, Wt(x, y), Wt(x, y, 17), '#4e341c', 2.2);
      gable(c, -1.3, -1.3, 0.5, -0.1, 17, 14, e ? RF.tileO : RF.thatch, null, 'x', 0.1);
      // a half-built war machine in the yard
      { const p0 = Wt(0.3, 0.5), A = (x, y, z) => Wt(x, y, z); for (const [a, b] of [[[0.0, 0.35], [0.7, 0.35]], [[0.0, 0.7], [0.7, 0.7]]]) LN(c, A(a[0], a[1], 3), A(b[0], b[1], 3), '#6a4626', 2.2); for (const [x, y] of [[0.1, 0.35], [0.6, 0.35], [0.1, 0.7], [0.6, 0.7]]) { const p = A(x, y, 3); C(c, p[0], p[1], 3, null, '#3a2412', 1.2); } LN(c, A(0.35, 0.35, 3), A(0.35, 0.52, 18), '#6a4626', 1.6); LN(c, A(0.35, 0.7, 3), A(0.35, 0.52, 18), '#6a4626', 1.6); LN(c, A(0.2, 0.52, 6), A(0.75, 0.52, 22), '#7a5232', 1.8); }
      logpile(c, 0.9, -0.3, 6); bench(c, -0.5, 0.6);
      { const p = Wt(-0.95, 0.9); for (let i = 0; i < 5; i++) C(c, p[0] + (i % 3) * 3 - 3, p[1] - Math.floor(i / 3) * 2.4, 2, '#8f8a80', 'rgba(0,0,0,0.3)', 0.4); }
      flagP(c, 1.1, 1.0, 0, 22, col, e ? {} : { pole: '#6a4626' });
      return;
    }
    if (e === 2 || e === 3) {
      ground(c, -1.42, -1.42, 1.42, 1.42, e === 2 ? '#8f8670' : '#9a9284', 'dirt');
      shBox(-1.3, -1.25, 0.55, -0.2, 46); shFlush(c, 0.3);
      const m = e === 2 ? M.stone : M.brick, H = bx(c, -1.3, -1.25, 0.55, -0.2, 0, 21, m, false);
      doorF(c, H.L, 0.36, 0.26, 16, e, { arch: 1, open: 1 }); win(c, H.L, 0.12, 8, 0.07, 7, e, { arch: 1 }); win(c, H.L, 0.8, 8, 0.07, 7, e, { arch: 1 });
      doorF(c, H.R, 0.35, 0.3, 11, e, { arch: 1 });
      gable(c, -1.3, -1.25, 0.55, -0.2, 21, 18, e === 2 ? RF.tile : RF.slate, m, 'x', 0.08, { gw: F => win(c, F, 0.44, 4, 0.12, 6, e, { arch: 1 }) });
      if (e === 3) { const p = Wt(-0.95, -0.95); cyl(c, -0.95, -0.95, 0.1, 30, 30, M.brickD, { top: '#3a3030' }); const t = Wt(-0.95, -0.95, 60); for (let i = 0; i < 3; i++) C(c, t[0] + i * 4, t[1] - 3 - i * 4, 3 + i, 'rgba(200,200,195,' + (0.5 - i * 0.12) + ')'); }
      else chim(c, -0.9, -0.8, 34, 9, M.stoneD);
      if (e === 2) { // treadwheel crane
        const b = Wt(1.0, -0.6), t = Wt(1.0, -0.6, 44), j = Wt(0.55, 0.15, 40); LN(c, b, t, '#5a3c20', 2.4); LN(c, t, j, '#5a3c20', 1.8); LN(c, [b[0] - 6, b[1] + 3], [t[0], t[1] + 14], '#5a3c20', 1.2); LN(c, j, [j[0], j[1] + 26], 'rgba(40,30,20,0.8)', 0.6); bigWheel(c, 1.05, -0.35, 11, 11); crate(c, 0.55, 0.15, 0.09); logpile(c, 0.4, 0.75, 6);
      } else { // water wheel on the side and cast barrels
        bigWheel(c, 0.62, -0.75, 10, 12, '#4a3020'); for (let i = 0; i < 6; i++) { const p = Wt(0.3 + (i % 3) * 0.12, 0.7 - (i % 3) * 0.1, Math.floor(i / 3) * 3); c.save(); c.translate(p[0], p[1] - 2); c.rotate(-0.45); c.beginPath(); c.roundRect(-6, -1.4, 12, 2.8, 1.4); c.fillStyle = '#2e3236'; c.fill(); c.restore(); } for (let i = 0; i < 6; i++) { const p = Wt(-0.6, 0.6); C(c, p[0] - 2 + (i % 3) * 2.2, p[1] - 1.2 - Math.floor(i / 3) * 1.8, 1.1, '#2a2a2a'); } }
      bench(c, -0.6, 0.3); bigWheel(c, -1.0, 0.55, 6, 6);
      flagP(c, 1.15, 1.0, 0, 26, col);
      return;
    }
    if (e === 4) {
      ground(c, -1.42, -1.42, 1.42, 1.42, '#9ea2a6', 'conc');
      shBox(-1.35, -1.3, 0.9, -0.05, 34); shCyl(1.15, -1.15, 0.13, 80); shFlush(c, 0.28);
      const H = bx(c, -1.35, -1.3, 0.9, -0.05, 0, 22, M.brick, false);
      fq(c, H.L, 0.38, 0, 0.24, 15, '#3a3e44', '#d8d2c4', 0.8); for (let v = 1.5; v < 15; v += 1.6) fl(c, H.L, 0.38, v, 0.62, v, 'rgba(255,255,255,0.12)', 0.5);
      winRow(c, H.L, 8, 6, 9, 4, { w: 0.04, skip: [3, 4] }); winRow(c, H.R, 4, 6, 9, 4, { w: 0.06 });
      // saw-tooth roof with north lights
      { const n = 4, x0 = -1.35, x1 = 0.9, y0 = -1.3, y1 = -0.05, d = (y1 - y0) / n; for (let i = 0; i < n; i++) { const ya = y0 + i * d, yb = ya + d, A = (x, y, z) => W(x, y, z);
        const slope = [A(x0, ya, 22), A(x1, ya, 22), A(x1, yb - 0.02, 32), A(x0, yb - 0.02, 32)]; P(c, slope, shade('#6a6e74', 0.1), 'rgba(0,0,0,0.4)', 0.5); for (let s = 0.05; s < 1; s += 0.05) LN(c, A(x0 + (x1 - x0) * s, ya, 22), A(x0 + (x1 - x0) * s, yb - 0.02, 32), 'rgba(0,0,0,0.15)', 0.5);
        const gl = [A(x0, yb - 0.02, 32), A(x1, yb - 0.02, 32), A(x1, yb, 22), A(x0, yb, 22)]; P(c, gl, '#7fb0cc', 'rgba(0,0,0,0.45)', 0.5); for (let s = 0.06; s < 1; s += 0.06) LN(c, A(x0 + (x1 - x0) * s, yb, 22), A(x0 + (x1 - x0) * s, yb, 32), 'rgba(30,50,70,0.5)', 0.5);
        P(c, [A(x1, ya, 22), A(x1, yb, 22), A(x1, yb - 0.02, 32)], '#8a3e2c', 'rgba(0,0,0,0.4)', 0.5); } }
      cyl(c, 1.15, -1.15, 0.12, 0, 76, M.brick, { top: '#2a2a2a', band: [70, '#e8e4dc', 1.6] }); { const t = Wt(1.15, -1.15, 76); for (let i = 0; i < 3; i++) C(c, t[0] + 3 + i * 5, t[1] - 4 - i * 4, 3.4 + i * 1.2, 'rgba(160,160,158,' + (0.55 - i * 0.14) + ')'); }
      // gantry crane over the yard
      { const A = (x, y, z) => Wt(x, y, z), Y = '#e0b028'; for (const [x, y] of [[-0.5, 0.25], [-0.5, 1.15], [0.9, 0.25], [0.9, 1.15]]) LN(c, A(x, y, 0), A(x, y, 26), Y, 2.4); LN(c, A(-0.5, 0.25, 26), A(-0.5, 1.15, 26), Y, 2.6); LN(c, A(0.9, 0.25, 26), A(0.9, 1.15, 26), Y, 2.6); LN(c, A(-0.5, 0.7, 26), A(0.9, 0.7, 26), '#c89818', 3); LN(c, A(0.2, 0.7, 26), A(0.2, 0.7, 12), '#333', 0.7); crate(c, 0.2, 0.7, 0.1, '#5a6a8a'); }
      for (let i = 0; i < 3; i++) { const x = -1.1 + i * 0.22; bx(c, x - 0.09, 0.6, x + 0.09, 1.1, 0, 7, { c: ['#c0392b', '#2a7a4a', '#2a5ab0'][i], t: 'metal' }); }
      flagP(c, 1.2, 0.2, 0, 30, col, { pole: '#e8e8e8' });
      return;
    }
    ground(c, -1.42, -1.42, 1.42, 1.42, '#c6ced8', 'fut');
    shBox(-1.35, -1.3, 0.75, -0.1, 40); shFlush(c, 0.25);
    const H = bx(c, -1.35, -1.3, 0.75, -0.1, 0, 6, M.fut, false);
    const end = vault(c, -1.35, -1.3, 0.75, -0.1, 6, RF.fut, 'x', M.fut);
    { const F = { f: (u, v) => W(0.75, -0.1 - 1.2 * u, 6 + v), len: 1.2, h: 16, side: 1 }; fq(c, F, 0.3, -6, 0.4, 18, '#39c6de', 'rgba(255,255,255,0.6)', 0.6); }
    { const p0 = Wt(-0.9, -0.1, 18), p1 = Wt(0.6, -0.1, 18); for (let t = 0.1; t < 1; t += 0.2) { const p = K.lerp(p0, p1, t); c.beginPath(); c.ellipse(p[0] + 4, p[1] - 8, 6, 14, -1.0, Math.PI, Math.PI * 1.9); c.strokeStyle = 'rgba(60,210,235,0.7)'; c.lineWidth = 1.2; c.stroke(); } }
    bx(c, -0.8, 0.45, 0.8, 0.65, 0, 4, M.futD, '#2a3038');
    for (const [x, y] of [[-0.4, 0.3], [0.35, 0.3]]) { const p = Wt(x, y); C(c, p[0], p[1] - 2, 3, '#3a4350'); L(c, p[0], p[1] - 2, p[0] + 6, p[1] - 14, '#e8eef4', 2.4); L(c, p[0] + 6, p[1] - 14, p[0] + 13, p[1] - 8, '#e8eef4', 2); C(c, p[0] + 6, p[1] - 14, 1.6, '#39c6de'); C(c, p[0] + 13, p[1] - 8, 1.4, '#ff6a5a'); }
    crate(c, 0.0, 0.55, 0.07, '#e8eef4');
    flagP(c, 1.15, 1.0, 0, 28, col, { pole: '#e8e8e8' });
  }
  // ================= WATCH TOWER (1x1) =================
  function towerGun(c, z, lv, e, col) {
    const p = Wt(0, 0, z);
    if (lv === 1) { L(c, p[0] - 7, p[1] - 3, p[0] + 7, p[1] - 6, '#5a3d22', 2.2); L(c, p[0] + 3, p[1] - 11, p[0] + 4, p[1], '#3a2a1a', 1.4); L(c, p[0] - 7, p[1] - 3, p[0] + 4, p[1] - 11, '#d8d0c0', 0.5); }
    else if (lv === 2) { E(c, p[0], p[1] - 1.5, 6, 3, '#4a3a2a', 'rgba(0,0,0,0.5)', 0.5); c.save(); c.translate(p[0] - 2, p[1] - 4); c.rotate(-0.25); c.beginPath(); c.roundRect(0, -2.4, 14, 4.8, 2.2); c.fillStyle = '#2a2a2a'; c.fill(); c.restore(); }
    else if (lv >= 3) { c.save(); c.translate(p[0] - 6, p[1] - 4); c.rotate(-0.4); P(c, [[0, 0], [14, 0], [14, -7], [0, -7]], e >= 5 ? '#dfe6ee' : '#4d5640', 'rgba(0,0,0,0.6)', 0.6); for (let i = 0; i < 3; i++) C(c, 14, -1.5 - i * 2.2, 0.9, e >= 5 ? '#57e8ff' : '#d33'); c.restore(); }
    if (lv) { LN(c, Wt(-0.38, 0.38, z - 2), Wt(0.38, 0.38, z - 2), col, 2); LN(c, Wt(0.38, 0.38, z - 2), Wt(0.38, -0.38, z - 2), shade(col, -0.3), 2); }
  }
  function tower(c, e, col, s, lv) {
    let top = 0;
    if (e === 0) {
      ground(c, -0.46, -0.46, 0.46, 0.46, '#8a7350', 'dirt');
      shBox(-0.32, -0.32, 0.32, 0.32, 50); shFlush(c, 0.3);
      const ps = [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]];
      for (const [x, y] of ps) LN(c, Wt(x, y), Wt(x, y, 32), '#5a3c20', 2.4);
      for (const [a, b] of [[ps[2], ps[3]], [ps[3], ps[1]]]) { LN(c, Wt(a[0], a[1], 2), Wt(b[0], b[1], 16), '#6a4626', 1.2); LN(c, Wt(b[0], b[1], 2), Wt(a[0], a[1], 16), '#6a4626', 1.2); LN(c, Wt(a[0], a[1], 17), Wt(b[0], b[1], 30), '#6a4626', 1.2); LN(c, Wt(b[0], b[1], 17), Wt(a[0], a[1], 30), '#6a4626', 1.2); }
      { const a = Wt(0.42, 0.1, 0), b = Wt(0.3, 0.0, 32); LN(c, a, b, '#7a5232', 1); LN(c, [a[0] - 3, a[1] - 1.5], [b[0] - 3, b[1] - 1.5], '#7a5232', 1); }
      bx(c, -0.38, -0.38, 0.38, 0.38, 32, 2.4, M.plank, '#8a6a42');
      for (const [x, y] of [[-0.36, 0.36], [0.36, 0.36], [0.36, -0.36]]) LN(c, Wt(x, y, 34.4), Wt(x, y, 41), '#5a3c20', 1.4);
      LN(c, Wt(-0.36, 0.36, 39), Wt(0.36, 0.36, 39), '#6a4626', 1.2); LN(c, Wt(0.36, 0.36, 39), Wt(0.36, -0.36, 39), '#6a4626', 1.2);
      hip(c, -0.36, -0.36, 0.36, 0.36, 44, 14, RF.thatch, 0.08);
      for (const [x, y] of [[-0.34, 0.34], [0.34, 0.34], [0.34, -0.34]]) LN(c, Wt(x, y, 34.4), Wt(x, y, 44), '#5a3c20', 1.4);
      top = 58; flagP(c, 0, 0, top, 10, col, { pole: '#6a4626', w: 9, fh: 5 });
      towerGun(c, 36, lv, e, col); return;
    }
    if (e === 1) {
      ground(c, -0.46, -0.46, 0.46, 0.46, '#cdb88a', 'flag');
      shBox(-0.34, -0.34, 0.34, 0.34, 50); shFlush(c, 0.3);
      const T = bx(c, -0.34, -0.34, 0.34, 0.34, 0, 46, M.adobe, '#c4a878');
      doorF(c, T.L, 0.35, 0.3, 10, 1, { open: 1 }); win(c, T.L, 0.44, 24, 0.12, 6, 1); win(c, T.R, 0.44, 30, 0.12, 6, 1); win(c, T.R, 0.44, 16, 0.12, 5, 1);
      for (const F of [T.L, T.R]) for (let u = 0.1; u < 1; u += 0.2) { const p = F.f(u, 43); C(c, p[0], p[1], 0.8, '#5a3c20'); }
      banner(c, T.R, 0.3, 30, 0.4, 13, col);
      merlons(c, -0.34, -0.34, 0.34, 0.34, 46, M.adobe, { h: 3.4, st: 0.17, w: 0.08 });
      flagP(c, 0, 0, 46, 14, col); towerGun(c, 47, lv, e, col); return;
    }
    if (e === 2) {
      ground(c, -0.46, -0.46, 0.46, 0.46, '#9a9284', 'cobble');
      shCyl(0, 0, 0.38, 54); shFlush(c, 0.3);
      const T = cyl(c, 0, 0, 0.34, 0, 44, M.stone, { top: false });
      cylDoor(c, T, Math.PI / 2, 0.3, 10, '#3a2412', true); cylWin(c, T, Math.PI * 0.4, 0.08, 20, 7, 2); cylWin(c, T, Math.PI * 0.7, 0.08, 30, 7, 2);
      const R2 = cyl(c, 0, 0, 0.4, 44, 6, M.stone, { top: '#8f897e', band: [3, col, 2.4] });
      for (let i = 0; i < 12; i++) { const a = Math.PI * 2 * i / 12; if (Math.sin(a + Math.PI / 4) >= 0) continue; const x = Math.cos(a) * 0.35, y = Math.sin(a) * 0.35; bx(c, x - 0.05, y - 0.05, x + 0.05, y + 0.05, 50, 4, M.stone); }
      for (let i = 0; i < 12; i++) { const a = Math.PI * 2 * i / 12; if (Math.sin(a + Math.PI / 4) < 0) continue; const x = Math.cos(a) * 0.35, y = Math.sin(a) * 0.35; bx(c, x - 0.05, y - 0.05, x + 0.05, y + 0.05, 50, 4, M.stone); }
      flagP(c, 0, 0, 50, 16, col); towerGun(c, 51, lv, e, col); return;
    }
    if (e === 3) {
      ground(c, -0.46, -0.46, 0.46, 0.46, '#a8a090', 'cobble');
      shBox(-0.35, -0.35, 0.35, 0.35, 62); shFlush(c, 0.3);
      const T = bx(c, -0.35, -0.35, 0.35, 0.35, 0, 44, M.ashlar, false);
      for (const F of [T.L, T.R]) { for (let v = 0; v < 44; v += 6) { fq(c, F, 0.9, v, 0.1, 3, '#d8d0c0'); } fq(c, F, 0, 30, 1, 1.4, '#d8d0c0'); }
      doorF(c, T.L, 0.33, 0.32, 10, 3, { arch: 1 }); win(c, T.L, 0.4, 20, 0.2, 7, 3, { arch: 1 }); win(c, T.R, 0.4, 20, 0.2, 7, 3, { arch: 1 }); win(c, T.L, 0.38, 33, 0.24, 6, 3); win(c, T.R, 0.38, 33, 0.24, 6, 3);
      banner(c, T.R, 0.35, 8, 0.3, 9, col);
      hip(c, -0.35, -0.35, 0.35, 0.35, 44, 16, RF.slate, 0.1);
      flagP(c, 0, 0, 60, 10, col); towerGun(c, 46, lv, e, col); return;
    }
    if (e === 4) {
      ground(c, -0.46, -0.46, 0.46, 0.46, '#9ea2a6', 'conc');
      shCyl(0, 0, 0.3, 56); shFlush(c, 0.28);
      bx(c, -0.3, -0.3, 0.3, 0.3, 0, 3, M.conc);
      const T = cyl(c, 0, 0, 0.22, 3, 38, M.conc, { top: false }); cylDoor(c, T, Math.PI / 2, 0.35, 9, '#3a4652');
      for (let v = 12; v < 36; v += 8) cylWin(c, T, Math.PI * 0.55, 0.12, v, 2.5, 4);
      const Cb = bx(c, -0.36, -0.36, 0.36, 0.36, 41, 10, M.conc, '#55575a');
      fq(c, Cb.L, 0.06, 2, 0.88, 6.5, '#8fb2c8', 'rgba(0,0,0,0.4)', 0.5); fq(c, Cb.R, 0.06, 2, 0.88, 6.5, '#6a8aa0', 'rgba(0,0,0,0.4)', 0.5);
      for (const F of [Cb.L, Cb.R]) for (let u = 0.25; u < 0.9; u += 0.25) fl(c, F, u, 2, u, 8.5, '#55575a', 0.8);
      { const p = Wt(0.15, 0.15, 51); E(c, p[0], p[1] - 2, 2.6, 2, '#f4f0d0', '#333', 0.6); const q = Wt(-0.1, -0.1, 51); L(c, q[0], q[1], q[0], q[1] - 16, '#8a8e94', 1); C(c, q[0], q[1] - 16, 1.2, '#ff3b30'); }
      flagP(c, 0.25, -0.25, 51, 10, col, { pole: '#e8e8e8' }); towerGun(c, 52, lv, e, col); return;
    }
    ground(c, -0.46, -0.46, 0.46, 0.46, '#c6ced8', 'fut');
    diskG(c, 0, 0, 0.42, '#e4eaf0', { ring: 'rgba(60,210,235,0.9)' });
    shCyl(0, 0, 0.2, 60); shFlush(c, 0.25);
    cyl(c, 0, 0, 0.26, 0, 8, M.fut, { top: '#e8eef4', bands: [] });
    cyl(c, 0, 0, 0.15, 8, 36, M.fut, { top: false, bands: [0.3, 0.6, 0.9] });
    { const p = Wt(0, 0, 44); E(c, p[0], p[1] + 2, 17, 6, '#e8eef4', OUTL_, 0.6); E(c, p[0], p[1] + 1, 17, 4, null, 'rgba(60,210,235,0.9)', 1.4); dome(c, 0, 0, 0.18, 46, 7, { c: '#8fe6f2' }, { ribs: false }); C(c, p[0], p[1] - 14, 2.2, '#c8fbff'); C(c, p[0], p[1] - 14, 4, 'rgba(120,240,255,0.3)'); }
    flagP(c, 0, 0, 56, 10, col, { pole: '#e8e8e8' }); towerGun(c, 54, lv, e, col);
  }
  const OUTL_ = 'rgba(28,18,10,0.55)';
  // ================= TEMPLE (2x2) =================
  function temple(c, e, col) {
    if (e === 0) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#7c8a52', 'grass');
      diskG(c, 0, 0, 0.82, '#a89a80', { st: 'rgba(0,0,0,0.25)' });
      const st = [], n = 9; for (let i = 0; i < n; i++) { const a = Math.PI * 2 * i / n + 0.2; st.push([Math.cos(a) * 0.7, Math.sin(a) * 0.7, 18 + (i * 7) % 8]); }
      for (const [x, y, h] of st) shBox(x - 0.07, y - 0.07, x + 0.07, y + 0.07, h); shBox(-0.4, -0.45, 0.35, -0.3, 26); shFlush(c, 0.3);
      const stone = { c: '#9a988e', t: 'stone' };
      const back = st.filter(p => p[0] + p[1] < -0.2), front = st.filter(p => p[0] + p[1] >= -0.2);
      for (const [x, y, h] of back.sort((a, b) => a[0] + a[1] - b[0] - b[1])) bx(c, x - 0.07, y - 0.07, x + 0.07, y + 0.07, 0, h, stone);
      bx(c, -0.42, -0.42, -0.3, -0.3, 0, 22, stone); bx(c, 0.22, -0.42, 0.34, -0.3, 0, 22, stone); bx(c, -0.46, -0.46, 0.38, -0.26, 22, 5, stone);
      bx(c, -0.22, -0.12, 0.18, 0.12, 0, 5, { c: '#b0aa9a', t: 'stone' }); fire(c, -0.02, 0.0);
      for (const [x, y, h] of front.sort((a, b) => a[0] + a[1] - b[0] - b[1])) bx(c, x - 0.07, y - 0.07, x + 0.07, y + 0.07, 0, h, stone);
      totem(c, 0.8, 0.8, 18, col);
      return;
    }
    if (e === 1) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#cdb88a', 'flag');
      shBox(-0.75, -0.65, 0.65, 0.65, 36); shFlush(c, 0.3);
      bx(c, -0.75, -0.65, 0.65, 0.65, 0, 5, M.lime, '#e4d6b4');
      stepsF(c, -0.55, 0.65, 0.45, 0.9, 5, 3, M.lime, 'y');
      const Ce = bx(c, -0.5, -0.45, 0.45, 0.4, 5, 20, M.lime, false); doorF(c, Ce.L, 0.38, 0.24, 13, 1, { open: 1 });
      for (let i = 0; i < 5; i++) col_(c, 0.55, -0.5 + i * 0.25, 5, 20, 0.045, '#f3ead2');
      for (let i = 0; i < 5; i++) col_(c, -0.62 + i * 0.29, 0.55, 5, 20, 0.045, '#f3ead2');
      const T = bx(c, -0.72, -0.62, 0.62, 0.62, 25, 4, M.lime, '#ece2c8'); fq(c, T.L, 0, 1, 1, 2, shade(col, -0.1)); fq(c, T.R, 0, 1, 1, 2, shade(col, -0.3));
      gable(c, -0.72, -0.62, 0.62, 0.62, 29, 12, RF.tile, M.lime, 'y', 0.05, { gw: F => { const p = F.f(0.5, 4); E(c, p[0], p[1], 2.6, 2, shade(col, -0.1), '#d8c49a', 0.6); } });
      brazier(c, -0.75, 0.82, 0); brazier(c, 0.65, 0.82, 0);
      flagP(c, 0.82, -0.6, 0, 24, col);
      return;
    }
    if (e === 2) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#9a9284', 'cobble');
      shBox(-0.55, -0.75, 0.55, -0.05, 44); shBox(-0.75, -0.05, -0.25, 0.45, 80); shFlush(c, 0.3);
      const N = bx(c, -0.55, -0.75, 0.55, -0.05, 0, 22, M.stone, false);
      for (let i = 0; i < 4; i++) { win(c, N.L, 0.15 + i * 0.22, 5, 0.07, 12, 2, { arch: 1, g0: '#5a6a90', g1: '#2a2440' }); fq(c, N.L, 0.05 + i * 0.22, 0, 0.04, 16, '#8d877c', 'rgba(0,0,0,0.3)', 0.4); }
      gable(c, -0.55, -0.75, 0.55, -0.05, 22, 20, RF.tile, M.stone, 'x', 0.06, { gw: F => { const p = F.f(0.5, 5); C(c, p[0], p[1], 4, '#3a3858', '#d8d0c0', 1); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; L(c, p[0], p[1], p[0] + Math.cos(a) * 4 * 0.8, p[1] + Math.sin(a) * 4, '#d8d0c0', 0.5); } } });
      { const F = faces(-0.55, -0.75, 0.55, -0.05, 0, 22).R; win(c, F, 0.4, 2, 0.2, 12, 2, { arch: 1, g0: '#5a6a90', g1: '#2a2440' }); }
      const T = bx(c, -0.75, -0.05, -0.25, 0.45, 0, 48, M.ashlar, false);
      doorF(c, T.L, 0.3, 0.4, 13, 2, { arch: 1, step: 1 }); win(c, T.L, 0.4, 24, 0.2, 8, 2, { arch: 1 }); win(c, T.R, 0.4, 24, 0.2, 8, 2, { arch: 1 }); win(c, T.L, 0.36, 37, 0.28, 8, 2, { arch: 1, g1: '#000', g0: '#2a2018' }); win(c, T.R, 0.36, 37, 0.28, 8, 2, { arch: 1, g1: '#000', g0: '#2a2018' });
      banner(c, T.R, 0.38, 5, 0.24, 11, col);
      hip(c, -0.75, -0.05, -0.25, 0.45, 48, 30, RF.tile, 0.05);
      { const t = Wt(-0.5, 0.2, 78); L(c, t[0], t[1], t[0], t[1] - 8, '#c8a040', 1.4); L(c, t[0] - 3, t[1] - 5.5, t[0] + 3, t[1] - 5.5, '#c8a040', 1.4); }
      tree(c, 0.75, 0.6, 0.9); flagP(c, 0.75, -0.75, 0, 22, col);
      return;
    }
    if (e === 3) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#d4ccb6', 'flag');
      shBox(-0.6, -0.6, 0.5, 0.45, 60); shFlush(c, 0.28);
      const B = bx(c, -0.6, -0.6, 0.5, 0.45, 0, 20, M.whiteP, false);
      for (const F of [B.L, B.R]) { winRow(c, F, 3, 5, 10, 3, { w: 0.09, arch: 1 }); fq(c, F, 0, 18, 1, 2, '#f8f6f0'); }
      P(c, [Wt(-0.6, -0.6, 20), Wt(0.5, -0.6, 20), Wt(0.5, 0.45, 20), Wt(-0.6, 0.45, 20)], '#d8d2c4', OUTL_, 0.5);
      const D = cyl(c, -0.05, -0.08, 0.36, 20, 12, M.whiteP, { top: false }); for (const a of [0.9, 1.3, 1.7, 2.1]) cylWin(c, D, a, 0.08, 3, 6, 3);
      dome(c, -0.05, -0.08, 0.4, 32, 24, RF.copper, { ribs: 8 });
      { const t = Wt(-0.05, -0.08, 56); cyl(c, -0.05, -0.08, 0.06, 56, 6, M.whiteP, { top: false }); dome(c, -0.05, -0.08, 0.07, 62, 4, RF.copper, { ribs: false }); L(c, t[0], t[1] - 10, t[0], t[1] - 15, '#c8a040', 1.2); L(c, t[0] - 2, t[1] - 13, t[0] + 2, t[1] - 13, '#c8a040', 1.2); }
      // portico
      stepsF(c, -0.4, 0.45, 0.3, 0.82, 4, 3, M.ashlar, 'y');
      doorF(c, B.L, 0.42, 0.16, 12, 3, { arch: 1 });
      for (let i = 0; i < 4; i++) col_(c, -0.35 + i * 0.2, 0.7, 4, 16, 0.035, '#f6f2e8');
      bx(c, -0.42, 0.45, 0.32, 0.78, 20, 3, M.whiteP);
      gable(c, -0.42, 0.45, 0.32, 0.78, 23, 8, RF.slate, M.whiteP, 'y', 0.03);
      for (const [x, y] of [[0.4, -0.5], [-0.5, 0.35]]) { cyl(c, x, y, 0.08, 20, 12, M.whiteP, { top: false }); dome(c, x, y, 0.1, 32, 6, RF.copper, { ribs: false }); }
      flagP(c, 0.8, 0.6, 0, 22, col);
      return;
    }
    if (e === 4) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#a9aaa6', 'conc'); ground(c, 0.3, 0.1, 0.92, 0.92, '#5a8a36', 'grass');
      shBox(-0.55, -0.75, 0.25, 0.3, 40); shBox(-0.3, 0.3, 0.05, 0.65, 84); shFlush(c, 0.28);
      const N = bx(c, -0.55, -0.75, 0.25, 0.3, 0, 20, M.whiteP, false);
      winRow(c, N.R, 3, 4, 12, 4, { w: 0.08, arch: 1, g0: '#7ab0d8', g1: '#2a4a7a', noMun: 1 });
      gable(c, -0.55, -0.75, 0.25, 0.3, 20, 22, RF.slateD, M.whiteP, 'y', 0.06, { gw: F => win(c, F, 0.42, 2, 0.16, 12, 4, { arch: 1, g0: '#7ab0d8', g1: '#2a4a7a', noMun: 1 }) });
      const T = bx(c, -0.3, 0.3, 0.05, 0.65, 0, 40, M.whiteP, false);
      doorF(c, T.L, 0.22, 0.56, 14, 4, { arch: 1, col: '#5a3020' }); win(c, T.L, 0.35, 24, 0.3, 9, 4, { arch: 1, g0: '#2a2018', g1: '#000', noMun: 1 }); win(c, T.R, 0.35, 24, 0.3, 9, 4, { arch: 1, g0: '#2a2018', g1: '#000', noMun: 1 });
      clock(c, T.L, 0.5, 35, 2.6);
      hip(c, -0.3, 0.3, 0.05, 0.65, 40, 34, RF.slateD, 0.04);
      { const t = Wt(-0.125, 0.475, 74); L(c, t[0], t[1], t[0], t[1] - 9, '#c8a040', 1.4); L(c, t[0] - 3, t[1] - 6, t[0] + 3, t[1] - 6, '#c8a040', 1.4); }
      tree(c, 0.65, 0.35, 1); tree(c, 0.6, -0.5, 0.9); bush(c, 0.3, 0.8);
      flagP(c, 0.75, 0.75, 0, 24, col, { pole: '#e8e8e8' });
      return;
    }
    ground(c, -0.95, -0.95, 0.95, 0.95, '#c6ced8', 'fut');
    diskG(c, 0, 0, 0.85, '#e4eaf0', { ring: 'rgba(60,210,235,0.9)' });
    shCyl(0, 0, 0.4, 76); shFlush(c, 0.25);
    const b = cyl(c, 0, 0, 0.55, 0, 6, M.fut, { top: '#eef3f8', bands: [] });
    const t1 = cyl(c, 0, 0, 0.32, 6, 26, M.fut, { top: false, bands: [0.5] }); cylDoor(c, t1, Math.PI / 2, 0.3, 12, '#39c6de');
    cyl(c, 0, 0, 0.22, 32, 22, M.fut, { top: false, bands: [0.4, 0.8] });
    cyl(c, 0, 0, 0.12, 54, 16, M.glass, { top: '#e8eef4' });
    for (const [z, r] of [[40, 0.5], [60, 0.36]]) { const p = Wt(0, 0, z); E(c, p[0], p[1], RXp(r), RYp(r), null, 'rgba(60,210,235,0.85)', 2); }
    { const p = Wt(0, 0, 70); C(c, p[0], p[1] - 4, 3, '#c8fbff'); C(c, p[0], p[1] - 4, 6, 'rgba(120,240,255,0.3)'); }
    flagP(c, 0.75, 0.7, 0, 22, col, { pole: '#e8e8e8' });
  }
  function redCross(c, F, u, v, s) { const w = s / (K.TL * F.len); fq(c, F, u - w * 1.5, v - s * 0.5, w * 3, s * 3, '#ffffff'); fq(c, F, u - w * 0.5, v, w, s * 2, '#d62a2a'); fq(c, F, u - w * 1.3, v + s * 0.5, w * 2.6, s, '#d62a2a'); }
  function sphere(c, x, y, z, r) { const p = Wt(x, y, z); E(c, p[0], p[1], r, r, null, '#d8b040', 1); E(c, p[0], p[1], r, r * 0.35, null, '#d8b040', 0.9); E(c, p[0], p[1], r * 0.35, r, null, '#c8a030', 0.9); C(c, p[0], p[1], 1.2, '#e8c860'); L(c, p[0], p[1] + r, p[0], p[1] + r + 4, '#8a6a30', 1); }
  // ================= UNIVERSITY (2x2) =================
  function univ(c, e, col) {
    if (e <= 1) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#cdb88a', 'flag');
      shBox(-0.75, -0.7, 0.45, 0.15, 24); shBox(0.2, -0.6, 0.55, -0.25, 40); shFlush(c, 0.3);
      const H = bx(c, -0.75, -0.7, 0.45, 0.15, 0, 17, M.adobe, '#c4a878');
      win(c, H.R, 0.2, 9, 0.1, 4, 1); win(c, H.R, 0.7, 9, 0.1, 4, 1); doorF(c, H.L, 0.4, 0.16, 11, 1, { open: 1 });
      bx(c, -0.75, -0.7, 0.45, -0.63, 17, 2.4, M.adobe); bx(c, -0.75, -0.63, -0.68, 0.15, 17, 2.4, M.adobe);
      const T = bx(c, 0.2, -0.6, 0.55, -0.25, 0, 30, M.adobe, '#c4a878'); win(c, T.L, 0.4, 20, 0.2, 5, 1); win(c, T.R, 0.4, 20, 0.2, 5, 1);
      merlons(c, 0.2, -0.6, 0.55, -0.25, 30, M.adobe, { h: 2.4, st: 0.17, w: 0.06 });
      sphere(c, 0.375, -0.425, 40, 5.5);
      bx(c, -0.68, 0.15, 0.38, 0.45, 0, 1.4, M.lime);
      for (let i = 0; i < 4; i++) col_(c, -0.6 + i * 0.3, 0.38, 1.4, 14, 0.04, '#f1e8d0');
      bx(c, -0.7, 0.13, 0.4, 0.47, 15.4, 2.6, M.lime, '#e4d6b4');
      stepsF(c, -0.3, 0.47, 0.05, 0.75, 1.4, 2, M.lime, 'y');
      { const p = Wt(-0.75, 0.6); for (let i = 0; i < 3; i++) { c.fillStyle = '#efe4c8'; c.save(); c.translate(p[0] + i * 3, p[1] - 1.5 - i * 1.2); c.rotate(-0.4); c.fillRect(-3, -1, 6, 2); c.restore(); } }
      flagP(c, 0.82, 0.55, 0, 22, col);
      return;
    }
    if (e === 2 || e === 4) {
      const m = e === 2 ? M.stone : M.brick, rf = e === 2 ? RF.tile : RF.slateD;
      ground(c, -0.95, -0.95, 0.95, 0.95, e === 2 ? '#7a8a4a' : '#6a9a3e', 'grass');
      pathG(c, [0.35, 0.5], [0.35, 0.92], 0.26, e === 2 ? '#8a8276' : '#c8c6be', e === 2 ? 'stones' : 'flat');
      shBox(-0.8, -0.75, 0.45, 0.05, 40); shBox(0.15, 0.05, 0.55, 0.45, 76); shFlush(c, 0.3);
      const H = bx(c, -0.8, -0.75, 0.45, 0.05, 0, 22, m, false);
      winRow(c, H.L, 5, 4, 11, e, { w: 0.07, arch: 1 }); winRow(c, H.R, 3, 4, 11, e, { w: 0.09, arch: 1 });
      gable(c, -0.8, -0.75, 0.45, 0.05, 22, 18, rf, m, 'x', 0.07, { gw: F => win(c, F, 0.42, 3, 0.16, 8, e, { arch: 1 }) });
      if (e === 2) { dormer(c, -0.6, -0.4, -0.1, 28, 6, 5, 0.18, m, rf, 2); dormer(c, 0.0, 0.2, -0.1, 28, 6, 5, 0.18, m, rf, 2); }
      const T = bx(c, 0.15, 0.05, 0.55, 0.45, 0, 50, e === 2 ? M.ashlar : M.brick, false);
      if (e === 4) for (const F of [T.L, T.R]) { fq(c, F, 0, 0, 0.1, 50, '#d8d2c4'); fq(c, F, 0.9, 0, 0.1, 50, '#d8d2c4'); }
      doorF(c, T.L, 0.3, 0.4, 13, e, { arch: 1, step: 1 }); win(c, T.L, 0.38, 22, 0.24, 9, e, { arch: 1 }); win(c, T.R, 0.38, 22, 0.24, 9, e, { arch: 1 });
      clock(c, T.L, 0.5, 40, 4.4); clock(c, T.R, 0.5, 40, 4.4);
      if (e === 2) { merlons(c, 0.15, 0.05, 0.55, 0.45, 50, M.ashlar, { h: 3.4, st: 0.13, w: 0.07 }); hip(c, 0.22, 0.12, 0.48, 0.38, 50, 16, RF.tile, 0.02); }
      else hip(c, 0.15, 0.05, 0.55, 0.45, 50, 26, RF.slateD, 0.05);
      tree(c, -0.6, 0.55, 1); tree(c, -0.25, 0.75, 0.85); flagP(c, 0.35, 0.25, e === 2 ? 66 : 76, 10, col);
      return;
    }
    if (e === 3) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#d4ccb6', 'gravel'); bed(c, -0.85, 0.5, -0.4, 0.9, 1); bed(c, 0.35, 0.5, 0.85, 0.9, 1);
      shBox(-0.75, -0.7, 0.6, 0.25, 50); shFlush(c, 0.28);
      const H = bx(c, -0.75, -0.7, 0.6, 0.25, 0, 26, M.whiteP, false);
      for (const F of [H.L, H.R]) { fq(c, F, 0, 12, 1, 1.4, '#f8f6f0'); fq(c, F, 0, 24, 1, 2, '#f8f6f0'); }
      winRow(c, H.L, 6, 3.5, 7, 3, { w: 0.05, skip: [2, 3] }); winRow(c, H.L, 6, 15, 7, 3, { w: 0.05 }); winRow(c, H.R, 4, 3.5, 7, 3, { w: 0.06 }); winRow(c, H.R, 4, 15, 7, 3, { w: 0.06 });
      hip(c, -0.75, -0.7, 0.6, 0.25, 26, 14, RF.slate, 0.06);
      doorF(c, H.L, 0.44, 0.12, 10, 3, { arch: 1 });
      for (let i = 0; i < 4; i++) col_(c, -0.32 + i * 0.16, 0.45, 2, 22, 0.03, '#f6f2e8');
      bx(c, -0.38, 0.25, 0.22, 0.5, 0, 2, M.ashlar); bx(c, -0.4, 0.23, 0.24, 0.52, 24, 3, M.whiteP);
      gable(c, -0.4, 0.23, 0.24, 0.52, 27, 8, RF.slate, M.whiteP, 'y', 0.03);
      { const cy = cyl(c, -0.07, -0.22, 0.16, 40, 9, M.whiteP, { top: false }); const q = cy.at(Math.PI / 2, 5); E(c, q[0], q[1], 2.4, 2.8, '#f4efe0', '#3a3028', 0.6); dome(c, -0.07, -0.22, 0.19, 49, 10, RF.copper, { ribs: 6 }); }
      flagP(c, -0.07, -0.22, 59, 10, col);
      return;
    }
    ground(c, -0.95, -0.95, 0.95, 0.95, '#c6ced8', 'fut');
    shBox(-0.7, -0.6, 0.5, 0.35, 22); shCyl(-0.4, -0.5, 0.35, 44); shFlush(c, 0.25);
    const H = bx(c, -0.7, -0.6, 0.5, 0.35, 0, 15, M.fut, '#e8eef4');
    winRow(c, H.L, 5, 5, 4, 5, { w: 0.07 }); doorF(c, H.R, 0.4, 0.2, 10, 5);
    { const cy = cyl(c, -0.35, -0.35, 0.3, 15, 8, M.fut, { top: false, bands: [] }); dome(c, -0.35, -0.35, 0.3, 23, 16, RF.fut, { ribs: false });
      const p = Wt(-0.35, -0.35, 23); P(c, [[p[0] - 2, p[1] + 3], [p[0] + 2, p[1] + 3], [p[0] + 3, p[1] - 15], [p[0] - 1, p[1] - 15]], '#2a3a4a'); L(c, p[0], p[1] - 6, p[0] + 9, p[1] - 18, '#c8d3de', 3); }
    { const p = Wt(0.6, 0.6); L(c, p[0], p[1], p[0], p[1] - 8, '#8a929a', 1.2); E(c, p[0] - 2, p[1] - 11, 6, 3.6, '#e8eef4', '#8a929a', 0.6); }
    fq(c, H.L, 0, 13.5, 1, 1.3, col);
    flagP(c, 0.75, -0.6, 0, 20, col, { pole: '#e8e8e8' });
  }
  // ================= HOSPITAL (2x2) =================
  function hosp(c, e, col) {
    if (e <= 2) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#9a9284', 'cobble'); bed(c, -0.85, 0.4, -0.35, 0.88, 1); bed(c, 0.3, 0.55, 0.85, 0.88);
      shBox(-0.75, -0.75, 0.35, 0.1, 40); shBox(0.35, -0.75, 0.8, 0.45, 34); shFlush(c, 0.3);
      const H = bx(c, -0.75, -0.75, 0.35, 0.1, 0, 20, M.whiteP, false);
      for (let i = 0; i < 4; i++) doorF(c, H.L, 0.08 + i * 0.23, 0.14, 10, 2, { arch: 1, open: 1, fr: '#d8d2c4' });
      winRow(c, H.L, 4, 13, 5, 2, { w: 0.07 });
      gable(c, -0.75, -0.75, 0.35, 0.1, 20, 16, RF.tile, M.whiteP, 'x', 0.07);
      const Wg = bx(c, 0.35, -0.75, 0.8, 0.45, 0, 16, M.whiteP, false);
      winRow(c, Wg.R, 4, 6, 6, 2, { w: 0.08 }); doorF(c, Wg.L, 0.35, 0.3, 10, 2, { arch: 1 }); redCross(c, Wg.L, 0.5, 11.5, 1.2);
      gable(c, 0.35, -0.75, 0.8, 0.45, 16, 14, RF.tile, M.whiteP, 'y', 0.07, { gw: F => redCross(c, F, 0.5, 4, 1.3) });
      { const p = Wt(-0.2, -0.32, 36); cyl(c, -0.2, -0.32, 0.07, 34, 6, M.whiteP, { top: false }); P(c, [[p[0] - 4, p[1] - 6], [p[0], p[1] - 11], [p[0] + 4, p[1] - 6]], '#a8402c'); }
      flagP(c, -0.88, 0.0, 0, 22, '#ffffff'); { const p = Wt(-0.88, 0.0, 22); c.fillStyle = '#d62a2a'; c.fillRect(p[0] + 4, p[1] + 1, 3, 5); c.fillRect(p[0] + 3, p[1] + 2.5, 5, 2); }
      flagP(c, 0.85, 0.65, 0, 18, col, { w: 9, fh: 5 });
      return;
    }
    if (e === 3) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#d4ccb6', 'gravel'); bed(c, 0.25, 0.45, 0.85, 0.85, 1);
      pathG(c, [-0.2, 0.3], [-0.2, 0.92], 0.3, '#c2b89e', 'cobble');
      shBox(-0.75, -0.7, 0.6, 0.3, 46); shFlush(c, 0.28);
      const H = bx(c, -0.75, -0.7, 0.6, 0.3, 0, 26, M.whiteP, false);
      for (const F of [H.L, H.R]) { fq(c, F, 0, 12, 1, 1.4, '#e8e2d6'); fq(c, F, 0, 24, 1, 2, '#e8e2d6'); }
      winRow(c, H.L, 6, 3.5, 7, 3, { w: 0.05, skip: [2, 3] }); winRow(c, H.L, 6, 15, 7, 3, { w: 0.05 }); winRow(c, H.R, 4, 3.5, 7, 3, { w: 0.06 }); winRow(c, H.R, 4, 15, 7, 3, { w: 0.06 });
      doorF(c, H.L, 0.42, 0.16, 10, 3, { arch: 1, step: 1 }); redCross(c, H.L, 0.5, 15, 1.4);
      hip(c, -0.75, -0.7, 0.6, 0.3, 26, 14, RF.slate, 0.06);
      { cyl(c, -0.07, -0.2, 0.12, 36, 7, M.whiteP, { top: false }); dome(c, -0.07, -0.2, 0.14, 43, 7, RF.copper, { ribs: 4 }); }
      lamp(c, 0.15, 0.6, 3);
      flagP(c, -0.85, 0.75, 0, 26, '#ffffff'); { const p = Wt(-0.85, 0.75, 26); c.fillStyle = '#d62a2a'; c.fillRect(p[0] + 4, p[1] + 1, 3, 5); c.fillRect(p[0] + 3, p[1] + 2.5, 5, 2); }
      flagP(c, 0.82, -0.65, 0, 22, col, { w: 9, fh: 5 });
      return;
    }
    if (e === 4) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#a9aaa6', 'conc');
      shBox(-0.7, -0.75, 0.45, 0.15, 56); shFlush(c, 0.28);
      const H = bx(c, -0.7, -0.75, 0.45, 0.15, 0, 44, M.whiteP, false);
      for (const F of [H.L, H.R]) for (let v = 6; v < 42; v += 9) fq(c, F, 0.03, v, 0.94, 4.5, F.side ? '#3e6a8a' : '#5a8ab0', 'rgba(0,0,0,0.3)', 0.4);
      for (const F of [H.L, H.R]) for (let v = 6; v < 42; v += 9) for (let u = 0.1; u < 0.95; u += 0.1) fl(c, F, u, v, u, v + 4.5, 'rgba(255,255,255,0.5)', 0.4);
      doorF(c, H.L, 0.4, 0.2, 5.5, 4);
      bx(c, -0.72, -0.77, 0.47, 0.17, 44, 2, M.conc, '#8e9095');
      { const S = bx(c, -0.25, -0.35, 0.05, -0.05, 46, 10, M.whiteP); redCross(c, S.L, 0.5, 2.5, 1.6); redCross(c, S.R, 0.5, 2.5, 1.6); }
      bx(c, -0.45, 0.15, 0.15, 0.45, 9, 1.6, M.conc, '#e8e4da'); for (const x of [-0.42, 0.12]) col_(c, x, 0.42, 0, 9, 0.02, '#c8c8c8');
      { const x = 0.55, y = 0.6; const V = bx(c, x - 0.1, y - 0.18, x + 0.1, y + 0.18, 2, 8, M.whiteP, '#f4f4f4'); fq(c, V.R, 0.1, 3, 0.8, 1.6, '#d62a2a'); redCross(c, V.L, 0.5, 3, 1); for (const [dx, dy] of [[0.1, 0.12], [0.1, -0.12]]) { const p = Wt(x + dx, y + dy, 2); C(c, p[0], p[1], 1.8, '#1a1a1a'); } }
      tree(c, 0.7, -0.5, 0.9); flagP(c, -0.85, 0.7, 0, 30, col, { pole: '#e8e8e8' });
      return;
    }
    ground(c, -0.95, -0.95, 0.95, 0.95, '#c6ced8', 'fut');
    shCyl(-0.05, -0.1, 0.6, 30); shFlush(c, 0.25);
    for (const [x, y] of [[0.6, -0.55], [-0.6, 0.55]]) { cyl(c, x, y, 0.2, 0, 3, M.fut, { top: false, bands: [] }); dome(c, x, y, 0.2, 3, 9, RF.fut, { ribs: false }); const p = Wt(x, y, 8); c.fillStyle = '#d62a2a'; c.fillRect(p[0] - 0.8, p[1] - 2.4, 1.6, 4.8); c.fillRect(p[0] - 2.4, p[1] - 0.8, 4.8, 1.6); }
    const b = cyl(c, -0.05, -0.1, 0.58, 0, 6, M.fut, { top: false, bands: [] }); dome(c, -0.05, -0.1, 0.58, 6, 26, RF.fut, { ribs: 6 }); cylDoor(c, b, Math.PI / 2, 0.22, 10, '#39c6de');
    { const p = Wt(-0.05, -0.1, 24); c.fillStyle = '#ffffff'; c.fillRect(p[0] - 5, p[1] - 5, 10, 10); c.fillStyle = '#d62a2a'; c.fillRect(p[0] - 1.6, p[1] - 4.4, 3.2, 8.8); c.fillRect(p[0] - 4.4, p[1] - 1.6, 8.8, 3.2); }
    flagP(c, 0.75, 0.6, 0, 20, col, { pole: '#e8e8e8' });
  }
  // ================= FORTRESS (3x3) =================
  function fort(c, e, col) {
    if (e <= 2) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#8f8670', 'dirt');
      shBox(-1.3, -1.3, 1.3, 1.3, 26); shBox(-0.65, -0.65, 0.25, 0.25, 50); shFlush(c, 0.3);
      const m = M.stone, h = 22, t = 0.18, A = 1.3, r = 0.3, tw = (x, y) => { const T = cyl(c, x, y, r, 0, 34, m, { top: '#8f897e' }); for (let i = 0; i < 10; i++) { const a = Math.PI * 2 * i / 10, xx = x + Math.cos(a) * 0.26, yy = y + Math.sin(a) * 0.26; if (Math.sin(a + Math.PI / 4) < 0) bx(c, xx - 0.04, yy - 0.04, xx + 0.04, yy + 0.04, 34, 3, m); } cylWin(c, T, Math.PI * 0.55, 0.07, 18, 6, 2); cone(c, x, y, 0.34, 37, 22, RF.tile); };
      const wall = (x0, y0, x1, y1) => { bx(c, x0, y0, x1, y1, 0, h, m, '#8f897e'); merlons(c, x0, y0, x1, y1, h, m, { h: 3.2, st: 0.18, w: 0.07 }); };
      tw(-A + 0.2, -A + 0.2);
      wall(-A + 0.4, -A, A - 0.4, -A + t); wall(-A, -A + 0.4, -A + t, A - 0.4);
      ground(c, -A + t, -A + t, A - t, A - t, '#9a9284', 'cobble');
      const Kp = bx(c, -0.65, -0.65, 0.25, 0.25, 0, 46, M.ashlar, false);
      win(c, Kp.L, 0.25, 26, 0.1, 9, 2, { arch: 1 }); win(c, Kp.L, 0.65, 26, 0.1, 9, 2, { arch: 1 }); win(c, Kp.R, 0.45, 26, 0.1, 9, 2, { arch: 1 }); doorF(c, Kp.L, 0.4, 0.2, 12, 2, { arch: 1 });
      banner(c, Kp.R, 0.15, 10, 0.12, 14, col); banner(c, Kp.L, 0.82, 10, 0.1, 14, col);
      merlons(c, -0.65, -0.65, 0.25, 0.25, 46, M.ashlar, { h: 3.6, st: 0.15, w: 0.08 });
      tw(A - 0.2, -A + 0.2); tw(-A + 0.2, A - 0.2);
      wall(A - t, -A + 0.4, A, A - 0.4);
      // front wall with the gatehouse
      wall(-A + 0.4, A - t, -0.3, A); wall(0.3, A - t, A - 0.4, A);
      { const G = bx(c, -0.3, A - t - 0.05, 0.3, A + 0.05, 0, h + 8, M.ashlar, '#8f897e'); doorF(c, G.L, 0.3, 0.4, 16, 2, { arch: 1, col: '#2a1a0a' }); const pts = []; for (let u = 0.33; u < 0.7; u += 0.06) fl(c, G.L, u, 2, u, 15, '#5a5650', 0.7); for (let v = 3; v < 15; v += 3) fl(c, G.L, 0.31, v, 0.69, v, '#5a5650', 0.7); banner(c, G.L, 0.42, 18, 0.16, 9, col); merlons(c, -0.3, A - t - 0.05, 0.3, A + 0.05, h + 8, M.ashlar, { h: 3.2, st: 0.15, w: 0.07 }); }
      tw(A - 0.2, A - 0.2);
      flagP(c, -0.2, -0.2, 50, 16, col);
      return;
    }
    if (e === 3) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#7c8a52', 'grass');
      const pts = []; for (let k = 0; k < 8; k++) { const a = Math.PI * k / 4 + Math.PI / 4, rr = k % 2 ? 0.98 : 1.4; pts.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
      shBox(-1.0, -1.0, 1.0, 1.0, 14); shFlush(c, 0.28);
      K.prism(c, pts, 0, 14, { c: '#a8a090', t: 'ashlar' }, '#6f9a44');
      { const inner = pts.map(p => [p[0] * 0.82, p[1] * 0.82]); P(c, inner.map(p => Wt(p[0], p[1], 14)), '#7aa84c', 'rgba(0,0,0,0.2)', 0.8); }
      const H = bx(c, -0.45, -0.5, 0.35, 0.2, 14, 16, M.plaster, false);
      winRow(c, H.L, 4, 4, 6, 3, { w: 0.07 }); winRow(c, H.R, 3, 4, 6, 3, { w: 0.08 }); doorF(c, H.L, 0.44, 0.12, 9, 3);
      hip(c, -0.45, -0.5, 0.35, 0.2, 30, 12, RF.slate, 0.05);
      { const T = bx(c, -0.85, 0.55, -0.55, 0.85, 14, 10, M.plaster, false); doorF(c, T.L, 0.3, 0.4, 7, 3, { arch: 1 }); hip(c, -0.85, 0.55, -0.55, 0.85, 24, 7, RF.slate, 0.03); }
      for (const [x, y, a] of [[0.95, 0.15, -0.2], [0.15, 0.95, -0.5], [0.6, 0.6, -0.35]]) { const p = Wt(x, y, 14); c.save(); c.translate(p[0], p[1] - 3); c.rotate(a); c.beginPath(); c.roundRect(-2, -1.8, 13, 3.6, 1.8); c.fillStyle = '#2e3236'; c.fill(); c.restore(); C(c, p[0], p[1] - 1.5, 2.4, '#5a3c20'); }
      flagP(c, 0.85, -0.85, 14, 30, col, { pole: '#f4f2ec' });
      return;
    }
    if (e === 4) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#8e8a70', 'gravel');
      const pts = []; for (let k = 0; k < 8; k++) { const a = Math.PI * k / 4 + Math.PI / 8; pts.push([Math.cos(a) * 1.25, Math.sin(a) * 1.25]); }
      shBox(-1.15, -1.15, 1.15, 1.15, 14); shFlush(c, 0.28);
      const back = pts.filter(p => p[0] + p[1] < 0);
      for (const [x, y] of [[-0.95, -0.95]]) { cyl(c, x, y, 0.24, 0, 16, M.conc, { top: false }); dome(c, x, y, 0.24, 16, 7, { c: '#9a9a94' }, { ribs: false }); }
      const F = K.prism(c, pts, 0, 12, M.conc, '#8e9095');
      { const inner = pts.map(p => [p[0] * 0.86, p[1] * 0.86]); P(c, inner.map(p => Wt(p[0], p[1], 12)), '#7a7e84', 'rgba(0,0,0,0.25)', 0.8); }
      for (const f of F) for (let u = 0.25; u < 0.9; u += 0.5) fq(c, f, u, 6, 0.12, 2, '#1a1c1e');
      const B = bx(c, -0.5, -0.5, 0.35, 0.35, 12, 12, M.conc, '#7a7e84'); fq(c, B.L, 0.1, 6, 0.8, 1.8, '#1a1c1e'); fq(c, B.R, 0.1, 6, 0.8, 1.8, '#1a1c1e'); doorF(c, B.L, 0.4, 0.2, 7, 4, { col: '#4a5040' });
      { const p = Wt(-0.2, -0.2, 24); L(c, p[0], p[1], p[0], p[1] - 40, '#8a8e94', 1.4); for (let v = 8; v < 40; v += 8) { L(c, p[0] - 2, p[1] - v, p[0] + 2, p[1] - v - 3, '#8a8e94', 0.6); } C(c, p[0], p[1] - 41, 1.4, '#ff3b30'); }
      for (const [x, y] of [[0.95, -0.95], [-0.95, 0.95], [0.95, 0.95]]) { cyl(c, x, y, 0.24, 0, 16, M.conc, { top: false }); dome(c, x, y, 0.24, 16, 7, { c: '#9a9a94' }, { ribs: false }); const p = Wt(x, y, 10); P(c, [[p[0] - 5, p[1] + 2], [p[0] + 5, p[1] + 2], [p[0] + 5, p[1] + 3.5], [p[0] - 5, p[1] + 3.5]], '#1a1c1e'); }
      for (let i = 0; i < 8; i++) { const p = Wt(-0.7 + i * 0.1, 0.75); E(c, p[0], p[1] - 1.5, 2.8, 1.6, '#b8a478', 'rgba(60,40,20,0.5)', 0.4); }
      { const x = 0.55, y = 0.0, J = bx(c, x - 0.16, y - 0.12, x + 0.16, y + 0.12, 14, 6, { c: '#5a6640', t: 'conc' }, '#4a5434'); }
      flagP(c, 0.2, 0.7, 12, 28, col, { pole: '#e8e8e8' });
      return;
    }
    ground(c, -1.45, -1.45, 1.45, 1.45, '#c6ced8', 'fut');
    diskG(c, 0, 0, 1.15, '#e4eaf0', { ring: 'rgba(60,210,235,0.9)' });
    shCyl(0, 0, 1.0, 50); shFlush(c, 0.25);
    const pod = (x, y) => { const p = cyl(c, x, y, 0.2, 0, 14, M.fut, { top: false, bands: [0.6] }); dome(c, x, y, 0.2, 14, 9, RF.fut, { ribs: false }); };
    pod(-0.95, -0.95); pod(0.95, -0.95); pod(-0.95, 0.95);
    const b = cyl(c, 0, 0, 0.98, 0, 9, M.fut, { top: false, bands: [0.5] }); cylDoor(c, b, Math.PI / 2, 0.14, 8, '#39c6de');
    dome(c, 0, 0, 0.98, 9, 42, { c: '#9fe0ea' }, { ribs: 10, rings: 1 });
    { const p = Wt(0, 0, 51); C(c, p[0], p[1], 2.4, col); L(c, p[0], p[1], p[0], p[1] - 12, '#c8d3de', 1.2); C(c, p[0], p[1] - 12, 2, '#c8fbff'); }
    pod(0.95, 0.95);
    flagP(c, 1.25, 0.2, 0, 30, col, { pole: '#e8e8e8' });
  }
  // ================= DOCK (2x2, at the shore) =================
  function boat(c, x, y, e) { const m = Wt(x, y, 0); E(c, m[0], m[1] + 2, 13, 4.2, e >= 4 ? '#8a929a' : '#6e4b2a', 'rgba(20,10,5,0.6)', 0.6); E(c, m[0], m[1] + 1, 10, 2.6, e >= 4 ? '#c8ced4' : '#8a6a42'); L(c, m[0] - 6, m[1] + 1, m[0] + 6, m[1] + 1, 'rgba(0,0,0,0.3)', 0.6); }
  function dock(c, e, col) {
    const deck = e >= 4 ? M.conc : M.plank, dk = e >= 4 ? '#9a9ea4' : e === 5 ? '#e4eaf0' : '#9a7442';
    shBox(-0.95, -0.95, 0.95, 0.95, 4); shFlush(c, 0.22);
    for (const [x, y] of [[-0.95, 0.95], [-0.3, 0.95], [0.35, 0.95], [0.95, 0.95], [0.95, 0.35], [0.95, -0.3], [0.95, -0.95]]) { const p = Wt(x, y, 0); c.fillStyle = e >= 4 ? '#6a6e74' : '#4e341c'; c.fillRect(p[0] - 1.6, p[1] - 2, 3.2, 8); }
    const D = bx(c, -0.95, -0.95, 0.95, 0.95, 0, 3, e === 5 ? M.fut : deck, false);
    ground(c, -0.95, -0.95, 0.95, 0.95, dk, e >= 4 ? 'conc' : 'plank', { edge: 'rgba(0,0,0,0.4)' }); // deck top
    for (const [x, y] of [[0.85, 0.85], [0.85, 0.2], [0.2, 0.85]]) { const p = Wt(x, y, 0); P(c, [[p[0] - 1.6, p[1] - 3], [p[0] + 1.6, p[1] - 3], [p[0] + 1.6, p[1] - 6.5], [p[0] - 1.6, p[1] - 6.5]], '#2a2a2a'); E(c, p[0], p[1] - 6.5, 1.8, 0.9, '#4a4a4a'); }
    const z = 0; // the deck top sits at the ground plane drawn above
    if (e === 0) {
      const h = cyl(c, -0.45, -0.45, 0.32, z, 9, M.wattle, { top: false }); cylDoor(c, h, Math.PI / 2, 0.3, 7); cone(c, -0.45, -0.45, 0.44, z + 9, 18, RF.thatch);
      { for (const q of [Wt(0.2, -0.75), Wt(0.6, -0.35)]) L(c, q[0], q[1], q[0], q[1] - 12, '#5a3c20', 1.2); LN(c, Wt(0.2, -0.75, 11), Wt(0.6, -0.35, 11), '#5a3c20', 1); for (let i = 1; i < 5; i++) { const p = K.lerp(Wt(0.2, -0.75, 11), Wt(0.6, -0.35, 11), i / 5); E(c, p[0], p[1] + 3, 1.2, 2.6, '#9aa8b0'); } }
      pot(c, -0.2, 0.4, '#8a5a3a'); boat(c, 1.25, 0.2, 0);
      flagP(c, -0.8, 0.6, z, 18, col, { pole: '#6a4626', w: 9, fh: 5 }); return;
    }
    if (e === 1) {
      const H = bx(c, -0.85, -0.85, -0.1, -0.2, z, 13, M.adobe, false); doorF(c, H.L, 0.35, 0.3, 9, 1, { open: 1, arch: 1 });
      vault(c, -0.85, -0.85, -0.1, -0.2, z + 13, RF.tileO, 'y', M.adobe);
      { const T = bx(c, 0.35, -0.85, 0.65, -0.55, z, 34, M.lime); merlons(c, 0.35, -0.85, 0.65, -0.55, z + 34, M.lime, { h: 2.4, st: 0.14, w: 0.06 }); brazier(c, 0.5, -0.7, z + 34); }
      pot(c, 0.0, 0.3); pot(c, 0.15, 0.4, '#c8783e'); pot(c, -0.1, 0.48, '#a85a34'); boat(c, 1.25, 0.2, 1);
      flagP(c, -0.8, 0.6, z, 22, col); return;
    }
    if (e === 2) {
      const H = bx(c, -0.85, -0.85, 0.05, -0.15, z, 13, M.plank, false); doorF(c, H.R, 0.2, 0.6, 11, 2, { arch: 1, open: 1 }); win(c, H.L, 0.4, 6, 0.15, 4, 2);
      gable(c, -0.85, -0.85, 0.05, -0.15, z + 13, 15, RF.tile, M.plank, 'x', 0.08);
      { const b = Wt(0.6, -0.6, z), t = Wt(0.6, -0.6, z + 34), j = Wt(0.95, 0.2, z + 30); LN(c, b, t, '#5a3c20', 2.2); LN(c, t, j, '#5a3c20', 1.6); LN(c, j, [j[0], j[1] + 22], 'rgba(40,30,20,0.8)', 0.6); bigWheel(c, 0.62, -0.3, z + 9, 9); }
      barrel(c, 0.1, 0.4); barrel(c, 0.25, 0.48); crate(c, -0.2, 0.45, 0.09); boat(c, 1.25, 0.2, 2);
      flagP(c, -0.8, 0.6, z, 24, col); return;
    }
    if (e === 3) {
      const H = bx(c, -0.85, -0.85, 0.0, -0.15, z, 16, M.brick, false); doorF(c, H.R, 0.25, 0.5, 11, 3, { arch: 1 }); winRow(c, H.L, 3, 6, 6, 3, { w: 0.08 });
      gable(c, -0.85, -0.85, 0.0, -0.15, z + 16, 14, RF.slate, M.brick, 'x', 0.06);
      { const T = cyl(c, 0.55, -0.6, 0.16, z, 40, M.whiteP, { top: false, band: [20, '#c0392b', 3] }); cyl(c, 0.55, -0.6, 0.13, z + 40, 6, M.glass, { top: false }); cone(c, 0.55, -0.6, 0.17, z + 46, 7, RF.red); const p = Wt(0.55, -0.6, z + 43); C(c, p[0], p[1], 3.6, 'rgba(255,230,150,0.45)'); }
      barrel(c, 0.1, 0.4); barrel(c, 0.22, 0.5); crate(c, -0.25, 0.45, 0.09); boat(c, 1.25, 0.2, 3);
      flagP(c, -0.8, 0.6, z, 26, col); return;
    }
    if (e === 4) {
      const H = bx(c, -0.85, -0.85, 0.0, -0.15, z, 16, M.concD, false); fq(c, H.R, 0.2, 0, 0.6, 12, '#2a2e32', '#d8d2c4', 0.6); win(c, H.L, 0.3, 8, 0.4, 4, 4);
      gable(c, -0.85, -0.85, 0.0, -0.15, z + 16, 8, RF.metal, M.concD, 'x', 0.04);
      for (const [x, y, cc] of [[-0.3, 0.3, '#c0392b'], [-0.3, 0.55, '#2a7a4a'], [-0.3, 0.42, '#2a5ab0']].slice(0, 2)) bx(c, x - 0.25, y - 0.1, x + 0.25, y + 0.1, z, 8, { c: cc, t: 'metal' });
      bx(c, -0.55, 0.32, -0.05, 0.52, z + 8, 8, { c: '#2a5ab0', t: 'metal' });
      { const A = (x, y, zz) => Wt(x, y, zz), Y = '#e0b028'; for (const [x, y] of [[0.4, -0.7], [0.4, 0.7], [0.8, -0.7], [0.8, 0.7]]) LN(c, A(x, y, z), A(x, y, z + 34), Y, 2.2); LN(c, A(0.4, -0.7, z + 34), A(0.4, 0.7, z + 34), Y, 2.4); LN(c, A(0.8, -0.7, z + 34), A(0.8, 0.7, z + 34), Y, 2.4); LN(c, A(0.4, 0.0, z + 34), A(1.3, 0.0, z + 34), '#c89818', 3); LN(c, A(1.1, 0.0, z + 34), A(1.1, 0.0, z + 18), '#333', 0.7); }
      boat(c, 1.3, 0.35, 4); flagP(c, -0.85, 0.75, z, 28, col, { pole: '#e8e8e8' }); return;
    }
    const H = bx(c, -0.85, -0.85, 0.0, -0.15, z, 12, M.fut, '#eef3f8'); fq(c, H.R, 0.25, 0, 0.5, 9, '#39c6de', 'rgba(0,0,0,0.3)', 0.4);
    { const p = Wt(0.55, -0.4, z); C(c, p[0], p[1] - 2, 4, '#3a4350'); L(c, p[0], p[1] - 3, p[0] + 6, p[1] - 22, '#e8eef4', 3); L(c, p[0] + 6, p[1] - 22, p[0] + 18, p[1] - 14, '#e8eef4', 2.4); C(c, p[0] + 6, p[1] - 22, 2, '#39c6de'); }
    { const p = Wt(-0.1, 0.45, z); E(c, p[0], p[1], 14, 7, null, 'rgba(60,210,235,0.9)', 1.4); }
    boat(c, 1.25, 0.2, 5); flagP(c, -0.85, 0.75, z, 24, col, { pole: '#e8e8e8' });
  }
  // ================= AIRFIELD (3x3) =================
  function plane(c, x, y, z, s, col) { const A = (u, v) => Wt(x + u * s, y + v * s, z); P(c, [A(-0.55, 0), A(-0.45, -0.05), A(0.55, -0.05), A(0.65, 0), A(0.55, 0.05), A(-0.45, 0.05)], '#f4f6f8', 'rgba(0,0,0,0.5)', 0.6); P(c, [A(0.0, -0.05), A(0.2, -0.05), A(0.05, -0.6), A(-0.05, -0.6)], '#e0e4e8', 'rgba(0,0,0,0.5)', 0.5); P(c, [A(0.0, 0.05), A(0.2, 0.05), A(0.05, 0.6), A(-0.05, 0.6)], '#eef1f4', 'rgba(0,0,0,0.5)', 0.5); P(c, [A(-0.5, -0.02), A(-0.38, -0.02), A(-0.48, -0.25), A(-0.55, -0.25)], '#e0e4e8', 'rgba(0,0,0,0.5)', 0.5); P(c, [A(-0.5, 0.02), A(-0.38, 0.02), A(-0.48, 0.25), A(-0.55, 0.25)], '#eef1f4', 'rgba(0,0,0,0.5)', 0.5); const t = A(-0.5, 0); P(c, [[t[0], t[1]], [t[0] - 2, t[1] - 8], [t[0] + 3, t[1] - 7], [t[0] + 5, t[1] - 1]], col); }
  function airport(c, e, col) {
    ground(c, -1.45, -1.45, 1.45, 1.45, '#9ea2a6', 'conc');
    // runway along the front edge
    { const pts = ground(c, -1.45, 0.5, 1.45, 1.25, '#4a4d52', 'flat'); for (let x = -1.3; x < 1.35; x += 0.3) LN(c, Wt(x, 0.875), Wt(x + 0.16, 0.875), '#f4f4f4', 1.6); for (let i = 0; i < 5; i++) LN(c, Wt(-1.35, 0.58 + i * 0.14), Wt(-1.15, 0.58 + i * 0.14), '#f4f4f4', 1.4); LN(c, Wt(-1.45, 0.55), Wt(1.45, 0.55), '#f4f4f4', 0.8); LN(c, Wt(-1.45, 1.2), Wt(1.45, 1.2), '#f4f4f4', 0.8); }
    shBox(-1.35, -1.35, 0.4, 0.25, 34); shCyl(1.05, -0.95, 0.2, 60); shFlush(c, 0.28);
    if (e < 5) {
      bx(c, -1.35, -1.35, 0.4, 0.25, 0, 5, M.conc);
      vault(c, -1.35, -1.35, 0.4, 0.25, 5, { c: '#a9b0b6', t: 'seam' }, 'x', M.metal);
      { const F = { f: (u, v) => W(0.4, 0.25 - 1.6 * u, 5 + v), len: 1.6, h: 26, side: 1 }; const n = 10, pts = []; for (let i = 0; i <= n; i++) { const a = Math.PI * i / n; pts.push(F.f(0.5 + 0.42 * Math.cos(a), 22 * Math.sin(a))); } P(c, pts, '#1e2226', 'rgba(255,255,255,0.4)', 0.8); fl(c, F, 0.08, 0.5, 0.92, 0.5, col, 2); }
      plane(c, 0.85, -0.3, 2, 1.1, col);
      const T = cyl(c, 1.05, -0.95, 0.15, 0, 42, M.conc, { top: false }); cylDoor(c, T, Math.PI / 2, 0.4, 7, '#3a4652');
      cyl(c, 1.05, -0.95, 0.24, 42, 3, M.conc, { top: '#8e9095' }); cyl(c, 1.05, -0.95, 0.22, 45, 7, M.glass, { top: false }); cyl(c, 1.05, -0.95, 0.25, 52, 2.5, M.conc, { top: '#6a6e72' });
      { const p = Wt(1.05, -0.95, 54.5); L(c, p[0], p[1], p[0], p[1] - 10, '#8a8e94', 1); C(c, p[0], p[1] - 10, 1.2, '#ff3b30'); E(c, p[0] + 4, p[1] - 3, 2.6, 1.4, '#e8e8e8', '#666', 0.4); }
      for (const [x, y] of [[0.75, 0.25], [0.95, 0.15]]) { cyl(c, x, y, 0.09, 0, 8, M.whiteP, { top: false }); dome(c, x, y, 0.09, 8, 3, { c: '#e8e8e8' }, { ribs: false }); }
      { const p = Wt(-1.1, 0.4); L(c, p[0], p[1], p[0], p[1] - 14, '#888', 0.8); P(c, [[p[0], p[1] - 14], [p[0] + 8, p[1] - 12.5], [p[0], p[1] - 10.5]], '#ff7a1a'); }
      flagP(c, 1.35, 1.3, 0, 30, col, { pole: '#e8e8e8' });
      return;
    }
    { cyl(c, -0.5, -0.55, 0.78, 0, 4, M.fut, { top: false, bands: [] }); dome(c, -0.5, -0.55, 0.78, 4, 32, RF.fut, { ribs: 8, rings: 1 }); const p = Wt(-0.5 + 0.55, -0.55 + 0.55, 4); E(c, p[0], p[1] - 9, 12, 10, '#1e2226', 'rgba(60,210,235,0.9)', 1.2); }
    plane(c, 0.85, -0.3, 2, 1.1, col);
    { cyl(c, 1.05, -0.95, 0.12, 0, 44, M.fut, { top: false, bands: [0.3, 0.6] }); const p = Wt(1.05, -0.95, 44); E(c, p[0], p[1], 9, 4, '#e8eef4', OUTL_, 0.6); dome(c, 1.05, -0.95, 0.18, 44, 7, { c: '#8fe6f2' }, { ribs: false }); E(c, p[0], p[1], 11, 5, null, 'rgba(60,210,235,0.8)', 1.2); }
    flagP(c, 1.35, 1.3, 0, 30, col, { pole: '#e8e8e8' });
  }
  // ================= SPACEPORT (3x3) =================
  function spaceport(c, e, col) {
    ground(c, -1.45, -1.45, 1.45, 1.45, '#a9aeb4', 'conc');
    shBox(-1.35, -1.35, 0.2, -0.3, 30); shCyl(0.45, 0.45, 0.15, 80); shFlush(c, 0.28);
    const B = bx(c, -1.35, -1.35, 0.2, -0.3, 0, 16, M.fut, '#e8eef4'); winRow(c, B.L, 6, 6, 5, 5, { w: 0.05 }); winRow(c, B.R, 4, 6, 5, 5, { w: 0.06 }); doorF(c, B.L, 0.45, 0.1, 10, 5);
    dome(c, -0.7, -0.85, 0.36, 16, 18, { c: '#9fe0ea' }, { ribs: 8 });
    for (const [x, y] of [[-1.05, 0.25], [-0.65, 0.55]]) { const p = Wt(x, y); L(c, p[0], p[1], p[0], p[1] - 9, '#8a929a', 1.4); E(c, p[0] - 1, p[1] - 12, 7, 4.2, '#f4f6f8', '#8a929a', 0.6); E(c, p[0] - 1, p[1] - 12, 2.4, 1.4, '#c8d3de'); }
    // launch pad, gantry and the rocket
    diskG(c, 0.45, 0.45, 0.75, '#5a5e64', { ring: '#ffd35a', st: 'rgba(0,0,0,0.4)' });
    { const p = Wt(0.45, 0.45); E(c, p[0], p[1], 14, 7, '#2a2c30'); }
    const g0 = Wt(0.95, 0.05, 0), gw = 10;
    const lattice = () => { for (const dx of [0, gw]) L(c, g0[0] + dx, g0[1], g0[0] + dx, g0[1] - 74, '#c0392b', 1.8); for (let v = 0; v < 74; v += 6) { L(c, g0[0], g0[1] - v, g0[0] + gw, g0[1] - v - 6, '#c0392b', 0.7); L(c, g0[0], g0[1] - v - 6, g0[0] + gw, g0[1] - v - 6, '#c0392b', 0.8); } };
    lattice();
    { const r = 0.13, z0 = 4, h = 58, cy = cyl(c, 0.45, 0.45, r, z0, h, M.whiteP, { top: false, band: [h - 14, col, 2.4] }); cone(c, 0.45, 0.45, r, z0 + h, 16, { c: '#f4f6f8', t: 'flat' });
      const p = Wt(0.45, 0.45, z0); for (const s of [-1, 1]) P(c, [[p[0] + s * 4, p[1] - 4], [p[0] + s * 11, p[1] + 2], [p[0] + s * 11, p[1] - 3], [p[0] + s * 4, p[1] - 14]], col, shade(col, -0.5), 0.5); P(c, [[p[0] - 1.2, p[1] - 2], [p[0] + 1.2, p[1] - 2], [p[0] + 1.2, p[1] - 14], [p[0] - 1.2, p[1] - 14]], shade(col, -0.2));
      }
    for (const v of [22, 46]) { const a = [g0[0], g0[1] - v], b = Wt(0.45, 0.45, v); L(c, a[0], a[1], b[0] + 4, b[1], '#c0392b', 1.4); }
    flagP(c, 1.35, -0.6, 0, 30, col, { pole: '#e8e8e8' }); flagP(c, -1.2, 0.9, 0, 30, col, { pole: '#e8e8e8' });
  }
  // ================= SPIES' HOUSE (2x2) =================
  function spyh(c, e, col) {
    if (e <= 3) {
      ground(c, -0.95, -0.95, 0.95, 0.95, '#6a6658', 'cobble');
      shBox(-0.65, -0.55, 0.3, 0.35, 40); shBox(0.35, -0.8, 0.7, -0.45, 70); shFlush(c, 0.32);
      const T = bx(c, 0.35, -0.8, 0.7, -0.45, 0, 50, M.stoneD, false); win(c, T.L, 0.35, 40, 0.3, 6, 2, { lit: true }); win(c, T.R, 0.35, 40, 0.3, 6, 2, { lit: true }); win(c, T.L, 0.4, 22, 0.2, 5, 2);
      hip(c, 0.35, -0.8, 0.7, -0.45, 50, 16, RF.slateD, 0.06);
      const H = bx(c, -0.65, -0.55, 0.3, 0.35, 0, 22, M.timberD, false);
      win(c, H.L, 0.2, 13, 0.1, 5, 2); win(c, H.L, 0.7, 13, 0.1, 5, 2, { lit: true }); win(c, H.R, 0.3, 13, 0.14, 5, 2); win(c, H.L, 0.15, 3, 0.1, 5, 2);
      doorF(c, H.L, 0.45, 0.14, 9, 2, { col: '#2a1e18' });
      gable(c, -0.65, -0.55, 0.3, 0.35, 22, 18, RF.slateD, M.timberD, 'x', 0.08);
      { const p = H.L.f(0.62, 8); L(c, p[0], p[1], p[0] + 4, p[1] + 2, '#2a2a2a', 0.8); C(c, p[0] + 4, p[1] + 4, 1.6, '#ffcf6a'); C(c, p[0] + 4, p[1] + 4, 4, 'rgba(255,200,100,0.25)'); }
      crate(c, 0.5, 0.45, 0.09, '#6a5038'); barrel(c, 0.7, 0.3, '#4a3424'); sack(c, -0.5, 0.65, '#8a7a60');
      flagP(c, 0.85, 0.75, 0, 18, col, { w: 9, fh: 5 });
      return;
    }
    ground(c, -0.95, -0.95, 0.95, 0.95, '#6a6e74', 'conc');
    shBox(-0.65, -0.6, 0.4, 0.35, 34); shFlush(c, 0.32);
    const H = bx(c, -0.65, -0.6, 0.4, 0.35, 0, 26, M.futD, '#2a3038');
    for (const F of [H.L, H.R]) for (const v of [5, 15]) fq(c, F, 0.05, v, 0.9, 5, e === 5 ? '#1f6a7a' : '#1e2a36', 'rgba(255,255,255,0.15)', 0.5);
    fq(c, H.L, 0.6, 15, 0.12, 5, '#ffd36a');
    doorF(c, H.R, 0.4, 0.18, 4, 4, { col: '#141a20' });
    { const p = Wt(-0.4, -0.35, 26); L(c, p[0], p[1], p[0], p[1] - 28, '#9aa0a8', 1.4); for (let v = 6; v < 28; v += 6) L(c, p[0] - 2, p[1] - v, p[0] + 2, p[1] - v, '#9aa0a8', 0.6); C(c, p[0], p[1] - 29, 1.8, '#ff3b30'); }
    { const p = Wt(0.15, 0.1, 26); L(c, p[0], p[1], p[0], p[1] - 5, '#8a929a', 1); E(c, p[0] - 1, p[1] - 8, 5.5, 3.4, '#d8dde2', '#8a929a', 0.6); }
    if (e === 5) fq(c, H.L, 0, 24, 1, 1.4, '#39c6de');
    flagP(c, 0.75, 0.65, 0, 20, col, { pole: '#9aa0a8', w: 9, fh: 5 });
  }
  // ================= WONDER (3x3) =================
  function wonder(c, e, col) {
    if (e <= 1) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#cdb88a', 'flag');
      const st = e === 0 ? { c: '#c8b48a', t: 'stone' } : M.sand;
      shBox(-1.3, -1.3, 1.3, 1.3, 60); shFlush(c, 0.3);
      let z = 0; const tiers = [[1.3, 13], [1.02, 13], [0.74, 13], [0.48, 12]];
      for (const [r, h] of tiers) { const F = bx(c, -r, -r, r, r, z, h, st, shade(st.c, 0.12)); fq(c, F.L, 0, h - 2, 1, 2, shade(col, -0.1)); fq(c, F.R, 0, h - 2, 1, 2, shade(col, -0.3)); z += h; }
      for (let i = 0; i < 9; i++) { const t = i / 9; bx(c, -0.16, 1.3 - (1.3 - 0.48) * t - 0.1, 0.16, 1.3 - (1.3 - 0.48) * t, 0, (i + 1) * 51 / 9, st, shade(st.c, 0.2)); }
      const S = bx(c, -0.28, -0.28, 0.28, 0.28, z, 12, M.lime, '#e8dcbc'); doorF(c, S.L, 0.38, 0.24, 9, 1, { open: 1 });
      hip(c, -0.28, -0.28, 0.28, 0.28, z + 12, 12, { c: '#e0b040', t: 'seam' }, 0.04);
      obelisk(c, 1.15, -1.15, 0, 30, '#e6d8b4'); obelisk(c, -1.15, 1.15, 0, 30, '#e6d8b4');
      brazier(c, -0.3, 1.35, 0); brazier(c, 0.3, 1.35, 0);
      flagP(c, 0, 0, z + 24, 12, col);
      return;
    }
    if (e === 2) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#9a9284', 'flag');
      shBox(-0.55, -1.3, 0.35, 0.3, 60); shBox(-0.8, 0.3, 0.6, 0.75, 96); shFlush(c, 0.3);
      const N = bx(c, -0.55, -1.3, 0.35, 0.3, 0, 32, M.ashlar, false);
      for (let i = 0; i < 4; i++) { win(c, N.R, 0.1 + i * 0.22, 6, 0.08, 18, 2, { arch: 1, g0: '#5a6a90', g1: '#2a2440', noMun: 1 }); }
      gable(c, -0.55, -1.3, 0.35, 0.3, 32, 24, RF.slate, M.ashlar, 'y', 0.05);
      for (let i = 0; i < 4; i++) { const y = -1.15 + i * 0.4; bx(c, 0.35, y, 0.55, y + 0.1, 0, 24, M.ashlar); LN(c, Wt(0.55, y + 0.05, 24), Wt(0.35, y + 0.05, 38), '#a8a090', 2); }
      for (const x0 of [-0.8, 0.2]) { const T = bx(c, x0, 0.3, x0 + 0.4, 0.75, 0, 62, M.ashlar, false); for (const v of [20, 38]) { win(c, T.L, 0.32, v, 0.36, 12, 2, { arch: 1, g0: '#2a2018', g1: '#000', noMun: 1 }); win(c, T.R, 0.32, v, 0.36, 12, 2, { arch: 1, g0: '#2a2018', g1: '#000', noMun: 1 }); } merlons(c, x0, 0.3, x0 + 0.4, 0.75, 62, M.ashlar, { h: 2.6, st: 0.13, w: 0.05 }); hip(c, x0 + 0.04, 0.34, x0 + 0.36, 0.71, 62, 30, RF.slate, 0); }
      const Fc = bx(c, -0.4, 0.32, 0.2, 0.6, 0, 42, M.ashlar, false);
      doorF(c, Fc.L, 0.3, 0.4, 20, 2, { arch: 1, col: '#3a2412' }); { const p = Fc.L.f(0.5, 30); C(c, p[0], p[1], 6, '#3a3858', '#e0d8c8', 1.2); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; L(c, p[0], p[1], p[0] + Math.cos(a) * 5, p[1] + Math.sin(a) * 6, '#e0d8c8', 0.6); } }
      gable(c, -0.4, 0.32, 0.2, 0.6, 42, 12, RF.slate, M.ashlar, 'y', 0.02);
      banner(c, Fc.L, 0.06, 18, 0.12, 16, col); banner(c, Fc.L, 0.82, 18, 0.12, 16, col);
      flagP(c, 1.1, 1.1, 0, 30, col); flagP(c, -1.2, 1.2, 0, 30, col);
      return;
    }
    if (e === 3) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#d4ccb6', 'flag');
      shBox(-1.05, -1.05, 0.85, 0.85, 80); shFlush(c, 0.28);
      for (const [x, y] of [[-1.15, -1.15]]) { cyl(c, x, y, 0.14, 0, 62, M.whiteP, { top: false }); dome(c, x, y, 0.16, 62, 9, RF.copper, { ribs: false }); }
      const B = bx(c, -1.05, -1.05, 0.85, 0.85, 0, 28, M.whiteP, false);
      for (const F of [B.L, B.R]) { winRow(c, F, 6, 5, 12, 3, { w: 0.05, arch: 1, skip: F === B.L ? [2, 3] : [] }); fq(c, F, 0, 26, 1, 2, '#f8f6f0'); }
      P(c, [Wt(-1.05, -1.05, 28), Wt(0.85, -1.05, 28), Wt(0.85, 0.85, 28), Wt(-1.05, 0.85, 28)], '#d8d2c4', OUTL_, 0.5);
      const D = cyl(c, -0.1, -0.1, 0.56, 28, 14, M.whiteP, { top: false }); for (let i = 0; i < 6; i++) cylWin(c, D, 0.4 + i * 0.47, 0.07, 3, 8, 3);
      dome(c, -0.1, -0.1, 0.62, 42, 36, RF.copper, { ribs: 10 });
      { cyl(c, -0.1, -0.1, 0.09, 78, 8, M.whiteP, { top: false }); dome(c, -0.1, -0.1, 0.1, 86, 5, RF.copper, { ribs: false }); }
      stepsF(c, -0.55, 0.85, 0.35, 1.25, 5, 3, M.ashlar, 'y');
      doorF(c, B.L, 0.44, 0.12, 14, 3, { arch: 1 });
      for (let i = 0; i < 5; i++) col_(c, -0.5 + i * 0.2, 1.1, 5, 20, 0.04, '#f6f2e8');
      bx(c, -0.58, 0.85, 0.38, 1.2, 25, 3.5, M.whiteP); gable(c, -0.58, 0.85, 0.38, 1.2, 28.5, 10, RF.slate, M.whiteP, 'y', 0.03, { gw: F => { const p = F.f(0.5, 3.5); C(c, p[0], p[1], 2.2, shade(col, -0.1)); } });
      for (const [x, y] of [[1.15, -1.15], [-1.15, 1.15], [1.15, 1.15]].slice(0, 2)) { cyl(c, x, y, 0.14, 0, 62, M.whiteP, { top: false }); dome(c, x, y, 0.16, 62, 9, RF.copper, { ribs: false }); }
      flagP(c, -0.1, -0.1, 91, 10, col);
      return;
    }
    if (e === 4) {
      ground(c, -1.45, -1.45, 1.45, 1.45, '#a9aaa6', 'flag');
      shBox(-0.6, -0.6, 0.6, 0.6, 100); shFlush(c, 0.28);
      bx(c, -1.25, -1.25, 1.25, 1.25, 0, 6, M.ashlar, '#d8d2c4');
      const iron = '#6a4a38', A = (x, y, z) => Wt(x, y, z);
      const leg = (x, y) => { const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8, k = Math.pow(1 - t, 1.6); pts.push([x * (0.18 + 0.82 * k), y * (0.18 + 0.82 * k), 6 + t * 46]); } c.beginPath(); pts.forEach((p, i) => { const q = A(p[0], p[1], p[2]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.strokeStyle = iron; c.lineWidth = 5; c.stroke(); c.strokeStyle = 'rgba(255,220,190,0.25)'; c.lineWidth = 1; c.stroke(); for (let i = 0; i < 8; i++) { const a = A(pts[i][0], pts[i][1], pts[i][2]), b = A(pts[i + 1][0], pts[i + 1][1], pts[i + 1][2]); L(c, a[0] - 2, a[1], b[0] + 2, b[1], 'rgba(30,15,8,0.6)', 0.6); } };
      const arch = (x0, y0, x1, y1) => { c.beginPath(); for (let i = 0; i <= 12; i++) { const t = i / 12, q = A(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 6 + Math.sin(Math.PI * t) * 18); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.strokeStyle = iron; c.lineWidth = 2.2; c.stroke(); };
      const d = 0.95; leg(-d, -d); arch(-d * 0.8, -d, d * 0.8, -d); arch(-d, -d * 0.8, -d, d * 0.8); leg(d, -d); leg(-d, d);
      bx(c, -0.42, -0.42, 0.42, 0.42, 30, 4, { c: iron, t: 'metal' }, '#5a3a2a');
      { const pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([0.22 * (1 - t) + 0.05 * t, 52 + t * 46]); } for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { c.beginPath(); pts.forEach((p, i) => { const q = A(sx * p[0], sy * p[0], p[1]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.strokeStyle = iron; c.lineWidth = 2.4; c.stroke(); } for (let v = 56; v < 96; v += 6) { const r = 0.22 - (v - 52) / 46 * 0.17; P(c, [A(-r, -r, v), A(r, -r, v), A(r, r, v), A(-r, r, v)], null, 'rgba(90,60,45,0.8)', 0.6); LN(c, A(-r, r, v), A(r, r, v + 6), 'rgba(90,60,45,0.7)', 0.5); } }
      bx(c, -0.24, -0.24, 0.24, 0.24, 52, 3, { c: iron, t: 'metal' }, '#5a3a2a');
      leg(d, d); arch(-d * 0.8, d, d * 0.8, d); arch(d, -d * 0.8, d, d * 0.8);
      { const p = A(0, 0, 98); L(c, p[0], p[1], p[0], p[1] - 12, '#4a3a30', 1.4); }
      flagP(c, 1.15, 1.15, 6, 26, col, { pole: '#e8e8e8' }); flagP(c, -1.15, 1.15, 6, 26, col, { pole: '#e8e8e8' });
      return;
    }
    ground(c, -1.45, -1.45, 1.45, 1.45, '#c6ced8', 'fut');
    diskG(c, 0, 0, 1.35, '#e4eaf0', { ring: 'rgba(60,210,235,0.9)' });
    shCyl(0, 0, 0.6, 100); shFlush(c, 0.25);
    cyl(c, 0, 0, 0.95, 0, 6, M.fut, { top: '#eef3f8', bands: [] });
    const ring = (z, r, front) => { const p = Wt(0, 0, z); c.beginPath(); c.ellipse(p[0], p[1], RXp(r), RYp(r), 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); c.strokeStyle = 'rgba(60,210,235,0.9)'; c.lineWidth = 2.6; c.stroke(); c.strokeStyle = 'rgba(220,255,255,0.7)'; c.lineWidth = 0.8; c.stroke(); };
    ring(30, 0.85, 0); ring(62, 0.6, 0); ring(86, 0.4, 0);
    cyl(c, 0, 0, 0.55, 6, 26, M.fut, { top: false, bands: [0.5] }); cyl(c, 0, 0, 0.4, 32, 26, M.fut, { top: false, bands: [0.5] }); cyl(c, 0, 0, 0.26, 58, 22, M.glass, { top: false }); cyl(c, 0, 0, 0.15, 80, 14, M.fut, { top: false, band: [6, col, 2] });
    ring(30, 0.85, 1); ring(62, 0.6, 1); ring(86, 0.4, 1);
    { const p = Wt(0, 0, 96); C(c, p[0], p[1] - 3, 3.4, '#c8fbff'); C(c, p[0], p[1] - 3, 7, 'rgba(120,240,255,0.3)'); }
    flagP(c, 1.2, 0.6, 0, 26, col, { pole: '#e8e8e8' }); flagP(c, 0.6, 1.2, 0, 26, col, { pole: '#e8e8e8' });
  }
  // ================= WALL PIECE / GATE (1x1, joins its neighbours) =================
  // A wall piece is a thin wall, taller than a person, reaching out to the joined neighbours (mask 1 +x, 2 -x, 4 +y, 8 -y):
  // a palisade of pointed logs, mud brick, stone with merlons on both sides, a lighter wall on a sloped foot,
  // concrete with barbed wire, white panels with a glowing band. Heights in px (a person is about 41).
  const WH2 = [54, 50, 52, 54, 56, 58], WT2 = [0.3, 0.42, 0.48, 0.5, 0.34, 0.3];
  const WALLM = [M.log, M.adobe, { c: '#a39a88', t: 'ashlar' }, { c: '#b4ab98', t: 'ashlar' }, M.conc, M.fut];
  const jit = a => Math.sin(a * 91.7 + 3.1) * 0.5 + 0.5;
  const STOPS = [-0.375, -0.125, 0.125, 0.375]; // merlons every quarter tile, lined up from piece to piece
  const plain = col => ({ c: col, t: 'plain' });
  function logs2d(c, pts) { // upright pointed logs [x, y, height, base], drawn back to front
    pts.sort((p, q) => p[0] + p[1] - q[0] - q[1]);
    for (const [x, y, hh, z0] of pts) {
      const p = W(x, y, z0 || 0), top = p[1] - hh, r = 2.4;
      const g = c.createLinearGradient(p[0] - r, 0, p[0] + r, 0); g.addColorStop(0, '#9a7048'); g.addColorStop(0.45, '#7a5232'); g.addColorStop(1, '#4a3019');
      c.beginPath(); c.moveTo(p[0] - r, p[1] + 1); c.lineTo(p[0] - r, top); c.lineTo(p[0], top - 5); c.lineTo(p[0] + r, top); c.lineTo(p[0] + r, p[1] + 1); c.closePath();
      c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(40,24,10,0.6)'; c.lineWidth = 0.5; c.stroke();
      P(c, [[p[0] - r, top], [p[0], top - 5], [p[0] + r * 0.15, top + 0.5]], '#c39a68');
      L(c, p[0] - r * 0.4, top + 3, p[0] - r * 0.4, p[1] - 2, 'rgba(255,230,190,0.18)', 0.6);
    }
  }
  function rubble2d(c, pts, m) { for (const [x, y, s] of pts) bx(c, x - s, y - s * 0.8, x + s, y + s * 0.8, 0, s * 26, m); }
  // one straight part of a piece: rectangle x0..x1, y0..y1 around the wall's centre line
  function wallSeg2d(c, e, s, dmg, si) {
    const [x0, y0, x1, y1] = s, T = WT2[e], m = WALLM[e], ax = x1 - x0 >= y1 - y0, H = Math.round(WH2[e] * (dmg && si % 2 ? 0.84 : 1));
    const a0 = ax ? x0 : y0, a1 = ax ? x1 : y1, at = (a, w) => ax ? [a, w] : [w, a];
    const wide = d => ax ? [x0, y0 - d, x1, y1 + d] : [x0 - d, y0, x1 + d, y1];
    const box = (r, z0, h, mm, top) => bx(c, r[0], r[1], r[2], r[3], z0, h, mm, top);
    const stops = STOPS.filter(a => a > a0 + 0.04 && a < a1 - 0.04).filter((a, i) => !dmg || i % 2 === 0);
    const merl = (a, w, ha, hw, z, h, mm) => { const [x, y] = at(a, w), dx = ax ? ha : hw, dy = ax ? hw : ha; bx(c, x - dx, y - dy, x + dx, y + dy, z, h, mm); };
    if (e === 0) {
      box(wide(0.07), 0, 3, plain('#6e5a3a'));
      const pts = []; for (let k = 0; k < 8; k++) { const a = -0.4375 + k * 0.125; if (a < a0 - 0.01 || a > a1 + 0.01) continue; const [x, y] = at(a, 0); pts.push([x, y, dmg && k % 3 === 1 ? 30 : H - 4 + jit(a * (ax ? 1 : 1.7)) * 6, 2]); }
      logs2d(c, pts); return;
    }
    if (e === 1) {
      box(wide(0.025), 0, 5, { c: '#a88a5e', t: 'adobe' });
      const F = box(s, 5, H - 5, m); fl(c, F.L, 0, H - 6, 1, H - 6, 'rgba(255,240,210,0.25)', 0.8);
      for (const a of stops) { merl(a, 0, 0.065, T * 0.28, H, 6, m); merl(a, 0, 0.032, T * 0.14, H + 6, 3, m); }
      return;
    }
    if (e === 2 || e === 3) {
      if (e === 2) box(wide(0.04), 0, 7, { c: '#8a8478', t: 'stone' }); else box(wide(0.08), 0, 14, { c: '#a69d8a', t: 'stone' });
      const z0 = e === 2 ? 7 : 14, F = box(s, z0, H - z0, m);
      fl(c, F.L, 0, H - z0 - 8, 1, H - z0 - 8, 'rgba(255,255,255,0.22)', 0.9); fl(c, F.R, 0, H - z0 - 8, 1, H - z0 - 8, 'rgba(255,255,255,0.14)', 0.9);
      if (dmg) { const p = F.L.f(0.55, H - z0); LN(c, p, F.L.f(0.62, H - z0 - 10), 'rgba(30,20,10,0.6)', 0.8); LN(c, F.L.f(0.62, H - z0 - 10), F.L.f(0.5, H - z0 - 22), 'rgba(30,20,10,0.6)', 0.8); }
      for (const sw of [-1, 1]) { // back row, then the front row
        const w = sw * (T / 2 - 0.055);
        if (e === 3) { const [px, py] = at((a0 + a1) / 2, w), la = (a1 - a0) / 2; bx(c, ax ? px - la : px - 0.05, ax ? py - 0.05 : py - la, ax ? px + la : px + 0.05, ax ? py + 0.05 : py + la, H, 4, m); }
        for (const a of stops) merl(a, w, e === 2 ? 0.075 : 0.09, 0.055, e === 2 ? H : H + 4, e === 2 ? 9 : 5, m);
      }
      return;
    }
    if (e === 4) {
      box(wide(0.03), 0, 4, M.concD);
      const F = box(s, 4, H - 4, m); box(wide(0.025), H, 2, plain('#c4c3bc'));
      for (const a of STOPS) if (a > a0 && a < a1) { const [x, y] = at(a, 0), p = W(x, y, H + 2); L(c, p[0], p[1], p[0], p[1] - 11, '#4a4e54', 1); }
      for (const z of [H + 5, H + 8.5, H + 12]) { const p = W(...at(a0, 0), z), q = W(...at(a1, 0), z); L(c, p[0], p[1], q[0], q[1], 'rgba(70,74,80,0.9)', 0.6); for (let t = 0.1; t < 1; t += 0.2) { const r = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; L(c, r[0] - 0.9, r[1] - 0.9, r[0] + 0.9, r[1] + 0.9, 'rgba(70,74,80,0.9)', 0.5); } }
      if (dmg) fl(c, F.L, 0.4, H - 6, 0.48, 10, 'rgba(40,40,40,0.5)', 0.8);
      return;
    }
    const F = box(s, 0, H, m); box(wide(0.015), H, 2.5, plain('#c8d2dc'));
    { const p = W(...at(a0, 0), H + 2.6), q = W(...at(a1, 0), H + 2.6); L(c, p[0], p[1], q[0], q[1], 'rgba(120,240,255,0.95)', 1.1); }
    if (dmg) fl(c, F.L, 0.3, H - 4, 0.42, 14, 'rgba(40,60,70,0.5)', 0.8);
  }
  // the stronger post at an end, a corner or a crossing
  function wallPost2d(c, e, dmg) {
    const T = WT2[e], H = WH2[e], m = WALLM[e];
    if (e === 0) { cyl(c, 0, 0, 0.1, 0, H + 8, M.log); cone(c, 0, 0, 0.12, H + 8, 7, { c: '#a07a48', t: 'plank' }); return; }
    if (e === 1) { const a = T / 2 + 0.06; bx(c, -a, -a, a, a, 0, H + 8, m); if (!dmg) merlons(c, -a, -a, a, a, H + 8, m, { w: 0.08, st: 0.3, h: 5 }); return; }
    if (e === 2) { const a = T / 2 + 0.08; bx(c, -a, -a, a, a, 0, H + 8, { c: '#948b79', t: 'ashlar' }); bx(c, -a - 0.03, -a - 0.03, a + 0.03, a + 0.03, H + 8, 3, { c: '#a39a88', t: 'plain' }); if (!dmg) merlons(c, -a - 0.03, -a - 0.03, a + 0.03, a + 0.03, H + 11, m, { w: 0.09, st: 0.3, h: 7 }); return; }
    if (e === 3) { const r = T / 2 + 0.09; cyl(c, 0, 0, r, 0, H + 8, m); cone(c, 0, 0, r + 0.03, H + 8, 9, { c: '#6f7c8a', t: 'plain' }); return; }
    if (e === 4) { const a = T / 2 + 0.05; bx(c, -a, -a, a, a, 0, H + 7, m); const p = W(0, 0, H + 7); L(c, p[0], p[1], p[0], p[1] - 7, '#3a3a3a', 1); C(c, p[0], p[1] - 8, 1.8, '#fff2b0', 'rgba(0,0,0,0.4)', 0.4); return; }
    const a = T / 2 + 0.05; bx(c, -a, -a, a, a, 0, H + 12, m); bx(c, -0.05, -0.05, 0.05, 0.05, H + 12, 5, plain('#57e8ff'));
  }
  function wall2(c, e, mask, dmg) {
    K.seed(777 + e * 31 + mask * 7 + dmg);
    const T = WT2[e], t = T / 2, segs = [];
    if (mask === 3) segs.push([-0.5, -t, 0.5, t]);
    else if (mask === 12) segs.push([-t, -0.5, t, 0.5]);
    else { // back to front: the north arm, the west arm, the post, the east arm, the south arm
      if (mask & 8) segs.push([-t, -0.5, t, -t]);
      if (mask & 2) segs.push([-0.5, -t, -t, t]);
      segs.push(null);
      if (mask & 1) segs.push([t, -t, 0.5, t]);
      if (mask & 4) segs.push([-t, t, t, 0.5]);
    }
    for (const s of segs) if (s) shBox(s[0], s[1], s[2], s[3], WH2[e]); else shBox(-t - 0.06, -t - 0.06, t + 0.06, t + 0.06, WH2[e] + 8);
    shFlush(c, 0.24);
    let si = 0; for (const s of segs) { if (s) wallSeg2d(c, e, s, dmg, si++); else wallPost2d(c, e, dmg); }
    if (dmg) rubble2d(c, [[0.2, t + 0.1, 0.05], [-0.15, t + 0.14, 0.035], [t + 0.12, -0.2, 0.04]], e === 0 ? M.log : e >= 4 ? M.concD : { c: '#8d877c', t: 'plain' });
  }
  // ---- gates: a gateway in the wall that a rider passes under, two leaves that swing open to the back, towers at the two ends ----
  // drawn in the piece's own frame: u along the wall, w across it (+w faces the viewer); the back layer (left jamb, first tower)
  // goes under the people walking through, the front layer (the arch, the right side, the second tower) over them
  const GT2 = { T: 0.6, Hs: 50, RZ: 15.7, Hg: 82, Ht: 104, hu: 0.365, hw: 0.1 }; // the leaves hang near the front and open flat against the gateway's sides
  const GM = [M.log, M.adobe, { c: '#a39a88', t: 'ashlar' }, { c: '#b4ab98', t: 'ashlar' }, M.conc, M.fut];
  const archE = e => e >= 1 && e <= 3;
  const holeTop = (e, u) => archE(e) ? GT2.Hs + GT2.RZ * Math.sqrt(Math.max(0, 1 - (u / 0.4) * (u / 0.4))) : 66;
  function gmap(c, ax) {
    return {
      p: (u, w, z) => ax ? W(u, w, z) : W(w, u, z),
      b: (u0, w0, u1, w1, z0, h, m, top) => ax ? bx(c, u0, w0, u1, w1, z0, h, m, top) : bx(c, w0, u0, w1, u1, z0, h, m, top),
      sh: (u0, w0, u1, w1, h) => ax ? shBox(u0, w0, u1, w1, h) : shBox(w0, u0, w1, u1, h),
      hip: (u0, w0, u1, w1, z, rh, m) => ax ? hip(c, u0, w0, u1, w1, z, rh, m) : hip(c, w0, u0, w1, u1, z, rh, m),
      mer: (u0, w0, u1, w1, z, m, o) => ax ? merlons(c, u0, w0, u1, w1, z, m, o) : merlons(c, w0, u0, w1, u1, z, m, o),
      cyl: (u, w, r, z0, h, m) => ax ? cyl(c, u, w, r, z0, h, m) : cyl(c, w, u, r, z0, h, m),
      cone: (u, w, r, z, h, m) => ax ? cone(c, u, w, r, z, h, m) : cone(c, w, u, r, z, h, m),
    };
  }
  const TOWR = ['#8a3a2a', '#4a5a6a'];
  function gateTowerLow(c, g, e, sg) { // the tower's lower part, up to the wall top
    if (e === 0) { g.cyl(sg * 0.56, 0, 0.15, 0, GT2.Hg - 8, M.log); return; }
    const m = GM[e]; sg < 0 ? g.b(-0.62, -0.4, -0.4, 0.4, 0, GT2.Hg, m) : g.b(0.4, -0.4, 0.62, 0.4, 0, GT2.Hg, m);
  }
  function gateTowerTop(c, g, e, sg, col) { // above the wall: the turret with its roof and the owner's banner
    const Hg = GT2.Hg, Ht = GT2.Ht;
    if (e === 0) { g.cyl(sg * 0.56, 0, 0.15, Hg - 8, Ht - Hg - 2, M.log); g.cone(sg * 0.56, 0, 0.2, Ht - 10, 18, { c: '#b08a52', t: 'plank' }); const p = g.p(sg * 0.56, 0, Ht + 8); L(c, p[0], p[1], p[0], p[1] - 10, '#3a2a1a', 1); P(c, [[p[0], p[1] - 10], [p[0] + 7, p[1] - 8.5], [p[0], p[1] - 6]], col); return; }
    const u0 = sg < 0 ? -0.63 : 0.29, u1 = sg < 0 ? -0.29 : 0.63, m = GM[e];
    const F = g.b(u0, -0.42, u1, 0.42, Hg - 1, Ht - Hg + 1, m);
    // the owner's colour: a band round the turret and a banner on its front
    const band = (u, z) => g.p(u, 0.4205, z), uc = (u0 + u1) / 2;
    P(c, [band(u0, Hg + 7), band(u1, Hg + 7), band(u1, Hg + 10), band(u0, Hg + 10)], col);
    P(c, [band(uc - 0.07, Ht - 4), band(uc + 0.07, Ht - 4), band(uc + 0.07, Ht - 16), band(uc, Ht - 19), band(uc - 0.07, Ht - 16)], col, 'rgba(0,0,0,0.35)', 0.5);
    if (e <= 3) P(c, [band(uc - 0.02, Hg + 13), band(uc + 0.02, Hg + 13), band(uc + 0.02, Hg + 1.5), band(uc - 0.02, Hg + 1.5)], '#1e1610');
    if (e === 1) g.mer(u0, -0.42, u1, 0.42, Ht, m, { w: 0.08, st: 0.17, h: 5 });
    else if (e === 2 || e === 3) g.hip(u0 - 0.02, -0.44, u1 + 0.02, 0.44, Ht, e === 2 ? 22 : 18, { c: TOWR[e - 2], t: e === 2 ? 'tile' : 'slate' });
    else if (e === 4) { g.b(u0 - 0.02, -0.44, u1 + 0.02, 0.44, Ht, 3, plain('#c4c3bc')); const p = g.p(uc, 0.3, Ht + 3); L(c, p[0], p[1], p[0], p[1] - 8, '#3a3a3a', 1.1); E(c, p[0] + 1.5, p[1] - 9, 3, 2, '#fff2b0', 'rgba(0,0,0,0.5)', 0.5); }
    else { g.b(u0, -0.42, u1, 0.42, Ht, 3, plain('#c8d2dc')); g.b(uc - 0.06, -0.06, uc + 0.06, 0.06, Ht + 3, 6, plain('#57e8ff')); }
  }
  function gateA(c, e, ax, endA, endB, dmg) {
    K.seed(919 + e * 13);
    const g = gmap(c, ax), t = GT2.T / 2, m = GM[e];
    g.sh(-0.5, -t, 0.5, t, GT2.Hg); if (endA) g.sh(-0.62, -0.4, -0.4, 0.4, GT2.Ht); if (endB) g.sh(0.4, -0.4, 0.62, 0.4, GT2.Ht); shFlush(c, 0.24);
    // the floor of the gateway
    P(c, [g.p(-0.4, -t, 0), g.p(0.4, -t, 0), g.p(0.4, t, 0), g.p(-0.4, t, 0)], e === 0 ? 'rgba(110,84,52,0.55)' : e >= 4 ? 'rgba(120,124,128,0.6)' : 'rgba(150,140,120,0.6)');
    if (endA) gateTowerLow(c, g, e, -1);
    if (e === 0) { g.cyl(-0.44, 0, 0.06, 0, 70, M.log); return; }
    g.b(-0.5, -t, -0.4, t, 0, archE(e) ? GT2.Hs : 66, m, false); // the left jamb, seen through the gateway
  }
  function gateB(c, e, col, ax, endA, endB, dmg) {
    K.seed(929 + e * 13);
    const g = gmap(c, ax), t = GT2.T / 2, m = GM[e], Hg = GT2.Hg;
    if (e === 0) {
      // a lintel log over the opening with pointed logs on it, the right post, and wooden towers
      g.b(-0.5, -0.09, 0.5, 0.09, 64, 6, { c: '#6e4a2c', t: 'plank' });
      const pts = []; for (let k = 0; k < 8; k++) { const u = -0.4375 + k * 0.125; if (dmg && k % 3 === 1) continue; pts.push(ax ? [u, 0, 12 + jit(u) * 5, 70] : [0, u, 12 + jit(u) * 5, 70]); } logs2d(c, pts);
      g.cyl(0.44, 0, 0.06, 0, 70, M.log);
      if (endA) gateTowerTop(c, g, e, -1, col);
      if (endB) { gateTowerLow(c, g, e, 1); gateTowerTop(c, g, e, 1, col); }
      return;
    }
    const ua = endA ? -0.4 : -0.5;
    const F = g.b(ua, -t, 0.5, t, 0, Hg, m);
    // cut the gateway out of the front face
    const hole = []; hole.push(g.p(-0.4, t + 0.002, -2)); for (let i = 0; i <= 14; i++) { const u = -0.4 + 0.8 * i / 14; hole.push(g.p(u, t + 0.002, holeTop(e, u))); } hole.push(g.p(0.4, t + 0.002, -2));
    c.save(); c.globalCompositeOperation = 'destination-out'; P(c, hole, '#000'); c.restore();
    const fp = (u, z) => g.p(u, t + 0.004, z);
    if (archE(e)) { // a ring of lighter voussoirs round the arch and a keystone
      const ring = []; for (let i = 0; i <= 14; i++) { const a = Math.PI * i / 14, u = -Math.cos(a) * 0.47; ring.push(fp(u, GT2.Hs + Math.sin(a) * GT2.RZ * 1.18)); }
      for (let i = 14; i >= 0; i--) { const u = -0.4 + 0.8 * i / 14; ring.push(fp(u, holeTop(e, u))); }
      P(c, ring, shade(m.c, 0.12), 'rgba(40,30,20,0.4)', 0.5);
      for (let i = 1; i < 9; i++) { const a = Math.PI * i / 9; LN(c, fp(-Math.cos(a) * 0.4, GT2.Hs + Math.sin(a) * GT2.RZ), fp(-Math.cos(a) * 0.47, GT2.Hs + Math.sin(a) * GT2.RZ * 1.18), 'rgba(40,30,20,0.4)', 0.5); }
      P(c, [fp(-0.035, GT2.Hs + GT2.RZ - 1), fp(0.035, GT2.Hs + GT2.RZ - 1), fp(0.045, GT2.Hs + GT2.RZ * 1.25), fp(-0.045, GT2.Hs + GT2.RZ * 1.25)], shade(m.c, 0.2), 'rgba(40,30,20,0.5)', 0.5);
    } else if (e === 4) { // a steel lintel with warning stripes
      for (let i = 0; i < 8; i++) { const u = -0.4 + i * 0.1; P(c, [fp(u, 67), fp(u + 0.05, 67), fp(u + 0.1, 73), fp(u + 0.05, 73)], i % 2 ? '#2a2a2a' : '#e8c040'); }
    } else { // a glowing frame round the opening
      const fr = [fp(-0.4, 0), fp(-0.4, 66), fp(0.4, 66), fp(0.4, 0)]; c.beginPath(); c.moveTo(fr[0][0], fr[0][1]); for (const q of fr) c.lineTo(q[0], q[1]); c.strokeStyle = 'rgba(90,230,250,0.95)'; c.lineWidth = 1.4; c.stroke();
    }
    // the owner's colour across the front, below the top
    P(c, [fp(ua, Hg - 9), fp(0.5, Hg - 9), fp(0.5, Hg - 6), fp(ua, Hg - 6)], col);
    if (dmg) { LN(c, fp(0.2, Hg), fp(0.26, Hg - 9), 'rgba(30,20,10,0.6)', 0.8); LN(c, fp(0.26, Hg - 9), fp(0.18, Hg - 14), 'rgba(30,20,10,0.6)', 0.8); }
    // merlons along the top, the back row first
    const st = STOPS.filter((u, i) => !dmg || i % 2 === 0);
    if (e === 1) for (const u of st) { g.b(u - 0.065, -0.09, u + 0.065, 0.09, Hg, 6, m); g.b(u - 0.032, -0.045, u + 0.032, 0.045, Hg + 6, 3, m); }
    else if (e === 2 || e === 3) for (const sw of [-1, 1]) for (const u of st) { const w = sw * (t - 0.055); g.b(u - 0.075, w - 0.055, u + 0.075, w + 0.055, Hg, 9, m); }
    else if (e === 4) g.b(ua, -t - 0.02, 0.5, t + 0.02, Hg, 2.5, plain('#c4c3bc'));
    else { g.b(ua, -t - 0.015, 0.5, t + 0.015, Hg, 2.5, plain('#c8d2dc')); const p = g.p(ua, 0, Hg + 2.6), q = g.p(0.5, 0, Hg + 2.6); L(c, p[0], p[1], q[0], q[1], 'rgba(120,240,255,0.95)', 1.1); }
    if (endA) gateTowerTop(c, g, e, -1, col);
    if (endB) { gateTowerLow(c, g, e, 1); gateTowerTop(c, g, e, 1, col); }
    if (dmg) rubble2d(c, ax ? [[0.45, t + 0.12, 0.04], [-0.47, t + 0.14, 0.035]] : [[t + 0.12, 0.45, 0.04], [t + 0.14, -0.47, 0.035]], e >= 4 ? M.concD : { c: '#8d877c', t: 'plain' });
  }
  // one leaf (sg 1 the left one, -1 the right one), k how far open; it turns on its hinge at the jamb towards the back
  const LEAFC = ['#7a5232', '#6e4626', '#6e4626', '#6a4424', '#6a737c', '#e8eef4'];
  function leaf2d(c, e, ax, sg, k) {
    const g = gmap(c, ax), a = k * k * (3 - 2 * k) * Math.PI / 2, hu = -sg * GT2.hu, hw = GT2.hw, Wd = GT2.hu;
    const du = sg * Math.cos(a), dw = -Math.sin(a), at = (s, z) => g.p(hu + du * s, hw + dw * s, z);
    const top = s => e === 0 ? 62 : holeTop(e, hu + sg * s) - 1.5;
    const n = 6, pts = []; for (let i = 0; i <= n; i++) pts.push(at(Wd * i / n, 0.5)); for (let i = n; i >= 0; i--) pts.push(at(Wd * i / n, top(Wd * i / n)));
    // the face we see turns with the leaf: lit while it faces the viewer's left, darker as it turns to the right
    let nu = sg * Math.sin(a), nw = Math.cos(a); let nx = ax ? nu : nw, ny = ax ? nw : nu; if (nx + ny < 0) { nx = -nx; ny = -ny; }
    const base = LEAFC[e], col = shade(base, 0.03 * ny - 0.24 * nx);
    P(c, pts, col, 'rgba(25,15,8,0.6)', 0.6);
    const dark = e >= 4 ? 'rgba(30,34,40,0.55)' : 'rgba(25,14,6,0.55)';
    if (e <= 3) { for (const f of [0.25, 0.5, 0.75]) LN(c, at(Wd * f, 1), at(Wd * f, top(Wd * f) - 1), 'rgba(30,16,6,0.4)', 0.5); }
    if (e === 0) { for (const z of [12, 48]) LN(c, at(0.02, z), at(Wd - 0.02, z), '#4e341c', 2); LN(c, at(0.03, 12), at(Wd - 0.03, 48), '#4e341c', 1.6); }
    else if (e <= 3) { for (const z of [10, 30, 46]) LN(c, at(0.01, z), at(Wd - 0.01, z), '#2e2a26', 1.4); const r = at(Wd - 0.05, 27); C(c, r[0], r[1], 1.6, null, '#2e2a26', 0.8); }
    else if (e === 4) { LN(c, at(0.02, 2), at(Wd - 0.02, 60), dark, 1); LN(c, at(0.02, 60), at(Wd - 0.02, 2), dark, 1); for (const z of [2, 31, 60]) LN(c, at(0.01, z), at(Wd - 0.01, z), dark, 1.2); }
    else { P(c, [at(0.05, 8), at(Wd - 0.04, 8), at(Wd - 0.04, 56), at(0.05, 56)], 'rgba(90,220,240,0.55)', 'rgba(60,200,230,0.95)', 0.8); }
    LN(c, at(Wd, 0.5), at(Wd, top(Wd)), 'rgba(0,0,0,0.35)', 0.9); // the free edge
    LN(c, at(0, 0.5), at(0, top(0)), dark, 1.1); // the hinge side
  }
  // the bar across the shut leaves of a locked gate (a striped barrier in the modern ages)
  function bar2d(c, e, ax) {
    const g = gmap(c, ax), w = GT2.hw + 0.06, z0 = 25, z1 = 32, q = (u, z) => g.p(u, w, z);
    for (const u of [-0.3, -0.12, 0.12, 0.3]) P(c, [q(u - 0.025, z0 - 3), q(u + 0.025, z0 - 3), q(u + 0.025, z1 + 3), q(u - 0.025, z1 + 3)], '#25221f');
    P(c, [q(-0.44, z0), q(0.44, z0), q(0.44, z1), q(-0.44, z1)], e >= 4 ? '#f2f2ee' : '#5a3a1e', 'rgba(0,0,0,0.65)', 0.7);
    if (e >= 4) for (let i = 0; i < 8; i += 2) { const u = -0.44 + i * 0.11; P(c, [q(u, z0), q(u + 0.11, z0), q(u + 0.11, z1), q(u, z1)], '#d83a2a'); }
    else { LN(c, q(-0.44, z1 - 1), q(0.44, z1 - 1), 'rgba(255,230,190,0.25)', 0.7); for (const u of [-0.4, 0.4]) P(c, [q(u - 0.03, z0 - 0.5), q(u + 0.03, z0 - 0.5), q(u + 0.03, z1 + 0.5), q(u - 0.03, z1 + 0.5)], '#2e2a26'); }
    const lp = q(0, z0 - 3); c.fillStyle = '#d8b040'; c.fillRect(lp[0] - 2.2, lp[1] - 0.5, 4.4, 4.5); c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 0.5; c.strokeRect(lp[0] - 2.2, lp[1] - 0.5, 4.4, 4.5);
    c.beginPath(); c.arc(lp[0], lp[1] - 0.5, 1.6, Math.PI, 0); c.strokeStyle = '#8a8a8a'; c.lineWidth = 0.9; c.stroke();
  }
  function wall(c, e, col) { wall2(c, e, 3, 0); }
  function gate(c, e, col) { // one shut gate piece with both towers (icons, the placing ghost)
    gateA(c, e, true, true, true, 0);
    if (e === 0) { leaf2d(c, e, true, 1, 0); leaf2d(c, e, true, -1, 0); gateB(c, e, col, true, true, true, 0); return; }
    gateB(c, e, col, true, true, true, 0);
    const t = GT2.T / 2; c.save(); c.beginPath(); const q0 = W(-0.4, t, 0); c.moveTo(q0[0], q0[1]); for (let i = 0; i <= 14; i++) { const u = -0.4 + 0.8 * i / 14, q = W(u, t, holeTop(e, u)); c.lineTo(q[0], q[1]); } const q1 = W(0.4, t, 0); c.lineTo(q1[0], q1[1]); c.closePath(); c.clip();
    leaf2d(c, e, true, 1, 0); leaf2d(c, e, true, -1, 0); c.restore();
  }
  const DRAW = { tc, house, store, farm, market, bar, fac, tower, temple, univ, hosp, fort, dock, airport, spaceport, spyh, wonder, wall, gate };
  function draw(c, t, e, ci, s, lv) {
    const col = COLORS[ci].c, mn = (BT[t] && BT[t].ep) || 0;
    if (e < mn && t !== 'fort' && t !== 'spyh') e = mn;
    K.seed(1234 + e * 97 + t.length * 13);
    const f = DRAW[t];
    if (f) { f(c, e, col, s, lv); return; }
    // placeholder for types not yet redrawn
    const a = s / 2 * 0.9; shBox(-a, -a, a, a, 30); shFlush(c);
    const F = bx(c, -a, -a, a, a * 0.5, 0, 20, M.plaster); gable(c, -a, -a, a, a * 0.5, 20, 14, RF.tile, M.plaster, 'x');
    flagP(c, a, a, 0, 20, col);
  }
  return { draw, wall2, gateA, gateB, leaf2d, bar2d };
})();
function W(x, y, z) { return [(x - y) * HW, (x + y) * HH - (z || 0)]; }
function drawBuilding(c, t, e, ci, s, lv) { B2T.draw(c, t, e, ci, s, lv); }
// ==== 2D BUILDINGS END ====
// one farm field tile; stage 0 bare, 1 growing, 2 ripe
function plotSprite(stage, e) {
  return sprite('plot' + stage + Math.min(e, 4), HW * 2 + 6, HH * 2 + 14, HW + 3, HH + 10, c => {
    const a = HW * 0.95, b = HH * 0.95;
    const soil = c.createLinearGradient(-a, -b, a, b); soil.addColorStop(0, '#8a6238'); soil.addColorStop(1, '#5e4022');
    P(c, [[-a, 0], [0, b], [a, 0], [0, -b]], soil, '#4a3018', 0.8); grain(c, [[-a, 0], [0, b], [a, 0], [0, -b]], 0.5);
    const rows = 4;
    for (let i = 1; i <= rows; i++) {
      const u = (i - 0.5) / rows, p1 = [-a + a * u, -b * u], p2 = [a * u, b - b * u];
      L(c, p1[0], p1[1] + 1, p2[0], p2[1] + 1, 'rgba(40,25,10,0.5)', 1.3);
      const n = 5;
      for (let k = 1; k < n; k++) {
        const t = k / n, x = p1[0] + (p2[0] - p1[0]) * t, y = p1[1] + (p2[1] - p1[1]) * t, hh = [1.2, 3.6, 6][stage];
        if (stage === 0) { C(c, x, y, 0.7, '#6aa83a'); continue; }
        if (stage === 2 && e < 4) { L(c, x, y, x - 0.5, y - hh, '#b89a38', 1); E(c, x - 0.7, y - hh - 1.2, 1.1, 2.1, '#e8c64e'); L(c, x + 1.2, y, x + 1.6, y - hh * 0.9, '#b89a38', 0.9); E(c, x + 1.6, y - hh * 0.9 - 1, 0.9, 1.8, '#dcb844'); }
        else if (stage === 2) { E(c, x, y - 2, 2.2, 2, '#4f8f2c'); C(c, x + 0.8, y - 2.5, 1.1, '#d8452a'); }
        else { L(c, x - 1, y, x - 1.6, y - hh, '#4f8f2c', 1.1); L(c, x, y, x + 0.5, y - hh * 1.1, '#6aa83a', 1.1); L(c, x + 1, y, x + 1.7, y - hh * 0.8, '#4f8f2c', 1); }
      }
    }
  });
}
function flagSmall(c, x, y, col) { L(c, x, y, x, y - 10, '#3a2a1a', 1); P(c, [[x, y - 10], [x + 6, y - 8.5], [x, y - 7]], col); }
// walls and gates have sprites of their own: a wall piece by the neighbours it joins, a gate in a back and a front layer
function wallSprite(e, mask, dmg, cons) {
  return sprite('w' + e + '_' + mask + '_' + dmg + (cons ? 'c' : ''), 114, 128, 36, 94, c => { // tight bounds: drawing empty pixels costs as much as drawing full ones
    if (cons) { P(c, [[-HW * 0.9, 0], [0, HH * 0.9], [HW * 0.9, 0], [0, -HH * 0.9]], 'rgba(138,115,80,0.6)', '#5a4a30', 1); c.globalAlpha = 0.5; }
    B2T.wall2(c, e, mask, dmg);
    if (cons) { c.globalAlpha = 1; for (const [x, y] of [[-HW * 0.45, -HH * 0.45], [HW * 0.45, HH * 0.45], [HW * 0.45, -HH * 0.45]]) L(c, x, y, x, y - 34, '#a07a48', 1.5); L(c, -HW * 0.45, -HH * 0.45 - 20, HW * 0.45, HH * 0.45 - 20, '#a07a48', 1.1); }
  });
}
function gateSprite(part, e, ci, ax, ea, eb, dmg, cons) {
  const key = 'g' + part + e + '_' + (part === 2 ? ci : '') + (ax ? 'x' : 'y') + (ea ? 1 : 0) + (eb ? 1 : 0) + dmg + (cons ? 'c' : '');
  return sprite(key, part === 1 ? 140 : 74, part === 1 ? 150 : 172, 37, part === 1 ? 104 : 150, c => {
    if (cons && part === 1) P(c, [[-HW * 0.9, 0], [0, HH * 0.9], [HW * 0.9, 0], [0, -HH * 0.9]], 'rgba(138,115,80,0.6)', '#5a4a30', 1);
    if (cons) c.globalAlpha = 0.5;
    if (part === 1) B2T.gateA(c, e, ax, ea, eb, dmg); else B2T.gateB(c, e, COLORS[ci].c, ax, ea, eb, dmg);
    if (cons && part === 2) { c.globalAlpha = 1; for (const [x, y] of [[-HW * 0.5, -HH * 0.5], [HW * 0.5, HH * 0.5], [HW * 0.5, -HH * 0.5], [-HW * 0.5, HH * 0.5]]) L(c, x, y, x, y - 56, '#a07a48', 1.6); L(c, -HW * 0.5, HH * 0.5 - 30, HW * 0.5, HH * 0.5 - 30, '#a07a48', 1.2); L(c, -HW * 0.5, HH * 0.5 - 50, HW * 0.5, -HH * 0.5 - 20, '#8a6238', 1); }
    c.globalAlpha = 1;
  });
}
// the leaves are kept as small sprites in 13 steps of opening, the bar as one
function gateLeaf2d(c, e, ax, sg, k) { const q = Math.round(clamp(k, 0, 1) * 12), s = sprite('gl' + e + (ax ? 'x' : 'y') + sg + '_' + q, 54, 100, 27, 88, x => B2T.leaf2d(x, e, ax, sg, q / 12)); c.drawImage(s.c, -s.ax, -s.ay, s.w, s.h); }
function gateBar2d(c, e, ax) { const s = sprite('gb' + e + (ax ? 'x' : 'y'), 54, 52, 27, 48, x => B2T.bar2d(x, e, ax)); c.drawImage(s.c, -s.ax, -s.ay, s.w, s.h); }
function bldSprite(t, e, ci, constructing, lv) {
  if (t === 'wall') return wallSprite(e, 3, 0, constructing);
  if (t === 'gate') return sprite('bgate' + e + ci + (constructing ? 'c' : ''), 2 * HW + 112, 2 * HH + 160, HW + 32, 150, c => { if (constructing) c.globalAlpha = 0.5; drawBuilding(c, 'gate', e, ci, 1); c.globalAlpha = 1; });
  const s = BT[t].s, w = s * HW * 2 + 100, h = s * HH * 2 + 110, ax = s * HW + 20, ay = h - s * HH - 22;
  return sprite('b' + t + e + ci + (constructing ? 'c' : '') + (lv || ''), w, h, ax, ay, c => {
    if (!constructing) { drawBuilding(c, t, e, ci, s, lv); return; }
    const a = s * HW * 0.86, b = s * HH * 0.86;
    P(c, [[-a - 2, 0], [0, b + 2], [a + 2, 0], [0, -b - 2]], '#8a7350', '#5a4a30', 1);
    c.globalAlpha = 0.5; drawBuilding(c, t, e, ci, s); c.globalAlpha = 1;
    const hh = t === 'tower' ? 50 : 26;
    for (const [x, y] of [[-a, 0], [0, b], [a, 0]]) L(c, x, y, x, y - hh, '#a07a48', 1.6);
    L(c, -a, -hh * 0.5, 0, b - hh * 0.5, '#a07a48', 1.2); L(c, 0, b - hh * 0.5, a, -hh * 0.5, '#a07a48', 1.2);
    L(c, -a, 0, 0, b - hh, '#8a6238', 1); L(c, 0, b, a, -hh, '#8a6238', 1);
  });
}
// small icons for UI buttons
const ICONS = new Map();
// the bridge's icon: an arched span over water, wood early on, stone later, steel in the modern ages
function bridgeIcon(x, S, ep, ci) {
  const k = S / 96; x.save(); x.scale(k, k);
  const wg = x.createLinearGradient(0, 56, 0, 92); wg.addColorStop(0, '#4f8fbf'); wg.addColorStop(1, '#2d5f88'); x.fillStyle = wg; x.fillRect(4, 58, 88, 30);
  x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 1.2; for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(12 + i * 20, 70 + (i % 2) * 8); x.quadraticCurveTo(18 + i * 20, 67 + (i % 2) * 8, 24 + i * 20, 70 + (i % 2) * 8); x.stroke(); }
  x.fillStyle = '#6f8f4a'; x.fillRect(0, 50, 16, 40); x.fillRect(80, 50, 16, 40);
  const deck = ep >= 4 ? '#8c939a' : ep >= 2 ? '#b0a690' : '#9a7442', dark = ep >= 4 ? '#5a6168' : ep >= 2 ? '#7d7466' : '#6b4a2b';
  x.fillStyle = deck; x.beginPath(); x.moveTo(6, 50); x.lineTo(90, 50); x.lineTo(90, 58); x.quadraticCurveTo(48, 40, 6, 58); x.closePath(); x.fill();
  x.strokeStyle = dark; x.lineWidth = 2; x.beginPath(); x.moveTo(6, 50); x.lineTo(90, 50); x.stroke();
  x.beginPath(); x.moveTo(6, 58); x.quadraticCurveTo(48, 40, 90, 58); x.stroke();
  x.lineWidth = 1.5; for (let i = 0; i < 9; i++) { const px = 12 + i * 9; x.beginPath(); x.moveTo(px, 50); x.lineTo(px, 42); x.stroke(); }
  x.beginPath(); x.moveTo(8, 42); x.lineTo(88, 42); x.stroke();
  x.fillStyle = COLORS[ci] ? COLORS[ci].c : '#c33'; x.fillRect(46, 30, 2, 12); x.beginPath(); x.moveTo(48, 30); x.lineTo(58, 33); x.lineTo(48, 36); x.fill();
  x.restore();
}
function iconURL(kind, key, ci, big) {
  const ep = G && G.players[ci] ? G.players[ci].e : 0, k = kind + key + ci + (kind === 'b' ? '_' + ep : '') + (big ? 'B' : '');
  if (ICONS.has(k)) return ICONS.get(k);
  const Z = big ? 3 : 1, c = document.createElement('canvas'); c.width = 96 * Z; c.height = 96 * Z;
  const x = c.getContext('2d');
  let s;
  if (kind === 'b' && BT[key] && BT[key].bridge) { bridgeIcon(x, 96 * Z, ep, ci); const url = c.toDataURL(); ICONS.set(k, url); return url; }
  if (kind === 'u') { const ob = SPR_BUD.off; SPR_BUD.off = true; s = unitSprite(key, ci, 'idle', 0); SPR_BUD.off = ob; } // icons are kept: never a stand-in frame
  else if (kind === 'b') s = bldSprite(key, G && G.players[ci] ? G.players[ci].e : 0, ci, false);
  else if (kind === 'e') { s = bldSprite('tc', key, ci, false); }
  if (kind === 'u' && UT[key] && isPerson(UT[key])) { // people: crop to the figure, the canvas around it holds room for swings
    const hero = UT[key].role === 'hro', cw = hero ? 50 : 40, ch = hero ? 68 : 50, k = s.c.width / s.w, sx = s.ax - cw / 2 + 1, sy = s.ay - ch + 4, sc = Math.min(88 * Z / cw, 88 * Z / ch);
    x.drawImage(s.c, sx * k, sy * k, cw * k, ch * k, 48 * Z - cw * sc / 2, 48 * Z - ch * sc / 2, cw * sc, ch * sc);
  } else {
    const sc = Math.min(88 * Z / s.w, 88 * Z / s.h);
    x.drawImage(s.c, 48 * Z - s.w * sc / 2, 48 * Z - s.h * sc / 2, s.w * sc, s.h * sc);
  }
  const url = c.toDataURL();
  ICONS.set(k, url);
  return url;
}
