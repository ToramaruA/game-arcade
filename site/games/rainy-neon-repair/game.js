// 雨の街のネオン修理屋：描画と操作。ルールは logic.js。
import { STAGES } from './levels.js';
import * as L from './logic.js';
import { drawBulb, boardBackground, makeRain } from './render.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const params = new URLSearchParams(location.search);
const OG = params.has('og');

const SIGN_ART = { cafe: 'art/prop-cafe.webp', flower: 'art/prop-flower.webp', book: 'art/prop-book.webp', clock: 'art/prop-clock.webp' };
const SIGN_GLOW = { cafe: 'rgba(255,59,78,.85)', flower: 'rgba(39,227,224,.85)', book: 'rgba(196,91,255,.9)', clock: 'rgba(39,227,224,.85)' };
const T = { flash: 140, fall: 180, softMs: 40, lockMs: 300, lockExt: 3, holdMs: 180, repeatDelay: 210, repeatMs: 80 };

// ---------- 保存 ----------
const SAVE_KEY = 'rnr.save.v1';
function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s && s.records) return s; } catch { /* */ }
  return { records: { normal: {} }, calm: false };
}
function writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* 保存できなくても遊べる */ } }
const save = loadSave();
let calm = !!save.calm || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches && save.calm !== false);
app.classList.toggle('calm', calm);

// ---------- 状態 ----------
let stageIndex = 0;
let G = null; // logic の状態
let piece = null; // { col, y, rot, waiting, lock, ext }
let phase = 'idle'; // 'fall' | 'resolve' | 'over' | 'idle'
let paused = false;
let soft = false;
let anim = null; // 消去の演出
let shownGot = {};
let tutorStep = 0;
let boardDirty = true;
let bg = null;
let geo = { cell: 30, w: 180, h: 450, dpr: 1 };
const particles = [];

// ---------- 画面の切り替え ----------
function show(screen) {
  app.dataset.screen = screen;
  $('title').hidden = screen !== 'title';
  $('play').hidden = screen !== 'play';
  if (screen === 'play') requestAnimationFrame(() => { layout(); });
}

function refreshTitle() {
  const anyCleared = Object.keys(save.records.normal).length > 0;
  $('continueBtn').hidden = !anyCleared;
  $('startBtn').textContent = anyCleared ? '最初の店から' : '修理をはじめる';
  updateSoundLabels();
}
function updateSoundLabels() {
  const t = `音：${sfx.on ? 'あり' : 'なし'}`;
  $('soundBtn').textContent = t; $('soundBtn').setAttribute('aria-pressed', String(sfx.on));
  $('pauseSound').textContent = t;
  $('pauseMotion').textContent = `動き：${calm ? 'ひかえめ' : 'ふつう'}`;
}

// ---------- 面の開始 ----------
function startStage(i) {
  stageIndex = i;
  const st = STAGES[i];
  G = L.createState(i);
  shownGot = { ...G.got };
  tutorStep = 0;
  anim = null; particles.length = 0;
  paused = false; soft = false;
  closeSheets();
  show('play');
  $('shopName').textContent = st.shop;
  $('districtName').textContent = `第${st.district}地区 商店街 ・ ${st.id}軒目`;
  const art = SIGN_ART[st.sign];
  $('signDim').src = art; $('signLit').src = art; $('resultSign').src = art;
  const glow = SIGN_GLOW[st.sign];
  document.documentElement.style.setProperty('--glow', glow);
  $('street').classList.remove('lit');
  $('streetGlow').style.opacity = '0';
  $('sign').classList.remove('done');
  buildOrder();
  updateSign(false);
  $('goalStars').innerHTML = [st.medals?.left != null ? `★${st.medals.left}組以上<br>残して修理` : '', st.medals?.chain != null ? `★${st.medals.chain}連鎖して<br>修理` : ''].filter(Boolean).join('<br>');
  spawn();
  save.last = i; writeSave();
}

function spawn() {
  piece = { col: L.SPAWN_COL, y: L.ROWS, rot: 0, waiting: G.used === 0, lock: 0, ext: 0, landed: false };
  phase = 'fall';
  if (G.cols[L.SPAWN_COL].length > L.ROWS) { G.result = 'lose'; G.reason = 'overflow'; finish(); return; }
  boardDirty = true; bg = null;
  updateHud();
  updateHint();
}

