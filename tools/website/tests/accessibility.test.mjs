// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const read = path => readFile(new URL('../../../' + path, import.meta.url), 'utf8');

test('skip targets are focusable and noindex routes stay out of the sitemap', async () => {
  const registry = JSON.parse(await read('website/pages.json'));
  const sitemap = await read('website/sitemap.xml');
  for (const page of registry.pages.filter(p => p.status === 'live' || p.status === 'redirect')) {
    const path = 'website' + page.url + (page.url.endsWith('/') ? 'index.html' : '');
    const html = await read(path);
    if (page.status === 'live') {
      assert.match(html, /<main\b[^>]*\bid="main"[^>]*\btabindex="-1"|<main\b[^>]*\btabindex="-1"[^>]*\bid="main"/i, path);
    }
    if (page.indexable === false) {
      assert.match(html, /<meta name="robots" content="noindex\b/i, path);
      assert.ok(!sitemap.includes('<loc>' + registry.baseUrl + page.url + '</loc>'), path);
    }
  }
});

test('mobile disclosure restores focus on escape and breakpoint changes', async () => {
  const source = await read('website/shared/site/site-menu.js');
  const handlers = {};
  const attrs = {};
  let diagnosticsOpen = false;
  const doc = { activeElement: null, body: {}, addEventListener: (k, fn) => handlers['doc:' + k] = fn,
    querySelector(selector) {
      assert.equal(selector, '#diagnostics-popover:not([hidden])');
      return diagnosticsOpen ? {} : null;
    }
  };
  const element = name => ({
    setAttribute: (k, v) => attrs[name + ':' + k] = v,
    addEventListener: (k, fn) => handlers[name + ':' + k] = fn,
    focus() { doc.activeElement = this; },
    contains(el) { return el === this; }
  });
  const toggle = element('toggle'), link = element('link'), nav = element('nav'), header = element('header');
  nav.contains = el => el === nav || el === link;
  nav.querySelector = () => link;
  header.contains = el => [header, toggle, nav, link].includes(el);
  header.querySelector = selector => selector.includes('toggle') ? toggle : selector === '#viewer-tools' ? null : nav;
  const media = { matches: true, addEventListener: (k, fn) => handlers.change = fn };
  doc.querySelectorAll = () => [header];
  runInNewContext(source, { document: doc, window: { matchMedia: query => {
    assert.equal(query, '(max-width: 720px)'); return media;
  } } });
  handlers['toggle:click']();
  assert.equal(attrs['toggle:aria-expanded'], 'true');
  link.focus();
  diagnosticsOpen = true;
  handlers['doc:keydown']({ key: 'Escape' });
  assert.equal(doc.activeElement, link);
  assert.equal(attrs['toggle:aria-expanded'], 'true');
  diagnosticsOpen = false;
  handlers['doc:keydown']({ key: 'Escape' });
  assert.equal(doc.activeElement, toggle);
  assert.equal(attrs['toggle:aria-expanded'], 'false');
  media.matches = false;
  handlers.change();
  assert.equal(doc.activeElement, link);
  media.matches = true;
  handlers.change();
  assert.equal(doc.activeElement, toggle);
  // Browsers may blur a hidden control before delivering the media event.
  media.matches = false;
  handlers.change();
  link.focus();
  handlers['doc:focusin']({ target: link });
  media.matches = true;
  doc.activeElement = doc.body;
  handlers['doc:focusout']({ relatedTarget: null });
  handlers.change();
  assert.equal(doc.activeElement, toggle);
  handlers['doc:focusin']({ target: toggle });
  media.matches = false;
  doc.activeElement = doc.body;
  handlers['doc:focusout']({ relatedTarget: null });
  handlers.change();
  assert.equal(doc.activeElement, link);
  handlers['toggle:click']();
  handlers['header:focusout']({ relatedTarget: {} });
  assert.equal(attrs['toggle:aria-expanded'], 'false');
});
