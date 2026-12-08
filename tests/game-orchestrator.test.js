import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyOpen,reviewGate,listOpen} from '../scripts/game-orchestrator-core.mjs';
const issue={number:1,title:'[CLEF-REVIEW] test',body:'{}',state:'open',user:{login:'ToramaruA'}};
const game={number:2,title:'[GAME] test',state:'open',user:{login:'ToramaruA'}};
const pr={...game,number:3,pull_request:{}};
test('normal lifecycle',()=>{
  assert.equal(classifyOpen([]).stage,'idle');
  assert.equal(classifyOpen([issue]).stage,'clef-review-open');
  assert.equal(classifyOpen([game]).stage,'game-issue-open');
  assert.equal(classifyOpen([game,pr]).stage,'game-pr-open');
});
test('review gate allows only current authorized review',()=>{
  assert.equal(reviewGate([issue],issue).allowed,true);
  for(const items of [[],[game],[issue,game],[issue,{...issue,number:4}],[{...issue,user:{login:'other'}}]]){
    assert.equal(reviewGate(items,issue).allowed,false);
  }
  assert.equal(reviewGate([issue],{...issue,body:'old'}).allowed,false);
  assert.equal(reviewGate([issue],{...issue,title:'old'}).allowed,false);
  assert.equal(reviewGate([issue],{...issue,number:9}).allowed,false);
});
test('duplicate games and unauthorized records fail closed',()=>{
  assert.equal(classifyOpen([game,{...game,number:4}]).stage,'conflict');
  assert.equal(classifyOpen([game,{...game,number:4,user:{login:'other'}}]).stage,'conflict');
  assert.equal(classifyOpen([{...issue,pull_request:{}}]).stage,'conflict');
});
test('paginated inventory and failure',async()=>{
  let calls=0;
  const full=Array.from({length:100},(_,number)=>({number,title:'other'}));
  const items=await listOpen({repo:'ToramaruA/game-arcade',token:'test',fetchImpl:async()=>({ok:true,json:async()=>++calls===1?full:[issue]})});
  assert.equal(calls,2);
  assert.equal(items.length,101);
  await assert.rejects(listOpen({repo:'ToramaruA/game-arcade',token:'test',fetchImpl:async()=>({ok:false,status:403})}));
});
