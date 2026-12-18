// 絵：企画側の絵の素材（おもち力士の真上の姿・スイーツ・木目）と、Canvas で描く土俵・食卓のおもち。
import { COLORS, SWEETS, TUNE, BASIC_MENU } from './logic.js';

export const art = { top: null, tops: [], sweets: {}, belts: [], maple: null, ready: false };

function load(src) {
  return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
}

// 帯の赤を、その人の色に塗り替える（絵の明るさは残す）
function tint(img, hex) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  if (hex.toLowerCase() === '#e2453c') return c;
  const d = g.getImageData(0, 0, c.width, c.height); const p = d.data;
  const tr = parseInt(hex.slice(1, 3), 16); const tg = parseInt(hex.slice(3, 5), 16); const tb = parseInt(hex.slice(5, 7), 16);
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i]; const gg = p[i + 1]; const b = p[i + 2];
    if (p[i + 3] < 10) continue;
    const red = r - Math.max(gg, b);
    if (red > 60 && r > 110) {
      const k = r / 225; const spec = Math.max(0, Math.min(1, (Math.min(gg, b) - 40) / 120));
      p[i] = Math.min(255, tr * k * (1 - spec) + 255 * spec);
      p[i + 1] = Math.min(255, tg * k * (1 - spec) + 255 * spec);
      p[i + 2] = Math.min(255, tb * k * (1 - spec) + 255 * spec);
    }
  }
  g.putImageData(d, 0, 0);
  return c;
}

export async function loadArt() {
  const [top, maple, ...rest] = await Promise.all([
    load('art/char-mochi-top.webp'), load('art/bg-maple.webp'),
    ...SWEETS.map((s) => load(`art/sweet-${s.id}.webp`)),
    ...Array.from({ length: 12 }, (_, i) => load(`art/belt-${String(i + 1).padStart(2, '0')}.webp`)),
  ]);
  art.top = top; art.maple = maple;
  SWEETS.forEach((s, i) => { art.sweets[s.id] = rest[i]; });
  art.belts = [null, ...rest.slice(SWEETS.length)];
  if (top) art.tops = COLORS.map((c) => tint(top, c.hex));
  art.ready = true;
  return art;
}

// ---- 形の印（色が分からなくても見分けられるように） ----
export function shapePath(g, shape, x, y, s) {
  g.beginPath();
  if (shape === 'circle') g.arc(x, y, s, 0, Math.PI * 2);
  else if (shape === 'triangle') { g.moveTo(x, y - s * 1.15); g.lineTo(x + s * 1.05, y + s * 0.75); g.lineTo(x - s * 1.05, y + s * 0.75); g.closePath(); }
  else if (shape === 'square') g.rect(x - s * 0.85, y - s * 0.85, s * 1.7, s * 1.7);
  else { g.moveTo(x, y - s * 1.2); g.lineTo(x + s * 1.0, y); g.lineTo(x, y + s * 1.2); g.lineTo(x - s * 1.0, y); g.closePath(); }
}
export const SHAPE_CHAR = { circle: '●', triangle: '▲', square: '■', diamond: '◆' };