const ICON_SWAP = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="5" r="3"/><circle cx="8" cy="12" r="3"/><circle cx="8" cy="19" r="3"/><path class="ln" d="M12.5 5c8 0 8 14 1.5 14"/><path class="ln" d="M16.5 16.2 13.6 19l2.9 2.8"/></svg>';
const ICON_DROP = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path class="ln" d="M12 3v12"/><path class="ln" d="M7 10.5 12 15.5l5-5"/><path class="ln" d="M4 20.5h16"/></svg>';
const pieceStr = () => L.cycle(L.current(G), piece.rot);
// 入れ替えの動き：いちばん上の電球が横を通って下へ移り、下の2つが1段ずつ上がる（回転ではないと見て分かるように）
const SWAP_MS = 170;
function swapOffset(j, k) {
  // j：入れ替え後の上からの順（0=上）。戻り値は [横のずれ（マス）, 縦のずれ（段。+で上）]
  const e = 1 - (1 - k) * (1 - k);
  if (k >= 1) return [0, 0];
  if (j === 2) return [Math.sin(Math.PI * e) * 0.55, 2 * (1 - e)];
  return [0, -(1 - e)];
}
const landY = () => G.cols[piece.col].length;

// ---------- 操作 ----------
function canAct() { return phase === 'fall' && piece && !paused; }
function wake() { if (piece) piece.waiting = false; }
function touchLock() {
  if (piece.landed && piece.ext < T.lockExt) { piece.lock = 0; piece.ext += 1; }
}
function move(dx) {
  if (!canAct()) return false;
  const nc = piece.col + dx;
  if (nc < 0 || nc >= L.COLS || G.cols[nc].length > piece.y + 1e-6) return false;
  piece.col = nc; wake(); touchLock();
  piece.landed = piece.y <= landY() + 1e-6;
  sfx.move(); boardDirty = true; updateHint();
  return true;
}
function moveTo(col) {
  if (!canAct()) return;
  const dir = Math.sign(col - piece.col);
  while (piece.col !== col && move(dir)) { /* 1列ずつ */ }
}
function rotate() {
  if (!canAct()) return;
  piece.rot = (piece.rot + 1) % 3; piece.swapAt = performance.now(); wake(); touchLock();
  sfx.cycle(); boardDirty = true; updateHint();
}
function hardDrop() {
  if (!canAct()) return;
  piece.y = landY(); wake();
  lockPiece();
}
let softLatch = false; // 長押しのまま次の組まで速く落とさない（いったん離すまで）
function setSoft(on) {
  if (!on) { soft = false; softLatch = false; return; }
  if (softLatch) return;
  soft = true; wake();
}

function lockPiece() {
  const col = piece.col; const rot = piece.rot;
  const fromY = piece.y;
  piece = null; soft = false; softLatch = true;
  sfx.land();
  const r = L.dropPiece(G, col, rot);
  phase = 'resolve';
  anim = { steps: r.steps, i: 0, t: 0, part: 'flash', placed: r.placed, col, chainShown: 0, fromY };
  if (!r.steps.length) { anim = null; afterResolve(); }
  else setHint(r.chain >= 2 ? `<b>${r.chain}連鎖！</b> 光が看板へ走る` : 'そろった！ 光が看板へ走る');
  boardDirty = true;
  updateHud();
}

function afterResolve() {
  shownGot = { ...G.got };
  updateOrder(); updateSign(true);
  if (G.result) { finish(); return; }
  if (tutorStep === 0) tutorStep = 1;
  spawn();
}

// ---------- 結果 ----------
function finish() {
  phase = 'over'; piece = null; boardDirty = true;
  const st = STAGES[stageIndex];
  const win = G.result === 'win';
  const left = L.piecesLeft(G);
  setHint(win ? `<b>${st.shop}に灯りが戻った！</b>` : '<span class="r">修理できなかった…</span>');
  if (win) {
    sfx.win();
    $('street').classList.add('lit');
    $('streetGlow').style.opacity = '1';
    $('sign').classList.add('done');
    updateSign(true, 1);
    const prev = save.records.normal[st.id];
    save.records.normal[st.id] = L.mergeRecord(prev, { score: G.score, maxChain: G.maxChain, left });
    writeSave();
  } else sfx.lose();
  setTimeout(() => showResult(win), win ? 1500 : 700);
}

function medalList(st) {
  const m = [{ name: '看板を修理する', ok: G.result === 'win' }];
  if (st.medals?.left != null) m.push({ name: `残り${st.medals.left}組以上で修理`, ok: G.result === 'win' && L.piecesLeft(G) >= st.medals.left });
  if (st.medals?.chain != null) m.push({ name: `${st.medals.chain}連鎖を起こして修理`, ok: G.result === 'win' && G.maxChain >= st.medals.chain });
  return m;
}

