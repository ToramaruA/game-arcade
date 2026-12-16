// 集客ダッシュボード：Issue #100「[REPORT] アクセスの記録」の本文を、最新の値で上書きする（1日1回）。
// - PV：Cloudflare Web Analytics（週次レポート scripts/analytics-report.mjs と同じ集計定義・期間・対象ホスト）
// - X：Buffer の投稿（読み取りのみ。scripts/x-metrics-report.mjs の読み取り処理を使う）
// 公開 Issue なので、出すのは公開して問題ない値だけ（PV 集計・X 上で誰でも見られる投稿の数値）。
// クリックなどの非公開指標・アカウント情報・鍵・API の応答そのものは、本文にもログにも出さない。
// 片方の取得に失敗しても、もう片方は更新する。失敗した側は最後に成功した値と日時を残し、0 と区別して表示する。
// 週次コメント（analytics-report.mjs）は今までどおり。この処理はコメントを増やさない。
// 使い方（GitHub Actions・main のみ）:
//   CF_ANALYTICS_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... BUFFER_API_KEY=... GITHUB_TOKEN=... node scripts/traffic-dashboard.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_URL } from './config.js';
import { REPORT_TITLE, windows, summarize, cf } from './analytics-report.mjs';
import { makeClient, readXHistory, publicMetricKey, describeBufferError, STAGES } from './x-metrics-report.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = 'ToramaruA/game-arcade';
export const REPORT_ISSUE = 100;
export const MARKER = '<!-- traffic-dashboard:v1 -->';
const STATE_RE = /<!-- traffic-dashboard-state:([A-Za-z0-9+/=]*) -->/;
const BOT = 'github-actions[bot]';
const INTRO_PREFIX = 'ゲームのアクセス数のまとめを、毎週月曜の朝に';
const DAY = 86400000;
const KEEP_DAYS = 35;
const X_ROWS = 20;
const BUFFER_ANALYTICS_URL = 'https://publish.buffer.com/';

export const DAILY_QUERY = `query Daily($account: string!, $start: Time!, $end: Time!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      byDate: rumPageloadEventsAdaptiveGroups(limit: 1000, filter: { datetime_geq: $start, datetime_leq: $end }, orderBy: [date_ASC]) {
        count
        sum { visits }
        dimensions { date requestHost }
      }
    }
  }
}`;

