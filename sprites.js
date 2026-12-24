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
let GRAIN = null;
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
  return c.createPattern(GRAIN, 'repeat');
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
  E(c, 0, 0.4, 13.5, 3.6, 'rgba(0,0,0,0.32)');
  const g = moving ? [[0.5, -0.4, 0.3, -0.3], [0.1, 0.2, -0.1, 0.4], [-0.4, 0.5, -0.4, 0.3], [0.2, -0.1, 0.3, -0.5]][f] : [0.05, -0.05, 0.05, -0.05];
  const dark = shade(coat, -0.3);
  const legsAt = [[-7.5, g[0], dark], [-4.5, g[1], coat], [5.5, g[2], dark], [8.5, g[3], coat]];
  for (const [x, a, cc] of legsAt.slice(0, 1).concat(legsAt.slice(2, 3))) { const k = polar(x, -9, a, 4.8), ft = polar(k[0], k[1], a * 0.4, 4.4); seg(c, x, -9, k[0], k[1], cc, 2.4); seg(c, k[0], k[1], ft[0], ft[1], shade(cc, -0.1), 1.8); C(c, ft[0], ft[1] + 0.3, 1.1, '#1c140c'); }
  // body
  const bg = c.createLinearGradient(0, -17, 0, -7); bg.addColorStop(0, shade(coat, 0.2)); bg.addColorStop(1, shade(coat, -0.25));
  c.beginPath(); c.ellipse(0.5, -12.2, 11, 5.2, -0.04, 0, Math.PI * 2); c.fillStyle = bg; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.7; c.stroke();
  if (cloth) { c.beginPath(); c.moveTo(-9, -15.5); c.lineTo(8, -15.5); c.quadraticCurveTo(9.5, -11, 8.5, -6.5); c.lineTo(-9.5, -6.5); c.quadraticCurveTo(-10.5, -11, -9, -15.5); c.fillStyle = cloth; c.fill(); c.strokeStyle = OUT; c.lineWidth = 0.6; c.stroke(); L(c, -9, -8, 8.6, -8, '#e8c25a', 0.8); }
  // neck & head
  P(c, [[7.5, -15], [10.5, -23], [13.6, -25.2], [17.2, -22.8], [17.6, -20.8], [13.6, -19.6], [11.8, -12]], coat, OUT, 0.7);
  L(c, 9.5, -16, 12, -24, shade(coat, -0.45), 1.6); // mane
  C(c, 14.6, -22.9, 0.7, '#111');
  // tail
  c.beginPath(); c.moveTo(-10.5, -14); c.quadraticCurveTo(-15, -12, -14, -6); c.strokeStyle = shade(coat, -0.5); c.lineWidth = 2; c.stroke();
  for (const [x, a, cc] of legsAt.slice(1, 2).concat(legsAt.slice(3, 4))) { const k = polar(x, -9, a, 4.8), ft = polar(k[0], k[1], a * 0.4, 4.4); seg(c, x, -9, k[0], k[1], cc, 2.4); seg(c, k[0], k[1], ft[0], ft[1], shade(cc, -0.1), 1.8); C(c, ft[0], ft[1] + 0.3, 1.1, '#1c140c'); }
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
function drawCav(c, e, ci, pose, f) {
  const col = COLORS[ci].c, atk = pose === 'atk', moving = pose === 'walk';
  if (e === 1) {
    E(c, 0, 0.5, 17, 4.5, 'rgba(0,0,0,0.3)');
    c.save(); c.translate(8, -0.5); horseJ(c, f, '#7a5232', null, moving); c.restore();
    seg(c, -2, -8.5, 6, -11, '#5a3d1a', 1.4);
    P(c, [[-14.5, -13], [-2.5, -13], [-1.5, -5], [-14.5, -5]], '#a87a3e', OUT, 0.7);
    P(c, [[-13.5, -13], [-6, -13], [-6, -9.5], [-13.5, -9.5]], col);
    wheel(c, -8.5, -4.2, 4.8, moving ? f * 0.5 : 0, '#3a2a12');
    c.save(); c.translate(-8, -1); torsoJ(c, '#b5482d', null, '#3a2a1a', 8); headJ(c, 'bronze', col);
    const [hx, hy] = armJ(c, 0.6, -17, atk && f === 1 ? 1.4 : -2.2, 0.2, '#b5482d');
    const t = polar(hx, hy, atk && f === 1 ? 1.4 : -2.2, 12); seg(c, hx, hy, t[0], t[1], '#6e4b2a', 1.2); c.restore();
    return;
  }
  if (e === 2 || e === 3) {
    horseJ(c, f, e === 2 ? '#d9d3c7' : '#5b3a22', e === 2 ? col : null, moving);
    if (e === 2) riderJ(c, '#8f98a1', 'steel', col, c => {
      P(c, [[-6.5, -17], [-1.5, -17], [-1.5, -11.5], [-4, -8.5], [-6.5, -11.5]], col, OUT, 0.6); L(c, -4, -16, -4, -10, '#f2f2f2', 1);
      const a = atk && f === 1 ? 1.35 : 1.95; const [hx, hy] = armJ(c, 0.6, -17, 0.9, 0.5, '#8f98a1'); const t = polar(hx, hy, a, 18), b = polar(hx, hy, a, -6); seg(c, b[0], b[1], t[0], t[1], '#7a5a3a', 1.5); P(c, [t, polar(t[0], t[1], a + 0.3, -3), polar(t[0], t[1], a - 0.3, -3)], '#c0c6cc', OUT, 0.4);
    });
    else riderJ(c, col, 'tricorn', col, c => { const [hx, hy] = armJ(c, 0.6, -17, 1.4, 0.2, col); seg(c, hx - 6, hy + 1.5, hx + 9, hy - 2, '#3a2a1a', 1.5); if (atk && f === 1) { C(c, hx + 11, hy - 2.5, 2.6, '#ffe08a'); C(c, hx + 14, hy - 3.5, 3.4, 'rgba(230,230,230,0.6)'); } });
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
  const col = COLORS[ci].c, atk = pose === 'atk', moving = pose === 'walk', rot = moving ? f * 0.5 : 0;
  if (e <= 3) {
    horseJ(c, f, e === 1 ? '#8a6038' : e === 2 ? '#5b3a22' : '#2e2016', e === 3 ? null : col, moving);
    riderJ(c, e === 3 ? col : e === 2 ? '#6e7780' : '#4f7d3a', e === 3 ? 'tricorn' : e === 2 ? 'steel' : 'cap', col, c => {
      const [hx, hy] = armJ(c, 0.6, -17, 1.4, 0.2, e === 3 ? col : '#6e5a3a');
      if (e === 1) { c.beginPath(); c.arc(hx + 2, hy, 7, -1.25, 1.25); c.strokeStyle = '#8a5e32'; c.lineWidth = 1.4; c.stroke(); if (!atk) L(c, hx - 2, hy, hx + 8, hy, '#7a5432', 0.8); }
      else if (e === 2) { seg(c, hx - 6, hy + 1, hx + 6, hy - 1, '#5a3d22', 2); seg(c, hx + 4, hy - 5, hx + 5, hy + 4, '#3a2a1a', 1.1); }
      else { seg(c, hx - 6, hy + 1.5, hx + 9, hy - 2, '#3a2a1a', 1.5); if (atk && f === 1) { C(c, hx + 11, hy - 2.5, 2.6, '#ffe08a'); C(c, hx + 14, hy - 3.5, 3.4, 'rgba(230,230,230,0.6)'); } }
    });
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
function drawDock(c, e, ci) {
  const st = BSTYLE[e], col = COLORS[ci].c, wood = e >= 4 ? '#8a8e94' : '#9a7442';
  castShadow(c, 34, 17, 14, 0.25);
  // planked pier over the water
  const pts = [W(-0.95, -0.95), W(0.95, -0.95), W(0.95, 0.95), W(-0.95, 0.95)];
  P(c, pts, wood, 'rgba(30,18,8,0.6)', 0.8);
  for (let t = -0.8; t < 0.95; t += 0.2) { const a = W(t, -0.95), b = W(t, 0.95); L(c, a[0], a[1], b[0], b[1], 'rgba(40,25,10,0.35)', 0.6); }
  for (const [x, y] of [[-0.95, 0.95], [0.95, 0.95], [0.95, -0.95], [0.95, 0.1], [0.1, 0.95]]) { const p = W(x, y, 0); c.fillStyle = '#5a3d1a'; c.fillRect(p[0] - 1.6, p[1] - 4, 3.2, 10); }
  // boat shed
  const h = 12 + Math.min(e, 3);
  const fx = cub(c, 0.4, 0.42, h, st.top, e >= 4 ? '#9aa0a8' : st.wl, e >= 4 ? '#7a8088' : st.wr, -0.45, -0.4);
  sDoor(c, fx.R, 0.25, 0.5, h * 0.7, e);
  if (e === 5) roof(c, st, 0, 0, 0, 0, 0, 0); else gable(c, 0.4, 0.42, h, 8, e >= 4 ? '#6a7078' : st.rl, e >= 4 ? '#5a6068' : st.rr, -0.45, -0.4, 0.08);
  // crane, ropes, crates
  const b0 = W(0.55, -0.55, 0), b1 = W(0.55, -0.55, 30), b2 = W(0.95, 0.3, 26);
  L(c, b0[0], b0[1], b1[0], b1[1], '#6b4a2b', 2); L(c, b1[0], b1[1], b2[0], b2[1], '#6b4a2b', 1.6); L(c, b2[0], b2[1], b2[0], b2[1] + 14, 'rgba(40,30,20,0.8)', 0.6);
  crate(c, 0.35, 0.55, 0.12, '#9a7442'); barrel(c, 0.62, 0.68);
  // a moored rowboat
  const m = W(1.25, 0.2, 0); E(c, m[0], m[1] + 2, 12, 4, '#6e4b2a', 'rgba(20,10,5,0.6)', 0.6); E(c, m[0], m[1] + 1, 9, 2.4, '#8a6a42');
  flag(c, W(-0.8, 0.6)[0], W(-0.8, 0.6)[1], 20, col);
}
function drawSchool(c, t, e, ci) {
  const st = BSTYLE[e], col = COLORS[ci].c, hosp = t === 'hosp', h = 24;
  const wl = hosp ? '#f2f0ea' : st.wl, wr = hosp ? '#d6d2c8' : st.wr, tp = hosp ? '#ffffff' : st.top;
  castShadow(c, 34, 17, 30, 0.28);
  pad(c, 0.95, 0.95, 'rgba(170,160,140,0.6)');
  const f = cub(c, 0.78, 0.6, h, tp, wl, wr);
  for (let i = 0; i < 3; i++) { sWin(c, f.L, 0.12 + i * 0.28, h * 0.45, 0.14, h * 0.3, e); sWin(c, f.R, 0.2 + i * 0.25, h * 0.45, 0.12, h * 0.3, e); }
  sDoor(c, f.L, 0.44, 0.14, h * 0.5, e);
  if (hosp) { const p = W(0, 0.6, h * 0.82); c.fillStyle = '#d33'; c.fillRect(p[0] - 2, p[1] - 7, 4, 12); c.fillRect(p[0] - 6, p[1] - 3, 12, 4); }
  if (e === 5) { const p = W(0, 0, h); E(c, p[0], p[1] - 6, 16, 10, '#8fe6f2', 'rgba(40,120,140,0.6)', 0.6); }
  else if (hosp) cub(c, 0.8, 0.62, 3, '#e8e4dc', '#d8d4cc', '#c8c4bc', 0, 0, h);
  else { gable(c, 0.78, 0.6, h, 10, st.rl, st.rr, 0, 0, 0.06); const p = W(0.2, -0.1, h + 10); E(c, p[0], p[1], 6, 5, '#d8c070', 'rgba(80,60,10,0.6)', 0.6); }
  flag(c, W(0.8, 0.7)[0], W(0.8, 0.7)[1], 20, col);
}
function drawSpyHouse(c, e, ci) { // dark house with a slim lookout tower and one lit lamp
  const col = COLORS[ci].c, h = 22, mod = e >= 4;
  const wl = mod ? '#4a4e56' : '#4e4a50', wr = shade(wl, -0.25), tp = shade(wl, 0.12);
  castShadow(c, 34, 17, 46, 0.3);
  pad(c, 0.95, 0.95, mod ? 'rgba(110,116,124,0.7)' : 'rgba(120,108,90,0.6)');
  const f = cub(c, 0.7, 0.55, h, tp, wl, wr, -0.15, 0.1, 0);
  for (let i = 0; i < 3; i++) { sWin(c, f.L, 0.15 + i * 0.3, h * 0.55, 0.12, h * 0.26, mod ? 4 : 1); sWin(c, f.R, 0.2 + i * 0.3, h * 0.55, 0.11, h * 0.26, mod ? 4 : 1); }
  sDoor(c, f.L, 0.7, 0.14, h * 0.5, e);
  if (mod) cub(c, 0.72, 0.57, 3, '#2e3238', '#2a2e34', '#24282e', -0.15, 0.1, h);
  else gable(c, 0.7, 0.55, h, 13, '#2e3036', '#24262b', -0.15, 0.1, 0.08);
  const t = cub(c, 0.26, 0.26, h * 2.3, tp, wl, wr, 0.6, -0.55, 0);
  sWin(c, t.L, 0.35, h * 1.95, 0.3, h * 0.22, 1); sWin(c, t.R, 0.35, h * 1.95, 0.3, h * 0.22, 1);
  { const p = W(0.6, -0.55, h * 2.3); if (mod) { L(c, p[0], p[1], p[0], p[1] - 26, '#9aa0a8', 1.6); C(c, p[0], p[1] - 27, 2, '#ff3b30'); } else P(c, [[p[0] - 12, p[1]], [p[0], p[1] - 16], [p[0] + 12, p[1]], [p[0], p[1] + 6]], '#2e3036', 'rgba(0,0,0,0.4)', 0.6); }
  { const p = W(0.6, -0.29, h * 1.95); C(c, p[0] - 3, p[1] - 3, 2.2, '#ffcf6a'); }
  { const p = W(-0.15, 0.68, h * 0.55); C(c, p[0], p[1], 2.4, 'rgba(255,190,90,0.95)'); C(c, p[0], p[1], 5, 'rgba(255,190,90,0.25)'); }
  flag(c, W(-0.85, 0.8)[0], W(-0.85, 0.8)[1], 18, col);
}
function drawSpaceport(c, e, ci) {
  const col = COLORS[ci].c, h = 18;
  castShadow(c, 52, 26, 60, 0.28);
  pad(c, 1.45, 1.45, 'rgba(150,160,170,0.7)');
  { const a = W(-1.3, -1.3), b = W(1.3, -1.3), d = W(1.3, 1.3), g = W(-1.3, 1.3); P(c, [a, b, d, g], '#9aa3ac', 'rgba(0,0,0,0.3)', 0.8); const q = W(0.45, 0.45); E(c, q[0], q[1], 22, 11, '#7d868f', 'rgba(255,255,255,0.4)', 1); E(c, q[0], q[1], 14, 7, null, '#ffd35a', 1); }
  const f = cub(c, 0.55, 0.9, h, '#f2f6fa', '#d6dee6', '#b8c2cc', -0.75, 0, 0); for (let i = 0; i < 3; i++) sWin(c, f.R, 0.15 + i * 0.27, h * 0.5, 0.14, h * 0.3, 5);
  { const p = W(-0.75, 0, h); E(c, p[0], p[1] - 4, 14, 7, '#8fe6f2', 'rgba(40,120,140,0.6)', 0.6); }
  { const q = W(0.55, 0.55, 0); L(c, q[0] + 12, q[1], q[0] + 12, q[1] - 66, '#8a929a', 2.4); for (let y = 8; y < 64; y += 10) L(c, q[0] + 9, q[1] - y, q[0] + 15, q[1] - y - 6, '#8a929a', 1);
    P(c, [[q[0] - 4, q[1] - 6], [q[0] + 4, q[1] - 6], [q[0] + 4, q[1] - 52], [q[0], q[1] - 62], [q[0] - 4, q[1] - 52]], '#f4f6f8', OUT, 0.8);
    P(c, [[q[0] - 4, q[1] - 6], [q[0] - 9, q[1]], [q[0] - 4, q[1] - 16]], col); P(c, [[q[0] + 4, q[1] - 6], [q[0] + 9, q[1]], [q[0] + 4, q[1] - 16]], col); P(c, [[q[0] - 4, q[1] - 40], [q[0] + 4, q[1] - 40], [q[0] + 4, q[1] - 44], [q[0] - 4, q[1] - 44]], col); }
  flag(c, W(-1.2, 1.2)[0], W(-1.2, 1.2)[1], 22, col);
}
function drawFort(c, e, ci) {
  const st = BSTYLE[e], col = COLORS[ci].c, h = 30, wl = e >= 4 ? '#9aa0a6' : '#a8a090', wr = shade(wl, -0.2), tp = shade(wl, 0.15);
  castShadow(c, 50, 25, 46, 0.3);
  pad(c, 1.45, 1.45, 'rgba(120,110,95,0.7)');
  const f = cub(c, 1.15, 1.15, h, tp, wl, wr);
  faceLines(c, f.L, h, 7, 'rgba(0,0,0,0.18)'); faceLines(c, f.R, h, 7, 'rgba(0,0,0,0.18)');
  sDoor(c, f.L, 0.42, 0.16, h * 0.55, e);
  for (const [x, y] of [[-1.15, -1.15], [1.15, -1.15], [-1.15, 1.15], [1.15, 1.15]]) {
    const g = cub(c, 0.3, 0.3, h + 16, tp, wl, wr, x, y);
    sWin(c, g.L, 0.35, h, 0.3, 6, e);
    if (e <= 3) for (const [a, b] of [[-0.2, -0.2], [0.2, 0.2], [0.2, -0.2], [-0.2, 0.2]]) cub(c, 0.08, 0.08, 5, tp, wl, wr, x + a, y + b, h + 16);
    else if (e === 5) { const p = W(x, y, h + 20); E(c, p[0], p[1], 8, 4, 'rgba(87,232,255,0.6)'); }
  }
  const k = cub(c, 0.55, 0.55, h + 22, tp, shade(wl, 0.05), wr, 0, 0);
  sWin(c, k.L, 0.4, h + 8, 0.2, 7, e); sWin(c, k.R, 0.4, h + 8, 0.2, 7, e);
  if (e === 3) roof(c, st, 0.55, 0.55, h + 22, 1.1, 1.1, 14);
  flag(c, W(0, 0)[0], W(0, 0)[1] - h - 22, 26, col);
}
function drawTemple(c, e, ci) {
  const col = COLORS[ci].c;
  castShadow(c, 36, 18, 30, 0.28);
  pad(c, 0.95, 0.95, 'rgba(200,185,150,0.7)');
  cub(c, 0.82, 0.68, 5, '#e4d8bc', '#d8ccb0', '#bcae90');
  const h = 26, f = cub(c, 0.5, 0.38, h, null, e >= 4 ? '#e8e4dc' : '#e8dcc0', e >= 4 ? '#c8c4bc' : '#cabd9e', 0, -0.1, 5);
  sDoor(c, f.L, 0.38, 0.24, h * 0.55, e);
  for (let i = 0; i < 6; i++) { const p = W(-0.72 + i * 0.29, 0.62, 5); c.fillStyle = '#f4efe2'; c.fillRect(p[0] - 1.8, p[1] - h, 3.6, h); L(c, p[0] + 1.8, p[1] - h, p[0] + 1.8, p[1], 'rgba(0,0,0,0.2)', 0.6); }
  for (let j = 0; j < 4; j++) { const p = W(0.75, 0.5 - j * 0.3, 5); c.fillStyle = '#e8e2d2'; c.fillRect(p[0] - 1.8, p[1] - h, 3.6, h); }
  cub(c, 0.82, 0.68, 4, '#ece2c8', '#e0d4b8', '#c4b698', 0, 0, 5 + h);
  if (e === 5) { const p = W(0, 0, 9 + h); E(c, p[0], p[1] - 6, 18, 12, '#8fe6f2', 'rgba(40,120,140,0.6)', 0.6); }
  else gable(c, 0.82, 0.68, 9 + h, 12, e >= 3 ? '#9a8a70' : '#c45a3a', e >= 3 ? '#7a6a50' : '#a03a24', 0, 0, 0.04);
  flag(c, W(0.85, 0.75)[0], W(0.85, 0.75)[1], 24, col);
}
function drawWall(c, t, e, ci) {
  const col = COLORS[ci].c, h = t === 'gate' ? 24 : 18;
  const wl = ['#8a6238', '#a8a090', '#9a9488', '#b0a898', '#a4a8ac', '#cfd8e0'][e], wr = shade(wl, -0.18), top = shade(wl, 0.15);
  castShadow(c, 30, 15, h, 0.22);
  if (e === 0) { // palisade of sharpened logs
    for (let i = -3; i <= 3; i++) { const p = W(i * 0.13, -i * 0.13, 0); c.fillStyle = i % 2 ? '#7a5232' : '#8a6238'; c.fillRect(p[0] - 3.4, p[1] - h, 6.8, h); P(c, [[p[0] - 3.4, p[1] - h], [p[0], p[1] - h - 5], [p[0] + 3.4, p[1] - h]], '#a07a48'); }
  } else {
    const f = cub(c, 0.5, 0.5, h, top, wl, wr);
    faceLines(c, f.L, h, 6, 'rgba(0,0,0,0.18)'); faceLines(c, f.R, h, 6, 'rgba(0,0,0,0.18)');
    if (e <= 3) for (const [x, y] of [[-0.3, -0.3], [0.3, 0.3], [0.3, -0.3], [-0.3, 0.3]]) cub(c, 0.13, 0.13, 5, top, wl, wr, x, y, h);
    if (e === 5) { const p = W(0, 0, h); E(c, p[0], p[1], 16, 4, 'rgba(87,232,255,0.45)'); }
  }
  if (t === 'gate') {
    const f = cub(c, 0.22, 0.52, 6, null, 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 0, 0, 0);
    quad(c, f.R, 0.18, 0, 0.64, h * 0.75, e >= 4 ? '#5a6068' : '#4a2e16', 'rgba(0,0,0,0.5)');
    const b = W(0.5, 0, h * 0.85); P(c, [[b[0] - 1, b[1]], [b[0] + 6, b[1] - 3], [b[0] + 6, b[1] + 6], [b[0] - 1, b[1] + 9]], col);
  }
}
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
function drawUnit(c, key, ci, pose, f, act) {
  const d = UT[key];
  c.scale(1.32, 1.32);
  if (d.role === 'wrk') drawWorker(c, d.e, ci, pose, f, act);
  else if (d.role === 'har') drawHar(c, d.e, ci, pose, f);
  else if (d.role === 'aa') drawAA(c, d.e, ci, pose, f);
  else if (d.role === 'inf' || d.role === 'pik' || d.role === 'rng' || d.role === 'prs' || d.role === 'prp' || d.role === 'spy') drawSoldier(c, d.role, d.e, ci, pose, f);
  else if (d.role === 'hro') { c.scale(1.15, 1.15); drawSoldier(c, 'hro', d.e, ci, pose, f); const col = COLORS[ci].c; L(c, -6, -26, -6, -44, '#3a2a1a', 1.2); P(c, [[-6, -44], [3, -41], [-6, -37]], col, '#fff', 0.5); }
  else if (d.role === 'cav') drawCav(c, d.e, ci, pose, f);
  else if (d.naval) drawShip(c, d.role, d.e, ci, pose, f);
  else if (d.air) drawPlane(c, d.role, d.e, ci, pose, f);
  else drawSiege(c, d.e, ci, pose, f);
}
// pose: 'idle' | 'walk' | 'atk' | 'work' ; f = frame ; act = work activity
function unitSprite(key, ci, pose, f, act) {
  pose = pose || 'idle'; f = Number.isFinite(f) ? ((Math.floor(f) % 4) + 4) % 4 : 0;
  if (pose === 'atk') f &= 1;
  const big = UT[key].big;
  return sprite('u' + key + ci + pose + f + (act || ''), big ? 86 : 64, big ? 76 : 64, big ? 40 : 30, big ? 56 : 54, c => drawUnit(c, key, ci, pose, f, act));
}

// ---------- buildings ----------
const BSTYLE = [
  { wl: '#9a7650', wr: '#755738', top: '#a98457', roof: 'cone', rl: '#d6b766', rr: '#a88a40' },
  { wl: '#e0c896', wr: '#bba06e', top: '#ead7ad', roof: 'flat', rl: '#c45a3a', rr: '#9a4028' },
  { wl: '#b0aba1', wr: '#8b867d', top: '#c2bdb2', roof: 'hip', rl: '#b2452f', rr: '#86321f' },
  { wl: '#efe8d6', wr: '#cdc4ae', top: '#f4efe2', roof: 'hip', rl: '#5c6672', rr: '#414a55' },
  { wl: '#b0603f', wr: '#8a452b', top: '#9ea4aa', roof: 'flat', rl: '#7d858d', rr: '#5f666d' },
  { wl: '#eef3f8', wr: '#c8d3de', top: '#f6f9fc', roof: 'dome', rl: '#5fd4e6', rr: '#2fa6bd' },
];
function box(c, a, b, h, top, left, right, y0) {
  y0 = y0 || 0;
  const lf = [[-a, y0], [0, b + y0], [0, b + y0 - h], [-a, y0 - h]], rf = [[0, b + y0], [a, y0], [a, y0 - h], [0, b + y0 - h]], tp = [[0, -b + y0 - h], [a, y0 - h], [0, b + y0 - h], [-a, y0 - h]];
  // vertical light falloff on the walls
  const gl = c.createLinearGradient(0, y0 - h, 0, b + y0); gl.addColorStop(0, shade(left, 0.08)); gl.addColorStop(1, shade(left, -0.12));
  const gr = c.createLinearGradient(0, y0 - h, 0, b + y0); gr.addColorStop(0, shade(right, 0.02)); gr.addColorStop(1, shade(right, -0.22));
  P(c, lf, gl); P(c, rf, gr); P(c, tp, top);
  grain(c, lf, 0.45); grain(c, rf, 0.5); grain(c, tp, 0.35);
  L(c, 0, b + y0, 0, b + y0 - h, 'rgba(255,255,255,0.18)', 0.7);
  L(c, -a, y0 - h, 0, b + y0 - h, 'rgba(255,255,255,0.25)', 0.6);
  P(c, lf, null, 'rgba(20,12,5,0.35)', 0.5); P(c, rf, null, 'rgba(20,12,5,0.35)', 0.5);
}
// point on left/right face: u along edge 0..1, v height px
function fl(a, b, u, v, y0) { return [-a + a * u, b * u - v + (y0 || 0)]; }
function fr_(a, b, u, v, y0) { return [a * u, b - b * u - v + (y0 || 0)]; }
function win(c, face, a, b, u, v, w, h, e, y0) {
  const f = face === 'l' ? fl : fr_;
  if (typeof e === 'string') { P(c, [f(a, b, u, v, y0), f(a, b, u + w, v, y0), f(a, b, u + w, v + h, y0), f(a, b, u, v + h, y0)], e); return; }
  const frame = ['#4a3420', '#6e5232', '#3a2a1a', '#f4efe2', '#d8d2c6', '#9aa7b4'][e];
  const lit = e >= 3;
  const p0 = f(a, b, u, v, y0), p1 = f(a, b, u + w, v, y0), p2 = f(a, b, u + w, v + h, y0), p3 = f(a, b, u, v + h, y0);
  P(c, [p0, p1, p2, p3], frame);
  const i = 0.18, q = (uu, vv) => f(a, b, u + w * uu, v + h * vv, y0);
  const g = c.createLinearGradient(p3[0], p3[1], p0[0], p0[1]);
  if (e === 5) { g.addColorStop(0, '#9ff4ff'); g.addColorStop(1, '#1f9fb8'); }
  else if (lit) { g.addColorStop(0, '#ffe3a0'); g.addColorStop(1, '#c9822e'); }
  else { g.addColorStop(0, '#3b2a1a'); g.addColorStop(1, '#170e07'); }
  P(c, [q(i, i), q(1 - i, i), q(1 - i, 1 - i), q(i, 1 - i)], g);
  if (e >= 2 && e <= 4) { const m1 = q(0.5, i), m2 = q(0.5, 1 - i); L(c, m1[0], m1[1], m2[0], m2[1], frame, 0.7); const n1 = q(i, 0.5), n2 = q(1 - i, 0.5); L(c, n1[0], n1[1], n2[0], n2[1], frame, 0.7); }
  const s1 = q(-0.1, -0.05), s2 = q(1.1, -0.05); L(c, s1[0], s1[1] + 0.6, s2[0], s2[1] + 0.6, shade(frame, -0.3), 1.2);
  if (e === 2) { // shutters
    P(c, [q(-0.45, 0), q(-0.05, 0), q(-0.05, 1), q(-0.45, 1)], '#5a3a22');
  }
}
function door(c, a, b, h, e) {
  const u = 0.42, w = 0.17;
  const frame = ['#4a3420', '#7a5a34', '#5a5248', '#d8d2c6', '#6e6a64', '#9aa7b4'][e];
  P(c, [fr_(a, b, u - 0.03, 0), fr_(a, b, u + w + 0.03, 0), fr_(a, b, u + w + 0.03, h + 1.6), fr_(a, b, u - 0.03, h + 1.6)], frame);
  const g = c.createLinearGradient(0, -h, 0, 0); g.addColorStop(0, e === 5 ? '#57e8ff' : '#5a3a20'); g.addColorStop(1, e === 5 ? '#1f8fa8' : '#2a1608');
  P(c, [fr_(a, b, u, 0), fr_(a, b, u + w, 0), fr_(a, b, u + w, h), fr_(a, b, u, h)], g);
  if (e <= 3) for (let k = 1; k < 3; k++) { const p1 = fr_(a, b, u + w * k / 3, 0.5), p2 = fr_(a, b, u + w * k / 3, h - 0.5); L(c, p1[0], p1[1], p2[0], p2[1], 'rgba(0,0,0,0.3)', 0.5); }
  const k1 = fr_(a, b, u + w * 0.8, h * 0.45); C(c, k1[0], k1[1], 0.6, '#d8b24a');
}
// wall textures by epoch
function wallTex(c, a, b, h, e, y0) {
  const faceLine = (f, u1, v1, u2, v2, col, w) => { const p = f(a, b, u1, v1, y0), q = f(a, b, u2, v2, y0); L(c, p[0], p[1], q[0], q[1], col, w); };
  const both = (fn) => { fn(fl, 'rgba(40,25,10,0.28)', 'rgba(255,240,210,0.12)'); fn(fr_, 'rgba(20,10,5,0.32)', 'rgba(255,240,210,0.08)'); };
  const rows = (step, joint, col, hl) => both((f, dk, li) => {
    let r = 0;
    for (let v = step; v < h - 0.5; v += step, r++) {
      faceLine(f, 0, v, 1, v, col || dk, 0.55);
      if (hl) faceLine(f, 0, v - 0.6, 1, v - 0.6, li, 0.4);
      if (joint) for (let u = (r % 2) * joint / 2 + joint; u < 1; u += joint) faceLine(f, u, v - step, u, v, col || dk, 0.45);
    }
  });
  if (e === 0) both((f, dk) => { for (let i = 1; i < 9; i++) faceLine(f, i / 9, 0, i / 9, h, dk, 0.8); for (let i = 0; i < 9; i++) { const p = f(a, b, (i + 0.5) / 9, h * 0.7, y0); C(c, p[0], p[1], 0.35, 'rgba(30,20,10,0.4)'); } });
  else if (e === 1) rows(3.2, 0.14, 'rgba(120,90,50,0.35)', true);
  else if (e === 2) { rows(4, 0.18, null, true); both((f) => { for (let i = 0; i < 7; i++) { const p = f(a, b, ((i * 37) % 100) / 100, 2 + ((i * 13) % Math.max(3, h - 4)), y0); C(c, p[0], p[1], 0.8, 'rgba(255,255,255,0.08)'); } }); }
  else if (e === 3) { both((f, dk) => { for (const u of [0.02, 0.97]) for (let v = 0; v < h - 2; v += 4) { const p = [f(a, b, u - 0.02, v, y0), f(a, b, u + 0.05, v, y0), f(a, b, u + 0.05, v + 3, y0), f(a, b, u - 0.02, v + 3, y0)]; P(c, p, 'rgba(170,160,140,0.55)'); } faceLine(f, 0, h - 1.5, 1, h - 1.5, 'rgba(120,110,95,0.6)', 1.2); }); }
  else if (e === 4) rows(2.4, 0.09, 'rgba(90,35,20,0.4)', false);
  else both((f, dk) => { for (let i = 1; i < 4; i++) faceLine(f, i / 4, 0, i / 4, h, 'rgba(120,140,160,0.35)', 0.5); faceLine(f, 0, h * 0.5, 1, h * 0.5, 'rgba(87,232,255,0.5)', 0.8); });
  // ambient occlusion at the base and a light top edge
  for (const f of [fl, fr_]) { const g0 = f(a, b, 0, 0, y0), g1 = f(a, b, 1, 0, y0); const gr = c.createLinearGradient(0, g0[1], 0, g0[1] - 5); L(c, g0[0], g0[1] - 0.8, g1[0], g1[1] - 0.8, 'rgba(0,0,0,0.25)', 1.6); const t0 = f(a, b, 0, h, y0), t1 = f(a, b, 1, h, y0); L(c, t0[0], t0[1] + 0.4, t1[0], t1[1] + 0.4, 'rgba(255,255,255,0.18)', 0.7); }
}
function roof(c, st, a, b, h, ra, rb, rh) {
  const A = a * ra, B = b * rb;
  if (st.roof === 'cone') {
    const g = c.createLinearGradient(-A, 0, A, 0); g.addColorStop(0, st.rl); g.addColorStop(1, st.rr);
    E(c, 0, -h, A, B, shade(st.rl, 0.12));
    c.beginPath(); c.moveTo(-A, -h); c.quadraticCurveTo(0, -h + B * 1.4, A, -h); c.lineTo(0, -h - rh); c.closePath(); c.fillStyle = g; c.fill();
    const cone = []; for (let k = 0; k <= 12; k++) { const tt = k / 12; cone.push([-A + 2 * A * tt, -h + B * 0.7 * 4 * tt * (1 - tt)]); } cone.push([0, -h - rh]);
    grain(c, cone, 0.6);
    for (let k = 0; k < 4; k++) { const f = 0.25 + k * 0.18; c.beginPath(); c.moveTo(-A * (1 - f), -h - rh * f); c.quadraticCurveTo(0, -h - rh * f + B * 1.3 * (1 - f), A * (1 - f), -h - rh * f); c.strokeStyle = 'rgba(110,80,20,0.35)'; c.lineWidth = 1; c.stroke(); }
    c.strokeStyle = 'rgba(90,70,20,0.45)'; c.lineWidth = 0.8;
    for (let i = -4; i <= 4; i++) L(c, i * A / 5, -h + B * 0.55 * (1 - Math.abs(i) / 5), 0, -h - rh, 'rgba(90,70,20,0.35)', 0.7);
  } else if (st.roof === 'hip') {
    P(c, [[-A, -h], [0, -B - h], [0, -h - rh]], shade(st.rl, 0.18));
    P(c, [[0, -B - h], [A, -h], [0, -h - rh]], shade(st.rr, 0.2));
    P(c, [[-A, -h], [0, B - h], [0, -h - rh]], st.rl);
    P(c, [[0, B - h], [A, -h], [0, -h - rh]], st.rr);
    grain(c, [[-A, -h], [0, B - h], [0, -h - rh]], 0.5); grain(c, [[0, B - h], [A, -h], [0, -h - rh]], 0.55);
    const ax = 0, ay = -h - rh;
    for (let t = 0.12; t < 0.95; t += 0.11) {
      const lx = -A + (ax + A) * t, ly = -h + (ay + h) * t, bx = 0, by = B - h + (ay - (B - h)) * t, rx = A + (ax - A) * t, ry = -h + (ay + h) * t;
      L(c, lx, ly, bx, by, 'rgba(0,0,0,0.16)', 0.7); L(c, bx, by, rx, ry, 'rgba(0,0,0,0.2)', 0.7);
      L(c, lx, ly - 0.7, bx, by - 0.7, 'rgba(255,255,255,0.08)', 0.5);
    }
    L(c, 0, B - h, 0, -h - rh, 'rgba(255,255,255,0.25)', 1.1);
    L(c, -A, -h, 0, B - h, shade(st.rl, -0.35), 1.2); L(c, 0, B - h, A, -h, shade(st.rr, -0.35), 1.2);
  } else if (st.roof === 'dome') {
    const g = c.createRadialGradient(-A * 0.3, -h - rh * 0.6, 2, 0, -h, A);
    g.addColorStop(0, '#dffaff'); g.addColorStop(0.5, st.rl); g.addColorStop(1, st.rr);
    const dh = Math.max(rh, A * 0.55);
    c.beginPath(); c.ellipse(0, -h, A * 0.85, dh, 0, Math.PI, 0); c.ellipse(0, -h, A * 0.85, B * 0.85, 0, 0, Math.PI); c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 0.8; c.beginPath(); c.ellipse(0, -h, A * 0.85, dh * 0.5, 0, Math.PI, 0); c.stroke();
  } else { // flat with parapet
    P(c, [[0, -B - h - 3], [A, -h - 3], [0, B - h - 3], [-A, -h - 3]], null, shade(st.top, -0.3), 1.6);
    for (let i = 0; i < 40; i++) { const u = ((i * 53) % 97) / 97 - 0.5, v = ((i * 29) % 89) / 89 - 0.5; C(c, (u - v) * A, -h + (u + v) * B, 0.4, 'rgba(0,0,0,0.12)'); }
    c.save(); c.translate(A * 0.25, -h); box(c, 3, 1.5, 4, '#c8c8c0', '#a8a8a0', '#88887f'); c.restore();
  }
}
function flag(c, x, y, h, col) {
  L(c, x, y, x, y - h, '#3a2a1a', 1.2);
  c.beginPath(); c.moveTo(x, y - h); c.quadraticCurveTo(x + 6, y - h + 1, x + 11, y - h + 2.5); c.lineTo(x, y - h + 6); c.closePath();
  c.fillStyle = col; c.fill(); c.strokeStyle = shade(col, -0.4); c.lineWidth = 0.5; c.stroke();
}
function crenel(c, a, b, h, col) {
  for (let i = 0; i < 5; i++) {
    const p1 = fl(a, b, i / 5, h, 0), p2 = fl(a, b, i / 5 + 0.1, h, 0);
    P(c, [p1, p2, [p2[0], p2[1] - 4], [p1[0], p1[1] - 4]], col);
    const q1 = fr_(a, b, i / 5, h, 0), q2 = fr_(a, b, i / 5 + 0.1, h, 0);
    P(c, [q1, q2, [q2[0], q2[1] - 4], [q1[0], q1[1] - 4]], shade(col, -0.2));
  }
}
// ---------- shaped building parts (tile units around the sprite anchor) ----------
function W(x, y, z) { return [(x - y) * HW, (x + y) * HH - (z || 0)]; }
// cuboid with half sizes hx, hy (tiles), height h px, centred at ox, oy, raised z0
function cub(c, hx, hy, h, top, left, right, ox, oy, z0) {
  ox = ox || 0; oy = oy || 0; z0 = z0 || 0;
  const A = (x, y, z) => W(ox + x, oy + y, z0 + z);
  const lf = [A(-hx, hy, 0), A(hx, hy, 0), A(hx, hy, h), A(-hx, hy, h)];
  const rf = [A(hx, hy, 0), A(hx, -hy, 0), A(hx, -hy, h), A(hx, hy, h)];
  const tp = [A(-hx, -hy, h), A(hx, -hy, h), A(hx, hy, h), A(-hx, hy, h)];
  const gl = c.createLinearGradient(0, lf[2][1], 0, lf[0][1]); gl.addColorStop(0, shade(left, 0.08)); gl.addColorStop(1, shade(left, -0.14));
  const gr = c.createLinearGradient(0, rf[2][1], 0, rf[0][1]); gr.addColorStop(0, shade(right, 0.02)); gr.addColorStop(1, shade(right, -0.24));
  P(c, lf, gl, 'rgba(20,12,5,0.35)', 0.5); P(c, rf, gr, 'rgba(20,12,5,0.35)', 0.5); if (top) P(c, tp, top);
  grain(c, lf, 0.45); grain(c, rf, 0.5);
  L(c, lf[1][0], lf[1][1], lf[2][0], lf[2][1], 'rgba(255,255,255,0.18)', 0.7);
  L(c, lf[0][0], lf[0][1] - 0.7, lf[1][0], lf[1][1] - 0.7, 'rgba(0,0,0,0.25)', 1.4); L(c, rf[0][0], rf[0][1] - 0.7, rf[1][0], rf[1][1] - 0.7, 'rgba(0,0,0,0.3)', 1.4);
  return { L: (u, v) => A(-hx + 2 * hx * u, hy, v), R: (u, v) => A(hx, hy - 2 * hy * u, v) };
}
function quad(c, f, u, v, w, h, fill, stroke) { P(c, [f(u, v), f(u + w, v), f(u + w, v + h), f(u, v + h)], fill, stroke, 0.5); }
// planks / bricks on a face made by cub()
function faceLines(c, f, h, step, col, vert) {
  if (vert) for (let u = step; u < 1; u += step) { const p = f(u, 0), q = f(u, h); L(c, p[0], p[1], q[0], q[1], col, 0.6); }
  else for (let v = step; v < h; v += step) { const p = f(0, v), q = f(1, v); L(c, p[0], p[1], q[0], q[1], col, 0.55); }
}
function sWin(c, f, u, v, w, h, e) {
  const frame = ['#4a3420', '#6e5232', '#3a2a1a', '#f4efe2', '#d8d2c6', '#9aa7b4'][e];
  quad(c, f, u - 0.02, v - 0.8, w + 0.04, h + 1.6, frame);
  const p = f(u, v), q = f(u, v + h); const g = c.createLinearGradient(q[0], q[1], p[0], p[1]);
  if (e === 5) { g.addColorStop(0, '#9ff4ff'); g.addColorStop(1, '#1f9fb8'); } else if (e >= 3) { g.addColorStop(0, '#ffe3a0'); g.addColorStop(1, '#c9822e'); } else { g.addColorStop(0, '#3b2a1a'); g.addColorStop(1, '#140c06'); }
  quad(c, f, u, v, w, h, g);
  if (e >= 2 && e <= 4) { const a1 = f(u + w / 2, v), a2 = f(u + w / 2, v + h); L(c, a1[0], a1[1], a2[0], a2[1], frame, 0.6); }
}
function sDoor(c, f, u, w, h, e, col) {
  quad(c, f, u - 0.02, 0, w + 0.04, h + 1.4, ['#4a3420', '#7a5a34', '#5a5248', '#d8d2c6', '#6e6a64', '#9aa7b4'][e]);
  quad(c, f, u, 0, w, h, col || (e === 5 ? '#2fb7d0' : '#3a2412'));
  for (let k = 1; k < 3; k++) { const p = f(u + w * k / 3, 0.4), q = f(u + w * k / 3, h - 0.4); L(c, p[0], p[1], q[0], q[1], 'rgba(0,0,0,0.35)', 0.5); }
}
// gable roof, ridge along x (long side); overhang ov tiles
function gable(c, hx, hy, h, rh, cl, cr, ox, oy, ov, tex) {
  ox = ox || 0; oy = oy || 0; ov = ov == null ? 0.08 : ov;
  const X = hx + ov, Y = hy + ov;
  const A = (x, y, z) => W(ox + x, oy + y, z);
  const back = [A(-X, -Y, h), A(X, -Y, h), A(X, 0, h + rh), A(-X, 0, h + rh)];
  const front = [A(-X, Y, h), A(X, Y, h), A(X, 0, h + rh), A(-X, 0, h + rh)];
  const end = [A(hx, -hy, h), A(hx, hy, h), A(hx, 0, h + rh)];
  P(c, back, shade(cl, 0.15));
  P(c, end, shade(cr, -0.05), 'rgba(0,0,0,0.3)', 0.5); grain(c, end, 0.5);
  const g = c.createLinearGradient(0, front[2][1], 0, front[0][1]); g.addColorStop(0, shade(cl, 0.12)); g.addColorStop(1, shade(cl, -0.12));
  P(c, front, g, 'rgba(0,0,0,0.35)', 0.6); grain(c, front, 0.55);
  // shingle / thatch rows
  for (let t = 0.14; t < 1; t += 0.14) { const p = A(-X, Y * (1 - t), h + rh * t), q = A(X, Y * (1 - t), h + rh * t); L(c, p[0], p[1], q[0], q[1], tex || 'rgba(0,0,0,0.18)', 0.7); }
  for (let t = 0.1; t < 1; t += 0.1) { const p = A(-X + 2 * X * t, Y, h), q = A(-X + 2 * X * t, 0, h + rh); L(c, p[0], p[1], q[0], q[1], 'rgba(0,0,0,0.07)', 0.5); }
  const r1 = A(-X, 0, h + rh), r2 = A(X, 0, h + rh); L(c, r1[0], r1[1], r2[0], r2[1], shade(cl, 0.35), 1.4);
  const e1 = A(X, Y, h), e2 = A(X, 0, h + rh), e3 = A(X, -Y, h); L(c, e1[0], e1[1], e2[0], e2[1], shade(cr, -0.4), 1.1); L(c, e2[0], e2[1], e3[0], e3[1], shade(cr, -0.4), 1.1);
}
function crate(c, x, y, s, col) { cub(c, s, s, s * 30, shade(col, 0.15), col, shade(col, -0.2), x, y); const t = W(x, y, s * 30); L(c, t[0] - s * 30, t[1], t[0] + s * 30, t[1], 'rgba(0,0,0,0.25)', 0.5); }
function sack(c, x, y, col) { const p = W(x, y, 0); E(c, p[0], p[1] - 3, 4, 3.6, col || '#c9b48a', 'rgba(60,40,20,0.5)', 0.5); E(c, p[0], p[1] - 6.5, 1.6, 1.2, shade(col || '#c9b48a', -0.2)); }
function barrel(c, x, y) { const p = W(x, y, 0); c.fillStyle = '#7a5232'; c.fillRect(p[0] - 3, p[1] - 8, 6, 8); E(c, p[0], p[1], 3, 1.4, '#5a3a22'); E(c, p[0], p[1] - 8, 3, 1.4, '#9a6a42'); L(c, p[0] - 3, p[1] - 2, p[0] + 3, p[1] - 2, '#3a3a3a', 0.8); L(c, p[0] - 3, p[1] - 6, p[0] + 3, p[1] - 6, '#3a3a3a', 0.8); }
function logs(c, x, y, n) { for (let i = 0; i < n; i++) { const p = W(x + (i % 3) * 0.1, y - (i % 3) * 0.1, Math.floor(i / 3) * 3); L(c, p[0] - 6, p[1] - 2, p[0] + 2, p[1] + 2, '#7a5232', 3); C(c, p[0] + 2, p[1] + 2, 1.5, '#c9a06a'); } }
function hay(c, x, y) { const p = W(x, y, 0); E(c, p[0], p[1] - 3, 5, 3.4, '#d8b860', 'rgba(110,80,20,0.6)', 0.6); E(c, p[0] + 2, p[1] - 3.5, 2.5, 2.4, '#c4a24a'); }
function pad(c, hx, hy, col) { const pts = [W(-hx, -hy), W(hx, -hy), W(hx, hy), W(-hx, hy)]; P(c, pts, col, 'rgba(0,0,0,0.2)', 0.6); grain(c, pts, 0.4); }
function fencePosts(c, pts, col) { for (let i = 0; i < pts.length - 1; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[i + 1]; const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) * 4)); for (let k = 0; k <= n; k++) { const p = W(x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n); L(c, p[0], p[1], p[0], p[1] - 5, col, 1.2); } const a = W(x1, y1, 3.5), b = W(x2, y2, 3.5); L(c, a[0], a[1], b[0], b[1], col, 0.9); const a2 = W(x1, y1, 1.8), b2 = W(x2, y2, 1.8); L(c, a2[0], a2[1], b2[0], b2[1], col, 0.7); } }
function chimney(c, x, y, z, e) { cub(c, 0.07, 0.07, 9, '#6a5a50', e >= 3 ? '#8a5040' : '#7a6a5a', e >= 3 ? '#6a3a2a' : '#5a4a3a', x, y, z); }

