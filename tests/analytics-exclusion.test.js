import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, GAMES_DIR, gameDirs } from './helpers.js';
import { EXCLUSION_KEY, PRODUCTION_ORIGIN, isExcluded, setExcluded, installAnalytics } from '../site/assets/analytics.js';

function storage() {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
}
function documentMock(existing = false) {
  const scripts = [];
  return { scripts, querySelector: () => existing || scripts[0] || null, createElement: () => ({ setAttribute(k,v) { this[k] = v; } }), head: { appendChild: s => scripts.push(s) } };
}

test('除外登録・再読み込み相当・解除。他のセーブと独立', () => {
  const s = storage();
  s.setItem('game-save', '42');
  assert.equal(isExcluded(s), false);
  assert.equal(setExcluded(s, true), true);
  assert.equal(s.getItem(EXCLUSION_KEY), '1');
  assert.equal(isExcluded(s), true);
  assert.equal(isExcluded(storage()), false);
  assert.equal(setExcluded(s, false), true);
  assert.equal(isExcluded(s), false);
  assert.equal(s.getItem('game-save'), '42');
});

test('一般アクセスは1回だけビーコンを読み込む', () => {
  const doc = documentMock();
  const args = {doc, origin: PRODUCTION_ORIGIN, storage: storage(), token: 'test-token'};
  assert.equal(installAnalytics(args), true);
  assert.equal(installAnalytics(args), false);
  assert.equal(doc.scripts.length, 1);
  assert.equal(doc.scripts[0].type, 'module');
  assert.equal(doc.scripts[0].src, 'https://static.cloudflareinsights.com/beacon.min.js');
  assert.deepEqual(JSON.parse(doc.scripts[0]['data-cf-beacon']), { token: 'test-token' });
});

test('除外・プレビュー・未設定・既存タグはビーコンを追加しない', () => {
  const s = storage();
  setExcluded(s, true);
  for (const args of [
    {storage:s}, {origin:'https://preview.game-arcade-bdt.pages.dev'},
    {origin:'http://localhost:8080'}, {token:''}, {doc:documentMock(true)}
  ]) {
    const input = {doc:documentMock(), origin:PRODUCTION_ORIGIN, storage:storage(), token:'test-token', ...args};
    assert.equal(installAnalytics(input), false);
    assert.equal(input.doc.scripts.length, 0);
  }
});

test('ストレージが拒否されてもゲームを止めず、通常の計測に戻る', () => {
  const s = {getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}};
  assert.equal(isExcluded(s),false);
  assert.equal(setExcluded(s,true),false);
  assert.equal(setExcluded(s,false),false);
  assert.equal(installAnalytics({doc:documentMock(), origin:PRODUCTION_ORIGIN, storage:s, token:'test-token'}), true);
});

test('トップ、全ゲーム、今後の新作テンプレートに共通ローダーが1つある', () => {
  const pages = [path.join(ROOT,'site/index.html'),path.join(ROOT,'templates/game/index.html'), ...gameDirs().map(s => path.join(GAMES_DIR,s,'index.html'))];
  for(const page of pages) {
    const html = fs.readFileSync(page,'utf8');
    const refs = html.match(/<script\s+type="module"\s+src="(?:\.\/|\.\.\/\.\.\/)assets\/analytics-loader\.js"><\/script>/g) || [];
    assert.equal(refs.length, 1, page);
  }
  const settings = fs.readFileSync(path.join(ROOT,'site/analytics-settings/index.html'),'utf8');
  assert.doesNotMatch(settings,/analytics-loader\.js|data-cf-beacon/);
  assert.match(settings,/noindex, nofollow/);
});
