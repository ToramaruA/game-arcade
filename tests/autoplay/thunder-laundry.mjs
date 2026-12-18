// 雷さまの洗濯日和の自動プレイヤー（自由な形）。
// 1回の play = 1曲（60組）を通す。勝ち = 必要な旗の数に届く。
// 組どうしは持ち越しがない（4拍目で手をリセット）ので、各組の左右13×13＝169通りは logic.js の solveMeasure で全部調べられる。
// 反射の正確さ（拍に合わせて押す・離す）はここでは測れないので、「拍を外す」確率で置き換える。
import { SONGS, ACTIONS, REST, simulateMeasure, solveMeasure, bestSolution, opCount, makeRng, rngNext } from '../../site/games/thunder-laundry/logic.js';

export const stages = SONGS.map((s) => ({ id: s.id, name: `第${s.id}曲 ${s.name}` }));

// 曲全体で最も旗の取れる「固定の入力」（左右とも毎組同じ打ち方）
const fixedCache = new Map();
function bestFixed(song) {
  if (fixedCache.has(song.id)) return fixedCache.get(song.id);
  let best = null;
  for (const L of ACTIONS) for (const R of ACTIONS) {
    const f = song.chart.filter((m) => simulateMeasure(m, L, R).result.flag).length;
    if (!best || f > best.f) best = { L, R, f };
  }
  fixedCache.set(song.id, best);
  return best;
}
const solCache = new Map();
function solutions(song, i) {
  const k = `${song.id}:${i}`;
  if (!solCache.has(k)) solCache.set(k, solveMeasure(song.chart[i]));
  return solCache.get(k);
}

// 拍を外す：その手の打ち方のうち、押す1回ぶん（短打1つ、またはためる1回）が空振りになる
function slip(a, p, rng) {
  const ev = [...a];
  for (let i = 0; i < 3; i++) {
    if (ev[i] === 't' && rngNext(rng) < p) ev[i] = '.';
    if (ev[i] === 'p' && rngNext(rng) < p) { for (let j = i; j < 3; j++) if ('ph12'.includes(ev[j])) ev[j] = '.'; }
  }
  const s = ev.join('');
  return ACTIONS.includes(s) ? s : REST;
}

// 予告を読んで決める人。habit：前の組と同じ叩き方で入ってしまう確率、miss：拍を外す確率
function reader({ habit, miss }) {
  return (song, i, prev, rng) => {
    const sol = solutions(song, i);
    let pick;
    if (prev && rngNext(rng) < habit) pick = prev;
    else {
      const b = bestSolution(song.chart[i]);
      pick = b ? { L: b.L, R: b.R } : { L: REST, R: REST };
    }
    void sol;
    return { L: slip(pick.L, miss, rng), R: slip(pick.R, miss, rng), plan: pick };
  };
}

const PLAY = {
  tapOnly: () => ({ L: 'ttt', R: 'ttt' }),
  longBoth: () => ({ L: 'ph2', R: 'ph2' }),
  fixed: (song) => { const f = bestFixed(song); return { L: f.L, R: f.R }; },
  beginner: reader({ habit: 0.3, miss: 0.05 }),
  expert: reader({ habit: 0.04, miss: 0.015 }),
};

export const strategies = [
  { id: 'tapOnly', name: '短打のみ', kind: 'naive' },
  { id: 'longBoth', name: '左右固定の二拍ため', kind: 'naive' },
  { id: 'fixed', name: '最良の固定入力', kind: 'naive' },
  { id: 'beginner', name: '予告を読む（初心者）', kind: 'core', level: 'beginner' },
  { id: 'expert', name: '予告を読む（上級者）', kind: 'core', level: 'expert' },
];

export function play(stage, strategy, seed) {
  const song = SONGS.find((s) => s.id === stage.id);
  const rng = makeRng(seed * 7919 + stage.id * 104729 + 17);
  let flags = 0; let moves = 0; let prev = null;
  for (let i = 0; i < song.chart.length; i++) {
    const p = PLAY[strategy.id](song, i, prev, rng);
    prev = p.plan || { L: p.L, R: p.R };
    moves += opCount(p.L) + opCount(p.R);
    if (simulateMeasure(song.chart[i], p.L, p.R).result.flag) flags++;
  }
  return { win: flags >= song.need, score: flags / song.chart.length, moves, note: `${flags}旗` };
}
