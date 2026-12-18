// スイーツ相撲の自動プレイヤー（自由な形）。
// 1回の play = 1セット（誰かが3勝するまで）。勝ち = 自分（青・0番）がセットを取る。
// 食事の方策と相撲の方策を別々に入れ替え、どちらが勝ちに効いているかも分けて見る。
// 相撲は時間で進むアクションなので、標準の形（MCTS）ではなく、このゲーム用に書いた戦法で比べる。
import {
  CARDS, TUNE, PERSONAS, createSet, startMatch, commitRound, stepSumo, finishMatch, mealWeights,
  makeRng, rngNext, angDiff, cardByNo, beltEarned,
} from '../../site/games/sweets-sumo/logic.js';

export const stages = CARDS.map((c) => ({ id: c.no, name: `${c.no} ${c.name}` }));

// ---- 食事の方策 ----
const meal = {
  big: () => 6,
  random: (ctx) => 1 + Math.floor(rngNext(ctx.rng) * 6),
  // 公開されている性格と履歴から、CPU が各量を選ぶ確率を見積もり、期待値の高い量を取る
  read: (ctx, noisy) => {
    const card = cardByNo(ctx.set.card);
    const ev = [];
    for (let v = 1; v <= 6; v++) {
      let free = 1;
      for (let i = 1; i <= 3; i++) free *= 1 - mealWeights(card.cpus[i - 1], card.tier, i, ctx.set.history)[v - 1];
      ev.push(v * free);
    }
    if (noisy) { // 初心者：だいたい良い所を取るが、迷う
      const w = ev.map((x) => Math.exp(x * 1.6)); const sum = w.reduce((a, x) => a + x, 0);
      let u = rngNext(ctx.rng) * sum; for (let v = 1; v <= 6; v++) { u -= w[v - 1]; if (u <= 0) return v; }
      return 6;
    }
    return 1 + ev.indexOf(Math.max(...ev));
  },
};

// ---- 相撲の方策（0番の入力を返す。反応の遅れ・考える間隔つき） ----
function makeSumoBrain(kind, { think = 0.1, delay = 0.1, sloppy = false } = {}) {
  const st = { sloppy, next: 0, cmd: { mx: 0, my: 0, hold: false }, holdFor: 0, hist: [] };
  return (s, rng) => {
    st.hist.push({ t: s.t, b: s.bodies.map((b) => ({ x: b.x, y: b.y, alive: b.alive, charging: b.charging, ang: b.ang, stun: b.stunT > 0 || b.dashT > 0, dashing: b.dashT > 0, vx: b.cvx + b.evx, vy: b.cvy + b.evy })) });
    if (st.hist.length > 80) st.hist.shift();
    const me = s.bodies[0];
    if (s.t >= st.next) {
      st.next = s.t + think;
      let view = st.hist[0]; for (let i = st.hist.length - 1; i >= 0; i--) if (st.hist[i].t <= s.t - delay) { view = st.hist[i]; break; }
      st.cmd = SUMO[kind](s, me, view, st, rng);
    }
    const c = { ...st.cmd };
    st.cmd.dodge = false; // かわすは押した瞬間の1回だけ
    if (st.holdFor > 0) { c.hold = !(me.charging && me.chargeT >= st.holdFor); if (!me.charging && me.dashT > 0) { st.holdFor = 0; st.cmd.hold = false; c.hold = false; } }
    return c;
  };
}

const others = (s, view) => view.b.map((o, id) => ({ ...o, id })).filter((o) => o.id !== 0 && o.alive && s.bodies[o.id].alive);
const nearest = (me, os) => os.reduce((a, o) => (!a || Math.hypot(o.x - me.x, o.y - me.y) < Math.hypot(a.x - me.x, a.y - me.y) ? o : a), null);