// ---- 食卓のおもち（正面）。S が増えるほど丸く大きい ----
export function drawMochiFront(g, w, h, { color, S = 0, mood = 'idle', bounce = 0, belt = null }) {
  g.clearRect(0, 0, w, h);
  const m = 1 + TUNE.massPerS * S;
  const base = Math.min(w, h) * 0.26;
  const grow = Math.pow(m, 0.8);
  const rx = base * grow * (1 + bounce * 0.12) * (1 + Math.min(S, 18) * 0.006);
  const ry = base * grow * (1 - bounce * 0.08);
  const cx = w / 2; const cy = h - ry - 6;
  // 影
  g.fillStyle = 'rgba(90,45,15,.28)'; g.beginPath(); g.ellipse(cx, h - 5, rx * 0.95, 4.5, 0, 0, Math.PI * 2); g.fill();
  // 手
  const hand = (sx) => { g.fillStyle = '#f7e6cf'; g.beginPath(); g.ellipse(cx + sx * rx * 0.98, cy + ry * 0.05, rx * 0.2, ry * 0.2, 0, 0, Math.PI * 2); g.fill(); };
  hand(-1); hand(1);
  // 体
  const grd = g.createRadialGradient(cx - rx * 0.35, cy - ry * 0.45, rx * 0.1, cx, cy, rx * 1.1);
  grd.addColorStop(0, '#fffaf2'); grd.addColorStop(0.6, '#f8e8d2'); grd.addColorStop(1, '#e2c6a2');
  g.fillStyle = grd; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill();
  // まげ
  const kg = g.createRadialGradient(cx - 3, cy - ry - 4, 1, cx, cy - ry + 2, ry * 0.32);
  kg.addColorStop(0, '#8a5236'); kg.addColorStop(1, '#3e2015');
  g.fillStyle = kg; g.beginPath(); g.ellipse(cx, cy - ry * 0.92, rx * 0.28, ry * 0.2, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(cx, cy - ry * 1.08, rx * 0.16, ry * 0.15, 0, 0, Math.PI * 2); g.fill();
  // まわし
  g.save(); g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.clip();
  g.fillStyle = color; g.fillRect(cx - rx, cy + ry * 0.38, rx * 2, ry * 0.34);
  g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(cx - rx, cy + ry * 0.40, rx * 2, ry * 0.07);
  g.fillStyle = color; g.fillRect(cx - rx * 0.2, cy + ry * 0.55, rx * 0.4, ry * 0.5);
  g.restore();
  // 帯コレクションの帯を付けている：まわしの前に帯の飾りを重ねる
  if (belt) {
    const bw = rx * 0.62; const bh = bw * (belt.height / belt.width);
    g.drawImage(belt, cx - bw / 2, cy + ry * 0.72 - bh * 0.5, bw, bh);
  }
  // 顔
  const ey = cy - ry * 0.12; const ex = rx * 0.3;
  g.fillStyle = '#3a2418'; g.strokeStyle = '#3a2418'; g.lineWidth = Math.max(1.6, rx * 0.06); g.lineCap = 'round';
  if (mood === 'happy') {
    for (const s of [-1, 1]) { g.beginPath(); g.arc(cx + s * ex, ey + 2, rx * 0.09, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
    g.fillStyle = '#e0614f'; g.beginPath(); g.arc(cx, ey + ry * 0.2, rx * 0.11, 0, Math.PI); g.fill();
  } else if (mood === 'sad') {
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * ex - rx * 0.08, ey); g.lineTo(cx + s * ex + rx * 0.08, ey); g.stroke(); }
    g.beginPath(); g.arc(cx, ey + ry * 0.3, rx * 0.08, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
  } else {
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * ex, ey, rx * 0.055, rx * 0.075, 0, 0, Math.PI * 2); g.fill(); }
    g.beginPath(); g.arc(cx, ey + ry * 0.12, rx * 0.07, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  }
  g.fillStyle = 'rgba(240,130,130,.45)';
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * rx * 0.52, ey + ry * 0.1, rx * 0.12, ry * 0.07, 0, 0, Math.PI * 2); g.fill(); }
  // 光
  g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.ellipse(cx - rx * 0.45, cy - ry * 0.5, rx * 0.16, ry * 0.09, -0.6, 0, Math.PI * 2); g.fill();
}

