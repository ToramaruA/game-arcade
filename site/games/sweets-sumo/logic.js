// スイーツ相撲：よくばり大一番 — ルール（DOM を触らない）。
// 食事：6皿から全員同時に1皿。単独なら量を得る／被ったら全員0。3回で体格 S が決まる。
// 相撲：真上から見た真円の土俵で、移動＋ためて突進。最後の1人が勝ち。3勝でセット終了。
// 乱数はすべて seed から作り、状態に入れる（同じ入力なら同じ結果）。

// ---- 調整できる値（ここに集める） ----
export const TUNE = {
  ringR: 210, ringMin: 0, shrinkStart: 30, shrinkEnd: 60, startDist: 120, // #134：踏ん張りを外したので、#133 で早めた縮む時間を元に戻した
  baseR: 24, // 体の半径 r = baseR × m^rExp（企画の 18 から、スマホで見える大きさに上げた）
  // 体格の差（#130 で広げた）：食べた量 S=18 で重さ約3.2倍・半径約2倍。大きいほど遅く、小さいほど速い
  // 速さ（#131 で全体に約3割速くした：移動・ため・突進・かわす）
  // #133：動きを軽く。思った方へすぐ動き、離すとすぐ止まる（tau を小さく、止まるときはさらに速く）
  massPerS: 0.12, rExp: 0.6, vmax: 260, vmaxS: 0.03, tau0: 0.04, tauS: 0.004, brakeK: 0.6,
  restitution: 0.45, extDecay: 0.35,
  chargeMax: 0.5, chargeAuto: 2.5, /* #132：ため切っても勝手に出ない（離すまで待つ。2.5秒で自動で出る安全弁だけ残す） */ chargeMove: 0, /* #132：ため中はその場から動けない（向きだけ変えられる） */ turnBase: 240, turnS: 0.04,
  dashBase: 540, dashQ: 380, dashTime: 0.18, stunTime: 0.22, stunDecay: 0.45, cooldown: 0.6,
  reelPerDv: 0.0015, reelMax: 0.3, // #133：押されたあと操作できない時間を短く（0.5→0.3） // 強く押されたら少しの間、踏ん張れない（入力で加速しない）
  // かわす（#130）：短い横っ飛び。その間はぶつからない（突進をすり抜ける）。連発できない
  dodgeSpeed: 430, dodgeTime: 0.18, dodgeCd: 1.0, dodgeEnd: 0.3,
  // #133 かわした後の反撃：突進をすり抜けた直後の counterTime 秒は、ためなしで最大の突進が出る（少し強い）
  counterTime: 0.9, counterBoost: 1.15, evadeNear: 40,
  dt: 1 / 120, mealTime: 5, revealTime: 1, meals: 3, winsToSet: 3, contactMemory: 2.5,
};

