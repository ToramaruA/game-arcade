// `[FIX] <ゲーム名>：本制作へ` が開かれたら、本制作の絵が足りているか調べ、足りなければ ChatGPT に描画を依頼する。
// 依頼は PR #70（ChatGPT のイベント受信用。マージしない）への github-actions のコメントで送る。docs/next-game-workflow.md 4.10。
import fs from 'node:fs';
import { listOpen } from './game-orchestrator-core.mjs';
import {
  REPO, BRIDGE_PR, productionRequest, findGameIssue, parseArtPlan, missingArt,
  relayPayload, relayBody, alreadyRelayed, noticeBody,
} from './art-request-core.mjs';

const token = process.env.GITHUB_TOKEN; const repo = process.env.GITHUB_REPOSITORY;
const summary = process.env.GITHUB_STEP_SUMMARY;
if (repo !== REPO || !token || !summary || process.env.GITHUB_REF !== 'refs/heads/main') throw Error('Invalid execution context');
const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' };

async function api(path, options = {}, okStatuses = []) {
  const r = await fetch('https://api.github.com/repos/' + repo + path, { ...options, headers, signal: AbortSignal.timeout(20000) });
  if (okStatuses.includes(r.status)) return null;
  if (!r.ok) throw Error('GitHub API HTTP ' + r.status);
  return r.json();
}
async function comments(number) {
  const out = [];
  for (let page = 1; page <= 100; page++) {
    const batch = await api('/issues/' + number + '/comments?per_page=100&page=' + page);
    if (!Array.isArray(batch)) throw Error('Invalid comment list');
    out.push(...batch);
    if (batch.length < 100) return out;
  }
  throw Error('Comment safety bound');
}
function report(text) { fs.appendFileSync(summary, '## 本制作の絵の依頼\n\n' + text + '\n'); console.log(text); }

async function main() {
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const number = event.issue?.number;
  if (!Number.isSafeInteger(number) || number <= 0) throw Error('Invalid issue number');
  const issue = await api('/issues/' + number);
  const name = productionRequest(issue);
  if (!name) return report(`#${number}：本制作へ の依頼ではないので何もしない`);
  const game = findGameIssue(name, await listOpen({ repo, token }));
  if (!game) return report(`#${number}：「${name}」の open な [GAME] Issue を1件に決められないので何もしない（制作側が Issue で知らせる）`);
  const plan = parseArtPlan(game.body);
  if (!plan || !plan.files.length) return report(`#${game.number} に「本制作で描く絵」の一覧がないので何もしない`);
  // ブランチ art/<slug> の art/<slug>/ にあるファイル（ブランチやフォルダがなければ空）
  const dir = await api('/contents/art/' + plan.slug + '?ref=' + encodeURIComponent('art/' + plan.slug), {}, [404]);
  const paths = Array.isArray(dir) ? dir.map((x) => x.path) : [];
  const missing = missingArt(plan, paths);
  if (!missing.length) return report(`#${number}：本制作の絵は揃っている（${plan.files.join('、')}）。依頼は出さない`);
  if (alreadyRelayed(await comments(BRIDGE_PR), number)) return report(`#${number}：同じ依頼を出し済み`);
  const payload = relayPayload({ fixIssue: number, gameIssue: game.number, slug: plan.slug, missing });
  await api('/issues/' + BRIDGE_PR + '/comments', { method: 'POST', body: JSON.stringify({ body: relayBody(payload) }) });
  await api('/issues/' + number + '/comments', { method: 'POST', body: JSON.stringify({ body: noticeBody({ gameIssue: game.number, slug: plan.slug, missing }) }) });
  report(`#${number}：足りない絵 ${missing.join('、')} の描画を PR #${BRIDGE_PR} 経由で ChatGPT に依頼した`);
}
main().catch((e) => { report('失敗：' + e.message); process.exitCode = 1; });
