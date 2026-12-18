// スイーツ相撲：よくばり大一番 — 画面と操作
import * as L from './logic.js';
import { art, loadArt, drawMochiFront, drawArena, drawBody, drawSnapshot, SHAPE_CHAR, shapePath } from './render.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const COLORS = L.COLORS;

// 演出の強さ（ここで調整）
const JUICE = { shake: 5, shakeJ: 320, flash: 0.06, sparks: 10, flyTime: 320, revealTime: 1000, allReadyWait: 600 };

// ---- 保存 ----
const SAVE_KEY = 'sweets-sumo.v1';
let save = { played: false, mealSeen: false, guided: {}, cleared: {}, belts: {}, wear: 0, motion: true };
try { save = { ...save, ...JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') }; } catch { /* 保存できない環境でも遊べる */ }
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* */ } };
const reduceMotion = () => !save.motion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---- 名前 ----
function who(i, card) {
  if (i === 0) return { name: 'あなた', persona: '青', full: 'あなた（青）' };
  const p = L.PERSONAS[card.cpus[i - 1]];
  return { name: COLORS[i].name, persona: p.name, full: `${COLORS[i].name}（${p.name}）` };
}
const dotHtml = (i) => `<i class="dot" style="background:${COLORS[i].hex}">${SHAPE_CHAR[COLORS[i].shape]}</i>`;

// ---- 画面切り替え ----
const SCREENS = ['title', 'cards', 'meal', 'sumo', 'belts'];
function show(id) {
  for (const s of SCREENS) $(s).hidden = s !== id;
  $('app').dataset.screen = id;
  window.scrollTo(0, 0);
}
function closeSheets() { for (const id of ['resultSheet', 'pauseSheet', 'shareSheet', 'beltSheet']) $(id).hidden = true; }

// ---- 遊びの状態 ----
let set = null; let match = null; let card = null;
let lastWinRes = null;

// ---- URL（共有された挑戦） ----
const params = new URLSearchParams(location.search);
const urlCard = L.cardByNo(params.get('card'));
const urlSeed = params.get('seed') != null && /^\d{1,10}$/.test(params.get('seed')) ? Number(params.get('seed')) >>> 0 : null;
const challenge = urlCard && urlSeed != null ? { card: urlCard.no, seed: urlSeed } : null;

// ---- タイトル ----
function renderTitle() {
  const nb = Object.keys(save.belts).filter((k) => save.belts[k]).length;
  $('beltsBtn').textContent = `帯コレクション ${nb}/12`;
  $('soundBtn').textContent = `音：${sfx.on ? 'オン' : 'オフ'}`; $('soundBtn').setAttribute('aria-pressed', String(sfx.on));
  $('motionBtn').textContent = `揺れ：${save.motion ? 'あり' : 'なし'}`; $('motionBtn').setAttribute('aria-pressed', String(!save.motion));
  if (challenge) {
    $('challenge').hidden = false;
    $('challenge').textContent = `共有された挑戦：カード${challenge.card}『${L.cardByNo(challenge.card).name}』（同じ皿の並びと CPU）`;
    $('soloBtn').textContent = 'この条件で遊ぶ';
  }
}
$('soloBtn').addEventListener('click', () => {
  sfx.unlock();
  if (challenge) { startSet(challenge.card, challenge.seed); return; }
  if (!save.played) { startSet(1, newSeed()); return; }
  openCards();
});
$('soundBtn').addEventListener('click', () => { sfx.on = !sfx.on; renderTitle(); if (sfx.on) sfx.pick(); });
$('motionBtn').addEventListener('click', () => { save.motion = !save.motion; persist(); renderTitle(); });

const newSeed = () => (Math.floor(Math.random() * 1e9) + 1) >>> 0;

// ---- カード（4大会×3枚。前のカードでセット優勝すると次が開く） ----
const beltImg = (no) => `art/belt-${String(no).padStart(2, '0')}.webp`;
function openCards() {
  closeSheets();
  const list = $('cardList'); list.innerHTML = '';
  let nextNo = null;
  for (const c of L.CARDS) if (nextNo == null && L.cardOpen(c.no, save.cleared) && !save.cleared[c.no]) nextNo = c.no;
  for (const cup of L.CUPS) {
    const h = document.createElement('h3'); h.className = `cup-head cup${cup.no}`;
    const got = L.CARDS.filter((c) => c.cup === cup.no && save.belts[c.no]).length;
    h.innerHTML = `<span>第${cup.no}大会　${cup.name}</span><small>${TIER_NAME[L.CARDS.find((c) => c.cup === cup.no).tier]}・帯 ${got}/3</small>`;
    list.appendChild(h);
    for (const c of L.CARDS.filter((x) => x.cup === cup.no)) {
      const open = L.cardOpen(c.no, save.cleared);
      const b = document.createElement('button'); b.type = 'button'; b.className = `card${open ? '' : ' locked'}`; b.dataset.card = String(c.no);
      const belt = L.BELTS[c.no - 1];
      if (!open) {
        b.disabled = true;
        b.innerHTML = `<span class="card-no">${c.no}</span><span class="card-name">${c.name}</span><span class="card-lock">🔒 カード${c.no - 1}で優勝すると開く</span><img class="card-belt shadow" src="${beltImg(c.no)}" alt="">`;
      } else {
        const cpus = c.cpus.map((p, k) => `<span class="cpu-chip" title="${L.PERSONAS[p].how}"><i style="background:${COLORS[k + 1].hex}"></i>${COLORS[k + 1].name}・${L.PERSONAS[p].name}</span>`).join('');
        const badge = save.cleared[c.no] ? '<span class="card-badge">優勝</span>' : c.no === nextNo ? '<span class="card-badge first">次はここ</span>' : '';
        const has = !!save.belts[c.no];
        b.innerHTML = `<span class="card-no">${c.no}</span><span class="card-name">${c.name}${badge}</span><span class="card-cpus">${cpus}</span><span class="card-lesson">ねらい：${c.lesson}</span><span class="card-beltline${has ? ' got' : ''}">${has ? '獲得' : '帯'}：${belt.name}${has ? '' : `（${belt.cond}）`}</span><img class="card-belt${has ? '' : ' shadow'}" src="${beltImg(c.no)}" alt="${has ? belt.name : ''}">`;
        b.addEventListener('click', () => startSet(c.no, newSeed()));
      }
      list.appendChild(b);
    }
  }
  show('cards');
  const nx = nextNo && list.querySelector(`[data-card="${nextNo}"]`);
  if (nx && nextNo > 2) nx.scrollIntoView({ block: 'center' });
}
const TIER_NAME = { gentle: 'はじめて', intro: '入門', standard: '標準', hard: '上級' };

