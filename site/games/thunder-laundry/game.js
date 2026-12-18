// 雷さまの洗濯日和：描画と操作。ルールは logic.js、絵は render.js、音は audio.js。
import {
  SONGS, TOTAL_SONGS, TUNE, HANDS, songById, beatSec, newMeasure, stepBeat, finishMeasure, judgeHand, handHeat,
  newRun, recordMeasure, runSummary, KINDS,
} from './logic.js';
import { sfx, now, eventTime } from './audio.js';
import * as R from './render.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const cv = $('cv');
const g = cv.getContext('2d');
const params = new URLSearchParams(location.search);
const OG = params.has('og');

// ---- 保存 ----
const SAVE_KEY = 'thunder-laundry.save';
let save = { songs: {}, offset: 0, motion: true };
try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s && typeof s === 'object') save = { ...save, ...s }; } catch { /* 読めない */ }
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* 保存できない環境 */ } }
const reduceMotion = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } })();

// ---- 状態 ----
const G = {
  screen: 'title', // title / count / play / practice / result / paused
  songId: Number(params.get('song')) === 2 ? 2 : 1,
  run: null,
  T0: 0, // 0番目の組の1拍目の時刻
  d: beatSec(96),
  win: TUNE.windows.mountain,
  cur: null, // 進行中の組 { mi, pattern, ms, processed, finished }
  prev: null, // 直前の組（4拍目の後の表示用）
  practice: null, // 練習中の組の番号
  presses: new Map(), // mi → { L: [], R: [] }
  hand: { L: { down: null, pointer: null }, R: { down: null, pointer: null } },
  drumFx: { L: { press: 0, wobble: null, flash: 0 }, R: { press: 0, wobble: null, flash: 0 } },
  anim: new Map(), // 布の id（組ごと）→ アニメーション
  fx: [],
  shake: 0,
  sched: 0, // 次に音を予約する拍（通しの番号）
  lastT: 0,
  bunFlash: null,
  titleSock: { state: 'wet', drips: 1, kind: 'sock', slot: 3, big: true, need: 1, open: false, mark: false, color: null, puff: null, collect: null },
  endAt: 0,
};
function song() { return songById(G.songId); }
function patternAt(mi) { return G.practice != null ? song().chart[G.practice] : song().chart[mi]; }
function chartIndex(mi) { return G.practice != null ? G.practice : mi; }
function beatTime(mi, b) { return G.T0 + (mi * 4 + (b - 1)) * G.d; }
function offset() { return (save.offset || 0) / 1000; }

// ---- 画面サイズ ----
let L = null; let DPR = 1;
function resize() {
  const r = app.getBoundingClientRect();
  DPR = Math.min(2.5, window.devicePixelRatio || 1);
  cv.width = Math.round(r.width * DPR); cv.height = Math.round(r.height * DPR);
  L = R.layout(r.width, r.height);
}
window.addEventListener('resize', resize);

// ---- 流れ ----
function setScreen(s) { G.screen = s; app.dataset.screen = s === 'count' ? 'play' : s; }

function startSong(id, { fromMeasure = 0 } = {}) {
  G.songId = id; G.practice = null;
  const s = song();
  G.d = beatSec(s.bpm); G.win = TUNE.windows[s.region];
  G.run = newRun(id);
  if (fromMeasure) G.run.index = fromMeasure;
  beginAt(fromMeasure, 0.35);
  hideSheets();
  setScreen('count');
  updateHud();
}
// 予備4拍のあと、組 mi から始める
function beginAt(mi, lead = 0.3) {
  G.T0 = now() + lead + 4 * G.d - mi * 4 * G.d;
  G.cur = makeCur(mi);
  G.prev = null; G.presses.clear(); G.anim.clear();
  G.sched = mi * 4 - 4;
  G.hand.L.down = null; G.hand.R.down = null;
  G.endAt = 0;
}
function makeCur(mi) {
  const p = patternAt(mi);
  if (!p) return null;
  return { mi, idx: chartIndex(mi), pattern: p, ms: newMeasure(p), processed: 0, finished: false, events: [] };
}
function startPractice(idx) {
  G.practice = idx; hideSheets();
  const s = song(); G.d = beatSec(s.bpm); G.win = TUNE.windows[s.region];
  beginAt(0, 0.35);
  setScreen('practice');
  $('practiceBar').hidden = false; $('practiceLabel').textContent = `練習：第${idx + 1}組（記録しない）`;
  updateHud();
}
function stopPractice() { G.practice = null; $('practiceBar').hidden = true; showResult(); }

