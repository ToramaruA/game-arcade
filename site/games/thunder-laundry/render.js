// 描画（Canvas2D）。状態は game.js が持ち、ここは見せ方だけ。
import { SLOTS, DRUM, handHeat } from './logic.js';

export const JUICE = {
  shakeBig: 7, // 5枚以上を一撃で乾かしたときだけ揺らす（px）
  shakeDur: 0.28,
  puff: 0.22, // 乾いた布が膨らむ時間
  collectDur: 0.42, // 籠へ吸い込まれる時間
  sparks: 10, // 1枚あたりの水しぶき
};

const IMG = {};
const SRC = {
  bg: 'art/bg-mountain.webp', drum: 'art/prop-drum.webp', sock: 'art/l-sock.webp', futon: 'art/l-futon.webp', shirt: 'art/l-shirt.webp',
  pin: 'art/l-pin.webp', basket: 'art/l-basket.webp', cheer: 'art/char-giant-cheer.webp', title: 'art/title-sky.webp',
};
export function loadArt() {
  return Promise.all(Object.entries(SRC).map(([k, src]) => new Promise((res) => {
    const im = new Image(); im.onload = () => { IMG[k] = im; res(); }; im.onerror = () => res(); im.src = src;
  }))).then(() => { makeVariants(); return IMG; });
}
export const art = IMG;

// 濡れ・焦げ・虹色の差分を作る（企画側の絵を元に、色だけ変える）
const VAR = {};
function makeVariants() {
  // 山の向こうからのぞく巨人（喜びの絵の上半分）
  if (IMG.cheer) {
    const c = document.createElement('canvas'); const sw = IMG.cheer.width; const sh = Math.round(IMG.cheer.height * 0.5);
    c.width = sw; c.height = sh; c.getContext('2d').drawImage(IMG.cheer, 0, 0, sw, sh, 0, 0, sw, sh);
    VAR.giant = c;
  }
  // 山の手前側（空を抜いた下の部分）：足を山の「向こう」に見せるため、足の上に重ねる
  if (IMG.bg) {
    const bg = IMG.bg; const y0 = Math.round(bg.height * 0.74);
    const c = document.createElement('canvas'); c.width = bg.width; c.height = bg.height - y0;
    const x = c.getContext('2d'); x.drawImage(bg, 0, y0, bg.width, c.height, 0, 0, bg.width, c.height);
    try {
      const d = x.getImageData(0, 0, c.width, c.height); const p = d.data;
      for (let i = 0; i < p.length; i += 4) { const r = p[i]; const gg = p[i + 1]; const b = p[i + 2]; if (b > 170 && b > r + 50 && b > gg + 5) p[i + 3] = 0; }
      x.putImageData(d, 0, 0);
      VAR.hills = { c, y0 };
    } catch { /* 読めない環境では足を山の手前に出す */ }
  }
  for (const k of ['sock', 'futon', 'shirt']) {
    const im = IMG[k]; if (!im) continue;
    VAR[`${k}:dry`] = im;
    VAR[`${k}:wet`] = recolor(im, (r, g, b) => [r * 0.72 + 4, g * 0.74 + 12, b * 0.82 + 48]);
    VAR[`${k}:burned`] = recolor(im, (r, g, b, x, y, w, h) => {
      const v = (r + g + b) / 3; const spot = Math.sin(x * 0.11) * Math.cos(y * 0.09) > 0.25;
      return spot ? [30, 22, 20] : [v * 0.35 + 40, v * 0.28 + 25, v * 0.2 + 15];
    });
  }
  if (IMG.sock) {
    const bands = [[235, 64, 52], [245, 150, 30], [250, 214, 50], [80, 190, 90], [60, 140, 230], [150, 90, 210]];
    VAR['sock:rainbow'] = recolor(IMG.sock, (r, g, b, x, y, w, h) => {
      const warm = r > 170 && g < 170 && b < 120; // 蜜柑色の縞だけ塗り替える
      if (!warm) return [r, g, b];
      const c = bands[Math.floor((y / h) * bands.length * 1.5) % bands.length];
      const l = (r + g) / 400;
      return [c[0] * l, c[1] * l, c[2] * l];
    });
    VAR['sock:rainbow-wet'] = recolor(VAR['sock:rainbow'], (r, g, b) => [r * 0.72 + 4, g * 0.74 + 12, b * 0.82 + 48]);
  }
}
function recolor(im, fn) {
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0);
  try {
    const d = x.getImageData(0, 0, c.width, c.height); const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 3] < 8) continue;
      const px = (i / 4) % c.width; const py = Math.floor(i / 4 / c.width);
      const o = fn(p[i], p[i + 1], p[i + 2], px, py, c.width, c.height);
      p[i] = o[0]; p[i + 1] = o[1]; p[i + 2] = o[2];
    }
    x.putImageData(d, 0, 0);
  } catch { /* 読めない環境ではそのまま */ }
  return c;
}

