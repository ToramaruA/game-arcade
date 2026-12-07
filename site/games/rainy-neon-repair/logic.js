// 雨の街のネオン修理屋：画面に依存しないルール（Node のテストと自動プレイからも使う）。
// 盤面は 6列×12行＋出現用の上3行。列は「底から上へ」の文字列の配列で持つ（重力で常に詰まっているため）。
// 大文字＝電球（R赤丸/B青菱/G緑三角/Y黄四角/P紫星）、小文字＝錆付き電球（そろえても消えない）。
import { STAGES } from './levels.js';

export const COLS = 6;
export const ROWS = 12;
export const SPAWN_ROWS = 3;
export const HEIGHT = ROWS + SPAWN_ROWS;
export const SPAWN_COL = 2; // 列3から出る
export const POINTS = 100; // 得点 = 100 × 消した数 × 連鎖段
export const COLOR_INFO = {
  R: { name: '赤', shape: 'circle', hex: '#ff3b4e' },
  B: { name: '水色', shape: 'diamond', hex: '#27e3e0' },
  G: { name: '緑', shape: 'triangle', hex: '#6dff6a' },
  Y: { name: '黄', shape: 'square', hex: '#ffd23a' },
  P: { name: '紫', shape: 'star', hex: '#c45bff' },
};
const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];

// ---- 乱数（状態は数値ひとつ。state に入れて複製できる） ----
export function nextRandom(s) {
  let t = (s + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return { seed: t, value: ((r ^ (r >>> 14)) >>> 0) / 4294967296 };
}

// 使う色を各3個ずつ袋に入れて混ぜ（Fisher-Yates）、3個ずつ配る
function refillBag(state) {
  const balls = [];
  for (const c of state.colors) balls.push(c, c, c);
  for (let i = balls.length - 1; i > 0; i--) {
    const r = nextRandom(state.rng); state.rng = r.seed;
    const j = Math.floor(r.value * (i + 1));
    [balls[i], balls[j]] = [balls[j], balls[i]];
  }
  state.bag.push(...balls);
}
function drawPiece(state) {
  while (state.bag.length < 3) refillBag(state);
  return state.bag.splice(0, 3).join(''); // 上から下の順
}

const isLit = (ch) => ch && ch === ch.toUpperCase();
export const colorOf = (ch) => ch.toUpperCase();

// ---- 面の開始 ----
export function createState(stageIndex = 0, { seed } = {}) {
  const st = STAGES[stageIndex];
  const state = {
    stage: stageIndex,
    cols: st.cols.map((c) => c),
    need: { ...st.need },
    got: Object.fromEntries(Object.keys(st.need).map((k) => [k, 0])),
    limit: st.limit,
    used: 0,
    colors: st.colors,
    rng: (seed ?? st.seed) >>> 0,
    bag: [],
    queue: [],
    score: 0,
    maxChain: 0,
    cleared: 0,
    result: null, // 'win' | 'lose'
    reason: null, // 'limit' | 'overflow'
  };
  state.queue.push(st.first || drawPiece(state));
  while (state.queue.length < 3) state.queue.push(drawPiece(state));
  return state;
}

export function cloneState(s) {
  return { ...s, cols: s.cols.slice(), need: { ...s.need }, got: { ...s.got }, bag: s.bag.slice(), queue: s.queue.slice() };
}

export const current = (s) => s.queue[0];
export const nextPieces = (s) => s.queue.slice(1, 3);
export const piecesLeft = (s) => s.limit - s.used;

// 循環：上から a,b,c → b,c,a（上の球が下へ回る）
export function cycle(piece, times = 1) {
  let p = piece;
  for (let i = 0; i < ((times % 3) + 3) % 3; i++) p = p.slice(1) + p[0];
  return p;
}

// ---- 盤面の検出 ----
export const cellAt = (cols, x, y) => (x >= 0 && x < COLS && y >= 0 ? cols[x][y] || '' : '');

// 4方向（横・縦・斜め2つ）の同色3個以上を同時に探す。交差は1回だけ数える。
export function findMatches(cols) {
  const set = new Set();
  const runs = [];
  for (let x = 0; x < COLS; x++) {
    for (let y = 0; y < cols[x].length; y++) {
      const ch = cols[x][y];
      if (!isLit(ch)) continue;
      for (const [dx, dy] of DIRS) {
        if (cellAt(cols, x - dx, y - dy) === ch) continue; // 並びの始まりだけ数える
        const cells = [[x, y]];
        let nx = x + dx; let ny = y + dy;
        while (cellAt(cols, nx, ny) === ch) { cells.push([nx, ny]); nx += dx; ny += dy; }
        if (cells.length >= 3) {
          runs.push({ color: ch, dir: [dx, dy], cells });
          for (const [cx, cy] of cells) set.add(cx * 100 + cy);
        }
      }
    }
  }
  return { set, runs };
}

// 1段分の消去：消す、錆を剥がす（消える球の上下左右に接するもの、同時に）、重力。
export function clearStep(cols, set) {
  const unrust = new Set();
  const counts = {};
  for (const k of set) {
    const x = Math.floor(k / 100); const y = k % 100;
    const c = cols[x][y]; counts[c] = (counts[c] || 0) + 1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ch = cellAt(cols, x + dx, y + dy);
      if (ch && !isLit(ch) && !set.has((x + dx) * 100 + y + dy)) unrust.add((x + dx) * 100 + y + dy);
    }
  }
  const after = [];
  const moves = []; // 重力で動く球 [x, fromY, toY]
  for (let x = 0; x < COLS; x++) {
    let out = '';
    for (let y = 0; y < cols[x].length; y++) {
      if (set.has(x * 100 + y)) continue;
      let ch = cols[x][y];
      if (unrust.has(x * 100 + y)) ch = ch.toUpperCase();
      if (out.length !== y) moves.push([x, y, out.length]);
      out += ch;
    }
    after.push(out);
  }
  return { after, counts, unrust: [...unrust].map((k) => [Math.floor(k / 100), k % 100]), moves };
}