// ---- 入力 ----
function press(h, t) {
  const hs = G.hand[h];
  if (hs.down) return; // 前の手を離すまで新しく押せない
  sfx.unlock();
  sfx.drum(h);
  G.drumFx[h].press = 1;
  if (navigator.vibrate) try { navigator.vibrate(8); } catch { /* */ }
  if (G.screen === 'title') { titleTap(h); return; }
  if (G.screen === 'result' || G.screen === 'paused') return;
  const tt = t - offset();
  const gb = Math.round((tt - G.T0) / G.d);
  const mi = Math.floor(gb / 4); const b = ((gb % 4) + 4) % 4 + 1;
  const off = tt - (G.T0 + gb * G.d);
  const rec = { down: tt, up: null, beat: b, mi, valid: true, over: false };
  hs.down = rec;
  if (Math.abs(off) > G.win || b === 4 || mi < 0 || !G.cur || mi < G.cur.mi || (mi === G.cur.mi && G.cur.processed >= b)) {
    rec.valid = false;
    whiff(h, off < 0 ? 'early' : 'late');
    return;
  }
  let pm = G.presses.get(mi); if (!pm) { pm = { L: [], R: [] }; G.presses.set(mi, pm); }
  pm[h].push(rec);
  // 押した瞬間の予光
  const c = G.cur && G.cur.mi === mi ? G.cur : null;
  if (c) addFx({ type: 'spark0', h, t: now(), dur: 0.15 });
}
function release(h, t) {
  const hs = G.hand[h]; const rec = hs.down;
  if (!rec) return;
  hs.down = null;
  if (!rec.valid) return;
  const tt = t - offset();
  rec.up = tt;
  if (tt - rec.down <= TUNE.tapMax) return; // 短打
  // ためを離した：その拍の窓か
  const gb = Math.round((tt - G.T0) / G.d);
  const mi = Math.floor(gb / 4); const b = ((gb % 4) + 4) % 4 + 1;
  const off = tt - (G.T0 + gb * G.d);
  const n = (mi * 4 + b) - (rec.mi * 4 + rec.beat);
  if (Math.abs(off) <= G.win && mi === rec.mi && b <= 3 && (n === 1 || n === 2)) {
    // 予光：離した瞬間に雷を走らせる（乾くのは拍の窓の終わりに確定）
    const wind = G.cur ? G.cur.ms.wind : 'R';
    const hh = handHeat(h, String(n), wind);
    sfx.thunder(n);
    addFx({ type: 'bolt', pts: R.boltPath(L, h, hh.slots, Math.floor(tt * 1000) % 9999), big: n === 2, t: now(), dur: 0.32 });
  } else {
    rec.bad = true;
    whiff(h, n < 1 || (n === 1 && off < 0) ? 'early' : 'late');
  }
}
function whiff(h, side) { G.drumFx[h].wobble = { t: now(), side }; sfx.miss(); }

const KEYS = { KeyF: 'L', KeyJ: 'R', f: 'L', j: 'R', F: 'L', J: 'R' };
window.addEventListener('keydown', (e) => {
  const h = KEYS[e.code] || KEYS[e.key];
  if (!h || e.repeat) return;
  if (document.querySelector('.sheet:not([hidden])')) return;
  e.preventDefault(); press(h, eventTime(e));
});
window.addEventListener('keyup', (e) => { const h = KEYS[e.code] || KEYS[e.key]; if (h) release(h, eventTime(e)); });
for (const h of HANDS) {
  const el = $(h === 'L' ? 'drumL' : 'drumR');
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (G.hand[h].pointer != null) return;
    G.hand[h].pointer = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch { /* */ }
    press(h, eventTime(e));
  });
  const up = (e) => { if (G.hand[h].pointer !== e.pointerId) return; G.hand[h].pointer = null; release(h, eventTime(e)); };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  // キーボードで太鼓にフォーカスして Enter/Space を押した場合（click だけが来る）
  el.addEventListener('click', (e) => { if (e.detail === 0) { press(h, now()); setTimeout(() => release(h, now()), 60); } });
}

// タイトル：初めの一打で縞靴下が膨らむ（集計外）→ 4拍の手拍子 → 演奏
function titleTap(h) {
  const s = G.titleSock;
  if (s.state === 'wet') {
    s.state = 'done'; s.puff = 0;
    sfx.dry(0);
    addFx({ type: 'bolt', pts: R.boltPath(L, h, h === 'L' ? [1, 2, 3] : [5, 4, 3], 7), big: true, t: now(), dur: 0.32 });
    splash(3, 2);
    addFx({ type: 'pop', x: L.slotX(3), y: R.ropeAt(L, L.slotX(3)) - 30, text: 'ポン！', t: now(), dur: 0.7, big: true });
    setTimeout(() => { s.collect = 0; sfx.collect(2); }, 260);
  }
  setTimeout(() => { if (G.screen === 'title') startSong(G.songId); }, 650);
}