// ---- 帯コレクション（12本。取った帯は自分の力士に付けられる。能力の差はない） ----
function openBelts() {
  closeSheets();
  const grid = $('beltGrid'); grid.innerHTML = '';
  const n = Object.keys(save.belts).filter((k) => save.belts[k]).length;
  $('beltCount').textContent = `${n} / 12`;
  for (const bt of L.BELTS) {
    const has = !!save.belts[bt.no]; const c = L.cardByNo(bt.no);
    const el = document.createElement('button'); el.type = 'button'; el.className = `belt-cell${has ? ' got' : ''}${save.wear === bt.no ? ' wearing' : ''}`;
    el.innerHTML = `<img src="${beltImg(bt.no)}" alt="${has ? bt.name : '未獲得の帯'}" class="${has ? '' : 'shadow'}"><b>${has ? bt.name : '？？？帯'}</b><small>カード${c.no}『${c.name}』</small><span class="belt-cond">${bt.cond}</span>${has ? `<span class="belt-wear">${save.wear === bt.no ? '付けている' : 'タップで付ける'}</span>` : ''}`;
    if (has) el.addEventListener('click', () => { save.wear = save.wear === bt.no ? 0 : bt.no; persist(); sfx.pick(); openBelts(); });
    else el.disabled = true;
    grid.appendChild(el);
  }
  $('beltPreview').hidden = !save.wear;
  if (save.wear) {
    const cv = $('beltPreview'); const g = cv.getContext('2d');
    drawMochiFront(g, cv.width, cv.height, { color: COLORS[0].hex, S: 6, mood: 'happy', belt: art.belts[save.wear] });
  }
  show('belts');
}
$('beltsBtn').addEventListener('click', () => { sfx.unlock(); openBelts(); });
$('beltsBack').addEventListener('click', () => { renderTitle(); show('title'); });
$('cardsBack').addEventListener('click', () => { show('title'); });

// ---- セット ----
function startSet(cardNo, seed) {
  closeSheets();
  set = L.createSet(cardNo, seed); card = L.cardByNo(cardNo); lastWinRes = null;
  save.played = true; persist();
  startMatch();
}
function startMatch() {
  closeSheets();
  match = L.startMatch(set);
  enterMeal();
}

function winsHtml() {
  return [0, 1, 2, 3].map((i) => {
    const w = set.wins[i];
    return `<span class="win-chip" title="${who(i, card).full} ${w}勝" aria-label="${who(i, card).full} ${w}勝">${dotHtml(i)}<span class="stars">★${w}</span></span>`;
  }).join('');
}

// ---- 食事 ----
const seatEls = {};
let meal = null; // { myPick, t0, waiting, revealing, raf }
function buildSeats() {
  for (const el of document.querySelectorAll('.seat')) {
    const i = Number(el.dataset.seat); const w = who(i, card);
    el.className = `seat${i === 0 ? ' me' : ''}`;
    el.innerHTML = `<canvas width="156" height="168" aria-hidden="true"></canvas><div class="seat-info"><span class="seat-name">${dotHtml(i)} ${w.name}</span><span class="seat-persona">${i === 0 ? '自分' : w.persona}</span><span class="seat-S">+<b>0</b><small> 食べた</small></span><span class="seat-hist"></span><span class="seat-ready"></span></div>`;
    el.querySelector('.dot').style.cssText = `display:inline-grid;place-items:center;width:16px;height:16px;border-radius:50%;background:${COLORS[i].hex};color:#fff;font-size:9px;font-style:normal;vertical-align:-2px`;
    seatEls[i] = { el, cv: el.querySelector('canvas'), S: el.querySelector('.seat-S b'), hist: el.querySelector('.seat-hist'), ready: el.querySelector('.seat-ready'), mood: 'idle', bounce: 0 };
  }
}
function drawSeat(i) {
  const s = seatEls[i]; const g = s.cv.getContext('2d');
  drawMochiFront(g, s.cv.width, s.cv.height, { color: COLORS[i].hex, S: match.S[i], mood: s.mood, bounce: s.bounce, belt: i === 0 && save.wear ? art.belts[save.wear] : null });
  s.S.textContent = String(match.S[i]);
  s.hist.innerHTML = match.rounds.map((r) => (r.picks[i] == null ? '<span class="hist x">－</span>' : r.collided[i] ? `<span class="hist x">+${r.picks[i]}×</span>` : `<span class="hist">+${r.picks[i]}</span>`)).join('');
}
function bounceSeat(i, mood) {
  const s = seatEls[i]; s.mood = mood; const t0 = performance.now();
  const anim = (now) => {
    const k = Math.min(1, (now - t0) / 300);
    s.bounce = Math.sin(k * Math.PI) * (reduceMotion() ? 0.3 : 1);
    drawSeat(i);
    if (k < 1) requestAnimationFrame(anim); else { s.bounce = 0; drawSeat(i); }
  };
  requestAnimationFrame(anim);
}

function enterMeal() {
  show('meal');
  buildSeats();
  $('mealWins').innerHTML = winsHtml();
  renderRound();
}

function renderRound() {
  for (let i = 0; i < 4; i++) { seatEls[i].mood = 'idle'; drawSeat(i); }
  $('roundNo').textContent = String(match.round + 1);
  const box = $('plates'); box.innerHTML = '';
  match.plates.forEach((amt, pos) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'plate'; b.dataset.pos = String(pos); b.dataset.amt = String(amt);
    const sw = L.sweetById(match.menu[amt]);
    const size = 44 + amt * 7; // 量が多いほど大盛り
    b.dataset.sweet = sw.id;
    b.setAttribute('aria-label', `${sw.name} +${amt}（キー${pos + 1}）`);
    b.innerHTML = `<img src="art/sweet-${sw.id}.webp" alt="" style="width:${size}%;max-height:${size + 6}%"><span class="amt">+${amt}</span>`;
    b.addEventListener('click', () => pickPlate(pos));
    box.appendChild(b);
  });
  const first = !save.mealSeen && set.matchNo === 0 && match.round === 0;
  const grace = match.round > 0 || set.matchNo > 0 ? 700 : 0; // 新しい並びを見る間（この間は時計が止まっている）
  // CPU はすぐ「決めた！」（何を選んだかは公開まで見せない）。自分が選んだら、時間を待たずに公開する
  const readyAt = [null, 0, 0, 0]; // #134：CPU はすぐ決める（悩む時間は見せない）
  meal = { myPick: null, t0: first ? null : performance.now() + grace, waiting: first, revealing: false, lastSec: null, readyAt, allAt: null };
  setReady();
  $('mealHint').textContent = first ? '皿をタップすると、5秒の時計が動き出す'
    : match.round === 0 ? `カード${card.no}『${card.name}』3勝で優勝。${card.cup > 1 ? '菓子は毎回変わる（数字が量）' : '5秒で1皿選ぶ'}`
      : `${match.round + 1}皿目：皿の並びが変わった！ 5秒で選ぶ`;
  cancelAnimationFrame(mealRaf); mealRaf = requestAnimationFrame(mealTick);
}
let mealRaf = 0;
function mealTick(now) {
  if (!meal || meal.revealing || $('meal').hidden) return;
  const tw = $('timerWrap');
  $('timerUnit').hidden = meal.waiting;
  if (meal.waiting) { $('timer').textContent = '選ぶと開始'; tw.classList.add('wait'); tw.classList.remove('urgent'); mealRaf = requestAnimationFrame(mealTick); return; }
  tw.classList.remove('wait');
  if (paused) { mealRaf = requestAnimationFrame(mealTick); return; }
  const left = Math.min(L.TUNE.mealTime, L.TUNE.mealTime - (now - meal.t0) / 1000);
  const sec = Math.max(0, Math.ceil(left));
  $('timer').textContent = String(sec);
  tw.classList.toggle('urgent', left <= 2);
  if (left <= 2 && meal.myPick == null && meal.allAt == null) $('mealHint').textContent = '早く！ 選ばないと 0（何も食べられない）';
  if (sec !== meal.lastSec) { if (meal.lastSec != null && sec <= 2 && sec > 0) sfx.tick(); meal.lastSec = sec; }
  if (left <= 0) { reveal(); return; }
  // 全員が決めたら、少しだけ待って（選び直せる間）公開する
  setReady();
  const allReady = meal.myPick != null && meal.readyAt.every((t, i) => i === 0 || (now - meal.t0) / 1000 >= t);
  if (allReady && meal.allAt == null) { meal.allAt = now; $('mealHint').textContent = '全員決めた！ まもなく公開'; }
  if (meal.allAt != null && now - meal.allAt >= JUICE.allReadyWait) { reveal(); return; }
  mealRaf = requestAnimationFrame(mealTick);
}
function setReady() {
  if (!meal) return;
  const el = (meal.t0 == null || meal.waiting) ? 0 : (performance.now() - meal.t0) / 1000;
  for (let i = 0; i < 4; i++) {
    const done = i === 0 ? meal.myPick != null : true; // CPU はいつも「決めた！」
    const r = seatEls[i].ready; const txt = meal.revealing || !done ? '' : '決めた！';
    if (r.textContent !== txt) { r.textContent = txt; r.classList.toggle('done', done); }
  }
}
function pickPlate(pos) {
  if (!meal || meal.revealing) return;
  sfx.unlock();
  if (meal.waiting) { meal.waiting = false; meal.t0 = performance.now(); save.mealSeen = true; persist(); $('mealHint').textContent = '全員が決めたら公開（それまで選び直せる）'; }
  meal.myPick = match.plates[pos];
  sfx.pick();
  setReady();
  for (const el of $('plates').children) {
    const on = Number(el.dataset.pos) === pos;
    el.classList.toggle('picked', on);
    el.querySelector('.my-mark')?.remove();
    if (on) { const mk = document.createElement('span'); mk.className = 'my-mark'; mk.textContent = '●'; el.appendChild(mk); }
  }
}

