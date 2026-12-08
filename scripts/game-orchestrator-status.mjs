import fs from 'node:fs';
import {classifyOpen,listOpen} from './game-orchestrator-core.mjs';
import {renderDashboard,reviewInfo,publishDashboard} from './game-orchestrator-dashboard.mjs';
const repo=process.env.GITHUB_REPOSITORY;
const summary=process.env.GITHUB_STEP_SUMMARY;
const token=process.env.GITHUB_TOKEN;
if(repo!=='ToramaruA/game-arcade'||!token||!summary)throw Error('Invalid context');
async function api(path,options={}){
  const r=await fetch('https://api.github.com/repos/'+repo+path,{
    ...options,headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('GitHub API HTTP '+r.status);
  return r.json();
}
const checkedAt=new Date().toISOString();
const runId=process.env.GITHUB_RUN_ID;
if(!/^\d+$/.test(runId??''))throw Error('Invalid run ID');
const runUrl='https://github.com/'+repo+'/actions/runs/'+runId;
let body;
try{
  const items=await listOpen({repo,token});
  const state=classifyOpen(items);
  let pr=null,review=null;
  if(state.stage==='game-pr-open'){
    const item=state.games.find(x=>x.pull_request);
    pr=await api('/pulls/'+item.number);
  }
  if(state.stage==='clef-review-open'){
    const issue=state.reviews[0];
    const comments=[];
    for(let page=1;page<=100;page++){
      const batch=await api('/issues/'+issue.number+'/comments?per_page=100&page='+page);
      if(!Array.isArray(batch))throw Error('Invalid comment list');
      comments.push(...batch);
      if(batch.length<100)break;
      if(page===100)throw Error('Comment count safety bound');
    }
    review=reviewInfo(issue,comments);
  }
  body=renderDashboard({state,items,pr,review,checkedAt,runUrl});
  if(state.stage==='conflict')process.exitCode=1;
}catch{
  body=renderDashboard({state:{stage:'unavailable'},checkedAt,runUrl});
  console.error('Unable to verify orchestration status');
  process.exitCode=1;
}
fs.appendFileSync(summary,body);
try{await publishDashboard({api,body});}catch{
  console.error('Dashboard update failed; see this run summary');
  process.exitCode=1;
}
