// 雷さまの洗濯日和：画面に依存しないルール（Node のテストと自動プレイからも import する。DOM を触らない）
//
// 綱の7枠を左から 0〜6（遊ぶ人には 1〜7 と呼ぶ。番号は表示しない）。太鼓は 1 と 5 の下（左・右）。
// 1小節＝1組＝4拍。1〜3拍目に叩ける。4拍目は回収と次の組の予告（新しい打撃なし）。
// 手の打ち方（1小節ぶん）は13通り：短打と休みの組み合わせ8通り＋1→2ため（3拍目は休みか短打）
// ＋2→3ため（1拍目は休みか短打）＋1→3ため。
//   短打     … 真上に熱1
//   一拍ため … 真上から風下へ3枠に熱2
//   二拍ため … 真上から風下へ6枠に熱2（端で止まる。空き枠は通過）
// 薄物（靴下・シャツ）は滴1、厚物（布団）は滴2。熱で滴を消し、余った熱は捨てる。
// 短打で乾くとすぐ籠へ。ためで乾いた布は湯気を出し、次の拍に熱が当たると焦げる（当たらなければその拍の終わりに籠へ）。
// 開いたばさみ（外れかけ）は2拍目の打撃の直後に、閉じたばさみは3拍目の打撃の直後に、濡れたままなら飛ぶ。
// 1枚でも焦げ・飛散があれば、その組の旗を失う。

export const SLOTS = 7;
export const DRUM = { L: 1, R: 5 };
export const HANDS = ['L', 'R'];

// 調整できる値はここに集める
export const TUNE = {
  bpm: 96,
  // 拍の受付（±秒）。山・海峡・台風の順
  windows: { mountain: 0.14, strait: 0.12, typhoon: 0.1 },
  tapMax: 0.15, // 押してからこの秒数以内に離せば短打
  offsetMax: 0.2, // 補正の幅（±秒）
  tapHeat: 1,
  holdHeat: 2,
  reach: { 1: 3, 2: 6 }, // ためた拍数 → 届く枠の数
};

export const KINDS = {
  sock: { name: '靴下', drips: 1 },
  shirt: { name: 'シャツ', drips: 1 },
  futon: { name: '布団', drips: 2 },
};

// ---- 手の打ち方（13通り） ----
// 各拍の記号：'.' 休み / 't' 短打 / 'p' 押し始め（ためる） / 'h' ため続け / '1' 一拍ためて放す / '2' 二拍ためて放す
export const ACTIONS = [
  '...', 't..', '.t.', '..t', 'tt.', 't.t', '.tt', 'ttt',
  'p1.', 'p1t', '.p1', 'tp1', 'ph2',
];
export const ACTION_NAMES = {
  '...': '休み', 't..': '1拍目で短打', '.t.': '2拍目で短打', '..t': '3拍目で短打',
  'tt.': '1・2拍目で短打', 't.t': '1・3拍目で短打', '.tt': '2・3拍目で短打', ttt: '3回短打',
  'p1.': '1→2ため', 'p1t': '1→2ため＋3拍目短打', '.p1': '2→3ため', 'tp1': '1拍目短打＋2→3ため', ph2: '1→3ため',
};
export const REST = '...';

// その手が、拍 b（1〜3）で熱を出すなら { slots, heat, long, beats }
export function handHeat(hand, ev, wind) {
  if (ev === 't') return { slots: [DRUM[hand]], heat: TUNE.tapHeat, long: false, beats: 0 };
  if (ev === '1' || ev === '2') {
    const n = TUNE.reach[ev];
    const dir = wind === 'L' ? -1 : 1;
    const slots = [];
    for (let k = 0, s = DRUM[hand]; k < n && s >= 0 && s < SLOTS; k++, s += dir) slots.push(s);
    return { slots, heat: TUNE.holdHeat, long: true, beats: Number(ev) };
  }
  return null;
}

