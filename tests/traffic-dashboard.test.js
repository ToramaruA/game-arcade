// 集客ダッシュボード（通信はすべてモック。実 API は呼ばない）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  collect, render, readState, publish, checkIssue, main, mergeDaily, safePostUrl, escapeMd, MARKER, REPORT_ISSUE,
} from '../scripts/traffic-dashboard.mjs';
import { REPORT_TITLE } from '../scripts/analytics-report.mjs';

const host = 'game-arcade-bdt.pages.dev';
const games = [
  { slug: 'moonlit-lighthouse', title: '月下の灯台', listed: true },
  { slug: 'wind-garden', title: '風の庭', listed: true },
  { slug: 'hidden', title: '非公開', listed: false },
];
const NOW = '2026-12-16T21:47:00.000Z';
const CF = 'cf-secret-123'; const BUF = 'buffer-secret-456';
const row = (h, p, c, v) => ({ count: c, sum: { visits: v }, dimensions: { requestHost: h, requestPath: p } });

function mockFetch({ cf = 'ok', daily = 'ok', buffer = 'ok', dailyRows, metrics } = {}) {
  const seen = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push({ url, body });
    const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    if (url.includes('cloudflare')) {
      assert.equal(init.headers.Authorization, 'Bearer ' + CF);
      if (body.query.includes('byDate')) {
        if (daily !== 'ok') return { ok: false, status: 400, json: async () => ({ errors: [{ message: 'raw secret detail ' + CF }] }) };
        return ok({ viewer: { accounts: [{ byDate: dailyRows || [
          { count: 4, sum: { visits: 3 }, dimensions: { date: '2026-12-14', requestHost: host } },
          { count: 6, sum: { visits: 5 }, dimensions: { date: '2026-12-15', requestHost: host } },
          { count: 99, sum: { visits: 99 }, dimensions: { date: '2026-12-15', requestHost: 'preview.' + host } },
        ] }] } });
      }
      if (cf !== 'ok') return { ok: false, status: 503, json: async () => ({ result: 'raw cloudflare body' }) };
      const isCur = body.variables.start === '2026-12-09T00:00:00.000Z';
      return ok({ viewer: { accounts: [{
        byPath: isCur ? [row(host, '/', 3, 3), row(host, '/games/moonlit-lighthouse/', 7, 6), row('x.' + host, '/games/wind-garden/', 50, 50)] : [row(host, '/games/moonlit-lighthouse/', 2, 2)],
        byRef: isCur ? [
          { count: 4, dimensions: { requestHost: host, refererHost: 't.co' } },
          { count: 2, dimensions: { requestHost: host, refererHost: 'evil.com](javascript:alert(1))' } },
          { count: 1, dimensions: { requestHost: host, refererHost: null } },
        ] : [],
      }] } });
    }
    assert.equal(url, 'https://api.buffer.com');
    assert.equal(init.headers.Authorization, 'Bearer ' + BUF);
    assert.doesNotMatch(body.query, /mutation/i);
    if (buffer !== 'ok') return { ok: false, status: 500, json: async () => ({}) };
    if (body.query.includes('__type')) {
      if (body.variables.n) return ok({ __type: { fields: ['type', 'name', 'value', 'unit'].map((name) => ({ name })) } });
      return ok({ __type: { fields: ['id', 'text', 'status', 'sentAt', 'dueAt', 'metricsUpdatedAt', 'externalLink'].map((name) => ({ name, type: { kind: 'SCALAR', name: 'String' } }))
        .concat({ name: 'metrics', type: { kind: 'LIST', name: null, ofType: { kind: 'OBJECT', name: 'PostMetric' } } }) } });
    }
    if (body.query.includes('organizations')) return ok({ account: { organizations: [{ id: 'org1' }] } });
    if (body.query.includes('channels(')) return ok({ channels: [{ id: 'ch1', service: 'twitter' }] });
    if (body.query.includes('posts(')) {
      return ok({ posts: { edges: [
        { node: { id: 'p1', text: '灯台\nhttps://game-arcade-bdt.pages.dev/games/moonlit-lighthouse/', status: 'sent', sentAt: '2026-12-10T03:00:00Z',
          externalLink: 'https://x.com/arcade_test/status/1234567890', metricsUpdatedAt: '2026-12-15T00:00:00Z',
          metrics: metrics || [{ type: 'impressions', value: 120 }, { type: 'likes', value: 3 }, { type: 'link_clicks', value: 777 }, { type: 'clicks', value: 888 }, { type: 'engagement_rate', value: 0.5 }] } },
        { node: { id: 'p2', text: 'no url', status: 'sent', sentAt: null, dueAt: '2026-12-01T00:00:00Z', externalLink: 'javascript:alert(1)', metrics: [] } },
        { node: { id: 'p3', text: 'x', status: 'error', metrics: null } },
      ].map((e) => ({ node: e.node })), pageInfo: { hasNextPage: false } } });
    }
    throw new Error('unexpected');
  };
  return { fetchImpl, seen };
}