// ---- 配置 ----
export function layout(W, H) {
  const top = 56;
  const ropeY = Math.round(H * 0.4);
  const span = W * 0.83; const x0 = W * 0.085;
  const slotX = (i) => x0 + (span * i) / (SLOTS - 1);
  const itemW = Math.min(W * 0.14, 72);
  const dw = Math.min(W * 0.44, H * 0.24, 230);
  const drumY = H - dw * 0.62 - Math.max(10, H * 0.02);
  return {
    W, H, top, ropeY, slotX, itemW, dw, drumY,
    drumX: { L: slotX(DRUM.L), R: slotX(DRUM.R) },
    basket: { x: W / 2, y: H - Math.min(W * 0.16, 70) * 0.55 - 14, w: Math.min(W * 0.2, 90) },
  };
}
export function ropeAt(L, x) { // 綱のたわみ
  const t = x / L.W; return L.ropeY + Math.sin(t * Math.PI) * L.H * 0.022;
}
export function drumFace(L, h) { return { x: L.drumX[h], y: L.drumY - L.dw * 0.13, r: L.dw * 0.33 }; }

// ---- 背景 ----
export function drawBackground(g, L, t, G) {
  const { W, H } = L;
  const bg = IMG.bg;
  if (bg) {
    // 山と村が綱と太鼓の間に来るように、絵の下端を画面の 86% に合わせる（その下は野原の色）
    const bottom = H * 0.86;
    const s = Math.max(W / bg.width, bottom / bg.height);
    const w = bg.width * s; const h = bg.height * s;
    g.fillStyle = '#4f9a32'; g.fillRect(0, bottom - 4, W, H - bottom + 4);
    const bx = (W - w) / 2; const by = bottom - h;
    g.drawImage(bg, bx, by, w, h);
    // 奥の山の向こうから巨人がのぞく（旗で跳ね、焦げで縮む）
    const gi = VAR.giant;
    if (gi) {
      const gw = Math.min(W * 0.5, 240); const gh = gw * (gi.height / gi.width);
      const ridge = by + h * 0.8;
      const react = G && G.giantT != null ? Math.max(0, 1 - (t - G.giantT) / 0.5) : 0;
      const jump = G && G.giantMood === 'bad' ? react * 10 : -Math.sin(react * Math.PI) * 18;
      const sway = Math.sin(t * 1.4) * 0.03 + (G && G.giantMood === 'bad' ? Math.sin(t * 40) * 0.03 * react : 0);
      g.save(); g.translate(bx + w * 0.5, ridge + jump + Math.sin(t * 2) * 2); g.rotate(sway);
      g.drawImage(gi, -gw / 2, -gh, gw, gh); g.restore();
    }
      if (VAR.hills) g.drawImage(VAR.hills.c, bx, by + (VAR.hills.y0 / bg.height) * h, w, (VAR.hills.c.height / bg.height) * h);
  } else { g.fillStyle = '#2f86e6'; g.fillRect(0, 0, W, H); }
  // 白い毛糸の雲（ゆっくり流れる）
  for (let i = 0; i < 4; i++) {
    const cx = ((i * 0.31 + t * 0.006 * (i % 2 ? 1 : -1)) % 1.3 + 1.3) % 1.3 * W - W * 0.15;
    const cy = H * (0.12 + i * 0.055);
    yarnCloud(g, cx, cy, W * (0.08 + (i % 3) * 0.02));
  }
}
function yarnCloud(g, x, y, r) {
  g.save(); g.globalAlpha = 0.9;
  for (const [dx, dy, k] of [[-1, 0.2, 0.8], [0, 0, 1], [1, 0.15, 0.85], [0.5, -0.4, 0.7], [-0.5, -0.35, 0.65]]) {
    const cx = x + dx * r; const cy = y + dy * r; const rr = r * k;
    g.fillStyle = '#fffaf0'; g.beginPath(); g.arc(cx, cy, rr, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(200,190,170,.55)'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(cx, cy, rr * 0.55, 0.4, 4.6); g.stroke();
  }
  g.restore();
}
// ---- 綱と吹き流し ----
export function drawRope(g, L, t, wind, windFlip) {
  const { W } = L;
  // 柱
  for (const x of [W * 0.012, W * 0.988]) {
    g.fillStyle = '#b06a2a'; g.strokeStyle = '#6b3d14'; g.lineWidth = 2;
    g.beginPath(); g.roundRect(x - 5, L.ropeY - 14, 10, L.H * 0.6, 4); g.fill(); g.stroke();
  }
  // 綱（蜜柑と生成りのより糸）
  g.save(); g.lineCap = 'round';
  const path = () => { g.beginPath(); for (let x = 0; x <= W; x += 8) { const y = ropeAt(L, x); if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); } };
  path(); g.strokeStyle = '#8a4a12'; g.lineWidth = 8; g.stroke();
  path(); g.strokeStyle = '#f28a1e'; g.lineWidth = 5.5; g.stroke();
  path(); g.setLineDash([5, 7]); g.lineDashOffset = -t * 6; g.strokeStyle = '#fff3d6'; g.lineWidth = 3; g.stroke();
  g.restore();
  // 吹き流し（風下を指す筒）。綱の真ん中の上の竿に付ける
  const dir = wind === 'L' ? -1 : 1;
  const flipT = windFlip ? Math.min(1, windFlip) : 1;
  const x = W / 2; const y = ropeAt(L, x) - 40; const len = Math.min(W * 0.2, 90);
  g.save(); g.translate(x, y);
  g.strokeStyle = '#6b3d14'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -10); g.lineTo(0, 36); g.stroke();
  g.fillStyle = '#f2c230'; g.beginPath(); g.arc(0, -10, 3.5, 0, Math.PI * 2); g.fill();
  g.scale(dir * (0.3 + 0.7 * flipT), 1);
  const segs = 5; const r0 = 11; const r1 = 5;
  for (let k = 0; k < segs; k++) {
    const x0 = (len * k) / segs; const x1 = (len * (k + 1)) / segs;
    const w0 = r0 + (r1 - r0) * (k / segs); const w1 = r0 + (r1 - r0) * ((k + 1) / segs);
    const y0 = Math.sin(t * 8 - k * 0.9) * 2.5 * (k / segs); const y1 = Math.sin(t * 8 - (k + 1) * 0.9) * 2.5 * ((k + 1) / segs);
    g.fillStyle = k % 2 ? '#fff6e6' : '#f28a1e';
    g.beginPath(); g.moveTo(x0, y0 - w0); g.lineTo(x1, y1 - w1); g.lineTo(x1, y1 + w1); g.lineTo(x0, y0 + w0); g.closePath(); g.fill();
  }
  g.strokeStyle = '#8a4a12'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(0, 0, 3, r0, 0, 0, Math.PI * 2); g.stroke();
  // 風下への矢印（小さな縫い目）
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2.5; g.setLineDash([4, 4]); g.lineDashOffset = -t * 30;
  g.beginPath(); g.moveTo(len + 6, 0); g.lineTo(len + 26, 0); g.stroke(); g.setLineDash([]);
  g.beginPath(); g.moveTo(len + 20, -6); g.lineTo(len + 28, 0); g.lineTo(len + 20, 6); g.stroke();
  g.restore();
  // 糸の房（左右の柱から風下へなびく）
  for (const px of [W * 0.03, W * 0.97]) {
    for (let k = 0; k < 4; k++) {
      g.strokeStyle = k % 2 ? '#fff3d6' : '#f28a1e'; g.lineWidth = 2;
      const yy = L.ropeY - 4 + k * 3;
      g.beginPath(); g.moveTo(px, yy);
      g.quadraticCurveTo(px + dir * 10, yy + 4 + Math.sin(t * 8 + k) * 3, px + dir * (18 + k * 2), yy + 2 + Math.sin(t * 6 + k) * 4); g.stroke();
    }
  }
}