// ---- 組（小節）の配置 ----
// spec：7文字。'.' 空き / s 靴下 / h シャツ / f 布団（小文字＝閉じたばさみ、大文字＝開いたばさみ）
// add：{ 枠: 記号 } 3拍目に空き枠へ入る布（予告つき）。mark：刺繍の印の付いた枠
const CODE = { s: 'sock', h: 'shirt', f: 'futon' };
export function measure(wind, spec, { add = {}, mark = [], tag = '', color = null, hint = null, note = null } = {}) {
  const items = [];
  [...spec].forEach((c, slot) => {
    if (c === '.') return;
    const kind = CODE[c.toLowerCase()];
    items.push({ slot, kind, open: c !== c.toLowerCase(), at: 1, mark: mark.includes(slot), color });
  });
  for (const [k, c] of Object.entries(add)) {
    const slot = Number(k);
    items.push({ slot, kind: CODE[c.toLowerCase()], open: c !== c.toLowerCase(), at: 3, mark: mark.includes(slot), color });
  }
  items.sort((a, b) => a.slot - b.slot || a.at - b.at);
  return { wind, items, tag, hint, note };
}

// 左右反転（枠 i → 6−i、風と手を入れ替え）
export function mirror(m, tag = m.tag ? `${m.tag}′` : '') {
  const hint = m.hint ? { L: m.hint.R, R: m.hint.L } : null;
  return {
    wind: m.wind === 'L' ? 'R' : 'L',
    items: m.items.map((it) => ({ ...it, slot: SLOTS - 1 - it.slot })).sort((a, b) => a.slot - b.slot || a.at - b.at),
    tag,
    hint,
    note: m.note || null,
  };
}

// ---- 曲 ----
function song1() {
  const M = measure;
  const list = [
    // 0〜30秒：単打 → 三枚 → 六枚（手引き付き）
    M('R', '.s.....', { hint: { L: 't..', R: REST }, tag: '単打' }),
    M('R', '.....s.', { hint: { L: REST, R: 't..' }, tag: '単打' }),
    M('R', '.s.....', { hint: { L: 't..', R: REST }, tag: '単打' }),
    M('R', '.....s.', { hint: { L: REST, R: 't..' }, tag: '単打' }),
    M('R', '.sss...', { hint: { L: 'p1.', R: REST }, tag: '三枚' }),
    M('R', '.sss...', { hint: { L: 'p1.', R: REST }, tag: '三枚' }),
    M('R', '.sss...', { hint: { L: 'p1.', R: REST }, tag: '三枚' }),
    M('R', '.sss...', { hint: { L: 'p1.', R: REST }, tag: '三枚' }),
    M('R', '.ssssss', { hint: { L: 'ph2', R: REST }, tag: '六枚' }),
    M('R', '.ssssss', { hint: { L: 'ph2', R: REST }, tag: '六枚' }),
    M('L', 'ssssss.', { hint: { L: REST, R: 'ph2' }, tag: '六枚', note: '風が左向きに！ 雷も左へ走る' }),
    M('R', '.s...s.', { hint: { L: 't..', R: 't..' }, tag: '両手', note: '両手で同時にトン' }),
    // 30〜60秒：左風の鏡配置
    M('L', '...sss.', { note: 'ここから手引きなし。吹き流しの向きを見て' }), M('L', '...sss.'), M('L', 'ss.....'), M('L', '.s...s.'),
    M('L', 'ssssss.'), M('L', 'ss.sss.'), M('L', '...hhh.'), M('L', 'ssssss.'),
    M('L', 'sh.....'), M('L', '.h.hss.'), M('L', 'ss.ss..'), M('L', 'ssssss.'),
    // 60〜90秒：両端寄りの二群（両手一拍の和音か、二拍の長い連鎖）
    M('R', '.sss.ss'), M('L', 'ss.sss.'), M('R', '.sss.ss'), M('L', 'ss.sss.'),
    M('R', '.s.s.ss'), M('R', '.sss.ss', { mark: [1, 3, 6], tag: '印', note: '縫い印の3枚を同じ一撃で！' }), M('L', 'ss.s.s.'), M('R', '.shs.ss'),
    M('L', 'sh.hss.'), M('R', '.ss..ss'), M('L', 'ss..ss.'), M('R', '.ssssss'),
    // 90〜120秒：伴奏の低音が抜ける
    M('R', '.s...s.'), M('L', '.s...s.'), M('R', '.sss...'), M('L', '...sss.'),
    M('R', '.sss.ss'), M('L', 'ss.sss.'), M('R', '.hhh...'), M('L', '...hhh.'),
    M('R', '.ssssss'), M('L', 'ssssss.'), M('R', '.shshs.'), M('L', '.hshsh.'),
    // 120〜150秒：風を小節ごとに交換、最後は虹色の六枚
    M('R', '.sss.ss'), M('L', 'ss.sss.'), M('R', '.ss..ss'), M('L', 'ss..ss.'),
    M('R', '.s.s.ss'), M('L', 'ss.s.s.'), M('R', '.ssssss'), M('L', 'ssssss.'),
    M('R', '.sss.ss'), M('L', 'ss.sss.'), M('R', '.s...s.'), M('R', '.ssssss', { color: 'rainbow', tag: '虹' }),
  ];
  return list;
}

