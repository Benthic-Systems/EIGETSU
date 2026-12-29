// SPDX-License-Identifier: GPL-3.0-only
// Synthetic layout regression test; uses simple generated SVG shapes only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

test('archive labels, phone collection control, and preview remain usable', { timeout: 30000 }, async () => {
  const fixture = fileURLToPath(new URL('./fixtures/archive-layout.html', import.meta.url));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`file:///${fixture.replaceAll('\\', '/')}`);
    for (const width of [390, 768, 1366, 1920]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const theme of ['first-light', 'last-light']) {
        await page.evaluate(value => document.documentElement.dataset.eigetsuTheme = value, theme);
        const state = await page.evaluate(() => {
          const caption = document.querySelector('.tile-caption');
          const picker = document.querySelector('#collection-picker');
          const select = document.querySelector('#collection');
          const sort = document.querySelector('#sort');
          return {
            captionVisible: getComputedStyle(caption).display !== 'none' && getComputedStyle(caption).opacity === '1',
            captionPosition: getComputedStyle(caption).position,
            caption: caption.textContent.trim(),
            pickerFull: select.getBoundingClientRect().width > 0 && select.scrollWidth <= select.clientWidth,
            pickerLabel: picker.innerText.includes('Paper Lantern Studies'),
            stacked: innerWidth > 450 || picker.getBoundingClientRect().top < sort.getBoundingClientRect().top,
            overflow: document.documentElement.scrollWidth <= innerWidth,
          };
        });
        assert.equal(state.captionVisible, true, `caption visible ${width}px ${theme}`);
        assert.equal(state.captionPosition, 'static', `caption in layout at rest ${width}px ${theme}`);
        assert.equal(state.caption, 'Blue Orbit');
        assert.equal(state.pickerFull, true);
        assert.equal(state.pickerLabel, true);
        assert.equal(state.stacked, true, `collection and sort stacked at ${width}px`);
        assert.equal(state.overflow, true);
      }
    }
    const first = page.getByRole('button', { name: 'Open Blue Orbit' });
    await first.focus();
    assert.equal(await first.evaluate(element => document.activeElement === element), true);
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#preview').evaluate(element => element.open), true);
    assert.equal(await page.locator('#preview p').textContent(), 'Blue Orbit');
    await page.getByRole('button', { name: 'Close preview' }).click();
    assert.equal(await page.locator('#preview').evaluate(element => element.open), false);
    assert.equal(await page.locator('#sort option').count(), 2);
    assert.equal(await page.locator('#search').getAttribute('type'), 'search');
  } finally {
    await browser.close();
  }
});
