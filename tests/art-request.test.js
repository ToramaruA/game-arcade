import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  productionRequest, findGameIssue, parseArtPlan, missingArt, relayPayload, relayBody, alreadyRelayed, noticeBody, RELAY, NOTICE,
} from '../scripts/art-request-core.mjs';

const owner = { login: 'ToramaruA' };
const fix = (title, extra = {}) => ({ number: 140, title, state: 'open', user: owner, ...extra });

test('本制作へ の [FIX] だけを拾う（オーナーが開いた open な Issue）', () => {
  assert.equal(productionRequest(fix('[FIX] スイーツ相撲：本制作へ')), 'スイーツ相撲');
  assert.equal(productionRequest(fix('[FIX] スイーツ相撲：本制作へ（絵が届いた）')), 'スイーツ相撲');
  assert.equal(productionRequest(fix('[FIX] スイーツ相撲:本制作へ')), 'スイーツ相撲');
  assert.equal(productionRequest(fix('[FIX] スイーツ相撲：かわすを丸に')), null);
  assert.equal(productionRequest(fix('[FIX] スイーツ相撲：本制作へ', { user: { login: 'someone' } })), null);
  assert.equal(productionRequest(fix('[FIX] スイーツ相撲：本制作へ', { state: 'closed' })), null);
  assert.equal(productionRequest(fix('[FIX] スイーツ相撲：本制作へ', { pull_request: {} })), null);
  assert.equal(productionRequest(fix('[GAME] スイーツ相撲：本制作へ')), null);
});

test('[GAME] Issue をゲーム名で1件に決める（PR や他人の Issue、2件以上は選ばない）', () => {
  const g = { number: 128, title: '[GAME] スイーツ相撲：よくばり大一番', state: 'open', user: owner };
  const pr = { number: 129, title: '[GAME] スイーツ相撲：よくばり大一番（試作）', state: 'open', user: owner, pull_request: {} };
  assert.equal(findGameIssue('スイーツ相撲', [g, pr]).number, 128);
  assert.equal(findGameIssue('雨の街', [g, pr]), null);
  assert.equal(findGameIssue('スイーツ相撲', [g, { ...g, number: 200 }]), null, '2件以上なら決めない');
  assert.equal(findGameIssue('スイーツ相撲', [{ ...g, user: { login: 'x' } }]), null);
});

const body = `## slug
sweets-sumo

## 絵の素材
ブランチ art/sweets-sumo の art/sweets-sumo/ から取得。
- sheet-mochi.png 食卓の力士。
- prop-sweets.png 3列2段。

### 本制作で描く絵
- prop-sweets-extra.png 3〜12で追加する6点。
- icon-belts.png 帯コレクション用。

## 公式Xの告知素材
- promo/x-main.png
`;

test('「本制作で描く絵」の一覧と slug を読む（1回目の絵や告知素材は混ぜない）', () => {
  assert.deepEqual(parseArtPlan(body), { slug: 'sweets-sumo', files: ['prop-sweets-extra.png', 'icon-belts.png'] });
  assert.equal(parseArtPlan('## slug\nx\n\n## 絵の素材\n- a.png'), null, '一覧がない古い Issue');
});

test('ブランチにない絵だけを「足りない」とする', () => {
  const plan = parseArtPlan(body);
  assert.deepEqual(missingArt(plan, ['art/sweets-sumo/sheet-mochi.png', 'art/sweets-sumo/icon-belts.png']), ['prop-sweets-extra.png']);
  assert.deepEqual(missingArt(plan, ['art/sweets-sumo/prop-sweets-extra.png', 'art/sweets-sumo/icon-belts.png']), []);
  assert.deepEqual(missingArt(plan, ['art/other/prop-sweets-extra.png']), ['prop-sweets-extra.png', 'icon-belts.png'], '別のゲームの絵は数えない');
});

test('PR #70 への依頼は JSON のメタデータだけ。同じ [FIX] の依頼は二重に出さない', () => {
  const p = relayPayload({ fixIssue: 140, gameIssue: 128, slug: 'sweets-sumo', missing: ['icon-belts.png'] });
  const b = relayBody(p);
  assert.ok(b.startsWith(RELAY + '\n'));
  // 2026-12-17（#144）：中央管理と同じ依頼 ID・種類・配送回数を足した。既存の項目はそのまま
  assert.deepEqual(JSON.parse(b.slice(RELAY.length + 1)), { schema_version: 1, request_id: 'art:fix140:game128:sweets-sumo:cfe7e6abc6db', type: 'art', attempt: 1,
    source_issue: 140, game_issue: 128, slug: 'sweets-sumo', missing: ['icon-belts.png'] });
  const bot = { login: 'github-actions[bot]' };
  assert.equal(alreadyRelayed([{ user: bot, body: b }], 140), true);
  assert.equal(alreadyRelayed([{ user: bot, body: b }], 141), false);
  assert.equal(alreadyRelayed([{ user: owner, body: b }], 140), false, '人のコメントは数えない');
  assert.equal(alreadyRelayed([{ user: bot, body: RELAY + '\n{壊れた' }], 140), false);
  const n = noticeBody({ gameIssue: 128, slug: 'sweets-sumo', missing: ['icon-belts.png'] });
  assert.ok(n.startsWith(NOTICE) && n.includes('icon-belts.png') && n.includes('#128'));
});

test('ワークフローは main のコードで、オーナーの「本制作へ」の [FIX] だけで動く', () => {
  const y = fs.readFileSync('.github/workflows/art-request.yml', 'utf8');
  assert.match(y, /types: \[opened\]/);
  assert.match(y, /github\.event\.issue\.user\.login == 'ToramaruA'/);
  assert.match(y, /startsWith\(github\.event\.issue\.title, '\[FIX\] '\)/);
  assert.match(y, /contains\(github\.event\.issue\.title, '本制作へ'\)/);
  assert.match(y, /ref: refs\/heads\/main/);
  assert.match(y, /persist-credentials: false/);
  assert.doesNotMatch(y, /pull_request_target/);
});