// 組を列 col に、循環 rot 回で落として固定し、連鎖を最後まで解く。
// 戻り値の steps は画面の演出用（各段の消去・錆剥がし・重力）。
export function dropPiece(state, col, rot = 0) {
  if (state.result) return { steps: [] };
  const piece = cycle(current(state), rot);
  // 上から下の順なので、底から積むには逆順
  state.cols[col] = state.cols[col] + piece[2] + piece[1] + piece[0];
  state.used += 1;
  const placed = state.cols.slice();
  const steps = [];
  let chain = 0;
  for (;;) {
    const { set, runs } = findMatches(state.cols);
    if (!set.size) break;
    chain += 1;
    const before = state.cols;
    const r = clearStep(before, set);
    let n = 0;
    for (const [c, k] of Object.entries(r.counts)) {
      n += k;
      if (c in state.got) state.got[c] += k;
    }
    state.score += POINTS * n * chain;
    state.cleared += n;
    state.cols = r.after;
    steps.push({ chain, before, set: [...set], runs, counts: r.counts, unrust: r.unrust, moves: r.moves, after: r.after, score: POINTS * n * chain });
  }
  state.maxChain = Math.max(state.maxChain, chain);
  // 次の組を用意（連鎖中も次の組は見せる）
  state.queue.shift();
  while (state.queue.length < 3) state.queue.push(drawPiece(state));
  // 判定：全連鎖のあと → 勝ち → 組の上限・出現できるか
  if (isGoalMet(state)) state.result = 'win';
  else if (state.cols.some((c) => c.length > ROWS)) { state.result = 'lose'; state.reason = 'overflow'; }
  else if (state.used >= state.limit) { state.result = 'lose'; state.reason = 'limit'; }
  return { placed, steps, chain, piece };
}

export function isGoalMet(s) {
  return Object.keys(s.need).every((c) => s.got[c] >= s.need[c]);
}
export function remaining(s) {
  return Object.fromEntries(Object.keys(s.need).map((c) => [c, Math.max(0, s.need[c] - s.got[c])]));
}
export function progress(s) {
  const total = Object.values(s.need).reduce((a, b) => a + b, 0);
  const done = Object.keys(s.need).reduce((a, c) => a + Math.min(s.need[c], s.got[c]), 0);
  return done / total;
}
// 列を横切れるか（出現の高さで動くので、12段を超えた列だけが壁になる）
export function canEnter(s, col) {
  return col >= 0 && col < COLS && s.cols[col].length <= ROWS;
}
export const maxHeight = (s) => Math.max(...s.cols.map((c) => c.length));
export function dangerCols(s) {
  return s.cols.map((c, i) => (c.length >= ROWS - 3 ? i : -1)).filter((i) => i >= 0);
}
// 着地したときの3球の位置（底の球の段）
export const landingRow = (s, col) => s.cols[col].length;

// 先の手を読まない「1手だけ」の評価（画面のお試しや自動プレイの参考に使う）
export function preview(state, col, rot) {
  const t = cloneState(state);
  const r = dropPiece(t, col, rot);
  return { state: t, chain: r.chain, cleared: r.steps.reduce((a, st) => a + st.set.length, 0) };
}

// 記録用：通常／練習の記録を分けて、面ごとの最高を残す
export function mergeRecord(prev, run) {
  const p = prev || {};
  return {
    cleared: true,
    bestScore: Math.max(p.bestScore || 0, run.score),
    bestChain: Math.max(p.bestChain || 0, run.maxChain),
    bestLeft: Math.max(p.bestLeft ?? -1, run.left),
  };
}
