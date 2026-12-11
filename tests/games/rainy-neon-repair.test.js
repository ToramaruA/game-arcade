import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createState, cloneState, dropPiece, findMatches, clearStep, cycle, current, nextPieces, piecesLeft,
  isGoalMet, mergeRecord, COLS, ROWS, dailySpec, greedyPlay, challengeUrl, shareText, RULES_VERSION,
} from '../../site/games/rainy-neon-repair/logic.js';
import { STAGES, DISTRICTS } from '../../site/games/rainy-neon-repair/levels.js';

const empty = () => Array(COLS).fill('');
const stateWith = (cols, piece, need = { R: 3 }, limit = 10) => {
  const s = createState(0);
  s.cols = cols; s.queue[0] = piece; s.need = need; s.got = Object.fromEntries(Object.keys(need).map((k) => [k, 0])); s.limit = limit;
  return s;
};

test('循環：上から a,b,c → b,c,a → c,a,b → 元に戻る', () => {
  assert.equal(cycle('RBY', 1), 'BYR');
  assert.equal(cycle('RBY', 2), 'YRB');
  assert.equal(cycle('RBY', 3), 'RBY');
});

test('4方向（横・縦・斜め2つ）の3個並びを見つける', () => {
  const h = empty(); h[0] = 'R'; h[1] = 'R'; h[2] = 'R';
  assert.equal(findMatches(h).set.size, 3);
  const v = empty(); v[3] = 'GGG';
  assert.equal(findMatches(v).set.size, 3);
  const d1 = ['B', 'RB', 'GYB', '', '', ''];
  assert.deepEqual(findMatches(d1).runs.map((r) => r.dir), [[1, 1]]);
  const d2 = ['GYB', 'RB', 'B', '', '', ''];
  assert.deepEqual(findMatches(d2).runs.map((r) => r.dir), [[1, -1]]);
  const none = ['RB', 'BR', 'RB', 'BR', '', ''];
  assert.equal(findMatches(none).set.size, 0);
});

test('長い並び（5個）は1本として全部消え、交差した球は1回だけ数える', () => {
  const long = ['R', 'R', 'R', 'R', 'R', ''];
  const m = findMatches(long);
  assert.equal(m.runs.length, 1); assert.equal(m.set.size, 5);
  // 横3と縦3が角で交差（5個）
  const cross = ['Y', 'Y', 'YYY', '', '', ''];
  const c = findMatches(cross);
  assert.equal(c.runs.length, 2); assert.equal(c.set.size, 5);
  const s = stateWith(['Y', 'Y', 'Y', '', '', ''], 'YYR', { Y: 99 }, 10);
  s.cols[2] = '';
  dropPiece(s, 2, 1); // 上から Y,R,Y → 底Y で横3＋縦…
  assert.ok(s.got.Y >= 3);
  // 交差を二重に数えない：5個消えたら got は5
  const t = stateWith(['Y', 'Y', '', '', '', ''], 'YYY', { Y: 99 }, 10);
  dropPiece(t, 2, 0);
  assert.equal(t.got.Y, 5);
  assert.equal(t.score, 100 * 5 * 1);
});

test('錆：そろえても消えない／接する消去で殻が外れる／殻が外れただけでは数えない', () => {
  // 錆の赤 r が横に並んでも消えない
  assert.equal(findMatches(['r', 'r', 'r', '', '', '']).set.size, 0);
  // 底の赤を列2〜4で横に消す。列1の錆の青と、列2の上の錆の緑は、消えた球に接するので殻が外れる
  const s = stateWith(['b', 'Rg', '', 'R', '', ''], 'YBR', { R: 3, G: 3 }, 10);
  const r = dropPiece(s, 2, 0);
  assert.equal(r.steps.length, 1);
  assert.deepEqual(r.steps[0].unrust.map(String).sort(), ['0,0', '1,1']);
  assert.equal(s.got.G, 0, '殻を外しただけでは数えない');
  assert.equal(s.cols[0], 'B'); // 殻が外れて通常の青に
  assert.equal(s.cols[1], 'G');
  // 斜めに接するだけでは外れない
  const t = stateWith(['', 'b', 'R', 'R', '', ''], 'YBR', { R: 3 }, 10);
  t.cols[1] = 'Gb';
  dropPiece(t, 4, 0); // 底の赤が列3〜5で消える。列2の2段目の錆は (2,0) と斜めの関係
  assert.equal(t.cols[1], 'Gb');
});

