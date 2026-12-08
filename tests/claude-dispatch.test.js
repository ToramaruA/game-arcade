import test from 'node:test';
import assert from 'node:assert/strict';
import {CLAIM,dispatchGate,dispatchMode,validateFireUrl,fireRoutine} from '../scripts/claude-dispatch-core.mjs';
const game={number:12,title:'[GAME] test',state:'open',user:{login:'ToramaruA'}};
const fix={...game,number:13,title:'[FIX] test'};
test('only authorized open requests and no duplicate claim',()=>{
  assert.equal(dispatchGate(game,[game],[]),'eligible');
  assert.equal(dispatchGate({...game,user:{login:'external'}},[],[]),'invalid-request');
  assert.equal(dispatchGate({...game,state:'closed'},[],[]),'invalid-request');
  assert.equal(dispatchGate(game,[game,{...game,number:14,pull_request:{}}],[]),'game-pr-already-open');
  assert.equal(dispatchGate(fix,[fix,{...fix,number:15}],[]),'other-fix-open');
  assert.equal(dispatchGate(game,[game],[{user:{login:'github-actions[bot]'},body:CLAIM+'\nrecord'}]),'already-claimed');
  assert.equal(dispatchGate(game,[game],[{user:{login:'external'},body:CLAIM+'\nrecord'}]),'eligible');
});
test('manual and default modes cannot fire',()=>{
  const c={eventName:'issues',mode:'enabled',actor:'ToramaruA',ref:'refs/heads/main'};
  assert.equal(dispatchMode(c),'live');
  for(const x of [{mode:''},{eventName:'workflow_dispatch'},{actor:'external'},{ref:'refs/heads/other'}])assert.equal(dispatchMode({...c,...x}),'preview');
});
test('strict endpoint and minimal context',async()=>{
  const url='https://api.anthropic.com/v1/claude_code/routines/trig_123abc/fire';
  for(const u of ['https://api.anthropic.com.evil.test/v1/claude_code/routines/trig_123/fire',url+'?x=1',url+'/'])assert.throws(()=>validateFireUrl(u));
  let calls=0;
  const r=await fireRoutine({url,token:'test-token',number:12,fetchImpl:async(u,opts)=>{
    calls++;assert.equal(u,url);assert.equal(opts.redirect,'error');
    assert.deepEqual(JSON.parse(JSON.parse(opts.body).text),{repository:'ToramaruA/game-arcade',issue_number:12});
    return {ok:true,json:async()=>({type:'routine_fire',claude_code_session_id:'session_private'})};
  }});
  assert.equal(calls,1);assert.deepEqual(r,{status:'accepted'});
  assert.deepEqual(await fireRoutine({url,token:'test-token',number:12,fetchImpl:async()=>({ok:false,status:429})}),{status:'rejected',http:429});
});