// ---- 拍の処理 ----
function update(t) {
  // 音の予約（先読み 0.25 秒）
  if (G.screen === 'count' || G.screen === 'play' || G.screen === 'practice') {
    while (G.T0 + G.sched * G.d < t + 0.25) {
      const gb = G.sched; const at = G.T0 + gb * G.d; const mi = Math.floor(gb / 4); const b = ((gb % 4) + 4) % 4 + 1;
      if (at >= t - 0.05) {
        if (gb < (G.cur ? G.cur.mi * 4 : 0) && mi < (G.cur ? G.cur.mi : 0)) sfx.clap(at);
        else {
          const idx = chartIndex(mi);
          const noBass = G.songId === 1 && idx >= 36 && idx < 48;
          if (G.practice != null || idx < song().chart.length) sfx.beat(G.songId, idx, b, at, { noBass });
        }
      }
      G.sched++;
    }
  }
  if (G.screen === 'count' && G.cur && t >= beatTime(G.cur.mi, 1) - G.win) { setScreen(G.practice != null ? 'practice' : 'play'); updateHud(); }
  // 組を進める
  for (let guard = 0; guard < 8 && G.cur; guard++) {
    const c = G.cur;
    if (c.processed < 3) {
      const b = c.processed + 1;
      let due = beatTime(c.mi, b) + G.win + 0.03;
      for (const h of HANDS) { const d = G.hand[h].down; if (d && d.valid && d.mi === c.mi && d.beat === b) due = Math.max(due, d.down + TUNE.tapMax + 0.01); }
      if (t < due) break;
      processBeat(c, b);
    } else if (!c.finished) {
      if (t < beatTime(c.mi, 4)) break;
      finish(c);
    } else break;
  }
  // ためすぎ（届く拍を過ぎた）
  for (const h of HANDS) {
    const d = G.hand[h].down;
    if (d && d.valid && !d.over) {
      const last = Math.min(3, d.beat + 2);
      if (t > beatTime(d.mi, last) + G.win) { d.over = true; d.valid = false; whiff(h, 'late'); }
    }
  }
  if (G.endAt && t >= G.endAt) { G.endAt = 0; endSong(); }
}

function handEv(c, h, b) {
  const pm = G.presses.get(c.mi);
  if (!pm) return '.';
  const beats = [1, 2, 3, 4].map((k) => beatTime(c.mi, k));
  const list = pm[h].filter((p) => !p.bad).map((p) => ({ down: p.down, up: p.up }));
  const ev = judgeHand(beats, list, G.win).action[b - 1];
  return ev === 't' || ev === '1' || ev === '2' ? ev : '.';
}

function processBeat(c, b) {
  const ev = { L: handEv(c, 'L', b), R: handEv(c, 'R', b) };
  const r = stepBeat(c.ms, b, ev);
  c.ms = r.state; c.processed = b;
  c.events.push(...r.events);
  const tn = now();
  let dried = 0; let dryHands = { L: 0, R: 0 };
  for (const e of r.events) {
    const key = `${c.mi}:${e.id}`;
    const a = G.anim.get(key) || {}; G.anim.set(key, a);
    if (e.type === 'enter') a.enterT = tn;
    if (e.type === 'strike') {
      for (const s of e.strikes) if (!s.long) addFx({ type: 'bolt', pts: R.boltPath(L, s.hand, s.slots, Math.floor(tn * 997) % 9999), big: false, t: tn, dur: 0.22 });
    }
    if (e.type === 'heat' && e.left > 0) { a.heatT = tn; splash(e.slot, 0.5); }
    if (e.type === 'steam' || (e.type === 'collect' && e.quick)) {
      a.puffT = tn; sfx.dry(dried); dried++;
      splash(e.slot, 1);
      const it = c.ms.items.find((x) => x.id === e.id); if (it) for (const h of it.solo) dryHands[h]++;
      if (e.type === 'steam') sfx.steam();
    }
    if (e.type === 'collect') { a.collectT = tn + (e.quick ? 0.18 : 0.02); setTimeout(() => { sfx.collect(2); G.basketT = now(); }, e.quick ? 260 : 80); }
    if (e.type === 'burn') { a.burnT = tn; sfx.burn(); addFx({ type: 'pop', x: Math.max(40, Math.min(L.W - 40, L.slotX(e.slot))), y: R.ropeAt(L, L.slotX(e.slot)) - 30, text: '焦げた！', bad: true, t: tn, dur: 0.6 }); }
    if (e.type === 'blow') { a.blowT = tn; a.dir = c.ms.wind === 'L' ? -1 : 1; sfx.blow(); addFx({ type: 'pop', x: Math.max(44, Math.min(L.W - 44, L.slotX(e.slot))), y: R.ropeAt(L, L.slotX(e.slot)) - 30, text: '飛んだ！', bad: true, t: tn, dur: 0.6 }); }
  }
  const most = Math.max(dryHands.L, dryHands.R);
  if (dried >= 3) addFx({ type: 'pop', x: L.W / 2, y: L.ropeY - 64, text: `${dried}枚！`, t: tn, dur: 0.55, big: dried >= 5 });
  if (most >= 5 && save.motion && !reduceMotion) G.shake = tn;
}