function drawHouse(c, e, ci) {
  const st = BSTYLE[e], col = COLORS[ci].c;
  castShadow(c, 30, 15, 26, 0.28);
  pad(c, 0.9, 0.9, 'rgba(110,90,55,0.45)');
  // small yard with plants
  fencePosts(c, [[-0.85, 0.15], [-0.85, 0.85], [-0.15, 0.85]], '#6a4a2a');
  for (let i = 0; i < 5; i++) { const p = W(-0.65 + (i % 3) * 0.18, 0.4 + Math.floor(i / 3) * 0.22); E(c, p[0], p[1] - 1.5, 2.4, 1.6, i % 2 ? '#4f8f2c' : '#6aa83a'); if (e >= 2 && i % 2) C(c, p[0], p[1] - 3, 0.9, '#e0584a'); }
  if (e === 0) { // round hut with thatch cone and a fire pit
    const p = W(0.1, -0.1, 0);
    c.save(); c.translate(p[0], p[1]);
    const g = c.createLinearGradient(-18, 0, 18, 0); g.addColorStop(0, '#8a6a42'); g.addColorStop(1, '#5a4228');
    c.beginPath(); c.ellipse(0, 0, 17, 8.5, 0, 0, Math.PI); c.lineTo(-17, -9); c.ellipse(0, -9, 17, 8.5, 0, Math.PI, 0, true); c.closePath(); c.fillStyle = g; c.fill();
    for (let i = -3; i <= 3; i++) L(c, i * 5, 7 - Math.abs(i) * 0.8, i * 5, -9 + 7 - Math.abs(i) * 0.8, 'rgba(40,25,10,0.35)', 0.7);
    P(c, [[-2, 8.4], [4, 8.4], [4, -1], [-2, -1]], '#2a1808');
    roof(c, st, 17, 8.5, 9, 1.15, 1.15, 26);
    c.restore();
    const f = W(0.75, 0.6); for (let k = 0; k < 6; k++) C(c, f[0] + Math.cos(k) * 4, f[1] + Math.sin(k) * 2, 1.2, '#8a8070'); E(c, f[0], f[1] - 1, 2.4, 1.4, '#e07a2a'); E(c, f[0], f[1] - 2, 1.2, 1.6, '#ffd36a');
    flagSmall(c, -10, 2, col);
    return;
  }
  const h = 14 + Math.min(e, 3);
  const fx = cub(c, 0.62, 0.46, h, st.top, st.wl, st.wr, 0.15, -0.15);
  faceLines(c, fx.L, h, e === 1 ? 3 : 2.6, 'rgba(40,25,10,0.22)'); faceLines(c, fx.R, h, e === 1 ? 3 : 2.6, 'rgba(20,10,5,0.25)');
  if (e === 2) { // half timbering
    for (const f of [fx.L, fx.R]) { for (const u of [0, 0.5, 1]) { const p = f(u, 0), q = f(u, h); L(c, p[0], p[1], q[0], q[1], '#4a3020', 1.2); } const a = f(0, h * 0.5), b = f(1, h * 0.5); L(c, a[0], a[1], b[0], b[1], '#4a3020', 1); const d1 = f(0, 0), d2 = f(0.5, h * 0.5); L(c, d1[0], d1[1], d2[0], d2[1], '#4a3020', 0.9); }
  }
  sDoor(c, fx.R, 0.35, 0.3, Math.min(9, h * 0.62), e);
  sWin(c, fx.L, 0.2, h * 0.42, 0.18, h * 0.3, e); sWin(c, fx.L, 0.62, h * 0.42, 0.18, h * 0.3, e);
  if (e === 4) { cub(c, 0.62, 0.46, 2, null, '#e8e4dc', '#c8c4bc', 0.15, -0.15, h); }
  const rc = e === 4 ? ['#5a5a5a', '#404040'] : e === 5 ? ['#bfeaf2', '#7ccbd9'] : [st.rl, st.rr];
  if (e === 5) { cub(c, 0.62, 0.46, 3, '#f6f9fc', '#dfe7ee', '#c3cfda', 0.15, -0.15, h); const t = W(0.15, -0.15, h + 3); E(c, t[0], t[1] - 4, 10, 6, '#7fe0f0', 'rgba(255,255,255,0.7)', 0.8); }
  else gable(c, 0.62, 0.46, h, 16, rc[0], rc[1], 0.15, -0.15, 0.1, e === 1 ? 'rgba(90,30,10,0.3)' : null);
  if (e >= 1 && e <= 4) chimney(c, -0.1, -0.35, h + 4, e);
  if (e >= 3) { const p = fx.L(0.4, h * 0.38); P(c, [[p[0] - 1, p[1]], [p[0] + 12, p[1] + 6], [p[0] + 12, p[1] + 8], [p[0] - 1, p[1] + 2]], '#7a5232'); for (let i = 0; i < 4; i++) C(c, p[0] + 1 + i * 3, p[1] + 0.5 + i * 1.5, 1, ['#e0584a', '#f2c84a', '#d07ad8', '#fff'][i]); }
  flagSmall(c, W(0.62, 0.2)[0], W(0.62, 0.2)[1], col);
}
function drawStore(c, e, ci) {
  const st = BSTYLE[e], col = COLORS[ci].c;
  castShadow(c, 44, 22, 22, 0.3);
  pad(c, 0.95, 0.95, e >= 4 ? 'rgba(120,124,130,0.6)' : 'rgba(125,100,62,0.55)');
  if (e === 0) { // open shed on posts with goods under it
    const posts = [[-0.7, -0.45], [0.7, -0.45], [-0.7, 0.45], [0.7, 0.45]];
    logs(c, -0.35, -0.1, 7); for (let i = 0; i < 3; i++) sack(c, 0.25 + i * 0.16, 0.05 - i * 0.12, '#b89a6a');
    const sp = W(0.45, -0.25); for (let i = 0; i < 6; i++) C(c, sp[0] + (i % 3) * 3 - 3, sp[1] - Math.floor(i / 3) * 2.5, 2.2, '#8f8a80');
    for (const [x, y] of posts) { const p = W(x, y, 0); L(c, p[0], p[1], p[0], p[1] - 14, '#5a3d1a', 2.4); }
    gable(c, 0.72, 0.48, 14, 12, '#c9a86a', '#a88a40', 0, 0, 0.12, 'rgba(110,80,20,0.4)');
    const b = W(0.75, 0.75); E(c, b[0], b[1] - 3, 5, 3, '#a07a48', '#5a3d1a', 0.6); for (let i = 0; i < 3; i++) C(c, b[0] - 2 + i * 2, b[1] - 5, 1.3, '#c0392b');
    flagSmall(c, W(-0.8, 0.6)[0], W(-0.8, 0.6)[1], col);
    return;
  }
  const h = 16 + Math.min(e, 3);
  const wl = e === 4 ? '#8a8e94' : e === 1 ? '#c8a878' : shade(st.wl, -0.05), wr = e === 4 ? '#6a6e74' : e === 1 ? '#a48654' : shade(st.wr, -0.05);
  const fx = cub(c, 0.86, 0.5, h, st.top, wl, wr, -0.05, -0.15);
  if (e === 4) { faceLines(c, fx.L, h, 0.07, 'rgba(0,0,0,0.18)', true); faceLines(c, fx.R, h, 0.12, 'rgba(0,0,0,0.2)', true); }
  else { faceLines(c, fx.L, h, 0.09, 'rgba(40,25,10,0.28)', true); faceLines(c, fx.R, h, 0.16, 'rgba(20,10,5,0.3)', true); }
  // big double door on the gable end with an X brace
  const d0 = 0.22, dw = 0.56, dh = h * 0.78;
  quad(c, fx.R, d0 - 0.03, 0, dw + 0.06, dh + 1.4, '#4a3420');
  quad(c, fx.R, d0, 0, dw, dh, e === 5 ? '#2fb7d0' : '#2a1808');
  if (e < 4) { quad(c, fx.R, d0, 0, dw * 0.22, dh, '#7a5232'); const a = fx.R(d0, 0.5), b = fx.R(d0 + dw * 0.22, dh - 0.5); L(c, a[0], a[1], b[0], b[1], '#4a3020', 0.8); }
  else for (let v = 1.5; v < dh; v += 1.6) { const a = fx.R(d0, v), b = fx.R(d0 + dw, v); L(c, a[0], a[1], b[0], b[1], 'rgba(255,255,255,0.18)', 0.6); }
  sWin(c, fx.L, 0.15, h * 0.6, 0.12, h * 0.2, e); sWin(c, fx.L, 0.72, h * 0.6, 0.12, h * 0.2, e);
  if (e === 5) { cub(c, 0.86, 0.5, 2, '#f6f9fc', '#dfe7ee', '#c3cfda', -0.05, -0.15, h); const t = W(-0.05, -0.15, h + 2); E(c, t[0], t[1], 22, 8, 'rgba(95,212,230,0.35)'); }
  else gable(c, 0.86, 0.5, h, 13, e === 4 ? '#7d858d' : st.rl, e === 4 ? '#5f666d' : st.rr, -0.05, -0.15, 0.1);
  // goods outside: crates, sacks, barrels
  crate(c, 0.82, 0.62, 0.12, '#a07a48'); crate(c, 0.62, 0.8, 0.1, '#8a6438');
  sack(c, -0.35, 0.62, '#cdb88c'); sack(c, -0.18, 0.7, '#bfa878'); sack(c, -0.5, 0.75, '#d4c094');
  barrel(c, 0.3, 0.75); barrel(c, 0.45, 0.82);
  if (e >= 3) { const p = W(-0.75, 0.55, 0); c.fillStyle = '#c9a050'; c.fillRect(p[0] - 1, p[1] - 12, 2, 12); L(c, p[0], p[1] - 12, p[0] + 8, p[1] - 8, '#5a5a5a', 1); }
  const sg = fx.L(0.45, h * 0.88); P(c, [[sg[0] - 6, sg[1] - 2], [sg[0] + 6, sg[1] + 1], [sg[0] + 6, sg[1] - 3], [sg[0] - 6, sg[1] - 6]], col, 'rgba(0,0,0,0.4)', 0.5);
}
function drawBarn(c, e, ci) {
  const col = COLORS[ci].c;
  castShadow(c, 34, 17, 22, 0.3);
  pad(c, 0.95, 0.95, 'rgba(120,95,55,0.5)');
  hay(c, 0.6, 0.65); hay(c, 0.78, 0.48); hay(c, 0.68, 0.52);
  if (e === 0) { // granary on stilts
    for (const [x, y] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) { const p = W(x, y, 0); L(c, p[0], p[1], p[0], p[1] - 8, '#5a3d1a', 2.2); }
    cub(c, 0.38, 0.38, 9, '#a98457', '#9a7650', '#755738', 0, 0, 8);
    const t = W(0, 0, 17); c.save(); c.translate(t[0], t[1] + 17 - 17); c.restore();
    c.save(); const p = W(0, 0, 0); c.translate(p[0], p[1]); roof(c, BSTYLE[0], 24, 12, 17, 1.05, 1.05, 18); c.restore();
    const b = W(-0.6, 0.55); E(c, b[0], b[1] - 3, 5, 3, '#a07a48', '#5a3d1a', 0.6); for (let i = 0; i < 4; i++) C(c, b[0] - 3 + i * 2, b[1] - 5, 1.1, '#e8c64e');
    flagSmall(c, W(-0.7, -0.2)[0], W(-0.7, -0.2)[1], col);
    return;
  }
  const h = 15, wl = e >= 4 ? '#c8ccd2' : '#a8402c', wr = e >= 4 ? '#9aa0a8' : '#86301e';
  const fx = cub(c, 0.62, 0.52, h, null, wl, wr, -0.1, -0.1);
  faceLines(c, fx.L, h, 0.1, 'rgba(30,10,5,0.3)', true); faceLines(c, fx.R, h, 0.12, 'rgba(30,10,5,0.3)', true);
  // white trim and the big barn door
  for (const f of [fx.L, fx.R]) { const a = f(0, h), b = f(1, h); L(c, a[0], a[1], b[0], b[1], '#f2ead8', 1); }
  quad(c, fx.R, 0.25, 0, 0.5, h * 0.75, e >= 4 ? '#5a6068' : '#6a2214', '#f2ead8');
  { const a = fx.R(0.25, 0), b = fx.R(0.75, h * 0.75), a2 = fx.R(0.75, 0), b2 = fx.R(0.25, h * 0.75); L(c, a[0], a[1], b[0], b[1], '#f2ead8', 0.9); L(c, a2[0], a2[1], b2[0], b2[1], '#f2ead8', 0.9); }
  sWin(c, fx.L, 0.4, h * 0.55, 0.2, h * 0.25, Math.min(e, 2));
  // gambrel-ish roof: steep lower gable + shallow top
  gable(c, 0.62, 0.52, h, 17, e >= 4 ? '#6a7078' : '#5a4a3a', e >= 4 ? '#50565e' : '#463828', -0.1, -0.1, 0.1);
  if (e >= 2) { // silo
    const p = W(-0.62, 0.45, 0), sh = 26 + e * 2;
    const g = c.createLinearGradient(p[0] - 7, 0, p[0] + 7, 0); g.addColorStop(0, e >= 4 ? '#e8ecf0' : '#c8b8a0'); g.addColorStop(1, e >= 4 ? '#9aa0a8' : '#8a7a62');
    c.fillStyle = g; c.fillRect(p[0] - 7, p[1] - sh, 14, sh); E(c, p[0], p[1], 7, 3.5, shade(e >= 4 ? '#9aa0a8' : '#8a7a62', -0.1));
    for (let v = 5; v < sh; v += 5) { c.beginPath(); c.ellipse(p[0], p[1] - v, 7, 3.5, 0, 0, Math.PI); c.strokeStyle = 'rgba(0,0,0,0.15)'; c.lineWidth = 0.6; c.stroke(); }
    c.beginPath(); c.ellipse(p[0], p[1] - sh, 7, 3.5, 0, Math.PI, 0); c.lineTo(p[0], p[1] - sh - 8); c.closePath(); c.fillStyle = e >= 4 ? '#b8c0c8' : '#7a3a28'; c.fill();
  }
  flagSmall(c, W(0.55, -0.3)[0], W(0.55, -0.3)[1], col);
}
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
function drawMarket(c, e, ci) {
  const st = BSTYLE[e], col = COLORS[ci].c;
  castShadow(c, 34, 17, 18, 0.28);
  pad(c, 0.95, 0.95, e >= 4 ? 'rgba(140,144,150,0.6)' : 'rgba(170,150,110,0.6)');
  const h = 11 + Math.min(e, 3);
  const fx = cub(c, 0.42, 0.42, h, st.top, st.wl, st.wr, -0.35, -0.35);
  sWin(c, fx.R, 0.2, h * 0.45, 0.22, h * 0.3, e); sDoor(c, fx.L, 0.55, 0.3, h * 0.6, e);
  if (e === 5) roof(c, st, 0, 0, 0, 0, 0, 0); else gable(c, 0.42, 0.42, h, 9, st.rl, st.rr, -0.35, -0.35, 0.08);
  // three striped stalls with goods
  const stalls = [[0.45, -0.45, '#c0392b'], [0.5, 0.15, '#2c6e9b'], [-0.1, 0.55, '#e0a030']];
  for (const [x, y, sc] of stalls) {
    cub(c, 0.2, 0.16, 5, '#8a6438', '#a07a48', '#7a5232', x, y);
    for (const [px, py] of [[-0.2, 0.16], [0.2, 0.16], [0.2, -0.16]]) { const p = W(x + px, y + py, 0); L(c, p[0], p[1], p[0], p[1] - 13, '#5a3d1a', 1); }
    const A = (u, v, z) => W(x + u, y + v, z);
    const aw = [A(-0.24, -0.2, 13), A(0.24, -0.2, 13), A(0.24, 0.22, 10), A(-0.24, 0.22, 10)];
    P(c, aw, sc, 'rgba(0,0,0,0.35)', 0.5);
    for (let k = 1; k < 4; k += 2) { const t0 = -0.24 + 0.12 * k; P(c, [A(t0, -0.2, 13), A(t0 + 0.12, -0.2, 13), A(t0 + 0.12, 0.22, 10), A(t0, 0.22, 10)], '#f4efe2'); }
    const g = W(x, y, 5); for (let i = 0; i < 4; i++) C(c, g[0] - 4 + i * 2.6, g[1] - 1 - (i % 2), 1.4, ['#e0584a', '#f2c84a', '#7ab43a', '#d07a2a'][(i + x * 10) & 3]);
  }
  barrel(c, 0.75, 0.6); sack(c, 0.15, 0.85, '#cdb88c');
  flag(c, W(-0.75, -0.1)[0], W(-0.75, -0.1)[1], 22, col);
}
function drawWonder(c, e, ci, lv) {
  const st = BSTYLE[e], col = COLORS[ci].c;
  castShadow(c, 80, 40, 90, 0.35);
  pad(c, 1.45, 1.45, 'rgba(190,175,140,0.7)');
  const tiers = [[1.3, 14], [1.0, 14], [0.72, 14], [0.45, 12]];
  let z = 0;
  const stone = e >= 4 ? ['#e8e4dc', '#c8c4bc', '#a8a49c'] : e === 5 ? ['#f6f9fc', '#dfe7ee', '#b8c6d4'] : ['#d8c49a', '#bfa878', '#9a8458'];
  for (const [r, h] of tiers) { const fx = cub(c, r, r, h, stone[0], stone[1], stone[2], 0, 0, z); faceLines(c, fx.L, h, 3.5, 'rgba(60,40,20,0.22)'); faceLines(c, fx.R, h, 3.5, 'rgba(40,25,10,0.25)'); z += h; }
  // stairs up the front
  for (let i = 0; i < 12; i++) { const p = W(0.3 + 1.0 * (1 - i / 12), 0.3 + 1.0 * (1 - i / 12), i * 4.5); c.fillStyle = 'rgba(80,60,30,0.25)'; c.fillRect(p[0] - 5, p[1] - 1, 10, 1.4); }
  // shrine on top with a glowing crown
  cub(c, 0.25, 0.25, 12, '#f2d27a', '#d8b050', '#b08a30', 0, 0, z);
  const t = W(0, 0, z + 12);
  P(c, [[t[0] - 8, t[1]], [t[0], t[1] - 22], [t[0] + 8, t[1]]], e === 5 ? '#57e8ff' : '#e8c048', 'rgba(90,60,10,0.6)', 0.6);
  C(c, t[0], t[1] - 24, 3.5, e === 5 ? '#c8fbff' : '#fff3c0');
  flag(c, W(1.2, -1.2)[0], W(1.2, -1.2)[1], 30, col); flag(c, W(-1.2, 1.2)[0], W(-1.2, 1.2)[1], 30, col);
}

