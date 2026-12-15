import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../site/games/sweets-sumo/logic.js';
import { play, stages, strategies } from '../autoplay/sweets-sumo.mjs';

const idle = () => ({ mx: 0, my: 0, hold: false });

test('食事：単独なら量を得る／被ったら全員0／未入力も0', () => {
  assert.deepEqual(L.resolveMeal([3, 6, 6, 1]), [3, 0, 0, 1]);
  assert.deepEqual(L.resolveMeal([5, 5, 5, 5]), [0, 0, 0, 0]);
  assert.deepEqual(L.resolveMeal([null, 2, 4, 2]), [0, 0, 4, 0]);
  assert.deepEqual(L.resolveMeal([6, 5, 4, 3]), [6, 5, 4, 3]);
});

test('食事：3回で体格が累積し、相撲へ。次の試合は 0 から', () => {
  const set = L.createSet(1, 42);
  const m = L.startMatch(set);
  let sum = 0;
  for (let r = 0; r < 3; r++) {
    assert.equal(m.phase, 'meal');
    assert.deepEqual([...m.plates].sort(), [1, 2, 3, 4, 5, 6], '6皿に +1〜+6 が1つずつ');
    const rec = L.commitRound(set, m, 6 - r);
    sum += rec.amounts[0];
  }
  assert.equal(m.phase, 'sumo');
  assert.equal(m.S[0], sum);
  assert.equal(set.history.length, 3);
  L.runSumo(m.sumo, idle);
  L.finishMatch(set, m);
  const m2 = L.startMatch(set);
  assert.deepEqual(m2.S, [0, 0, 0, 0]);
});

test('CPU の食事はプレイヤーの未公開の選択に左右されない（同じ公開履歴なら同じ選択）', () => {
  for (const seed of [1, 7, 99]) {
    const a = L.createSet(2, seed); const b = L.createSet(2, seed);
    const ma = L.startMatch(a); const mb = L.startMatch(b);
    assert.deepEqual(ma.cpuPicks, mb.cpuPicks, '選ぶ前に決まっている');
    // 1回目：プレイヤーが違う皿を選んでも、CPU の選択は同じ
    const ra = L.commitRound(a, ma, 6); const rb = L.commitRound(b, mb, 1);
    assert.deepEqual(ra.picks.slice(1), rb.picks.slice(1));
  }
  // 重みは公開履歴だけの関数
  const hist = [{ picks: [6, 6, 3, 1], amounts: [0, 0, 3, 1], collided: [true, true, false, false] }];
  assert.deepEqual(L.mealWeights('G', 'standard', 1, hist), L.mealWeights('G', 'standard', 1, JSON.parse(JSON.stringify(hist))));
  const w = L.mealWeights('G', 'intro', 1, []);
  assert.ok(Math.abs(w.reduce((x, y) => x + y, 0) - 1) < 1e-9);
  assert.ok(w[5] > w[0], 'ケーキ好きは大皿に寄る');
  const wd = L.mealWeights('D', 'intro', 1, []);
  assert.ok(wd[0] > L.mealWeights('G', 'intro', 1, [])[0], 'ドーナツ職人は小皿に寄る');
});

test('体格：大きいほど重く半径が大きく、遅く、向きを変えにくい', () => {
  const a = L.bodyStats(0); const b = L.bodyStats(15);
  assert.ok(b.m > a.m && b.r > a.r);
  assert.ok(b.vmax < a.vmax && b.tau > a.tau && b.turn < a.turn);
});

function twoBodies(S0, S1) {
  const set = L.createSet(1, 5); const m = L.startMatch(set);
  for (let r = 0; r < 3; r++) L.commitRound(set, m, null);
  const s = m.sumo;
  // CPU 2人は場外へ出しておき、0番と1番だけにする
  s.bodies[2].alive = false; s.bodies[3].alive = false;
  Object.assign(s.bodies[0], L.bodyStats(S0), { S: S0, x: -60, y: 0, ang: 0 });
  Object.assign(s.bodies[1], L.bodyStats(S1), { S: S1, x: 60, y: 0, ang: Math.PI, persona: null });
  return s;
}