// ---- 乱数（mulberry32。状態は数1つ） ----
export function rngNext(r) {
  r.s = (r.s + 0x6D2B79F5) | 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const makeRng = (seed) => ({ s: (seed >>> 0) ^ 0x9E3779B9 });
const hashSeed = (...xs) => xs.reduce((h, x) => Math.imul(h ^ (x | 0), 2654435761) >>> 0, 2166136261);

// ---- 菓子・人・カード ----
// 菓子12種（品名ごとの能力はない。量 +1〜+6 は盛りの大きさと数字で見せる）
export const SWEETS = [
  { id: 'shortcake', name: '苺ショート' }, { id: 'chococake', name: 'チョコケーキ' }, { id: 'matcharoll', name: '抹茶ロール' },
  { id: 'fruittart', name: 'フルーツタルト' }, { id: 'pudding', name: 'カスタードプリン' }, { id: 'milkpudding', name: 'ミルクプリン' },
  { id: 'parfait', name: '苺パフェ' }, { id: 'chocoparfait', name: 'チョコパフェ' }, { id: 'donut', name: 'リングドーナツ' },
  { id: 'chocodonut', name: 'チョコドーナツ' }, { id: 'choux', name: 'シュークリーム' }, { id: 'macaron', name: 'マカロン' },
];
export const sweetById = (id) => SWEETS.find((x) => x.id === id) || SWEETS[0];
// 第1大会（カード1〜3）は、量と菓子をいつも同じ組にする（+6 はいつもチョコケーキ。覚えやすく）。
// 第2大会から、毎回12種のうち6種が並び、どれが何皿分かは毎回変わる（数字と盛りで読む）。
export const BASIC_MENU = [null, 'donut', 'parfait', 'pudding', 'choux', 'shortcake', 'chococake'];

export const COLORS = [
  { id: 'blue', name: '青', hex: '#2f7de1', shape: 'circle' },
  { id: 'red', name: '赤', hex: '#e2453c', shape: 'triangle' },
  { id: 'yellow', name: '黄', hex: '#f2b705', shape: 'square' },
  { id: 'green', name: '緑', hex: '#33a852', shape: 'diamond' },
];

// CPU の性格（能力値は同じで、食事の好み b と相撲の攻め方だけ違う）
export const PERSONAS = {
  G: { id: 'G', name: 'ケーキ好き', bias: { 5: 0.8, 6: 0.8 }, sumo: 'charge', how: '大皿に寄る・正面へ大きくためる' },
  P: { id: 'P', name: 'プリン堅実', bias: { 3: 0.8, 4: 0.8 }, sumo: 'jab', how: '中くらいの皿・近づいて短く押す' },
  D: { id: 'D', name: 'ドーナツ職人', bias: { 1: 0.8, 2: 0.8 }, sumo: 'flank', how: '小さい皿・横へ回り込む' },
  L: { id: 'L', name: 'パフェ観察', bias: {}, sumo: 'watch', how: '混んだ皿を避ける・突進のあとを狙う' },
  C: { id: 'C', name: 'タルト中央', bias: {}, sumo: 'center', how: '皿の好みなし・土俵の中央を守る' },
  T: { id: 'T', name: 'シュー追い込み', bias: {}, sumo: 'chase', how: '前に被った皿を避ける・縁の相手を追う' },
};

export const TIERS = {
  // dodgeP：自分へ来る突進を「かわす」で避ける確率（入門は控えめ）
  // open：始まってから突進しない秒数（はっけよいの直後に押し出されて終わらないように。#130 の初見テスト）
  gentle: { name: 'はじめて', think: 0.40, delay: 0.35, lead: 0, beta: 0, dodge: false, dodgeP: 0, longCharge: true, edge: 6, rest: 1.3, minHold: 0.8, open: 2.2 },
  intro: { name: '入門', think: 0.22, delay: 0.22, lead: 0, beta: 0, dodge: false, dodgeP: 0.2, longCharge: true, edge: 20, rest: 0.3, open: 1.2 },
  standard: { name: '標準', think: 0.14, delay: 0.14, lead: 0.2, beta: 1.5, dodge: false, dodgeP: 0.4, longCharge: false, edge: 26, rest: 0.25, counter: true, contest: 0.6, bully: 6 },
  hard: { name: '上級', think: 0.09, delay: 0.09, lead: 0.3, beta: 2.5, dodge: true, dodgeP: 0.65, longCharge: false, edge: 36, rest: 0, counter: true, contest: 2.2, bully: 14 },
};

// 4大会×3カード。土俵と物理は全カード共通。違うのは CPU 3人の性格・強さと、帯の条件
export const CUPS = [
  { no: 1, name: 'カスタード場所', face: ['#fff1cf', '#f3d293'] },
  { no: 2, name: '抹茶場所', face: ['#eef6d8', '#c9dc95'] },
  { no: 3, name: '苺場所', face: ['#ffe6ea', '#f6b8c3'] },
  { no: 4, name: 'チョコ場所', face: ['#f6e2cf', '#d9b08a'] },
];
export const CARDS = [
  { no: 1, name: 'プリンの初土俵', cpus: ['G', 'P', 'D'], tier: 'gentle', lesson: 'ためを見て、かわす' },
  { no: 2, name: 'ケーキ争奪戦', cpus: ['G', 'G', 'P'], tier: 'intro', lesson: '大皿の取り合いを読む' },
  { no: 3, name: 'ドーナツ横丁', cpus: ['D', 'D', 'G'], tier: 'intro', lesson: '小兵を追い過ぎない' },
  { no: 4, name: 'パフェの観察席', cpus: ['L', 'G', 'P'], tier: 'standard', lesson: '前回の空いた皿を狙う' },
  { no: 5, name: 'タルト中央席', cpus: ['C', 'P', 'D'], tier: 'standard', lesson: '中央へ正面から入るか、横を取るか' },
  { no: 6, name: 'シューの追い込み', cpus: ['T', 'G', 'L'], tier: 'standard', lesson: '縁で大きくためない' },
  { no: 7, name: 'プリンとパフェ', cpus: ['P', 'L', 'C'], tier: 'standard', lesson: '中くらいの皿の被りも読む' },
  { no: 8, name: 'ケーキ三兄弟', cpus: ['G', 'G', 'G'], tier: 'standard', lesson: '被った次の回は全員が動く' },
  { no: 9, name: 'ドーナツ差し返し', cpus: ['D', 'L', 'T'], tier: 'standard', lesson: '小回りと隙の取り合い' },
  { no: 10, name: '中央の三すくみ', cpus: ['C', 'L', 'T'], tier: 'hard', lesson: '中央を取った人の背中側へ' },
  { no: 11, name: 'おかわり心理戦', cpus: ['L', 'L', 'G'], tier: 'hard', lesson: '混雑を避ける同士の被り' },
  { no: 12, name: '最後の大一番', cpus: ['C', 'D', 'T'], tier: 'hard', lesson: '押す・かわす・追い込むが混ざる' },
].map((c) => ({ ...c, cup: Math.ceil(c.no / 3) }));
export const cupOf = (card) => CUPS[(card?.cup || 1) - 1];

// 帯：カードごとに1本。そのカードのセットの中で条件を満たし、1勝以上すると獲得（能力の差はない）
export const BELTS = [
  { no: 1, name: 'プリン帯', cond: '3回の食事のうち2回を独り占めして勝つ' },
  { no: 2, name: '苺帯', cond: '+5か+6を独り占めして勝つ' },
  { no: 3, name: '輪ドーナツ帯', cond: '自分より大きい相手を押し出して勝つ' },
  { no: 4, name: 'パフェ帯', cond: '前の回に被った量を、次の回に独り占めして勝つ' },
  { no: 5, name: 'タルト帯', cond: '中央から押し出されたあと、中央へ戻って勝つ' },
  { no: 6, name: 'シュー帯', cond: '土俵際で相手の突進をよけ、その相手を場外へ' },
  { no: 7, name: 'ミルク帯', cond: '3回とも独り占めして勝つ' },
  { no: 8, name: 'チョコ帯', cond: '同じ試合で+5と+6を独り占めして勝つ' },
  { no: 9, name: '抹茶帯', cond: '突進のあとで止まっている相手を押し出す' },
  { no: 10, name: '果実帯', cond: '1試合で2人を押し出して勝つ' },
  { no: 11, name: 'マカロン帯', cond: '食べた量がいちばんでない試合で2勝' },
  { no: 12, name: '王冠帯', cond: 'いちばん大きい体で1勝、いちばんでない体で1勝' },
];
export const cardByNo = (no) => CARDS.find((c) => c.no === Number(no)) || null;

// ---- セット（3勝先取） ----
export function createSet(cardNo, seed) {
  const card = cardByNo(cardNo) || CARDS[0];
  return {
    card: card.no, seed: seed >>> 0, matchNo: 0, wins: [0, 0, 0, 0], draws: 0,
    history: [], // 公開された食事の記録（全試合）：{ amounts:[量or0]x4, picks:[量]x4, collided:[bool]x4 }
    plateRng: makeRng(hashSeed(seed, 11)),
    cpuRng: [null, makeRng(hashSeed(seed, 21)), makeRng(hashSeed(seed, 22)), makeRng(hashSeed(seed, 23))],
    sumoRng: makeRng(hashSeed(seed, 31)),
    menuRng: makeRng(hashSeed(seed, 41)),
    matches: [], winner: null,
  };
}

export const setOver = (set) => set.winner != null;

// 1試合を始める（食事から）
export function startMatch(set) {
  const m = {
    no: set.matchNo, phase: 'meal', round: 0, S: [0, 0, 0, 0],
    plates: null, menu: null, cpuPicks: null, rounds: [], sumo: null, result: null,
  };
  beginRound(set, m);
  return m;
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rngNext(rng) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// 皿6枚（位置ごとに量）を並べ、CPU はこの時点の公開情報だけで選んでおく
export function beginRound(set, m) {
  m.plates = shuffle([1, 2, 3, 4, 5, 6], set.plateRng);
  const card = cardByNo(set.card);
  m.menu = menuFor(card, set.menuRng);
  m.cpuPicks = [null, 1, 2, 3].map((i) => (i == null ? null : cpuMealChoice(card.cpus[i - 1], card.tier, i, set.history, set.cpuRng[i])));
}

// その回の菓子（量ごとの菓子 id。添字 1〜6）。第1大会は固定、第2大会からは12種から6種
export function menuFor(card, rng) {
  if ((card?.cup || 1) === 1) return BASIC_MENU.slice();
  return [null, ...shuffle(SWEETS.map((x) => x.id), rng).slice(0, 6)];
}

// CPU の食事の判断。入力は「性格・難しさ・自分の番号・公開履歴・自分の乱数」だけ（プレイヤーの未公開の選択は渡さない）。
// 戻り値は選んだ量（1〜6）。皿の位置は量から引く。
export function mealWeights(persona, tierId, self, history) {
  const p = PERSONAS[persona]; const tier = TIERS[tierId];
  const recent = history.slice(-3);
  let beta = tier.beta + (persona === 'L' ? 1 : 0);
  const last = recent[recent.length - 1];
  const w = [];
  for (let v = 1; v <= 6; v++) {
    let h = 0; let g = 0;
    if (recent.length) {
      let c = 0;
      for (const r of recent) for (let k = 0; k < 4; k++) if (k !== self && r.picks[k] === v) { c++; if (r.amounts[k] > 0) g++; }
      h = c / (3 * recent.length);
      g /= recent.length; // その量を、だれかが独り占めし続けている度合い（標準・上級は割り込みに行く）
    }
    let b = p.bias[v] || 0;
    if (persona === 'T' && last && last.collided[self] && last.picks[self] === v) b -= 1;
    w.push(Math.exp(b + 0.8 * Math.log(v) - beta * h + (tier.contest || 0) * g));
  }
  const sum = w.reduce((a, x) => a + x, 0);
  return w.map((x) => 0.8 * (x / sum) + 0.2 / 6);
}

export function cpuMealChoice(persona, tierId, self, history, rng) {
  const w = mealWeights(persona, tierId, self, history);
  let u = rngNext(rng);
  for (let v = 1; v <= 6; v++) { u -= w[v - 1]; if (u <= 0) return v; }
  return 6;
}

// 皆の選んだ量（null は未入力）から獲得量を出す。単独なら量、被りは全員0、未入力も0。
export function resolveMeal(picks) {
  return picks.map((v, i) => {
    if (v == null) return 0;
    return picks.some((w, j) => j !== i && w === v) ? 0 : v;
  });
}

// プレイヤー（0番）の選んだ量で、その回を確定する
export function commitRound(set, m, playerPick) {
  const picks = [playerPick ?? null, ...m.cpuPicks.slice(1)];
  const gains = resolveMeal(picks);
  const collided = picks.map((v, i) => v != null && gains[i] === 0);
  for (let i = 0; i < 4; i++) m.S[i] += gains[i];
  const rec = { picks, amounts: gains, collided, plates: m.plates.slice(), menu: m.menu.slice() };
  m.rounds.push(rec);
  set.history.push({ picks: picks.map((v) => v ?? 0), amounts: gains, collided });
  m.round++;
  if (m.round >= TUNE.meals) { m.phase = 'sumo'; m.sumo = createSumo(set, m); }
  else beginRound(set, m);
  return rec;
}

// ---- 相撲 ----
export const bodyStats = (S) => {
  const m = 1 + TUNE.massPerS * S;
  return { m, r: TUNE.baseR * m ** TUNE.rExp, vmax: TUNE.vmax / (1 + TUNE.vmaxS * S), tau: TUNE.tau0 + TUNE.tauS * S, turn: (TUNE.turnBase / (1 + TUNE.turnS * S)) * Math.PI / 180 };
};

export const ringRadius = (t) => {
  if (t <= TUNE.shrinkStart) return TUNE.ringR;
  const k = Math.min(1, (t - TUNE.shrinkStart) / (TUNE.shrinkEnd - TUNE.shrinkStart));
  return TUNE.ringR + (TUNE.ringMin - TUNE.ringR) * k;
};

export function createSumo(set, m) {
  const rot = (set.matchNo % 4) * Math.PI / 2;
  const card = cardByNo(set.card);
  const bodies = [0, 1, 2, 3].map((i) => {
    const a = rot + Math.PI / 2 + i * Math.PI / 2; // 0番（自分）は最初の試合で下側
    const st = bodyStats(m.S[i]);
    const x = Math.cos(a) * TUNE.startDist; const y = Math.sin(a) * TUNE.startDist;
    return {
      id: i, S: m.S[i], ...st, x, y, cvx: 0, cvy: 0, evx: 0, evy: 0, ang: Math.atan2(-y, -x),
      charging: false, chargeT: 0, dashT: 0, dashQ: 0, stunT: 0, cdT: 0, lastDashEnd: -9,
      dodgeT: 0, dodgeCd: 0, evaded: false, lastDodgeEnd: -9, counterT: 0,
      reelT: 0, alive: true, outT: null, cause: null, by: -1, hitBy: -1, hitT: -9, squash: 0,
      persona: i === 0 ? null : card.cpus[i - 1],
    };
  });
  return {
    t: 0, R: TUNE.ringR, bodies, over: false, winner: null, draw: false,
    events: [], trail: [], brains: [null, 1, 2, 3].map((i) => (i == null ? null : { next: 0, cmd: { mx: 0, my: 0, hold: false }, hold: 0, target: -1, side: 1 })),
    rng: makeRng(hashSeed(set.seed, 97, set.matchNo)), tier: card.tier, finalSnap: null, lastOut: null,
    // 帯の条件のための記録（自分＝0番だけ）
    feat: { inCenter: false, ejected: false, center: false, edgeWatch: [], edgeWin: [], edge: false, stunTouch: {}, stunKill: false, touch0: {} },
  };
}

const alive = (s) => s.bodies.filter((b) => b.alive);

// 1ステップ進める。inputs[i] = { mx, my, hold, dodge }（dodge は押した瞬間だけ true）（0番だけ使う。CPU は中で決める。人を増やすときは inputs を使う）
export function stepSumo(s, inputs = []) {
  if (s.over) return;
  const dt = TUNE.dt;
  const ev = s.events;
  recordTrail(s);
  for (const b of s.bodies) {
    if (!b.alive) continue;
    const inp = b.id === 0 || (inputs[b.id] && !b.persona) ? (inputs[b.id] || { mx: 0, my: 0, hold: false }) : cpuSumo(s, b);
    controlBody(s, b, inp, dt, ev);
  }
  // 位置（速いときは細かく割って、すり抜けを防ぐ）
  let vmax = 0;
  for (const b of s.bodies) if (b.alive) vmax = Math.max(vmax, Math.hypot(b.cvx + b.evx, b.cvy + b.evy));
  const sub = Math.max(1, Math.ceil((vmax * dt) / (TUNE.baseR * 0.4)));
  for (let k = 0; k < sub; k++) {
    for (const b of s.bodies) if (b.alive) { b.x += (b.cvx + b.evx) * dt / sub; b.y += (b.cvy + b.evy) * dt / sub; }
    collide(s, ev);
  }
  nearMiss(s, ev);
  trackFeats(s);
  s.t += dt;
  s.R = ringRadius(s.t);
  // 場外（全身が外へ出たら脱落）
  const outs = [];
  for (const b of s.bodies) {
    if (!b.alive) continue;
    if (Math.hypot(b.x, b.y) > s.R + b.r) outs.push(b);
  }
  if (outs.length) {
    const snap = s.bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, r: b.r, ang: b.ang, alive: b.alive, S: b.S }));
    for (const b of outs) {
      b.alive = false; b.outT = s.t;
      if (b.hitBy >= 0 && s.t - b.hitT <= TUNE.contactMemory) { b.cause = 'pushed'; b.by = b.hitBy; }
      else if (b.dodgeT > 0 || s.t - b.lastDodgeEnd <= 0.6) b.cause = 'dodge';
      else if (s.t - b.lastDashEnd <= 1 || b.dashT > 0) b.cause = 'dash';
      else if (s.t > TUNE.shrinkStart) b.cause = 'shrink';
      else b.cause = 'walk';
      if (b.cause === 'pushed' && b.by === 0 && s.feat.stunTouch[b.id] != null && s.t - s.feat.stunTouch[b.id] <= 2) s.feat.stunKill = true;
      if (s.feat.edgeWin.some((w) => w.id === b.id && s.t <= w.until)) s.feat.edge = true;
      ev.push({ type: 'out', id: b.id, cause: b.cause, by: b.by, x: b.x, y: b.y });
    }
    s.lastOut = { t: s.t, ids: outs.map((b) => b.id), snap };
  }
  const left = alive(s);
  if (left.length <= 1) {
    s.over = true;
    if (left.length === 1) s.winner = left[0].id; else s.draw = true;
    s.finalSnap = s.lastOut?.snap || null;
  } else if (s.t >= TUNE.shrinkEnd) {
    s.over = true; s.draw = true; s.finalSnap = s.bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, r: b.r, ang: b.ang, alive: b.alive, S: b.S }));
  }
}

