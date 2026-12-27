// Local review server. Private mount roots must be configured locally.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { requestPath, localFile, isLoopbackHost } = require('../local-file-access.cjs');
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webm': 'video/webm', '.mp4': 'video/mp4', '.md': 'text/plain' };
const defaults = {
  root: __dirname,
  install: '<GAME_INSTALL>',
  g1t: '<EXTRACTION_ROOT>',
  mounts: { '/art/': '<RESEARCH_ROOT>/workstream-production-art',
    '/chapter/': '<RESEARCH_ROOT>/workstream-chapter-sprites',
    '/storyboard/': '<RESEARCH_ROOT>/workstream-storyboard-hunt',
    '/viewer/': '<PROJECT_WORKSPACE>/tools/eigetsu-asset-viewer/src' }
};

function createServer(config = defaults) {
  return http.createServer((req, res) => {
    if (!isLoopbackHost(req.headers.host)) { res.writeHead(403); res.end(); return; }
    const url = requestPath(req.url);
    if (!url || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(400); res.end(); return; }
    let root = config.root, relative = url.slice(1) || 'index.html', type;
    const movie = /^\/movie\/([^/]+\.webm)$/.exec(url);
    const mount = Object.entries(config.mounts || {}).find(([prefix]) => url.startsWith(prefix));
    if (movie) {
      root = config.install;
      relative = movie[1].replace(/\.webm$/, '.bin');
      type = 'video/webm';
    } else if (url.startsWith('/g1t/')) {
      root = config.g1t; relative = url.slice(5); type = 'application/octet-stream';
    } else if (mount) {
      root = mount[1]; relative = url.slice(mount[0].length);
    } else if (relative.endsWith('/')) relative += 'index.html';
    const file = localFile(root, relative);
    if (!file) { res.writeHead(404); res.end('not found'); return; }
    const size = fs.statSync(file).size;
    type ||= types[path.extname(file)] || 'application/octet-stream';
    let start = 0, end = size - 1, status = 200;
    const headers = { 'content-type': type, 'accept-ranges': 'bytes' };
    if (req.headers.range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
      if (!match || Number(match[1]) >= size || (match[2] && Number(match[2]) < Number(match[1]))) {
        res.writeHead(416, { 'content-range': 'bytes */' + size }); res.end(); return;
      }
      start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), end) : end;
      status = 206; headers['content-range'] = 'bytes ' + start + '-' + end + '/' + size;
    }
    headers['content-length'] = Math.max(0, end - start + 1);
    res.writeHead(status, headers);
    if (req.method === 'HEAD' || !size) { res.end(); return; }
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  });
}
if (require.main === module) {
  const server = createServer();
  server.listen(Number(process.argv[2] || 8937), '127.0.0.1', () => console.log('Local audit port ' + server.address().address + ':' + server.address().port));
}
module.exports = { createServer };
