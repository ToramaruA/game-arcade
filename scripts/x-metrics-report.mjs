// Read-only report of X posts sent through Buffer and the metrics Buffer exposes for them.
// It never creates, deletes, schedules or edits posts: every request is a GraphQL `query`,
// checked by assertReadOnly() before it is sent.
// Usage (GitHub Actions, manual only): BUFFER_API_KEY=... node scripts/x-metrics-report.mjs
// Buffer's API is experimental, so the Post fields are discovered by introspection and
// anything Buffer does not return is reported as "not available", never as 0.
import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BUFFER_ENDPOINT = 'https://api.buffer.com';
const PAGE_SIZE = 50;
const MAX_PAGES = 20;
const NA = '取得不可';

// Optional Post fields we ask for when the schema has them (id and text are required).
const SCALAR_FIELDS = ['status', 'sentAt', 'dueAt', 'createdAt', 'updatedAt', 'metricsUpdatedAt', 'channelId', 'externalLink'];
const METRIC_FIELDS = ['type', 'name', 'value', 'unit'];

export function assertReadOnly(query) {
  const text = String(query).replace(/#[^\n]*/g, '').trim();
  if (!/^(query\b|\{)/.test(text) || /\bmutation\b|\bsubscription\b/i.test(text)) {
    throw new Error('Refusing to send a non-read-only GraphQL operation.');
  }
}

export function makeClient(token, fetchImpl = fetch) {
  if (!token) throw Object.assign(new Error('BUFFER_API_KEY secret is missing.'), { kind: 'missing_key', stage: 'config' });
  return async function bufferQuery(query, variables = {}) {
    assertReadOnly(query);
    let response;
    try {
      response = await fetchImpl(BUFFER_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(30000),
      });
    } catch (cause) {
      const timeout = cause?.name === 'TimeoutError' || cause?.name === 'AbortError';
      throw Object.assign(new Error(timeout ? 'Buffer API timed out' : 'Could not reach Buffer API'), { kind: timeout ? 'timeout' : 'network' });
    }
    let result = null;
    try { result = await response.json(); } catch { result = null; }
    if (!response.ok) {
      const error = new Error('Buffer API returned HTTP ' + response.status);
      error.http = response.status;
      if (Array.isArray(result?.errors) && result.errors.length) {
        error.info = gqlErrorInfo(result.errors);
        // 問い合わせの検証エラーを HTTP 400 で返す GraphQL サーバーもある
        if (response.status === 400) error.graphql = true;
      }
      throw error;
    }
    if (result?.errors?.length) {
      const first = result.errors[0];
      const error = new Error('Buffer GraphQL error (' + (first.extensions?.code || 'unknown') + '): ' +
        String(first.message || '').replaceAll(token, '***'));
      error.graphql = true;
      error.http = response.status;
      error.info = gqlErrorInfo(result.errors);
      throw error;
    }
    if (!result || typeof result !== 'object' || !result.data) {
      throw Object.assign(new Error('Buffer API returned no data'), { kind: 'unexpected_shape', http: response.status });
    }
    return result.data;
  };
}

// ---- 失敗の診断（公開ログ・公開 Issue に出してよい形だけ） ----
// 応答の原文・鍵・ID は出さない。出すのは、決まった段階名・HTTP 状態・許可リストにある分類・こちらが送った項目名だけ。
export const STAGES = {
  config: '設定（鍵）', account: '接続・認証（account）', channels: 'チャンネル一覧', channel_select: 'X チャンネルの選択',
  schema: 'スキーマ照会', posts: '投稿履歴の取得', metrics: '指標（metrics）の取得', optional_fields: '任意項目の取得', status: '状態（status）の取得',
};
const GQL_CODES = new Set(['GRAPHQL_VALIDATION_FAILED', 'GRAPHQL_PARSE_FAILED', 'BAD_USER_INPUT', 'BAD_REQUEST', 'UNAUTHENTICATED', 'UNAUTHORIZED',
  'FORBIDDEN', 'NOT_FOUND', 'RATE_LIMITED', 'RATE_LIMIT_EXCEEDED', 'TOO_MANY_REQUESTS', 'INTERNAL_SERVER_ERROR', 'QUERY_COMPLEXITY_EXCEEDED',
  'PERSISTED_QUERY_NOT_FOUND', 'OPERATION_RESOLUTION_FAILURE', 'TIMEOUT']);
const MESSAGE_CLASSES = [
  ['unknown_field', /Cannot query field/i],
  ['needs_subselection', /must have a selection of subfields/i],
  ['no_subselection_allowed', /must not have a selection/i],
  ['missing_argument', /argument "?\w+"? of type .* is required|required argument/i],
  ['unknown_argument', /Unknown argument/i],
  ['bad_variable', /Variable "\$\w+"|got invalid value|Expected value of type|Expected type/i],
  ['unknown_type', /Unknown type/i],
  ['introspection_disabled', /introspection/i],
  ['rate_limited', /rate.?limit|too many requests/i],
  ['complexity', /complexity|too (?:deep|complex)|depth/i],
  ['auth_or_permission_message', /unauthori[sz]ed|unauthenticated|not authori[sz]ed|forbidden|permission|access denied|invalid (?:api )?(?:key|token)/i],
  ['plan_or_feature_message', /\bplan\b|upgrade|not available|not enabled/i],
  ['not_found_message', /not found/i],
  ['internal_message', /internal (?:server )?error|unexpected error/i],
];
// こちらが送る問い合わせに出てくる名前だけ（応答から拾ってもよい名前）
const KNOWN_NAMES = new Set(['account', 'organizations', 'channels', 'posts', 'edges', 'node', 'pageInfo', 'hasNextPage', 'endCursor', 'id', 'text',
  'metrics', '__type', 'fields', 'service', 'isDisconnected', 'isLocked', 'organizationId', 'filter', 'channelIds', 'first', 'after', 'input', 'status',
  'Post', 'Query', 'OrganizationId', 'ChannelId', 'PostsInput', 'PostsFiltersInput', ...SCALAR_FIELDS, ...METRIC_FIELDS]);

export function gqlErrorInfo(errors) {
  const codes = new Set(); const classes = new Set(); const names = new Set(); const paths = new Set();
  for (const e of (Array.isArray(errors) ? errors : []).slice(0, 5)) {
    const code = String(e?.extensions?.code || '').toUpperCase();
    if (code) codes.add(GQL_CODES.has(code) ? code : 'OTHER');
    const message = String(e?.message || '');
    const hit = MESSAGE_CLASSES.filter(([, re]) => re.test(message)).map(([k]) => k);
    (hit.length ? hit : ['unclassified']).forEach((k) => classes.add(k));
    for (const m of message.matchAll(/"\$?([A-Za-z_][A-Za-z0-9_]{0,40})"/g)) if (KNOWN_NAMES.has(m[1])) names.add(m[1]);
    if (Array.isArray(e?.path)) paths.add(e.path.slice(0, 6).map((p) => (typeof p === 'number' ? '#' : KNOWN_NAMES.has(p) ? p : '?')).join('.'));
  }
  return { codes: [...codes], classes: [...classes], names: [...names], paths: [...paths].slice(0, 3) };
}

// 失敗を、公開してよい短い文字列にする（例：「段階=posts・HTTP 200・GraphQL GRAPHQL_VALIDATION_FAILED・分類 unknown_field・項目 externalLink」）
export function describeBufferError(error, stage = error?.stage) {
  const parts = ['段階=' + (STAGES[stage] ? stage : 'unknown')];
  const kind = error?.kind;
  if (kind === 'missing_key') parts.push('鍵が未設定');
  else if (kind === 'timeout') parts.push('タイムアウト');
  else if (kind === 'network') parts.push('通信できない');
  else if (kind === 'unexpected_shape') parts.push('応答の形が想定外');
  else if (kind === 'channel_count') parts.push('X チャンネルが ' + (Number.isInteger(error.count) ? error.count : '?') + ' 件（1 件でない）');
  if (Number.isInteger(error?.http)) parts.push('HTTP ' + error.http);
  const info = error?.info;
  if (info) {
    if (info.codes.length) parts.push('GraphQL ' + info.codes.join('/'));
    else if (error.graphql) parts.push('GraphQL エラー（コードなし）');
    if (info.classes.length) parts.push('分類 ' + info.classes.join('/'));
    if (info.names.length) parts.push('項目 ' + info.names.join('/'));
    if (info.paths.length) parts.push('位置 ' + info.paths.join(' '));
  }
  if (parts.length === 1) parts.push('処理の失敗');
  return parts.join('・');
}

// 段階名を付けて、どこで失敗したか分かるようにする
export async function step(stage, fn) {
  try { return await fn(); } catch (error) {
    if (error && typeof error === 'object' && !error.stage) error.stage = stage;
    throw error;
  }
}

const unwrap = (type) => { let t = type; while (t?.ofType) t = t.ofType; return t; };

// Which Post fields (and metric subfields) exist. Falls back to Buffer's documented example.
// Only leaf fields (scalar/enum) without required arguments are selected, so a field that is an
// object or needs arguments cannot break the whole posts query.
const TYPE_REF = 'type { kind name ofType { kind name ofType { kind name ofType { kind name } } } }';
const isLeaf = (type) => { const t = unwrap(type); return !t?.kind || t.kind === 'SCALAR' || t.kind === 'ENUM'; };
const needsArgs = (field) => (field.args || []).some((a) => a?.type?.kind === 'NON_NULL' && a.defaultValue == null);
export async function discoverPostFields(q, { withMetrics = true } = {}) {
  const fallback = { scalars: ['status', 'dueAt', 'metricsUpdatedAt'], metrics: METRIC_FIELDS, introspected: false };
  let post;
  try {
    post = (await q('query { __type(name: "Post") { fields { name args { type { kind } defaultValue } ' + TYPE_REF + ' } } }')).__type;
  } catch (error) {
    if (!error.graphql) throw error;
    return { ...fallback, schemaError: describeBufferError(error, 'schema') };
  }
  if (!post?.fields?.length) return fallback;
  const names = new Map(post.fields.map((f) => [f.name, f]));
  const usable = (name) => names.has(name) && isLeaf(names.get(name).type) && !needsArgs(names.get(name));
  const scalars = SCALAR_FIELDS.filter(usable);
  let metrics = [];
  const metricsField = withMetrics ? names.get('metrics') : null;
  const metricType = metricsField && !needsArgs(metricsField) ? unwrap(metricsField.type) : null;
  if (metricType?.name && metricType.kind !== 'SCALAR' && metricType.kind !== 'ENUM') {
    try {
      const sub = (await q('query ($n: String!) { __type(name: $n) { fields { name args { type { kind } defaultValue } ' + TYPE_REF + ' } } }', { n: metricType.name })).__type;
      metrics = METRIC_FIELDS.filter((name) => (sub?.fields || []).some((f) => f.name === name && isLeaf(f.type) && !needsArgs(f)));
    } catch (error) {
      if (!error.graphql) throw error;
      metrics = METRIC_FIELDS;
    }
  }
  return { scalars, metrics, introspected: true };
}

export function postSelection(fields) {
  const metrics = fields.metrics.length ? ' metrics { ' + fields.metrics.join(' ') + ' }' : '';
  return 'id text ' + fields.scalars.join(' ') + metrics;
}

export async function findXChannel(q) {
  const data = await step('account', () => q('query { account { organizations { id } } }'));
  if (!Array.isArray(data?.account?.organizations)) {
    throw Object.assign(new Error('Buffer account query returned no organizations'), { kind: 'unexpected_shape', stage: 'account' });
  }
  const matches = [];
  for (const organization of data.account.organizations) {
    const channels = await step('channels', () => q(
      'query ($org: OrganizationId!) { channels(input: { organizationId: $org }) { id service isDisconnected isLocked } }',
      { org: organization.id }));
    for (const channel of channels?.channels || []) {
      if (['twitter', 'x'].includes(String(channel.service).toLowerCase())) matches.push({ ...channel, organizationId: organization.id });
    }
  }
  if (matches.length !== 1) {
    throw Object.assign(new Error('Exactly one X channel is required, but found ' + matches.length + '. Not guessing the account.'),
      { kind: 'channel_count', count: matches.length, stage: 'channel_select' });
  }
  return matches[0];
}

export async function fetchPosts(q, channel, fields, status = null) {
  const statusFilter = status ? ', status: [' + status + ']' : '';
  const query = 'query ($org: OrganizationId!, $ch: ChannelId!, $cursor: String) {' +
    ' posts(first: ' + PAGE_SIZE + ', after: $cursor, input: { organizationId: $org,' +
    ' filter: { channelIds: [$ch]' + statusFilter + ' } }) {' +
    ' edges { node { ' + postSelection(fields) + ' } } pageInfo { hasNextPage endCursor } } }';
  const posts = [];
  let after = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = (await q(query, { org: channel.organizationId, ch: channel.id, cursor: after })).posts;
    posts.push(...(result?.edges || []).map((edge) => edge.node));
    if (!result?.pageInfo?.hasNextPage) return { posts, complete: true };
    after = result.pageInfo.endCursor;
    if (!after) break;
  }
  return { posts, complete: false };
}