function controlBody(s, b, inp, dt, ev) {
  const len = Math.hypot(inp.mx || 0, inp.my || 0);
  const dx = len > 0.15 ? inp.mx / Math.max(1, len) : 0;
  const dy = len > 0.15 ? inp.my / Math.max(1, len) : 0;
  const mag = Math.min(1, len);
  b.squash = Math.max(0, b.squash - dt);
  b.dodgeCd = Math.max(0, b.dodgeCd - dt);
  b.counterT = Math.max(0, b.counterT - dt);
  // かわす：押した瞬間に、入力の向き（なければ向きの横・土俵の中央寄り）へ短く跳ぶ
  if (inp.dodge && b.dodgeT <= 0 && b.dodgeCd <= 0 && b.dashT <= 0 && b.stunT <= 0) {
    let ux = dx; let uy = dy;
    if (!(Math.abs(ux) + Math.abs(uy))) {
      const sx = -Math.sin(b.ang); const sy = Math.cos(b.ang);
      const sg = sx * -b.x + sy * -b.y >= 0 ? 1 : -1; ux = sx * sg; uy = sy * sg;
    }
    const sp = TUNE.dodgeSpeed / Math.sqrt(Math.sqrt(b.m));
    b.charging = false; b.chargeT = 0; b.reelT = 0;
    b.dodgeT = TUNE.dodgeTime; b.dodgeCd = TUNE.dodgeCd; b.evaded = false;
    b.cvx = ux * sp; b.cvy = uy * sp; b.evx *= 0.3; b.evy *= 0.3;
    ev.push({ type: 'dodge', id: b.id });
  }
  if (b.dodgeT > 0) {
    b.dodgeT -= dt;
    if (b.dodgeT <= 0) { b.dodgeT = 0; b.cvx *= TUNE.dodgeEnd; b.cvy *= TUNE.dodgeEnd; b.lastDodgeEnd = s.t; }
  } else if (b.dashT > 0) {
    b.dashT -= dt;
    if (b.dashT <= 0) { b.dashT = 0; b.stunT = TUNE.stunTime; b.cdT = TUNE.cooldown; b.lastDashEnd = s.t; }
  } else if (b.stunT > 0 || b.reelT > 0) {
    b.stunT = Math.max(0, b.stunT - dt); b.reelT = Math.max(0, b.reelT - dt);
    const k = Math.exp(-dt / TUNE.stunDecay); b.cvx *= k; b.cvy *= k; // 慣性で滑る（入力では加速しない）
  } else {
    if (b.cdT > 0) b.cdT = Math.max(0, b.cdT - dt);
    // 向き
    if (mag > 0) {
      const want = Math.atan2(dy, dx);
      if (b.charging) {
        let d = want - b.ang; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        const lim = b.turn * dt; b.ang += Math.max(-lim, Math.min(lim, d));
      } else b.ang = want;
    }
    // ため・突進（かわした直後の反撃は、ためなしで最大の突進）
    if (inp.hold && !b.charging && b.cdT <= 0 && b.counterT > 0) {
      b.counterT = 0; b.chargeT = TUNE.chargeMax; fireDash(s, b, ev, TUNE.counterBoost);
    } else if (inp.hold && !b.charging && b.cdT <= 0) { b.charging = true; b.chargeT = 0; ev.push({ type: 'charge', id: b.id }); }
    if (b.charging) {
      b.chargeT += dt;
      if (!inp.hold || b.chargeT >= TUNE.chargeMax + TUNE.chargeAuto) fireDash(s, b, ev);
    }
    if (b.dashT <= 0) {
      const sp = b.vmax * mag * (b.charging ? TUNE.chargeMove : 1);
      const tx = dx * sp; const ty = dy * sp;
      const k = 1 - Math.exp(-dt / (b.tau * (mag > 0 && !b.charging ? 1 : TUNE.brakeK)));
      b.cvx += (tx - b.cvx) * k; b.cvy += (ty - b.cvy) * k;
    }
  }
  const e = Math.exp(-dt / TUNE.extDecay); b.evx *= e; b.evy *= e;
}

