// スイーツ相撲：よくばり大一番 — ルール（DOM を触らない）。
// 食事：6皿から全員同時に1皿。単独なら量を得る／被ったら全員0。3回で体格 S が決まる。
// 相撲：真上から見た真円の土俵で、移動＋ためて突進。最後の1人が勝ち。3勝でセット終了。
// 乱数はすべて seed から作り、状態に入れる（同じ入力なら同じ結果）。

// ---- 調整できる値（ここに集める） ----
export const TUNE = {
  ringR: 210, ringMin: 0, shrinkStart: 24, shrinkEnd: 50, startDist: 120, // #133：縮み始めを 30→24 秒、終わりを 60→50 秒に（試合が長引かないように）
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
  // #133 土俵際の踏ん張り：縁で外へ押されているとき、パッドを内側へ倒すと外向きの勢いを強く殺す。使える量（秒）に限りがあり、使わないと戻る
  braceEdge: 0.8, braceDecay: 0.12, braceMax: 0.35, braceRegen: 0.25, braceMinOut: 25,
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
// 量と菓子は固定の組（+6 はいつもチョコケーキ）。皿の位置は毎回入れ替わる。
export const SWEETS = [
  null,
  { id: 'donut', name: 'リングドーナツ' },
  { id: 'parfait', name: '苺パフェ' },
  { id: 'pudding', name: 'カスタードプリン' },
  { id: 'choux', name: 'シュークリーム' },
  { id: 'shortcake', name: '苺ショート' },
  { id: 'chococake', name: 'チョコケーキ' },
];

export const COLORS = [
  { id: 'blue', name: '青', hex: '#2f7de1', shape: 'circle' },
  { id: 'red', name: '赤', hex: '#e2453c', shape: 'triangle' },
  { id: 'yellow', name: '黄', hex: '#f2b705', shape: 'square' },
  { id: 'green', name: '緑', hex: '#33a852', shape: 'diamond' },
];

// CPU の性格。食事の好み（b：量ごとの上乗せ）と相撲の攻め方
export const PERSONAS = {
  G: { id: 'G', name: 'ケーキ好き', fav: 6, bias: { 5: 0.8, 6: 0.8 }, sumo: 'charge' },
  P: { id: 'P', name: 'プリン堅実', fav: 3, bias: { 3: 0.8, 4: 0.8 }, sumo: 'jab' },
  D: { id: 'D', name: 'ドーナツ職人', fav: 1, bias: { 1: 0.8, 2: 0.8 }, sumo: 'flank' },
};

export const TIERS = {
  // dodgeP：自分へ来る突進を「かわす」で避ける確率（入門は控えめ）
  // open：始まってから突進しない秒数（はっけよいの直後に押し出されて終わらないように。#130 の初見テスト）
  gentle: { name: 'はじめて', think: 0.40, delay: 0.35, lead: 0, beta: 0, dodge: false, dodgeP: 0, brace: false, longCharge: true, edge: 6, rest: 1.3, minHold: 0.8, open: 2.2 },
  intro: { name: '入門', think: 0.22, delay: 0.22, lead: 0, beta: 0, dodge: false, dodgeP: 0.2, brace: false, longCharge: true, edge: 20, rest: 0.3, open: 1.2 },
  standard: { name: '標準', think: 0.14, delay: 0.14, lead: 0.2, beta: 1.5, dodge: false, dodgeP: 0.4, brace: true, longCharge: false, edge: 26, rest: 0.25 },
  hard: { name: '上級', think: 0.09, delay: 0.09, lead: 0.3, beta: 2.5, dodge: true, dodgeP: 0.65, brace: true, longCharge: false, edge: 36, rest: 0 },
};

export const CARDS = [
  { no: 1, name: 'プリンの初土俵', cpus: ['G', 'P', 'D'], tier: 'gentle', lesson: 'ためを見て、かわす' },
  { no: 2, name: 'ケーキ争奪戦', cpus: ['G', 'G', 'P'], tier: 'intro', lesson: '大皿の取り合いを読む' },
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
    matches: [], winner: null,
  };
}

export const setOver = (set) => set.winner != null;