// 投稿履歴を、必須の項目（id・text）を優先して読む。
// 任意の項目（指標・sentAt 等・status）が API と合わずに GraphQL エラーになったら、エラーが名指しした項目（メッセージの項目名か、
// エラーの位置 path の末尾）だけを外して読み直し、外した項目は「取得に失敗」として個別に返す（0 にはしない）。
// 名指しがないときだけ、指標 → 任意項目 → status の順に外す（原因は未特定と書く）。
// 通常は検証エラー（項目の不一致）だけを読み直す。lenient のとき（ダッシュボードの履歴取得）は、分類できない GraphQL エラーでも
// 任意項目を外して読み直し、id・text だけでも履歴を残す。レート制限・内部エラー・認証・HTTP・通信の失敗は、どちらでも読み直さない。
const SCHEMA_MISMATCH = new Set(['unknown_field', 'needs_subselection', 'no_subselection_allowed', 'missing_argument', 'unknown_argument', 'unknown_type']);
const TRANSIENT_CLASSES = new Set(['rate_limited', 'internal_message', 'auth_or_permission_message']);
const TRANSIENT_CODES = new Set(['RATE_LIMITED', 'RATE_LIMIT_EXCEEDED', 'TOO_MANY_REQUESTS', 'INTERNAL_SERVER_ERROR', 'UNAUTHENTICATED', 'UNAUTHORIZED', 'TIMEOUT']);
const isSchemaMismatch = (error) => !!error?.graphql && (error.info?.classes || []).some((c) => SCHEMA_MISMATCH.has(c));
const isTransient = (error) => (error.info?.classes || []).some((c) => TRANSIENT_CLASSES.has(c)) || (error.info?.codes || []).some((c) => TRANSIENT_CODES.has(c));
const retriable = (error, lenient) => !!error?.graphql && (isSchemaMismatch(error) || (lenient && !isTransient(error)));
// エラーが指す項目名：メッセージ中の既知の名前と、位置（posts.edges.#.node.<項目>…）の node の直後
export function namedFields(info) {
  const names = new Set(info?.names || []);
  for (const p of info?.paths || []) {
    const parts = String(p).split('.');
    const i = parts.indexOf('node');
    if (i >= 0 && parts[i + 1] && parts[i + 1] !== '?' && parts[i + 1] !== '#') names.add(parts[i + 1]);
  }
  return [...names];
}
export async function fetchPostHistory(q, channel, fields, status = null, { lenient = false } = {}) {
  let current = { ...fields, scalars: [...fields.scalars], metrics: [...fields.metrics] };
  const failed = [];
  const note = (part, error, named) => {
    const reason = describeBufferError(error, part) + (named ? '' : '（原因の項目は特定できず、順に外した）');
    const prev = failed.find((f) => f.part === part);
    if (prev) prev.reason = reason; else failed.push({ part, reason });
  };
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      const result = await step('posts', () => fetchPosts(q, channel, current, status));
      return { ...result, fields: current, failed };
    } catch (error) {
      error.stage = 'posts';
      if (!retriable(error, lenient)) throw error;
      const names = namedFields(error.info);
      if (current.metrics.length && names.some((n) => n === 'metrics' || METRIC_FIELDS.includes(n))) {
        current = { ...current, metrics: [] }; note('metrics', error, true); continue;
      }
      const named = current.scalars.filter((f) => names.includes(f));
      if (named.length) {
        current = { ...current, scalars: current.scalars.filter((f) => !named.includes(f)) };
        note(named.includes('status') && named.length === 1 ? 'status' : 'optional_fields', error, true);
        if (named.includes('status') && named.length > 1) note('status', error, true);
        continue;
      }
      if (current.metrics.length) { current = { ...current, metrics: [] }; note('metrics', error, false); continue; }
      if (current.scalars.some((f) => f !== 'status')) { current = { ...current, scalars: current.scalars.filter((f) => f === 'status') }; note('optional_fields', error, false); continue; }
      if (current.scalars.length) { current = { ...current, scalars: [] }; note('status', error, false); continue; }
      throw error; // id・text だけでも合わない
    }
  }
  throw Object.assign(new Error('Too many retries'), { stage: 'posts' });
}