function reveal() {
  meal.revealing = true;
  for (let i = 0; i < 4; i++) { seatEls[i].ready.textContent = ''; seatEls[i].ready.classList.remove('done'); }
  $('timer').textContent = '0';
  $('mealHint').textContent = '公開！ 同じ皿は×（だれも食べられない）';
  for (const el of $('plates').children) { el.classList.add('locked'); el.querySelector('.my-mark')?.remove(); }
  const plates = match.plates.slice();
  const rec = L.commitRound(set, match, meal.myPick);
  const plateEls = [...$('plates').children];
  // 4人の選択を皿に置く
  for (let i = 0; i < 4; i++) {
    const v = rec.picks[i]; if (v == null) continue;
    const el = plateEls[plates.indexOf(v)];
    let chips = el.querySelector('.chips'); if (!chips) { chips = document.createElement('span'); chips.className = 'chips'; el.appendChild(chips); }
    const c = document.createElement('i'); c.className = 'chip'; c.style.background = COLORS[i].hex; c.textContent = SHAPE_CHAR[COLORS[i].shape];
    c.style.animationDelay = `${i * 40}ms`; chips.appendChild(c);
  }
  const collidedAmts = new Set(rec.picks.filter((v, i) => v != null && rec.collided[i]));
  setTimeout(() => {
    for (const v of collidedAmts) { const el = plateEls[plates.indexOf(v)]; const x = document.createElement('span'); x.className = 'cross'; x.textContent = '×'; el.appendChild(x); }
    if (collidedAmts.size) sfx.miss();
    for (let i = 0; i < 4; i++) {
      const v = rec.picks[i];
      if (v != null && !rec.collided[i]) flySweet(plateEls[plates.indexOf(v)], i, v);
      else if (v != null) { seatEls[i].mood = 'sad'; drawSeat(i); }
    }
    if (rec.picks[0] == null) { seatEls[0].mood = 'sad'; drawSeat(0); popNum(seatEls[0].el, '選ばず 0'); }
  }, 180);
  setTimeout(() => {
    if (match.phase === 'sumo') enterSumo();
    else renderRound();
  }, JUICE.revealTime + 250);
}

function flySweet(plateEl, i, amt) {
  const layer = $('flyLayer'); const lr = layer.getBoundingClientRect();
  const pr = plateEl.getBoundingClientRect(); const sr = seatEls[i].cv.getBoundingClientRect();
  const im = document.createElement('img'); im.className = 'fly'; im.src = `art/sweet-${plateEl.dataset.sweet}.webp`; im.alt = '';
  im.style.left = `${pr.left - lr.left + pr.width / 2 - 28}px`; im.style.top = `${pr.top - lr.top + pr.height / 2 - 34}px`;
  layer.appendChild(im);
  plateEl.classList.add('eaten');
  const dx = sr.left + sr.width / 2 - (pr.left + pr.width / 2); const dy = sr.top + sr.height * 0.55 - (pr.top + pr.height / 2);
  requestAnimationFrame(() => { im.style.transform = `translate(${dx}px, ${dy}px) scale(.35)`; im.style.opacity = '0'; });
  setTimeout(() => {
    im.remove();
    sfx.eat(amt);
    bounceSeat(i, 'happy');
    popNum(seatEls[i].el, `+${amt}`);
  }, JUICE.flyTime);
}
function popNum(anchor, text) {
  const layer = $('flyLayer'); const lr = layer.getBoundingClientRect(); const r = anchor.getBoundingClientRect();
  const n = document.createElement('span'); n.className = 'num-pop'; n.textContent = text;
  n.style.left = `${r.left - lr.left + 30}px`; n.style.top = `${r.top - lr.top + 4}px`;
  layer.appendChild(n); setTimeout(() => n.remove(), 750);
}

// 数字キー 1〜6 で皿を選ぶ
window.addEventListener('keydown', (e) => {
  if (!$('meal').hidden && /^[1-6]$/.test(e.key)) { pickPlate(Number(e.key) - 1); e.preventDefault(); }
});

// ---- 相撲 ----
const ring = $('ring'); const rg = ring.getContext('2d');
let sumo = null; let loop = 0; let lastT = 0; let acc = 0; let speed = 1; let introUntil = 0; let paused = false; let endAt = 0;
const fx = { flash: [0, 0, 0, 0], sparks: [], shake: 0, ghosts: [], pops: [] };
const input = { keys: new Set(), padX: 0, padY: 0, padOn: false, btnHold: false, keyHold: false, dodgeQ: false };

function sizeRing() {
  const r = ring.getBoundingClientRect(); const dpr = Math.min(2, window.devicePixelRatio || 1);
  ring.width = Math.round(r.width * dpr); ring.height = Math.round(r.height * dpr);
}
window.addEventListener('resize', () => { if (!$('sumo').hidden) { sizeRing(); draw(); } });

function enterSumo() {
  show('sumo');
  sumo = match.sumo;
  $('sumoWins').innerHTML = winsHtml();
  $('sumoClock').textContent = `縮むまで ${L.TUNE.shrinkStart}秒`; $('sumoClock').classList.remove('warn');
  $('spectate').hidden = true; $('outLog').innerHTML = ''; speed = 1; $('controls').classList.remove('off'); $('fastBtn').textContent = '早送り';
  fx.sparks = []; fx.ghosts = []; fx.pops = []; fx.flash = [0, 0, 0, 0]; fx.shake = 0;
  releaseInputs();
  sizeRing();
  endAt = 0;
  if (!Object.keys(save.guided).length) {
    $('guideLesson').textContent = `この対戦のねらい：${card.lesson}`;
    $('guide').hidden = false; introUntil = Infinity;
  } else if (!save.guided[set.card]) {
    // 新しいカードの最初の取組：ねらいを一言だけ見せてから始める
    save.guided[set.card] = true; persist();
    callout(`ねらい：${card.lesson}`); sfx.hakkeyoi(); introUntil = performance.now() + 2200;
  } else { callout(`${set.matchNo + 1}番目\nはっけよい！`); sfx.hakkeyoi(); introUntil = performance.now() + 1600; } // #133：2試合目からも一呼吸おいて始める
  lastT = performance.now(); acc = 0;
  cancelAnimationFrame(loop); loop = requestAnimationFrame(frame);
}
function callout(text) { const c = $('callout'); c.textContent = text; c.classList.remove('show'); void c.offsetWidth; c.classList.add('show'); }

