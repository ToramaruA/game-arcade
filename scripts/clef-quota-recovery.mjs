import {createHash} from 'node:crypto';

export const CLAIM='<!-- clef-quota-recovery-claim:v1 -->';
const BOT='github-actions[bot]';
export function requestKey(body){
  if(typeof body!=='string'||!body.trim())throw Error('Missing review body');
  return createHash('sha256').update(body.trim()).digest('hex');
}
export function latestVerdict(comments,{designMode,revision}){
  const marker=designMode?'<!-- clef-game-design-review:v1 -->':'<!-- clef-game-idea-review:v1 -->';
  for(const c of [...comments].reverse()){
    if(c.user?.login!==BOT||!c.body?.startsWith(marker))continue;
    let data;
    try{data=JSON.parse(c.body.match(/```json\s*([\s\S]*?)\s*```/)?.[1]);}catch{return null;}
    // Do not fall back to an older verdict if the latest one is inconsistent.
    if(data?.schema_version!==1||!Number.isSafeInteger(c.id)||
       (designMode&&(data.phase!=='design'||data.revision!==revision)))return null;
    return {id:c.id,data};
  }
  return null;
}
export function claimBody(verdictId,key){
  return CLAIM+'\n'+JSON.stringify({source_comment_id:verdictId,request_sha256:key});
}
export function hasClaim(comments,verdictId,key){
  return comments.some(c=>{
    if(c.user?.login!==BOT||!c.body?.startsWith(CLAIM+'\n'))return false;
    try{const d=JSON.parse(c.body.slice(CLAIM.length+1));return d.source_comment_id===verdictId&&d.request_sha256===key;}catch{return false;}
  });
}
export function hasAnyClaim(comments,key){
  return comments.some(c=>{
    if(c.user?.login!==BOT||!c.body?.startsWith(CLAIM+'\n'))return false;
    try{return JSON.parse(c.body.slice(CLAIM.length+1)).request_sha256===key;}catch{return false;}
  });
}
export function recoveryDecision(comments,{designMode,revision,key,now=Date.now()}){
  const verdict=latestVerdict(comments,{designMode,revision});
  const d=verdict?.data;
  if(!d||d.request_sha256!==key)return {allowed:false,reason:'no-current-hashed-verdict'};
  if(d.status!=='deferred'||typeof d.reason!=='string'||!d.reason.includes('error code 3036'))return {allowed:false,reason:'not-daily-quota'};
  if(typeof d.retry_after!=='string'||!/^\d{4}-\d\d-\d\dT00:00:00\.000Z$/.test(d.retry_after)||
     !Number.isFinite(Date.parse(d.retry_after))||now<Date.parse(d.retry_after))return {allowed:false,reason:'not-due'};
  if(hasClaim(comments,verdict.id,key))return {allowed:false,reason:'already-claimed'};
  return {allowed:true,reason:'due',sourceId:verdict.id};
}
export async function readReviewComments({commentUrl,headers,fetchImpl=fetch}){
  const comments=[];
  for(let page=1;page<=100;page++){
    const r=await fetchImpl(commentUrl+'?per_page=100&page='+page,{headers,signal:AbortSignal.timeout(30000)});
    if(!r.ok)throw Error('Cannot verify review comments');
    const batch=await r.json();
    if(!Array.isArray(batch))throw Error('Invalid review comments');
    comments.push(...batch);
    if(batch.length<100)return comments;
  }
  throw Error('Review comment safety bound');
}