function finish(c) {
  const f = finishMeasure(c.ms);
  c.ms = f.state; c.finished = true; c.result = f.result;
  const tn = now();
  for (const e of f.events) {
    const key = `${c.mi}:${e.id}`; const a = G.anim.get(key) || {}; G.anim.set(key, a);
    if (e.type === 'collect') { a.collectT = tn; setTimeout(() => { sfx.collect(3); G.basketT = now(); }, 60); }
    if (e.type === 'blow') { a.blowT = tn; a.dir = c.ms.wind === 'L' ? -1 : 1; }
  }
  const res = f.result;
  if (res.flag) { sfx.flag(); G.bunFlash = { i: c.idx, t: tn }; }
  G.giantT = tn; G.giantMood = res.flag ? 'good' : 'bad';
  if (res.hasMark && res.motif) { sfx.motif(); addFx({ type: 'pop', x: L.W / 2, y: L.ropeY - 96, text: `${song().motifName}の刺繍がそろった！`, t: tn, dur: 1.2, big: true }); }
  if (G.practice == null) {
    G.run = recordMeasure(G.run, c.idx, res, null);
    updateHud();
  } else {
    addFx({ type: 'pop', x: L.W / 2, y: L.ropeY - 64, text: res.flag ? '旗！' : 'もう一度', bad: !res.flag, t: tn, dur: 0.7 });
  }
  G.prev = c;
  const next = c.mi + 1;
  if (G.practice == null && next >= song().chart.length) { G.cur = null; G.endAt = tn + 1.4; return; }
  G.cur = makeCur(next);
  G.presses.delete(c.mi - 1);
}

function endSong() {
  const s = song(); const sum = runSummary(G.run);
  const rec = save.songs[s.id] || { best: 0, cleared: false, motif: false, hit: 0 };
  rec.best = Math.max(rec.best || 0, sum.flags); rec.cleared = rec.cleared || sum.passed; rec.motif = rec.motif || sum.motif;
  rec.hit = Math.max(rec.hit || 0, sum.best ? sum.best.count : 0);
  save.songs[s.id] = rec; persist();
  showResult();
}

// ---- 結果 ----
function showResult() {
  const s = song(); const sum = runSummary(G.run);
  setScreen('result'); updateHud();
  $('resSong').textContent = `第${s.id}曲 ${s.name}`;
  $('resTitle').textContent = sum.passed ? '合格！ 巨人がご機嫌です' : `あと${sum.need - sum.flags}旗`;
  $('resFlags').textContent = `${sum.flags} / ${sum.total}（合格 ${sum.need}）`;
  $('resBest').textContent = sum.best ? `${sum.best.count}枚（第${sum.best.measure + 1}組）` : '—';
  $('resLoss').textContent = `焦げ${sum.burned}枚・飛んだ${sum.blown}枚`;
  $('resMotif').textContent = sum.motif ? `${s.motifName}をゲット！` : G.run.motifTried ? '印の3枚を一撃で' : '印の組を逃した';
  const box = $('resFails'); box.textContent = '';
  const failed = sum.failed.slice(0, 18);
  $('resFailWrap').hidden = failed.length === 0;
  for (const i of failed) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = `第${i + 1}組`;
    b.addEventListener('click', () => startPractice(i));
    box.appendChild(b);
  }
  const nextSong = SONGS.find((x) => x.id === s.id + 1);
  $('nextBtn').hidden = !nextSong;
  $('nextBtn').textContent = nextSong ? `次の曲へ：${nextSong.name}` : '';
  drawResultArt(sum.passed);
  $('result').hidden = false;
}
function drawResultArt(passed) {
  const c = $('resArt'); const x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  const im = passed ? R.art.cheer : R.art.basket;
  if (im) { const h = c.height * (passed ? 1 : 0.8); const w = h * (im.width / im.height); x.drawImage(im, (c.width - w) / 2, c.height - h, w, h); }
}

function updateHud() {
  const s = song(); const flags = G.run ? G.run.flags : 0;
  $('songName').textContent = `${s.name}`;
  $('flagCount').textContent = `旗 ${flags} / ${s.need}`;
  const mi = G.cur ? G.cur.idx + 1 : (G.run ? G.run.index : 0);
  $('measureNo').textContent = G.screen === 'title' ? '' : G.practice != null ? '練習' : G.screen === 'count' ? '準備' : `${Math.min(mi, s.chart.length)}/${s.chart.length}組`;
}

