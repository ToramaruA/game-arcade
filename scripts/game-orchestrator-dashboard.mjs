// Public dashboard: render only verified metadata, never raw issue bodies or secrets.
export const DASHBOARD=118;
export const MARKER='<!-- game-orchestration-dashboard:v1 -->';
const OWNER='ToramaruA';
const REPO='ToramaruA/game-arcade';
const ROOT='https://github.com/'+REPO;
const safeTitle=t=>String(t??'').replace(/[\r\n\u0000-\u001f]/g,' ').replace(/[^\p{L}\p{N}\p{P} ]/gu,'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])).replace(/[\\`*_{}\[\]()#+!|~@]/g,'\\$&').slice(0,160);
function link(item){
  if(!Number.isSafeInteger(item.number)||item.number<1) throw Error('Invalid record number');
  return '[#'+item.number+']('+ROOT+'/'+(item.pull_request?'pull':'issues')+'/'+item.number+') '+safeTitle(item.title);
}
export function reviewInfo(issue,comments){
  let request;
  try{request=JSON.parse(issue.body??'');}catch{}
  const phase=request?.phase==='design'?'design':'idea';
  const revision=phase==='design'&&Number.isSafeInteger(request.revision)?request.revision:null;
  const marker=phase==='design'?'<!-- clef-game-design-review:v1 -->':'<!-- clef-game-idea-review:v1 -->';
  for(const c of [...comments].reverse()){
    if(c.user?.login!=='github-actions[bot]'||!c.body?.startsWith(marker))continue;
    let data;
    try{data=JSON.parse(c.body.match(/```json\s*([\s\S]*?)\s*```/)?.[1]);}catch{continue;}
    if(data?.schema_version!==1 || (phase==='design'&&(revision===null||data.phase!=='design'||data.revision!==revision)))continue;
    if(!['ok','revise','deferred','error'].includes(data.status))continue;
    const retry=typeof data.retry_after==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(data.retry_after)?data.retry_after:null;
    return {phase,revision,status:data.status,retry};
  }
  return {phase,revision,status:'unknown',retry:null};
}
export const STATE_MARKER='<!-- pipeline-state:v1 -->';
const jst=t=>{const d=Date.parse(t??'');if(!Number.isFinite(d))return '不明';const x=new Date(d+9*3600e3);return (x.getUTCMonth()+1)+'/'+x.getUTCDate()+' '+String(x.getUTCHours()).padStart(2,'0')+':'+String(x.getUTCMinutes()).padStart(2,'0')+' JST';};
const ACTION={redeliver:'再配送の対象',wait:'待機中',exhausted:'再配送の上限に到達（手動対応）',resolve:'完了（解消を記録）',none:'—'};
const REQ={'waiting-art':'絵が未着','art-ready-no-followup':'絵はあるが本制作の依頼が未着','not-requested':'依頼の記録なし',ready:'絵は揃っている',complete:'完了（成果物を確認）','complete-partial':'完了（一部は代替）',inconsistent:'後続 Issue だけある（絵が未着）','waiting-chatgpt':'判定のあと未処理',resubmitted:'再提出済み',reviewing:'審査中','quota-wait':'無料枠の回復待ち','quota-due':'無料枠の再開時刻を過ぎた',error:'審査エラー',unknown:'証拠不足（不明）'};
// 工程の表示（スマホ向け）。p は collectSnapshot の結果。本文・秘密は出さない。
export function renderPipeline({p,checkedAt,runUrl,mode='preview'}){
  const lines=[MARKER,'## 現在の工程','','**'+safeTitle(p.label)+'**','',
    '- 担当：'+safeTitle(p.owner),
    '- 次の処理：'+safeTitle(p.next),
    '- 最終前進（成果物・記録の最新時刻）：'+(p.lastProgressAt?jst(p.lastProgressAt):'不明'),
    '- 新しい企画：'+(p.planningAllowed?'始めてよい':'始めない（進行中の作業あり）')];
  const active=p.requests.filter(r=>r.decision?.action!=='none'||!['complete','complete-partial','resubmitted'].includes(r.status));
  if(active.length){
    lines.push('','## 依頼と再配送');
    for(const r of active){
      const d=r.decision??{};
      lines.push('- `'+String(r.id??r.type+':'+r.source).replace(/[`\n]/g,'')+'`（#'+r.source+'）：'+(REQ[r.status]??'不明')+(r.ackOnly?'（ACK のみ）':'')+
        ' ／ '+(ACTION[d.action]??'—')+(Number.isInteger(d.attempts)?' ／ 配送 '+d.attempts+' 回':'')+(d.nextAt?' ／ 次回 '+jst(d.nextAt):'')+
        (r.reason?' ／ 理由：'+safeTitle(r.reason):''));
    }
    lines.push('（自動の再配送：'+(mode==='live'?'有効':'プレビューのみ。PIPELINE_RECOVERY_MODE=enabled で有効')+'）');
  }
  if(p.evidence.length){lines.push('','## 確認できた証拠');lines.push(...p.evidence.map(e=>'- '+safeTitle(e)));}
  lines.push('','## 手動対応が必要なこと');
  const manual=[...p.manual,...p.requests.filter(r=>r.decision?.action==='exhausted'||r.decision?.exhausted).map(r=>'#'+r.source+'：再配送の上限に達した。ChatGPT のタスク履歴を確認し、必要なら同じ依頼を手で頼む'),
    ...(p.errors?.length?['取得できなかった情報があります（'+p.errors.length+'件）。この表示は不完全です']:[])];
  lines.push(...(manual.length?manual.map(m=>'- '+safeTitle(m)):['- なし']));
  const fixes=p.fixes??[];
  if(fixes.length){
    const kind={handled:'対応済み・マージ待ち',unrelated:'新作と別件',production:'本制作',fix:'試作の修正'};
    lines.push('','## 修正依頼の仕分け');
    lines.push(...fixes.map(f=>'- [#'+f.number+']('+ROOT+'/issues/'+f.number+') '+(kind[f.kind]??'不明')+(f.handledBy?'（PR #'+f.handledBy+'）':'')+'：'+safeTitle(f.title)));
  }
  const state={schema_version:1,stage:p.stage,planning_allowed:p.planningAllowed,last_progress_at:p.lastProgressAt,checked_at:checkedAt,
    requests:p.requests.map(r=>({id:r.id??null,type:r.type,source:r.source,status:r.status,action:r.decision?.action??'none',next_at:r.decision?.nextAt??null}))};
  lines.push('','## 管理リンク',
    '- [集客ダッシュボード（PV・X投稿）]('+ROOT+'/issues/100)',
    '- [GitHub Actions 実行履歴]('+ROOT+'/actions)',
    '- [Claude Routines](https://claude.ai/code/routines)',
    '- [新しい修正依頼]('+ROOT+'/issues/new)',
    '- [運用ガイド]('+ROOT+'/blob/main/docs/game-orchestration.md)',
    '- [この表示の更新ログ]('+runUrl+')','',
    '自動確認：'+jst(checkedAt)+'（工程が進んだ時刻ではありません）',
    'GitHub 上の記録から自動更新する表示です。AI 内部の稼働・停止は直接見ていません（開始・終了の記録、成果物、経過時間で区別）。公開 Issue のため秘密情報を書かないでください。','',
    STATE_MARKER,'<details><summary>機械用の状態</summary>','','```json',JSON.stringify(state),'```','</details>');
  return lines.join('\n')+'\n';
}
export function renderDashboard({state,items=[],pr=null,review=null,checkedAt,runUrl}){
  const lines=[MARKER,'## 現在の開発状況',''];
  const fixes=items.filter(x=>!x.pull_request&&x.user?.login===OWNER&&x.title?.startsWith('[FIX] '));
  let next;
  if(state.stage==='game-pr-open'){
    if(fixes.length){lines.push('**制作PRあり・修正依頼が未完了**');next='修正Issueと制作PRの更新を確認。Claudeの実行中かどうかは未確認。';}
    else if(pr?.draft===true){lines.push('**試作PRあり・試遊確認段階**');next='プレビューを遊び、修正または本制作への承認を [FIX] Issue で伝える。試作はマージしない。';}
    else if(pr?.draft===false){lines.push('**制作PRあり・公開判断段階**');next='テスト結果とプレビューを確認し、人間が公開可否を決める。';}
    else{lines.push('**制作PRあり**');next='PRで現在の段階を確認する。';}
  }else if(state.stage==='game-issue-open'){
    lines.push('**制作依頼あり・PR未作成**');next='制作IssueとClaude Routinesを確認。実行中・未起動・停止は区別できない。';
  }else if(state.stage==='clef-review-open'){
    lines.push('**'+(review?.phase==='design'?'詳細設計':'企画')+'の審査依頼あり**');
    if(review?.revision!==null&&review?.revision!==undefined)lines.push('設計 revision: '+review.revision);
    const result={ok:'合格',revise:'修正が必要',deferred:'利用上限による保留',error:'審査エラー',unknown:'確認できる結果なし'};
    lines.push('最新の記録済み判定：'+(result[review?.status]??'不明')+'（現行本文への有効性・処理済みかは別途確認）');
    if(review?.status==='deferred'&&review.retry)lines.push('記録された再開可能時刻：'+review.retry+'（UTC）');
    next='審査IssueとActionsの実行結果を確認。';
  }else if(state.stage==='idle'){lines.push('**進行中の企画・新作記録なし**');next='既存の企画起動条件に従う。AI内部の実行状況は未確認。';}
  else if(state.stage==='conflict'){lines.push('**競合・不正な記録あり**');next='新規審査を進めず、Issue/PRを確認する。';}
  else{lines.push('**状態取得に失敗**');next='待機中とはみなさず、実行ログを確認する。';}
  lines.push('','**次に確認すること：** '+next,'','## 関連する依頼・PR');
  const records=[...(state.games??[]),...(state.reviews??[]),...fixes];
  lines.push(...(records.length?records.map(x=>'- '+link(x)):['- なし／未確認']));
  lines.push('','## AIの担当','企画・画像：ChatGPT ／ 審査：Clef ／ 制作：Claude Code','（現在の運用構成。モデルの自動切替は未実装）','','## 管理リンク',
    '- [集客ダッシュボード（PV・X投稿）]('+ROOT+'/issues/100)',
    '- [GitHub Actions 実行履歴]('+ROOT+'/actions)',
    '- [Claude Routines](https://claude.ai/code/routines)',
    '- [新しい修正依頼]('+ROOT+'/issues/new)',
    '- [運用ガイド]('+ROOT+'/blob/main/docs/game-orchestration.md)',
    '- [この表示の更新ログ]('+runUrl+')','','最終確認：'+checkedAt+'（UTC）',
    'GitHub上の記録から自動更新する表示です。AI内部の稼働・停止を直接監視するものではありません。公開Issueのため秘密情報を書かないでください。');
  return lines.join('\n')+'\n';
}
export async function publishDashboard({api,body}){
  const path='/issues/'+DASHBOARD;
  const current=await api(path);
  if(current.number!==DASHBOARD||current.state!=='open'||current.pull_request||
     current.user?.login!==OWNER||current.title!=='[DASHBOARD] ゲーム開発管理'||
     !current.body?.startsWith(MARKER))throw Error('Dashboard identity check failed');
  await api(path,{method:'PATCH',body:JSON.stringify({body})});
}
