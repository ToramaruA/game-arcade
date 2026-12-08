import test from 'node:test';
import assert from 'node:assert/strict';
import {requestKey,recoveryDecision,hasAnyClaim,CLAIM} from '../scripts/clef-quota-recovery.mjs';
const key=requestKey('{"a":1}');
const due='2026-12-09T00:00:00.000Z';
const opts={designMode:false,revision:null,key,now:Date.parse(due)};
const data={schema_version:1,status:'deferred',reason:'Cloudflare Workers AI daily free allocation exhausted (error code 3036). Retry after UTC reset.',retry_after:due,request_sha256:key};
const comment=(change={},login='github-actions[bot]',id=1)=>({id,user:{login},body:'<!-- clef-game-idea-review:v1 -->\n```json\n'+JSON.stringify({...data,...change})+'\n```'});
test('only current verified daily quota deferral can resume',()=>{
 assert.equal(recoveryDecision([comment()],opts).allowed,true);
 for(const list of [[],[comment({request_sha256:undefined})],[comment({request_sha256:'other'})],[comment({reason:'3040'})],[comment({status:'ok'})],[comment({},'other')],[comment(),comment({status:'error'},undefined,2)]])
   assert.equal(recoveryDecision(list,opts).allowed,false);
 assert.equal(recoveryDecision([comment()],{...opts,now:opts.now-1}).allowed,false);
 assert.equal(requestKey('{"a":1}\n'),key);
});
test('one attempt per deferral; a later deferral is a different claim',()=>{
 const claim={id:2,user:{login:'github-actions[bot]'},body:CLAIM+'\n'+JSON.stringify({source_comment_id:1,request_sha256:key})};
 assert.equal(hasAnyClaim([claim],key),true);
 assert.equal(recoveryDecision([comment(),claim],opts).allowed,false);
 assert.equal(recoveryDecision([comment(),claim,comment({},undefined,3)],opts).allowed,true);
 assert.equal(recoveryDecision([comment(),{...claim,user:{login:'other'}}],opts).allowed,true);
});