const base = { now: NOW, games, host, cfToken: CF, cfAccount: 'acc', bufferToken: BUF };

test('両方取れたとき：PV・日別・ゲーム別・流入元・X 投稿を、公開してよい値だけで出す', async () => {
  const { fetchImpl } = mockFetch();
  const { state, result } = await collect({ ...base, fetchImpl });
  assert.deepEqual([result.pv, result.x], [true, true]);
  const text = render({ state, games, now: NOW });
  assert.ok(text.startsWith(MARKER));
  assert.match(text, /集計期間：12\/9〜12\/15（直近7日・UTC の日付）/, '週次と同じ7日の期間');
  assert.match(text, /\*\*PV 10\*\*（前の7日 2、\+400%）/, 'プレビューのホストは数えない');
  assert.match(text, /\| 12\/15 \| 6 \| 5 \|/);
  assert.match(text, /\| 12\/10 \| 0 \| 0 \|/, '取れた期間で記録がない日は 0');
  assert.equal((text.match(/^\| 12\/\d+ \|/gm) || []).length, 14, '日別は14日分');
  assert.match(text, /\| 月下の灯台 \| 7 \| 2 \| 6 \|/);
  assert.match(text, /\| 風の庭 \| 0 \| 0 \| 0 \|/, '取れた結果の 0 は 0');
  assert.doesNotMatch(text, /非公開 \|/, 'listed:false は載せない');
  assert.match(text, /X からの流入.*PV 4　※投稿のクリック数とは別物/);
  assert.match(text, /- t\.co：4/);
  assert.match(text, /- その他：2/, '形のおかしい参照元は名前を出さずにまとめる');
  assert.doesNotMatch(text, /javascript:|evil\.com/);
  assert.match(text, /送信済み：2 件／配信失敗：1 件/);
  assert.match(text, /- 分析指標（表示・いいね・クリック等）：\*\*未取得\*\*（このダッシュボードでは取得しない。0 ではない。/);
  assert.match(text, /\| 2026-12-10 12:00 JST \| 月下の灯台 \| \[開く\]\(https:\/\/x\.com\/arcade_test\/status\/1234567890\) \|\n/);
  assert.match(text, /（予定時刻） \| （作品 URL なし） \| URL 取得不可 \|\n/);
  // 分析指標は、応答に入っていても出さない。鍵・投稿本文・内部 ID も出さない
  for (const secret of ['120', '777', '888', '0.5', CF, BUF, 'p1', 'org1', 'ch1', 'no url']) assert.ok(!text.includes(secret), secret);
  const st = JSON.stringify(readState(text));
  for (const secret of ['777', '888', CF, BUF, 'org1', 'ch1']) assert.ok(!st.includes(secret), 'state: ' + secret);
});

