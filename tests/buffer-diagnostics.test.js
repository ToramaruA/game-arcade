// Buffer 取得の段階別診断と、任意項目の失敗を個別に扱う読み直し（通信はすべてモック。実 API は呼ばない）
import test from 'node:test';
import assert from 'node:assert/strict';
import { gqlErrorInfo, describeBufferError, discoverPostFields, makeClient, readXHistory, run } from '../scripts/x-metrics-report.mjs';
import { collect, render, dailyGap } from '../scripts/traffic-dashboard.mjs';

const TOKEN = 'buffer-secret-456';
const NOW = '2026-12-16T21:47:00.000Z';
const games = [{ slug: 'moonlit-lighthouse', title: '月下の灯台', listed: true }];
const RAW = 'raw-detail-org-ACME-9f3k'; // 応答の原文に入っていても、外に出てはいけない文字列
const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
const gqlError = (message, code = 'GRAPHQL_VALIDATION_FAILED', path) => ({ ok: true, status: 200, json: async () => ({ errors: [{ message, extensions: { code }, path }] }) });
const leaf = (name) => ({ name, args: [], type: { kind: 'SCALAR', name: 'String' } });
const POST_FIELDS = ['id', 'text', 'status', 'sentAt', 'dueAt', 'metricsUpdatedAt', 'externalLink'].map(leaf)
  .concat({ name: 'metrics', args: [], type: { kind: 'LIST', name: null, ofType: { kind: 'NON_NULL', name: null, ofType: { kind: 'OBJECT', name: 'PostMetric' } } } });
const NODE = { id: 'p1', text: '灯台\nhttps://game-arcade-bdt.pages.dev/games/moonlit-lighthouse/', status: 'sent', sentAt: '2026-12-10T03:00:00Z',
  externalLink: 'https://x.com/arcade_test/status/1234567890', metrics: [{ type: 'impressions', value: 120 }, { type: 'link_clicks', value: 777 }] };

// reject(query) が値を返したら、その応答にする（段階ごとの失敗を作る）
function mockBuffer({ reject = () => null, postFields = POST_FIELDS } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const { query, variables } = JSON.parse(init.body);
    calls.push(query);
    assert.equal(url, 'https://api.buffer.com');
    assert.doesNotMatch(query, /mutation|subscription/i, '読み取りだけ');
    const r = reject(query, variables);
    if (r) return typeof r === 'function' ? r() : r;
    if (query.includes('__type')) {
      if (variables.n) return ok({ __type: { fields: ['type', 'name', 'value', 'unit'].map(leaf) } });
      return ok({ __type: { fields: postFields } });
    }
    if (query.includes('organizations')) return ok({ account: { organizations: [{ id: 'org1' }] } });
    if (query.includes('channels(')) return ok({ channels: [{ id: 'ch1', service: 'twitter' }] });
    if (query.includes('posts(')) {
      const node = {};
      for (const k of Object.keys(NODE)) if (new RegExp('\\b' + k + '\\b').test(query.split('node {')[1])) node[k] = NODE[k];
      return ok({ posts: { edges: [{ node }], pageInfo: { hasNextPage: false } } });
    }
    throw new Error('unexpected');
  };
  return { fetchImpl, calls };
}
const xCollect = (fetchImpl) => collect({ now: NOW, games, host: 'h', cfToken: '', cfAccount: '', bufferToken: TOKEN, fetchImpl });
const noLeak = (text) => { for (const s of [RAW, TOKEN, 'org1', 'ch1', 'p1', '777']) assert.ok(!text.includes(s), s); };

test('指標（metrics）だけ合わないとき：投稿履歴は読み、指標は「取得に失敗」と個別に出す（0 にしない）', async () => {
  const { fetchImpl, calls } = mockBuffer({ reject: (q) => q.includes('posts(') && q.includes('metrics {') && gqlError(`Cannot query field "value" on type "PostMetric". ${RAW}`) });
  const { state, result } = await xCollect(fetchImpl);
  assert.equal(result.x, true);
  assert.equal(state.x.last.sent, 1);
  assert.deepEqual(state.x.last.rows[0].metrics, null);
  assert.equal(state.x.last.rows[0].url, NODE.externalLink, '指標以外の項目は読めている');
  assert.match(result.xPartial[0], /^metrics: 段階=metrics・HTTP 200・GraphQL GRAPHQL_VALIDATION_FAILED・分類 unknown_field・項目 value$/);
  const text = render({ state, games, now: NOW });
  assert.match(text, /公開されている数値.*：取得に失敗（段階=metrics・.*）。0 ではない/);
  assert.match(text, /取得不可・未更新/);
  assert.doesNotMatch(text, /表示 0|いいね 0/);
  noLeak(text); noLeak(result.xPartial.join('\n'));
  assert.equal(calls.filter((q) => q.includes('posts(')).length, 2, '指標を外して1回だけ読み直す');
  assert.match(state.x.last.rows[0].at, /^2026-12-10/, 'sentAt は外さない');
});

