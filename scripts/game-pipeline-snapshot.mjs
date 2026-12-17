// GitHub の記録（読み取りのみ）から工程判定用のスナップショットを集める。
// api(path) は JSON を返し、失敗時は status 付きの Error を投げる（テストではモックを渡す）。
// 取れなかった情報は null のままにして、判定側で unknown として扱う（推測で埋めない）。
import { classifyOpen } from './game-orchestrator-core.mjs';
import { parseArtPlan } from './art-request-core.mjs';
import { requestKey } from './clef-quota-recovery.mjs';
import {
  OWNER, BRIDGE_PR, fixGameName, isProductionFix, classifyFix, claudeWork, artRequestState, clefRelayState, pipelineStage, redeliveryDecision,
} from './game-pipeline-core.mjs';

const MAX_FIXES = 30;

export async function pagedComments(api, number) {
  const out = [];
  for (let page = 1; page <= 50; page++) {
    const batch = await api('/issues/' + number + '/comments?per_page=100&page=' + page);
    if (!Array.isArray(batch)) throw Error('Invalid comment list');
    out.push(...batch);
    if (batch.length < 100) return out;
  }
  throw Error('Comment safety bound');
}

async function tryGet(errors, label, fn) {
  try { return await fn(); } catch (e) { errors.push(label + (e?.status ? ' HTTP ' + e.status : '')); return null; }
}