// ---- シート ----
function hideSheets() { for (const id of ['result', 'songs', 'opts', 'pause']) $(id).hidden = true; }
function openSongs() {
  const list = $('songList'); list.textContent = '';
  for (let i = 1; i <= Math.min(TOTAL_SONGS, 5); i++) {
    const s = SONGS.find((x) => x.id === i);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'song-item';
    const rec = save.songs[i];
    b.innerHTML = `<span class="no">${i}</span><span>${s ? s.name : '（本制作で追加）'}<small>${s ? `山・${s.bpm} BPM・合格 ${s.need}/${s.chart.length}旗${rec ? `　最高 ${rec.best}旗${rec.motif ? `・${s.motifName}` : ''}` : ''}` : '山の残り3曲・海峡5曲・台風5曲'}</small></span>`;
    if (!s) b.disabled = true;
    else b.addEventListener('click', () => { pauseQuiet(); startSong(s.id); });
    list.appendChild(b);
  }
  $('songs').hidden = false;
}
function pauseQuiet() { if (G.screen === 'play' || G.screen === 'count' || G.screen === 'practice') { G.cur = null; G.endAt = 0; } }

$('songBtn').addEventListener('click', () => { if (G.screen === 'play' || G.screen === 'practice' || G.screen === 'count') pause(); openSongs(); });
$('optBtn').addEventListener('click', () => { if (G.screen === 'play' || G.screen === 'practice' || G.screen === 'count') pause(); $('opts').hidden = false; });
$('songsClose').addEventListener('click', () => { $('songs').hidden = true; if (G.screen === 'paused') $('pause').hidden = false; });
$('optsClose').addEventListener('click', () => { $('opts').hidden = true; if (G.screen === 'paused') $('pause').hidden = false; });
$('againBtn').addEventListener('click', () => startSong(G.songId));
$('nextBtn').addEventListener('click', () => startSong(G.songId + 1));
$('resSongs').addEventListener('click', () => { $('result').hidden = true; openSongs(); });
$('practiceStop').addEventListener('click', () => stopPractice());
$('resumeBtn').addEventListener('click', () => resume());
$('pauseQuit').addEventListener('click', () => startSong(G.songId));
const offRange = $('offRange');
offRange.value = String(save.offset || 0); $('offOut').textContent = `${save.offset || 0} ms`;
offRange.addEventListener('input', () => { save.offset = Number(offRange.value); $('offOut').textContent = `${save.offset > 0 ? '+' : ''}${save.offset} ms`; persist(); });
function syncOpts() {
  $('soundBtn').textContent = `音：${sfx.on ? 'あり' : 'なし'}`; $('soundBtn').setAttribute('aria-pressed', String(sfx.on));
  $('motionBtn').textContent = `揺れ：${save.motion ? 'あり' : 'なし'}`; $('motionBtn').setAttribute('aria-pressed', String(!save.motion));
}
$('soundBtn').addEventListener('click', () => { sfx.on = !sfx.on; syncOpts(); });
$('motionBtn').addEventListener('click', () => { save.motion = !save.motion; persist(); syncOpts(); });
syncOpts();

// 中断：隠れたら止め、戻ったら今の組の頭から（その組の集計は戻す）
function pause() {
  if (!(G.screen === 'play' || G.screen === 'practice' || G.screen === 'count')) return;
  G.pausedFrom = G.cur ? G.cur.mi : 0;
  G.pausedMode = G.practice != null ? 'practice' : 'play';
  G.cur = null; G.endAt = 0;
  sfx.suspend();
  setScreen('paused');
  $('pauseText').textContent = G.pausedMode === 'practice' ? '練習を4拍の合図のあとに続けます。' : `第${chartIndex(G.pausedFrom) + 1}組の頭から、4拍の合図のあとに続きます。`;
  $('pause').hidden = false;
}
function resume() {
  sfx.resume(); hideSheets();
  const mi = G.pausedFrom || 0;
  if (G.pausedMode === 'practice') { beginAt(0, 0.35); setScreen('practice'); }
  else {
    // 戻す組より後の記録を消す
    const r = G.run; r.results = r.results.slice(0, mi); r.index = mi; r.flags = r.results.filter((x) => x && x.flag).length;
    if (r.best && r.best.measure >= mi) r.best = null;
    beginAt(mi, 0.35); setScreen('count');
  }
  updateHud();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---- 演出 ----
function addFx(f) { G.fx.push(f); }
function splash(slot, k) {
  const x = L.slotX(slot); const y = R.ropeAt(L, x) + L.itemW * 0.6;
  const n = Math.round(R.JUICE.sparks * k);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2; const v = 60 + Math.random() * 140;
    addFx({ type: 'drop', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, t: now(), dur: 0.45 + Math.random() * 0.2 });
  }
}

