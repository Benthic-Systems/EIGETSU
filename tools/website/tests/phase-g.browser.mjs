// SPDX-License-Identifier: GPL-3.0-only
// Local synthetic smoke test. Requires an installed Chromium browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { waitFor } from '../../eigetsu-asset-viewer/tools/browser-harness.mjs';

test('Phase G website entry and responsive navigation', { timeout: 120000 }, async () => {
  const root = fileURLToPath(new URL('../../../website/', import.meta.url));
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf' };
  const server = createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (!pathname.startsWith('/EIGETSU/')) throw Error('outside site');
      const relative = decodeURIComponent(pathname.slice('/EIGETSU/'.length));
      if (relative.startsWith('archive/media/')) { res.writeHead(204); res.end(); return; }
      const file = resolve(root, relative + (relative.endsWith('/') || !relative ? 'index.html' : ''));
      if (!file.startsWith(resolve(root) + sep)) throw Error('outside site');
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end(await readFile(join(root, '404.html')));
    }
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  const base = `http://127.0.0.1:${server.address().port}/EIGETSU/`;
  let browser;
  try {
    // Playwright installs its matching Chromium revision and manages the
    // isolated browser profile and platform launch requirements.
    browser = await chromium.launch({ headless: true, ...(process.env.EIGETSU_TEST_BROWSER ? { executablePath: process.env.EIGETSU_TEST_BROWSER } : {}) });
    const context = await browser.newContext();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const send = (method, params = {}) => cdp.send(method, params);
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
      return result.result.value;
    };
    const go = async path => {
      await send('Page.navigate', { url: base + path });
      await waitFor(() => evaluate(`document.readyState === 'complete' && location.href === ${JSON.stringify(base + path)}`), path || 'home');
    };
    const key = async (key, code, windowsVirtualKeyCode) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, ...(key === 'Enter' ? { text: '\r' } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
    };
    await page.setViewportSize({ width: 721, height: 900 });
    await go('');
    await page.locator('[data-eigetsu-nav-trigger][aria-controls="eigetsu-nav-explore"]').focus();
    await page.setViewportSize({ width: 720, height: 900 });
    await page.waitForFunction(() => document.activeElement?.hasAttribute('data-eigetsu-menu-toggle'));
    await page.setViewportSize({ width: 721, height: 900 });
    await page.waitForFunction(() => {
      const current = document.querySelector('#eigetsu-primary-nav [aria-current="page"]');
      const expected = current?.closest('.eigetsu-nav-group')?.querySelector('[data-eigetsu-nav-trigger]') || current;
      return document.activeElement === expected && expected?.getClientRects().length > 0;
    });
    for (const width of [390, 768, 1024, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await go('');
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `overflow at ${width}`);
      await key('Tab', 'Tab', 9);
      assert.equal(await evaluate('document.activeElement.className'), 'eigetsu-skip');
      await key('Enter', 'Enter', 13);
      assert.equal(await evaluate('document.activeElement.id'), 'main');
      if (width === 390) {
        await evaluate("document.querySelector('[data-eigetsu-menu-toggle]').focus()");
        await key('Enter', 'Enter', 13);
        assert.equal(await evaluate("document.querySelector('[data-eigetsu-menu-toggle]').getAttribute('aria-expanded')"), 'true');
        await key('Tab', 'Tab', 9);
        await key('Escape', 'Escape', 27);
        assert.equal(await evaluate("document.activeElement.hasAttribute('data-eigetsu-menu-toggle')"), true);
      }
      for (const theme of ['light', 'dark']) {
        await evaluate(`document.querySelector('[data-eigetsu-theme-value="${theme}"]').click(); true`);
        assert.equal(await evaluate('document.documentElement.dataset.eigetsuTheme'), theme === 'light' ? 'first-light' : 'last-light');
      }
    }
    for (const width of [390, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const path of ['viewer/', 'dialogue/', 'archive/', 'research/', 'research/tools/', 'research/tools/dialogue-workbench/', 'research/tools/translation/', 'research/tools/translation/workbench/', 'about/', 'dialogue/archive.html']) {
      const entry = path === 'research/tools/translation/workbench/' ? 'research/tools/translation/'
        : path.startsWith('research/tools/') ? 'research/tools/' : '';
      await go(entry);
      if (path === 'dialogue/archive.html') {
        await send('Page.navigate', { url: base + path });
        await waitFor(() => evaluate(`location.href === ${JSON.stringify(base + 'research/tools/dialogue-workbench/')}`), 'legacy redirect');
      } else {
        const links = page.locator('a[href]');
        const visibleLink = () => links.evaluateAll((elements, href) => elements.findIndex(a => a.href === href && a.getClientRects().length > 0), base + path);
        let index = await visibleLink();
        if (index < 0 && width === 390) {
          await page.locator('[data-eigetsu-menu-toggle]').click();
          index = await visibleLink();
        }
        if (index < 0) {
          // Destinations now live inside accessible disclosure groups.
          const panelId = await links.evaluateAll((elements, href) => {
            const a = elements.find(link => link.href === href && link.closest('.eigetsu-nav-panel'));
            return a?.closest('.eigetsu-nav-panel')?.id;
          }, base + path);
          if (panelId) {
            const trigger = page.locator('[aria-controls="' + panelId + '"]');
            await trigger.focus();
            await key('Enter', 'Enter', 13);
            index = await visibleLink();
          }
        }
        assert.ok(index >= 0, `visible entry link ${path}`);
        await links.nth(index).click();
        await page.waitForURL(base + path);
        await page.waitForLoadState('load');
        assert.equal(await evaluate('!!document.querySelector("main#main")'), true, path);
        assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${path} at ${width}`);
      }
    }
    await go('missing-page/');
    await key('Tab', 'Tab', 9);
    await key('Enter', 'Enter', 13);
    assert.equal(await evaluate('document.activeElement.id'), 'main', '404 skip target');
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(ok => server.close(ok));
  }
});