test('任意項目（externalLink 等）も合わないとき：id・text・status だけで読み、件数は出す', async () => {
  const { fetchImpl } = mockBuffer({ reject: (q) => q.includes('posts(') && /externalLink/.test(q) && gqlError(`Cannot query field "externalLink" on type "Post". ${RAW}`) });
  const { state, result } = await xCollect(fetchImpl);
  assert.equal(result.x, true);
  assert.deepEqual(state.x.last.partial.map((p) => p.part), ['optional_fields'], '名指しされた externalLink だけ外し、指標は読む');
  assert.equal(state.x.last.sent, 1);
  assert.equal(state.x.last.withMetrics, 1);
  const text = render({ state, games, now: NOW });
  assert.match(text, /送信済み：1 件/);
  assert.match(text, /⚠ 任意項目の取得を外して読み直した（段階=optional\\_fields・.*項目 externalLink\/Post）/);
  assert.match(text, /表示 120（数値が取れた投稿 1 件の合計）/);
  assert.match(text, /URL 取得不可/);
  noLeak(text);
});

test('指標と任意項目の両方が合わないとき：両方を個別に「取得に失敗」とし、投稿履歴は読む', async () => {
  const { fetchImpl } = mockBuffer({ reject: (q) => q.includes('posts(') && (/externalLink/.test(q) || q.includes('metrics {')) &&
    gqlError(/externalLink/.test(q) ? 'Cannot query field "externalLink" on type "Post".' : 'Cannot query field "metrics" on type "Post".') });
  const { state, result } = await xCollect(fetchImpl);
  assert.equal(result.x, true);
  assert.deepEqual(state.x.last.partial.map((p) => p.part).sort(), ['metrics', 'optional_fields']);
  assert.match(state.x.last.metricsError, /項目 metrics/, '指標の失敗理由は、指標を名指ししたエラーのもの');
  assert.match(state.x.last.rows[0].at, /^2026-12-10/, 'externalLink だけ外し、sentAt は読む');
});

test('status も読めないとき：投稿の総数だけ出し、送信済み・失敗の件数は「取得不可」（0 にしない）', async () => {
  const { fetchImpl } = mockBuffer({ reject: (q) => q.includes('posts(') && /\bstatus\b/.test(q.split('node {')[1]) && gqlError('Cannot query field "status" on type "Post".') });
  const { state, result } = await xCollect(fetchImpl);
  assert.equal(result.x, true);
  const text = render({ state, games, now: NOW });
  assert.match(text, /- 投稿：1 件（状態 status を読めなかったため、送信済み・配信失敗の件数は取得不可。0 ではない）/);
  assert.doesNotMatch(text, /送信済み：0|配信失敗：0/);
});

test('必須の投稿履歴（id・text）も読めないときだけ失敗。段階・分類を出し、原文は出さない', async () => {
  const { fetchImpl, calls } = mockBuffer({ reject: (q) => q.includes('posts(') && gqlError(`Rate limit exceeded for ${RAW}`, 'RATE_LIMIT_EXCEEDED', ['posts']) });
  const { state, result } = await xCollect(fetchImpl);
  assert.equal(result.x, false);
  assert.equal(result.errors.x, '段階=posts・HTTP 200・GraphQL RATE_LIMIT_EXCEEDED・分類 rate_limited・位置 posts');
  assert.equal(calls.filter((q) => q.includes('posts(')).length, 1, 'レート制限は項目のせいにせず、読み直さない');
  noLeak(render({ state, games, now: NOW }));
});

test('段階ごとの失敗：接続・認証／チャンネル一覧／チャンネル選択／通信／タイムアウト', async () => {
  const cases = [
    [(q) => q.includes('organizations') && { ok: false, status: 401, json: async () => ({ errors: [{ message: RAW, extensions: { code: 'UNAUTHENTICATED' } }] }) },
      '段階=account・HTTP 401・GraphQL UNAUTHENTICATED・分類 unclassified'],
    [(q) => q.includes('channels(') && gqlError('Unknown argument "foo" on field "Query.channels".', 'GRAPHQL_VALIDATION_FAILED'),
      '段階=channels・HTTP 200・GraphQL GRAPHQL_VALIDATION_FAILED・分類 unknown_argument'],
    [(q) => q.includes('channels(') && ok({ channels: [] }), '段階=channel_select・X チャンネルが 0 件（1 件でない）'],
    [(q) => q.includes('organizations') && (() => { throw new TypeError('fetch failed ' + RAW); }), '段階=account・通信できない'],
    [(q) => q.includes('organizations') && (() => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }), '段階=account・タイムアウト'],
    [(q) => q.includes('organizations') && { ok: true, status: 200, json: async () => { throw new SyntaxError(RAW); } }, '段階=account・応答の形が想定外・HTTP 200'],
  ];
  for (const [reject, expected] of cases) {
    const { result } = await xCollect(mockBuffer({ reject }).fetchImpl);
    assert.equal(result.errors.x, expected);
  }
});