export const METRIC_LABELS = { impressions: '表示', likes: 'いいね', reposts: 'リポスト', replies: '返信', quotes: '引用', bookmarks: 'ブックマーク' };
const X_HOSTS = new Set(['x.com', 't.co', 'twitter.com', 'mobile.twitter.com', 'mobile.x.com']);
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;
const DATE = /^\d{4}-\d\d-\d\d$/;
const POST_URL = /^https:\/\/(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/\d{1,25}$/;
const SLUG_IN_URL = /\/games\/([a-z0-9]+(?:-[a-z0-9]+)*)\//;

// ---- 値の検査とエスケープ（外部から来た値は、決まった形のものだけ通す） ----
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const iso = (v) => (typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
export const safeHost = (h) => (typeof h === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,62}\.)*[a-z0-9-]{1,63}$/i.test(h) && h.length <= 100 ? h.toLowerCase() : null);
export const safePostUrl = (u) => (typeof u === 'string' && POST_URL.test(u) ? u : null);
export function escapeMd(s) {
  return String(s ?? '').replace(/[\r\n\u0000-\u001f]/g, ' ').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
    .replace(/[\\`*_{}[\]()#+!|~@]/g, '\\$&').slice(0, 120);
}
const fmt = (n) => (num(n) == null ? '—' : n.toLocaleString('ja-JP'));
const diff = (a, b) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%` : a ? '新規' : '±0');
const md = (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
export function jst(isoText) {
  if (!isoText) return '—';
  const d = new Date(Date.parse(isoText) + 9 * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} JST`;
}

// ---- 失敗の種類（API の応答本文・鍵は出さない） ----
export function failureKind(error) {
  const msg = String(error?.message || '');
  if (/secret (?:is )?missing/i.test(msg)) return '鍵が未設定';
  const m = /HTTP (\d{3})/.exec(msg);
  if (m) return `HTTP ${m[1]}`;
  if (/Exactly one X channel/.test(String(error?.message || ''))) return 'X のチャンネルが1つに決まらない';
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'タイムアウト';
  if (error?.graphql || /GraphQL|解析データ/.test(String(error?.message || ''))) return 'API がエラーを返した';
  return '通信または処理の失敗';
}

// ---- PV（Cloudflare） ----
export function dailySeries(data, host) {
  const rows = data?.viewer?.accounts?.[0]?.byDate || [];
  const days = {};
  for (const r of rows) {
    if (r?.dimensions?.requestHost !== host || !DATE.test(r?.dimensions?.date || '')) continue;
    const d = days[r.dimensions.date] ||= { pv: 0, visits: 0 };
    d.pv += num(r.count) || 0; d.visits += num(r.sum?.visits) || 0;
  }
  return days;
}

// 公開してよい形に整えた PV の記録（ここで作ったものだけが本文と状態に入る）
export function pvRecord({ cur, prev, win, daily, games }) {
  const listed = games.filter((g) => g.listed !== false);
  const prevPv = Object.fromEntries(prev.games.map((g) => [g.slug, g.pv]));
  const curBy = Object.fromEntries(cur.games.map((g) => [g.slug, g]));
  const perGame = listed.map((g) => ({ slug: g.slug, pv: curBy[g.slug]?.pv || 0, visits: curBy[g.slug]?.visits || 0, prevPv: prevPv[g.slug] || 0 }))
    .sort((a, b) => b.pv - a.pv || a.slug.localeCompare(b.slug));
  const refs = [];
  let other = 0; let xPv = 0;
  for (const [h, n] of cur.refs) {
    if (X_HOSTS.has(h)) xPv += n;
    const host = h === '（直接・不明）' ? h : safeHost(h);
    if (host && refs.length < 10) refs.push([host, n]); else other += n;
  }
  return {
    start: win.cur.start.toISOString(), end: win.cur.end.toISOString(),
    pv: cur.pv, visits: cur.visits, top: cur.top, prevPv: prev.pv, prevVisits: prev.visits,
    games: perGame, refs, refsOther: other, xPv, daily: daily || null,
  };
}

// ---- X（Buffer。公開されている数値だけ） ----
export function xRecord({ posts, complete, games, now, fields = null, failed = [] }) {
  const titles = new Set(games.map((g) => g.slug));
  // status を読めなかったときは、送信済み・失敗の件数を出さない（0 と区別する）
  const statusKnown = !fields || fields.scalars.includes('status');
  const metricsFailed = failed.find((f) => f.part === 'metrics') || null;
  const byStatus = {};
  const rows = [];
  for (const p of posts) {
    const status = typeof p.status === 'string' && /^[a-z_]{1,20}$/i.test(p.status) ? p.status.toLowerCase() : 'unknown';
    byStatus[status] = (byStatus[status] || 0) + 1;
    if (statusKnown && status !== 'sent') continue;
    const slug = SLUG_IN_URL.exec(String(p.text || ''))?.[1];
    const metrics = {};
    let hasMetrics = false;
    for (const m of Array.isArray(p.metrics) ? p.metrics : []) {
      const key = publicMetricKey(m);
      const v = num(typeof m?.value === 'string' && m.value !== '' ? Number(m.value) : m?.value);
      if (key && v != null && !(key in metrics)) { metrics[key] = v; hasMetrics = true; }
    }
    rows.push({
      at: iso(p.sentAt), due: iso(p.dueAt), slug: slug && titles.has(slug) ? slug : null,
      url: safePostUrl(p.externalLink), metrics: hasMetrics ? metrics : null, metricsAt: iso(p.metricsUpdatedAt),
    });
  }
  rows.sort((a, b) => String(b.at || b.due || '').localeCompare(String(a.at || a.due || '')));
  const totals = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.metrics || {})) totals[k] = (totals[k] || 0) + v;
  return { byStatus: statusKnown ? byStatus : null, sent: statusKnown ? rows.length : null, total: posts.length,
    failed: statusKnown ? Object.entries(byStatus).filter(([s]) => /error|fail/.test(s)).reduce((a, [, n]) => a + n, 0) : null,
    withMetrics: rows.filter((r) => r.metrics).length, totals, rows: rows.slice(0, X_ROWS), complete: !!complete, checkedAt: now,
    metricsError: metricsFailed ? metricsFailed.reason : null,
    partial: failed.map((f) => ({ part: STAGES[f.part] ? f.part : 'unknown', reason: String(f.reason) })) };
}

// ---- 状態（最後に成功した値）。本文の隠しコメントに base64 の JSON で持つ ----
export function readState(body) {
  const m = STATE_RE.exec(String(body || ''));
  if (!m) return {};
  try {
    const s = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch { return {}; }
}
const writeState = (s) => `<!-- traffic-dashboard-state:${Buffer.from(JSON.stringify(s), 'utf8').toString('base64')} -->`;

// 日別の値を前回の取得と比べ、あとから変わった日を記録する（集計の食い違いの原因調査用）
export function mergeDaily(prevDays = {}, newDays, today) {
  const cutoff = new Date(Date.parse(today) - KEEP_DAYS * DAY).toISOString().slice(0, 10);
  const days = {}; const changed = [];
  for (const [d, v] of Object.entries(prevDays || {})) if (DATE.test(d) && d >= cutoff && num(v?.pv) != null) days[d] = { pv: v.pv, visits: num(v.visits) || 0 };
  for (const [d, v] of Object.entries(newDays || {})) {
    if (days[d] && days[d].pv !== v.pv) changed.push({ date: d, before: days[d].pv, after: v.pv });
    days[d] = { pv: v.pv, visits: v.visits };
  }
  return { days, changed };
}

// 集計期間の日別 PV の合計が期間 PV と食い違うか（日別が期間の全日そろっているときだけ比べる）
export function dailyGap(pv) {
  if (!pv?.daily || num(pv.pv) == null) return null;
  const from = String(pv.start).slice(0, 10); const to = String(pv.end).slice(0, 10);
  let sum = 0; let n = 0;
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) {
    const v = num(pv.daily[new Date(t).toISOString().slice(0, 10)]?.pv);
    if (v == null) return null;
    sum += v; n += 1;
  }
  return n && sum !== pv.pv ? { sum, days: n } : null;
}

// ---- 本文 ----
function section(label, part) {
  if (part?.ok) return `（取得：${jst(part.at)}）`;
  if (part?.last) return `⚠ **${label}の取得に失敗**（${jst(part.failedAt)}・${escapeMd(part.error)}）。下は最後に成功した ${jst(part.last.at)} の値`;
  return `⚠ **${label}はまだ取得できていない**${part?.failedAt ? `（${jst(part.failedAt)}・${escapeMd(part.error)}）` : ''}`;
}

export function render({ state, games, now }) {
  const titles = Object.fromEntries(games.map((g) => [g.slug, g.title]));
  const title = (slug) => escapeMd(titles[slug] || slug);
  const L = [MARKER, '# 集客ダッシュボード', ''];
  L.push(`最終更新：${jst(now)}（毎朝 自動で上書き）`);
  L.push('', '週次のまとめは、これまでどおり毎週月曜の朝にこの Issue へコメントで届きます。この Issue は閉じずに置いておいてください。', '');

  const pv = state.pv?.last;
  L.push('## サイトのアクセス（PV）', '', section('PV', state.pv), '');
  if (pv) {
    const s = new Date(pv.start); const e = new Date(pv.end);
    L.push(`**集計期間：${md(s)}〜${md(e)}（直近7日・UTC の日付）**`, '');
    L.push(`- **PV ${fmt(pv.pv)}**（前の7日 ${fmt(pv.prevPv)}、${diff(pv.pv, pv.prevPv)}）`);
    L.push(`- **訪問 ${fmt(pv.visits)}**（前の7日 ${fmt(pv.prevVisits)}、${diff(pv.visits, pv.prevVisits)}）`);
    L.push(`- トップページ PV ${fmt(pv.top)}`);
    L.push(`- X からの流入（参照元が x.com・t.co など）：PV ${fmt(pv.xPv)}　※投稿のクリック数とは別物`);
    L.push('', '### 日別の PV', '');
    if (pv.daily && Object.keys(pv.daily).length) {
      const days = Object.keys(pv.daily).filter((d) => DATE.test(d)).sort().slice(-14);
      L.push('| 日（UTC） | PV | 訪問 |', '| --- | --- | --- |');
      for (const d of days) L.push(`| ${d.slice(5).replace('-', '/')} | ${fmt(pv.daily[d].pv)} | ${fmt(pv.daily[d].visits)} |`);
      const gap = dailyGap(pv);
      if (gap) {
        L.push('', `ℹ 集計期間（${md(s)}〜${md(e)}）の日別 PV の合計は ${fmt(gap.sum)} で、上の期間 PV ${fmt(pv.pv)} と一致しない（差 ${gap.sum > pv.pv ? '+' : '−'}${fmt(Math.abs(gap.sum - pv.pv))}）。` +
          '日別は期間 PV とは別の問い合わせで、Cloudflare の推計・遅れて届くデータなどで値がずれることがある（原因は未確定）。週次の比較には上の期間 PV を使う。');
      }
    } else L.push('日別の値は取得できなかった（PV 合計とは別の問い合わせ）。');
    L.push('', '### ゲーム別 PV（公開中の作品）', '', '| ゲーム | PV | 前の7日 | 訪問 |', '| --- | --- | --- | --- |');
    for (const g of pv.games) L.push(`| ${title(g.slug)} | ${fmt(g.pv)} | ${fmt(g.prevPv)} | ${fmt(g.visits)} |`);
    const newGames = games.filter((g) => g.listed !== false && !pv.games.some((x) => x.slug === g.slug));
    for (const g of newGames) L.push(`| ${title(g.slug)} | 未集計（追加後の取得待ち） | — | — |`);
    L.push('', '### 来た所（参照元・上位10）', '');
    if (pv.refs.length) L.push(...pv.refs.map(([h, n]) => `- ${escapeMd(h)}：${fmt(n)}`));
    else L.push('- 記録なし');
    if (pv.refsOther) L.push(`- その他：${fmt(pv.refsOther)}`);
  }
  if (state.pv?.changed?.length) {
    L.push('', `ℹ 前回の取得から値が変わった日：${state.pv.changed.filter((c) => DATE.test(c?.date || '')).slice(0, 5).map((c) => `${c.date.slice(5).replace('-', '/')} ${fmt(c.before)}→${fmt(c.after)}`).join('、')}（Cloudflare の遅れて届くデータ・推計の更新と考えられる）`);
  }

  const x = state.x?.last;
  L.push('', '## X の投稿（Buffer 経由）', '', section('X の投稿', state.x), '');
  if (x) {
    const lower = x.complete ? '' : '（件数が多く全件は読めていない。下限）';
    if (x.byStatus && typeof x.byStatus === 'object') {
      const statuses = Object.entries(x.byStatus).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${escapeMd(s)} ${fmt(n)}`).join('、') || 'なし';
      L.push(`- 送信済み：${fmt(x.sent)} 件${lower}／配信失敗：${fmt(x.failed)} 件`);
      L.push(`- 状態の内訳：${statuses}`);
    } else {
      L.push(`- 投稿：${fmt(x.total)} 件${lower}（状態 status を読めなかったため、送信済み・配信失敗の件数は取得不可。0 ではない）`);
    }
    const keys = Object.keys(METRIC_LABELS).filter((k) => k in (x.totals || {}));
    const totalsText = keys.length ? keys.map((k) => `${METRIC_LABELS[k]} ${fmt(x.totals[k])}`).join('、') + `（数値が取れた投稿 ${fmt(x.withMetrics)} 件の合計）`
      : x.metricsError ? `取得に失敗（${escapeMd(x.metricsError)}）。0 ではない` : '取得できなかった';
    L.push(`- 公開されている数値（投稿からの累計。上の PV の7日間とは別の数え方）：${totalsText}`);
    for (const p of (Array.isArray(x.partial) ? x.partial : []).filter((p) => p.part !== 'metrics')) {
      L.push(`- ⚠ ${escapeMd(STAGES[p.part] || '一部の項目')}を外して読み直した（${escapeMd(p.reason)}）。その項目は「取得不可」と表示`);
    }
    L.push('', '| 送信日時 | 作品 | 投稿 | 表示・反応（累計） |', '| --- | --- | --- | --- |');
    for (const r of x.rows) {
      const when = r.at ? jst(r.at) : r.due ? `${jst(r.due)}（予定時刻）` : '取得不可';
      const m = r.metrics ? Object.keys(METRIC_LABELS).filter((k) => k in r.metrics).map((k) => `${METRIC_LABELS[k]} ${fmt(r.metrics[k])}`).join('／') + (r.metricsAt ? `（${jst(r.metricsAt).slice(5, 11)}時点）` : '') : '取得不可・未更新';
      L.push(`| ${when} | ${r.slug ? title(r.slug) : '（作品 URL なし）'} | ${safePostUrl(r.url) ? `[開く](${safePostUrl(r.url)})` : 'URL 取得不可'} | ${m} |`);
    }
    if (!x.rows.length) L.push(`| — | ${x.byStatus && typeof x.byStatus === 'object' ? '送信済みの投稿なし' : '投稿なし'} | — | — |`);
  }
  L.push('', '<details><summary>この表の見方・載せていないもの</summary>', '',
    '- PV＝ページが開かれた回数、訪問＝別のサイトや直接入ってきた回数（Cloudflare Web Analytics。広告ブロックなどで数えられない分がある）。週次コメントと同じ数え方・本番のホストだけ。',
    '- 「取得に失敗」「未集計」は 0 ではない。失敗したときは最後に成功した値を残している。',
    '- X の表示・いいね等は、X 上で誰でも見られる数値だけ。リンクのクリック数・プロフィール訪問などの非公開の指標は、ここには載せない。',
    `- 非公開の指標は Buffer にログインして分析画面で確認する：${BUFFER_ANALYTICS_URL}`,
    '- 自分のアクセスも PV に含まれる。', '', '</details>');
  L.push('', writeState(state), '', '---', '_Generated by [Claude Code](https://claude.ai/code)_');
  return L.join('\n') + '\n';
}

