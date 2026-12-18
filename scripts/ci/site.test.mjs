// Site/publication checks (not an additional game playtest). Local server only;
// external policy links are syntax-checked, not fetched.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { startServer } from '../serve.js';
import { ROOT, readManifest } from '../../tests/helpers.js';

const site = path.join(ROOT, 'site');
const verification = /^google[a-z0-9]+\.html$/;
const pages = fs.readdirSync(site).filter(f => f.endsWith('.html') && !verification.test(f));
const hasPrivacy = pages.includes('privacy.html');
const hasAdsFile = fs.existsSync(path.join(site, 'ads.txt'));
const expectedLinks = readManifest().filter(g => g.listed !== false).map(g => '/games/' + g.slug + '/');
const viewports = {
  pc: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
let browser, server, base;
before(async () => {
  ({ server, url: base } = await startServer());
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

test('site ownership verification files match their filenames', () => {
  for (const f of fs.readdirSync(site).filter(f => verification.test(f))) {
    assert.equal(fs.readFileSync(path.join(site, f), 'utf8').trim(), 'google-site-verification: ' + f);
  }
});

for (const file of pages) {
  for (const [device, options] of Object.entries(viewports)) {
    test(file + ' (' + device + '): visible, no overflow/errors, internal links and images work',
      { timeout: 60000 }, async () => {
        const context = await browser.newContext(options);
        try {
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', e => errors.push(e.message));
          page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
          page.on('requestfailed', r => errors.push('request failed: ' + r.url()));
          page.on('response', r => { if (r.status() >= 400) errors.push('HTTP ' + r.status() + ': ' + r.url()); });
          const pathname = file === 'index.html' ? '/' : '/' + file;
          const response = await page.goto(base + pathname, { waitUntil: 'networkidle' });
          assert.ok(response?.ok(), 'page is served successfully');
          assert.ok((await page.title()).trim(), 'page title');
          assert.ok(await page.locator('meta[name="viewport"]').count(), 'viewport meta');
          assert.ok(await page.locator('h1').first().isVisible(), 'visible heading');
          // Lazy game thumbnails outside the viewport must be checked as well.
          const images = await page.locator('img').evaluateAll(async imgs => {
            await Promise.all(imgs.map(async img => {
              img.loading = 'eager';
              try { await img.decode(); } catch { /* report a broken image below */ }
            }));
            return imgs.map(img => ({ src: img.getAttribute('src'), loaded: img.complete && img.naturalWidth > 0 }));
          });
          assert.deepEqual(images.filter(img => !img.loaded), [], 'broken images');
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1), 'horizontal overflow');
          const links = await page.locator('a[href]').evaluateAll(as => as.map(a => a.getAttribute('href')));
          const checked = new Set();
          for (const raw of links) {
            assert.ok(raw?.trim(), 'empty href');
            const url = new URL(raw, base + pathname);
            assert.ok(['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol), 'invalid link: ' + raw);
            if (url.origin !== base) continue;
            if (url.hash && url.pathname === pathname) {
              const id = decodeURIComponent(url.hash.slice(1));
              assert.ok(await page.evaluate(id => !!document.getElementById(id), id), 'missing anchor: ' + raw);
            }
            const target = url.origin + url.pathname + url.search;
            if (checked.has(target)) continue;
            checked.add(target);
            // Fetch the linked resource, but do not execute unrelated games.
            const linkResponse = await context.request.get(target);
            assert.ok(linkResponse.ok(), 'broken local link: ' + raw + ' (' + linkResponse.status() + ')');
            await linkResponse.dispose();
          }
          if (file === 'index.html') {
            const actual = await page.locator('#game-list li a').evaluateAll(as => as.map(a => a.getAttribute('href')));
            assert.deepEqual(actual, expectedLinks, 'home game links match listed manifest');
            if (!expectedLinks.length) assert.ok(await page.locator('#empty').isVisible(), 'empty listing message');
            if (hasPrivacy) assert.ok(await page.locator('a[href="/privacy.html"]').first().isVisible(), 'privacy link');
            const meta = await page.locator('meta[name="google-adsense-account"]').evaluateAll(ms => ms.map(m => m.content));
            if (hasAdsFile || meta.length) {
              assert.equal(meta.length, 1, 'one AdSense account meta tag');
              assert.match(meta[0], /^ca-pub-\d{16}$/, 'invalid AdSense publisher ID');
              assert.ok(hasAdsFile, 'ads.txt missing');
              assert.ok(hasPrivacy, 'privacy page missing');
              const ads = await context.request.get(base + '/ads.txt');
              assert.ok(ads.ok(), 'ads.txt must be served at the root');
              const records = (await ads.text()).split(/\r?\n/).map(l => l.split('#')[0].trim())
                .filter(Boolean).map(l => l.split(',').map(field => field.trim()));
              assert.ok(records.some(fields => fields.length === 4 && fields[0] === 'google.com' &&
                fields[1] === meta[0].slice(3) && fields[2] === 'DIRECT' && fields[3] === 'f08c47fec0942fa0'),
              'ads.txt has a matching authorised Google seller record');
              await ads.dispose();
            }
          }
          if (file === 'privacy.html') assert.ok(await page.locator('a[href="/"]').first().isVisible(), 'back to home');
          await page.waitForTimeout(300);
          assert.deepEqual(errors, [], 'browser errors');
        } finally { await context.close(); }
      });
  }
}