function fireDash(s, b, ev, boost = 1) {
  const q = Math.min(1, b.chargeT / TUNE.chargeMax);
  b.charging = false; b.chargeT = 0; b.dashQ = q;
  const sp = boost * (TUNE.dashBase + TUNE.dashQ * q) / Math.sqrt(b.m);
  b.cvx = Math.cos(b.ang) * sp; b.cvy = Math.sin(b.ang) * sp;
  b.dashT = TUNE.dashTime; b.squash = 0.08;
  // 土俵際（中心から R−2r より外）にいる自分へ向けた突進なら、よけたかを見張る
  const me = s.bodies[0];
  if (b.id !== 0 && me.alive && Math.hypot(me.x, me.y) > s.R - 2 * me.r && Math.hypot(me.x - b.x, me.y - b.y) < 320
    && Math.abs(angDiff(Math.atan2(me.y - b.y, me.x - b.x), b.ang)) < 0.6) {
    s.feat.edgeWatch = s.feat.edgeWatch.filter((w) => w.id !== b.id); s.feat.edgeWatch.push({ id: b.id, t0: s.t });
  }
  ev.push({ type: 'dash', id: b.id, q, counter: boost > 1 });
}

// かわしている間に、相手の突進がすぐそば（evadeNear 以内）を通ったら、すり抜けと同じく「かわした」にする（#133：早めに押しても反撃につながるように）
function nearMiss(s, ev) {
  for (const dg of s.bodies) {
    if (!dg.alive || dg.dodgeT <= 0 || dg.evaded) continue;
    for (const o of s.bodies) {
      if (o === dg || !o.alive || o.dashT <= 0) continue;
      const gap = Math.hypot(o.x - dg.x, o.y - dg.y) - o.r - dg.r;
      if (gap < TUNE.evadeNear) { dg.evaded = true; dg.counterT = TUNE.counterTime; ev.push({ type: 'evade', id: dg.id, from: o.id, x: dg.x, y: dg.y }); break; }
    }
  }
}

