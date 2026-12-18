import fs from 'node:fs';
import {listOpen} from './game-orchestrator-core.mjs';
import {renderDashboard,renderPipeline,publishDashboard} from './game-orchestrator-dashboard.mjs';
import {collectSnapshot} from './game-pipeline-snapshot.mjs';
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
// 工程の判定（読み取りのみ）。取れない情報は unknown として表示し、進行中と断定しない。
const apiStatus=async(path,options)=>{try{return await api(path,options);}catch(e){const m=/HTTP (\d+)/.exec(e.message);if(m)e.status=Number(m[1]);throw e;}};
try{
  const items=await listOpen({repo,token});
  const p=await collectSnapshot({api:apiStatus,items});
  body=renderPipeline({p,checkedAt,runUrl,mode:process.env.PIPELINE_RECOVERY_MODE==='enabled'?'live':'preview'});
  if(p.stage==='conflict')process.exitCode=1;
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