test('錆の殻が外れた球は、次の検出からそろう（連鎖になる）', () => {
  // 列2の錆の緑の上で縦に赤3つを消す → 殻が外れ、底の緑が横に3つ並んで2連鎖
  const s = stateWith(['G', 'gR', 'G', '', '', ''], 'YRR', { R: 3, G: 3 }, 10);
  const r = dropPiece(s, 1, 0);
  assert.equal(r.chain, 2);
  assert.equal(s.got.G, 3);
  assert.equal(s.result, 'win');
});

test('重力：消えた下へ上の球が落ち、再検出で連鎖する（第2面の冒頭）', () => {
  const s = createState(1);
  assert.equal(current(s), 'YGR');
  const r = dropPiece(s, 4, 0);
  assert.equal(r.chain, 2);
  assert.deepEqual(r.steps.map((x) => x.counts), [{ R: 3 }, { B: 3 }]);
  assert.equal(s.score, 100 * 3 * 1 + 100 * 3 * 2);
  assert.deepEqual(s.cols, ['', '', '', '', 'GY', '']);
});

test('第1面：1回循環して列3へ落とすと、赤3つで一手修理', () => {
  const s = createState(0);
  assert.equal(current(s), 'RBY');
  dropPiece(s, 2, 1);
  assert.equal(s.result, 'win');
  assert.equal(piecesLeft(s), 7);
});

test('第3面：そのまま列3へ落とすと、斜めの青が消える', () => {
  const s = createState(2);
  const r = dropPiece(s, 2, 0);
  assert.deepEqual(r.steps[0].runs.map((x) => [x.color, x.dir]), [['B', [1, 1]]]);
});

test('各面の初期配置に、最初からそろっている並びがない', () => {
  STAGES.forEach((st, i) => assert.equal(findMatches(createState(i).cols).set.size, 0, st.shop));
});

test('判定の順：最後の組で達成したら、上限の失敗より修理を優先', () => {
  const s = stateWith(['R', 'R', '', '', '', ''], 'YBR', { R: 3 }, 1);
  dropPiece(s, 2, 0);
  assert.equal(s.result, 'win');
  const t = stateWith(['R', 'B', '', '', '', ''], 'YBR', { R: 3 }, 1);
  dropPiece(t, 2, 0);
  assert.equal(t.result, 'lose'); assert.equal(t.reason, 'limit');
});

test('出現域：12段を超えて残ったら失敗（天井）', () => {
  const s = stateWith(['', '', 'RBYGRBYGRBY', '', '', ''], 'GRB', { P: 3 }, 30);
  dropPiece(s, 2, 0);
  assert.equal(s.result, 'lose'); assert.equal(s.reason, 'overflow');
});

test('組の並びは seed で決まり、同じ seed なら同じ。次の2組を見られる', () => {
  const a = createState(1); const b = createState(1);
  for (let i = 0; i < 6; i++) { dropPiece(a, i % COLS, 0); dropPiece(b, i % COLS, 0); }
  assert.deepEqual(a.queue, b.queue);
  assert.equal(nextPieces(createState(0)).length, 2);
  const c = createState(1, { seed: 99 });
  assert.notDeepEqual(createState(1).queue.slice(1), c.queue.slice(1));
  // 複製しても同じ続きになる（自動プレイのため）
  const d = cloneState(a); dropPiece(a, 0, 1); dropPiece(d, 0, 1);
  assert.deepEqual(a.cols, d.cols); assert.deepEqual(a.queue, d.queue);
});

test('袋は使う色を3個ずつ均等に配る', () => {
  const s = createState(3 - 1);
  const balls = (s.queue.slice(1).join('') + s.bag.join('')).split('');
  // 袋1つ分（12個）の中では各色3個
  const first12 = balls.slice(0, 12);
  for (const c of 'RBGY') assert.equal(first12.filter((x) => x === c).length, 3);
});

test('記録：最高の得点・連鎖・残り組を残す', () => {
  const r1 = mergeRecord(null, { score: 900, maxChain: 2, left: 5, medals: [true, true, false] });
  const r2 = mergeRecord(r1, { score: 600, maxChain: 3, left: 4, medals: [true, false, true] });
  assert.deepEqual(r2, { cleared: true, bestScore: 900, bestChain: 3, bestLeft: 5, medals: [true, true, true] });
});

