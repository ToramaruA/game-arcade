// Deterministic orchestration primitives; no AI calls or writes.
export function classifyOpen(items) {
  if (!Array.isArray(items)) throw new Error('Invalid issue list');
  const games=items.filter(x=>x.title?.startsWith('[GAME] '));
  const reviews=items.filter(x=>x.title?.startsWith('[CLEF-REVIEW] '));
  const gameIssues=games.filter(x=>!x.pull_request);
  const gamePRs=games.filter(x=>x.pull_request);
  let stage='idle';
  if (gameIssues.length>1 || gamePRs.length>1 || reviews.length>1 ||
      reviews.some(x=>x.pull_request || x.user?.login!=='ToramaruA') ||
      games.some(x=>x.user?.login!=='ToramaruA') || (games.length && reviews.length)) stage='conflict';
  else if (gamePRs.length) stage='game-pr-open';
  else if (gameIssues.length) stage='game-issue-open';
  else if (reviews.length) stage='clef-review-open';
  return {stage,games,reviews};
}

export function reviewGate(items,eventIssue) {
  const state=classifyOpen(items);
  if(state.stage!=='clef-review-open') return {allowed:false,reason:state.stage};
  const current=state.reviews[0];
  if(current.number!==eventIssue?.number || current.title!==eventIssue.title ||
      current.body!==eventIssue.body || current.state!=='open' ||
      eventIssue.user?.login!=='ToramaruA') return {allowed:false,reason:'stale-or-unauthorized-event'};
  return {allowed:true,reason:'current-review'};
}

export async function listOpen({repo,token,fetchImpl=fetch}) {
  if(repo!=='ToramaruA/game-arcade' || !token) throw new Error('Wrong repository or missing token');
  const items=[];
  for(let page=1;page<=100;page++){
    const response=await fetchImpl('https://api.github.com/repos/'+repo+'/issues?state=open&per_page=100&page='+page,{
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},
      signal:AbortSignal.timeout(30000),
    });
    if(!response.ok) throw new Error('Open issue/PR check failed: HTTP '+response.status);
    const batch=await response.json();
    if(!Array.isArray(batch)) throw new Error('Invalid open issue/PR list');
    items.push(...batch);
    if(batch.length<100) return items;
  }
  throw new Error('Open issue/PR list exceeds safety bound');
}