// ---- 描画 ----
function frame() {
  const t = now();
  if (!OG) update(t);
  draw(t);
  requestAnimationFrame(frame);
}

function curBeatInfo(t) {
  // 今の組と拍（表示用）
  if (!G.cur) return null;
  const gb = (t - G.T0) / G.d;
  return { gb, mi: Math.floor(gb / 4), b: Math.floor(((gb % 4) + 4) % 4) + 1, frac: ((gb % 1) + 1) % 1 };
}

function draw(t) {
  if (!L) resize();
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.clearRect(0, 0, L.W, L.H);
  // 揺れ（大きな一撃だけ）
  if (G.shake && t - G.shake < R.JUICE.shakeDur) {
    const k = 1 - (t - G.shake) / R.JUICE.shakeDur;
    g.translate((Math.random() - 0.5) * R.JUICE.shakeBig * k * 2, (Math.random() - 0.5) * R.JUICE.shakeBig * k * 2);
  }
  R.drawBackground(g, L, t, G);
  const info = curBeatInfo(t);
  const c = G.cur;
  const wind = c ? c.ms.wind : G.prev ? G.prev.ms.wind : 'R';
  R.drawRope(g, L, t, wind, 1);
  const s = song();
  R.drawBunting(g, L, G.run ? G.run.results : [], s.chart.length, s.need, t, G.bunFlash ? { i: G.bunFlash.i, k: (t - G.bunFlash.t) / 0.8 } : null);

  // 直前の組の残り（籠へ行く・飛ぶ・焦げ跡）
  const showingPrev = G.prev && (!c || t < beatTime(c.mi, 1));
  if (G.prev) {
    for (const it of G.prev.ms.items) {
      const a = G.anim.get(`${G.prev.mi}:${it.id}`) || {};
      if (!showingPrev && it.state !== 'blown') continue;
      if (!showingPrev && a.blowT && t - a.blowT > 1.4) continue;
      drawItemState(it, a, t, s.motif, false);
      if (showingPrev && !G.prev.result?.flag && (it.state === 'blown' || it.state === 'burned')) R.drawScar(g, L, it.slot, it.state, t);
    }
  }
  if (G.screen === 'title') {
    const ts = G.titleSock;
    const a = { puff: ts.puff != null ? (ts.puffT = ts.puffT || t, t - ts.puffT) : null, collect: ts.collect != null ? (ts.colT = ts.colT || t, t - ts.colT) : null };
    R.drawItem(g, L, ts, a, t, null);
  }
  if (c) {
    const preview = t < beatTime(c.mi, 1) - 0.02;
    for (const it of c.ms.items) {
      const a = G.anim.get(`${c.mi}:${it.id}`) || {};
      const ghost = preview || it.state === 'pending';
      const view = { ...a, ghost };
      if (preview) { const st = beatTime(c.mi, 1) - G.d; view.enter = Math.max(0, Math.min(1, (t - st) / (G.d * 0.6))); }
      drawItemState(it, view, t, s.motif, ghost, c);
    }
    // ため中の縫い目（予測線）と、焦げる場所の縮れ
    for (const h of HANDS) {
      const d = G.hand[h].down;
      if (!d || !d.valid || d.mi !== c.mi || t - d.down < TUNE.tapMax) continue;
      const passed = t > beatTime(c.mi, d.beat + 1) + G.win;
      const n = passed ? 2 : 1;
      if (d.beat + n <= 3) R.drawStitch(g, L, h, n, c.ms.wind, t);
    }
  }
  // 雷・しぶき・文字
  drawFx(t);
  // 籠
  R.drawBasket(g, L, G.basketT ? (t - G.basketT) / 0.25 : 2);
  // 太鼓
  for (const h of HANDS) {
    const fx = G.drumFx[h];
    fx.press = Math.max(0, fx.press - 0.12);
    const d = G.hand[h].down;
    let charge = 0;
    if (d && d.valid && t - d.down > TUNE.tapMax) { charge = 1; if (t > beatTime(d.mi, d.beat + 1) - G.win) charge = 2; }
    let ring = null; let pulse = 0;
    if (info && (G.screen === 'play' || G.screen === 'count' || G.screen === 'practice')) {
      // 次の拍（1〜3）までの残り
      const nb = Math.ceil(info.gb - 0.0001); const nextB = ((nb % 4) + 4) % 4 + 1;
      const k = nb - info.gb;
      if (nextB <= 3 && info.mi >= 0) ring = Math.min(1, k);
      else if (nextB <= 3 && nb >= 0) ring = Math.min(1, k);
      const since = info.gb - Math.floor(info.gb); const curB = Math.floor(((Math.floor(info.gb) % 4) + 4) % 4) + 1;
      if (curB <= 3 && since < 0.25 && Math.floor(info.gb) >= 0) pulse = (1 - since / 0.25) * 0.8;
    }
    const wob = fx.wobble && t - fx.wobble.t < 0.35 ? { k: (t - fx.wobble.t) / 0.35, side: fx.wobble.side } : null;
    R.drawDrum(g, L, h, { down: !!G.hand[h].down, press: fx.press, charge, showRing: ringOn(h), ring, beatPulse: pulse, wobble: wob }, t);
  }
  // 手引き
  drawGuides(t, info);
  // 予備拍の数
  if (G.screen === 'count' && c) {
    const k = (beatTime(c.mi, 1) - t) / G.d;
    const n = Math.max(1, Math.min(4, 4 - Math.floor(4 - k)));
    if (k > 0 && k <= 4) {
      g.save(); g.font = '900 40px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#fff'; g.strokeStyle = '#c25a0a'; g.lineWidth = 6;
      const label = String(5 - n);
      g.globalAlpha = 0.5 + (k % 1) * 0.5;
      g.strokeText(label, L.W / 2, L.ropeY + L.H * 0.17); g.fillText(label, L.W / 2, L.ropeY + L.H * 0.17);
      g.font = '800 13px system-ui, sans-serif'; g.lineWidth = 4; g.globalAlpha = 1;
      const msg = G.practice != null ? '練習：同じ組をくり返す' : '手拍子4つのあとに始まる';
      g.strokeText(msg, L.W / 2, L.ropeY + L.H * 0.17 + 26); g.fillText(msg, L.W / 2, L.ropeY + L.H * 0.17 + 26);
      g.restore();
    }
  }
}