test('スキーマ照会：オブジェクト型・必須引数の項目は選ばない。照会が拒否されたら公式例の項目で読む', async () => {
  const fields = POST_FIELDS.map((f) => (f.name === 'externalLink' ? { ...f, type: { kind: 'OBJECT', name: 'Link' } } : f.name === 'sentAt' ? { ...f, args: [{ type: { kind: 'NON_NULL' }, defaultValue: null }] } : f));
  const q = makeClient(TOKEN, mockBuffer({ postFields: fields }).fetchImpl);
  const found = await discoverPostFields(q);
  assert.deepEqual(found.scalars, ['status', 'dueAt', 'metricsUpdatedAt']);
  assert.deepEqual(found.metrics, ['type', 'name', 'value', 'unit']);
  const denied = makeClient(TOKEN, mockBuffer({ reject: (q2) => q2.includes('__type') && gqlError('GraphQL introspection is not allowed ' + RAW, 'FORBIDDEN') }).fetchImpl);
  const fb = await discoverPostFields(denied);
  assert.equal(fb.introspected, false);
  assert.equal(fb.schemaError, '段階=schema・HTTP 200・GraphQL FORBIDDEN・分類 introspection_disabled');
});

test('手動の読み取りレポートも同じ読み直しを使い、失敗は診断だけをログに出す', async () => {
  const { fetchImpl } = mockBuffer({ reject: (q) => q.includes('posts(') && q.includes('metrics {') && gqlError(`Cannot query field "metrics" on type "Post". ${RAW}`) });
  const { text, failed } = await run({ token: TOKEN, fetchImpl, games });
  assert.equal(failed[0].part, 'metrics');
  assert.match(text, /### 取得できなかった項目（診断）\n\n- 外して読み直した項目（指標（metrics）の取得）：段階=metrics・/);
  assert.ok(!text.includes(RAW));
  const h = await readXHistory(makeClient(TOKEN, mockBuffer().fetchImpl));
  assert.deepEqual(h.failed, [], '全部合うときは読み直さない');
});

test('診断の文字列は許可リストだけ：未知のコード・項目名・位置は伏せる', () => {
  const info = gqlErrorInfo([{ message: 'Cannot query field "secretOrgName" on type "Post". Did you mean "sentAt"?', extensions: { code: 'ACME_INTERNAL_42' }, path: ['posts', 'edges', 0, 'privateThing'] }]);
  assert.deepEqual(info, { codes: ['OTHER'], classes: ['unknown_field'], names: ['Post', 'sentAt'], paths: ['posts.edges.#.?'] });
  assert.equal(describeBufferError(new Error(RAW)), '段階=unknown・処理の失敗');
  assert.equal(describeBufferError(Object.assign(new Error(RAW), { stage: 'evil<script>' })), '段階=unknown・処理の失敗');
});

test('日別 PV の合計が期間 PV と一致しないときは、その旨を表示する（原因は断定しない）', () => {
  const daily = {}; const days = ['09', '10', '11', '12', '13', '14', '15'];
  days.forEach((d, i) => { daily['2026-12-' + d] = { pv: [5, 5, 5, 5, 5, 5, 10][i], visits: 1 }; });
  const pv = { start: '2026-12-09T00:00:00.000Z', end: '2026-12-15T23:59:59.000Z', pv: 35, visits: 9, top: 1, prevPv: 30, prevVisits: 8, games: [], refs: [], refsOther: 0, xPv: 0, daily };
  assert.deepEqual(dailyGap(pv), { sum: 40, days: 7 });
  const text = render({ state: { pv: { ok: true, at: NOW, last: pv }, x: {} }, games, now: NOW });
  assert.match(text, /ℹ 集計期間（12\/9〜12\/15）の日別 PV の合計は 40 で、上の期間 PV 35 と一致しない（差 \+5）。.*原因は未確定/);
  assert.equal(dailyGap({ ...pv, pv: 40 }), null, '一致すれば出さない');
  assert.equal(dailyGap({ ...pv, daily: { '2026-12-15': { pv: 1 } } }), null, '日別が欠けていれば比べない');
});

test('検証エラーが HTTP 400 で返っても、名指しされた項目だけ外して読み直す。status だけ合わないときは sentAt 等を残す', async () => {
  const { fetchImpl } = mockBuffer({ reject: (q) => q.includes('posts(') && /\bstatus\b/.test(q.split('node {')[1]) &&
    { ok: false, status: 400, json: async () => ({ errors: [{ message: 'Cannot query field "status" on type "Post".', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] }) } });
  const { state, result } = await xCollect(fetchImpl);
  assert.equal(result.x, true);
  assert.deepEqual(state.x.last.partial.map((p) => p.part), ['status']);
  assert.match(state.x.last.partial[0].reason, /^段階=status・HTTP 400・GraphQL GRAPHQL_VALIDATION_FAILED・分類 unknown_field・項目 status/);
  assert.equal(state.x.last.rows[0].url, NODE.externalLink);
  assert.equal(state.x.last.sent, null);
});
