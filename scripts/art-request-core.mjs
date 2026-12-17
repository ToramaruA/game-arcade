// 本制作の絵の自動依頼（純粋な関数。テストから使う）。
// オーナーが `[FIX] <ゲーム名>：本制作へ` を開いたとき、対象の [GAME] Issue の「本制作で描く絵」と
// ブランチ art/<slug> を比べ、足りない絵があれば PR #70 経由で ChatGPT に描画を依頼する（docs/next-game-workflow.md 4.10）。
import { requestId, fileSetKey } from './game-pipeline-core.mjs';
export const REPO = 'ToramaruA/game-arcade';
export const OWNER = 'ToramaruA';
export const RELAY = '<!-- art-request-relay:v1 -->';
export const NOTICE = '<!-- art-request:v1 -->';
export const BRIDGE_PR = 70;

// `[FIX] スイーツ相撲：本制作へ` → 'スイーツ相撲'。本制作へ の依頼でなければ null
export function productionRequest(issue) {
  if (!issue || issue.pull_request || issue.state !== 'open' || issue.user?.login !== OWNER) return null;
  const m = /^\[FIX\] (.+?)[：:](.*)$/.exec(issue.title ?? '');
  if (!m || !/本制作へ/.test(m[2])) return null;
  return m[1].trim() || null;
}

// open な [GAME] Issue（PR ではない）のうち、タイトルがゲーム名で始まるものを1件だけ返す
export function findGameIssue(name, items) {
  const hits = items.filter((x) => !x.pull_request && x.state !== 'closed' && x.user?.login === OWNER
    && (x.title ?? '').startsWith('[GAME] ') && x.title.slice(7).startsWith(name));
  return hits.length === 1 ? hits[0] : null;
}

// [GAME] Issue 本文から slug と「本制作で描く絵」のファイル名を取り出す
export function parseArtPlan(body) {
  const text = String(body ?? '');
  const slugM = /## slug\s*\n+\s*([a-z0-9]+(?:-[a-z0-9]+)*)/.exec(text) || /art\/([a-z0-9]+(?:-[a-z0-9]+)*)/.exec(text);
  const start = text.indexOf('### 本制作で描く絵');
  if (!slugM || start < 0) return null;
  const rest = text.slice(start + '### 本制作で描く絵'.length);
  const end = rest.search(/\n#{2,3} /);
  const section = end < 0 ? rest : rest.slice(0, end);
  const files = [...new Set([...section.matchAll(/[A-Za-z0-9_-]+\.png/g)].map((x) => x[0]))];
  return { slug: slugM[1], files };
}

// ブランチ art/<slug> のファイル一覧（git tree の path 配列）と比べて、足りない絵を返す
export function missingArt(plan, paths) {
  const have = new Set(paths);
  return plan.files.filter((f) => !have.has(`art/${plan.slug}/${f}`));
}

// request_id は中央管理（scripts/game-pipeline-core.mjs の artRequestState）と同じ作り方。attempt は配送の回数（最初は1）。
export function relayPayload({ fixIssue, gameIssue, slug, missing }) {
  const request_id = requestId('art', ['fix' + fixIssue, 'game' + gameIssue, slug, fileSetKey(missing)]);
  return { schema_version: 1, request_id, type: 'art', attempt: 1, source_issue: fixIssue, game_issue: gameIssue, slug, missing };
}
export const relayBody = (p) => RELAY + '\n' + JSON.stringify(p);

// 同じ [FIX] Issue の依頼を二重に出さない（PR #70 の既存コメントを調べる）
export function alreadyRelayed(comments, fixIssue) {
  for (const c of comments) {
    if (c.user?.login !== 'github-actions[bot]' || !c.body?.startsWith(RELAY + '\n')) continue;
    try { if (JSON.parse(c.body.slice(RELAY.length + 1)).source_issue === fixIssue) return true; } catch { /* 壊れたコメントは無視 */ }
  }
  return false;
}

export function noticeBody({ gameIssue, slug, missing }) {
  return `${NOTICE}
本制作の絵がまだ届いていないので、ChatGPT に描画を自動で依頼しました（PR #${BRIDGE_PR} 経由）。

- 対象：#${gameIssue}（ブランチ \`art/${slug}\`）
- 足りない絵：${missing.map((f) => '`' + f + '`').join('、')}

ChatGPT が絵を入れたら、新しい \`[FIX] …：本制作へ\` の Issue を作り、そこで本制作が始まります。この Issue はそのとき閉じられます。オーナーの操作は要りません。`;
}