test('Cloudflare だけ失敗：X は更新し、PV は最後の成功値と日時を残して「失敗」と明示（0 にしない）', async () => {
  const first = await collect({ ...base, fetchImpl: mockFetch().fetchImpl });
  const prevBody = render({ state: first.state, games, now: NOW });
  const later = '2026-12-17T21:47:00.000Z';
  const { state, result } = await collect({ ...base, now: later, prevState: readState(prevBody), fetchImpl: mockFetch({ cf: 'fail', buffer: 'ok' }).fetchImpl });
  assert.deepEqual([result.pv, result.x, result.errors.pv], [false, true, 'HTTP 503']);
  const text = render({ state, games, now: later });
  assert.match(text, /⚠ \*\*PVの取得に失敗\*\*（2026-12-18 06:47 JST・HTTP 503）。下は最後に成功した 2026-12-17 06:47 JST の値/);
  assert.match(text, /\*\*PV 10\*\*/);
  assert.match(text, /## X の投稿（Buffer 経由）\n\n（取得：2026-12-18 06:47 JST）/);
  assert.doesNotMatch(text, /raw cloudflare body/);
});

test('Buffer だけ失敗：PV は更新し、X は「まだ取得できていない」（前の成功値がないとき）', async () => {
  const { state, result } = await collect({ ...base, fetchImpl: mockFetch({ buffer: 'fail' }).fetchImpl });
  assert.deepEqual([result.pv, result.x], [true, false]);
  const text = render({ state, games, now: NOW });
  assert.match(text, /⚠ \*\*X の投稿はまだ取得できていない\*\*（2026-12-17 06:47 JST・段階=account・HTTP 500）/, '失敗した段階と HTTP 状態を出す');
  assert.doesNotMatch(text, /送信済み：/);
  assert.match(text, /\*\*PV 10\*\*/);
});

test('鍵がないときは通信せずに「鍵が未設定」。両方だめでも本文は作れる', async () => {
  let calls = 0;
  const { state, result } = await collect({ ...base, cfToken: '', bufferToken: '', fetchImpl: async () => { calls++; } });
  assert.equal(calls, 0);
  assert.deepEqual(result.errors, { pv: '鍵が未設定', x: '段階=config・鍵が未設定' });
  const text = render({ state, games, now: NOW });
  assert.match(text, /PVはまだ取得できていない/);
});

test('日別だけ取れないとき：合計は出し、日別は「取得できなかった」。応答の中身は出さない', async () => {
  const { state, result } = await collect({ ...base, fetchImpl: mockFetch({ daily: 'fail' }).fetchImpl });
  assert.equal(result.pv, true);
  assert.equal(result.errors.daily, 'API がエラーを返した');
  const text = render({ state, games, now: NOW });
  assert.match(text, /日別の値は取得できなかった/);
  assert.ok(!text.includes(CF));
});

test('同じ日の値があとから変わったら記録する（期間・集計の食い違いの調査用）', async () => {
  const prev = { pv: { days: { '2026-12-14': { pv: 1, visits: 1 }, '2026-10-01': { pv: 5, visits: 5 } } } };
  const { state } = await collect({ ...base, prevState: prev, fetchImpl: mockFetch().fetchImpl });
  assert.deepEqual(state.pv.changed, [{ date: '2026-12-14', before: 1, after: 4 }]);
  assert.ok(!('2026-10-01' in state.pv.days), '古い日は捨てる');
  assert.match(render({ state, games, now: NOW }), /前回の取得から値が変わった日：12\/14 1→4/);
  assert.deepEqual(mergeDaily({ bad: { pv: 1 } }, {}, NOW).days, {});
});

test('X の通常取得は metrics と metricsUpdatedAt を、スキーマにあっても問い合わせない（#142）', async () => {
  const { fetchImpl, seen } = mockFetch();
  const { state } = await collect({ ...base, fetchImpl });
  const posts = seen.filter((c) => c.body.query?.includes('posts('));
  assert.equal(posts.length, 1, '読み直しなしの1回');
  for (const c of posts) assert.doesNotMatch(c.body.query, /metrics/);
  assert.match(posts[0].body.query, /node \{ id text /, '土台は id・text');
  assert.equal(seen.filter((c) => c.body.variables?.n).length, 0, '指標の型も調べない');
  assert.ok(!JSON.stringify(state.x).includes('metric'), '状態にも指標を持たない');
});

test('前の版の状態に指標が残っていても、本文には出さない', () => {
  const state = { pv: {}, x: { ok: true, at: NOW, last: { byStatus: { sent: 1 }, sent: 1, failed: 0, totals: { impressions: 120 }, withMetrics: 1, complete: true,
    rows: [{ at: NOW, slug: 'moonlit-lighthouse', url: null, metrics: { impressions: 120 } }], partial: [{ part: 'metrics', reason: '段階=metrics' }] } } };
  const text = render({ state, games, now: NOW });
  assert.doesNotMatch(text, /120|段階=metrics/);
  assert.match(text, /\*\*未取得\*\*/);
});

test('外部の値の検査：投稿 URL は x.com/twitter.com の status だけ、Markdown は無害化', () => {
  assert.equal(safePostUrl('https://x.com/a_b/status/123'), 'https://x.com/a_b/status/123');
  for (const u of ['http://x.com/a/status/1', 'https://x.com.evil/a/status/1', 'https://x.com/a/status/1)', 'javascript:1', 123]) assert.equal(safePostUrl(u), null);
  assert.equal(escapeMd('a|b](x)<img>@user'), 'a\\|b\\]\\(x\\)&lt;img&gt;\\@user');
});

test('本文の隠し状態が書き換えられても、URL・数値・日付は描画の前に検査する', () => {
  const state = { pv: { ok: true, at: NOW, last: { start: NOW, end: NOW, pv: '<b>1</b>', visits: 1, top: 0, prevPv: 0, prevVisits: 0, games: [], refs: [], refsOther: 0, xPv: 0,
    daily: { '<x>': { pv: 1, visits: 1 } } }, changed: [{ date: '](javascript:1)', before: 1, after: 2 }] },
  x: { ok: true, at: NOW, last: { byStatus: {}, sent: 1, failed: 0, withMetrics: 0, totals: {}, complete: true,
    rows: [{ at: NOW, slug: null, url: 'javascript:alert(1)', metrics: null }] } } };
  const text = render({ state, games, now: NOW });
  assert.doesNotMatch(text, /javascript:|<b>|<x>/);
  assert.match(text, /URL 取得不可/);
});

test('状態の読み込み：壊れていても止まらない', () => {
  assert.deepEqual(readState('no state'), {});
  assert.deepEqual(readState('<!-- traffic-dashboard-state:!!! -->'), {});
  assert.deepEqual(readState('<!-- traffic-dashboard-state:' + Buffer.from('[1]').toString('base64') + ' -->'), {});
});

test('更新するのは決まった Issue #100 だけ（番号・題名・作成者・印・open を確認）', async () => {
  const good = { number: REPORT_ISSUE, state: 'open', title: REPORT_TITLE, user: { login: 'github-actions[bot]' }, body: 'ゲームのアクセス数のまとめを、毎週月曜の朝にここへコメントします。' };
  assert.doesNotThrow(() => checkIssue(good));
  assert.doesNotThrow(() => checkIssue({ ...good, body: MARKER + '\n…' }));
  for (const change of [{ number: 101 }, { state: 'closed' }, { title: 'other' }, { user: { login: 'someone' } }, { pull_request: {} }, { body: 'hand written' }]) {
    assert.throws(() => checkIssue({ ...good, ...change }), /identity/, JSON.stringify(change));
  }
  const calls = [];
  const api = async (method, path, body) => { calls.push([method, path]); return method === 'GET' ? good : {}; };
  await publish({ api, build: async () => MARKER + 'x' });
  assert.deepEqual(calls, [['GET', '/repos/ToramaruA/game-arcade/issues/100'], ['PATCH', '/repos/ToramaruA/game-arcade/issues/100']]);
  const bad = async (method) => { calls.push([method]); return { ...good, title: 'x' }; };
  calls.length = 0;
  await assert.rejects(publish({ api: bad, build: async () => '' }));
  assert.deepEqual(calls, [['GET']], '確認に失敗したら書き込まない');
});

test('main 以外・別リポジトリでは書き込まない', async () => {
  for (const env of [{ GITHUB_REPOSITORY: 'other/repo', GITHUB_REF: 'refs/heads/main', GITHUB_TOKEN: 't' },
    { GITHUB_REPOSITORY: 'ToramaruA/game-arcade', GITHUB_REF: 'refs/heads/feature', GITHUB_TOKEN: 't' }]) {
    await assert.rejects(main(env, ['node', 'x']), /Runs only/);
  }
});

test('ワークフロー：毎日1回（週次と別時刻）・main 限定・権限は最小・週次と同じ concurrency', () => {
  const yml = readFileSync(new URL('../.github/workflows/traffic-dashboard.yml', import.meta.url), 'utf8');
  const weekly = readFileSync(new URL('../.github/workflows/analytics-report.yml', import.meta.url), 'utf8');
  assert.match(yml, /cron: '47 21 \* \* \*'/);
  assert.notEqual(/cron: '([^']+)'/.exec(yml)[1], /cron: '([^']+)'/.exec(weekly)[1]);
  assert.match(yml, /github\.ref == 'refs\/heads\/main'/);
  assert.match(yml, /permissions:\n  contents: read\n  issues: write\n\n/);
  assert.match(yml, /group: access-report/);
  assert.match(weekly, /group: access-report/);
  assert.doesNotMatch(yml, /GITHUB_STEP_SUMMARY|upload-artifact|pull_request|push:/);
});
