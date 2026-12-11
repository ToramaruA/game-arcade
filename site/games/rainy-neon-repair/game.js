// 雨の街のネオン修理屋：描画と操作。ルールは logic.js。
import { STAGES, DISTRICTS } from './levels.js';
import * as L from './logic.js';
import { drawBulb, boardBackground, makeRain } from './render.js';
import { sfx } from './audio.js';
import { signUrl, signGlow } from './signs.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const params = new URLSearchParams(location.search);
const OG = params.has('og');

const T = { flash: 140, fall: 180, softMs: 40, lockMs: 300, lockExt: 3, holdMs: 180, repeatDelay: 210, repeatMs: 80 };
// 気持ちよくなる演出（docs/juice.md）の数値。ここだけで調整する。
const JUICE = {
  hitstop: 70, // 1 そろった瞬間に止める（ミリ秒）
  shake: 3, shakeRepair: 7, shakeMs: 240, // 2 連鎖（2段目から）と修理完了の揺れ（px）
  squash: 0.2, squashMs: 150, // 3 着地のつぶれ
  shards: 5, // 4 消えた電球のかけら（1個あたり）
  popMs: 750, // 5 得点が跳ねる
  splash: 7, // 13 着地の水しぶき
};
const PRACTICE_SPEED = 0.75; // 練習モード：落下の速さ（0.75倍）

// ---------- 保存 ----------
const SAVE_KEY = 'rnr.save.v1';
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && s.records) { s.records.practice ||= {}; s.records.daily ||= {}; return s; }
  } catch { /* */ }
  return { records: { normal: {}, practice: {}, daily: {} }, calm: false, practice: false };
}
function writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* 保存できなくても遊べる */ } }
const save = loadSave();
let calm = !!save.calm || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches && save.calm !== false);
app.classList.toggle('calm', calm);

// ---------- 状態 ----------
let stageIndex = 0;
let cur = STAGES[0]; // 今の面のデータ（日替わりのときは dailySpec の戻り値）
let mode = save.practice ? 'practice' : 'normal'; // 'normal' | 'practice'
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
const particles = []; // 看板へ飛ぶ光
const bits = []; // かけら・水しぶき（重力で落ちてすぐ消える）
let shake = null; // { t, amp }
let squash = null; // { col, row, t }
const isRepaired = (id) => !!(save.records.normal[id] || save.records.practice[id]);
const repairedCount = () => STAGES.filter((st) => isRepaired(st.id)).length;
const fallMs = () => cur.fallMs / (mode === 'practice' ? PRACTICE_SPEED : 1);

// ---------- 画面の切り替え ----------
function show(screen) {
  app.dataset.screen = screen;
  $('title').hidden = screen !== 'title';
  $('play').hidden = screen !== 'play';
  if (screen === 'play') requestAnimationFrame(() => { layout(); });
}

function refreshTitle() {
  const n = repairedCount();
  // ボタンの並びは進み具合で変えない（同じ場所を押して別のボタンにならないように）
  $('continueBtn').hidden = true;
  $('startBtn').textContent = n === 0 ? '修理をはじめる' : n === STAGES.length ? 'もう一度、喫茶店から' : `つづきから（${STAGES[firstUncleared()].shop}）`;
  $('titleProgress').textContent = n === STAGES.length ? '街じゅうの16の看板に灯りが戻った！' : `灯った看板 ${n} / ${STAGES.length}`;
  updateSoundLabels();
}
function updateSoundLabels() {
  const t = `音：${sfx.on ? 'あり' : 'なし'}`;
  $('soundBtn').textContent = t; $('soundBtn').setAttribute('aria-pressed', String(sfx.on));
  $('pauseSound').textContent = t;
  $('pauseMotion').textContent = `動き：${calm ? 'ひかえめ' : 'ふつう'}`;
  $('practiceBtn').textContent = `練習モード：${mode === 'practice' ? 'オン（ゆっくり）' : 'オフ'}`;
  $('practiceBtn').setAttribute('aria-pressed', String(mode === 'practice'));
  $('pausePractice').textContent = `練習モード：${mode === 'practice' ? 'オン（ゆっくり）' : 'オフ'}`;
}