// 第2曲の右風3配置と、その左右反転
export function song2Patterns() {
  const A = measure('R', '.ffffH.', { add: { 6: 's' }, tag: 'A' });
  const B = measure('R', '.ffffF.', { add: { 6: 's' }, tag: 'B' });
  const C = measure('R', '.fff.SS', { tag: 'C' });
  return { A, B, C, a: mirror(A, 'A′'), b: mirror(B, 'B′'), c: mirror(C, 'C′') };
}
// 9セットの順序（セットごとに変える。固定）
const SONG2_ORDER = ['ABCabc', 'BaCbAc', 'cAbBaC', 'AcBaCb', 'bCaBcA', 'CbAcBa', 'aBcAbC', 'BcaCAb', 'cabCBA'];
export const SONG2_MARK = { set: 4, tag: 'B' }; // 5セット目の右風B（4・5・7）

function song2() {
  const M = measure;
  const P = song2Patterns();
  const list = [
    // 初めの6小節：薄物一打、厚物二打、端まで一拍を各2回
    M('R', '.h.....', { hint: { L: 't..', R: REST }, tag: '薄物' }),
    M('R', '.....h.', { hint: { L: REST, R: 't..' }, tag: '薄物' }),
    M('R', '.f.....', { hint: { L: 'tt.', R: REST }, tag: '厚物', note: '布団は厚い：雫2つ＝熱が2回分' }),
    M('R', '.....f.', { hint: { L: REST, R: 'tt.' }, tag: '厚物' }),
    M('R', '.....SS', { hint: { L: REST, R: 'p1.' }, tag: '端', note: '傾いたばさみは2拍目で飛ぶ！' }),
    M('L', 'SS.....', { hint: { L: 'p1.', R: REST }, tag: '端' }),
  ];
  const NOTE = {
    A: '傾いたシャツは2拍目までに右で。3拍目に右端へ靴下', B: '傾いた厚い布団：右をトン・トン',
    C: '傾いた靴下は2拍目で飛ぶ：両手を1拍で同時に', a: '左右反対：傾いたシャツを左で先に', b: '左右反対：左をトン・トン、右を2拍',
    c: '左右反対：両手を1拍で同時に',
  };
  SONG2_ORDER.forEach((order, set) => {
    for (const c of order) {
      let m = P[c];
      if (set === 0) { const sol = bestSolution(m); m = { ...m, hint: { L: sol.L, R: sol.R }, note: NOTE[c] }; }
      if (set === SONG2_MARK.set && m.tag === SONG2_MARK.tag) {
        m = measure('R', '.ffffF.', { add: { 6: 's' }, mark: [3, 4, 6], tag: 'B印' });
      }
      list.push(m);
    }
  });
  return list;
}

