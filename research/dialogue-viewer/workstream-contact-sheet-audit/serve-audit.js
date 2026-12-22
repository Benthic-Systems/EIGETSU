// serve-audit.js - local review server for the contact-sheet audit.
// Static files from this folder plus read-only mounts of the research folders,
// /movie/<name>.webm -> game install <name>.bin, /g1t/<path> -> extraction payloads.
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = __dirname;
const INSTALL = '<GAME_INSTALL>\\ebc8c781';
const G1T_ROOT = '<EXTRACTION_ROOT>';
const MOUNTS = [
  ['/art/', '<RESEARCH_ROOT>\\workstream-production-art'],
  ['/chapter/', '<RESEARCH_ROOT>\\workstream-chapter-sprites'],
  ['/storyboard/', '<RESEARCH_ROOT>\\workstream-storyboard-hunt'],
  ['/viewer/', '<PROJECT_WORKSPACE>\\worktrees\\fatesr-tier2\\tools\\eigetsu-asset-viewer\\src'],
];
const port = Number(process.argv[2] || 8937);
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webm': 'video/webm', '.mp4': 'video/mp4', '.md': 'text/plain' };
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let file, type;
  const m = /^\/movie\/([^/]+\.webm)$/.exec(url);
  const g = /^\/g1t\/(.+)$/.exec(url);
  const mount = MOUNTS.find(([prefix]) => url.startsWith(prefix));
  if (m) {
    file = path.join(INSTALL, m[1].replace(/\.webm$/, '.bin'));
    type = 'video/webm';
  } else if (g) {
    file = path.join(G1T_ROOT, g[1].replace(/\//g, path.sep));
    type = 'application/octet-stream';
  } else if (mount) {
    const rest = url.slice(mount[0].length);
    file = path.join(mount[1], rest);
    type = types[path.extname(file)] || 'application/octet-stream';
  } else {
    file = path.join(root, url);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    type = types[path.extname(file)] || 'application/octet-stream';
  }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) { res.writeHead(404); res.end('not found'); return; }
    const range = req.headers.range;
    if (range) {
      const r = /bytes=(\d*)-(\d*)/.exec(range);
      let start = r && r[1] ? Number(r[1]) : 0;
      let end = r && r[2] ? Number(r[2]) : stat.size - 1;
      if (start >= stat.size) { res.writeHead(416, { 'content-range': 'bytes */' + stat.size }); res.end(); return; }
      end = Math.min(end, stat.size - 1);
      res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': 'bytes ' + start + '-' + end + '/' + stat.size, 'content-length': end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': stat.size });
      fs.createReadStream(file).pipe(res);
    }
  });
}).listen(port, () => console.log('serving ' + root + ' on ' + port));