// 拍の輪：ふだんは左だけ（企画どおり）。手引きのある組は、手引きが指す太鼓に出す
function ringOn(h) {
  const hint = G.cur && G.cur.pattern.hint;
  if (!hint) return h === 'L';
  return hint[h] && hint[h] !== '...';
}

function drawItemState(it, a, t, motif, ghost, c) {
  const view = { ...a };
  if (a.puffT != null) view.puff = t - a.puffT;
  if (a.collectT != null && t >= a.collectT) view.collect = t - a.collectT;
  if (a.blowT != null) view.blow = (t - a.blowT) / 0.8;
  if (a.enterT != null && t - a.enterT < 0.3) view.enter = (t - a.enterT) / 0.3;
  if (c && it.open && it.state === 'wet') view.shaky = t > beatTime(c.mi, 2) - G.d * 0.5;
  // 焦げる危険：湯気の布に、ため中の手の範囲がかかる
  if (c && it.state === 'steam') {
    for (const h of HANDS) {
      const d = G.hand[h].down;
      if (!d || !d.valid || d.mi !== c.mi) continue;
      const passed = t > beatTime(c.mi, d.beat + 1) + G.win;
      const hh = handHeat(h, passed ? '2' : '1', c.ms.wind);
      if (hh && hh.slots.includes(it.slot)) view.danger = true;
    }
    // 短打の構え：真上が湯気
    for (const h of HANDS) if (it.slot === (h === 'L' ? 1 : 5)) view.danger = view.danger || false;
  }
  if (it.state === 'done' && view.collect == null) view.collect = undefined;
  R.drawItem(g, L, it, view, t, motif);
}

function drawNote(t) {
  const c = G.cur; if (!c || !c.pattern.note) return;
  if (!(G.screen === 'play' || G.screen === 'count' || G.screen === 'practice')) return;
  if (t < beatTime(c.mi, 1) - G.d * 1.2) return;
  const y = L.ropeY - 128;
  g.save(); g.font = '900 14px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(L.W - 20, g.measureText(c.pattern.note).width + 28);
  g.fillStyle = 'rgba(15,63,143,.86)'; g.beginPath(); g.roundRect(L.W / 2 - w / 2, y - 16, w, 32, 16); g.fill();
  g.fillStyle = '#fff'; g.fillText(c.pattern.note, L.W / 2, y);
  g.restore();
}

