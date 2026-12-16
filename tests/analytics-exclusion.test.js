import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { ROOT, GAMES_DIR, gameDirs } from './helpers.js';
import { EXCLUSION_KEY, isExcluded, setExcluded } from '../site/assets/analytics.js';

test('登録・解除とセーブは独立。別ブラウザは未登録', () => {
  const make = () => { const m = new Map(); return { getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k) }; };
  const s = make(); s.setItem('game-save','42');
  assert.equal(isExcluded(s),false);
  assert.equal(setExcluded(s,true),true);
  assert.equal(s.getItem(EXCLUSION_KEY),'1');
  assert.equal(isExcluded(make()),false);
  assert.equal(setExcluded(s,false),true);
  assert.equal(s.getItem('game-save'),'42');
});

test('全ページと新作テンプレートはhead冒頭で同期ローダーを1回実行', () => {
  for (const p of [path.join(ROOT,'site/index.html'),path.join(ROOT,'templates/game/index.html'),...gameDirs().map(s=>path.join(GAMES_DIR,s,'index.html'))]) {
    const html=fs.readFileSync(p,'utf8');
    assert.match(html,/<head>\s*<script src="(?:\.\/|\.\.\/\.\.\/)assets\/analytics-loader\.js"><\/script>/i,p);
    assert.equal((html.match(/analytics-loader\.js/g)||[]).length,1,p);
  }
});

test('実ブラウザ: 設定画面で登録し、模擬自動挿入ビーコンを止める。通常・解除時は動く', async () => {
  const browser = await chromium.launch();
  try {
    const origin='https://arcade.test';
    const context=await browser.newContext();
    const beacon='<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon="mock"></script>';
    const read=p=>fs.readFileSync(path.join(ROOT,'site',p),'utf8');
    await context.route('https://static.cloudflareinsights.com/**',r=>r.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:'window.beaconRan=true;'}));
    await context.route(origin+'/**',r=>{
      const p=new URL(r.request().url()).pathname;
      if(p.startsWith('/assets/analytics')&&p.endsWith('.js'))return r.fulfill({contentType:'text/javascript',body:read(p.slice(1))});
      if(p==='/analytics-settings/')return r.fulfill({contentType:'text/html',body:read('analytics-settings/index.html').replace('</body>',beacon+'</body>')});
      const source=p==='/game/'?'../../assets/analytics-loader.js':'./assets/analytics-loader.js';
      return r.fulfill({contentType:'text/html',body:'<!doctype html><html><head><script src="'+source+'"></script></head><body><script>window.gameRan=true;</script>'+beacon+'</body></html>'});
    });
    const page=await context.newPage();
    const check=async(p,expected)=>{
      await page.goto(origin+p,{waitUntil:'load'});
      assert.equal(await page.evaluate(()=>!!window.gameRan),true);
      assert.equal(await page.evaluate(()=>!!window.beaconRan),expected);
    };
    await check('/',true);
    await page.goto(origin+'/analytics-settings/');
    assert.equal(await page.evaluate(()=>!!window.beaconRan),false);
    await page.locator('#exclude').click();
    assert.match(await page.locator('#status').innerText(),/登録済み/);
    await check('/',false);
    await check('/game/',false);
    await page.reload();
    assert.equal(await page.evaluate(()=>!!window.beaconRan),false);
    await page.goto(origin+'/analytics-settings/');
    await page.locator('#include').click();
    await check('/',true);
  } finally { await browser.close(); }
});