// 自動プレイ（1〜3面は MCTS、4〜16面はビーム探索）で見つけた手順。全部の面を上限内で修理でき、メダルの条件も達成できることを確かめる。
// 1手 = 列×3＋循環の回数
const SOLUTIONS = [
  { few: [7], chain: null },
  { few: [12, 7, 6, 8, 7], chain: [12, 16, 15, 11, 10] },
  { few: [12, 17, 11, 10, 8], chain: [5, 1, 10, 9, 0, 8, 12] },
  // 4〜16面：ビーム探索（scratch の solve）で見つけた手順
  { few: [8, 14, 10, 5, 7, 6, 9, 13, 8], chain: [14, 14, 11, 13, 6, 9, 4, 6, 13, 10, 7, 7, 1] },
  { few: [7, 4, 4, 13, 12, 17, 4, 9, 4], chain: [14, 6, 10, 7, 9, 15, 7, 13, 6, 11, 11, 4, 0, 7, 9] },
  { few: [7, 9, 3, 3, 12, 4, 1, 8, 4], chain: [11, 8, 3, 3, 12, 11, 11, 8, 10, 12, 3, 9, 8, 5, 0] },
  { few: [5, 8, 16, 13, 10, 7, 2, 1], chain: [3, 1, 6, 14, 16, 10, 8, 11, 4, 8] },
  { few: [5, 11, 6, 9, 6, 7, 4, 17, 4, 1, 2], chain: [4, 15, 6, 11, 6, 6, 4, 2, 10, 4, 0, 6, 3, 15, 8, 14, 11] },
  { few: [14, 15, 3, 9, 6, 11, 17, 14, 9, 8, 10, 12, 15], chain: [15, 12, 6, 11, 10, 8, 16, 14, 5, 8, 4, 12] },
  { few: [7, 14, 9, 5, 13, 2, 2, 1, 11, 8, 14, 8, 9, 13, 5, 11, 6, 6], chain: [16, 11, 12, 9, 11, 14, 8, 5, 0, 3, 7, 10, 0, 6, 11, 3, 13, 8, 11, 16, 9, 4] },
  { few: [11, 12, 3, 7, 11, 7, 7, 11, 17, 13, 9, 17, 10, 9, 12, 10], chain: [17, 5, 1, 6, 11, 13, 6, 9, 2, 11, 17, 12, 7, 7, 4, 7] },
  { few: [7, 14, 9, 4, 7, 11, 13, 15, 11, 2, 11, 8, 8, 10, 3, 9], chain: [7, 14, 9, 5, 9, 10, 8, 12, 7, 2, 14, 5, 5, 10, 14, 6] },
  { few: [9, 13, 9, 6, 5, 10, 5, 13, 14, 3, 7, 0, 7, 13, 9, 13, 7], chain: [13, 7, 10, 16, 15, 9, 6, 8, 9, 13, 12, 7, 5, 10, 10, 13, 17, 8, 0, 13, 5, 17, 9, 9] },
  { few: [10, 5, 7, 3, 8, 7, 1, 6, 1, 9, 13, 10, 11, 13, 6, 3, 17], chain: [11, 7, 3, 8, 7, 13, 13, 11, 10, 13, 11, 13, 9, 13, 7, 5, 6, 0, 8, 6, 4, 16, 9] },
  { few: [4, 12, 7, 9, 9, 7, 13, 4, 7, 8, 12, 10, 6, 10, 12], chain: [4, 12, 7, 9, 9, 7, 13, 3, 7, 6, 4, 0, 14, 8, 3, 6, 11, 4, 17, 13, 10] },
  { few: [9, 14, 8, 13, 10, 6, 5, 9, 3, 7, 11, 16, 6, 13, 11], chain: [9, 14, 7, 13, 10, 6, 11, 10, 3, 8, 6, 5, 7, 11, 5, 5, 0, 8, 14, 11] },

];
function replay(i, acts) {
  const s = createState(i);
  for (const a of acts) { assert.equal(s.result, null, '途中で終わってしまう'); dropPiece(s, Math.floor(a / 3), a % 3); }
  return s;
}
STAGES.forEach((st, i) => {
  test(`${st.id} ${st.shop}：上限内で修理できる手順と、メダルを取れる手順がある`, () => {
    const a = replay(i, SOLUTIONS[i].few);
    assert.equal(a.result, 'win'); assert.ok(isGoalMet(a));
    if (st.medals.left != null) assert.ok(piecesLeft(a) >= st.medals.left, `残り${st.medals.left}組メダル`);
    if (st.medals.chain != null) {
      const b = replay(i, SOLUTIONS[i].chain);
      assert.equal(b.result, 'win'); assert.ok(b.maxChain >= st.medals.chain, `${st.medals.chain}連鎖メダル`);
    }
  });
});