export const SONGS = [
  { id: 1, name: 'しましま峠', region: 'mountain', bpm: 96, need: 36, motif: 'stripe', motifName: '縞', chart: song1() },
  { id: 2, name: 'おねしょ布団', region: 'mountain', bpm: 96, need: 36, motif: 'dot', motifName: '水玉', chart: song2() },
];
export const TOTAL_SONGS = 15;
export function songById(id) { return SONGS.find((s) => s.id === id) || SONGS[0]; }
export function beatSec(bpm) { return 60 / bpm; }

// ---- 1組の進行 ----
export function newMeasure(m) {
  return {
    wind: m.wind,
    beat: 0,
    items: m.items.map((it, i) => ({
      id: i, slot: it.slot, kind: it.kind, open: it.open, at: it.at, mark: it.mark, color: it.color || null,
      drips: KINDS[it.kind].drips, need: KINDS[it.kind].drips,
      state: it.at <= 1 ? 'wet' : 'pending', // pending / wet / steam / done / burned / blown
      steamBeat: 0, dryBeat: 0, solo: [], long: false,
    })),
    log: [],
  };
}

function deadline(it) { return it.open ? 2 : 3; }

// 拍 b（1〜3）を進める。ev は { L, R }（各 '.' 't' 'p' 'h' '1' '2'）。新しい状態と、その拍に起きたことを返す
export function stepBeat(ms, b, ev) {
  const s = { ...ms, beat: b, items: ms.items.map((it) => ({ ...it, solo: [...it.solo] })) };
  const events = [];
  // 1. 追加の布が空き枠に入る
  for (const it of s.items) if (it.state === 'pending' && it.at === b) { it.state = 'wet'; events.push({ type: 'enter', slot: it.slot, id: it.id }); }
  // 2. 熱を合算
  const heat = Array(SLOTS).fill(0); const long = Array(SLOTS).fill(false);
  const per = { L: Array(SLOTS).fill(0), R: Array(SLOTS).fill(0) };
  const strikes = [];
  for (const h of HANDS) {
    const hh = handHeat(h, ev[h], s.wind);
    if (!hh) continue;
    strikes.push({ hand: h, ...hh });
    for (const sl of hh.slots) { heat[sl] += hh.heat; per[h][sl] += hh.heat; if (hh.long) long[sl] = true; }
  }
  if (strikes.length) events.push({ type: 'strike', strikes });
  // 3. 前の拍の湯気に熱が当たると焦げる
  for (const it of s.items) {
    if (it.state === 'steam' && it.steamBeat === b - 1 && heat[it.slot] > 0) { it.state = 'burned'; events.push({ type: 'burn', slot: it.slot, id: it.id }); }
  }
  // 4. 濡れ物に熱
  for (const it of s.items) {
    if (it.state !== 'wet' || heat[it.slot] <= 0) continue;
    const before = it.drips;
    it.drips = Math.max(0, it.drips - heat[it.slot]);
    if (it.drips < before) events.push({ type: 'heat', slot: it.slot, id: it.id, left: it.drips });
    if (it.drips === 0) {
      it.dryBeat = b;
      it.solo = HANDS.filter((h) => per[h][it.slot] >= before);
      it.long = long[it.slot];
      if (long[it.slot]) { it.state = 'steam'; it.steamBeat = b; events.push({ type: 'steam', slot: it.slot, id: it.id }); }
      else { it.state = 'done'; events.push({ type: 'collect', slot: it.slot, id: it.id, quick: true }); }
    }
  }
  // 5. 期限の来た濡れ物は飛ぶ
  for (const it of s.items) {
    if (it.state === 'wet' && deadline(it) === b) { it.state = 'blown'; events.push({ type: 'blow', slot: it.slot, id: it.id }); }
  }
  // 6. 前の拍の湯気（焦げなかったもの）は籠へ
  for (const it of s.items) {
    if (it.state === 'steam' && it.steamBeat === b - 1) { it.state = 'done'; events.push({ type: 'collect', slot: it.slot, id: it.id }); }
  }
  s.log = [...ms.log, { beat: b, ev: { ...ev }, events }];
  return { state: s, events };
}