function drawBuilding(c, t, e, ci, s, lv) {
  const st = BSTYLE[e], col = COLORS[ci].c;
  const a = s * HW * 0.86, b = s * HH * 0.86;
  // ground shadow & foundation
  if (t === 'farm') { drawBarn(c, e, ci); return; }
  if (t === 'house') { drawHouse(c, e, ci); return; }
  if (t === 'store') { drawStore(c, e, ci); return; }
  if (t === 'market') { drawMarket(c, e, ci); return; }
  if (t === 'dock') { drawDock(c, e, ci); return; }
  if (t === 'wall' || t === 'gate') { drawWall(c, t, e, ci); return; }
  if (t === 'temple') { drawTemple(c, e, ci); return; }
  if (t === 'fort') { drawFort(c, e, ci); return; }
  if (t === 'spaceport') { drawSpaceport(c, e, ci); return; }
  if (t === 'univ' || t === 'hosp') { drawSchool(c, t, e, ci); return; }
  if (t === 'spyh') { drawSpyHouse(c, e, ci); return; }
  if (t === 'wonder') { drawWonder(c, e, ci, lv); return; }
  castShadow(c, a, b, { tc: 62, house: 32, store: 32, bar: 44, fac: 46, tower: 78 }[t] || 36, 0.3);
  const pad = c.createRadialGradient(0, 0, a * 0.5, 0, 0, a * 1.35);
  pad.addColorStop(0, 'rgba(120,95,60,0.45)'); pad.addColorStop(1, 'rgba(120,95,60,0)');
  c.save(); c.scale(1, 0.5); C(c, 0, 0, a * 1.35, pad); c.restore();
  P(c, [[-a - 2, 0], [0, b + 2], [a + 2, 0], [0, -b - 2]], e >= 4 ? '#8c9096' : e >= 2 ? '#8a8172' : '#7a6448', 'rgba(0,0,0,0.3)', 0.8);
  const win1 = e === 5 ? '#38d7f0' : e >= 3 ? '#3b4a5a' : '#2a1d12';
  if (t === 'tower') {
    const h = 54;
    box(c, a * 0.85, b * 0.85, h, st.top, st.wl, st.wr);
    wallTex(c, a * 0.85, b * 0.85, h, e, 0); win(c, 'l', a * 0.85, b * 0.85, 0.38, 30, 0.24, 8, e); win(c, 'r', a * 0.85, b * 0.85, 0.38, 30, 0.24, 8, e); win(c, 'r', a * 0.85, b * 0.85, 0.38, 14, 0.24, 7, e);
    if (e <= 2) { crenel(c, a * 0.85, b * 0.85, h, st.wl); }
    else if (e === 3) roof(c, st, a * 0.85, b * 0.85, h, 1.15, 1.15, 16);
    else if (e === 4) { box(c, a * 0.4, b * 0.4, 6, '#cccccc', '#999999', '#777777', -h); C(c, 0, -h - 9, 2.5, '#fff3a0'); }
    else { L(c, 0, -h, 0, -h - 18, '#c8d3de', 2); C(c, 0, -h - 20, 4, '#57e8ff'); C(c, 0, -h - 20, 2, '#fff'); }
    if (lv) { // upgrade: platform with a heavier weapon on top
      const top = -h - (e === 3 ? 6 : 1);
      L(c, -a * 0.85, -h + 6, 0, b * 0.85 - h + 6, col, 2); L(c, 0, b * 0.85 - h + 6, a * 0.85, -h + 6, shade(col, -0.3), 2);
      if (lv === 1) { L(c, -6, top - 4, 7, top - 7, '#5a3d22', 2.2); L(c, 4, top - 11, 5, top - 1, '#3a2a1a', 1.4); }
      else if (lv === 2) { E(c, 0, top - 2, 6, 3, '#4a3a2a'); c.save(); c.translate(-2, top - 5); c.rotate(-0.25); c.beginPath(); c.roundRect(0, -2.4, 14, 4.8, 2.2); c.fillStyle = '#2a2a2a'; c.fill(); c.restore(); }
      else { c.save(); c.translate(-6, top - 6); c.rotate(-0.4); P(c, [[0, 0], [14, 0], [14, -7], [0, -7]], e >= 5 ? '#dfe6ee' : '#4d5640', 'rgba(0,0,0,0.6)', 0.6); for (let i = 0; i < 3; i++) C(c, 14, -1.5 - i * 2.2, 0.9, e >= 5 ? '#57e8ff' : '#d33'); c.restore(); }
    }
    flag(c, 0, -h - (e === 3 ? 16 : 2), 14, col);
    return;
  }
  let h = { tc: 30, house: 15, store: 16, bar: 22, fac: 24 }[t] || 18;
  if (e === 0 && t === 'house') h = 9;
  box(c, a, b, h, st.top, st.wl, st.wr);
  wallTex(c, a, b, h, e, 0);
  // door with frame
  door(c, a, b, Math.min(12, h * 0.62), e);
  // windows
  const nw = s === 3 ? 3 : 2;
  if (e >= 1) for (let i = 0; i < nw; i++) { win(c, 'l', a, b, 0.15 + i * 0.75 / nw, h * 0.42, 0.12, h * 0.3, e); if (i !== 1) win(c, 'r', a, b, 0.1 + i * 0.32, h * 0.42, 0.1, h * 0.3, e); }
  // roofs & extras
  let top = h;
  if (t === 'tc') {
    if (e === 2) { crenel(c, a, b, h, st.wl); }
    const a2 = a * 0.55, b2 = b * 0.55, h2 = 20;
    c.save(); c.translate(0, -h); box(c, a2, b2, h2, st.top, shade(st.wl, 0.05), shade(st.wr, 0.05)); wallTex(c, a2, b2, h2, e, 0); win(c, 'l', a2, b2, 0.3, 7, 0.25, 8, e); win(c, 'r', a2, b2, 0.3, 7, 0.25, 8, e); c.restore();
    top = h + h2;
    c.save(); c.translate(0, -h); roofShift(c, st, a2, b2, h2, e); c.restore();
    if (e === 2) { for (const [x, y] of [[-a, 0], [a, 0], [0, b]]) { c.save(); c.translate(x, y); box(c, 6, 3, h + 12, st.top, st.wl, st.wr); P(c, [[-7, -h - 12], [0, -h - 12 + 4], [7, -h - 12], [0, -h - 28]], st.rl); c.restore(); } }
    if (e === 0) { L(c, -a - 4, 4, -a - 4, -26, '#6b4a2b', 3); for (let i = 0; i < 3; i++) C(c, -a - 4, -10 - i * 7, 3, ['#c0392b', '#e8b84a', '#2c6e9b'][i]); }
    if (e === 4) { for (let i = 0; i < 3; i++) { const p = fr_(a, b, 0.2 + i * 0.3, 0); L(c, p[0], p[1], p[0], p[1] - h + 2, '#e8e4dc', 2.4); } }
    flag(c, 0, -top - (e === 0 ? 30 : e === 5 ? 18 : e === 2 || e === 3 ? 20 : 4), 16, col);
    return;
  }
  roof(c, st, a, b, h, st.roof === 'cone' ? 0.88 : 1.12, st.roof === 'cone' ? 0.88 : 1.12, st.roof === 'cone' ? 20 + s * 12 : 14 + s * 6);
  if (t === 'bar') {
    // training yard in front: fence, straw dummies and a target
    fencePosts(c, [[0.45, 1.45], [1.45, 1.45], [1.45, 0.45]], '#6a4a2a');
    for (const [x, y] of [[1.05, 1.1], [1.25, 0.8]]) { const q = W(x, y, 0); L(c, q[0], q[1], q[0], q[1] - 9, '#6a4a2a', 1.4); E(c, q[0], q[1] - 9, 2.6, 3.2, '#d8b860', '#8a6a20', 0.5); L(c, q[0] - 4, q[1] - 8, q[0] + 4, q[1] - 8, '#6a4a2a', 1.2); }
    { const q = W(0.8, 1.3, 0); C(c, q[0], q[1] - 6, 4, '#f2ead8', '#8a2a1a', 1); C(c, q[0], q[1] - 6, 2, '#c0392b'); L(c, q[0], q[1] - 2, q[0], q[1], '#6a4a2a', 1); }
    flag(c, -a * 0.6, -h + 2, 26, col);
    const p = fl(a, b, 0.75, 0); L(c, p[0] - 8, p[1] + 10, p[0] - 8, p[1] - 2, '#6b4a2b', 1.6); C(c, p[0] - 8, p[1] - 4, 2.5, '#c9a86a');
    L(c, p[0] - 14, p[1] + 8, p[0] - 10, p[1] - 6, '#888', 1.2); L(c, p[0] - 12, p[1] + 9, p[0] - 7, p[1] - 5, '#888', 1.2);
  } else if (t === 'fac') {
    { // tall stack and a lifting crane so the workshop reads at a glance
      const q = W(-0.9, -0.6, h); const sh = e >= 3 ? 34 : 20;
      cub(c, 0.13, 0.13, sh, '#5a4a40', e >= 3 ? '#8a5040' : '#7a6a5a', e >= 3 ? '#6a3a2a' : '#5a4a3a', -0.9, -0.6, h - 2);
      const k = W(1.1, -0.9, 0); L(c, k[0], k[1], k[0], k[1] - 40, '#8a6a3a', 2.2); L(c, k[0], k[1] - 40, k[0] - 26, k[1] - 28, '#8a6a3a', 1.8); L(c, k[0] - 22, k[1] - 30, k[0] - 22, k[1] - 14, '#444', 0.8); P(c, [[k[0] - 25, k[1] - 14], [k[0] - 19, k[1] - 14], [k[0] - 20, k[1] - 10], [k[0] - 24, k[1] - 10]], '#7a5232');
      for (let i = 0; i < 3; i++) { const g = W(1.0 - i * 0.25, 1.2, 0); C(c, g[0], g[1] - 4, 4, '#5a4a3a', '#2a2018', 0.8); C(c, g[0], g[1] - 4, 1.2, '#2a2018'); }
    }
    win(c, 'r', a, b, 0.12, 0, 0.3, h * 0.72, '#241c14'); for (let k = 1; k < 5; k++) { const p1 = fr_(a, b, 0.12, h * 0.72 * k / 5), p2 = fr_(a, b, 0.42, h * 0.72 * k / 5); L(c, p1[0], p1[1], p2[0], p2[1], 'rgba(255,255,255,0.08)', 0.6); }
    if (e >= 3) { const p = fl(a, b, 0.3, h); c.fillStyle = '#5a4a40'; c.fillRect(p[0] - 3, p[1] - 24, 6, 20); }
    else { const p = fl(a, b, 0.6, 0); P(c, [[p[0] - 10, p[1] + 6], [p[0] - 2, p[1] + 6], [p[0] - 3, p[1] + 2], [p[0] - 9, p[1] + 2]], '#3a3a3a'); }
    if (e === 5) C(c, 0, -h - 6, 5, '#57e8ff');
    flag(c, a * 0.5, -h + 4, 18, col);
  } else if (t === 'store') {
    const p = fl(a, b, 0.6, 0);
    P(c, [[p[0] - 12, p[1] + 8], [p[0] - 5, p[1] + 11], [p[0] - 5, p[1] + 5], [p[0] - 12, p[1] + 2]], '#a07a48', '#5a3d1a', 0.6);
    E(c, p[0] - 1, p[1] + 9, 3, 1.5, '#7a5232'); c.fillStyle = '#7a5232'; c.fillRect(p[0] - 4, p[1] + 2, 6, 7); E(c, p[0] - 1, p[1] + 2, 3, 1.5, '#9a6a42');
    flag(c, a * 0.3, -h - 6, 12, col);
  } else if (t === 'house') {
    if (e === 4) { const p = fr_(a, b, 0.7, h); c.fillStyle = '#6a3a28'; c.fillRect(p[0] - 2, p[1] - 14, 4, 10); }
    const p = fl(a, b, 0.5, 2); P(c, [[p[0] - 1, p[1]], [p[0] + 4, p[1] + 2], [p[0] + 4, p[1] - 2], [p[0] - 1, p[1] - 4]], col);
  }
}
function roofShift(c, st, a, b, h, e) {
  roof(c, st, a, b, h, e === 0 ? 1.1 : 1.15, e === 0 ? 1.1 : 1.15, e === 0 ? 40 : e === 5 ? 20 : 22);
}
function drawFarm(c, e, ci, s, stage) {
  stage = stage == null ? 2 : stage;
  const a = s * HW * 0.95, b = s * HH * 0.95;
  const soil = c.createLinearGradient(-a, -b, a, b); soil.addColorStop(0, '#8a6238'); soil.addColorStop(1, '#5e4022');
  P(c, [[-a, 0], [0, b], [a, 0], [0, -b]], soil, '#4a3018', 1);
  grain(c, [[-a, 0], [0, b], [a, 0], [0, -b]], 0.5);
  const rows = 7, ripe = e >= 3 || stage >= 2;
  for (let i = 1; i < rows; i++) {
    const u = i / rows;
    const p1 = [-a + a * u, -b * u], p2 = [a * u, b - b * u];
    L(c, p1[0], p1[1] + 1.2, p2[0], p2[1] + 1.2, 'rgba(40,25,10,0.45)', 1.6); // furrow
    const n = 9;
    for (let k = 1; k < n; k++) {
      const t = k / n, x = p1[0] + (p2[0] - p1[0]) * t, y = p1[1] + (p2[1] - p1[1]) * t;
      const hh = [1.6, 3.5, 5.5][stage];
      if (ripe && stage >= 2) { L(c, x, y, x - 0.6, y - hh, '#b89a38', 1); E(c, x - 0.8, y - hh - 1, 1.1, 2, '#e8c64e'); }
      else { L(c, x - 1.2, y, x - 1.8, y - hh, '#4f8f2c', 1.1); L(c, x, y, x + 0.6, y - hh * 1.1, '#6aa83a', 1.1); L(c, x + 1, y, x + 1.8, y - hh * 0.8, '#4f8f2c', 1); }
    }
  }
  // fence
  for (let i = 0; i <= 8; i++) { const u = i / 8; const p = [-a + a * u, b * u]; L(c, p[0], p[1], p[0], p[1] - 5, '#5a3d1a', 1.3); const q = [a * u, b - b * u]; L(c, q[0], q[1], q[0], q[1] - 5, '#5a3d1a', 1.3); }
  L(c, -a, -3.5, 0, b - 3.5, '#8a6238', 1); L(c, 0, b - 3.5, a, -3.5, '#8a6238', 1);
  L(c, -a, -1.8, 0, b - 1.8, '#7a5230', 0.8); L(c, 0, b - 1.8, a, -1.8, '#7a5230', 0.8);
  if (e >= 4) { c.save(); c.translate(-a * 0.55, -b * 0.15); box(c, 5, 2.5, 7, '#d9d0c0', '#c93a2a', '#a02a1c'); c.restore(); }
  else flagSmall(c, -a * 0.6, -b * 0.2, COLORS[ci].c);
}
function flagSmall(c, x, y, col) { L(c, x, y, x, y - 10, '#3a2a1a', 1); P(c, [[x, y - 10], [x + 6, y - 8.5], [x, y - 7]], col); }
function bldSprite(t, e, ci, constructing, lv) {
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
function iconURL(kind, key, ci, big) {
  const ep = G && G.players[ci] ? G.players[ci].e : 0, k = kind + key + ci + (kind === 'b' ? '_' + ep : '') + (big ? 'B' : '');
  if (ICONS.has(k)) return ICONS.get(k);
  const Z = big ? 3 : 1, c = document.createElement('canvas'); c.width = 96 * Z; c.height = 96 * Z;
  const x = c.getContext('2d');
  let s;
  if (kind === 'u') s = unitSprite(key, ci, 'idle', 0);
  else if (kind === 'b') s = bldSprite(key, G && G.players[ci] ? G.players[ci].e : 0, ci, false);
  else if (kind === 'e') { s = bldSprite('tc', key, ci, false); }
  const sc = Math.min(88 * Z / s.w, 88 * Z / s.h);
  x.drawImage(s.c, 48 * Z - s.w * sc / 2, 48 * Z - s.h * sc / 2, s.w * sc, s.h * sc);
  const url = c.toDataURL();
  ICONS.set(k, url);
  return url;
}
