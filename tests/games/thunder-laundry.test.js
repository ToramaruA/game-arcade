import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIONS, SONGS, DRUM, handHeat, measure, mirror, newMeasure, stepBeat, finishMeasure, simulateMeasure,
  solveMeasure, bestSolution, song2Patterns, judgeHand, newRun, recordMeasure, runSummary, shareText, songById, SONG2_MARK,
} from '../../site/games/thunder-laundry/logic.js';

test('手の打ち方は13通り、両手で169通り', () => {
  assert.equal(ACTIONS.length, 13);
  assert.equal(new Set(ACTIONS).size, 13);
});

test('短打は真上に熱1、ためは風下へ3枠・6枠に熱2、端で止まる', () => {
  assert.deepEqual(handHeat('L', 't', 'R'), { slots: [DRUM.L], heat: 1, long: false, beats: 0 });
  assert.deepEqual(handHeat('L', '1', 'R').slots, [1, 2, 3]);
  assert.deepEqual(handHeat('L', '2', 'R').slots, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(handHeat('L', '1', 'L').slots, [1, 0]);
  assert.deepEqual(handHeat('R', '2', 'L').slots, [5, 4, 3, 2, 1, 0]);
  assert.deepEqual(handHeat('R', '1', 'R').slots, [5, 6]);
  assert.equal(handHeat('L', 'p', 'R'), null);
});

test('短打で乾くと即回収、ためで乾くと湯気→次の拍に熱が当たると焦げる', () => {
  const m = measure('R', '.sss...');
  let r = simulateMeasure(m, 't..', '...');
  assert.equal(r.result.flag, false); // 3・4 は乾かない
  r = simulateMeasure(m, 'p1.', '...');
  assert.equal(r.result.flag, true);
  // 1→2 ためで乾かし、3拍目に同じ手の短打を2に → 焦げる
  r = simulateMeasure(m, 'p1t', '...');
  assert.equal(r.result.flag, false);
  assert.equal(r.result.burned, 1);
  // 湯気の次の拍に熱が当たらなければ、その拍の終わりに籠へ
  let s = newMeasure(m);
  s = stepBeat(s, 1, { L: 'p', R: '.' }).state;
  s = stepBeat(s, 2, { L: '1', R: '.' }).state;
  assert.ok(s.items.every((it) => it.state === 'steam'));
  const b3 = stepBeat(s, 3, { L: '.', R: '.' });
  assert.ok(b3.state.items.every((it) => it.state === 'done'));
});

test('厚物は滴2：短打1回では乾かず、2回で乾く', () => {
  const m = measure('R', '.f.....');
  assert.equal(simulateMeasure(m, 't..', '...').result.flag, false);
  assert.equal(simulateMeasure(m, 'tt.', '...').result.flag, true);
  assert.equal(simulateMeasure(m, 'p1.', '...').result.flag, true);
});

test('開いたばさみは2拍目の打撃の後に飛ぶ。閉じたばさみは3拍目まで', () => {
  const open = measure('R', '.....SS');
  assert.equal(simulateMeasure(open, '...', '.p1').result.blown, 2);
  assert.equal(simulateMeasure(open, '...', 'p1.').result.flag, true);
  const closed = measure('R', '.....ss');
  assert.equal(simulateMeasure(closed, '...', '.p1').result.flag, true);
});

test('3拍目の追加は空き枠に入ってから打てる。3拍目の湯気は4拍目に安全に回収', () => {
  const m = measure('R', '.s.....', { add: { 6: 's' } });
  assert.equal(simulateMeasure(m, 'ph2', '...').result.flag, true);
  assert.equal(simulateMeasure(m, 'p1.', '...').result.blown, 1); // 7 に来た靴下が乾かず飛ぶ
});

test('同じ拍の左右は熱を合算し、一度だけ処理（ためを含めば湯気）', () => {
  const m = measure('R', '.....f.');
  // 左の1→3ため（熱2）と右の3拍目短打（熱1）が同時に6へ。合算で乾き、湯気→4拍目に回収
  const r = simulateMeasure(m, 'ph2', '..t');
  assert.equal(r.result.flag, true);
  const st = r.state.items[0];
  assert.equal(st.long, true);
});

test('第2曲の右風 A/B/C の全回収解は 7/2/3 通り、鏡配置も同数', () => {
  const P = song2Patterns();
  assert.equal(solveMeasure(P.A).length, 7);
  assert.equal(solveMeasure(P.B).length, 2);
  assert.equal(solveMeasure(P.C).length, 3);
  assert.equal(solveMeasure(P.a).length, 7);
  assert.equal(solveMeasure(P.b).length, 2);
  assert.equal(solveMeasure(P.c).length, 3);
  // B：左を1→3ため、右を1・2拍目で短打
  assert.ok(solveMeasure(P.B).some((s) => s.L === 'ph2' && s.R === 'tt.'));
  // C：両手を1→2で放す
  assert.ok(solveMeasure(P.C).some((s) => s.L === 'p1.' && s.R === 'p1.'));
});

test('設計の1分：Bで右を一拍ためると、助けた布団に湯気が立ち、左の雷で焦げる', () => {
  const r = simulateMeasure(song2Patterns().B, 'ph2', 'p1.');
  assert.equal(r.result.flag, false);
  assert.equal(r.result.burned, 1);
  // Cに同じ癖で入ると、7の靴下が先に飛ぶ
  const c = simulateMeasure(song2Patterns().C, 'ph2', 'tt.');
  assert.ok(c.result.blown >= 1);
});

test('全曲の全組に全回収解がある。印付きの組は柄と全回収を両立できる', () => {
  for (const song of SONGS) {
    song.chart.forEach((m, i) => {
      const sol = solveMeasure(m);
      assert.ok(sol.length > 0, `${song.name} 第${i + 1}組に解がない`);
      if (m.items.some((it) => it.mark)) assert.ok(sol.some((s) => s.motif), `${song.name} 第${i + 1}組で柄が取れない`);
    });
    assert.equal(song.chart.length, 60);
    assert.ok(song.chart.filter((m) => m.items.some((it) => it.mark)).length === 1);
  }
});

test('全曲で満点手順がある（おすすめ解を通すと60旗）', () => {
  for (const song of SONGS) {
    let run = newRun(song.id);
    song.chart.forEach((m, i) => {
      const b = bestSolution(m);
      run = recordMeasure(run, i, simulateMeasure(m, b.L, b.R).result);
    });
    const sum = runSummary(run);
    assert.equal(sum.flags, 60);
    assert.ok(sum.passed);
    assert.ok(sum.motif, `${song.name} の柄が取れない`);
  }
});

test('第1曲：9小節目の六枚を左の1→3ためで一撃6枚', () => {
  const m = songById(1).chart[8];
  const r = simulateMeasure(m, 'ph2', '...').result;
  assert.equal(r.flag, true);
  assert.equal(r.best.count, 6);
});

test('第2曲：固定入力では最大24旗以下、予告に応じれば60旗', () => {
  const song = songById(2);
  let max = 0;
  for (const L of ACTIONS) for (const R of ACTIONS) {
    max = Math.max(max, song.chart.filter((m) => simulateMeasure(m, L, R).result.flag).length);
  }
  assert.ok(max <= 24, `固定入力で ${max} 旗取れる`);
  assert.ok(max < song.need);
});

test('第2曲の印（右風Bの4・5・7）は、左の一撃でそろえると取れる。右を一拍ためると取れない', () => {
  const song = songById(2);
  const i = 6 + SONG2_MARK.set * 6 + 'bCaBcA'.indexOf('B');
  const m = song.chart[i];
  assert.ok(m.items.some((it) => it.mark));
  assert.equal(simulateMeasure(m, 'ph2', 'tt.').result.motif, true);
  assert.equal(simulateMeasure(m, 'ph2', 'p1.').result.motif, false);
});

test('鏡配置は枠と風と手を入れ替える', () => {
  const m = measure('R', '.ss....', { add: { 6: 's' } });
  const mm = mirror(m);
  assert.equal(mm.wind, 'L');
  assert.deepEqual(mm.items.map((it) => it.slot), [0, 4, 5]);
});

test('拍の判定：短打・一拍・二拍・空振り・4拍目・同じ拍の再打', () => {
  const B = [10, 10.625, 11.25, 11.875];
  const W = 0.14;
  assert.equal(judgeHand(B, [{ down: 10.02, up: 10.1 }], W).action, 't..');
  assert.equal(judgeHand(B, [{ down: 9.95, up: 10.6 }], W).action, 'p1.');
  assert.equal(judgeHand(B, [{ down: 10.0, up: 11.3 }], W).action, 'ph2');
  assert.equal(judgeHand(B, [{ down: 10.0, up: 10.6 }, { down: 11.25, up: 11.3 }], W).action, 'p1t');
  assert.equal(judgeHand(B, [{ down: 10.0, up: 10.05 }, { down: 10.62, up: 11.26 }], W).action, 'tp1');
  // 窓の間で離す → 空振り
  const mid = judgeHand(B, [{ down: 10.0, up: 10.95 }], W);
  assert.equal(mid.action, '...');
  assert.equal(mid.whiffs.length, 1);
  // 4拍目は新しい打撃なし
  assert.equal(judgeHand(B, [{ down: 11.88, up: 11.9 }], W).action, '...');
  // 離した拍に再打できない
  assert.equal(judgeHand(B, [{ down: 10.0, up: 10.62 }, { down: 10.64, up: 10.66 }], W).action, 'p1.');
  // 3拍目からのためは4拍目に届かない → 空振り
  assert.equal(judgeHand(B, [{ down: 11.25, up: 11.88 }], W).action, '...');
});

test('記録：失敗した組の一覧、一撃記録、共有文は実際の記録から作る', () => {
  const song = songById(1);
  let run = newRun(1);
  run = recordMeasure(run, 0, simulateMeasure(song.chart[0], '...', '...').result);
  run = recordMeasure(run, 8, simulateMeasure(song.chart[8], 'ph2', '...').result);
  const sum = runSummary(run);
  assert.deepEqual(sum.failed, [0]);
  assert.equal(sum.best.count, 6);
  assert.equal(sum.best.measure, 8);
  assert.match(shareText(song, { ...sum.best, beats: 2 }), /靴下6枚/);
});

test('同時打ちで一撃記録を二重に数えない', () => {
  const m = measure('R', '.sss.ss');
  const r = simulateMeasure(m, 'p1.', 'p1.').result;
  assert.equal(r.flag, true);
  assert.equal(r.best.count, 3);
});

test('newMeasure は元の配置を書き換えない', () => {
  const m = songById(1).chart[0];
  const before = JSON.stringify(m);
  let s = newMeasure(m); s = stepBeat(s, 1, { L: 't', R: '.' }).state; finishMeasure(s);
  assert.equal(JSON.stringify(m), before);
});
