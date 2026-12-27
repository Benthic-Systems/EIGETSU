// Local helper server. Configure private inputs only in the local environment.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { requestPath, localFile, isLoopbackHost, appendLocalFile } = require('../../local-file-access.cjs');
const defaults = {
  page: __dirname, art: '<RESEARCH_ROOT>/workstream-production-art',
  roots: { '/src': '<TEMP_WORKSPACE>/tools/eigetsu-asset-viewer/src', '/payloads': '<EXTRACTION_ROOT>' }
};

function createServer(config = defaults) {
  return http.createServer((req, res) => {
    if (!isLoopbackHost(req.headers.host)) { res.writeHead(403); res.end(); return; }
    const url = requestPath(req.url);
    if (!url) { res.writeHead(400); res.end(); return; }
    if (req.method === 'POST' && url === '/save') {
      // Only accept same-origin browser writes. The destination is fixed.
      const origin = req.headers.origin;
      if (origin && origin !== 'http://' + req.headers.host) { res.writeHead(403); res.end(); return; }
      let size = 0; const chunks = [];
      req.on('data', chunk => {
        size += chunk.length;
        if (size <= 1024 * 1024) chunks.push(chunk);
      });
      req.on('end', () => {
        if (size > 1024 * 1024) { res.writeHead(413); res.end(); return; }
        try {
          appendLocalFile(config.page, 'bc7-features.jsonl', Buffer.concat(chunks));
          res.writeHead(204); res.end();
        } catch { res.writeHead(500); res.end(); }
      });
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
    if (url === '/list') {
      const base = localFile(config.art, 'texture-features.jsonl');
      if (!base) { res.writeHead(404); res.end(); return; }
      try {
        const rows = fs.readFileSync(base, 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
        const out = rows.filter(r => r.status === 'failed').map(r => ({ file: r.file, textures: [0] }));
        const byFile = new Map(out.map(o => [o.file, o]));
        const extra = localFile(config.art, 'texture-features-extra.jsonl');
        if (extra) for (const line of fs.readFileSync(extra, 'utf8').split(/\r?\n/).filter(Boolean)) {
          const r = JSON.parse(line);
          if (r.status !== 'failed' || !r.file) continue;
          const hit = byFile.get(r.file);
          if (hit) hit.textures.push(r.texture);
          else { const entry = { file: r.file, textures: [r.texture] }; byFile.set(r.file, entry); out.push(entry); }
        }
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(req.method === 'HEAD' ? '' : JSON.stringify(out));
      } catch { res.writeHead(500); res.end(); }
      return;
    }
    let root = config.page, relative = url.slice(1) || 'bc7.html';
    const mount = Object.entries(config.roots || {}).find(([prefix]) => url.startsWith(prefix + '/'));
    if (mount) { root = mount[1]; relative = url.slice(mount[0].length + 1); }
    const file = localFile(root, relative);
    if (!file) { res.writeHead(404); res.end('not found'); return; }
    const types = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json' };
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}
if (require.main === module) {
  const server = createServer();
  server.listen(Number(process.argv[2] || 8934), '127.0.0.1', () => console.log('Local BC7 port ' + server.address().address + ':' + server.address().port));
}
module.exports = { createServer };
