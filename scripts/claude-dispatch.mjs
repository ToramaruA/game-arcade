import fs from 'node:fs';
import {listOpen} from './game-orchestrator-core.mjs';
import {CLAIM,RESULT,REPO,validNumber,dispatchGate,validateFireUrl,fireRoutine,dispatchMode} from './claude-dispatch-core.mjs';
const token=process.env.GITHUB_TOKEN,repo=process.env.GITHUB_REPOSITORY;
const summary=process.env.GITHUB_STEP_SUMMARY;
if(repo!==REPO||!token||!summary||process.env.GITHUB_REF!=='refs/heads/main')throw Error('Invalid execution context');
const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'};
async function api(path,options={}){
  const r=await fetch('https://api.github.com/repos/'+repo+path,{...options,headers,signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('GitHub API HTTP '+r.status);
  return r.json();
}
async function getComments(number){
  const comments=[];
  for(let page=1;page<=100;page++){
    const batch=await api('/issues/'+number+'/comments?per_page=100&page='+page);
    if(!Array.isArray(batch))throw Error('Invalid comment list');
    comments.push(...batch);
    if(batch.length<100)return comments;
  }
  throw Error('Comment safety bound');
}
function report(text){fs.appendFileSync(summary,'## Claude dispatch\n\n'+text+'\n');console.log(text);}
async function main(){
  const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
  const eventName=process.env.GITHUB_EVENT_NAME;
  const number=eventName==='issues'?event.issue?.number:Number(event.inputs?.issue_number);
  if(!validNumber(number))throw Error('Invalid issue number');
  const mode=dispatchMode({eventName,mode:process.env.CLAUDE_DISPATCH_MODE,actor:process.env.GITHUB_ACTOR,ref:process.env.GITHUB_REF});
  const issue=await api('/issues/'+number);
  const items=await listOpen({repo,token});
  const comments=await getComments(number);
  const strict=process.env.CLAUDE_DISPATCH_GATE!=='pipeline';
  const gate=dispatchGate(issue,items,comments,{strict});
  report('Issue #'+number+' — '+mode+' — '+gate);
  if(gate!=='eligible'||mode!=='live')return;
  // Never claim if configuration is missing. Never auto-retry an ambiguous dispatch.
  const url=validateFireUrl(process.env.CLAUDE_ROUTINE_FIRE_URL);
  const routineToken=process.env.CLAUDE_ROUTINE_TOKEN;
  if(!routineToken)throw Error('Missing routine token');
  const current=await api('/issues/'+number);
  if(dispatchGate(current,await listOpen({repo,token}),await getComments(number),{strict})!=='eligible'||
     current.title!==issue.title||current.body!==issue.body){report('Request changed; not dispatched.');return;}
  const claim=await api('/issues/'+number+'/comments',{method:'POST',body:JSON.stringify({body:CLAIM+'\nGitHub Actionsが制作依頼を受理。起動結果が不明な場合は自動再送しません。'})});
  if(claim.user?.login!=='github-actions[bot]'||!validNumber(claim.id))throw Error('Unverified claim');
  let result;
  try{result=await fireRoutine({url,token:routineToken,number});}catch{result={status:'unknown'};}
  const body=RESULT+'\n'+JSON.stringify({status:result.status,...(Number.isInteger(result.http)?{http:result.http}:{})})+
    '\n'+(result.status==='accepted'?'Claudeに起動依頼が受理されました。実行完了は未確認。':'起動が確認できません。Claude Routinesの履歴を確認してください。自動再送はしません。');
  await api('/issues/'+number+'/comments',{method:'POST',body:JSON.stringify({body})});
  report('Dispatch '+result.status);
  if(result.status!=='accepted')process.exitCode=1;
}
main().catch(()=>{report('Dispatch failed; inspect configuration and issue records. No automatic retry.');process.exitCode=1;});
