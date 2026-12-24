// Local helper server for the BC7 coverage pass.
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOTS = {
  '/src': '<TEMP_WORKSPACE>/eigetsu-coexist/tools/eigetsu-asset-viewer/src',
  '/payloads': '<EXTRACTION_ROOT>'
};
const PAGE = __dirname;
const OUT = path.join(PAGE, 'bc7-features.jsonl');
const ART = '<RESEARCH_ROOT>/workstream-production-art';
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (req.method === 'POST' && url === '/save') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => { fs.appendFileSync(OUT, body); res.writeHead(204); res.end(); });
    return;
  }
  if (url === '/list') {
    const base = fs.readFileSync(path.join(ART, 'texture-features.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(r => r.status === 'failed');
    const out = base.map(r => ({ file: r.file, textures: [0] }));
    const byFile = new Map(out.map(o => [o.file, o]));
    const extraPath = path.join(ART, 'texture-features-extra.jsonl');
    if (fs.existsSync(extraPath)) for (const line of fs.readFileSync(extraPath, 'utf8').trim().split('\n')) {
      const r = JSON.parse(line);
      if (r.status !== 'failed' || !r.file) continue;
      const hit = byFile.get(r.file);
      if (hit) hit.textures.push(r.texture); else { const e = { file: r.file, textures: [r.texture] }; byFile.set(r.file, e); out.push(e); }
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out));
    return;
  }
  let file = null;
  for (const [prefix, root] of Object.entries(ROOTS)) if (url.startsWith(prefix + '/')) file = path.join(root, url.slice(prefix.length + 1));
  if (!file) file = path.join(PAGE, url === '/' ? 'bc7.html' : url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json' };
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(8934, () => console.log('bc7 helper on 8934'));