function showResult(win) {
  const st = STAGES[stageIndex];
  const sheet = $('resultSheet');
  sheet.classList.toggle('fail', !win);
  $('resultKicker').textContent = win ? '修理完了' : '修理できなかった';
  if (win) $('resultTitle').textContent = `${st.shop}に灯りが戻った`;
  else {
    const rem = L.remaining(G);
    const miss = Object.entries(rem).filter(([, n]) => n > 0).map(([c, n]) => `${L.COLOR_INFO[c].name}あと${n}`).join('・');
    $('resultTitle').textContent = G.reason === 'overflow' ? '電球が天井まで積もった' : '組を使い切った';
  }
  $('resultLetter').textContent = win ? st.letter : `足りなかった色：${Object.entries(L.remaining(G)).filter(([, n]) => n > 0).map(([c, n]) => `${L.COLOR_INFO[c].name}あと${n}`).join('・')}。同じ並びで、すぐやり直せます。`;
  const stats = [['最大連鎖', `${G.maxChain}`], ['残り組', `${L.piecesLeft(G)}`], ['得点', `${G.score}`]];
  $('resultStats').innerHTML = stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('medals').innerHTML = medalList(st).map((m) => `<div class="medal${m.ok ? ' got' : ''}"><i>★</i><span>${m.name}</span></div>`).join('');
  const hasNext = win && stageIndex + 1 < STAGES.length;
  $('nextBtn').hidden = !hasNext;
  $('nextBtn').textContent = '次の店へ';
  $('againBtn').textContent = win ? 'もう一度' : 'もう一度';
  $('againBtn').classList.toggle('primary', !win);
  if (win && !hasNext) {
    $('resultLetter').textContent = `${st.letter}\n— 試作はここまで。商店街の3軒に灯りが戻りました。`;
  }
  sheet.hidden = false;
}

function closeSheets() { for (const id of ['resultSheet', 'pauseSheet', 'selectSheet']) $(id).hidden = true; }

