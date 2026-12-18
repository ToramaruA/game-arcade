// 取りこぼした依頼の再配送・上限到達・解消の記録（GitHub Actions から実行）。
// 既定はプレビュー（判定を Summary に出すだけ）。repository variable PIPELINE_RECOVERY_MODE=enabled のときだけ書き込む。
// 書き込みは「元 Issue への台帳コメント」と「PR #70 へのリレー」だけ。AI を直接起動しない。1回の実行で再配送は1件まで。
import fs from 'node:fs';
import { listOpen } from './game-orchestrator-core.mjs';
import { collectSnapshot, pagedComments } from './game-pipeline-snapshot.mjs';
import { BOT, BRIDGE_PR, POLICY, ledgerBody, relayMessage, markerJson, ART_RELAY, CLEF_RELAY } from './game-pipeline-core.mjs';

export function recoveryMode({ eventName, mode, actor, ref, input }) {
  if (mode !== 'enabled' || ref !== 'refs/heads/main') return 'preview';
  if (eventName === 'schedule') return 'live';
  if (eventName === 'workflow_dispatch' && actor === 'ToramaruA' && input === 'true') return 'live';
  return 'preview';
}

// 実際の書き込み。api はテストでモックにできる。
export async function runRecovery({ api, items, now = Date.now(), live, log = () => {}, recollect }) {
  const snap = await collectSnapshot({ api, items, now });
  const out = [];
  // 取得に1つでも失敗したら、この実行では何も書かない（台帳が読めないまま判断しない）
  if (snap.errors.length) live = false;
  let redelivered = 0;
  for (const req of snap.requests) {
    const d = req.decision;
    out.push({ id: req.id ?? req.type + ':' + req.source, status: req.status, action: d.action, next: d.nextAt ?? null });
    if (!live || d.action === 'none' || d.action === 'wait') continue;
    if (d.action === 'resolve') {
      await postLedger(api, req.source, { request_id: req.id, event: 'resolved', at: iso(now), evidence: req.evidence ?? req.status });
      log('resolved ' + req.id);
      continue;
    }
    if (d.action === 'exhausted') {
      await postLedger(api, req.source, { request_id: req.id, event: 'exhausted', at: iso(now), attempts: d.attempts });
      log('exhausted ' + req.id);
      continue;
    }
    if (d.action !== 'redeliver' || redelivered >= 1) continue;
    // 実行直前の最新確認：もう一度集め直して、同じ依頼が同じ回数で再配送対象のままか確かめる
    const fresh = await (recollect ?? (() => collectSnapshot({ api, items, now })))();
    const again = fresh.requests.find((r) => r.id === req.id);
    if (fresh.errors.length || !again || again.status !== req.status || again.decision.action !== 'redeliver' || again.decision.attempt !== d.attempt) { log('changed before redelivery ' + req.id); continue; }
    redelivered++;
    // 先に台帳へ記録する（claim）。記録できなければ配送しない。
    await postLedger(api, req.source, { request_id: req.id, event: 'redeliver', attempt: d.attempt, at: iso(now), reason: reasonOf(again) });
    try {
      const c = await api('/issues/' + BRIDGE_PR + '/comments', { method: 'POST', body: JSON.stringify({ body: relayMessage(again, d.attempt) }) });
      if (c?.user?.login !== BOT) throw Error('unverified relay');
      log('redelivered ' + req.id + ' attempt ' + d.attempt);
    } catch {
      // 結果不明：PR #70 を読み直して、届いていたかを確かめる。無条件には再送しない。
      let found = false;
      try {
        const marker = again.type === 'art' ? ART_RELAY : CLEF_RELAY;
        found = (await pagedComments(api, BRIDGE_PR)).some((c) => c.user?.login === BOT &&
          markerJson(c.body, marker)?.request_id === req.id && markerJson(c.body, marker)?.attempt === d.attempt);
      } catch { /* 読み直しも失敗：failed として記録し、待ち時間のあとで次の判断に回す */ }
      const nextHours = POLICY.redeliverAfterHours[Math.min(d.attempt - 1, POLICY.redeliverAfterHours.length - 1)];
      await postLedger(api, req.source, found
        ? { request_id: req.id, event: 'delivered', attempt: d.attempt, at: iso(now) }
        : { request_id: req.id, event: 'failed', attempt: d.attempt, at: iso(now), next_at: iso(now + nextHours * 3600e3) });
      log((found ? 'delivered(after recheck) ' : 'failed ') + req.id);
    }
  }
  return { snap, actions: out };
}
const iso = (t) => new Date(t).toISOString();
const reasonOf = (r) => ({ 'waiting-art': '絵が art ブランチに未着', 'art-ready-no-followup': '絵はあるが本制作の [FIX] が未着',
  'not-requested': '依頼の記録がない', 'waiting-chatgpt': '判定のあと設計の更新も GAME Issue もない' }[r.status] ?? r.status) + (r.ackOnly ? '（ACK のみ）' : '');

async function postLedger(api, number, entry) {
  const c = await api('/issues/' + number + '/comments', { method: 'POST', body: JSON.stringify({ body: ledgerBody(entry) }) });
  if (c?.user?.login !== BOT || !Number.isSafeInteger(c.id)) throw Error('Unverified ledger record');
  return c;
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY; const token = process.env.GITHUB_TOKEN; const summary = process.env.GITHUB_STEP_SUMMARY;
  if (repo !== 'ToramaruA/game-arcade' || !token || !summary || process.env.GITHUB_REF !== 'refs/heads/main') throw Error('Invalid execution context');
  const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' };
  const api = async (path, options = {}) => {
    const r = await fetch('https://api.github.com/repos/' + repo + path, { ...options, headers, signal: AbortSignal.timeout(20000) });
    if (!r.ok) { const e = Error('GitHub API HTTP ' + r.status); e.status = r.status; throw e; }
    return r.json();
  };
  const mode = recoveryMode({ eventName: process.env.GITHUB_EVENT_NAME, mode: process.env.PIPELINE_RECOVERY_MODE,
    actor: process.env.GITHUB_ACTOR, ref: process.env.GITHUB_REF, input: process.env.RECOVER_INPUT });
  const lines = [];
  const { snap, actions } = await runRecovery({ api, items: await listOpen({ repo, token }), live: mode === 'live', log: (s) => lines.push(s),
    recollect: async () => collectSnapshot({ api, items: await listOpen({ repo, token }) }) });
  const table = actions.map((a) => `| ${a.id} | ${a.status} | ${a.action} | ${a.next ?? ''} |`);
  fs.appendFileSync(summary, `## 取りこぼしの回収（${mode}）\n\n工程：${snap.label}\n\n| 依頼 | 状態 | 判断 | 次回 |\n|---|---|---|---|\n${table.join('\n') || '| なし | | | |'}\n\n${lines.join('\n')}\n` +
    (snap.errors.length ? '\n取得できなかった情報：' + snap.errors.join('、') + '\n' : ''));
  console.log('pipeline recovery ' + mode + ': ' + actions.map((a) => a.action).join(','));
}
if (import.meta.url === 'file://' + process.argv[1]) main().catch((e) => { console.error('Recovery failed: ' + e.message); process.exitCode = 1; });