function playerInput() {
  let mx = 0; let my = 0;
  const k = input.keys;
  if (k.has('ArrowLeft') || k.has('a')) mx -= 1; if (k.has('ArrowRight') || k.has('d')) mx += 1;
  if (k.has('ArrowUp') || k.has('w')) my -= 1; if (k.has('ArrowDown') || k.has('s')) my += 1;
  if (input.padOn) { mx = input.padX; my = input.padY; }
  const dodge = input.dodgeQ; input.dodgeQ = false; // 押した瞬間の1回だけ
  return { mx, my, hold: input.btnHold || input.keyHold, dodge };
}

function frame(now) {
  loop = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (paused || !sumo) { draw(); return; }
  if (now < introUntil) { draw(); return; }
  acc += dt * speed;
  let steps = 0; const maxSteps = 12 * speed;
  while (acc >= L.TUNE.dt && steps < maxSteps && !sumo.over) {
    L.stepSumo(sumo, [playerInput()]);
    handleEvents();
    acc -= L.TUNE.dt; steps++;
  }
  if (steps >= maxSteps) acc = 0;
  // 演出の時間
  for (let i = 0; i < 4; i++) fx.flash[i] = Math.max(0, fx.flash[i] - dt);
  fx.shake = Math.max(0, fx.shake - dt);
  for (const p of fx.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.9; p.vy *= 0.9; p.life -= dt; }
  fx.sparks = fx.sparks.filter((p) => p.life > 0);
  for (const gh of fx.ghosts) gh.life -= dt;
  for (const p of fx.pops) p.life -= dt;
  fx.pops = fx.pops.filter((p) => p.life > 0);
  fx.ghosts = fx.ghosts.filter((gh) => gh.life > 0);
  for (const b of sumo.bodies) if (b.alive && (b.dodgeT > 0 || (b.dashT > 0 && Math.random() < 0.6))) fx.ghosts.push({ id: b.id, x: b.x, y: b.y, r: b.r, ang: b.ang, life: 0.14 });
  draw();
  // ボタンの見た目
  const me = sumo.bodies[0];
  $('dashRing').style.setProperty('--q', me.charging ? String(Math.min(1, me.chargeT / L.TUNE.chargeMax)) : '0');
  $('dashBtn').classList.toggle('cool', me.cdT > 0 || me.dashT > 0 || me.stunT > 0);
  $('dodgeBtn').style.setProperty('--cd', String(Math.min(1, me.dodgeCd / L.TUNE.dodgeCd)));
  $('dodgeBtn').classList.toggle('cool', me.dodgeCd > 0);
  $('dashBtn').classList.toggle('counter', me.counterT > 0 && me.dodgeT <= 0);
  const left = Math.ceil(L.TUNE.shrinkStart - sumo.t);
  $('sumoClock').textContent = left > 0 ? `縮むまで ${left}秒` : '土俵が縮む！';
  $('sumoClock').classList.toggle('warn', left <= 5);
  $('controls').classList.toggle('off', !me.alive);
  if (!me.alive && !sumo.over && $('spectate').hidden) $('spectate').hidden = false;
  if (sumo.over && !endAt) { endAt = now + 700; }
  if (endAt && now >= endAt) { cancelAnimationFrame(loop); loop = 0; showResult(); }
}

function handleEvents() {
  for (const e of sumo.events) {
    if (e.type === 'dash' && e.counter) {
      // 反撃：かわした直後の、ためなしの強い突進
      const b = sumo.bodies[e.id];
      fx.pops.push({ x: b.x, y: b.y, text: '反撃！', life: 0.7, c: '#e2453c' });
      if (e.id === 0 && !reduceMotion()) fx.shake = 0.12;
    }
    if (e.type === 'dash') { sfx.dash(e.q); if (navigator.vibrate && e.id === 0) try { navigator.vibrate(10); } catch { /* */ } }
    else if (e.type === 'charge' && e.id === 0) sfx.charge();
    else if (e.type === 'dodge') { if (e.id === 0) { sfx.dodge(); const b = sumo.bodies[0]; fx.pops.push({ x: b.x, y: b.y + b.r * 0.4, text: 'スッ', life: 0.45, c: '#2aa6d6' }); } }
    else if (e.type === 'evade') {
      // かわした！：すり抜けた瞬間だけ一言と光
      sfx.evade(); fx.flash[e.id] = JUICE.flash;
      for (let k = 0; k < 8; k++) { const a = Math.random() * Math.PI * 2; const sp = 50 + Math.random() * 90; fx.sparks.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.3, c: '#9fe8ff' }); }
      fx.pops.push({ x: e.x, y: e.y, text: e.id === 0 ? 'かわした！' : 'かわされた！', life: 0.7, c: e.id === 0 ? '#2aa6d6' : COLORS[e.id].hex });
    }
    else if (e.type === 'hit') {
      fx.flash[e.a] = JUICE.flash; fx.flash[e.b] = JUICE.flash;
      const heavy = Math.max(sumo.bodies[e.a].m, sumo.bodies[e.b].m);
      sfx.hit(e.J, heavy);
      const n = Math.round(Math.min(JUICE.sparks, 3 + e.J / 60));
      for (let k = 0; k < n; k++) { const a = Math.random() * Math.PI * 2; const sp = 60 + Math.random() * 180; fx.sparks.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.25 + Math.random() * 0.15, c: SPRINKLES[k % SPRINKLES.length] }); }
      if (e.J > JUICE.shakeJ && !reduceMotion() && (e.a === 0 || e.b === 0)) fx.shake = 0.18;
    } else if (e.type === 'out') {
      sfx.out();
      for (let k = 0; k < 14; k++) { const a = Math.random() * Math.PI * 2; const sp = 40 + Math.random() * 120; fx.sparks.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.4 + Math.random() * 0.2, c: '#f7e6cf' }); }
      const nm = (i) => (i === 0 ? 'あなた' : COLORS[i].name);
      const why = e.cause === 'pushed' ? `${nm(e.by)}に押されて場外` : e.cause === 'dodge' ? 'かわした勢いで場外' : e.cause === 'dash' ? '突進の勢いで場外' : e.cause === 'shrink' ? '土俵が縮んで場外' : '自分から場外';
      if (e.id === 0) fx.pops.push({ x: e.x * 0.8, y: e.y * 0.8, text: why, life: 1.4, c: '#e2453c' }); // 自分が落ちた理由を、その場で大きく
      const sp = document.createElement('span'); sp.textContent = `${nm(e.id)}：${why}`; $('outLog').appendChild(sp); setTimeout(() => sp.remove(), 3000);
    }
  }
  sumo.events.length = 0;
}
const SPRINKLES = ['#ff8fb1', '#ffd45c', '#7fd1ff', '#9be27a', '#ffffff'];

