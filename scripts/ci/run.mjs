// This entry point is only used by the publication CI; npm test remains full.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { chooseScope } from './scope.mjs';
import { gameDirs } from '../../tests/helpers.js';

function command(cmd, args, env = {}) { return { cmd, args, env }; }

export function commandsForPlan(plan) {
  const site = command('node', ['--test', 'scripts/ci/site.test.mjs']);
  if (plan.mode === 'full') return [command('npm', ['test']), site];
  if (!['site', 'games'].includes(plan.mode)) throw Error('Invalid CI plan');
  const common = command('node', ['--test', 'tests/static.test.js', 'tests/x-autopost.test.js']);
  if (plan.mode === 'site') return [common, site];
  if (!plan.games.length) throw Error('No games in the games plan');
  return [
    common, site,
    command('node', [
      '--test', ...plan.games.map(slug => 'tests/games/' + slug + '.test.js'),
      'tests/smoke.test.js', 'tests/autoplay.test.js', 'tests/ui-check.test.js',
    ], { ARCADE_CI_GAMES: JSON.stringify(plan.games) }),
  ];
}

export function run() {
  const games = gameDirs();
  let event;
  try { event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')); }
  catch { /* No trusted event data: chooseScope falls back to full. */ }
  const plan = chooseScope(process.env.GITHUB_EVENT_NAME, event, games);
  console.log('CI scope:', JSON.stringify(plan));
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      '### Test scope\n\nMode: ' + plan.mode + '\n\nSelected games: ' +
      (plan.mode === 'full' ? 'all' : plan.games.join(', ') || 'none') + '\n');
  }
  // A missing standard per-game test is not a successful (empty) test selection.
  // All current games have this file, and new games must provide it too.
  for (const slug of games) {
    if (!fs.statSync('tests/games/' + slug + '.test.js', { throwIfNoEntry: false })?.isFile()) {
      throw Error('Missing logic tests for ' + slug);
    }
  }
  let failed = false;
  for (const { cmd, args, env } of commandsForPlan(plan)) {
    // Scope is injected only for the selected game test process. It cannot leak
    // into npm test or the common/site tests.
    const childEnv = { ...process.env };
    delete childEnv.ARCADE_CI_GAMES;
    Object.assign(childEnv, env);
    console.log('Running:', cmd, JSON.stringify(args), JSON.stringify(env));
    const result = spawnSync(cmd, args, { stdio: 'inherit', env: childEnv });
    if (result.error) console.error(result.error);
    if (result.status !== 0) failed = true;
  }
  if (failed) process.exitCode = 1;
}

// Importing this module in scope tests must not start a test run.
import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