// ---------- 面の開始 ----------
function startStage(i, opts = {}) {
  stageIndex = i;
  if (opts.mode) mode = opts.mode;
  begin(STAGES[i], L.createState(i));
}
function startDaily(date = L.utcDate()) {
  const spec = L.dailySpec(date);
  if (!spec) return;
  stageIndex = -1;
  begin(spec, L.createState(spec));
}
function begin(st, state) {
  cur = st;
  app.classList.toggle('daily', !!st.daily);
  { const cp = $('chainPop'); cp.classList.remove('show'); cp.textContent = ''; $('pops').innerHTML = ''; }
  G = state;
  shownGot = { ...G.got };
  tutorStep = 0;
  anim = null; particles.length = 0;
  paused = false; soft = false;
  closeSheets();
  show('play');
  $('shopName').textContent = st.shop;
  const tag = mode === 'practice' ? ' ・ 練習' : '';
  if (st.daily) $('districtName').textContent = `日替わり ・ ${st.daily}${tag}`;
  else {
    const d = DISTRICTS[st.district - 1];
    $('districtName').textContent = `第${d.id}地区 ${d.name} ・ ${STAGES.filter((x) => x.district === d.id).indexOf(st) + 1}軒目${tag}`;
  }
  const art = signUrl(st.sign);
  $('signDim').src = art; $('signLit').src = art; $('resultSign').src = art;
  document.documentElement.style.setProperty('--glow', signGlow(st.sign));
  $('street').classList.remove('lit');
  $('streetGlow').style.opacity = '0';
  $('sign').classList.remove('done');
  buildOrder();
  updateSign(false);
  $('goalStars').innerHTML = [st.medals?.left != null ? `★${st.medals.left}組以上<br>残して修理` : '', st.medals?.chain != null ? `★${st.medals.chain}連鎖して<br>修理` : ''].filter(Boolean).join('<br>');
  $('goalStars').parentElement.hidden = !$('goalStars').innerHTML;
  bits.length = 0; shake = null; squash = null;
  spawn();
  if (!st.daily) { save.last = stageIndex; writeSave(); }
}