test('相撲：衝突で運動量が保たれ（入力なし）、速い突進でもすり抜けない', () => {
  const s = twoBodies(0, 10);
  const [a, b] = s.bodies;
  a.evx = 500; // 外から押された勢いだけで当たる
  const mom = () => a.m * (a.cvx + a.evx) + b.m * (b.cvx + b.evx);
  const decay = Math.exp(-L.TUNE.dt / L.TUNE.extDecay);
  let hit = false;
  for (let i = 0; i < 60 && !hit; i++) {
    const p0 = mom();
    L.stepSumo(s, [idle(), idle()]);
    hit = s.events.some((e) => e.type === 'hit');
    s.events.length = 0;
    // 1ステップで、自然な減衰の分だけ減る（衝突しても増えも減りもしない）
    assert.ok(Math.abs(mom() - p0 * decay) < 1e-6 * Math.abs(p0) + 1e-9, `運動量 ${p0 * decay} → ${mom()}`);
  }
  assert.ok(hit, 'ぶつかった');
  assert.ok(b.x > a.x, '入れ替わって（すり抜けて）いない');
  // 最大の突進を正面から：すり抜けない
  const s2 = twoBodies(0, 0);
  s2.bodies[0].x = -45; s2.bodies[1].x = 45;
  let t = 0;
  while (t < 200) { L.stepSumo(s2, [{ mx: 1, my: 0, hold: t < 84 }, idle()]); s2.events.length = 0; t++; assert.ok(s2.bodies[1].x - s2.bodies[0].x > 0, 'すり抜けた'); }
});

test('相撲：重い方が押し合いに勝つ', () => {
  const s = twoBodies(15, 0);
  s.bodies[0].x = -30; s.bodies[1].x = 30;
  for (let i = 0; i < 120 * 2; i++) { L.stepSumo(s, [{ mx: 1, my: 0, hold: false }, { mx: -1, my: 0, hold: false }]); s.events.length = 0; }
  assert.ok(s.bodies[0].x > 0, '重い0番が中央を越えて押し込んでいる');
});

test('相撲：全身が外に出たら脱落。押した相手と原因を記録する', () => {
  const s = twoBodies(0, 0);
  const [a, b] = s.bodies;
  b.x = L.TUNE.ringR - 10; a.x = b.x - a.r - b.r + 1; b.y = a.y = 0;
  a.cvx = 500;
  for (let i = 0; i < 240 && b.alive; i++) { L.stepSumo(s, [idle(), idle()]); s.events.length = 0; }
  assert.equal(b.alive, false);
  assert.equal(b.cause, 'pushed');
  assert.equal(b.by, 0);
  assert.ok(Math.hypot(b.x, b.y) > s.R + b.r - 1e-6);
  assert.equal(s.over, true); assert.equal(s.winner, 0);
});

test('相撲：shrinkStart 秒から土俵が縮み、shrinkEnd 秒で終わる（今は24秒・50秒）。2人以上残れば引き分け', () => {
  const { shrinkStart: a, shrinkEnd: z } = L.TUNE;
  assert.ok(a === 24 && z === 50, '#133 で決めた値');
  assert.equal(L.ringRadius(0), L.TUNE.ringR);
  assert.equal(L.ringRadius(a), L.TUNE.ringR);
  assert.ok(L.ringRadius((a + z) / 2) < L.TUNE.ringR && L.ringRadius((a + z) / 2) > L.TUNE.ringMin);
  assert.equal(L.ringRadius(z), L.TUNE.ringMin);
  const set = L.createSet(1, 3); const m = L.startMatch(set);
  for (let r = 0; r < 3; r++) L.commitRound(set, m, 1);
  L.runSumo(m.sumo, idle);
  assert.ok(m.sumo.over);
  assert.ok(m.sumo.t <= L.TUNE.shrinkEnd + L.TUNE.dt * 2);
  const left = m.sumo.bodies.filter((b) => b.alive).length;
  assert.ok(m.sumo.draw ? left !== 1 : left === 1);
});