const SUMO = {
  // いちばん近い相手へ向いて、いつも最大までためて直進
  straight(s, me, view, st) {
    const t = nearest(me, others(s, view)); if (!t) return { mx: 0, my: 0, hold: false };
    const d = Math.hypot(t.x - me.x, t.y - me.y) || 1; const ux = (t.x - me.x) / d; const uy = (t.y - me.y) / d;
    if (me.charging) return { mx: ux, my: uy, hold: true };
    st.holdFor = 2; return { mx: ux, my: uy, hold: me.cdT <= 0 && me.dashT <= 0 && me.stunT <= 0 };
  },
  // 中央で待ち、近づいた相手に短く当てる
  center(s, me, view, st) {
    const d0 = Math.hypot(me.x, me.y);
    const t = nearest(me, others(s, view));
    if (t) {
      const d = Math.hypot(t.x - me.x, t.y - me.y) || 1;
      if (d < me.r * 2 + 40) { const ux = (t.x - me.x) / d; const uy = (t.y - me.y) / d; if (me.charging) return { mx: ux, my: uy, hold: true }; st.holdFor = 0.1; return { mx: ux, my: uy, hold: me.cdT <= 0 }; }
    }
    return d0 > 12 ? { mx: -me.x / d0, my: -me.y / d0, hold: false } : { mx: 0, my: 0, hold: false };
  },
  random(s, me, view, st, rng) {
    const a = rngNext(rng) * Math.PI * 2; const h = rngNext(rng) < 0.3;
    if (h) st.holdFor = rngNext(rng) * 0.9;
    return { mx: Math.cos(a), my: Math.sin(a), hold: h };
  },
  // 核：相手のためを見て横へ逃げ、空振り・硬直を横から押す。中央側から外へ押す角度を取る。縁では止まる
  smart(s, me, view, st, rng) {
    const R = s.R; const d0 = Math.hypot(me.x, me.y) || 1; const toC = { x: -me.x / d0, y: -me.y / d0 };
    const os = others(s, view); if (!os.length) return { mx: toC.x, my: toC.y, hold: false };
    if (me.charging) {
      const t = os.find((o) => o.id === st.tgt) || nearest(me, os);
      const d = Math.hypot(t.x - me.x, t.y - me.y) || 1; return { mx: (t.x - me.x) / d, my: (t.y - me.y) / d, hold: true };
    }
    // 核（#130）：自分へ来る突進を「かわす」ですり抜ける（初心者は半分くらい間に合わない）
    if (me.dodgeCd <= 0) {
      for (const o of os) {
        if (!o.dashing) continue;
        const ax = me.x - o.x; const ay = me.y - o.y; const d = Math.hypot(ax, ay) || 1;
        if (d < 150 + me.r && Math.abs(angDiff(Math.atan2(ay, ax), o.ang)) < 0.5) {
          const key = `${o.id}@${Math.round(s.bodies[o.id].lastDashEnd * 100)}`;
          if (st.dodgeKey === key) break;
          st.dodgeKey = key;
          if (st.sloppy && rngNext(rng) < 0.5) break;
          const sx = -ay / d; const sy = ax / d; const sg = sx * toC.x + sy * toC.y >= 0 ? 1 : -1;
          st.holdFor = 0; return { mx: sx * sg, my: sy * sg, hold: false, dodge: true };
        }
      }
    }
    // 核（#133）：かわした直後の金色の間に、いちばん近い相手（できれば空振りした相手）へ反撃
    if (me.counterT > 0 && me.dodgeT <= 0) {
      let t = null; let bd = 1e9;
      for (const o of os) { const d = Math.hypot(o.x - me.x, o.y - me.y) - (o.stun ? 80 : 0); if (d < bd) { bd = d; t = o; } }
      if (t) { const dx = t.x - me.x; const dy = t.y - me.y; const d = Math.hypot(dx, dy) || 1; st.holdFor = 0; return { mx: dx / d, my: dy / d, hold: true }; }
    }
    if (d0 > R - me.r - 30) return { mx: toC.x, my: toC.y, hold: false };
    // 自分へためている相手がいれば横へ（中央寄りに）
    for (const o of os) {
      if (!o.charging) continue;
      const ax = me.x - o.x; const ay = me.y - o.y; const d = Math.hypot(ax, ay) || 1;
      if (d < 280 && Math.abs(angDiff(Math.atan2(ay, ax), o.ang)) < 0.5) {
        const sx = -ay / d; const sy = ax / d; const sg = sx * toC.x + sy * toC.y >= 0 ? 1 : -1;
        return { mx: sx * sg, my: sy * sg, hold: false };
      }
    }
    if (me.cdT > 0 || me.stunT > 0 || me.dashT > 0) return { mx: toC.x, my: toC.y, hold: false };
    // 狙い：硬直中の相手、なければ縁に近い相手
    let best = null; let bs = -1e9;
    for (const o of os) {
      const d = Math.hypot(o.x - me.x, o.y - me.y); const od = Math.hypot(o.x, o.y);
      const sc = (o.stun && !st.sloppy ? 220 : 0) + od * 0.8 - d * 0.6;
      if (sc > bs) { bs = sc; best = o; }
    }
    const t = best; st.tgt = t.id;
    const od = Math.hypot(t.x, t.y) || 1; const ox = t.x / od; const oy = t.y / od; // 中心→相手（押したい向き）
    const dx = t.x - me.x; const dy = t.y - me.y; const d = Math.hypot(dx, dy) || 1;
    const align = (dx / d) * ox + (dy / d) * oy; // 自分→相手 が 外向きにどれだけ揃っているか
    if ((align > (st.sloppy ? 0.2 : 0.6) || (t.stun && !st.sloppy)) && d < 170) {
      // 空振りしても縁を越えない強さまでにする
      let q = t.stun ? 0.17 : Math.min(0.8, d / 220);
      for (; q > 0; q -= 0.1) {
        const sp = (TUNE.dashBase + TUNE.dashQ * q) / Math.sqrt(me.m); const run = sp * 0.38;
        const ex = me.x + (dx / d) * run; const ey = me.y + (dy / d) * run;
        if (Math.hypot(ex, ey) < R - me.r * 0.5) break;
      }
      if (q > 0) { st.holdFor = Math.max(0.02, q * TUNE.chargeMax); return { mx: dx / d, my: dy / d, hold: true }; }
    }
    // 相手の中心側の、少し内側の位置へ回り込む
    const gx = t.x - ox * (me.r + 70); const gy = t.y - oy * (me.r + 70);
    const gxv = gx - me.x; const gyv = gy - me.y; const gd = Math.hypot(gxv, gyv) || 1;
    return { mx: gxv / gd, my: gyv / gd, hold: false };
  },
};