// ---------- 看板と注文 ----------
function buildOrder() {
  const box = $('order'); box.innerHTML = '';
  for (const c of Object.keys(G.need)) {
    const chip = document.createElement('span'); chip.className = 'chip'; chip.dataset.c = c;
    const cv = document.createElement('canvas'); cv.width = 52; cv.height = 52;
    const cx = cv.getContext('2d'); drawBulb(cx, c, 9, 9, 34);
    const b = document.createElement('b');
    chip.append(cv, b); box.append(chip);
  }
  updateOrder();
}
function updateOrder(bump = []) {
  for (const chip of $('order').children) {
    const c = chip.dataset.c; const left = Math.max(0, G.need[c] - (shownGot[c] || 0));
    chip.querySelector('b').textContent = left > 0 ? `×${left}` : '';
    chip.classList.toggle('met', left === 0);
    chip.setAttribute('aria-label', `${L.COLOR_INFO[c].name} あと${left}`);
    if (bump.includes(c)) { chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump'); }
  }
}
function signProgress() {
  const total = Object.values(G.need).reduce((a, b) => a + b, 0);
  return Object.keys(G.need).reduce((a, c) => a + Math.min(G.need[c], shownGot[c] || 0), 0) / total;
}
function updateSign(flicker, force) {
  const p = force ?? signProgress();
  // 下から灯る。少しでも進んだら最低でも1割は見せる
  const shown = p <= 0 ? 0 : 0.12 + 0.88 * p;
  $('signLit').style.clipPath = `inset(${((1 - shown) * 100).toFixed(1)}% 0 0 0)`;
  if (flicker && !calm) { const s = $('sign'); s.classList.remove('flicker'); void s.offsetWidth; s.classList.add('flicker'); }
}

// ---------- HUD・案内 ----------
function updateHud() {
  const left = L.piecesLeft(G);
  $('left').textContent = String(Math.max(0, piece ? left : left));
  $('left').classList.toggle('low', left <= 3);
  $('score').textContent = String(G.score);
  drawNext();
}

function setHint(html, focus = [], pulse = false) {
  const h = $('hint'); h.innerHTML = html; h.classList.toggle('pulse', pulse);
  for (const id of ['btnLeft', 'btnRight', 'btnCycle', 'btnDrop']) $(id).classList.toggle('focus', focus.includes(id));
}
function updateHint() {
  if (!G || phase === 'over') return;
  const st = STAGES[stageIndex];
  const rem = L.remaining(G);
  const p = piece ? pieceStr() : '';
  const bottom = p[2];
  if (st.guide === 'cycle' && G.used === 0 && piece) {
    if (bottom !== 'R') return setHint(`看板に要るのは<span class="r">赤</span>3つ。<b class="k-swap">${ICON_SWAP}入れ替え</b>で<span class="r">赤</span>をいちばん下へ（上の電球が下へ移る）`, ['btnCycle'], true);
    if (piece.col !== 2) return setHint(`${piece.col < 2 ? '▶' : '◀'} をあと<b>${Math.abs(piece.col - 2)}回</b>。<span class="r">赤</span>2つのとなりへ`, [piece.col < 2 ? 'btnRight' : 'btnLeft'], true);
    return setHint(`点線が落ちる場所。<b class="k-drop">${ICON_DROP}落とす</b>と赤が3つ並ぶ！`, ['btnDrop'], true);
  }
  if (st.guide === 'chain' && G.used === 0 && piece) {
    if (piece.col < 4) return setHint(`▶ をあと<b>${4 - piece.col}回</b>。<span class="r">赤</span>が横に3つ並ぶ`, ['btnRight'], true);
    if (bottom !== 'R') return setHint(`<b class="k-swap">${ICON_SWAP}入れ替え</b>で<span class="r">赤</span>を下に`, ['btnCycle'], true);
    if (piece.col > 4) return setHint('◀ で1つ左へ', ['btnLeft'], true);
    return setHint(`<b class="k-drop">${ICON_DROP}落とす</b>。赤が消えたら、上の水色が落ちて…？`, ['btnDrop'], true);
  }
  if (st.guide === 'diagonal' && G.used === 0 && piece) {
    if (bottom !== 'B') return setHint(`<b>斜め</b>にそろえても消える。<b class="k-swap">${ICON_SWAP}入れ替え</b>で水色を下に`, ['btnCycle'], true);
    if (piece.col !== 2) return setHint(`${piece.col < 2 ? '▶' : '◀'} をあと<b>${Math.abs(piece.col - 2)}回</b>（水色が斜めに並ぶ場所へ）`, [piece.col < 2 ? 'btnRight' : 'btnLeft'], true);
    return setHint(`水色が<b>斜め</b>に3つ。<b class="k-drop">${ICON_DROP}落とす</b>`, ['btnDrop'], true);
  }
  const need = Object.entries(rem).filter(([, n]) => n > 0).map(([c, n]) => `<b style="color:${L.COLOR_INFO[c].hex}">${L.COLOR_INFO[c].name}</b>あと${n}`).join('・');
  const left = L.piecesLeft(G);
  const danger = L.dangerCols(G);
  if (danger.length) return setHint(`<span class="r">赤く光る列が天井に近い！</span> 先に崩そう ／ ${need}`);
  if (left <= 3) return setHint(`<span class="r">残り${left}組</span> ／ ${need}`);
  setHint(`看板に要る色だけ数える：${need}`);
}

// ---------- 盤面のサイズ ----------
function layout() {
  const wrap = $('boardWrap'); const field = wrap.parentElement;
  const fr = field.getBoundingClientRect();
  const side = field.querySelector('.side').getBoundingClientRect();
  const availW = fr.width - side.width - 10 - 20;
  const availH = fr.height - 12;
  const cell = Math.max(16, Math.floor(Math.min(availW / L.COLS, availH / L.HEIGHT)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cell * L.COLS; const h = cell * L.HEIGHT;
  const cv = $('board');
  cv.width = w * dpr; cv.height = h * dpr; cv.style.width = `${w}px`; cv.style.height = `${h}px`;
  geo = { cell, w, h, dpr };
  bg = null; boardDirty = true;
  const nx = $('next'); nx.width = 64 * dpr; nx.height = 100 * dpr;
  streetRain.resize(); titleRain.resize();
  const fx = $('fx'); fx.width = innerWidth * dpr; fx.height = innerHeight * dpr;
  drawNext();
}

// ---------- 描画 ----------
const yPix = (row) => (L.HEIGHT - 1 - row) * geo.cell; // 行（底=0）から画面のy

function drawBoard(now) {
  const cv = $('board'); const ctx = cv.getContext('2d');
  const { cell, w, h, dpr } = geo;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!bg) bg = boardBackground(w, h, cell, L.ROWS, L.SPAWN_ROWS, G ? L.dangerCols(G) : []);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(bg, 0, 0, w, h);
  if (!G) return;
  // 盤面の球
  if (anim) drawAnim(ctx, now);
  else {
    for (let x = 0; x < L.COLS; x++) for (let y = 0; y < G.cols[x].length; y++) drawCell(ctx, G.cols[x][y], x, y);
  }
  // 落ちてくる組と着地点
  if (piece && phase === 'fall') {
    const p = pieceStr(); const ly = landY();
    if (piece.y - ly > 0.05) for (let i = 0; i < 3; i++) drawBulb(ctx, p[2 - i], piece.col * cell, yPix(ly + i), cell, 'ghost');
    const sk = piece.swapAt ? Math.min(1, (now - piece.swapAt) / SWAP_MS) : 1;
    for (let i = 0; i < 3; i++) {
      const [dx, dy] = calm ? [0, 0] : swapOffset(2 - i, sk);
      const row = piece.y + i + dy;
      drawBulb(ctx, p[2 - i], (piece.col + dx) * cell, (L.HEIGHT - 1 - row) * cell, cell);
    }
    if (piece.waiting && !calm) {
      const a = 0.35 + 0.25 * Math.sin(now / 220);
      ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = 2;
      ctx.strokeRect(piece.col * cell + 2, yPix(piece.y + 2) + 2, cell - 4, cell * 3 - 4);
    }
  }
}
function drawCell(ctx, ch, x, y, kind, alpha = 1, scale = 1, yOverride) {
  const { cell } = geo;
  const k = kind || (ch === ch.toUpperCase() ? 'lit' : 'rust');
  drawBulb(ctx, ch, x * cell, yOverride ?? yPix(y), cell, k, alpha, scale);
}
function drawAnim(ctx, now) {
  const { cell } = geo;
  const st = anim.steps[anim.i];
  if (anim.part === 'flash') {
    const set = new Set(st.set);
    const k = anim.t / T.flash;
    for (let x = 0; x < L.COLS; x++) for (let y = 0; y < st.before[x].length; y++) {
      const ch = st.before[x][y];
      if (set.has(x * 100 + y)) drawCell(ctx, ch, x, y, 'flash', 1 - k * 0.6, 1 + k * 0.25);
      else drawCell(ctx, ch, x, y);
    }
    // そろった並びの線（消える間だけ）
    ctx.save(); ctx.lineCap = 'round';
    for (const run of st.runs) {
      const [a, b] = [run.cells[0], run.cells[run.cells.length - 1]];
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(2, cell * 0.12);
      ctx.shadowColor = L.COLOR_INFO[run.color].hex; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.moveTo(a[0] * cell + cell / 2, yPix(a[1]) + cell / 2); ctx.lineTo(b[0] * cell + cell / 2, yPix(b[1]) + cell / 2); ctx.stroke();
    }
    ctx.restore();
  } else {
    const k = Math.min(1, anim.t / T.fall); const e = k * k;
    const moved = new Map(st.moves.map(([x, from, to]) => [x * 100 + to, from]));
    for (let x = 0; x < L.COLS; x++) for (let y = 0; y < st.after[x].length; y++) {
      const from = moved.get(x * 100 + y);
      const row = from == null ? y : from + (y - from) * e;
      drawCell(ctx, st.after[x][y], x, y, undefined, 1, 1, (L.HEIGHT - 1 - row) * cell);
    }
  }
}

function drawNext() {
  const cv = $('next'); if (!cv || !G) return;
  const ctx = cv.getContext('2d'); const dpr = geo.dpr || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, 64, 100);
  const nexts = L.nextPieces(G);
  const s = 18;
  nexts.forEach((p, j) => {
    const x = j === 0 ? 8 : 36; const y0 = j === 0 ? 8 : 30;
    const sz = j === 0 ? 22 : s;
    for (let i = 0; i < 3; i++) drawBulb(ctx, p[i], x, y0 + i * (sz + 4), sz, 'lit', j === 0 ? 1 : 0.7);
  });
}

// ---------- 光が看板へ走る ----------
function spawnParticles(step) {
  if (calm) return;
  const br = $('board').getBoundingClientRect();
  const sr = $('sign').getBoundingClientRect();
  const tx = sr.left + sr.width / 2; const ty = sr.top + sr.height * 0.45;
  const { cell } = geo;
  for (const k of step.set) {
    const x = Math.floor(k / 100); const y = k % 100;
    const ch = step.before[x][y].toUpperCase();
    const sx = br.left + x * cell + cell / 2; const sy = br.top + yPix(y) + cell / 2;
    for (let n = 0; n < 3; n++) {
      particles.push({ sx, sy, tx: tx + (Math.random() - 0.5) * sr.width * 0.5, ty: ty + (Math.random() - 0.5) * sr.height * 0.4,
        cx: (sx + tx) / 2 + (Math.random() - 0.5) * 160, cy: Math.min(sy, ty) - 60 - Math.random() * 80,
        t: -n * 40, d: 520 + Math.random() * 200, color: L.COLOR_INFO[ch].hex, useful: ch in G.need });
    }
  }
}
function drawParticles(dt) {
  const cv = $('fx'); const ctx = cv.getContext('2d'); const dpr = geo.dpr || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  if (!particles.length) return;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.t += dt;
    if (p.t < 0) continue;
    const k = Math.min(1, p.t / p.d); const u = 1 - k;
    const x = u * u * p.sx + 2 * u * k * p.cx + k * k * p.tx; const y = u * u * p.sy + 2 * u * k * p.cy + k * k * p.ty;
    const r = p.useful ? 4 : 2.5;
    ctx.fillStyle = p.color; ctx.globalAlpha = p.useful ? 0.9 : 0.4;
    ctx.beginPath(); ctx.arc(x, y, r * (1 + u), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(x, y, r * 3, 0, Math.PI * 2); ctx.fill();
    if (k >= 1) particles.splice(i, 1);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

function popChain(n) {
  const el = $('chainPop');
  el.textContent = n >= 2 ? `${n}連鎖！` : '';
  if (n < 2) return;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}

// ---------- 進行（毎フレーム） ----------
const streetRain = makeRain($('rain'), 0.9);
const titleRain = makeRain($('titleRain'), 1.1);
let last = performance.now();

function tick(now) {
  const dt = Math.min(50, now - last); last = now;
  if (!OG) {
    if (app.dataset.screen === 'title') { if (!calm) titleRain.frame(dt / 1000); drawDemo(now); }
    else if (!calm) streetRain.frame(dt / 1000);
  }
  if (app.dataset.screen === 'play' && G && !paused) update(dt);
  if (app.dataset.screen === 'play' && (boardDirty || anim || (piece && phase === 'fall'))) { drawBoard(now); boardDirty = false; }
  drawParticles(dt);
  requestAnimationFrame(tick);
}

function update(dt) {
  if (phase === 'fall' && piece) {
    if (piece.waiting) return;
    const ly = landY();
    const ms = soft ? T.softMs : STAGES[stageIndex].fallMs;
    if (piece.y > ly) { piece.y = Math.max(ly, piece.y - dt / ms); piece.landed = false; piece.lock = 0; }
    if (piece.y <= ly + 1e-6) {
      piece.landed = true;
      piece.lock += soft ? dt * 3 : dt;
      if (piece.lock >= T.lockMs) lockPiece();
    }
  } else if (phase === 'resolve' && anim) {
    anim.t += dt;
    const st = anim.steps[anim.i];
    if (anim.part === 'flash') {
      if (anim.chainShown < st.chain) {
        anim.chainShown = st.chain;
        sfx.clear(st.chain); popChain(st.chain); spawnParticles(st);
        // 看板の数字をこの段のぶんだけ進める
        const bumped = [];
        for (const [c, n] of Object.entries(st.counts)) if (c in shownGot) { shownGot[c] += n; bumped.push(c); }
        updateOrder(bumped); updateSign(true);
      }
      if (anim.t >= T.flash) { anim.part = 'fall'; anim.t = 0; }
    } else if (anim.t >= (st.moves.length ? T.fall : 0)) {
      anim.i += 1; anim.t = 0; anim.part = 'flash';
      if (anim.i >= anim.steps.length) { anim = null; boardDirty = true; afterResolve(); }
    }
  }
}

// ---------- タイトルの見本（実際のルールで動く3球） ----------
function drawDemo(now) {
  const cv = $('demo'); if (!cv || cv.offsetParent === null) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== 168 * dpr) { cv.width = 168 * dpr; cv.height = 112 * dpr; }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, 168, 112);
  const c = 26; const ox = 45; const oy = 112 - 6 - c; // 3列×4行
  const t = calm ? 1400 : now % 3600;
  const piece0 = t < 900 ? 'RBY' : 'BYR';
  const fallK = Math.min(1, Math.max(0, (t - 1300) / 450));
  const cleared = t > 1850;
  const flash = t > 1750 && t < 2300;
  for (let x = 0; x < 3; x++) { ctx.fillStyle = 'rgba(255,255,255,.04)'; ctx.fillRect(ox + x * c, 112 - 6 - c * 4, c - 1, c * 4); }
  if (!cleared || flash) {
    const kind = flash ? 'flash' : 'lit';
    drawBulb(ctx, 'R', ox, oy, c, kind); drawBulb(ctx, 'R', ox + c, oy, c, kind);
  }
  if (t > 1850 && t < 2600) { ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ox + c / 2, oy + c / 2); ctx.lineTo(ox + c * 2.5, oy + c / 2); ctx.stroke(); }
  const topY = 6 - c * 0.2; const baseRow = (1 - fallK) * 1.2;
  for (let i = 0; i < 3; i++) {
    const ch = piece0[2 - i];
    if (cleared && i === 0 && !flash) continue;
    const [dx, dy] = swapOffset(2 - i, t < 900 ? 1 : Math.min(1, (t - 900) / 260));
    const y = oy - (baseRow + i + dy) * c;
    drawBulb(ctx, ch, ox + (2 - dx) * c, Math.max(topY, y), c, flash && i === 0 ? 'flash' : 'lit');
  }
  ctx.fillStyle = '#fff'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'left';
  const label = t < 900 ? '' : t < 1300 ? '入れ替え' : t < 1800 ? '落とす' : '3つで消える！';
  ctx.fillText(label, 6, 18);
}