function spawn() {
  piece = { col: L.SPAWN_COL, y: L.ROWS, born: performance.now(), rot: 0, waiting: G.used === 0, lock: 0, ext: 0, landed: false };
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
// 指での「落とす」は、出てきたばかりの組には効かない（2回押してしまい、次の組まで落とす事故を防ぐ）
const DROP_GUARD_MS = 250;
function hardDrop({ touch = false } = {}) {
  if (!canAct()) return;
  if (touch && performance.now() - piece.born < DROP_GUARD_MS) return;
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
  const row = G.cols[col].length;
  const r = L.dropPiece(G, col, rot);
  phase = 'resolve';
  squash = { col, row, t: 0 };
  splashAt(col, row);
  anim = { steps: r.steps, i: 0, t: -JUICE.hitstop, part: 'flash', placed: r.placed, col, chainShown: 0, fromY };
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
  const st = cur;
  const win = G.result === 'win';
  const left = L.piecesLeft(G);
  setHint(win ? `<b>${st.shop}に灯りが戻った！</b>` : '<span class="r">修理できなかった…</span>');
  if (win) {
    sfx.win();
    $('street').classList.add('lit');
    $('streetGlow').style.opacity = '1';
    $('sign').classList.add('done');
    updateSign(true, 1);
    startShake(JUICE.shakeRepair);
    vibrate([20, 40, 30]);
    const run = { score: G.score, maxChain: G.maxChain, left, medals: L.medalsOf(st, G) };
    if (st.daily) save.records.daily[st.daily] = L.mergeRecord(save.records.daily[st.daily], run);
    else {
      lastWasNew = !isRepaired(st.id);
      save.records[mode][st.id] = L.mergeRecord(save.records[mode][st.id], run);
    }
    writeSave();
  } else sfx.lose();
  setTimeout(() => showResult(win), win ? 1500 : 700);
}

let lastWasNew = false;
function medalList(st) {
  const ok = L.medalsOf(st, G);
  const m = [{ name: '看板を修理する', ok: ok[0] }];
  if (st.medals?.left != null) m.push({ name: `残り${st.medals.left}組以上で修理`, ok: ok[1] });
  if (st.medals?.chain != null) m.push({ name: `${st.medals.chain}連鎖を起こして修理`, ok: ok[2] });
  return m;
}

function showResult(win) {
  const st = cur;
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
  const allLit = repairedCount() === STAGES.length;
  const isLast = !st.daily && stageIndex === STAGES.length - 1;
  const hasNext = win && !st.daily && !isLast;
  $('nextBtn').hidden = !(hasNext || (win && isLast));
  $('nextBtn').textContent = hasNext ? '次の店へ' : '街の地図を見る';
  $('againBtn').textContent = 'もう一度';
  $('againBtn').classList.toggle('primary', !win);
  $('shareBtn').hidden = !win;
  $('slowBtn').hidden = win || mode === 'practice';
  if (st.daily) {
    $('resultKicker').textContent = win ? '日替わり 修理完了' : '日替わり 修理できなかった';
    if (win) $('resultTitle').textContent = `最大${G.maxChain}連鎖・${G.score}点`;
    const rec = save.records.daily[st.daily];
    if (win) $('resultLetter').textContent = `今日（${st.daily}）の最高：${rec.bestChain}連鎖・${rec.bestScore}点。みんな同じ盤面です。`;
    $('medals').innerHTML = '';
  } else if (win) {
    const d = DISTRICTS[st.district - 1];
    const lastInDistrict = STAGES.filter((x) => x.district === d.id).at(-1) === st;
    const extra = isLast && allLit ? '\n\n街じゅうの16の看板に、灯りが戻りました。'
      : lastWasNew && lastInDistrict ? `\n\n${d.name}の4軒に灯りが戻った！ ${DISTRICTS[d.id]?.name ? `次は${DISTRICTS[d.id].name}へ。` : ''}` : '';
    $('resultLetter').textContent = st.letter + extra;
  }
  // 落とすの連打がそのまま結果画面のボタンに入らないよう、出た直後は少しだけ押せなくする
  sheet.classList.add('arming'); setTimeout(() => sheet.classList.remove('arming'), 700);
  if (win) { const p = sheet.querySelector('.pillar'); p.classList.remove('go'); void p.offsetWidth; if (!calm) p.classList.add('go'); }
  sheet.hidden = false;
}

function closeSheets() { for (const id of ['resultSheet', 'pauseSheet', 'selectSheet', 'shareSheet']) $(id).hidden = true; }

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
  // 左右と下は切らない（光が四角く切れないように）。全部灯ったら上も開ける
  const top = shown >= 1 ? -40 : (1 - shown) * 100;
  $('signLit').style.clipPath = `inset(${top.toFixed(1)}% -40% -40% -40%)`;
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
  const st = cur;
  const rem = L.remaining(G);
  const p = piece ? pieceStr() : '';
  const bottom = p[2];
  if (st.guide === 'cycle' && G.used === 0 && piece) {
    if (bottom !== 'R') return setHint(`看板に要るのは<span class="r">赤</span>3つ。<b class="k-swap">${ICON_SWAP}入れ替え</b>で<span class="r">赤</span>をいちばん下へ（上の電球が下へ移る）`, ['btnCycle'], true);
    if (piece.col !== 2) return setHint(`${piece.col < 2 ? '▶' : '◀'} をあと<b>${Math.abs(piece.col - 2)}回</b>。<span class="r">赤</span>2つのとなりへ`, [piece.col < 2 ? 'btnRight' : 'btnLeft'], true);
    return setHint(`点線が落ちる場所。<b class="k-drop">${ICON_DROP}落とす</b>と赤が3つ並ぶ！`, ['btnDrop'], true);
  }
  if (st.guide === 'chain' && G.used === 0 && piece) {
    if (piece.col < 4) return setHint(`▶ をあと<b>${4 - piece.col}回</b>（盤面を横になぞっても動く）。<span class="r">赤</span>が横に3つ並ぶ`, ['btnRight'], true);
    if (bottom !== 'R') return setHint(`<b class="k-swap">${ICON_SWAP}入れ替え</b>で<span class="r">赤</span>を下に`, ['btnCycle'], true);
    if (piece.col > 4) return setHint('◀ で1つ左へ', ['btnLeft'], true);
    return setHint(`<b class="k-drop">${ICON_DROP}落とす</b>。赤が消えたら、上の水色が落ちて…？`, ['btnDrop'], true);
  }
  if (st.guide === 'diagonal' && G.used === 0 && piece) {
    if (bottom !== 'B') return setHint(`<b>斜め</b>にそろえても消える。<b class="k-swap">${ICON_SWAP}入れ替え</b>（盤面をタップでも）で水色を下に`, ['btnCycle'], true);
    if (piece.col !== 2) return setHint(`${piece.col < 2 ? '▶' : '◀'} をあと<b>${Math.abs(piece.col - 2)}回</b>（水色が斜めに並ぶ場所へ）`, [piece.col < 2 ? 'btnRight' : 'btnLeft'], true);
    return setHint(`水色が<b>斜め</b>に3つ。<b class="k-drop">${ICON_DROP}落とす</b>`, ['btnDrop'], true);
  }
  const need = Object.entries(rem).filter(([, n]) => n > 0).map(([c, n]) => `<b style="color:${L.COLOR_INFO[c].hex}">${L.COLOR_INFO[c].name}</b>あと${n}`).join('・');
  if (st.guide === 'rust' && G.used < 2) return setHint('茶色い殻の電球は<b>錆</b>。そろえても消えない。<b>上下左右のとなり</b>で電球を消すと、殻が外れる');
  if (st.guide === 'violet' && G.used < 2) return setHint(`<b style="color:${L.COLOR_INFO.P.hex}">紫の★</b>が加わって5色に。${need}`);
  if (st.guide === 'three' && G.used < 2) return setHint(`注文が<b>3色</b>に。${need}`);
  if (st.daily && G.used < 2) return setHint(`日替わり：みんな同じ盤面。<b>連鎖</b>で点を伸ばそう ／ ${need}`);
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
  const py = yOverride ?? yPix(y);
  // 着地のつぶれ：置いた3つを、底を支点に横へつぶしてすぐ戻す
  if (squash && !calm && x === squash.col && y >= squash.row && y < squash.row + 3 && yOverride == null) {
    const u = Math.min(1, squash.t / JUICE.squashMs); const a = JUICE.squash * Math.sin(Math.PI * u) * (1 - (y - squash.row) * 0.25);
    const by = yPix(squash.row) + cell;
    ctx.save(); ctx.translate(x * cell + cell / 2, by); ctx.scale(1 + a, 1 - a); ctx.translate(-(x * cell + cell / 2), -by);
    drawBulb(ctx, ch, x * cell, py, cell, k, alpha, scale);
    ctx.restore();
    return;
  }
  drawBulb(ctx, ch, x * cell, py, cell, k, alpha, scale);
}
function drawAnim(ctx, now) {
  const { cell } = geo;
  const st = anim.steps[anim.i];
  if (anim.part === 'flash') {
    const set = new Set(st.set);
    const k = Math.max(0, anim.t) / T.flash;
    const stopped = anim.t < 0; // ヒットストップ中：白く光って止まる
    for (let x = 0; x < L.COLS; x++) for (let y = 0; y < st.before[x].length; y++) {
      const ch = st.before[x][y];
      if (set.has(x * 100 + y)) drawCell(ctx, ch, x, y, 'flash', stopped ? 1 : 1 - k * 0.6, stopped ? 1.12 : 1 + k * 0.25);
      else drawCell(ctx, ch, x, y);
    }
    if (stopped) return;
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
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i]; b.t += dt; const s = dt / 1000;
    b.vy += 900 * s; b.x += b.vx * s; b.y += b.vy * s;
    const k = b.t / b.life;
    if (k >= 1) { bits.splice(i, 1); continue; }
    ctx.globalAlpha = 1 - k; ctx.fillStyle = b.color;
    if (b.shard) { ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.t / 60); ctx.fillRect(-b.r, -b.r * 0.5, b.r * 2, b.r); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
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

// 4 かけら：消えた電球のガラス片が四方へはじける
function boardPoint(x, y) {
  const br = $('board').getBoundingClientRect(); const { cell } = geo;
  return [br.left + x * cell + cell / 2, br.top + yPix(y) + cell / 2];
}
function burst(step) {
  if (calm) return;
  for (const k of step.set) {
    const x = Math.floor(k / 100); const y = k % 100;
    const [px, py] = boardPoint(x, y);
    const color = L.COLOR_INFO[step.before[x][y].toUpperCase()].hex;
    for (let n = 0; n < JUICE.shards; n++) {
      const a = Math.random() * Math.PI * 2; const v = 120 + Math.random() * 220;
      bits.push({ x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, life: 380 + Math.random() * 160, t: 0, r: 1.6 + Math.random() * 2.2, color, shard: true });
    }
  }
}
// 13 水しぶき：置いた所の足もとから小さくはねる
function splashAt(col, row) {
  if (calm || !geo.cell) return;
  const br = $('board').getBoundingClientRect(); const { cell } = geo;
  const px = br.left + col * cell + cell / 2; const py = br.top + yPix(row) + cell;
  for (let n = 0; n < JUICE.splash; n++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2; const v = 70 + Math.random() * 110;
    bits.push({ x: px + (Math.random() - 0.5) * cell * 0.6, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 300 + Math.random() * 120, t: 0, r: 1.2 + Math.random(), color: '#bfe8ff' });
  }
}
// 5 得点が跳ねる
function popScore(step) {
  const wrap = $('boardWrap'); const board = $('board');
  const xs = step.set.map((k) => Math.floor(k / 100)); const ys = step.set.map((k) => k % 100);
  const cx = (Math.min(...xs) + Math.max(...xs) + 1) / 2 * geo.cell; const cy = yPix((Math.min(...ys) + Math.max(...ys)) / 2) + geo.cell / 2;
  const el = document.createElement('span');
  el.className = 'pop'; el.textContent = `+${step.score}`;
  el.style.left = `${board.offsetLeft + cx}px`; el.style.top = `${board.offsetTop + cy}px`;
  $('pops').append(el);
  setTimeout(() => el.remove(), JUICE.popMs);
}
// 2 画面の揺れ
function startShake(amp) { if (!calm) shake = { t: 0, amp }; }
function vibrate(p) { if (!calm && navigator.vibrate) try { navigator.vibrate(p); } catch { /* */ } }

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
  if (squash) { squash.t += dt; boardDirty = true; if (squash.t > JUICE.squashMs) squash = null; }
  const wrap = $('boardWrap');
  if (shake) {
    shake.t += dt; const k = 1 - shake.t / JUICE.shakeMs;
    if (k <= 0) { shake = null; wrap.style.transform = ''; }
    else wrap.style.transform = `translate(${((Math.random() - 0.5) * 2 * shake.amp * k).toFixed(1)}px, ${((Math.random() - 0.5) * 2 * shake.amp * k).toFixed(1)}px)`;
  }
  if (app.dataset.screen === 'play' && (boardDirty || anim || (piece && phase === 'fall'))) { drawBoard(now); boardDirty = false; }
  drawParticles(dt);
  requestAnimationFrame(tick);
}