function draw() {
  if (!sumo) return;
  const W = ring.width; const H = ring.height;
  rg.save();
  if (fx.shake > 0) rg.translate((Math.random() - 0.5) * JUICE.shake * 2, (Math.random() - 0.5) * JUICE.shake * 2);
  const t = sumo.t;
  let pulse = 0;
  if (t > L.TUNE.shrinkStart - 3) pulse = 0.5 + 0.5 * Math.sin(performance.now() / 120);
  const v = drawArena(rg, W, H, sumo.R, t, { pulse, cup: L.cupOf(card), menu: match?.menu, wear: save.wear });
  // 残像
  for (const gh of fx.ghosts) {
    rg.globalAlpha = Math.max(0, gh.life / 0.14) * 0.35;
    drawBody(rg, v, gh, {});
  }
  rg.globalAlpha = 1;
  // 力士（落ちた人は描かない）
  const order = sumo.bodies.filter((b) => b.alive).sort((a, b) => a.m - b.m);
  for (const b of order) {
    drawBody(rg, v, b, { charge: b.charging ? Math.min(1, b.chargeT / L.TUNE.chargeMax) : 0, squash: b.squash, flash: fx.flash[b.id], me: true, shiver: b.charging && b.chargeT >= L.TUNE.chargeMax && !reduceMotion(), belt: b.id === 0 && save.wear ? art.belts[save.wear] : null });
  }
  // 自分の場所を光らせる（始まりの数秒）・ため中は進む先の目安を点線で
  const me0 = sumo.bodies[0];
  // 自分を狙ってためている相手がいたら、自分の頭の上に「！」（乱戦でもだれが狙っているか分かるように）
  if (me0.alive) {
    const aimed = sumo.bodies.find((o) => o.id !== 0 && o.alive && o.charging && Math.hypot(o.x - me0.x, o.y - me0.y) < 320
      && Math.abs(L.angDiff(Math.atan2(me0.y - o.y, me0.x - o.x), o.ang)) < 0.45);
    if (aimed) {
      const x = v.cx + me0.x * v.s; const y = v.cy + (me0.y - me0.r) * v.s - 14 * v.s;
      rg.font = `900 ${Math.round(22 * v.s * 1.3)}px sans-serif`; rg.textAlign = 'center';
      rg.lineWidth = 5; rg.strokeStyle = '#fff'; rg.fillStyle = COLORS[aimed.id].hex;
      rg.strokeText('！', x, y); rg.fillText('！', x, y); rg.textAlign = 'start';
    }
  }
  if (me0.alive && sumo.t < 1.5) {
    const k = 0.5 + 0.5 * Math.sin(performance.now() / 110);
    rg.strokeStyle = `rgba(47,125,225,${0.4 + 0.5 * k})`; rg.lineWidth = 4;
    rg.beginPath(); rg.arc(v.cx + me0.x * v.s, v.cy + me0.y * v.s, (me0.r + 10 + 6 * k) * v.s, 0, Math.PI * 2); rg.stroke();
  }
  // 反撃できる間：自分のまわりに金色の輪（突進ボタンも光る）
  if (me0.alive && me0.counterT > 0) {
    const k = 0.5 + 0.5 * Math.sin(performance.now() / 60);
    rg.strokeStyle = `rgba(242,183,5,${0.55 + 0.4 * k})`; rg.lineWidth = 5;
    rg.beginPath(); rg.arc(v.cx + me0.x * v.s, v.cy + me0.y * v.s, (me0.r + 8 + 4 * k) * v.s, 0, Math.PI * 2); rg.stroke();
  }
  if (me0.alive && me0.charging) {
    const q = Math.min(1, me0.chargeT / L.TUNE.chargeMax);
    const run = ((L.TUNE.dashBase + L.TUNE.dashQ * q) / Math.sqrt(me0.m)) * (L.TUNE.dashTime + L.TUNE.stunDecay * (1 - Math.exp(-L.TUNE.stunTime / L.TUNE.stunDecay)));
    // 突進の先が土俵の外へ出るなら、点線を赤くして知らせる（自分から場外を防ぐ）
    const ex = me0.x + Math.cos(me0.ang) * run; const ey = me0.y + Math.sin(me0.ang) * run;
    const outside = Math.hypot(ex, ey) > sumo.R - me0.r * 0.3;
    rg.setLineDash([6, 7]); rg.strokeStyle = outside ? 'rgba(226,69,60,.95)' : 'rgba(47,125,225,.75)'; rg.lineWidth = outside ? 4 : 3;
    rg.beginPath(); rg.moveTo(v.cx + me0.x * v.s, v.cy + me0.y * v.s);
    rg.lineTo(v.cx + (me0.x + Math.cos(me0.ang) * run) * v.s, v.cy + (me0.y + Math.sin(me0.ang) * run) * v.s); rg.stroke(); rg.setLineDash([]);
  }
  // 最初の数秒は体格の数字を出す（重さの差が分かるように）
  if (sumo.t < 2.5) {
    rg.font = `900 ${Math.round(15 * v.s * 1.4)}px sans-serif`; rg.textAlign = 'center';
    for (const b of order) {
      const x = v.cx + b.x * v.s; const y = v.cy + (b.y + b.r) * v.s + 18 * v.s;
      rg.lineWidth = 4; rg.strokeStyle = '#fff'; rg.fillStyle = COLORS[b.id].hex;
      rg.strokeText(`+${b.S}`, x, y); rg.fillText(`+${b.S}`, x, y);
    }
    rg.textAlign = 'start';
  }
  for (const p of fx.pops) {
    const k = 1 - p.life / 0.7;
    rg.globalAlpha = Math.min(1, p.life * 3);
    rg.font = `900 ${Math.round(16 * v.s * 1.4)}px sans-serif`; rg.textAlign = 'center';
    const px = v.cx + p.x * v.s; const py = v.cy + p.y * v.s - (30 + 30 * k) * v.s;
    rg.lineWidth = 4; rg.strokeStyle = '#fff'; rg.fillStyle = p.c; rg.strokeText(p.text, px, py); rg.fillText(p.text, px, py);
    rg.textAlign = 'start';
  }
  rg.globalAlpha = 1;
  for (const p of fx.sparks) {
    rg.fillStyle = p.c; rg.globalAlpha = Math.min(1, p.life * 4);
    rg.fillRect(v.cx + p.x * v.s - 2.5, v.cy + p.y * v.s - 2.5, 5, 5);
  }
  rg.globalAlpha = 1;
  rg.restore();
}

$('guideGo').addEventListener('click', () => {
  $('guide').hidden = true; save.guided[set.card] = true; persist();
  callout('はっけよい！'); sfx.unlock(); sfx.hakkeyoi(); introUntil = performance.now() + 1000;
});

// ---- 操作：キーボード ----
const KEYMAP = { ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', a: 'a', d: 'd', w: 'w', s: 's', A: 'a', D: 'd', W: 'w', S: 's' };
window.addEventListener('keydown', (e) => {
  if ($('sumo').hidden || !$('resultSheet').hidden) return;
  if (KEYMAP[e.key]) { input.keys.add(KEYMAP[e.key]); e.preventDefault(); }
  if (e.code === 'Space') { input.keyHold = true; e.preventDefault(); sfx.unlock(); }
  if ((e.key === 'Shift' || e.key === 'x' || e.key === 'X') && !e.repeat) { input.dodgeQ = true; e.preventDefault(); }
  if (e.key === 'Escape' || e.key === 'p') togglePause(true);
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.key]) input.keys.delete(KEYMAP[e.key]);
  if (e.code === 'Space') input.keyHold = false;
});