// 接続 → チャンネル選択 → スキーマ照会 → 投稿履歴（指標は任意）を順に読む（手動の読み取りレポート用）
export async function readXHistory(q) {
  const channel = await findXChannel(q);
  const fields = await step('schema', () => discoverPostFields(q));
  const history = await fetchPostHistory(q, channel, fields, null);
  return { channel, requested: fields, ...history };
}

// ダッシュボード（毎日）用：公開済みの投稿履歴だけを読む。分析指標（metrics）と metricsUpdatedAt は、
// スキーマにあっても問い合わせに入れない（オーナー方針 #142：毎日は試さない）。土台は自動投稿と同じ id・text。
export const HISTORY_EXCLUDED = Object.freeze(['metrics', 'metricsUpdatedAt']);
export async function readXPostHistory(q) {
  const channel = await findXChannel(q);
  const found = await step('schema', () => discoverPostFields(q, { withMetrics: false }));
  const fields = { ...found, scalars: found.scalars.filter((f) => !HISTORY_EXCLUDED.includes(f)), metrics: [] };
  const history = await fetchPostHistory(q, channel, fields, null, { lenient: true });
  return { channel, requested: fields, ...history };
}

// Only explicit link/URL clicks count as link clicks; a bare "clicks" is kept separate.
export function classifyMetric(metric) {
  const key = (String(metric?.type || '') + ' ' + String(metric?.name || '')).toLowerCase();
  if (/impression|view|reach/.test(key)) return 'impressions';
  if (/link|url/.test(key) && /click/.test(key)) return 'linkClicks';
  if (/click/.test(key)) return 'genericClicks';
  if (/like|favorite|repl|comment|retweet|repost|quote|share|bookmark|engagement|reaction/.test(key)) return 'engagement';
  return 'other';
}