export const strategies = [
  { id: 'big', name: '最大皿＋最大ため直進', kind: 'naive', meal: 'big', sumo: 'straight' },
  { id: 'center', name: 'でたらめ皿＋中央待機', kind: 'naive', meal: 'random', sumo: 'center' },
  { id: 'random', name: 'でたらめ', kind: 'naive', meal: 'random', sumo: 'random' },
  { id: 'mealOnly', name: '食事だけ読む（相撲は直進）', kind: 'naive', meal: 'read', sumo: 'straight' },
  { id: 'sumoOnly', name: '相撲だけ上手（皿はでたらめ）', kind: 'core', meal: 'random', sumo: 'smart' },
  { id: 'beginner', name: '初心者（大まかな読み＋溜めをよける・遅い反応）', kind: 'core', level: 'beginner', meal: 'readNoisy', sumo: 'smart', sloppy: true, think: 0.25, delay: 0.25 },
  { id: 'expert', name: '上級者（読み＋空振りを横押し＋外向きの角度）', kind: 'core', level: 'expert', meal: 'read', sumo: 'smart', think: 0.2, delay: 0.15 }, // #134：動きが軽くなり、0.1秒ごとに考え直すと狙いが定まらず弱くなったため（初心者は 0.25／0.25 のまま）
];