// ---- 操作：パッド（左）・突進ボタン（右）。複数のタッチを別々に追う ----
const pad = $('pad'); const knob = $('padKnob');
let padPointer = null;
function padMove(e) {
  const r = pad.getBoundingClientRect(); const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
  let dx = (e.clientX - cx) / (r.width * 0.36); let dy = (e.clientY - cy) / (r.height * 0.36);
  const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len; }
  input.padX = dx; input.padY = dy; input.padOn = true;
  knob.style.transform = `translate(${dx * r.width * 0.3}px, ${dy * r.height * 0.3}px)`;
}
function padEnd() { padPointer = null; input.padOn = false; input.padX = 0; input.padY = 0; knob.style.transform = ''; }
pad.addEventListener('pointerdown', (e) => { padPointer = e.pointerId; pad.setPointerCapture?.(e.pointerId); padMove(e); sfx.unlock(); e.preventDefault(); });
pad.addEventListener('pointermove', (e) => { if (e.pointerId === padPointer) padMove(e); });
pad.addEventListener('pointerup', (e) => { if (e.pointerId === padPointer) padEnd(); });
pad.addEventListener('pointercancel', (e) => { if (e.pointerId === padPointer) padEnd(); });

const dashBtn = $('dashBtn'); let dashPointer = null;
dashBtn.addEventListener('pointerdown', (e) => { dashPointer = e.pointerId; dashBtn.setPointerCapture?.(e.pointerId); input.btnHold = true; dashBtn.classList.add('held'); sfx.unlock(); e.preventDefault(); });
const dashUp = (e) => { if (e.pointerId !== dashPointer) return; dashPointer = null; input.btnHold = false; dashBtn.classList.remove('held'); };
dashBtn.addEventListener('pointerup', dashUp); dashBtn.addEventListener('pointercancel', dashUp);
dashBtn.addEventListener('contextmenu', (e) => e.preventDefault());

const dodgeBtn = $('dodgeBtn');
dodgeBtn.addEventListener('pointerdown', (e) => { input.dodgeQ = true; dodgeBtn.classList.add('held'); sfx.unlock(); e.preventDefault(); });
const dodgeUp = () => dodgeBtn.classList.remove('held');
dodgeBtn.addEventListener('pointerup', dodgeUp); dodgeBtn.addEventListener('pointercancel', dodgeUp); dodgeBtn.addEventListener('pointerleave', dodgeUp);
dodgeBtn.addEventListener('contextmenu', (e) => e.preventDefault());
dodgeBtn.addEventListener('click', (e) => { if (e.detail === 0) input.dodgeQ = true; });

function releaseInputs() {
  input.keys.clear(); input.keyHold = false; input.btnHold = false; input.dodgeQ = false; dashBtn.classList.remove('held'); padEnd();
  if (sumo) for (const b of sumo.bodies) if (b.id === 0) { b.charging = false; b.chargeT = 0; }
}

// ---- 一時停止（タブを離れたら止めて、入力を全部離す） ----
function togglePause(on) {
  if (on === paused) return;
  if (on && ($('sumo').hidden && $('meal').hidden)) return;
  paused = on; releaseInputs();
  $('pauseSheet').hidden = !on;
  if (!on) { lastT = performance.now(); if (meal && !meal.waiting && !meal.revealing && !$('meal').hidden) meal.t0 = performance.now() - pausedElapsed * 1000; }
}
let pausedElapsed = 0;
function pauseFromBlur() {
  if (!$('meal').hidden && meal && !meal.waiting && !meal.revealing) pausedElapsed = (performance.now() - meal.t0) / 1000;
  if ((!$('sumo').hidden && sumo && !sumo.over) || (!$('meal').hidden && meal && !meal.revealing)) togglePause(true);
  else releaseInputs();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseFromBlur(); });
window.addEventListener('blur', pauseFromBlur);
$('pauseBtn').addEventListener('click', () => { if (sumo && !sumo.over) togglePause(true); });
$('resumeBtn').addEventListener('click', () => togglePause(false));
$('quitBtn').addEventListener('click', () => { paused = false; cancelAnimationFrame(loop); loop = 0; sumo = null; meal = null; openCards(); });

// ---- 脱落後：早送り・結果まで（同じ物理で進めるだけ。結果を乱数で決めない） ----
$('fastBtn').addEventListener('click', () => { speed = speed === 1 ? 4 : 1; $('fastBtn').textContent = speed === 1 ? '早送り' : '早送り中 ×4'; });
$('skipBtn').addEventListener('click', () => {
  if (!sumo || sumo.over) return;
  L.runSumo(sumo, () => ({ mx: 0, my: 0, hold: false }), 120 * 70);
  sumo.events.length = 0; endAt = performance.now();
});