// 1試合を始める（食事から）
export function startMatch(set) {
  const m = {
    no: set.matchNo, phase: 'meal', round: 0, S: [0, 0, 0, 0],
    plates: null, cpuPicks: null, rounds: [], sumo: null, result: null,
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
  m.cpuPicks = [null, 1, 2, 3].map((i) => (i == null ? null : cpuMealChoice(card.cpus[i - 1], card.tier, i, set.history, set.cpuRng[i])));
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
    let h = 0;
    if (recent.length) {
      let c = 0;
      for (const r of recent) for (let k = 0; k < 4; k++) if (k !== self && r.picks[k] === v) c++;
      h = c / (3 * recent.length);
    }
    let b = p.bias[v] || 0;
    if (persona === 'T' && last && last.collided[self] && last.picks[self] === v) b -= 1;
    w.push(Math.exp(b + 0.8 * Math.log(v) - beta * h));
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
  const rec = { picks, amounts: gains, collided, plates: m.plates.slice() };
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
      dodgeT: 0, dodgeCd: 0, evaded: false, lastDodgeEnd: -9, counterT: 0, brace: TUNE.braceMax, bracing: false,
      reelT: 0, alive: true, outT: null, cause: null, by: -1, hitBy: -1, hitT: -9, squash: 0,
      persona: i === 0 ? null : card.cpus[i - 1],
    };
  });
  return {
    t: 0, R: TUNE.ringR, bodies, over: false, winner: null, draw: false,
    events: [], trail: [], brains: [null, 1, 2, 3].map((i) => (i == null ? null : { next: 0, cmd: { mx: 0, my: 0, hold: false }, hold: 0, target: -1, side: 1 })),
    rng: makeRng(hashSeed(set.seed, 97, set.matchNo)), tier: card.tier, finalSnap: null, lastOut: null,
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
  brace(s, b, dx, dy, mag, dt, ev);
}

// 土俵際の踏ん張り：縁の近くで外へ押されているとき、内側へ入力すると外向きの勢いを強く殺す（押されてよろけている間も効く）
function brace(s, b, dx, dy, mag, dt, ev) {
  const d = Math.hypot(b.x, b.y) || 1; const ox = b.x / d; const oy = b.y / d; // 外向き
  const outV = b.evx * ox + b.evy * oy + (b.dashT > 0 ? 0 : b.cvx * ox + b.cvy * oy);
  const nearEdge = d > s.R - b.r * TUNE.braceEdge;
  const inward = mag > 0.3 && -(dx * ox + dy * oy) > 0.5;
  const cpuOk = !b.persona || TIERS[s.tier].brace;
  const can = cpuOk && nearEdge && inward && b.dashT <= 0 && b.dodgeT <= 0 && b.brace > 0 && outV > TUNE.braceMinOut;
  if (can) {
    if (!b.bracing) ev.push({ type: 'brace', id: b.id, x: b.x, y: b.y });
    b.bracing = true; b.brace = Math.max(0, b.brace - dt);
    const k = Math.exp(-dt / TUNE.braceDecay);
    const eo = b.evx * ox + b.evy * oy; if (eo > 0) { b.evx -= eo * (1 - k) * ox; b.evy -= eo * (1 - k) * oy; }
    const co = b.cvx * ox + b.cvy * oy; if (co > 0) { b.cvx -= co * (1 - k) * ox; b.cvy -= co * (1 - k) * oy; }
  } else {
    b.bracing = false;
    if (!nearEdge || !inward) b.brace = Math.min(TUNE.braceMax, b.brace + TUNE.braceRegen * dt);
  }
}

function fireDash(s, b, ev, boost = 1) {
  const q = Math.min(1, b.chargeT / TUNE.chargeMax);
  b.charging = false; b.chargeT = 0; b.dashQ = q;
  const sp = boost * (TUNE.dashBase + TUNE.dashQ * q) / Math.sqrt(b.m);
  b.cvx = Math.cos(b.ang) * sp; b.cvy = Math.sin(b.ang) * sp;
  b.dashT = TUNE.dashTime; b.squash = 0.08;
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
  // 狙う相手：いちばん近い相手（標準以上は先読み）
  let tgt = null; let best = 1e9;
  for (const o of others) {
    const px = o.x + o.vx * tier.lead; const py = o.y + o.vy * tier.lead;
    const d = Math.hypot(px - me.x, py - me.y);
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
  if (b.charging) return { mx: ux, my: uy, hold: true };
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
  let head;
  if (res.winner === 0 && mine < maxOther) head = `食事+${mine}対+${maxOther}、それでも押し出して勝った！`;
  else if (res.winner === 0 && mine >= maxOther) head = `食べ勝って体格+${mine}、そのまま押し切った！`;
  else head = `食事+${mine}、${res.draw ? '引き分け' : '負け'}…次こそ。`;
  const setLine = set.winner === 0 ? `『${card.name}』を${set.wins[0]}勝で制覇。` : `『${card.name}』${set.wins[0]}勝目。`;
  return `${head}\nおやつ ${meals}\n${setLine}同じ皿とCPUで挑戦できます #スイーツ相撲`;
}