export function play(stage, strategy, seed) {
  const set = createSet(stage.id, seed * 7919 + 13);
  const rng = makeRng(seed * 31 + 5);
  let moves = 0; let matches = 0; let myS = 0; let maxS = 0;
  while (set.winner == null && matches < 30) {
    const m = startMatch(set);
    while (m.phase === 'meal') {
      const ctx = { set, m, rng };
      const v = strategy.meal === 'readNoisy' ? meal.read(ctx, true) : meal[strategy.meal](ctx);
      commitRound(set, m, v); moves++;
    }
    const brain = makeSumoBrain(strategy.sumo, { think: strategy.think ?? 0.1, delay: strategy.delay ?? 0.1, sloppy: !!strategy.sloppy });
    let lastHold = false;
    while (!m.sumo.over) {
      const inp = brain(m.sumo, rng);
      if (inp.hold && !lastHold) moves++;
      lastHold = inp.hold;
      stepSumo(m.sumo, [inp]);
      m.sumo.events.length = 0;
    }
    const r = finishMatch(set, m);
    myS += r.S[0]; maxS += Math.max(...r.S);
    matches++;
  }
  const belt = beltEarned(set);
  return { win: set.winner === 0, belt, moves: moves / Math.max(1, matches), note: `${matches}試合${belt ? '・帯' : ''}` };
}

// 調査用：1試合ごとの勝者と体格（node tests/autoplay/sweets-sumo.mjs で表を出す）
export function matchStats(stageId, strategy, seeds = 40) {
  const st = { matches: 0, myWins: 0, draws: 0, maxSWins: 0, minSWins: 0, len: 0, causes: {} };
  for (let seed = 1; seed <= seeds; seed++) {
    const set = createSet(stageId, seed * 7919 + 13); const rng = makeRng(seed * 31 + 5);
    let n = 0;
    while (set.winner == null && n < 30) {
      const m = startMatch(set);
      while (m.phase === 'meal') { const ctx = { set, m, rng }; commitRound(set, m, strategy.meal === 'readNoisy' ? meal.read(ctx, true) : meal[strategy.meal](ctx)); }
      const brain = makeSumoBrain(strategy.sumo, { think: strategy.think ?? 0.1, delay: strategy.delay ?? 0.1, sloppy: !!strategy.sloppy });
      while (!m.sumo.over) { stepSumo(m.sumo, [brain(m.sumo, rng)]); m.sumo.events.length = 0; }
      const r = finishMatch(set, m); n++;
      st.matches++; st.len += r.t;
      if (r.draw) st.draws++; else {
        if (r.winner === 0) st.myWins++;
        const mx = Math.max(...r.S); const mn = Math.min(...r.S);
        if (r.S[r.winner] === mx) st.maxSWins++;
        if (r.S[r.winner] === mn) st.minSWins++;
      }
      for (const o of r.outs) if (o.cause) st.causes[o.cause] = (st.causes[o.cause] || 0) + 1;
      { const o = r.outs[0]; st.myOut = st.myOut || {}; const k = o.cause ? `${o.cause}${o.by >= 0 ? o.by : ""}@${Math.floor(o.outT / 10) * 10}` : "残"; st.myOut[k] = (st.myOut[k] || 0) + 1; }
    }
  }
  return st;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const c of CARDS) for (const sg of strategies) {
    const st = matchStats(c.no, sg, Number(process.env.SEEDS || 12));
    console.log(`${c.no} ${sg.id.padEnd(9)} 試合${st.matches} 自分勝ち${(st.myWins / st.matches * 100).toFixed(0)}% 引分${(st.draws / st.matches * 100).toFixed(0)}% 最大体格勝ち${(st.maxSWins / Math.max(1, st.matches - st.draws) * 100).toFixed(0)}% 最小体格勝ち${(st.minSWins / Math.max(1, st.matches - st.draws) * 100).toFixed(0)}% 平均${(st.len / st.matches).toFixed(1)}秒 ${JSON.stringify(st.causes)}`);
  }
}
void TUNE; void PERSONAS;