function drawGuides(t, info) {
  drawNote(t);
  const c = G.cur;
  if (G.screen === 'title') {
    const f = R.drumFace(L, 'L');
    if (G.titleSock.state === 'wet') R.drawFinger(g, f.x + 6, f.y + 8, (t * 1.6) % 1, 'トン！');
    return;
  }
  if (!c || !c.pattern.hint) return;
  const show = info && (G.screen === 'play' || G.screen === 'count' || G.screen === 'practice');
  if (!show) return;
  const curB = c && t >= beatTime(c.mi, 1) - G.win ? Math.max(1, Math.min(4, Math.floor((t - beatTime(c.mi, 1)) / G.d + 0.5) + 1)) : 0;
  for (const h of HANDS) {
    const a = c.pattern.hint[h];
    if (!a || a === '...') continue;
    const label = a.includes('2') ? 'おさえて 2拍で離す' : a.includes('1') ? 'おさえて 1拍で離す' : a === 'tt.' ? 'トン・トン（2回）' : 'トン（軽く）';
    R.drawHint(g, L, h, a, curB, label);
  }
}

function drawFx(t) {
  G.fx = G.fx.filter((f) => t - f.t < f.dur);
  for (const f of G.fx) {
    const k = (t - f.t) / f.dur;
    if (f.type === 'bolt') R.drawBolt(g, f.pts, k, f.big);
    else if (f.type === 'drop') {
      const dt = t - f.t; const x = f.x + f.vx * dt; const y = f.y + f.vy * dt + 300 * dt * dt;
      g.save(); g.globalAlpha = 1 - k; g.fillStyle = '#8fd8ff'; g.beginPath(); g.arc(x, y, 3.2, 0, Math.PI * 2); g.fill(); g.restore();
    } else if (f.type === 'pop') {
      g.save(); g.font = `900 ${f.big ? 26 : 18}px system-ui, sans-serif`; g.textAlign = 'center';
      const y = f.y - R.easeOut(Math.min(1, k * 1.5)) * 24; const s = 1 + Math.sin(Math.min(1, k * 3) * Math.PI) * 0.25;
      g.translate(f.x, y); g.scale(s, s); g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      g.lineWidth = 5; g.strokeStyle = f.bad ? '#2a2440' : '#c25a0a'; g.fillStyle = f.bad ? '#ff8a7a' : '#fff';
      g.strokeText(f.text, 0, 0); g.fillText(f.text, 0, 0); g.restore();
    } else if (f.type === 'spark0') {
      const fc = R.drumFace(L, f.h);
      g.save(); g.globalAlpha = 1 - k; g.strokeStyle = '#fff36a'; g.lineWidth = 3;
      g.beginPath(); g.arc(fc.x, fc.y, fc.r * (1 + k * 0.4), 0, Math.PI * 2); g.stroke(); g.restore();
    }
  }
}

// ---- 共有画像用（?og=1）：六枚が一度に膨らむ瞬間 ----
function setupOg() {
  setScreen('play');
  document.body.classList.add('og');
  const panel = document.createElement('div'); panel.className = 'og-panel';
  panel.innerHTML = '<img src="art/title-sky.webp" alt=""><div class="og-text"><h1 class="logo">雷さまの洗濯日和</h1><p>太鼓を2拍ためて、靴下6枚を雷で一気干し！</p></div>';
  document.body.prepend(panel);
  resize();
  G.songId = 1; G.run = newRun(1);
  for (let i = 0; i < 22; i++) G.run.results[i] = { flag: i % 7 !== 3 };
  G.run.flags = G.run.results.filter((x) => x.flag).length;
  const p = song().chart[8];
  let ms = newMeasure(p);
  ms = stepBeat(ms, 1, { L: '.', R: '.' }).state;
  ms = stepBeat(ms, 2, { L: '.', R: '.' }).state;
  ms = stepBeat(ms, 3, { L: '2', R: '.' }).state;
  G.T0 = now() - 100; G.cur = { mi: 0, idx: 8, pattern: p, ms, processed: 3, finished: false, events: [] };
  const t = now();
  ms.items.forEach((it) => G.anim.set(`0:${it.id}`, { puffT: t - 0.1 }));
  G.fx.push({ type: 'bolt', pts: R.boltPath(L, 'L', [1, 2, 3, 4, 5, 6], 42), big: true, t: t + 1000, dur: 1e9 });
  G.fx[0].t = t; // 消えない
  G.fx[0].dur = 1e9;
  G.fx.push({ type: 'pop', x: L.W / 2, y: L.ropeY - 70, text: '6枚！', big: true, t, dur: 1e9 });
  updateHud();
}

// ---- 開始 ----
resize();
updateHud();
R.loadArt().then(() => {
  resize();
  if (OG) setupOg();
  requestAnimationFrame(frame);
});

// テスト・スクショ用の入口
window.__tl = {
  G, startSong, startPractice, showResult, endSong, pause, resume, press, release, now,
  // 結果画面を、実際の手順で遊んだ記録で開く
  fakeRun(id, solver) {
    G.songId = id; G.run = newRun(id);
    song().chart.forEach((m, i) => { const r = solver(m, i); G.run = recordMeasure(G.run, i, r); });
    endSong();
  },
  kinds: KINDS,
};