// 4拍目：残りの湯気を籠へ、結果を決める
export function finishMeasure(ms) {
  const s = { ...ms, beat: 4, items: ms.items.map((it) => ({ ...it })) };
  const events = [];
  for (const it of s.items) {
    if (it.state === 'steam') { it.state = 'done'; events.push({ type: 'collect', slot: it.slot, id: it.id }); }
    if (it.state === 'wet' || it.state === 'pending') { it.state = 'blown'; events.push({ type: 'blow', slot: it.slot, id: it.id }); }
  }
  return { state: s, events, result: measureResult(s) };
}

export function measureResult(s) {
  const burned = s.items.filter((it) => it.state === 'burned').length;
  const blown = s.items.filter((it) => it.state === 'blown').length;
  const done = s.items.filter((it) => it.state === 'done').length;
  const flag = burned === 0 && blown === 0 && done === s.items.length;
  // 一撃記録：各手単独の熱で乾き、無傷で籠に入った枚数の最大（同時打ちで二重に数えない）
  let best = { count: 0, hand: null, beat: 0 };
  for (let b = 1; b <= 3; b++) {
    for (const h of HANDS) {
      const got = s.items.filter((it) => it.state === 'done' && it.dryBeat === b && it.solo.includes(h));
      if (got.length > best.count) {
        const ev = (s.log || []).find((x) => x.beat === b)?.ev?.[h];
        best = { count: got.length, hand: h, beat: b, kinds: got.map((it) => it.kind), long: ev === '1' || ev === '2', beats: ev === '1' || ev === '2' ? Number(ev) : 0 };
      }
    }
  }
  // 刺繍：印の付いた布がすべて同じ一撃（同じ拍・同じ手）で乾き、旗も取れた
  const marks = s.items.filter((it) => it.mark);
  let motif = false;
  if (marks.length && flag) {
    const b = marks[0].dryBeat;
    motif = marks.every((it) => it.dryBeat === b) && HANDS.some((h) => marks.every((it) => it.solo.includes(h)));
  }
  return { flag, burned, blown, done, total: s.items.length, best, hasMark: marks.length > 0, motif };
}

// 手の打ち方 a（ACTIONS の1つ）の、拍 b（1〜3）の記号
export function evAt(a, b) { return a[b - 1]; }

// 1組を、左右の打ち方で最後まで進める
export function simulateMeasure(m, aL, aR) {
  let s = newMeasure(m);
  const beats = [];
  for (let b = 1; b <= 3; b++) {
    const r = stepBeat(s, b, { L: evAt(aL, b), R: evAt(aR, b) });
    s = r.state; beats.push(r.events);
  }
  const f = finishMeasure(s);
  beats.push(f.events);
  return { state: f.state, beats, result: f.result };
}

// 全回収できる左右の組み合わせ（169通りを全部調べる）
export function solveMeasure(m) {
  const out = [];
  for (const aL of ACTIONS) for (const aR of ACTIONS) {
    const r = simulateMeasure(m, aL, aR).result;
    if (r.flag) out.push({ L: aL, R: aR, best: r.best.count, motif: r.motif, ops: opCount(aL) + opCount(aR) });
  }
  return out;
}
// 操作の少ない順・一撃の大きい順に並べた、おすすめの解
export function bestSolution(m, { preferMotif = true } = {}) {
  const sol = solveMeasure(m);
  sol.sort((x, y) => (preferMotif ? (y.motif - x.motif) : 0) || x.ops - y.ops || y.best - x.best);
  return sol[0] || null;
}
export function opCount(a) { return [...a].filter((c) => c === 't' || c === 'p').length; }

