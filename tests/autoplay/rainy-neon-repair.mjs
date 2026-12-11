// 雨の街のネオン修理屋の自動プレイヤー（標準の形）。
// 判断の区切り：1組ごとに「どの列へ・何回循環して落とすか」（6列×3通り）。落下中の時間は人の操作の速さの問題なので、ここでは扱わない。
// 組の並びは面ごとの固定 seed（ゲームと同じ）。乱数は袋の並びだけで、遊ぶたびの違いは MCTS 側の乱数から出る。
// 局面の数が多すぎて（18^24 程度）全部の手は調べられないため key は書かない。
import { STAGES } from '../../site/games/rainy-neon-repair/levels.js';
import { createState, cloneState, dropPiece, progress, maxHeight, ROWS, COLS, SPAWN_COL, piecesLeft } from '../../site/games/rainy-neon-repair/logic.js';

const act = (col, rot) => col * 3 + rot;
const lowest = (s) => s.cols.reduce((m, c, i) => (c.length < s.cols[m].length ? i : m), 0);

export const game = {
  stages: STAGES.map((st, i) => ({ id: i, name: `${st.id} ${st.shop}` })),
  start(stage) { return createState(stage.id); },
  clone: cloneState,
  actions(s) {
    const out = [];
    for (let c = 0; c < COLS; c++) if (s.cols[c].length <= ROWS) for (let r = 0; r < 3; r++) out.push(act(c, r));
    return out;
  },
  idle() { return act(SPAWN_COL, 0); }, // 何も操作せずに、出てきた列へそのまま落とす
  apply(s, a) { dropPiece(s, Math.floor(a / 3), a % 3); },
  result(s) { return s.result; },
  score(s) {
    const h = maxHeight(s) / ROWS;
    const left = piecesLeft(s) / s.limit;
    return Math.max(0, Math.min(1, 0.75 * progress(s) + 0.15 * (1 - h) + 0.1 * left));
  },
  naive: {
    noCycle: { name: '循環しない（並べ替えずに落とす）', allow: (s, a) => a % 3 === 0 },
    lowest: { name: 'いちばん低い列へそのまま落とす', allow: (s, a) => a === act(lowest(s), 0) },
    fixed: { name: '同じ列（列3）へそのまま落とす', allow: (s, a) => a === act(SPAWN_COL, 0) },
  },
  levels: { beginner: 30, expert: 300 },
  rolloutDepth: 8,
  maxSteps: 60,
};
