import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { classifyPaths, chooseScope } from './scope.mjs';
import { commandsForPlan } from './run.mjs';
import { selectGameDirs } from '../../tests/helpers.js';

const known = ['sweets-sumo', 'sunlit-giant-movers', 'new-game'];
const scope = paths => classifyPaths(paths, known);

test('game edits, rule tests, autoplay and assets select only the owning game', () => {
  for (const f of ['site/games/sweets-sumo/game.js', 'tests/games/sweets-sumo.test.js',
    'tests/autoplay/sweets-sumo.mjs', 'site/games/sweets-sumo/art/cat.png']) {
    assert.deepEqual(scope([f]).games, ['sweets-sumo']);
    assert.equal(scope([f]).mode, 'games');
  }
});
test('normal new game PR including generated metadata and documentation stays scoped', () => {
  const p = scope(['site/games/new-game/index.html', 'tests/games/new-game.test.js',
    'tests/autoplay/new-game.mjs', 'site/games/games.json', 'site/index.html',
    'site/sitemap.xml', 'docs/taste.md', 'docs/next-game-workflow.md']);
  assert.equal(p.mode, 'games');
  assert.deepEqual(p.games, ['new-game']);
});
test('multiple game changes form a union, including moves between existing games', () => {
  assert.deepEqual(scope(['tests/games/sweets-sumo.test.js',
    'site/games/sunlit-giant-movers/logic.js', 'site/games/sweets-sumo/index.html']).games,
    ['sunlit-giant-movers', 'sweets-sumo']);
});
test('PR #150: only ads.txt, home and privacy page select site tests', () => {
  assert.deepEqual(scope(['site/ads.txt', 'site/index.html', 'site/privacy.html']).mode, 'site');
});
test('operator and contact page changes select site tests', () => {
  assert.equal(scope(['site/about.html', 'site/contact.html', 'site/assets/contact.js']).mode, 'site');
});
test('shared or unknown changes always override a narrow scope', () => {
  for (const f of ['package.json', 'package-lock.json', 'scripts/ui-check.mjs', 'scripts/site-index.js',
    'scripts/ci/scope.mjs', 'templates/game/index.html', 'tests/helpers.js', 'tests/autoplay/lib/players.mjs',
    'tests/static.test.js', '.github/workflows/test.yml', 'site/_headers', 'site/assets/shared.js',
    'site/games/deleted-game/game.js', 'tests/games/other.test.js', 'new-file.txt', 'docs/operations.md',
    'site/games/sweets-sumo/../sunlit-giant-movers/game.js']) {
    assert.equal(scope([f, 'site/games/sweets-sumo/game.js']).mode, 'full', f);
  }
  assert.equal(scope([]).mode, 'full');
  assert.equal(scope(null).mode, 'full');
  assert.equal(scope(['docs/taste.md']).mode, 'full');
  assert.equal(scope(['site/ads.txt', 'docs/taste.md']).mode, 'full');
});
test('game subprocess selection is opt-in, validated and cannot select zero games', () => {
  assert.deepEqual(selectGameDirs(known, undefined), known);
  assert.deepEqual(selectGameDirs(known, '["new-game"]'), ['new-game']);
  for (const invalid of ['[]','["missing"]','["new-game","new-game"]','"new-game"','not json']) {
    assert.throws(() => selectGameDirs(known, invalid), invalid);
  }
});
test('execution plan retains full npm test and all required selected-game suites', () => {
  const f = commandsForPlan({ mode: 'full', games: [] });
  assert.deepEqual(f[0].args, ['test']);
  assert.deepEqual(f[0].env, {});
  assert.ok(f.some(c => c.args.includes('scripts/ci/site.test.mjs')));
  const s = commandsForPlan({ mode: 'site', games: [] });
  assert.ok(s.some(c => c.args.includes('tests/static.test.js')));
  assert.ok(s.some(c => c.args.includes('tests/x-autopost.test.js')));
  assert.ok(s.some(c => c.args.includes('scripts/ci/site.test.mjs')));
  assert.ok(!s.some(c => c.args.includes('tests/ui-check.test.js')));
  const g = commandsForPlan({ mode: 'games', games: ['new-game','sweets-sumo'] });
  const selected = g.find(c => c.env.ARCADE_CI_GAMES);
  for (const file of ['tests/games/new-game.test.js', 'tests/games/sweets-sumo.test.js',
    'tests/smoke.test.js', 'tests/autoplay.test.js', 'tests/ui-check.test.js']) assert.ok(selected.args.includes(file));
  assert.equal(selected.env.ARCADE_CI_GAMES, '["new-game","sweets-sumo"]');
  assert.ok(!selected.args.includes('tests/games/sunlit-giant-movers.test.js'));
  assert.throws(() => commandsForPlan({ mode: 'games', games: [] }));
});

// Exercise real Git, not just mocked lists: PR merge parents, push ancestry,
// both sides of a rename, and failure-safe fallback.
test('real git diff reads PR merge changes and push ranges without path truncation', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'arcade-ci-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = args => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] });
  function write(file, value) {
    const target = path.join(dir, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, value);
  }
  function commit(msg) { git(['add', '-A']); git(['commit','-m',msg]); return git(['rev-parse','HEAD']).trim(); }
  git(['init','-b','main']);
  git(['config','user.name','CI test']); git(['config','user.email','ci@example.invalid']);
  write('site/index.html', 'base');
  write('site/games/sweets-sumo/space name.txt', 'asset');
  const base = commit('base');
  git(['switch','-c','pr']);
  write('site/ads.txt','seller');
  const head = commit('ads');
  git(['switch','main']); git(['merge','--no-ff','pr','-m','merge PR']);
  const merged = git(['rev-parse','HEAD']).trim();
  const prEvent = { pull_request: { base: { sha: base }, head: { sha: head } } };
  assert.equal(chooseScope('pull_request', prEvent, known, git).mode,'site');
  assert.equal(chooseScope('push', { before: base, after: merged, ref:'refs/heads/main' }, known, git).mode,'site');
  assert.equal(chooseScope('pull_request', { pull_request: { base: { sha: head }, head: { sha: base } } }, known, git).mode,'full');
  assert.equal(chooseScope('push', { before: base, after: merged, ref:'refs/heads/main', forced:true }, known, git).mode,'full');
  assert.equal(chooseScope('push', { before: '0'.repeat(40), after: merged, ref:'refs/heads/main' }, known, git).mode,'full');
  assert.equal(chooseScope('schedule', {}, known, git).mode,'full');
  assert.equal(chooseScope('workflow_dispatch', {}, known, git).mode,'full');
  assert.equal(chooseScope('pull_request', null, known, git).mode,'full');
  const dest = path.join(dir,'site/games/sunlit-giant-movers');
  mkdirSync(dest,{recursive:true});
  renameSync(path.join(dir,'site/games/sweets-sumo/space name.txt'),path.join(dest,'space name.txt'));
  const next = commit('move');
  assert.deepEqual(chooseScope('push', { before: merged, after: next, ref:'refs/heads/main' },known,git).games,
    ['sunlit-giant-movers','sweets-sumo']);
  assert.equal(chooseScope('push', { before: 'a'.repeat(40), after: next, ref:'refs/heads/main' },known,git).mode,'full');
});
