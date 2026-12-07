// 電球の絵（色と形の二重符号）。同じ絵を何度も描くので、色・大きさ・状態ごとに画像を作って使い回す。
import { COLOR_INFO } from './logic.js';

const cache = new Map();

function shapePath(ctx, shape, cx, cy, r) {
  ctx.beginPath();
  if (shape === 'circle') ctx.arc(cx, cy, r, 0, Math.PI * 2);
  else if (shape === 'diamond') { ctx.moveTo(cx, cy - r * 1.08); ctx.lineTo(cx + r * 1.0, cy); ctx.lineTo(cx, cy + r * 1.08); ctx.lineTo(cx - r * 1.0, cy); ctx.closePath(); }
  else if (shape === 'triangle') { const h = r * 1.12; ctx.moveTo(cx, cy - h); ctx.lineTo(cx + h * 1.0, cy + h * 0.78); ctx.lineTo(cx - h * 1.0, cy + h * 0.78); ctx.closePath(); }
  else if (shape === 'square') { const q = r * 0.86; const k = r * 0.22; ctx.roundRect ? ctx.roundRect(cx - q, cy - q, q * 2, q * 2, k) : ctx.rect(cx - q, cy - q, q * 2, q * 2); }
  else if (shape === 'star') {
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r * 0.5 : r * 1.12; const x = cx + Math.cos(a) * rr; const y = cy + Math.sin(a) * rr; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.closePath();
  }
}