test('同時に全員が落ちたら引き分けで、勝ち数は変わらない', () => {
  const s = twoBodies(0, 0);
  s.bodies[0].x = -400; s.bodies[1].x = 400;
  L.stepSumo(s, [idle(), idle()]);
  assert.equal(s.over, true); assert.equal(s.draw, true); assert.equal(s.winner, null);
});

test('ため：ため切っても離すまで出ない（ため中は動けず、向きだけ変わる）。離すと最大で出る。長く押しすぎると安全弁で出る。突進後は硬直と再使用待ち', () => {
  const s = twoBodies(0, 0);
  s.bodies[1].x = 150; s.bodies[1].y = 150;
  const a = s.bodies[0];
  const x0 = a.x; const y0 = a.y;
  const holdSteps = Math.round((L.TUNE.chargeMax + 1.0) / L.TUNE.dt);
  let fired = null;
  for (let n = 0; n < holdSteps; n++) {
    L.stepSumo(s, [{ mx: n < holdSteps / 2 ? 1 : 0, my: n < holdSteps / 2 ? 0 : 1, hold: true }, idle()]);
    fired = fired || s.events.find((e) => e.type === 'dash' && e.id === 0); s.events.length = 0;
  }
  assert.equal(fired, undefined, 'ため切っても、押している間は出ない');
  assert.ok(a.charging && a.chargeT >= L.TUNE.chargeMax);
  assert.ok(Math.hypot(a.x - x0, a.y - y0) < 3, 'ため中はその場から動かない');
  assert.ok(Math.abs(L.angDiff(a.ang, Math.PI / 2)) < 0.1, 'ため中も向きは変えられる');
  L.stepSumo(s, [{ mx: 0, my: 1, hold: false }, idle()]);
  fired = s.events.find((e) => e.type === 'dash' && e.id === 0); s.events.length = 0;
  assert.ok(fired, '離すと出る'); assert.equal(fired.q, 1);
  // 突進中・硬直中は、ボタンを押してもためが始まらない
  for (let i = 0; i < 40; i++) { L.stepSumo(s, [{ mx: 0, my: 1, hold: true }, idle()]); s.events.length = 0; }
  assert.equal(a.charging, false);
  assert.ok(a.cdT > 0);
  // 安全弁：押しっぱなしでも chargeMax + chargeAuto 秒で出る
  const t = twoBodies(0, 0); t.bodies[1].x = 150; t.bodies[1].y = 150;
  let n = 0; let f2 = null;
  while (!f2 && n < 1000) { L.stepSumo(t, [{ mx: 1, my: 0, hold: true }, idle()]); f2 = t.events.find((e) => e.type === 'dash' && e.id === 0); t.events.length = 0; n++; }
  assert.ok(f2);
  assert.ok(Math.abs(n * L.TUNE.dt - (L.TUNE.chargeMax + L.TUNE.chargeAuto)) < 0.03);
});

test('同じ seed・同じ操作なら同じ結果', () => {
  const run = () => {
    const set = L.createSet(2, 777); const out = [];
    for (let k = 0; k < 2; k++) {
      const m = L.startMatch(set);
      for (let r = 0; r < 3; r++) L.commitRound(set, m, 3);
      L.runSumo(m.sumo, (s) => ({ mx: Math.cos(s.t), my: Math.sin(s.t), hold: Math.floor(s.t * 2) % 3 === 0 }));
      out.push(L.finishMatch(set, m));
    }
    return JSON.stringify(out.map((r) => [r.winner, r.S, r.t]));
  };
  assert.equal(run(), run());
});

test('試作の2カードとも、勝てる遊び方がある（自動プレイの上級者で確かめる）', () => {
  const expert = strategies.find((s) => s.id === 'expert');
  for (const st of stages) {
    let won = false;
    for (let seed = 1; seed <= 6 && !won; seed++) won = play(st, expert, seed).win;
    assert.ok(won, `${st.name} に勝てない`);
  }
});