// ---- 土俵（真上から） ----
// view: { scale, cx, cy }（世界座標 → 画面）
export function drawArena(g, W, H, R, t, { pulse = 0, cup = null, menu = null } = {}) {
  // 木の卓（素材）
  if (art.maple) {
    const k = Math.max(W / art.maple.width, H / art.maple.height);
    g.drawImage(art.maple, (W - art.maple.width * k) / 2, (H - art.maple.height * k) / 2, art.maple.width * k, art.maple.height * k);
  } else { g.fillStyle = '#c98a4b'; g.fillRect(0, 0, W, H); }
  g.fillStyle = 'rgba(70,35,15,.18)'; g.fillRect(0, 0, W, H);
  const s = Math.min(W, H) / 2 / 236; const cx = W / 2; const cy = H / 2;
  // 飾りのスイーツ（土俵の外の四隅）
  const m = menu || BASIC_MENU;
  const deco = [[m[6], -1, -1], [m[4], 1, -1], [m[3], -1, 1], [m[2], 1, 1]];
  for (const [id, sx, sy] of deco) {
    const im = art.sweets[id]; if (!im) continue;
    const size = 62 * s; const k = size / Math.max(im.width, im.height);
    g.globalAlpha = 0.95; g.drawImage(im, cx + sx * 205 * s - (im.width * k) / 2, cy + sy * 205 * s - (im.height * k) / 2, im.width * k, im.height * k); g.globalAlpha = 1;
  }
  const R0 = TUNE.ringR * s;
  // 台（クッキー生地の円台）
  g.fillStyle = 'rgba(60,25,8,.35)'; g.beginPath(); g.arc(cx + 3 * s, cy + 8 * s, R0 + 22 * s, 0, Math.PI * 2); g.fill();
  const base = g.createRadialGradient(cx, cy, R0 * 0.2, cx, cy, R0 + 20 * s);
  base.addColorStop(0, '#f3d6a4'); base.addColorStop(0.85, '#e3b478'); base.addColorStop(1, '#c98f52');
  g.fillStyle = base; g.beginPath(); g.arc(cx, cy, R0 + 18 * s, 0, Math.PI * 2); g.fill();
  // 縮んだ外側（もう立てない所）を暗く
  const Rs = R * s;
  if (R < TUNE.ringR) {
    g.fillStyle = 'rgba(90,40,15,.38)'; g.beginPath(); g.arc(cx, cy, R0 + 18 * s, 0, Math.PI * 2); g.arc(cx, cy, Math.max(0, Rs), 0, Math.PI * 2, true); g.fill('evenodd');
  }
  // 土俵の面（カスタード色）
  const face = g.createRadialGradient(cx - Rs * 0.2, cy - Rs * 0.25, 2, cx, cy, Math.max(4, Rs));
  const fc = cup?.face || ['#fff1cf', '#f3d293']; // 大会ごとに土俵の面の色が変わる（見た目だけ。物理は同じ）
  face.addColorStop(0, fc[0]); face.addColorStop(1, fc[1]);
  g.fillStyle = face; g.beginPath(); g.arc(cx, cy, Math.max(0, Rs), 0, Math.PI * 2); g.fill();
  // 仕切り線
  if (Rs > 40 * s) {
    g.strokeStyle = 'rgba(120,70,35,.45)'; g.lineWidth = 3 * s; g.lineCap = 'round';
    for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(cx + sx * 22 * s, cy - 14 * s); g.lineTo(cx + sx * 22 * s, cy + 14 * s); g.stroke(); }
  }
  // 俵（ふち）：白いマシュマロの粒
  const n = Math.max(10, Math.round((Rs / s) / 6));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = cx + Math.cos(a) * Rs; const y = cy + Math.sin(a) * Rs;
    g.fillStyle = 'rgba(80,40,15,.22)'; g.beginPath(); g.ellipse(x + 1.5 * s, y + 2.5 * s, 7.5 * s, 6 * s, a, 0, Math.PI * 2); g.fill();
    const mg = g.createRadialGradient(x - 2 * s, y - 2 * s, 0.5, x, y, 8 * s);
    mg.addColorStop(0, '#ffffff'); mg.addColorStop(1, '#f1dcc4');
    g.fillStyle = mg; g.beginPath(); g.ellipse(x, y, 7.5 * s, 6 * s, a + Math.PI / 2, 0, Math.PI * 2); g.fill();
  }
  // 縮小の予告・縮小中：ふちが脈打つ
  if (pulse > 0) {
    g.strokeStyle = `rgba(226,69,60,${0.25 + 0.45 * pulse})`; g.lineWidth = (4 + 4 * pulse) * s;
    g.beginPath(); g.arc(cx, cy, Math.max(0, Rs), 0, Math.PI * 2); g.stroke();
  }
  return { s, cx, cy };
}