// Metrics that X itself shows publicly on every post. Anything else (clicks, reach, rates,
// profile visits, generic "engagement"...) is private and must not reach public logs or Issues.
const PRIVATE_METRIC = /click|rate|reach|profile|follow|engagement|share|detail|expand|link|url|visit|conversion/;
const PUBLIC_METRICS = [
  ['impressions', /impression|\bviews?\b|view_?count/],
  ['likes', /like|favou?rite/],
  ['reposts', /retweet|repost/],
  ['replies', /repl/],
  ['quotes', /quote/],
  ['bookmarks', /bookmark/],
];
export function publicMetricKey(metric) {
  const key = (String(metric?.type || '') + ' ' + String(metric?.name || '')).toLowerCase();
  if (PRIVATE_METRIC.test(key)) return null;
  return PUBLIC_METRICS.find(([, re]) => re.test(key))?.[0] || null;
}

export const CATEGORY_LABELS = {
  impressions: '表示回数（impressions 相当）',
  engagement: '反応（いいね・返信・リポスト等）',
  linkClicks: 'リンククリック（type/name に link・url を明示）',
  genericClicks: '汎用クリック（リンククリックとは断定しない）',
  other: 'その他',
};

const SLUG_IN_URL = /\/games\/([a-z0-9]+(?:-[a-z0-9]+)*)\//;
const isNumber = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

