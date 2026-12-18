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

import {renderDashboard,reviewInfo,publishDashboard,MARKER} from '../scripts/game-orchestrator-dashboard.mjs';
const context={checkedAt:'2026-12-08T00:00:00Z',runUrl:'https://github.com/ToramaruA/game-arcade/actions/runs/1'};
test('dashboard distinguishes draft and ready PR, and unknown state',()=>{
  const state=classifyOpen([game,pr]);
  assert.match(renderDashboard({...context,state,pr:{draft:true}}),/試遊確認段階/);
  assert.match(renderDashboard({...context,state,pr:{draft:false}}),/公開判断段階/);
  assert.match(renderDashboard({...context,state:{stage:'unavailable'}}),/状態取得に失敗/);
  assert.match(renderDashboard({...context,state,pr:{draft:true},items:[{...game,title:'[FIX] test'}]}),/修正依頼が未完了/);
  assert.match(renderDashboard({...context,state:{stage:'idle'}}),/\[集客ダッシュボード（PV・X投稿）\]\(https:\/\/github\.com\/ToramaruA\/game-arcade\/issues\/100\)/);
});
test('only bot results with matching design revision are displayed',()=>{
  const req={body:JSON.stringify({phase:'design',revision:2})};
  const c=(revision,status,login='github-actions[bot]')=>({user:{login},body:'<!-- clef-game-design-review:v1 -->\n```json\n'+JSON.stringify({schema_version:1,phase:'design',revision,status})+'\n```'});
  assert.equal(reviewInfo(req,[c(1,'ok'),c(2,'error','other')]).status,'unknown');
  assert.equal(reviewInfo(req,[c(2,'revise'),c(1,'ok')]).status,'revise');
});
test('dashboard updates only the dedicated open owner issue with marker',async()=>{
  const current={number:118,state:'open',title:'[DASHBOARD] ゲーム開発管理',user:{login:'ToramaruA'},body:MARKER};
  let writes=0;
  const api=async(path,options)=>{assert.equal(path,'/issues/118');if(options){writes++;assert.equal(options.method,'PATCH');}else return current;};
  await publishDashboard({api,body:MARKER});
  assert.equal(writes,1);
  for(const change of [{state:'closed'},{body:'other'},{user:{login:'other'}},{pull_request:{}}]){
    await assert.rejects(publishDashboard({api:async(path,opts)=>{if(opts)writes++;return {...current,...change};},body:MARKER}));
  }
  assert.equal(writes,1);
});