// 帯の条件の記録：中央（R/3 の内側）から押し出されて戻る／土俵際で突進をよけて、その相手を場外へ
function trackFeats(s) {
  const f = s.feat; const me = s.bodies[0];
  if (!me.alive) return;
  const d = Math.hypot(me.x, me.y);
  const inside = d < Math.min(s.R, TUNE.ringR) / 3 && s.t < TUNE.shrinkStart; // 中央＝土俵の半径の1/3の内側（縮む前だけ数える）
  // 中央から当たられて出て、土俵の半分より外まで追い出されたら「追い出された」。そこから中央へ戻れば達成
  if (f.inCenter && !inside && me.hitBy >= 0 && s.t - me.hitT < 0.4) f.pending = true;
  if (f.pending && d > TUNE.ringR * 0.5) { f.ejected = true; f.pending = false; }
  if (!f.inCenter && inside) { if (f.ejected) f.center = true; f.pending = false; }
  f.inCenter = inside;
  f.edgeWatch = f.edgeWatch.filter((w) => {
    if ((f.touch0[w.id] ?? -9) >= w.t0) return false; // 当たってしまった
    if (s.t - w.t0 >= 0.8) { f.edgeWin.push({ id: w.id, until: s.t + 2 }); return false; }
    return true;
  });
}