export function analyze({ sent, all, fields, sentComplete, allComplete, games = [] }) {
  const titles = Object.fromEntries(games.map((g) => [g.slug, g.title]));
  const byStatus = {};
  for (const post of all || []) {
    const s = post.status || '（status 取得不可）';
    byStatus[s] = (byStatus[s] || 0) + 1;
  }
  const failed = (all || []).filter((p) => /error|fail/i.test(String(p.status || '')));
  const seen = Object.fromEntries(Object.keys(CATEGORY_LABELS).map((k) => [k, new Set()]));
  const rows = (sent || []).map((post) => {
    const slug = SLUG_IN_URL.exec(String(post.text || ''))?.[1] || null;
    const metrics = Array.isArray(post.metrics) ? post.metrics : null;
    const valued = (metrics || []).filter((m) => isNumber(m.value));
    for (const m of valued) seen[classifyMetric(m)].add(m.type || m.name || '?');
    return {
      id: post.id,
      slug,
      title: slug ? titles[slug] || null : null,
      excerpt: String(post.text || '').split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 30) || '',
      sentAt: post.sentAt ?? null,
      dueAt: post.dueAt ?? null,
      metricsUpdatedAt: post.metricsUpdatedAt ?? null,
      metrics,
      hasMetrics: valued.length > 0,
    };
  });
  const announced = new Set(rows.map((r) => r.slug).filter(Boolean));
  return {
    fields,
    byStatus,
    failedCount: failed.length,
    sentCount: rows.length,
    withMetrics: rows.filter((r) => r.hasMetrics).length,
    withoutMetrics: rows.filter((r) => !r.hasMetrics).length,
    complete: sentComplete && allComplete,
    rows,
    categories: Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, [...v].sort()])),
    gamesWithoutSentPost: games.filter((g) => g.listed === true && !announced.has(g.slug)).map((g) => g.slug),
  };
}