// ---- 結果 ----
function showResult() {
  $('spectate').hidden = true;
  const res = L.finishMatch(set, match);
  sumo = null;
  const iWon = res.winner === 0;
  if (iWon) lastWinRes = res;
  const head = $('resultHead');
  const setDone = set.winner != null;
  const wasOpen = L.cardOpen(set.card + 1, save.cleared);
  if (setDone && set.winner === 0) { head.textContent = 'セット優勝！'; head.className = 'result-head'; save.cleared[set.card] = true; persist(); }
  else if (setDone) { head.textContent = `${COLORS[set.winner].name}がセット優勝`; head.className = 'result-head lose'; }
  else if (res.draw) { head.textContent = '引き分け'; head.className = 'result-head lose'; }
  else if (iWon) { head.textContent = '勝ち！'; head.className = 'result-head'; }
  else { head.textContent = `${COLORS[res.winner].name}の勝ち`; head.className = 'result-head lose'; }
  (iWon || (setDone && set.winner === 0) ? sfx.win : sfx.lose)();

  const myOut = res.outs[0];
  const nm = (i) => (i === 0 ? 'あなた' : COLORS[i].name);
  let sub = `あなたの食事：${L.mealMarks(res.rounds, 0)} → 体格 +${res.S[0]}`;
  if (!iWon && !res.draw) sub = `${COLORS[res.winner].name}が最後まで土俵に残った。` + sub;
  if (res.draw) sub = '同時に落ちた／時間切れで引き分け（勝ち数は変わらない）。' + sub;
  if (!iWon && myOut.cause) sub += `／あなたは${myOut.cause === 'pushed' ? `${nm(myOut.by)}に押されて場外` : myOut.cause === 'dodge' ? 'かわした勢いで場外' : myOut.cause === 'dash' ? '突進の勢いで場外' : myOut.cause === 'shrink' ? '土俵が縮んで場外' : '場外'}`;
  if (iWon) {
    const mx = Math.max(res.S[1], res.S[2], res.S[3]);
    if (res.S[0] < mx) sub = `食事 +${res.S[0]} 対 最大 +${mx}。小さい体で${res.myKills.length ? '押し勝った' : '最後まで残った'}！`;
  }
  $('resultSub').textContent = sub;
  // 勝ったときだけ、最後の押し出しの静止画
  const sc = $('snapCanvas');
  if (iWon && res.snap) { sc.hidden = false; drawSnapshot(sc.getContext('2d'), sc.width, sc.height, res.snap, L.ringRadius(res.t), { label: res.myKills.length ? '最後の押し出し' : '決着の瞬間', cup: L.cupOf(card) }); }
  else sc.hidden = true;
  $('resultTable').innerHTML = '<div class="rt-head"><span></span><span>名前・3回の食事（✓食べた ×被り －選ばず）</span><span>体格</span><span>勝数</span></div>' + [0, 1, 2, 3].map((i) => {
    const stars = `★${set.wins[i]}`;
    return `<div class="rt-row${i === 0 ? ' me' : ''}"><span class="rt-dot" style="background:${COLORS[i].hex}">${SHAPE_CHAR[COLORS[i].shape]}</span><span>${who(i, card).full}<br><span class="rt-meals">${L.mealMarks(res.rounds, i)}</span></span><span class="rt-S">+${res.S[i]}</span><span class="rt-W">${stars}</span></div>`;
  }).join('');
  $('resultKills').textContent = `場外にした相手：${res.myKills.length ? res.myKills.map(nm).join('・') : 'なし'}　／　${L.TUNE.winsToSet}勝で優勝`;
  // 帯：このカードの条件（取れたら付けて一周する）
  const belt = L.BELTS[set.card - 1]; const hadBelt = !!save.belts[set.card];
  const nowBelt = L.beltEarned(set);
  const bl = $('resultBelt');
  bl.className = `result-belt${hadBelt || nowBelt ? ' got' : ''}`;
  bl.innerHTML = `<img src="${beltImg(set.card)}" alt="" class="${hadBelt || nowBelt ? '' : 'shadow'}"><span><b>${belt.name}</b>${hadBelt ? '（獲得ずみ）' : nowBelt ? '　獲得！' : '（このセットではまだ）'}<br><small>${belt.cond}</small></span>`;
  let unlockMsg = '';
  if (setDone && set.winner === 0 && set.card < 12 && !wasOpen) unlockMsg = `カード${set.card + 1}『${L.cardByNo(set.card + 1).name}』が開いた！`;
  $('resultUnlock').hidden = !unlockMsg; $('resultUnlock').textContent = unlockMsg;
  $('nextCard').hidden = !(setDone && set.winner === 0 && set.card < 12);
  if (nowBelt && !hadBelt) { save.belts[set.card] = true; if (!save.wear) save.wear = set.card; persist(); setTimeout(() => beltAward(set.card, res.S[0]), 500); }
  $('nextBtn').hidden = setDone; $('nextBtn').disabled = true;
  setTimeout(() => { $('nextBtn').disabled = false; }, 1000);
  $('retrySame').hidden = !setDone; $('retryNew').hidden = !setDone;
  $('shareBtn').hidden = !lastWinRes || !(iWon || setDone);
  $('resultSheet').hidden = false;
}
$('nextBtn').addEventListener('click', () => { if (set && set.winner == null) startMatch(); });
$('retrySame').addEventListener('click', () => startSet(set.card, set.seed));
$('retryNew').addEventListener('click', () => startSet(set.card, newSeed()));
$('toCards').addEventListener('click', () => { closeSheets(); openCards(); });
$('nextCard').addEventListener('click', () => { if (set && set.card < 12) startSet(set.card + 1, newSeed()); });

// 帯を取った瞬間：今の体格の自分に帯を付けて、くるっと一周（タップで閉じる）
function beltAward(no, S) {
  const sh = $('beltSheet'); const cv = $('beltSpin'); const g = cv.getContext('2d');
  $('beltName').textContent = `${L.BELTS[no - 1].name}を獲得！`;
  $('beltNote').textContent = save.wear === no ? '自分の力士に付けた（帯コレクションで付け替えられる）' : '帯コレクションで付けられる';
  sh.hidden = false; sfx.win();
  const t0 = performance.now(); const dur = reduceMotion() ? 1 : 900;
  const step = (now) => {
    if (sh.hidden) return;
    const k = Math.min(1, (now - t0) / dur);
    g.clearRect(0, 0, cv.width, cv.height);
    g.save(); g.translate(cv.width / 2, 0);
    g.scale(Math.cos(k * Math.PI * 2) * 0.85 + 0.15 * Math.sign(Math.cos(k * Math.PI * 2) || 1), 1); // 横に回って一周
    g.translate(-cv.width / 2, 0);
    drawMochiFront(g, cv.width, cv.height, { color: COLORS[0].hex, S, mood: 'happy', bounce: Math.sin(k * Math.PI) * 0.6, belt: art.belts[no] });
    g.restore();
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  for (let k = 0; k < 18; k++) { const sp = document.createElement('i'); sp.className = 'confetti'; sp.style.setProperty('--a', `${k * 20}deg`); sp.style.background = SPRINKLES[k % SPRINKLES.length]; $('beltBurst').appendChild(sp); setTimeout(() => sp.remove(), 900); }
}
$('beltOk').addEventListener('click', () => { $('beltSheet').hidden = true; });

// ---- 共有（押したときだけ。自動では投稿しない） ----
let shareData = null;
function shareImage(res) {
  const W = 1200; const H = 630; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  if (art.maple) { const k = Math.max(W / art.maple.width, H / art.maple.height); g.drawImage(art.maple, 0, (H - art.maple.height * k) / 2, art.maple.width * k, art.maple.height * k); }
  g.fillStyle = 'rgba(74,42,28,.55)'; g.fillRect(0, 0, W, H);
  // 右：最後の押し出し
  const snap = document.createElement('canvas'); snap.width = 560; snap.height = 560;
  drawSnapshot(snap.getContext('2d'), 560, 560, res.snap || [], L.ringRadius(res.t), { cup: L.cupOf(card) });
  g.save(); g.beginPath(); g.arc(900, 315, 290, 0, Math.PI * 2); g.clip(); g.drawImage(snap, 620, 35); g.restore();
  // 左：題名と食事3回
  g.fillStyle = '#fff'; g.strokeStyle = '#4a2a1c'; g.lineWidth = 8; g.lineJoin = 'round';
  g.font = '900 64px sans-serif'; g.strokeText('スイーツ相撲', 40, 92); g.fillText('スイーツ相撲', 40, 92);
  g.fillStyle = '#ffe7a6'; g.font = '900 30px sans-serif'; g.fillText(`『${card.name}』`, 44, 140);
  const mx = Math.max(res.S[1], res.S[2], res.S[3]);
  const headline = res.S[0] < mx ? `食事 +${res.S[0]} 対 +${mx}、それでも勝った！` : `食べ勝って +${res.S[0]}、${res.myKills.length ? '押し切った' : '勝ち残った'}！`;
  g.fillStyle = '#fff'; g.font = '900 34px sans-serif'; g.fillText(headline, 44, 200);
  for (let i = 0; i < 4; i++) {
    const y = 250 + i * 80;
    g.fillStyle = i === 0 ? 'rgba(255,247,236,.95)' : 'rgba(255,247,236,.8)';
    g.beginPath(); g.roundRect ? g.roundRect(40, y, 540, 66, 18) : g.rect(40, y, 540, 66); g.fill();
    shapePath(g, COLORS[i].shape, 76, y + 33, 15); g.fillStyle = COLORS[i].hex; g.fill();
    g.fillStyle = '#3a2418'; g.font = '800 26px sans-serif'; g.fillText(i === 0 ? 'あなた' : COLORS[i].name, 104, y + 43);
    res.rounds.forEach((r, k) => {
      const v = r.picks[i]; const x = 230 + k * 92;
      g.fillStyle = v == null || r.collided[i] ? '#b9a08a' : '#4a2a1c'; g.font = '900 28px sans-serif';
      g.fillText(v == null ? '－' : `+${v}${r.collided[i] ? '×' : ''}`, x, y + 44);
    });
    g.fillStyle = '#e2453c'; g.font = '900 30px sans-serif'; g.fillText(`=${res.S[i]}`, 506, y + 44);
  }
  g.fillStyle = '#fff'; g.font = '700 22px sans-serif'; g.fillText('同じ皿とCPUで挑戦できます', 44, 600);
  return cv;
}
async function openShare() {
  const res = lastWinRes; if (!res) return;
  const text = L.shareText(set, res);
  const url = L.shareUrl(set.card, set.seed);
  const cv = shareImage(res);
  shareData = { text, url, blob: null };
  try { shareData.blob = await new Promise((r) => cv.toBlob(r, 'image/png')); } catch { /* */ }
  $('shareImg').src = cv.toDataURL('image/png');
  $('shareText').textContent = text; $('shareUrl').textContent = url;
  $('shareNote').textContent = '押したときだけ共有します。自動では投稿しません。';
  $('shareGo').hidden = !navigator.share;
  $('shareSheet').hidden = false;
}
async function copyShare() {
  const all = `${shareData.text}\n${shareData.url}`;
  try { await navigator.clipboard.writeText(all); $('shareNote').textContent = 'コピーしました。好きな所に貼りつけてください。'; return; } catch { /* */ }
  const r = document.createRange(); r.setStartBefore($('shareText')); r.setEndAfter($('shareUrl'));
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  $('shareNote').textContent = 'コピーできませんでした。選ばれた文とURLを長押しでコピーしてください。';
}
$('shareBtn').addEventListener('click', () => openShare());
$('shareGo').addEventListener('click', async () => {
  if (!shareData) return;
  const file = shareData.blob ? new File([shareData.blob], 'sweets-sumo.png', { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], text: shareData.text, url: shareData.url });
    else await navigator.share({ text: shareData.text, url: shareData.url });
    $('shareNote').textContent = '共有しました。';
  } catch (e) {
    $('shareNote').textContent = e?.name === 'AbortError' ? '共有をやめました。' : '共有できませんでした。コピーを使ってください。';
  }
});
$('shareCopy').addEventListener('click', () => { if (shareData) copyShare(); });
$('shareSave').addEventListener('click', () => {
  const a = document.createElement('a'); a.download = 'sweets-sumo.png'; a.href = $('shareImg').src; a.click();
  $('shareNote').textContent = '画像を保存しました。';
});
$('shareClose').addEventListener('click', () => { $('shareSheet').hidden = true; });

