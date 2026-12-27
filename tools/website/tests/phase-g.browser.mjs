// SPDX-License-Identifier: GPL-3.0-only
// Local synthetic smoke test. Requires an installed Chromium browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChromium, launchChromium, connectCDP, waitFor } from '../../eigetsu-asset-viewer/tools/browser-harness.mjs';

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
  const profile = await mkdtemp(join(tmpdir(), 'eigetsu-phase-g-'));
  let browser, cdp;
  try {
    const launched = await launchChromium(await findChromium(), profile);
    browser = launched.browser;
    cdp = await connectCDP(launched.endpoint);
    const { targetId } = await cdp.call('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.call('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => cdp.call(method, params, sessionId);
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
      assert.equal(await evaluate(`Array.from(document.querySelectorAll('a[href]')).some(a => a.href === ${JSON.stringify(base + path)})`) || path === 'dialogue/archive.html', true, `entry link ${path}`);
      if (path === 'dialogue/archive.html') {
        await send('Page.navigate', { url: base + path });
        await waitFor(() => evaluate(`location.href === ${JSON.stringify(base + 'research/tools/dialogue-workbench/')}`), 'legacy redirect');
      } else {
        await go(path);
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
    if (cdp) { try { await cdp.call('Browser.close'); } catch {} cdp.close(); }
    if (browser && browser.exitCode === null) browser.kill();
    await new Promise(ok => server.close(ok));
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