const metricText = (m) => {
  const label = m.name || m.type || '?';
  const type = m.type && m.name && m.type !== m.name ? '（' + m.type + '）' : '';
  // The Actions log and Summary are public: print values only for metrics X shows publicly.
  if (!publicMetricKey(m)) return label + type + ' ' + (isNumber(m.value) ? '（非公開の指標のため値は表示しない）' : NA);
  const value = isNumber(m.value) ? String(m.value) + (m.unit && m.unit !== 'count' ? ' ' + m.unit : '') : NA;
  return label + type + ' ' + value;
};

export function format(report) {
  const lines = [];
  const f = report.fields;
  lines.push('## Buffer の X 投稿実績（読み取りのみ）', '');
  lines.push('- 取得方法：' + (f.introspected ? 'スキーマを調べて、ある項目だけを取得' : 'スキーマを調べられず、公式例の項目で取得'));
  lines.push('- 送信時刻（sentAt）：' + (f.scalars.includes('sentAt') ? 'API にある' : 'API にない（dueAt は予定時刻で、実際の送信時刻ではない）'));
  lines.push('- metrics：' + (f.metrics.length ? 'API にある（' + f.metrics.join('/') + '）' : 'API にない'));
  if (!report.complete) lines.push('- ⚠ 投稿が多く、全件は取得できていない（件数は下限）');
  lines.push('');
  lines.push('### 件数', '');
  lines.push('- 送信済み（status: sent）：' + report.sentCount + ' 件');
  lines.push('  - 数値の metrics あり：' + report.withMetrics + ' 件／なし・未更新：' + report.withoutMetrics + ' 件（0 とは見なさない）');
  lines.push('- 配信失敗（status に error/fail）：' + report.failedCount + ' 件');
  const statuses = Object.entries(report.byStatus).sort((a, b) => b[1] - a[1]);
  lines.push('- 全投稿の status 内訳：' + (statuses.length ? statuses.map(([s, n]) => s + ' ' + n).join('、') : 'なし'));
  if (report.gamesWithoutSentPost.length) lines.push('- 送信済み投稿が見つからない公開作品：' + report.gamesWithoutSentPost.join(', '));
  lines.push('');
  lines.push('### 取得できた指標の種類', '');
  for (const [key, label] of Object.entries(CATEGORY_LABELS)) {
    const types = report.categories[key];
    if (key === 'other' && !types.length) continue;
    lines.push('- ' + label + '：' + (types.length ? '取得できた（' + types.join(', ') + '）' : NA));
  }
  lines.push('');
  lines.push('### 投稿ごと', '');
  lines.push('| 投稿ID | 作品 | 冒頭 | 送信時刻 | 予定時刻(dueAt) | 指標の更新 | 指標 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  const cell = (s) => String(s).replace(/\|/g, '｜').replace(/\n/g, ' ');
  for (const r of report.rows) {
    const metrics = r.metrics === null ? NA : r.metrics.length ? r.metrics.map(metricText).join('／') : '空（未更新）';
    lines.push('| ' + [r.id, r.slug || '（URLなし）', r.excerpt, r.sentAt || NA, r.dueAt || NA, r.metricsUpdatedAt || '未更新', metrics].map(cell).join(' | ') + ' |');
  }
  if (!report.rows.length) lines.push('| — | — | 送信済みの投稿なし | — | — | — | — |');
  lines.push('');
  lines.push('※ 新規投稿・削除・予約・設定変更は一切していない。取得できない値は 0 にせず「' + NA + '」「未更新」と表示している。');
  lines.push('※ このログは公開されるため、クリックなど X 上で公開されていない指標の値は出さない。Buffer の分析画面（ログイン後）で確認する。');
  return lines.join('\n');
}

export async function run({ token, fetchImpl = fetch, games = [] }) {
  const q = makeClient(token, fetchImpl);
  const { channel, requested, fields, posts, complete, failed } = await readXHistory(q);
  const all = { posts, complete };
  let sent;
  try {
    sent = await step('posts', () => fetchPosts(q, channel, fields, 'sent'));
  } catch (error) {
    // If the status filter is not supported, fall back to the status field of all posts.
    if (!error.graphql || !fields.scalars.includes('status')) throw error;
    sent = { posts: all.posts.filter((p) => String(p.status).toLowerCase() === 'sent'), complete: all.complete };
  }
  const report = analyze({ sent: sent.posts, all: all.posts, fields: { ...fields, introspected: requested.introspected }, sentComplete: sent.complete, allComplete: all.complete, games });
  const notes = [requested.schemaError && 'スキーマ照会：' + requested.schemaError, ...failed.map((f) => '外して読み直した項目（' + (STAGES[f.part] || f.part) + '）：' + f.reason)].filter(Boolean);
  const text = format(report) + (notes.length ? '\n\n### 取得できなかった項目（診断）\n\n' + notes.map((n) => '- ' + n).join('\n') : '');
  return { report, text, failed, channelState: { disconnected: !!channel.isDisconnected, locked: !!channel.isLocked } };
}

export async function main() {
  const token = process.env.BUFFER_API_KEY;
  let games = [];
  try { games = JSON.parse(readFileSync('site/games/games.json', 'utf8')); } catch { /* optional */ }
  const { text, channelState } = await run({ token, games });
  console.log('Buffer API: OK. X channel: 1 found (disconnected: ' + channelState.disconnected + ', locked: ' + channelState.locked + ')');
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    // 公開ログなので、応答の原文は出さず、段階名・HTTP 状態・許可リストにある分類だけを出す
    console.error('X metrics report failed (nothing was posted or changed): ' + describeBufferError(error));
    process.exitCode = 1;
  });
}