// ---- 取得をまとめて、状態を更新する（片方の失敗でもう片方を止めない） ----
export async function collect({ prevState = {}, now, games, host, cfToken, cfAccount, bufferToken, fetchImpl = fetch }) {
  const state = { pv: { ...(prevState.pv || {}) }, x: { ...(prevState.x || {}) } };
  const result = { pv: false, x: false, errors: {} };
  try {
    if (!cfToken || !cfAccount) throw new Error('CF secret missing');
    const win = windows(new Date(now));
    const opts = { fetchImpl };
    const cur = summarize(await cf(cfToken, cfAccount, win.cur, opts), host, games);
    const prev = summarize(await cf(cfToken, cfAccount, win.prev, opts), host, games);
    let daily = null; let changed = [];
    try {
      const raw = dailySeries(await cf(cfToken, cfAccount, { start: win.prev.start, end: win.cur.end }, { ...opts, query: DAILY_QUERY }), host);
      // 取得できた期間の中で記録がない日は、本当に 0（欠測ではない）
      daily = {};
      for (let t = win.prev.start.getTime(); t <= win.cur.end.getTime(); t += DAY) {
        const d = new Date(t).toISOString().slice(0, 10);
        daily[d] = raw[d] || { pv: 0, visits: 0 };
      }
      const merged = mergeDaily(prevState.pv?.days, daily, now);
      state.pv.days = merged.days; changed = merged.changed;
    } catch (error) { result.errors.daily = failureKind(error); }
    state.pv = { ok: true, at: now, last: { ...pvRecord({ cur, prev, win, daily, games }), at: now }, days: state.pv.days, changed };
    result.pv = true;
  } catch (error) {
    result.errors.pv = failureKind(error);
    state.pv = { ok: false, failedAt: now, error: result.errors.pv, last: prevState.pv?.last || null, days: prevState.pv?.days, changed: [] };
  }
  try {
    const q = makeClient(bufferToken, fetchImpl);
    const history = await readXHistory(q);
    state.x = { ok: true, at: now, last: { ...xRecord({ posts: history.posts, complete: history.complete, games, now, fields: history.fields, failed: history.failed }), at: now } };
    result.x = true;
    // 投稿履歴は読めたが、一部の項目（指標など）は外して読み直したとき
    result.xPartial = history.failed.map((f) => `${f.part}: ${f.reason}`);
    if (history.requested.schemaError) result.xPartial.push(`schema: ${history.requested.schemaError}`);
  } catch (error) {
    // どの段階で失敗したか（段階名・HTTP 状態・許可リストの分類だけ。応答の原文は出さない）
    result.errors.x = describeBufferError(error);
    state.x = { ok: false, failedAt: now, error: result.errors.x, last: prevState.x?.last || null };
  }
  return { state, result };
}