// ---------- 入力 ----------
function bindHold(el, onPress, { repeat = false, onHoldStart, onHoldEnd, onTap } = {}) {
  let timer = null; let rep = null; let held = false; let down = false;
  const start = (e) => {
    e.preventDefault(); sfx.unlock();
    if (down) return; down = true; held = false; el.classList.add('held');
    if (onPress) onPress();
    if (repeat) timer = setTimeout(() => { rep = setInterval(() => onPress(), T.repeatMs); }, T.repeatDelay);
    if (onHoldStart) timer = setTimeout(() => { held = true; onHoldStart(); }, T.holdMs);
  };
  const end = (e) => {
    if (!down) return; down = false; el.classList.remove('held');
    clearTimeout(timer); clearInterval(rep);
    if (onHoldStart) { if (held) onHoldEnd?.(); else onTap?.(); }
    if (e) e.preventDefault();
  };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', end);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  // キーボードで押したとき（Enter/Space）
  el.addEventListener('click', (e) => { if (e.detail === 0) { if (onPress) onPress(); onTap?.(); } });
}
bindHold($('btnLeft'), () => move(-1), { repeat: true });
bindHold($('btnRight'), () => move(1), { repeat: true });
bindHold($('btnCycle'), () => rotate());
bindHold($('btnDrop'), () => { softLatch = false; }, { onHoldStart: () => setSoft(true), onHoldEnd: () => setSoft(false), onTap: () => hardDrop() });

