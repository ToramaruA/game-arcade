import fs from 'node:fs';
import {classifyOpen,listOpen} from './game-orchestrator-core.mjs';
const repo=process.env.GITHUB_REPOSITORY;
const summary=process.env.GITHUB_STEP_SUMMARY;
if(!summary) throw new Error('Missing summary path');
try{
  const state=classifyOpen(await listOpen({repo,token:process.env.GITHUB_TOKEN}));
  const labels={idle:'No open game or review; existing trigger rules still apply.',
    'clef-review-open':'Planning / review / design / art handoff in progress.',
    'game-issue-open':'Game request open; inspect Claude routine and issue comments.',
    'game-pr-open':'Game PR open; inspect preview, draft status and human approval.',
    conflict:'Conflicting or unauthorized records; stop and inspect.'};
  const lines=['# Game arcade orchestration','','**State:** '+state.stage,'',labels[state.stage],'','## Open records'];
  for(const [kind,items] of [['Game',state.games],['Review',state.reviews]]){
    for(const item of items){
      if(!Number.isSafeInteger(item.number)) throw new Error('Invalid number');
      const type=item.pull_request?'pull':'issues';
      lines.push('- '+kind+' [#'+item.number+'](https://github.com/'+repo+'/'+type+'/'+item.number+')');
    }
  }
  lines.push('','Read-only snapshot. Does not assert AI execution status or authorize publication.');
  fs.appendFileSync(summary,lines.join('\n')+'\n');
  console.log('Orchestration state: '+state.stage);
  if(state.stage==='conflict') process.exitCode=1;
}catch{
  fs.appendFileSync(summary,'# Game arcade orchestration\n\nUnable to verify repository state. Do not assume idle.\n');
  console.error('Orchestration state unavailable');
  process.exitCode=1;
}