// ---- Issue #100 の確認と更新 ----
export function checkIssue(issue) {
  const body = String(issue?.body || '');
  if (issue?.number !== REPORT_ISSUE || issue.state !== 'open' || issue.pull_request || issue.title !== REPORT_TITLE ||
      issue.user?.login !== BOT || !(body.startsWith(MARKER) || body.startsWith(INTRO_PREFIX))) {
    throw new Error('Report issue identity check failed');
  }
}

export async function publish({ api, build }) {
  const path = `/repos/${REPO}/issues/${REPORT_ISSUE}`;
  const issue = await api('GET', path);
  checkIssue(issue);
  const body = await build(issue.body);
  if (body.length > 60000) throw new Error('Dashboard body too large');
  await api('PATCH', path, { body });
}

function ghApi(token, fetchImpl = fetch) {
  return async (method, url, body) => {
    const res = await fetchImpl(`https://api.github.com${url}`, {
      method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`GitHub ${method}: HTTP ${res.status}`);
    return res.json();
  };
}

export async function main(env = process.env, argv = process.argv) {
  const dry = argv.includes('--dry');
  const games = JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'games', 'games.json'), 'utf8'));
  const host = new URL(SITE_URL).host;
  const now = new Date().toISOString();
  const secrets = { cfToken: env.CF_ANALYTICS_TOKEN, cfAccount: env.CLOUDFLARE_ACCOUNT_ID, bufferToken: env.BUFFER_API_KEY };
  let outcome;
  const build = async (oldBody) => {
    outcome = await collect({ prevState: readState(oldBody), now, games, host, ...secrets });
    return render({ state: outcome.state, games, now });
  };
  if (dry) {
    console.log(await build(''));
  } else {
    if (env.GITHUB_REPOSITORY !== REPO || env.GITHUB_REF !== 'refs/heads/main' || !env.GITHUB_TOKEN) {
      throw new Error('Runs only on ' + REPO + ' main with GITHUB_TOKEN');
    }
    await publish({ api: ghApi(env.GITHUB_TOKEN), build });
  }
  // ログには成否と失敗の種類だけを出す（値・応答・鍵は出さない）
  const { result } = outcome;
  console.log(`PV: ${result.pv ? 'OK' : 'FAILED (' + result.errors.pv + ')'}${result.errors.daily ? ' / daily: FAILED (' + result.errors.daily + ')' : ''}`);
  console.log(`X: ${result.x ? 'OK' : 'FAILED (' + result.errors.x + ')'}`);
  for (const p of result.xPartial || []) console.log(`X partial: ${p}`);
  if (!dry) console.log(`Updated issue #${REPORT_ISSUE}`);
  for (const [k, v] of Object.entries(result.errors)) console.log(`::warning::${k} の取得に失敗（${v}）。最後に成功した値を残した。`);
  if (!result.pv && !result.x) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error) => {
    console.error('Traffic dashboard failed: ' + failureKind(error) + (/identity|Runs only|too large/.test(error.message) ? ' — ' + error.message : ''));
    process.exitCode = 1;
  });
}
