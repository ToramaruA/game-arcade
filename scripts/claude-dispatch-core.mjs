// Claude Routines API adapter. Preview by default; no secrets or session URLs in public logs.
export const CLAIM='<!-- claude-dispatch-claim:v1 -->';
export const RESULT='<!-- claude-dispatch-result:v1 -->';
export const REPO='ToramaruA/game-arcade';
export function validNumber(n){return Number.isSafeInteger(n)&&n>0;}
import {blockingFixes} from './game-pipeline-core.mjs';
// strict=true（既定）は従来どおり、ほかの open FIX があれば止める。strict=false は対応済み・別件の FIX では止めない。
export function dispatchGate(issue,items,comments,{strict=true}={}){
  if(!validNumber(issue?.number)||issue.state!=='open'||issue.pull_request||
     issue.user?.login!=='ToramaruA'||!/^\[(GAME|FIX)\] /.test(issue.title??''))return 'invalid-request';
  if(comments.some(c=>c.user?.login==='github-actions[bot]'&&c.body?.startsWith(CLAIM+'\n')))return 'already-claimed';
  if(issue.title.startsWith('[GAME] ')&&items.some(x=>x.pull_request&&x.title?.startsWith('[GAME] ')))return 'game-pr-already-open';
  if(strict?items.some(x=>!x.pull_request&&x.number!==issue.number&&x.user?.login==='ToramaruA'&&x.title?.startsWith('[FIX] ')):
     blockingFixes(issue,items).length)return 'other-fix-open';
  return 'eligible';
}
export function validateFireUrl(url){
  if(typeof url!=='string'||!/^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]+\/fire$/.test(url))throw Error('Invalid routine endpoint');
  return url;
}
export async function fireRoutine({url,token,number,fetchImpl=fetch}){
  validateFireUrl(url);
  if(!token||!validNumber(number))throw Error('Invalid routine configuration');
  const response=await fetchImpl(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+token,'anthropic-beta':'experimental-cc-routine-2026-04-01','anthropic-version':'2023-06-01','Content-Type':'application/json'},
    body:JSON.stringify({text:JSON.stringify({repository:REPO,issue_number:number})})});
  if(!response.ok)return {status:'rejected',http:response.status};
  const data=await response.json();
  if(data?.type!=='routine_fire'||typeof data.claude_code_session_id!=='string')throw Error('Unexpected routine response');
  return {status:'accepted'};
}
export function dispatchMode({eventName,mode,actor,ref}){
  return eventName==='issues'&&mode==='enabled'&&actor==='ToramaruA'&&ref==='refs/heads/main'?'live':'preview';
}