function update(dt) {
  if (phase === 'fall' && piece) {
    if (piece.waiting) return;
    const ly = landY();
    const ms = soft ? T.softMs : fallMs();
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
      if (anim.t >= 0 && anim.chainShown < st.chain) {
        anim.chainShown = st.chain;
        sfx.clear(st.chain); popChain(st.chain); spawnParticles(st); burst(st); popScore(st);
        if (st.chain >= 2) startShake(JUICE.shake * Math.min(3, st.chain - 1));
        vibrate(st.chain >= 2 ? [12, 30, 12] : 10);
        // 看板の数字をこの段のぶんだけ進める
        const bumped = [];
        for (const [c, n] of Object.entries(st.counts)) if (c in shownGot) { shownGot[c] += n; bumped.push(c); }
        updateOrder(bumped); updateSign(true);
      }
      if (anim.t >= T.flash) { anim.part = 'fall'; anim.t = 0; }
    } else if (anim.t >= (st.moves.length ? T.fall : 0)) {
      anim.i += 1; anim.t = -JUICE.hitstop * 0.6; anim.part = 'flash';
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
function bindHold(el, onPress, { repeat = false, onHoldStart, onHoldEnd, onTap, onRelease } = {}) {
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
    onRelease?.();
    if (e) e.preventDefault();
  };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', end);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  // キーボードで押したとき（Enter/Space）
  el.addEventListener('click', (e) => { if (e.detail === 0) { if (onPress) onPress(); onTap?.(); onRelease?.(); } });
}
bindHold($('btnLeft'), () => move(-1), { repeat: true });
bindHold($('btnRight'), () => move(1), { repeat: true });
bindHold($('btnCycle'), () => rotate());
// 落とす：指を離したときに一気に落とす。押したまま指をずらして外せば取り消せる
(() => {
  const el = $('btnDrop'); let down = false;
  // 見えている丸の中だけを押せる範囲にする（四角い角や、隣のボタンとの隙間を押しても落ちない）
  const inCircle = (e, extra = 0) => {
    const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
    return Math.hypot(e.clientX - cx, e.clientY - cy) <= r.width / 2 + extra;
  };
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); sfx.unlock(); if (!inCircle(e)) return; down = true; el.classList.add('held'); });
  const cancel = () => { down = false; el.classList.remove('held'); };
  el.addEventListener('pointerup', (e) => { e.preventDefault(); if (down) { cancel(); if (inCircle(e, 10)) hardDrop({ touch: true }); } });
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('click', (e) => { if (e.detail === 0) hardDrop(); });
})();