function collide(s, ev) {
  const bs = s.bodies;
  for (let i = 0; i < 4; i++) {
    const a = bs[i]; if (!a.alive) continue;
    for (let j = i + 1; j < 4; j++) {
      const c = bs[j]; if (!c.alive) continue;
      const dx = c.x - a.x; const dy = c.y - a.y;
      const d = Math.hypot(dx, dy) || 0.0001; const over = a.r + c.r - d;
      if (over <= 0) continue;
      // かわしている間はぶつからない（突進をすり抜ける）
      if (a.dodgeT > 0 || c.dodgeT > 0) {
        for (const [dg, other] of [[a, c], [c, a]]) {
          if (dg.dodgeT > 0 && other.dashT > 0 && !dg.evaded) { dg.evaded = true; dg.counterT = TUNE.counterTime; ev.push({ type: 'evade', id: dg.id, from: other.id, x: dg.x, y: dg.y }); }
        }
        continue;
      }
      const nx = dx / d; const ny = dy / d;
      const ia = 1 / a.m; const ic = 1 / c.m;
      // 位置の補正（重い方が動かない）
      a.x -= nx * over * ia / (ia + ic); a.y -= ny * over * ia / (ia + ic);
      c.x += nx * over * ic / (ia + ic); c.y += ny * over * ic / (ia + ic);
      const vn = ((c.cvx + c.evx) - (a.cvx + a.evx)) * nx + ((c.cvy + c.evy) - (a.cvy + a.evy)) * ny;
      if (vn < 0) {
        const J = (-(1 + TUNE.restitution) * vn) / (ia + ic);
        a.evx -= J * ia * nx; a.evy -= J * ia * ny;
        c.evx += J * ic * nx; c.evy += J * ic * ny;
        a.reelT = Math.max(a.reelT, Math.min(TUNE.reelMax, J * ia * TUNE.reelPerDv));
        c.reelT = Math.max(c.reelT, Math.min(TUNE.reelMax, J * ic * TUNE.reelPerDv));
        if (J > 40) ev.push({ type: 'hit', a: a.id, b: c.id, J, x: a.x + nx * a.r, y: a.y + ny * a.r });
      }
      a.hitBy = c.id; a.hitT = s.t; c.hitBy = a.id; c.hitT = s.t;
      if (a.id === 0 || c.id === 0) {
        const o = a.id === 0 ? c : a; s.feat.touch0[o.id] = s.t;
        if (o.stunT > 0 || (o.dashT <= 0 && s.t - o.lastDashEnd < 0.5)) s.feat.stunTouch[o.id] = s.t; // 突進のあとの止まっている間に触った
      }
    }
  }
}

// ---- CPU の相撲 ----
// 少し前（反応の遅れ）の位置しか見ない。未来の入力は見ない。
function recordTrail(s) {
  s.trail.push({ t: s.t, b: s.bodies.map((b) => ({ x: b.x, y: b.y, vx: b.cvx + b.evx, vy: b.cvy + b.evy, alive: b.alive, charging: b.charging, ang: b.ang, stun: b.stunT > 0 || b.dashT > 0, dashing: b.dashT > 0 })) });
  if (s.trail.length > 80) s.trail.shift();
}

function lookBack(s, delay) {
  for (let i = s.trail.length - 1; i >= 0; i--) if (s.trail[i].t <= s.t - delay) return s.trail[i];
  return s.trail[0];
}

function cpuSumo(s, b) {
  const br = s.brains[b.id];
  const tier = TIERS[s.tier];
  if (s.t >= br.next) {
    br.next = s.t + tier.think;
    br.cmd = cpuThink(s, b, br, tier);
    if (br.cmd.hold && tier.minHold && br.holdFor > 0) br.holdFor = Math.max(br.holdFor, tier.minHold * HK());
  }
  // ためている間：決めた長さまで押し続ける
  const cmd = { ...br.cmd };
  br.cmd.dodge = false; // かわすは押した瞬間の1回だけ
  if (br.holdFor > 0) {
    cmd.hold = !(b.charging && b.chargeT >= br.holdFor);
    if (!b.charging && b.dashT > 0) { br.holdFor = 0; br.cmd.hold = false; cmd.hold = false; }
  }
  return cmd;
}

// CPU のためる長さは、ための時間（chargeMax）に合わせて伸び縮みさせる（元は 0.7 秒で調整した値）
const HK = () => TUNE.chargeMax / 0.7;