function lighten(hex, t) {
  const n = parseInt(hex.slice(1), 16); const r = (n >> 16) & 255; const g = (n >> 8) & 255; const b = n & 255;
  const f = (v) => Math.round(v + (255 - v) * t);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
function darken(hex, t) {
  const n = parseInt(hex.slice(1), 16); const r = (n >> 16) & 255; const g = (n >> 8) & 255; const b = n & 255;
  const f = (v) => Math.round(v * (1 - t));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

// kind: 'lit' | 'rust' | 'ghost' | 'flash'
export function bulb(ch, size, kind = 'lit') {
  const key = `${ch}|${size}|${kind}`;
  if (cache.has(key)) return cache.get(key);
  const pad = Math.ceil(size * 0.35);
  const W = size + pad * 2;
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, W) : Object.assign(document.createElement('canvas'), { width: W, height: W });
  const ctx = cv.getContext('2d');
  const info = COLOR_INFO[ch.toUpperCase()];
  const cx = W / 2; const cy = W / 2; const r = size * 0.4;
  if (kind === 'ghost') {
    ctx.setLineDash([size * 0.12, size * 0.09]);
    ctx.lineWidth = Math.max(1.5, size * 0.07);
    ctx.strokeStyle = info.hex;
    ctx.globalAlpha = 0.85;
    shapePath(ctx, info.shape, cx, cy, r);
    ctx.stroke();
  } else {
    const flash = kind === 'flash';
    const rust = kind === 'rust';
    // 光のにじみ
    if (!rust) {
      ctx.save();
      ctx.shadowColor = flash ? '#fff' : info.hex; ctx.shadowBlur = size * (flash ? 0.6 : 0.32);
      shapePath(ctx, info.shape, cx, cy, r); ctx.fillStyle = info.hex; ctx.fill();
      ctx.restore();
    }
    // ガラスの胴
    const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.15);
    if (flash) { g.addColorStop(0, '#fff'); g.addColorStop(1, lighten(info.hex, 0.6)); }
    else if (rust) { g.addColorStop(0, darken(info.hex, 0.25)); g.addColorStop(1, darken(info.hex, 0.7)); }
    else { g.addColorStop(0, lighten(info.hex, 0.75)); g.addColorStop(0.45, info.hex); g.addColorStop(1, darken(info.hex, 0.45)); }
    shapePath(ctx, info.shape, cx, cy, r); ctx.fillStyle = g; ctx.fill();
    // ネオン管の縁
    ctx.lineWidth = Math.max(1.2, size * 0.06);
    ctx.strokeStyle = rust ? '#6b3d1f' : lighten(info.hex, 0.55);
    shapePath(ctx, info.shape, cx, cy, r * 0.94); ctx.stroke();
    // つや
    if (!rust) {
      ctx.globalAlpha = 0.55; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(cx - r * 0.32, cy - r * 0.38, r * 0.22, r * 0.12, -0.6, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (rust) {
      // 錆の殻：色と形は透けて見える
      ctx.save();
      shapePath(ctx, info.shape, cx, cy, r * 1.02); ctx.clip();
      for (let i = 0; i < 16; i++) {
        const a = (i * 2.399) % (Math.PI * 2); const d = r * (0.25 + ((i * 37) % 10) / 14);
        ctx.fillStyle = i % 3 ? 'rgba(150,80,35,.55)' : 'rgba(90,45,20,.6)';
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * (0.18 + (i % 4) * 0.05), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = '#c47a3b'; ctx.lineWidth = Math.max(1, size * 0.05);
      ctx.beginPath(); ctx.moveTo(cx - r * 0.5, cy - r * 0.1); ctx.lineTo(cx - r * 0.1, cy + r * 0.15); ctx.lineTo(cx + r * 0.3, cy - r * 0.2); ctx.stroke();
    }
  }
  const out = { img: cv, pad, W };
  cache.set(key, out);
  return out;
}

export function drawBulb(ctx, ch, x, y, size, kind = 'lit', alpha = 1, scale = 1) {
  const b = bulb(ch, Math.round(size), kind);
  ctx.save();
  ctx.globalAlpha = alpha;
  const w = b.W * scale;
  ctx.drawImage(b.img, x + size / 2 - w / 2, y + size / 2 - w / 2, w, w);
  ctx.restore();
}

// 濡れたガラス越しの盤面の背景（固定の絵。状態が変わったときだけ描き直す）
export function boardBackground(w, h, cell, rows, spawn, danger) {
  const cv = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0c0b12'); g.addColorStop(spawn * cell / h, '#13121b'); g.addColorStop(1, '#221d2b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // 出現の帯
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.fillRect(0, 0, w, spawn * cell);
  ctx.strokeStyle = 'rgba(255,59,78,0.35)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, spawn * cell + 0.5); ctx.lineTo(w, spawn * cell + 0.5); ctx.stroke(); ctx.setLineDash([]);
  // 列の溝（うっすら）
  for (let x = 1; x < 6; x++) { ctx.fillStyle = 'rgba(255,255,255,0.03)'; ctx.fillRect(x * cell - 0.5, spawn * cell, 1, rows * cell); }
  // 危険な列の縁取り
  for (const c of danger) {
    const gg = ctx.createLinearGradient(0, spawn * cell, 0, h);
    gg.addColorStop(0, 'rgba(255,59,78,0.28)'); gg.addColorStop(1, 'rgba(255,59,78,0.02)');
    ctx.fillStyle = gg; ctx.fillRect(c * cell + 1, spawn * cell, cell - 2, rows * cell);
  }
  // ガラスの水滴
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 26; i++) {
    const x = rnd() * w; const y = rnd() * h; const r = 1 + rnd() * 2.6;
    ctx.fillStyle = 'rgba(200,220,255,0.07)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2); ctx.fill();
  }
  // 床（路面の反射）
  const fl = ctx.createLinearGradient(0, h - cell * 0.6, 0, h);
  fl.addColorStop(0, 'rgba(39,227,224,0)'); fl.addColorStop(1, 'rgba(39,227,224,0.12)');
  ctx.fillStyle = fl; ctx.fillRect(0, h - cell * 0.6, w, cell * 0.6);
  return cv;
}

// 雨（Canvas に毎フレーム描く）
export function makeRain(canvas, density = 1) {
  const ctx = canvas.getContext('2d');
  let drops = [];
  let W = 0; let H = 0;
  function resize() {
    const r = canvas.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round((W * H) / 2600 * density);
    drops = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, l: 8 + Math.random() * 16, v: 500 + Math.random() * 500, a: 0.12 + Math.random() * 0.25 }));
  }
  function frame(dt) {
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 1;
    for (const d of drops) {
      d.y += d.v * dt; d.x -= d.v * dt * 0.18;
      if (d.y > H) { d.y = -d.l; d.x = Math.random() * (W + 40); }
      ctx.strokeStyle = `rgba(210,225,240,${d.a})`;
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + d.l * 0.18, d.y - d.l); ctx.stroke();
    }
  }
  return { resize, frame, clear: () => ctx.clearRect(0, 0, W, H) };
}
