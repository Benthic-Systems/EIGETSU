const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const audit = require('../workstream-contact-sheet-audit/serve-audit.js');
const bc7 = require('../workstream-production-art/bc7-browser-tool/server.js');

function request(port, url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, ...options }, res => {
      let body = ''; res.setEncoding('utf8');
      res.on('data', c => body += c);
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject); req.end(options.body);
  });
}
async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}
test('local servers restrict files to their configured roots', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'local-server-test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, 'root'), mount = path.join(tmp, 'mount');
  fs.mkdirSync(root); fs.mkdirSync(mount);
  fs.writeFileSync(path.join(root, 'index.html'), 'synthetic page');
  fs.writeFileSync(path.join(root, 'bc7.html'), 'synthetic page');
  fs.writeFileSync(path.join(mount, 'sample.bin'), 'synthetic mount');
  fs.writeFileSync(path.join(tmp, 'outside.txt'), 'outside');
  let hasLink = false;
  try { fs.symlinkSync(tmp, path.join(root, 'escape'), 'junction'); hasLink = true; }
  catch (e) { if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(e.code)) throw e; }

  const servers = [
    [audit.createServer({ root, g1t: mount, install: mount, mounts: { '/art/': mount } }), '/art/sample.bin'],
    [bc7.createServer({ page: root, art: mount, roots: { '/src': mount } }), '/src/sample.bin']
  ];
  for (const [server, mounted] of servers) {
    const port = await listen(server);
    try {
      assert.equal((await request(port, '/')).status, 200);
      assert.equal((await request(port, mounted)).body, 'synthetic mount');
      for (const url of ['/%2e%2e/outside.txt', '/%5c..%5coutside.txt', '/%ZZ', '/art/%2e%2e/outside.txt'])
        assert.ok([400, 404].includes((await request(port, url)).status), url);
      if (hasLink) assert.equal((await request(port, '/escape/outside.txt')).status, 404);
      assert.equal((await request(port, '/', { headers: { host: 'example.invalid' } })).status, 403);
      if (server === servers[1][0]) {
        assert.equal((await request(port, '/save', { method: 'POST', headers: { origin: 'http://example.invalid' }, body: 'test' })).status, 403);
        assert.equal((await request(port, '/save', { method: 'POST', body: 'synthetic\n' })).status, 204);
        assert.equal(fs.readFileSync(path.join(root, 'bc7-features.jsonl'), 'utf8'), 'synthetic\n');
        fs.unlinkSync(path.join(root, 'bc7-features.jsonl'));
        let linked = false;
        try { fs.symlinkSync(path.join(tmp, 'outside.txt'), path.join(root, 'bc7-features.jsonl')); linked = true; }
        catch (e) { if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(e.code)) throw e; }
        if (linked) {
          assert.equal((await request(port, '/save', { method: 'POST', body: 'blocked' })).status, 500);
          assert.equal(fs.readFileSync(path.join(tmp, 'outside.txt'), 'utf8'), 'outside');
        }
      }
    } finally { await new Promise(resolve => server.close(resolve)); }
  }
});

for (const entry of [
  '../workstream-contact-sheet-audit/serve-audit.js',
  '../workstream-production-art/bc7-browser-tool/server.js'
]) test('entry point binds loopback: ' + entry, async () => {
  const child = spawn(process.execPath, [path.resolve(__dirname, entry), '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('startup timeout')), 5000);
      child.once('error', e => { clearTimeout(timer); reject(e); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error('early exit ' + code)); });
      child.stdout.on('data', data => {
        const match = /port 127\.0\.0\.1:(\d+)/.exec(String(data));
        if (match) { clearTimeout(timer); resolve(Number(match[1])); }
      });
    });
    assert.ok(port > 0);
    assert.ok([200, 404].includes((await request(port, '/')).status));
    assert.equal((await request(port, '/', { headers: { host: 'example.invalid' } })).status, 403);
  } finally { child.kill(); }
});