test('盤面の大きさ', () => { assert.equal(COLS, 6); assert.equal(ROWS, 12); });

test('16店・4地区（各4店）。色は8面まで4色、9面から紫が加わる。錆は6面から', () => {
  assert.equal(STAGES.length, 16);
  assert.equal(DISTRICTS.length, 4);
  for (const d of DISTRICTS) assert.equal(STAGES.filter((s) => s.district === d.id).length, 4);
  STAGES.forEach((st) => {
    assert.equal(st.colors, st.id >= 9 ? 'RBGYP' : 'RBGY');
    const rust = st.cols.join('').replace(/[A-Z]/g, '');
    if (st.id < 6) assert.equal(rust, '', `${st.shop} に錆がない`);
    assert.ok(st.letter && st.sign, `${st.shop} の手紙と看板`);
    for (const c of Object.keys(st.need)) assert.ok(st.colors.includes(c));
  });
  assert.equal(STAGES.filter((s) => s.id >= 6 && /[a-z]/.test(s.cols.join(''))).length >= 8, true);
});

test('いちばん低い列へそのまま落とすだけでは、4面以降の上限内に直せない', () => {
  for (let i = 3; i < STAGES.length; i++) {
    const s = createState(i);
    while (!s.result) {
      const lo = s.cols.reduce((m, c, k) => (c.length < s.cols[m].length ? k : m), 0);
      dropPiece(s, lo, 0);
    }
    assert.notEqual(s.result, 'win', STAGES[i].shop);
  }
});

test('日替わり：同じ日付なら同じ盤面。1年分のどの日も、素朴な自動プレイで上限内に直せる', () => {
  const a = dailySpec('2026-12-08'); const b = dailySpec('2026-12-08');
  assert.deepEqual(a.cols, b.cols); assert.deepEqual(a.need, b.need); assert.equal(a.seed, b.seed);
  assert.notDeepEqual(dailySpec('2026-12-09').cols.concat(Object.keys(dailySpec('2026-12-09').need)), a.cols.concat(Object.keys(a.need)));
  for (let d = 0; d < 366; d++) {
    const date = new Date(Date.UTC(2026, 11, 1) + d * 864e5).toISOString().slice(0, 10);
    const spec = dailySpec(date);
    assert.ok(spec, date);
    assert.equal(Object.keys(spec.need).length, 2);
    assert.equal(findMatches(createState(spec).cols).set.size, 0, `${date} 最初からそろっていない`);
    // 保存した手順を再生して、本当に直せることを確かめる
    const s = createState(spec);
    for (const a2 of spec.proof) dropPiece(s, Math.floor(a2 / 3), a2 % 3);
    assert.equal(s.result, 'win', date);
  }
  assert.equal(greedyPlay(createState(a)).state.result, 'win');
});

test('共有：挑戦リンクに店・seed・ルールの版・モードが入り、共有文は実際の結果と一致する', () => {
  const st = STAGES[1];
  const url = challengeUrl({ stageId: st.id, seed: st.seed, mode: 'practice' });
  assert.equal(url, `https://game-arcade-bdt.pages.dev/games/rainy-neon-repair/?stage=2&seed=1002&v=${RULES_VERSION}&mode=practice`);
  assert.match(challengeUrl({ daily: '2026-12-08' }), /\?daily=2026-12-08&v=\d+$/);
  const s = createState(1); dropPiece(s, 4, 0);
  const text = shareText({ shop: st.shop, maxChain: s.maxChain, left: piecesLeft(s), mode: 'normal' });
  assert.ok(text.includes('花屋') && text.includes('最大2連鎖') && text.includes(`電球を${piecesLeft(s)}組残した`));
  assert.ok(shareText({ shop: '喫茶店', maxChain: 1, left: 7, mode: 'practice' }).includes('（練習）'));
  assert.ok(!/https?:/.test(text), '共有文に URL を重ねない（URL は別に渡す）');
});

test('共有文：連鎖が1のときは「最大1連鎖」と書かない', () => {
  const t = shareText({ shop: '喫茶店', maxChain: 1, left: 7, mode: 'normal' });
  assert.ok(!t.includes('連鎖'));
  assert.ok(t.includes('7組残した'));
});