// ---- 洗濯物 ----
const KIND_SCALE = { sock: 0.92, futon: 1.08, shirt: 1.12 };
export function itemBox(L, it) {
  const x = L.slotX(it.slot); const y = ropeAt(L, x);
  const im = IMG[it.kind];
  const w = L.itemW * (KIND_SCALE[it.kind] || 1) * (it.big ? 2.1 : 1);
  const h = im ? w * (im.height / im.width) : w;
  return { x, y, w, h };
}
// it：{ slot, kind, state, drips, need, open, mark, color }、a：アニメーション { puff, collect, blow, burn, enter, ghost, tilt, danger }
export function drawItem(g, L, it, a, t, motif) {
  const { x, y, w, h } = itemBox(L, it);
  let alpha = a.ghost ? 0.38 : 1;
  let dx = 0; let dy = 0; let rot = 0; let sc = 1; let scY = 1;
  if (a.enter != null) { const k = Math.min(1, a.enter); dy -= (1 - easeOut(k)) * 40; alpha *= 0.4 + 0.6 * k; }
  if (it.open && it.state === 'wet') { rot = 0.16 + Math.sin(t * 14) * (a.shaky ? 0.09 : 0.03); }
  if (it.state === 'wet') { scY = 1.04; sc = 0.94; }
  if (a.puff != null) { const k = a.puff / JUICE.puff; if (k < 1) { sc = 1 + Math.sin(k * Math.PI) * 0.28; scY = 1 - Math.sin(k * Math.PI) * 0.12; } else sc = 1.08; }
  if (it.state === 'steam' || it.state === 'done') sc = Math.max(sc, 1.06);
  let px = x; let py = y;
  if (a.collect != null) { // 籠へ吸い込まれる
    const k = Math.min(1, a.collect / JUICE.collectDur); const e = easeIn(k);
    px = x + (L.basket.x - x) * e; py = y + (L.basket.y - y) * e - Math.sin(k * Math.PI) * 60; sc *= 1 - 0.6 * e; rot = k * 2.5;
    if (k >= 1) return;
  }
  if (a.blow != null) { // 飛んでいく
    const k = a.blow; const dir = a.dir || 1;
    px = x + dir * k * 420; py = y - k * 260 + k * k * 60; rot = dir * k * 5; alpha *= Math.max(0, 1 - k * 0.8);
    if (k > 1.3) return;
  }
  // ばさみ（閉じた／開いて外れかけ）
  const pin = IMG.pin;
  const pinH = Math.min(L.itemW * 0.62, 34); const pinW = pin ? pinH * (pin.width / pin.height) : 10;
  // 布
  const key = it.color === 'rainbow' ? (it.state === 'wet' ? 'sock:rainbow-wet' : 'sock:rainbow')
    : `${it.kind}:${it.state === 'wet' || it.state === 'pending' ? 'wet' : it.state === 'burned' ? 'burned' : 'dry'}`;
  const im = VAR[key] || IMG[it.kind];
  g.save(); g.globalAlpha = alpha;
  g.translate(px + dx, py + dy); g.rotate(rot);
  if (a.ghost) g.filter = 'saturate(.6)';
  g.save(); g.scale(sc, sc * scY);
  if (im) g.drawImage(im, -w / 2, pinH * 0.25, w, h);
  g.restore();
  g.filter = 'none';
  // 印（縫い模様）
  if (it.mark && it.state !== 'blown') {
    g.save(); g.translate(0, pinH * 0.25 + h * 0.5); g.scale(sc, sc);
    g.setLineDash([3, 3]); g.lineDashOffset = -t * 10; g.strokeStyle = '#fff'; g.lineWidth = 2.2;
    g.beginPath(); g.arc(0, 0, w * 0.3, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#fff';
    if (motif === 'dot') { for (const [mx, my] of [[0, 0], [-0.13, -0.1], [0.13, 0.1]]) { g.beginPath(); g.arc(mx * w, my * w, w * 0.05, 0, Math.PI * 2); g.fill(); } }
    else { for (let k = -1; k <= 1; k++) g.fillRect(-w * 0.16, k * w * 0.1 - 1.5, w * 0.32, 3); }
    g.restore();
  }
  // 湯気
  if (it.state === 'steam') {
    for (let k = 0; k < 3; k++) {
      const ph = (t * 1.6 + k / 3) % 1;
      g.globalAlpha = alpha * (1 - ph) * 0.85; g.fillStyle = '#fff';
      g.beginPath(); g.arc((k - 1) * w * 0.22 + Math.sin(t * 5 + k) * 3, pinH * 0.2 - ph * 34, 5 + ph * 7, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = alpha;
  }
  // 次に当たれば焦げる：糸が縮れる
  if (a.danger && it.state === 'steam') {
    g.strokeStyle = '#d0201a'; g.lineWidth = 2.5; g.beginPath();
    for (let k = 0; k <= 10; k++) { const xx = -w * 0.45 + (k / 10) * w * 0.9; const yy = pinH * 0.15 + (k % 2 ? -4 : 4) + Math.sin(t * 30 + k) * 1.5; if (k) g.lineTo(xx, yy); else g.moveTo(xx, yy); }
    g.stroke();
  }
  // 焦げの煙
  if (it.state === 'burned') {
    for (let k = 0; k < 2; k++) { const ph = (t * 1.2 + k / 2) % 1; g.globalAlpha = alpha * (1 - ph) * 0.6; g.fillStyle = '#3a3438'; g.beginPath(); g.arc(Math.sin(t * 3 + k) * 6, pinH * 0.3 - ph * 30, 4 + ph * 8, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = alpha;
  }
  // 残りの滴（必要な熱）
  if ((it.state === 'wet' || it.state === 'pending') && it.drips > 0) {
    for (let k = 0; k < it.drips; k++) {
      const ox = (k - (it.drips - 1) / 2) * 13; const oy = pinH * 0.25 + h * sc * scY + 8;
      drop(g, ox, oy, 6.5, a.ghost ? 0.5 : 1);
      const ph = (t * 1.3 + k * 0.4 + it.slot * 0.17) % 1; // 落ちていく雫
      g.globalAlpha = alpha * (1 - ph); drop(g, ox, oy + 12 + ph * 26, 3.5, 1); g.globalAlpha = alpha;
    }
  }
  // ばさみ（布の上に重ねる）
  if (pin) {
    g.save(); if (it.open) g.rotate(0.45 + (a.shaky ? Math.sin(t * 40) * 0.12 : 0));
    g.drawImage(pin, -pinW / 2, -pinH * 0.45, pinW, pinH);
    g.restore();
  }
  // 予告の影は点線で囲む
  if (a.ghost) { g.setLineDash([4, 4]); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2; g.strokeRect(-w / 2, pinH * 0.25, w, h); g.setLineDash([]); }
  g.restore();
}
// 旗を逃したときに残る：空のばさみ（飛んだ）・黒い糸（焦げた）
export function drawScar(g, L, slot, kind, t) {
  const x = L.slotX(slot); const y = ropeAt(L, x);
  if (kind === 'blown' && IMG.pin) {
    const pinH = Math.min(L.itemW * 0.62, 34); const pinW = pinH * (IMG.pin.width / IMG.pin.height);
    g.save(); g.translate(x, y); g.rotate(0.6 + Math.sin(t * 6) * 0.2); g.globalAlpha = 0.9; g.drawImage(IMG.pin, -pinW / 2, -pinH * 0.45, pinW, pinH); g.restore();
  } else if (kind === 'burned') {
    g.save(); g.strokeStyle = '#1a1416'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y);
    for (let k = 1; k <= 6; k++) g.lineTo(x + (k % 2 ? 5 : -5), y + k * 7); g.stroke(); g.restore();
  }
}
function drop(g, x, y, r, a = 1) {
  g.save(); g.globalAlpha *= a; g.fillStyle = '#5fc4ff'; g.strokeStyle = '#1b5fb0'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x, y - r * 1.5); g.quadraticCurveTo(x + r, y - r * 0.2, x + r * 0.9, y + r * 0.3);
  g.arc(x, y + r * 0.3, r * 0.9, 0, Math.PI); g.quadraticCurveTo(x - r, y - r * 0.2, x, y - r * 1.5); g.fill(); g.stroke();
  g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(x - r * 0.3, y, r * 0.25, 0, Math.PI * 2); g.fill();
  g.restore();
}

// ---- 太鼓 ----
// st：{ down, charge(0〜2), press(0..1 押した直後の沈み), ring(0..1 拍の輪), showRing, glow, wobble:{t,side} }
export function drawDrum(g, L, h, st, t) {
  const im = IMG.drum; const dw = L.dw; const x = L.drumX[h]; const y = L.drumY;
  const dh = im ? dw * (im.height / im.width) : dw;
  const sink = st.down ? 0.9 : 1 - (st.press || 0) * 0.1;
  // ためる光（太鼓の後ろ）
  if (st.charge > 0) {
    const r = dw * (0.42 + st.charge * 0.1 + Math.sin(t * 20) * 0.015);
    const grd = g.createRadialGradient(x, y - dw * 0.1, r * 0.2, x, y - dw * 0.1, r);
    grd.addColorStop(0, `rgba(255,230,90,${0.35 + st.charge * 0.2})`); grd.addColorStop(1, 'rgba(255,230,90,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(x, y - dw * 0.1, r, 0, Math.PI * 2); g.fill();
  }
  g.save(); g.translate(x, y + dh * 0.45);
  g.scale(1 + (1 - sink) * 0.5, sink);
  if (im) g.drawImage(im, -dw / 2, -dh, dw, dh);
  g.restore();
  const f = drumFace(L, h);
  // 結び目（ためた拍だけ光る）：太鼓の縁の金の輪の位置
  const knots = [[-0.86, -0.02], [0.86, -0.02]];
  knots.forEach(([kx, ky], i) => {
    if (st.charge > i) {
      g.save(); g.fillStyle = '#fff36a'; g.shadowColor = '#ffe14a'; g.shadowBlur = 16;
      g.beginPath(); g.arc(f.x + kx * f.r * 1.12, f.y + ky * f.r, dw * 0.055, 0, Math.PI * 2); g.fill(); g.restore();
    }
  });
  // 拍の輪（左だけ。太鼓の縁へ縮んで重なる拍で叩く）
  if (st.showRing && st.ring != null) {
    const k = st.ring; const r = f.r * (1 + k * 0.9);
    g.save(); g.strokeStyle = `rgba(255,255,255,${0.35 + (1 - k) * 0.6})`; g.lineWidth = 3 + (1 - k) * 3;
    g.beginPath(); g.arc(f.x, f.y, r, 0, Math.PI * 2); g.stroke(); g.restore();
  }
  if (st.beatPulse) { // 拍の一瞬の光
    g.save(); g.strokeStyle = `rgba(255,243,106,${st.beatPulse})`; g.lineWidth = 5; g.beginPath(); g.arc(f.x, f.y, f.r * 1.02, 0, Math.PI * 2); g.stroke(); g.restore();
  }
  // 外した入力：早い＝外側、遅い＝内側が揺れる
  if (st.wobble) {
    const k = st.wobble.k; const out = st.wobble.side === 'early';
    g.save(); g.strokeStyle = `rgba(255,120,90,${1 - k})`; g.lineWidth = 3; g.beginPath();
    const rr = f.r * (out ? 1.35 : 0.6);
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.2) { const w = rr + Math.sin(a * 8 + t * 40) * 4 * (1 - k); const px = f.x + Math.cos(a) * w; const py = f.y + Math.sin(a) * w; if (a) g.lineTo(px, py); else g.moveTo(px, py); }
    g.stroke(); g.restore();
  }
}

// ため中：放す予定の範囲だけ縫い目が走る（予測線）
export function drawStitch(g, L, h, n, wind, t) {
  const hh = handHeat(h, String(n), wind); if (!hh) return;
  const xs = hh.slots.map((s) => L.slotX(s));
  const a = Math.min(...xs) - L.itemW * 0.45; const b = Math.max(...xs) + L.itemW * 0.45;
  g.save(); g.lineCap = 'round';
  g.beginPath(); for (let x = a; x <= b; x += 6) { const y = ropeAt(L, x) + 3; if (x === a) g.moveTo(x, y); else g.lineTo(x, y); }
  g.strokeStyle = 'rgba(255,240,120,.55)'; g.lineWidth = 12; g.stroke();
  g.setLineDash([7, 6]); g.lineDashOffset = (wind === 'L' ? 1 : -1) * t * 60 * (h === 'L' ? 1 : 1);
  g.strokeStyle = '#fff36a'; g.lineWidth = 4; g.stroke();
  g.restore();
  // 太鼓から綱へ伸びる糸
  const f = drumFace(L, h);
  g.save(); g.setLineDash([3, 5]); g.lineDashOffset = -t * 40; g.strokeStyle = 'rgba(255,243,106,.9)'; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(f.x, f.y - f.r); g.lineTo(L.drumX[h], ropeAt(L, L.drumX[h]) + 6); g.stroke(); g.restore();
}

// 雷：太鼓から綱へ、綱に沿って範囲の端まで
export function boltPath(L, h, slots, seed) {
  const f = drumFace(L, h);
  const pts = [[f.x, f.y - f.r * 0.6]];
  const topY = ropeAt(L, f.x) + 4;
  let r = seed;
  const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280 - 0.5; };
  const steps = 5;
  for (let k = 1; k <= steps; k++) pts.push([f.x + rnd() * 26, f.y - f.r * 0.6 + ((topY - (f.y - f.r * 0.6)) * k) / steps]);
  const end = L.slotX(slots[slots.length - 1]);
  const dir = Math.sign(end - f.x) || 0;
  if (dir) for (let x = f.x + dir * 16; dir > 0 ? x <= end : x >= end; x += dir * 16) pts.push([x, ropeAt(L, x) + 4 + rnd() * 16]);
  return pts;
}
export function drawBolt(g, pts, k, big) {
  g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
  const a = 1 - k;
  g.globalAlpha = a;
  g.shadowColor = '#fff6a0'; g.shadowBlur = big ? 24 : 12;
  g.strokeStyle = '#fff36a'; g.lineWidth = big ? 9 : 5;
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  g.shadowBlur = 0; g.strokeStyle = '#ffffff'; g.lineWidth = big ? 3.5 : 2; g.stroke();
  g.restore();
}

// 上端の旗（畳んで並べる）。got：取った旗 true/false/null（未）
export function drawBunting(g, L, results, total, need, t, flash) {
  const { W } = L; const y = L.top + 6; const x0 = 12; const x1 = W - 12;
  g.save();
  g.strokeStyle = 'rgba(255,246,230,.85)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x0, y); g.quadraticCurveTo(W / 2, y + 8, x1, y); g.stroke();
  const step = (x1 - x0) / total;
  for (let i = 0; i < total; i++) {
    const x = x0 + step * (i + 0.5); const tt = (x - x0) / (x1 - x0); const yy = y + 8 * 4 * tt * (1 - tt) * 0.5 + 1;
    const r = results[i];
    const hgt = Math.min(16, step * 2.4);
    g.beginPath(); g.moveTo(x - step * 0.42, yy); g.lineTo(x + step * 0.42, yy); g.lineTo(x, yy + hgt); g.closePath();
    if (r && r.flag) { g.fillStyle = i % 2 ? '#f28a1e' : '#fff6e6'; g.fill(); }
    else if (r) { g.fillStyle = 'rgba(40,30,50,.35)'; g.fill(); }
    else { g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.stroke(); }
    if (flash && flash.i === i && flash.k < 1) { g.fillStyle = `rgba(255,243,106,${1 - flash.k})`; g.fill(); }
  }
  // 合格に必要な数の目印
  if (need) {
    let got = 0; let at = -1;
    for (let i = 0; i < total; i++) { if (results[i] && results[i].flag) got++; }
    at = x0 + step * Math.min(total, need);
    g.fillStyle = got >= need ? '#fff36a' : '#fff'; g.font = '800 10px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillRect(at - 1, y - 6, 2, 22);
  }
  g.restore();
}

export function drawBasket(g, L, bounce) {
  const im = IMG.basket; if (!im) return;
  const w = L.basket.w; const h = w * (im.height / im.width);
  const s = 1 + Math.sin(Math.min(1, bounce) * Math.PI) * 0.15 * (bounce < 1 ? 1 : 0);
  g.save(); g.translate(L.basket.x, L.basket.y + h * 0.4); g.scale(1 + (s - 1) * 0.6, 2 - s);
  g.drawImage(im, -w / 2, -h, w, h); g.restore();
}

// 手引き：その組の叩き方を、拍の3つの点で見せる（●短打 ▼押す ▲離す）
export function drawHint(g, L, h, action, curBeat, label) {
  const f = drumFace(L, h); const y = f.y - f.r - 46; const x = f.x;
  const bw = 132; const bh = 40;
  const bx = Math.max(6, Math.min(L.W - bw - 6, x - bw / 2));
  g.save();
  g.fillStyle = 'rgba(255,246,230,.95)'; g.strokeStyle = '#f28a1e'; g.lineWidth = 2;
  g.beginPath(); g.roundRect(bx, y - bh / 2, bw, bh, 12); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(x - 7, y + bh / 2 - 1); g.lineTo(x + 7, y + bh / 2 - 1); g.lineTo(x, y + bh / 2 + 8); g.closePath(); g.fill();
  g.font = '900 12px system-ui, sans-serif'; g.fillStyle = '#c25a0a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label, bx + bw / 2, y - 9);
  for (let b = 1; b <= 4; b++) {
    const cx = bx + 22 + (b - 1) * 29; const cy = y + 9; const c = b <= 3 ? action[b - 1] : '.';
    const now = curBeat === b;
    g.fillStyle = now ? '#1f6fd6' : '#b9a993'; g.strokeStyle = g.fillStyle; g.lineWidth = 2;
    if (b < 4 && (action[b] === 'h' || action[b] === '1' || action[b] === '2') && 'ph'.includes(c)) { g.fillRect(cx, cy - 2, 29, 4); }
    if (c === 't') { g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.fill(); }
    else if (c === 'p') { g.beginPath(); g.moveTo(cx - 6, cy - 5); g.lineTo(cx + 6, cy - 5); g.lineTo(cx, cy + 5); g.closePath(); g.fill(); }
    else if (c === '1' || c === '2') { g.beginPath(); g.moveTo(cx - 6, cy + 5); g.lineTo(cx + 6, cy + 5); g.lineTo(cx, cy - 5); g.closePath(); g.fill(); }
    else { g.beginPath(); g.arc(cx, cy, 2.5, 0, Math.PI * 2); g.fill(); }
  }
  g.restore();
}

// 指の絵（押す）
export function drawFinger(g, x, y, k, label) {
  g.save(); g.translate(x, y + Math.sin(k * Math.PI * 2) * 6);
  g.fillStyle = '#fff6e6'; g.strokeStyle = '#2a2440'; g.lineWidth = 2.5;
  g.beginPath(); g.roundRect(-9, -34, 18, 40, 9); g.fill(); g.stroke();
  g.beginPath(); g.roundRect(-16, -4, 32, 30, 12); g.fill(); g.stroke();
  if (label) { g.font = '900 15px system-ui, sans-serif'; g.fillStyle = '#fff'; g.strokeStyle = '#c25a0a'; g.lineWidth = 4; g.textAlign = 'center'; g.strokeText(label, 0, -44); g.fillText(label, 0, -44); }
  g.restore();
}

export function easeOut(k) { return 1 - (1 - k) * (1 - k); }
export function easeIn(k) { return k * k; }