export async function collectSnapshot({ api, items, now = Date.now() }) {
  const errors = [];
  const base = classifyOpen(items);
  const snap = { base, now, errors, fixes: [], art: {}, requests: [] };
  if (base.stage === 'conflict') return finish(snap);

  const recent = await tryGet(errors, 'recent issues', () => api('/issues?state=all&sort=created&direction=desc&per_page=100'));
  const laterIssues = Array.isArray(recent) ? recent : null; // 取れなければ後続 Issue の有無を unknown にする
  if (base.stage === 'idle' && Array.isArray(recent)) {
    const last = recent.filter((x) => x.state === 'closed' && x.pull_request && x.title?.startsWith('[GAME] ') && isOwnerItem(x))
      .sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at))[0];
    if (last) snap.lastGame = { number: last.number, outcome: last.pull_request.merged_at ? 'published' : 'rejected', at: last.closed_at };
  }

  let bridge = null;
  const getBridge = async () => (bridge ??= await tryGet(errors, 'PR #' + BRIDGE_PR + ' comments', () => pagedComments(api, BRIDGE_PR)));

  if (base.stage === 'clef-review-open') {
    const review = base.reviews[0];
    const comments = await tryGet(errors, 'review comments', () => pagedComments(api, review.number));
    if (comments) {
      let bodyKey = null; try { bodyKey = requestKey(review.body); } catch { /* 空本文 */ }
      snap.clef = clefRelayState({ review, comments, bridgeComments: (await getBridge()) ?? [], laterIssues, bodyKey, now });
      if (bridge === null) snap.clef = { ...snap.clef, status: snap.clef.status === 'waiting-chatgpt' || snap.clef.status === 'not-requested' ? 'unknown' : snap.clef.status, reason: 'PR #70 を確認できない' };
      snap.clef.sourceCreatedAt = snap.clef.verdict?.at ? new Date(snap.clef.verdict.at).toISOString() : null;
      snap.requests.push(snap.clef);
    }
    return finish(snap);
  }

  const gameIssue = base.games.find((x) => !x.pull_request) ?? null;
  const gamePR = base.games.find((x) => x.pull_request) ?? null;
  // GAME Issue の元になった審査 Issue に自動対応の記録があれば、解消を記録するために読む
  const source = /clef-production-source:v1 source_issue=(\d+) source_comment_id=(\d+)/.exec(gameIssue?.body ?? '');
  if (source && laterIssues) {
    const review = laterIssues.find((x) => x.number === Number(source[1]) && !x.pull_request);
    const comments = review ? await tryGet(errors, 'review comments', () => pagedComments(api, review.number)) : null;
    const bridgeComments = comments ? await getBridge() : null;
    if (review && comments && bridgeComments) {
      let bodyKey = null; try { bodyKey = requestKey(review.body); } catch { /* 空本文 */ }
      const st = clefRelayState({ review, comments, bridgeComments, laterIssues, bodyKey, now });
      if (st.ledger?.length) snap.requests.push(st);
    }
  }
  if (base.stage === 'game-issue-open' && gameIssue) {
    const comments = await tryGet(errors, 'game comments', () => pagedComments(api, gameIssue.number));
    snap.gameWork = comments ? claudeWork(comments, { now }) : { status: 'unknown' };
    return finish(snap);
  }

  if (gamePR) {
    const pr = await tryGet(errors, 'game PR', () => api('/pulls/' + gamePR.number));
    snap.pr = pr ? { number: pr.number, draft: pr.draft === true, headSha: pr.head?.sha } : null;
    if (pr?.head?.sha) {
      const c = await tryGet(errors, 'PR head commit', () => api('/commits/' + pr.head.sha));
      snap.prHeadAt = c?.commit?.committer?.date ?? null;
    }
  }
  const gameTitle = gameIssue?.title ?? gamePR?.title?.replace(/（試作）$/, '') ?? null;
  const openPRs = items.filter((x) => x.pull_request);
  const fixes = items.filter((x) => !x.pull_request && isOwnerItem(x) && x.title?.startsWith('[FIX] ')).slice(0, MAX_FIXES);
  const fixComments = {};
  for (const fix of fixes) {
    const comments = await tryGet(errors, 'FIX #' + fix.number + ' comments', () => pagedComments(api, fix.number));
    fixComments[fix.number] = comments; // 取れなければ null（台帳が読めない＝unknown）
    const c = classifyFix(fix, { comments: comments ?? [], gameTitle, openPRs, now });
    if (!comments) c.claude = { status: 'unknown' };
    snap.fixes.push(c);
  }
  const prod = snap.fixes.filter((f) => f.kind === 'production');
  // 前の「本制作へ」（ChatGPT が絵を入れて閉じたもの）に自動対応の記録があれば、解消を記録するために読む
  const predecessors = [];
  if (prod.length && laterIssues) {
    const name = fixGameName(prod[0].title);
    const pred = laterIssues.filter((x) => !x.pull_request && x.state === 'closed' && isOwnerItem(x) && isProductionFix(x.title) &&
      fixGameName(x.title) === name && x.number < prod[0].number).sort((a, b) => b.number - a.number)[0];
    if (pred) predecessors.push(pred);
  }
  if (prod.length) {
    const plan = parseArtPlan(gameIssue?.body);
    let artPaths = null;
    if (plan) {
      artPaths = await tryGet(errors, 'art branch', async () => {
        try {
          const dir = await api('/contents/art/' + plan.slug + '?ref=' + encodeURIComponent('art/' + plan.slug));
          return Array.isArray(dir) ? dir.map((x) => x.path) : null;
        } catch (e) { if (e?.status === 404) return []; throw e; }
      });
      const head = await tryGet(errors, 'art branch commit', () => api('/commits?sha=' + encodeURIComponent('art/' + plan.slug) + '&per_page=1'));
      const t = Array.isArray(head) && head[0] ? Date.parse(head[0].commit?.committer?.date) : NaN;
      snap.artHeadAt = Number.isFinite(t) ? t : null;
    }
    const bridgeComments = await getBridge();
    for (const f of prod) {
      const fix = fixes.find((x) => x.number === f.number);
      const st = artRequestState({ fix, fixComments: fixComments[f.number], gameIssue, plan, artPaths: bridgeComments ? artPaths : null,
        bridgeComments: bridgeComments ?? [], laterIssues, now });
      st.sourceCreatedAt = fix.created_at;
      st.artHeadAt = snap.artHeadAt;
      snap.art[f.number] = st;
      snap.requests.push(st);
    }
    for (const pred of predecessors) {
      const comments = await tryGet(errors, 'FIX #' + pred.number + ' comments', () => pagedComments(api, pred.number));
      if (!comments || !bridgeComments) continue;
      const st = artRequestState({ fix: pred, fixComments: comments, gameIssue, plan, artPaths, bridgeComments, laterIssues, now });
      if (st.ledger.length) snap.requests.push({ ...st, sourceCreatedAt: pred.created_at });
    }
  }
  return finish(snap);
}

const isOwnerItem = (x) => x?.user?.login === OWNER;

function finish(snap) {
  const result = pipelineStage(snap);
  const requests = snap.requests.map((r) => ({ ...r, decision: redeliveryDecision(r, { now: snap.now, sourceCreatedAt: r.sourceCreatedAt }) }));
  return { ...result, requests, errors: snap.errors, checkedAt: new Date(snap.now).toISOString() };
}