// ---- 1曲の記録 ----
export function newRun(songId) {
  const song = songById(songId);
  return { song: song.id, index: 0, flags: 0, results: [], best: null, motif: false, motifTried: false };
}
// 組の結果を記録する。snapshot は一撃記録の場面（描画用）
export function recordMeasure(run, idx, result, snapshot = null) {
  const r = { ...run, results: [...run.results] };
  r.results[idx] = result;
  r.index = idx + 1;
  r.flags = r.results.filter((x) => x && x.flag).length;
  if (result.best.count > 0 && (!r.best || result.best.count > r.best.count)) r.best = { ...result.best, measure: idx, snapshot };
  if (result.hasMark) { r.motifTried = true; r.motif = !!result.motif; }
  return r;
}
export function runSummary(run) {
  const song = songById(run.song);
  const failed = [];
  run.results.forEach((x, i) => { if (x && !x.flag) failed.push(i); });
  const burned = run.results.reduce((a, x) => a + (x ? x.burned : 0), 0);
  const blown = run.results.reduce((a, x) => a + (x ? x.blown : 0), 0);
  const passed = run.flags >= song.need;
  return { flags: run.flags, need: song.need, total: song.chart.length, passed, failed, burned, blown, best: run.best, motif: passed && run.motif };
}

// ---- 拍の判定（リアルタイムの入力 → その小節の打ち方） ----
// beats：その小節の 1〜4拍目の時刻（秒）。presses：[{ down, up }]（その手の押下・離す時刻、補正済み）
// 戻り値：{ action, whiffs:[{t, why}] }  action は ACTIONS のどれか（空振りは休み扱い）
export function judgeHand(beats, presses, win, tapMax = TUNE.tapMax) {
  const ev = ['.', '.', '.'];
  const whiffs = [];
  let lastRelease = 0; // 離した拍（同じ拍に再打できない）
  const near = (t) => {
    let bi = -1; let d = Infinity;
    for (let i = 0; i < beats.length; i++) { const x = Math.abs(t - beats[i]); if (x < d) { d = x; bi = i; } }
    return d <= win ? bi + 1 : 0;
  };
  for (const p of presses) {
    const b = near(p.down);
    if (!b || b > 3 || b === lastRelease) { whiffs.push({ t: p.down, why: !b ? (p.down < beats[0] ? 'early' : 'off') : b > 3 ? 'beat4' : 'again' }); continue; }
    if (ev[b - 1] !== '.') { whiffs.push({ t: p.down, why: 'busy' }); continue; }
    const up = p.up == null ? Infinity : p.up;
    if (up - p.down <= tapMax) { ev[b - 1] = 't'; continue; }
    const rb = up === Infinity ? 0 : near(up);
    const n = rb - b;
    if (rb && rb <= 3 && (n === 1 || n === 2)) {
      // ため中の拍に、ほかの打撃があれば無効
      let clash = false;
      for (let k = b; k <= rb; k++) if (ev[k - 1] !== '.') clash = true;
      if (clash) { whiffs.push({ t: p.down, why: 'busy' }); continue; }
      ev[b - 1] = 'p'; if (n === 2) ev[b] = 'h'; ev[rb - 1] = String(n);
      lastRelease = rb;
    } else whiffs.push({ t: p.down, why: 'hold' });
  }
  const action = ev.join('');
  return { action: ACTIONS.includes(action) ? action : REST, whiffs };
}

// ---- 乱数（自動プレイ用。seed から作る） ----
export function makeRng(seed) { return { s: (seed >>> 0) || 1 }; }
export function rngNext(r) {
  let x = r.s; x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; r.s = x;
  return x / 4294967296;
}

// 共有文（実際の記録から作る）
export function shareText(song, best) {
  if (!best || !best.count) return `『雷さまの洗濯日和』${song.name}で洗濯物を雷で干した。`;
  const kinds = [...new Set(best.kinds || [])];
  const noun = kinds.length === 1 ? KINDS[kinds[0]].name : '洗濯物';
  const how = best.long ? `太鼓を${best.beats || 1}拍ためて` : '太鼓をトンと叩いて';
  return `${how}雷で${noun}${best.count}枚を一気干し。${song.name}で同じ一撃、出せる？`;
}