// 力士1人（真上から）。b: { x, y, r, ang, id }
export function drawBody(g, v, b, fx = {}) {
  const x = v.cx + b.x * v.s; const y = v.cy + b.y * v.s; const r = b.r * v.s;
  const col = COLORS[b.id];
  // かわしている間は半透明（すり抜ける）
  const ga = g.globalAlpha;
  if (b.dodgeT > 0) g.globalAlpha = ga * 0.5;
  // 影
  g.fillStyle = 'rgba(60,25,8,.3)'; g.beginPath(); g.ellipse(x + r * 0.12, y + r * 0.22, r * 1.02, r * 0.98, 0, 0, Math.PI * 2); g.fill();
  // ための輪（誰にも見える）
  if (fx.charge > 0) {
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(3, r * 0.2);
    g.beginPath(); g.arc(x, y, r * 1.42, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = fx.charge >= 1 ? '#ffffff' : col.hex; g.lineWidth = Math.max(3, r * 0.2);
    g.beginPath(); g.arc(x, y, r * 1.42, b.ang - Math.PI * fx.charge, b.ang + Math.PI * fx.charge); g.stroke();
    // 向きの矢じり
    const ax = x + Math.cos(b.ang) * r * 1.75; const ay = y + Math.sin(b.ang) * r * 1.75;
    g.fillStyle = col.hex; g.beginPath();
    g.moveTo(ax + Math.cos(b.ang) * r * 0.35, ay + Math.sin(b.ang) * r * 0.35);
    g.lineTo(ax + Math.cos(b.ang + 2.4) * r * 0.3, ay + Math.sin(b.ang + 2.4) * r * 0.3);
    g.lineTo(ax + Math.cos(b.ang - 2.4) * r * 0.3, ay + Math.sin(b.ang - 2.4) * r * 0.3);
    g.closePath(); g.fill();
  }
  g.save();
  g.translate(x, y); g.rotate(b.ang + Math.PI / 2);
  // つぶれと伸び：突進の出だしは前へ伸び、ため中は少し縮こまる
  let sx = 1; let sy = 1;
  if (fx.squash > 0) { const k = fx.squash / 0.08; sx = 1 - 0.18 * k; sy = 1 + 0.22 * k; }
  else if (fx.charge > 0) { sx = 1 + 0.06 * fx.charge; sy = 1 - 0.08 * fx.charge; }
  if (fx.shiver) g.translate((Math.random() - 0.5) * r * 0.08, 0);
  g.scale(sx, sy);
  const im = art.tops[b.id];
  if (im) {
    const k = r / 190; const w = im.width * k; const h = im.height * k;
    g.drawImage(im, -w / 2, -h * (255 / 512), w, h);
  } else {
    g.fillStyle = '#f8e8d2'; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.strokeStyle = col.hex; g.lineWidth = r * 0.25; g.beginPath(); g.arc(0, 0, r * 0.85, 0.2, Math.PI - 0.2); g.stroke();
  }
  // 帯コレクションの帯を付けている：背中の結び目に小さく
  if (fx.belt) { const bw = r * 0.62; const bh = bw * (fx.belt.height / fx.belt.width); g.drawImage(fx.belt, -bw / 2, r * 0.62 - bh / 2, bw, bh); }
  // 形の印（背中側）
  shapePath(g, col.shape, 0, r * 0.38, r * 0.2);
  g.fillStyle = col.hex; g.fill(); g.lineWidth = Math.max(1.5, r * 0.07); g.strokeStyle = '#fff'; g.stroke();
  if (fx.flash > 0) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, fx.flash / 0.06) * 0.55; g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
  g.restore();
  // 自分の目印
  if (b.id === 0 && fx.me) {
    g.fillStyle = '#fff'; g.strokeStyle = COLORS[0].hex; g.lineWidth = 2.5;
    const ty = y - r - 16; g.beginPath(); g.moveTo(x, ty + 9); g.lineTo(x - 7, ty); g.lineTo(x + 7, ty); g.closePath(); g.fill(); g.stroke();
  }
  g.globalAlpha = ga;
}

// 最後の押し出しの静止画（結果・共有）
export function drawSnapshot(g, W, H, snap, R, { label = '', cup = null } = {}) {
  g.save();
  g.clearRect(0, 0, W, H);
  const size = Math.max(W, H);
  const off = document.createElement('canvas'); off.width = size; off.height = size;
  const og = off.getContext('2d');
  const v = drawArena(og, size, size, R, 0, { cup });
  for (const b of snap) drawBody(og, v, b, { me: true });
  g.drawImage(off, (W - size) / 2, (H - size) / 2);
  if (label) {
    g.fillStyle = 'rgba(58,36,24,.8)'; g.font = `900 ${Math.round(H * 0.07)}px sans-serif`;
    const tw = g.measureText(label).width + 24; g.beginPath(); g.roundRect?.(12, 12, tw, H * 0.11, 10); g.fill();
    g.fillStyle = '#fff'; g.fillText(label, 24, 12 + H * 0.08);
  }
  g.restore();
}