// 盤面を直接さわる（テトリスのスマホ版と同じ）：
// 横になぞる＝指について1列ずつ動く／軽くタップ＝入れ替え／下へ強くはらう＝落とす
(() => {
  const cv = $('board'); let g = null;
  cv.addEventListener('pointerdown', (e) => {
    sfx.unlock();
    g = { x: e.clientX, y: e.clientY, t: performance.now(), col: piece ? piece.col : 0, moved: false, id: e.pointerId };
    try { cv.setPointerCapture(e.pointerId); } catch { /* */ }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id || !canAct()) return;
    const dx = e.clientX - g.x;
    const steps = Math.trunc(dx / (geo.cell * 0.8));
    if (!g.moved && Math.abs(dx) < 14) return;
    const target = Math.max(0, Math.min(L.COLS - 1, g.col + steps));
    if (target !== piece.col) { moveTo(target); g.moved = true; }
  });
  const up = (e) => {
    if (!g || e.pointerId !== g.id) return;
    const gg = g; g = null;
    if (e.type === 'pointercancel' || !canAct() || gg.moved) return;
    const dx = e.clientX - gg.x; const dy = e.clientY - gg.y; const ms = performance.now() - gg.t;
    if (dy > 70 && dy > Math.abs(dx) * 2 && ms < 350) { hardDrop({ touch: true }); return; }
    if (Math.abs(dx) < 14 && Math.abs(dy) < 14 && ms < 400) rotate();
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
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
  for (let i = 0; i < STAGES.length; i++) if (!isRepaired(STAGES[i].id)) return i;
  return STAGES.length - 1;
}
const isUnlocked = (i) => i === 0 || isRepaired(STAGES[i].id) || isRepaired(STAGES[i - 1].id);
$('startBtn').addEventListener('click', () => { sfx.unlock(); const n = repairedCount(); startStage(n === 0 || n === STAGES.length ? 0 : firstUncleared()); });
$('continueBtn').addEventListener('click', () => { sfx.unlock(); startStage(firstUncleared()); });
$('selectBtn').addEventListener('click', () => openMap());
$('selectClose').addEventListener('click', () => { $('selectSheet').hidden = true; if (app.dataset.screen === 'play' && phase !== 'over') $('pauseSheet').hidden = false; });
$('dailyBtn').addEventListener('click', () => { sfx.unlock(); startDaily(); });
$('practiceBtn').addEventListener('click', () => { mode = mode === 'practice' ? 'normal' : 'practice'; save.practice = mode === 'practice'; writeSave(); updateSoundLabels(); });
$('soundBtn').addEventListener('click', () => { sfx.on = !sfx.on; sfx.unlock(); updateSoundLabels(); });
$('pauseSound').addEventListener('click', () => { sfx.on = !sfx.on; updateSoundLabels(); });
$('pauseMotion').addEventListener('click', () => {
  calm = !calm; save.calm = calm; writeSave(); app.classList.toggle('calm', calm); updateSoundLabels();
  if (calm) { streetRain.clear(); titleRain.clear(); }
});
$('pausePractice').addEventListener('click', () => { mode = mode === 'practice' ? 'normal' : 'practice'; save.practice = mode === 'practice'; writeSave(); updateSoundLabels(); });
$('slowBtn').addEventListener('click', () => { mode = 'practice'; save.practice = true; writeSave(); updateSoundLabels(); restart(); });
$('pauseMap').addEventListener('click', () => { $('pauseSheet').hidden = true; openMap(); });
$('pauseBtn').addEventListener('click', () => pause());
$('resumeBtn').addEventListener('click', () => resume());
const restart = () => (cur.daily ? startDaily(cur.daily) : startStage(stageIndex));
$('retryBtn').addEventListener('click', restart);
$('toTitleBtn').addEventListener('click', () => toTitle());
$('nextBtn').addEventListener('click', () => {
  if (!cur.daily && stageIndex + 1 < STAGES.length) startStage(stageIndex + 1);
  else { toTitle(); openMap(); }
});
$('againBtn').addEventListener('click', restart);
$('resultTitleBtn').addEventListener('click', () => toTitle());
$('shareBtn').addEventListener('click', () => openShare());

function toTitle() {
  closeSheets(); paused = false; G = null; piece = null; phase = 'idle'; particles.length = 0; bits.length = 0;
  $('boardWrap').style.transform = ''; shake = null;
  refreshTitle(); show('title');
}

// ---------- 街の地図（地区えらび・看板の図鑑・店主の手紙） ----------
let mapDistrict = 1;
function openMap() {
  mapDistrict = STAGES[firstUncleared()].district;
  if (repairedCount() === STAGES.length) mapDistrict = 4;
  buildShopList();
  $('selectSheet').hidden = false;
}
function buildShopList() {
  const n = repairedCount();
  $('panoCount').textContent = n === STAGES.length ? '街じゅうに灯りが戻った！ 16 / 16' : `街の灯り ${n} / ${STAGES.length}`;
  $('panoDark').style.opacity = String(0.88 * (1 - n / STAGES.length));
  const tabs = $('districtTabs'); tabs.innerHTML = '';
  for (const d of DISTRICTS) {
    const lit = STAGES.filter((st) => st.district === d.id && isRepaired(st.id)).length;
    const first = STAGES.findIndex((st) => st.district === d.id);
    const locked = !isUnlocked(first);
    const t = document.createElement('button'); t.type = 'button'; t.className = `tab${d.id === mapDistrict ? ' on' : ''}${locked ? ' locked' : ''}`;
    t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', String(d.id === mapDistrict));
    t.style.setProperty('--c', d.glow);
    t.innerHTML = `<span>${d.name}</span><small>${locked ? '🔒まだ' : `${lit}/4`}</small>`;
    t.addEventListener('click', () => { mapDistrict = d.id; buildShopList(); });
    tabs.append(t);
  }
  const box = $('shopList'); box.innerHTML = '';
  $('shopLetter').textContent = '';
  STAGES.forEach((st, i) => {
    if (st.district !== mapDistrict) return;
    const rec = save.records.normal[st.id]; const prc = save.records.practice[st.id];
    const fixed = isRepaired(st.id); const open = isUnlocked(i);
    const b = document.createElement('button'); b.type = 'button';
    b.className = `shop${fixed ? ' lit' : ' dark'}${open ? '' : ' locked'}`;
    b.style.setProperty('--glow', signGlow(st.sign));
    const medals = (rec?.medals || []).map((m, k) => m || prc?.medals?.[k]);
    const idx = [0].concat(st.medals?.left != null ? [1] : [], st.medals?.chain != null ? [2] : []);
    const stars = idx.map((k) => `<i class="${medals[k] || prc?.medals?.[k] ? 'got' : ''}">★</i>`).join('');
    const recLine = rec ? `最高${rec.bestChain}連鎖・残り${rec.bestLeft}組` : prc ? `練習：${prc.bestChain}連鎖・残り${prc.bestLeft}組` : open ? '<b class="go">▶ 修理しに行く</b>' : isUnlocked(i - 1) ? `${STAGES[i - 1].shop}を直すと行ける` : '前の店を直すと行ける';
    b.innerHTML = `<img src="${signUrl(st.sign)}" alt=""><span class="nm">${st.id}. ${open || fixed ? st.shop : '？？？'}</span><span class="md">${fixed ? stars : ''}</span><span class="rc">${recLine}</span>`;
    b.setAttribute('aria-label', `${st.id}. ${open ? st.shop : '未解放の店'} ${fixed ? '修理済み' : open ? '未修理' : '前の店を直すと行ける'}`);
    if (open) b.addEventListener('click', () => startStage(i));
    else b.disabled = true;
    if (fixed) {
      b.addEventListener('pointerenter', () => { $('shopLetter').textContent = `「${st.letter}」`; });
      b.addEventListener('focus', () => { $('shopLetter').textContent = `「${st.letter}」`; });
    }
    box.append(b);
  });
  // 手紙：この地区で直した店の手紙をいちばん新しいものから1つ見せる
  const lastFixed = STAGES.filter((st) => st.district === mapDistrict && isRepaired(st.id)).at(-1);
  $('shopLetter').textContent = lastFixed ? `「${lastFixed.letter}」` : 'この地区の看板は、まだ灯っていない。';
}

// ---------- 共有（実際の結果から、画像と文と挑戦リンクを作る） ----------
let shareData = null;
const loadImg = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
async function makeShareImage() {
  const W = 1200; const H = 630;
  const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = cv.getContext('2d');
  const st = cur;
  const [bgImg, signImg] = await Promise.all([loadImg('art/bg-street.webp'), loadImg(signUrl(st.sign))]);
  ctx.fillStyle = '#15141b'; ctx.fillRect(0, 0, W, H);
  if (bgImg) { ctx.filter = 'brightness(.85) saturate(1.15)'; ctx.drawImage(bgImg, 0, -120, W, W * bgImg.height / bgImg.width); ctx.filter = 'none'; }
  // 濡れた路面に看板の色が映る
  const glow = signGlow(st.sign, 0.55);
  let g = ctx.createRadialGradient(820, 250, 20, 820, 250, 420); g.addColorStop(0, glow); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  g = ctx.createLinearGradient(0, H * 0.62, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, glow);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over';
  // 雨
  ctx.strokeStyle = 'rgba(220,230,245,.22)'; ctx.lineWidth = 1.2;
  let sd = 3; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  for (let i = 0; i < 160; i++) { const x = rnd() * W; const y = rnd() * H; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4, y - 22); ctx.stroke(); }
  // 看板
  if (signImg) {
    const h = 330; const w = h * (signImg.width / signImg.height || 0.9);
    ctx.save(); ctx.shadowColor = signGlow(st.sign, 1); ctx.shadowBlur = 40;
    ctx.drawImage(signImg, 820 - w / 2, 60, w, h); ctx.restore();
  }
  // 左：作品名と、通常／練習
  ctx.save(); ctx.textAlign = 'left'; ctx.shadowColor = '#000'; ctx.shadowBlur = 10;
  ctx.fillStyle = 'rgba(12,11,18,.72)'; ctx.beginPath(); ctx.roundRect(40, 40, 420, 190, 18); ctx.fill();
  ctx.fillStyle = '#f2efe8'; ctx.font = '800 34px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif'; ctx.fillText('雨の街の', 70, 100);
  ctx.fillStyle = '#fff'; ctx.shadowColor = '#ff3b4e'; ctx.shadowBlur = 24; ctx.font = '900 54px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif'; ctx.fillText('ネオン修理屋', 70, 166);
  ctx.shadowColor = '#000'; ctx.shadowBlur = 6; ctx.fillStyle = mode === 'practice' ? '#9ff' : '#ffd23a'; ctx.font = '700 24px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';
  ctx.fillText(st.daily ? '日替わり（みんな同じ盤面）' : mode === 'practice' ? '練習モード（ゆっくり）' : '通常モード', 70, 208);
  ctx.restore();
  {
  }
  // 文字
  ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.shadowColor = '#000'; ctx.shadowBlur = 8;
  ctx.font = '900 46px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';
  ctx.fillText(st.daily ? `日替わり ${st.daily}` : `${st.shop}に灯りが戻った`, 820, 440);
  ctx.font = '800 34px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';
  const ch = G.maxChain >= 2 ? `最大${G.maxChain}連鎖 ・ ` : '';
  const stats = st.daily ? `${ch}${G.score}点` : `${ch}残り${L.piecesLeft(G)}組`;
  ctx.fillStyle = '#ffd23a'; ctx.fillText(stats, 820, 494);
  const got = L.medalsOf(st, G).filter(Boolean).length; const all = 1 + (st.medals?.left != null) + (st.medals?.chain != null);
  if (!st.daily) { ctx.font = '700 28px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif'; ctx.fillStyle = '#e8e4dc'; ctx.fillText(`メダル ${'★'.repeat(got)}${'☆'.repeat(all - got)}`, 820, 548); }
  ctx.shadowBlur = 0;
  return cv;
}
async function openShare() {
  const st = cur;
  const text = L.shareText({ shop: st.shop, maxChain: G.maxChain, left: L.piecesLeft(G), mode, daily: st.daily, score: G.score });
  const url = st.daily ? L.challengeUrl({ daily: st.daily }) : L.challengeUrl({ stageId: st.id, seed: st.seed, mode });
  const cv = await makeShareImage();
  shareData = { text, url, cv, blob: null };
  try { shareData.blob = await new Promise((res) => cv.toBlob(res, 'image/png')); } catch { /* */ }
  $('shareImg').src = cv.toDataURL('image/png');
  $('shareText').textContent = text;
  $('shareUrl').textContent = url;
  $('shareNote').textContent = '押したときだけ共有します。自動では投稿しません。';
  $('shareSheet').hidden = false;
}
async function copyShare() {
  const all = `${shareData.text}\n${shareData.url}`;
  try { await navigator.clipboard.writeText(all); $('shareNote').textContent = 'コピーしました。好きな所に貼りつけてください。'; return true; } catch { /* */ }
  // コピーできない環境：文とURLを選んで手でコピーできるようにする
  const r = document.createRange(); r.setStartBefore($('shareText')); r.setEndAfter($('shareUrl'));
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  $('shareNote').textContent = 'コピーできませんでした。上の文とURLを長押しでコピーしてください。';
  return false;
}
$('shareGo').addEventListener('click', async () => {
  if (!shareData) return;
  const file = shareData.blob ? new File([shareData.blob], 'rainy-neon-repair.png', { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: shareData.text, url: shareData.url }); return; }
    if (navigator.share) { await navigator.share({ title: '雨の街のネオン修理屋', text: shareData.text, url: shareData.url }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; /* キャンセルは何もしない */ }
  await copyShare();
});
$('shareCopy').addEventListener('click', () => copyShare());
$('shareSave').addEventListener('click', () => {
  if (!shareData) return;
  const a = document.createElement('a'); a.download = 'rainy-neon-repair.png'; a.href = shareData.cv.toDataURL('image/png');
  document.body.append(a); a.click(); a.remove();
  $('shareNote').textContent = '画像を保存しました。';
});
$('shareClose').addEventListener('click', () => { $('shareSheet').hidden = true; });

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
  const el = $('chainPop'); el.textContent = '2連鎖！'; el.style.opacity = '1'; el.style.top = '62%'; el.style.left = '30%'; el.style.transform = 'translate(-50%,-50%) scale(1)';
  app.classList.add('og');
  $('streetGlow').style.opacity = '.5';
  boardDirty = true;
}

// ---------- 起動（挑戦リンク：?stage=2&seed=1002&v=1&mode=normal ／ ?daily=2026-12-08&v=1） ----------
refreshTitle();
titleRain.resize();
if (OG) ogScene();
else if (params.has('daily') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('daily'))) startDaily(params.get('daily'));
else if (params.has('stage')) {
  const pm = params.get('mode');
  startStage(Math.max(0, Math.min(STAGES.length - 1, (+params.get('stage') || 1) - 1)), pm === 'practice' || pm === 'normal' ? { mode: pm } : {});
} else show('title');
requestAnimationFrame((t) => { last = t; tick(t); });

// テストと確認用（ゲームの操作には使わない）
window.__rnr = { get state() { return G; }, get piece() { return piece; }, get phase() { return phase; }, startStage, startDaily, hardDrop, rotate, move, openMap, openShare, save };