test('共有：文は実際の記録と一致し、URLは同じ条件を開く', () => {
  const set = L.createSet(2, 123);
  const res = { winner: 0, draw: false, S: [5, 12, 3, 0], rounds: [
    { picks: [3, 6, 6, 1], collided: [false, true, true, false] },
    { picks: [6, 6, 4, 2], collided: [true, true, false, false] },
    { picks: [2, 5, 1, 3], collided: [false, false, false, false] },
  ] };
  const text = L.shareText(set, res);
  assert.match(text, /食事\+5対\+12、それでも押し出して勝った/);
  assert.match(text, /\+3✓ \+6× \+2✓/);
  const lose = L.shareText(set, { ...res, winner: 1 });
  assert.doesNotMatch(lose, /勝った/);
  assert.equal(L.shareUrl(2, 123), 'https://game-arcade-bdt.pages.dev/games/sweets-sumo/?card=2&seed=123&v=1&mode=solo');
  assert.equal(L.cardByNo('2').name, 'ケーキ争奪戦');
  assert.equal(L.cardByNo('99'), null);
});

// ---- #130：体格の差を広げる・かわす ----
function lone(Ss) {
  // 2人だけを向かい合わせに置いた相撲（ほかの2人は場外にして止める）
  const set = L.createSet(1, 7); const m = L.startMatch(set);
  m.S = [Ss[0], Ss[1], 0, 0]; m.phase = 'sumo';
  const s = L.createSumo(set, m);
  for (const b of s.bodies) { b.persona = null; }
  s.bodies[2].alive = false; s.bodies[3].alive = false;
  s.bodies[0].x = 0; s.bodies[0].y = 60; s.bodies[1].x = 0; s.bodies[1].y = -60;
  s.bodies[1].ang = Math.PI / 2; s.bodies[0].ang = -Math.PI / 2;
  return s;
}

test('体格の差：食べた量18の体は、0の体より半径が約2倍・重さが3倍以上（見て分かる差）', () => {
  const small = L.bodyStats(0); const big = L.bodyStats(18);
  assert.ok(big.r / small.r >= 1.9, `半径の比 ${(big.r / small.r).toFixed(2)}`);
  assert.ok(big.m / small.m >= 3, `重さの比 ${(big.m / small.m).toFixed(2)}`);
  assert.ok(small.vmax > big.vmax * 1.4, '小さいほど速い');
});

test('かわす：突進をすり抜けて（ぶつからず）、「かわした」が起きる。連発はできない', () => {
  const s = lone([3, 12]);
  s.t = 1; // 縮む前
  // 1番（大きい）が自分へ最大までためて突進
  const hold = { mx: 0, my: 1, hold: true };
  // ため切るまで押し続ける（離すのは次のループ。ための時間を変えても同じ流れになるように）
  for (let k = 0; k < 600 && !(s.bodies[1].charging && s.bodies[1].chargeT >= L.TUNE.chargeMax); k++) L.stepSumo(s, [idle(), hold]);
  let evaded = false; let dodged = false; let hit = false;
  for (let k = 0; k < 120 && s.bodies[0].alive; k++) {
    const d = Math.hypot(s.bodies[0].x - s.bodies[1].x, s.bodies[0].y - s.bodies[1].y);
    const press = !dodged && s.bodies[1].dashT > 0 && d < 120;
    if (press) dodged = true;
    L.stepSumo(s, [{ mx: 1, my: 0, hold: false, dodge: press }, { mx: 0, my: 1, hold: false }]);
    for (const e of s.events) { if (e.type === 'evade' && e.id === 0) evaded = true; if (e.type === 'hit') hit = true; }
    s.events.length = 0;
  }
  assert.ok(dodged, '突進が来た');
  assert.ok(evaded, '突進をすり抜けた');
  assert.equal(hit, false, 'ぶつかっていない');
  assert.ok(s.bodies[0].alive, '自分は残っている');
  // 使ったあとは、しばらく使えない
  const b = s.bodies[0]; b.dodgeCd = 0.5; b.dodgeT = 0;
  L.stepSumo(s, [{ mx: 1, my: 0, hold: false, dodge: true }]);
  assert.equal(b.dodgeT, 0, '使えない時間の間は出ない');
});