// 盤面を直接さわる：列をタップ＝その列へ、組そのものをタップ＝入れ替え、下へはらう＝落とす
(() => {
  const cv = $('board'); let sx = 0; let sy = 0; let st = 0;
  cv.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; st = performance.now(); sfx.unlock(); });
  cv.addEventListener('pointerup', (e) => {
    if (!canAct()) return;
    const dy = e.clientY - sy; const dx = e.clientX - sx;
    if (dy > 50 && Math.abs(dy) > Math.abs(dx) * 1.5 && performance.now() - st < 450) { hardDrop(); return; }
    if (Math.abs(dx) > 30 || Math.abs(dy) > 30) return;
    const r = cv.getBoundingClientRect();
    const col = Math.floor((e.clientX - r.left) / geo.cell);
    if (col === piece.col) rotate(); else moveTo(Math.max(0, Math.min(L.COLS - 1, col)));
  });
})();

const keyHeld = new Set();
window.addEventListener('keydown', (e) => {
  if (app.dataset.screen !== 'play') return;
  const k = e.key;
  if (k === 'Escape' || k === 'p' || k === 'P') { e.preventDefault(); paused ? resume() : pause(); return; }
  if (!$('resultSheet').hidden || paused) return;
  if (k === 'ArrowLeft') { e.preventDefault(); move(-1); }
  else if (k === 'ArrowRight') { e.preventDefault(); move(1); }
  else if (k === 'ArrowUp' || k === 'z' || k === 'Z' || k === 'x' || k === 'X') { e.preventDefault(); if (!e.repeat) rotate(); }
  else if (k === 'ArrowDown') { e.preventDefault(); if (!e.repeat) { softLatch = false; setSoft(true); } }
  else if (k === ' ' || k === 'Spacebar') { e.preventDefault(); if (!e.repeat) hardDrop(); }
  keyHeld.add(k);
});
window.addEventListener('keyup', (e) => { if (e.key === 'ArrowDown') setSoft(false); keyHeld.delete(e.key); });

