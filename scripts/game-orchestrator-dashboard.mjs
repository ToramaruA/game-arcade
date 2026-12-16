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