// ---- 共有画像用の見せ方（?og=1） ----
function renderOg() {
  document.body.classList.add('og');
  const W = 1200; const H = 630;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:630px;z-index:50';
  document.body.appendChild(cv);
  const g = cv.getContext('2d');
  const k = Math.max(W / art.maple.width, H / art.maple.height); g.drawImage(art.maple, 0, (H - art.maple.height * k) / 2, art.maple.width * k, art.maple.height * k);
  g.fillStyle = 'rgba(74,42,28,.35)'; g.fillRect(0, 0, W, H);
  // 右：土俵（大きいケーキ好きが突進、小さい青が横から押す）
  const ringCv = document.createElement('canvas'); ringCv.width = 640; ringCv.height = 640;
  const rgc = ringCv.getContext('2d'); const v = drawArena(rgc, 640, 640, 210, 0);
  const B = (id, S, x, y, ang) => ({ id, S, x, y, ang, r: L.bodyStats(S).r });
  const big = B(1, 11, 20, -40, Math.PI * 0.85); const me = B(0, 3, 30, 55, -Math.PI * 0.6);
  drawBody(rgc, v, B(2, 6, -150, -95, 0.3), {});
  drawBody(rgc, v, B(3, 2, -60, 150, -1.2), { charge: 0.3 });
  drawBody(rgc, v, big, { charge: 1 });
  drawBody(rgc, v, me, { squash: 0.06, me: true });
  g.save(); g.beginPath(); g.arc(880, 315, 300, 0, Math.PI * 2); g.clip(); g.drawImage(ringCv, 560, -5); g.restore();
  // 左：題名と皿（ケーキで2人が被り、プリンを独り占め）
  g.fillStyle = '#fff'; g.strokeStyle = '#4a2a1c'; g.lineWidth = 10; g.lineJoin = 'round';
  g.font = '900 84px sans-serif'; g.strokeText('スイーツ相撲', 40, 112); g.fillText('スイーツ相撲', 40, 112);
  g.fillStyle = '#f5b83d'; g.beginPath(); g.roundRect ? g.roundRect(44, 136, 300, 52, 26) : g.rect(44, 136, 300, 52); g.fill();
  g.fillStyle = '#4a2a1c'; g.font = '900 32px sans-serif'; g.fillText('よくばり大一番', 66, 174);
  const plate = (x, y, id, amt, mark) => {
    g.fillStyle = 'rgba(80,40,10,.3)'; g.beginPath(); g.ellipse(x, y + 52, 86, 22, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(x, y + 44, 90, 26, 0, 0, Math.PI * 2); g.fill();
    const im = art.sweets[id]; const s = (amt >= 5 ? 150 : 118) / Math.max(im.width, im.height);
    g.drawImage(im, x - (im.width * s) / 2, y + 40 - im.height * s, im.width * s, im.height * s);
    g.fillStyle = '#4a2a1c'; g.beginPath(); g.roundRect ? g.roundRect(x + 34, y - 112, 66, 40, 20) : g.rect(x + 34, y - 112, 66, 40); g.fill();
    g.fillStyle = '#fff'; g.font = '900 28px sans-serif'; g.fillText(`+${amt}`, x + 44, y - 82);
    if (mark === 'x') { g.fillStyle = '#e2453c'; g.strokeStyle = '#fff'; g.lineWidth = 8; g.font = '900 130px sans-serif'; g.strokeText('×', x - 52, y + 22); g.fillText('×', x - 52, y + 22); }
  };
  plate(150, 360, 'chococake', 6, 'x');
  plate(390, 360, 'pudding', 3, 'ok');
  // 被った2人の印・独り占めの印
  const chip = (x, y, i) => { shapePath(g, COLORS[i].shape, x, y, 15); g.fillStyle = COLORS[i].hex; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); };
  chip(118, 440, 1); chip(182, 440, 2); chip(390, 440, 0);
  g.fillStyle = '#fff'; g.strokeStyle = '#4a2a1c'; g.lineWidth = 7; g.font = '900 36px sans-serif';
  const line1 = '同じ皿は、だれも食べられない'; g.strokeText(line1, 44, 520); g.fillText(line1, 44, 520);
  const line2 = '3回のおやつで体格を決めて、押し出せ！'; g.font = '900 30px sans-serif'; g.strokeText(line2, 44, 572); g.fillText(line2, 44, 572);
}

// ---- 確認用（?debug=1 のときだけ。画面の状態を用意してスクショを撮るため） ----
if (params.get('debug') === '1') window.__sumoDebug = { get set() { return set; }, get match() { return match; }, get sumo() { return sumo; }, beltAward };

// ---- 起動 ----
renderTitle();
loadArt().then(() => {
  if (params.get('og') === '1') renderOg();
});