export function cpuThink(s, b, br, tier) {
  const view = lookBack(s, tier.delay);
  const me = { x: b.x, y: b.y }; // 自分の位置は今のものが分かる
  const R = s.R;
  const others = view.b.map((o, i) => ({ ...o, id: i })).filter((o) => o.id !== b.id && o.alive && s.bodies[o.id].alive);
  if (!others.length) return { mx: 0, my: 0, hold: false };
  const dist0 = Math.hypot(me.x, me.y);
  const toC = { x: -me.x / (dist0 || 1), y: -me.y / (dist0 || 1) };
  // 縁が近い：中へ戻る
  if (dist0 > R - b.r - (tier.edge ?? 26)) { br.holdFor = 0; return { mx: toC.x, my: toC.y, hold: false }; }
  // 狙う相手：いちばん近い相手（標準以上は先読み。上級ほど、自分より大きい相手を優先して狙い直す）
  let tgt = null; let best = 1e9;
  for (const o of others) {
    const px = o.x + o.vx * tier.lead; const py = o.y + o.vy * tier.lead;
    const d = Math.hypot(px - me.x, py - me.y) - (tier.bully || 0) * (s.bodies[o.id].S - b.S);
    if (d < best) { best = d; tgt = { ...o, px, py }; }
  }
  br.target = tgt.id;
  // 自分へ向かってくる突進を、かわす（難しさごとの確率。1回の突進につき1度だけ決める）
  if (tier.dodgeP > 0 && b.dodgeCd <= 0) {
    for (const o of others) {
      if (!o.dashing) continue;
      const ax = me.x - o.x; const ay = me.y - o.y; const d = Math.hypot(ax, ay) || 1;
      const da = Math.abs(angDiff(Math.atan2(ay, ax), o.ang));
      if (d < 150 + b.r && da < 0.5) {
        const key = `${o.id}@${Math.round(s.bodies[o.id].lastDashEnd * 100)}`;
        if (br.dodgeKey === key) break;
        br.dodgeKey = key;
        if (rngNext(s.rng) < tier.dodgeP) {
          const sx = -ay / d; const sy = ax / d; const sg = sx * toC.x + sy * toC.y >= 0 ? 1 : -1;
          br.holdFor = 0;
          return { mx: sx * sg, my: sy * sg, hold: false, dodge: true };
        }
      }
    }
  }
  // 標準・上級：かわした直後の金色の間に反撃する（いちばん近い相手、止まっている相手を優先）
  if (tier.counter && b.counterT > 0 && b.dodgeT <= 0) {
    let ct = null; let cd = 1e9;
    for (const o of others) { const dd = Math.hypot(o.x - me.x, o.y - me.y) - (o.stun ? 80 : 0); if (dd < cd) { cd = dd; ct = o; } }
    if (ct) { const ax = ct.x - me.x; const ay = ct.y - me.y; const ad = Math.hypot(ax, ay) || 1; br.aimId = ct.id; br.holdFor = 0; return { mx: ax / ad, my: ay / ad, hold: true }; }
  }
  // 上級：自分へためている相手から横へ逃げる
  if (tier.dodge) {
    for (const o of others) {
      if (!o.charging) continue;
      const ax = me.x - o.x; const ay = me.y - o.y; const d = Math.hypot(ax, ay);
      const da = Math.abs(angDiff(Math.atan2(ay, ax), o.ang));
      if (d < 260 && da < 0.45) { const sx = -ay / d; const sy = ax / d; const sgn = (sx * toC.x + sy * toC.y) >= 0 ? 1 : -1; return { mx: sx * sgn, my: sy * sgn, hold: false }; }
    }
  }
  const p = PERSONAS[b.persona];
  const vx = tgt.px - me.x; const vy = tgt.py - me.y; const d = Math.hypot(vx, vy) || 1;
  const ux = vx / d; const uy = vy / d;
  const facing = Math.abs(angDiff(Math.atan2(vy, vx), b.ang)) < 0.5;
  if (b.charging) {
    const at = others.find((o) => o.id === br.aimId);
    if (at) { const ax = at.x + at.vx * tier.lead - me.x; const ay = at.y + at.vy * tier.lead - me.y; const ad = Math.hypot(ax, ay) || 1; return { mx: ax / ad, my: ay / ad, hold: true }; }
    return { mx: ux, my: uy, hold: true };
  }
  br.aimId = tgt.id;
  // 始まってすぐは、ゆっくり間合いを詰めるだけ
  if (s.t < (tier.open ?? 0)) return { mx: ux * 0.4, my: uy * 0.4, hold: false };
  // 突進のあとは少し様子を見る（入門ほど長い。攻めの合間がプレイヤーの反撃の機会になる）
  if (s.t - b.lastDashEnd < (tier.rest ?? 0)) return { mx: toC.x * 0.5, my: toC.y * 0.5, hold: false };
  if (b.cdT > 0 || b.stunT > 0 || b.dashT > 0) return { mx: ux * 0.5 + toC.x * 0.5, my: uy * 0.5 + toC.y * 0.5, hold: false };
  const rr = rngNext(s.rng);
  if (p.sumo === 'charge') {
    // 正面へ大きくためる
    if (d < 230 && facing) { br.holdFor = HK() * (tier.longCharge ? 0.6 + rr * 0.35 : 0.35 + rr * 0.3); return { mx: ux, my: uy, hold: true }; }
    return { mx: ux, my: uy, hold: false };
  }
  if (p.sumo === 'jab') {
    if (d < b.r + 26 + 70 && facing) { br.holdFor = HK() * (tier.longCharge ? 0.25 + rr * 0.15 : 0.08 + rr * 0.12); return { mx: ux, my: uy, hold: true }; }
    return { mx: ux, my: uy, hold: false };
  }
  const aim = (o) => { const ax = o.px - me.x; const ay = o.py - me.y; const ad = Math.hypot(ax, ay) || 1; return { ux: ax / ad, uy: ay / ad, d: ad, facing: Math.abs(angDiff(Math.atan2(ay, ax), b.ang)) < 0.5, r: s.bodies[o.id].r }; };
  const withP = (o) => ({ ...o, px: o.x + o.vx * tier.lead, py: o.y + o.vy * tier.lead });
  if (p.sumo === 'watch') {
    // 観察：突進のあとで止まっている相手がいれば、そこへ短く押しに行く。いなければ間合いを取って回る
    let st = null; let sd = 1e9;
    for (const o of others) if (o.stun) { const dd = Math.hypot(o.x - me.x, o.y - me.y); if (dd < sd) { sd = dd; st = withP(o); } }
    if (st && sd < 260) {
      const a = aim(st);
      if (a.d < b.r + a.r + 80 && a.facing) { br.aimId = st.id; br.holdFor = HK() * (0.15 + rr * 0.2); return { mx: a.ux, my: a.uy, hold: true }; }
      return { mx: a.ux, my: a.uy, hold: false };
    }
    const a0 = aim(tgt);
    if (a0.d < b.r + a0.r + 60 && a0.facing) { br.holdFor = HK() * (0.15 + rr * 0.15); return { mx: a0.ux, my: a0.uy, hold: true }; }
    if (d < 150) return { mx: -ux * 0.6 + toC.x * 0.5, my: -uy * 0.6 + toC.y * 0.5, hold: false };
    const side = br.side || 1; if (rr < 0.03) br.side = -side;
    return { mx: -uy * side * 0.7 + toC.x * 0.3, my: ux * side * 0.7 + toC.y * 0.3, hold: false };
  }
  if (p.sumo === 'center') {
    // 中央を守る：中央へ戻り、近づいた相手に中くらいのためで当てる
    const a = aim(tgt);
    if (a.d < b.r + a.r + 90 && a.facing) { br.holdFor = HK() * (0.3 + rr * 0.25); return { mx: a.ux, my: a.uy, hold: true }; }
    if (a.d < b.r + a.r + 140) return { mx: a.ux, my: a.uy, hold: false };
    if (dist0 > 30) return { mx: toC.x, my: toC.y, hold: false };
    return { mx: a.ux * 0.2, my: a.uy * 0.2, hold: false };
  }
  if (p.sumo === 'chase') {
    // 追い込み：いちばん縁に近い相手へ、中央側から回り込んで外向きに押す
    let far = null; let fd = -1;
    for (const o of others) { const od = Math.hypot(o.x, o.y); if (od > fd) { fd = od; far = withP(o); } }
    const a = aim(far); const ox = far.px / (fd || 1); const oy = far.py / (fd || 1);
    const align = a.ux * ox + a.uy * oy;
    if (align > 0.5 && a.d < 170 && a.facing) { br.aimId = far.id; br.holdFor = HK() * (0.3 + rr * 0.3); return { mx: a.ux, my: a.uy, hold: true }; }
    const gx = far.px - ox * (b.r + a.r + 40) - me.x; const gy = far.py - oy * (b.r + a.r + 40) - me.y; const gd = Math.hypot(gx, gy) || 1;
    if (gd < 30) return { mx: a.ux, my: a.uy, hold: false };
    return { mx: gx / gd, my: gy / gd, hold: false };
  }
  // flank：相手の横へ回ってから中くらいにためる
  const side = br.side || 1;
  const fx = tgt.px - uy * 70 * side; const fy = tgt.py + ux * 70 * side;
  const gx = fx - me.x; const gy = fy - me.y; const gd = Math.hypot(gx, gy) || 1;
  if (rr < 0.05) br.side = -side;
  if (gd < 40 && d < 160) { br.holdFor = HK() * (tier.longCharge ? 0.45 + rr * 0.3 : 0.25 + rr * 0.2); return { mx: ux, my: uy, hold: true }; }
  return { mx: gx / gd, my: gy / gd, hold: false };
}