function pause() {
  if (app.dataset.screen !== 'play' || phase === 'over' || paused) return;
  paused = true; soft = false; updateSoundLabels(); $('pauseSheet').hidden = false;
}
function resume() { paused = false; $('pauseSheet').hidden = true; last = performance.now(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.addEventListener('blur', () => { soft = false; });

// ---------- ボタン ----------
function firstUncleared() {
  for (let i = 0; i < STAGES.length; i++) if (!save.records.normal[STAGES[i].id]) return i;
  return STAGES.length - 1;
}
$('startBtn').addEventListener('click', () => { sfx.unlock(); startStage(0); });
$('continueBtn').addEventListener('click', () => { sfx.unlock(); startStage(firstUncleared()); });
$('selectBtn').addEventListener('click', () => { buildShopList(); $('selectSheet').hidden = false; });
$('selectClose').addEventListener('click', () => { $('selectSheet').hidden = true; });
$('soundBtn').addEventListener('click', () => { sfx.on = !sfx.on; sfx.unlock(); updateSoundLabels(); });
$('pauseSound').addEventListener('click', () => { sfx.on = !sfx.on; updateSoundLabels(); });
$('pauseMotion').addEventListener('click', () => {
  calm = !calm; save.calm = calm; writeSave(); app.classList.toggle('calm', calm); updateSoundLabels();
  if (calm) { streetRain.clear(); titleRain.clear(); }
});
$('pauseBtn').addEventListener('click', () => pause());
$('resumeBtn').addEventListener('click', () => resume());
$('retryBtn').addEventListener('click', () => startStage(stageIndex));
$('toTitleBtn').addEventListener('click', () => toTitle());
$('nextBtn').addEventListener('click', () => startStage(Math.min(STAGES.length - 1, stageIndex + 1)));
$('againBtn').addEventListener('click', () => startStage(stageIndex));
$('resultTitleBtn').addEventListener('click', () => toTitle());

function toTitle() {
  closeSheets(); paused = false; G = null; piece = null; phase = 'idle'; particles.length = 0;
  refreshTitle(); show('title');
}

function buildShopList() {
  const box = $('shopList'); box.innerHTML = '';
  STAGES.forEach((st, i) => {
    const rec = save.records.normal[st.id];
    const b = document.createElement('button'); b.type = 'button'; b.className = `shop${rec ? '' : ' dark'}`;
    const stars = rec ? '★'.repeat(1) : '';
    b.innerHTML = `<img src="${SIGN_ART[st.sign]}" alt=""><span class="nm">${st.id}. ${st.shop}</span><span class="md">${rec ? `${stars} 最高${rec.bestChain}連鎖・残り${rec.bestLeft}組` : '未修理'}</span>`;
    b.addEventListener('click', () => startStage(i));
    box.append(b);
  });
  const lock = document.createElement('div'); lock.className = 'shop locked';
  lock.innerHTML = '<span class="ph">?</span><span class="nm">4. 時計店</span><span class="md">本制作で追加</span>';
  box.append(lock);
}

window.addEventListener('resize', () => { if (app.dataset.screen === 'play') layout(); else { titleRain.resize(); const fx = $('fx'); fx.width = innerWidth; fx.height = innerHeight; } });

// ---------- 共有画像用の見せ方（?og=1） ----------
function ogScene() {
  startStage(1);
  G.cols = ['BRG', 'YBY', 'RBGR', 'GRY', 'RB', 'Y'];
  G.got = { R: 3, B: 3 }; shownGot = { ...G.got }; G.score = 900; G.used = 1; updateHud();
  $('districtName').textContent = '雨の街のネオン修理屋'; $('street').classList.add('lit');
  updateOrder(); updateSign(false);
  piece.y = 8.4; piece.col = 4; piece.rot = 0; piece.waiting = true;
  $('hint').innerHTML = '下の<span class="r">赤</span>が消えて、水色が落ちて<b>2連鎖！</b>';
  const el = $('chainPop'); el.textContent = '2連鎖！'; el.style.opacity = '1'; el.style.transform = 'translate(-50%,-50%) scale(1)';
  $('streetGlow').style.opacity = '.5';
  boardDirty = true;
}

// ---------- 起動 ----------
refreshTitle();
titleRain.resize();
if (OG) ogScene();
else if (params.has('stage')) startStage(Math.max(0, Math.min(STAGES.length - 1, (+params.get('stage') || 1) - 1)));
else show('title');
requestAnimationFrame((t) => { last = t; tick(t); });

// テストと確認用（ゲームの操作には使わない）
window.__rnr = { get state() { return G; }, get piece() { return piece; }, get phase() { return phase; }, startStage, hardDrop, rotate, move };