test('かわさないと、同じ突進で押し飛ばされる（かわすに意味がある）', () => {
  const s = lone([3, 12]); s.t = 1;
  const hold = { mx: 0, my: 1, hold: true };
  // ため切るまで押し続ける（離すのは次のループ。ための時間を変えても同じ流れになるように）
  for (let k = 0; k < 600 && !(s.bodies[1].charging && s.bodies[1].chargeT >= L.TUNE.chargeMax); k++) L.stepSumo(s, [idle(), hold]);
  let hit = false;
  for (let k = 0; k < 120; k++) { L.stepSumo(s, [idle(), { mx: 0, my: 1, hold: false }]); for (const e of s.events) if (e.type === 'hit') hit = true; s.events.length = 0; }
  assert.ok(hit);
});

test('CPU のかわし：はじめてのカードでは使わず、入門のカードでは控えめに使う', () => {
  assert.equal(L.TIERS.gentle.dodgeP, 0);
  assert.ok(L.TIERS.intro.dodgeP > 0 && L.TIERS.intro.dodgeP < L.TIERS.hard.dodgeP);
});

// ---- #133：かわした後の反撃・土俵際の踏ん張り ----
test('かわした後の反撃：突進をすり抜けた直後は、ためなしで最大より強い突進がすぐ出る', () => {
  const s = lone([3, 12]); s.t = 1;
  const hold = { mx: 0, my: 1, hold: true };
  for (let k = 0; k < 600 && !(s.bodies[1].charging && s.bodies[1].chargeT >= L.TUNE.chargeMax); k++) L.stepSumo(s, [idle(), hold]);
  let dodged = false; let counter = null;
  for (let k = 0; k < 240 && !counter; k++) {
    const me = s.bodies[0];
    const d = Math.hypot(me.x - s.bodies[1].x, me.y - s.bodies[1].y);
    const press = !dodged && s.bodies[1].dashT > 0 && d < 120;
    if (press) dodged = true;
    const attack = me.counterT > 0 && me.dodgeT <= 0; // かわし終えたら、すぐ突進ボタン
    L.stepSumo(s, [{ mx: 0, my: -1, hold: attack, dodge: press }, { mx: 0, my: 0, hold: false }]);
    counter = s.events.find((e) => e.type === 'dash' && e.id === 0 && e.counter) || null;
    s.events.length = 0;
  }
  assert.ok(counter, '反撃の突進が出た');
  assert.equal(counter.q, 1, 'ためなしで最大');
  // 反撃の時間を過ぎると、ふつうに「ため」から始まる
  const b = s.bodies[0]; b.dashT = 0; b.stunT = 0; b.cdT = 0; b.counterT = 0; b.charging = false;
  L.stepSumo(s, [{ mx: 0, my: -1, hold: true }]);
  assert.equal(b.charging, true);
});

test('土俵際の踏ん張り：縁で外へ押されたとき、内側へ倒すと外へ出にくい。使える量に限りがある', () => {
  const run = (inward, braceLeft = L.TUNE.braceMax) => {
    const s = lone([6, 6]); s.t = 1;
    const b = s.bodies[0]; s.bodies[1].alive = false; s.bodies[1].x = 999;
    s.bodies[2].alive = true; s.bodies[2].x = 0; s.bodies[2].y = -150; s.bodies[2].persona = null; // 試合を続けるための3人目（遠くで止まっている）
    b.x = s.R - b.r * 0.5; b.y = 0; b.evx = 260; b.evy = 0; b.reelT = 0.3; b.brace = braceLeft; // 外へ強く押されて、よろけた直後
    for (let k = 0; k < 120 && b.alive; k++) { L.stepSumo(s, [{ mx: inward ? -1 : 0, my: 0, hold: false }, idle(), idle()]); s.events.length = 0; }
    return b;
  };
  assert.equal(run(false).alive, false, '何もしないと場外');
  assert.equal(run(true, 0).alive, false, '踏ん張りを使い切っていると、内側へ倒しても場外');
  const kept = run(true);
  assert.equal(kept.alive, true, '内側へ倒すと踏ん張れる');
  assert.ok(kept.brace < L.TUNE.braceMax, '踏ん張りの量を使った');
  assert.equal(L.TIERS.gentle.brace, false, 'はじめてのカードの CPU は踏ん張らない');
});