export function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

// 試合を最後まで（プレイヤーの入力関数つきで）進める。自動プレイ・テスト・「結果まで」に使う
export function runSumo(s, inputFn, maxSteps = 1e9) {
  let n = 0;
  while (!s.over && n < maxSteps) { stepSumo(s, [inputFn ? inputFn(s) : { mx: 0, my: 0, hold: false }]); n++; }
  return s;
}

// 相撲が終わったら結果を記録する
export function finishMatch(set, m) {
  const s = m.sumo;
  const res = {
    winner: s.draw ? null : s.winner, draw: s.draw, S: m.S.slice(),
    outs: s.bodies.map((b) => ({ id: b.id, cause: b.cause, by: b.by, outT: b.outT })),
    rounds: m.rounds, t: s.t, snap: s.finalSnap,
    feats: { center: s.feat.center, edge: s.feat.edge, stunKill: s.feat.stunKill },
  };
  res.myKills = res.outs.filter((o) => o.by === 0 && o.cause === 'pushed').map((o) => o.id);
  if (!s.draw) set.wins[s.winner]++; else set.draws++;
  m.result = res; m.phase = 'done';
  set.matches.push(res);
  set.matchNo++;
  const w = set.wins.findIndex((x) => x >= TUNE.winsToSet);
  if (w >= 0) set.winner = w;
  return res;
}

// ---- 帯（そのカードのセットの記録から判定する） ----
const solo = (r) => r.picks[0] != null && !r.collided[0];
const isMax = (S) => S[0] >= Math.max(S[1], S[2], S[3]);
export const BELT_CHECK = {
  1: (ms) => ms.some((r) => r.winner === 0 && r.rounds.filter(solo).length >= 2),
  2: (ms) => ms.some((r) => r.winner === 0 && r.rounds.some((x) => solo(x) && x.picks[0] >= 5)),
  3: (ms) => ms.some((r) => r.winner === 0 && r.myKills.some((id) => r.S[id] > r.S[0])),
  4: (ms) => {
    const seq = ms.flatMap((r) => r.rounds.map((x) => ({ x, won: r.winner === 0 })));
    return seq.some((e, i) => i > 0 && e.won && solo(e.x) && seq[i - 1].x.collided[0] && seq[i - 1].x.picks[0] === e.x.picks[0]);
  },
  5: (ms) => ms.some((r) => r.winner === 0 && r.feats?.center),
  6: (ms) => ms.some((r) => r.feats?.edge),
  7: (ms) => ms.some((r) => r.winner === 0 && r.rounds.length === 3 && r.rounds.every(solo)),
  8: (ms) => ms.some((r) => r.winner === 0 && [5, 6].every((v) => r.rounds.some((x) => solo(x) && x.picks[0] === v))),
  9: (ms) => ms.some((r) => r.feats?.stunKill),
  10: (ms) => ms.some((r) => r.winner === 0 && new Set(r.myKills).size >= 2),
  11: (ms) => ms.filter((r) => r.winner === 0 && !isMax(r.S)).length >= 2,
  12: (ms) => ms.some((r) => r.winner === 0 && isMax(r.S)) && ms.some((r) => r.winner === 0 && !isMax(r.S)),
};
// このセットで、カードの帯を取れたか（条件を満たし、かつ1勝以上）
export function beltEarned(set) {
  const ms = set.matches;
  if (!ms.some((r) => r.winner === 0)) return false;
  return !!BELT_CHECK[set.card]?.(ms);
}
// カードが開いているか（1は最初から。前のカードでセット優勝すると次が開く）
export const cardOpen = (no, cleared) => no === 1 || !!cleared?.[no - 1];

// ---- 共有文（実際の記録から作る） ----
export const SITE = 'https://game-arcade-bdt.pages.dev/games/sweets-sumo/';
export function shareUrl(cardNo, seed) { return `${SITE}?card=${cardNo}&seed=${seed >>> 0}&v=1&mode=solo`; }

export function mealMarks(rounds, who) {
  return rounds.map((r) => (r.picks[who] == null ? '－' : r.collided[who] ? `+${r.picks[who]}×` : `+${r.picks[who]}✓`)).join(' ');
}

export function shareText(set, res) {
  const card = cardByNo(set.card);
  const mine = res.S[0];
  const maxOther = Math.max(res.S[1], res.S[2], res.S[3]);
  const meals = mealMarks(res.rounds, 0);
  const minOther = Math.min(res.S[1], res.S[2], res.S[3]);
  let head;
  if (res.winner === 0 && mine < maxOther && mine <= minOther) head = `いちばん小さい体（+${mine}）で、+${maxOther}の相手もいる土俵を勝ち残った！`;
  else if (res.winner === 0 && mine < maxOther) head = `食事+${mine}対+${maxOther}、それでも${res.myKills.length ? '押し出して' : '最後まで残って'}勝った！`;
  else if (res.winner === 0) head = `食べ勝って体格+${mine}、${res.myKills.length ? 'そのまま押し切った' : '最後まで残った'}！`;
  else head = `食事+${mine}、${res.draw ? '引き分け' : '負け'}…次こそ。`;
  const setLine = set.winner === 0 ? `『${card.name}』を${set.wins[0]}勝で制覇。` : `『${card.name}』${set.wins[0]}勝目。`;
  return `${head}\nおやつ ${meals}\n${setLine}同じ皿とCPUで挑戦できます #スイーツ相撲`;
}
