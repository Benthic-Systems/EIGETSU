// 04_rank_sheets.mjs - contact-sheet overview from the stored 24x24 thumbnails.
// Tiers: paper-like (production-art candidates), colorful opaque (model/painted), named UI, transparent UI.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { encodePNG } = await import(pathToFileURL('<RESEARCH_ROOT>/workstream-chapter-sprites/png-zlib.mjs').href);

const baseFile = process.argv[2] || 'texture-features.jsonl';
const extraFile = process.argv[3] || 'texture-features-extra.jsonl';
const namesFile = process.argv[4] || 'texture-names.json';
const rows = [];
for (const f of [baseFile, extraFile]) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').trim().split('\n')) rows.push(JSON.parse(line));
}
const names = fs.existsSync(namesFile) ? JSON.parse(fs.readFileSync(namesFile, 'utf8')) : {};
for (const r of rows) {
  const list = names['E:' + '\\FateSR-Private-Extraction-f2daff3\\payloads\\' + r.file] || [];
  r.names = list;
  r.named = list.length > 0;
  if (r.status !== 'ok') continue;
  r.paper = +(r.white*1.5 + r.edge*8 + r.lumMean*0.3 - r.sat*2 - r.transparent*0.5).toFixed(3);
}
const ok = rows.filter(r => r.status === 'ok');
const pick = (arr, n) => arr.slice(0, n);
const named = ok.filter(r => r.named), unnamed = ok.filter(r => !r.named);
const tiers = {
  paperLike: pick([...ok].sort((a,b)=>b.paper-a.paper), 144),
  colorfulOpaque: pick(ok.filter(r => r.transparent < 0.05).sort((a,b)=> (b.sat*2 + b.colors/2000) - (a.sat*2 + a.colors/2000)), 96),
  namedUi: pick(named.sort((a,b)=>b.transparent-a.transparent), 96),
  transparentUnnamed: pick(unnamed.filter(r => r.transparent > 0.3).sort((a,b)=>b.transparent-a.transparent), 96),
};
const TILE = 96, PAD = 4, COLS = 12;
const index = {};
for (const [tier, list] of Object.entries(tiers)) {
  const rowsN = Math.ceil(list.length / COLS);
  const W = COLS*(TILE+PAD), H = rowsN*(TILE+PAD);
  const rgba = new Uint8Array(W*H*4).fill(0);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 24; rgba[i+1] = 26; rgba[i+2] = 36; rgba[i+3] = 255; }
  index[tier] = [];
  list.forEach((r, i) => {
    const thumb = Buffer.from(r.thumb, 'base64');
    const x0 = (i % COLS)*(TILE+PAD), y0 = Math.floor(i/COLS)*(TILE+PAD);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const sx = Math.min(23, (x*24/TILE)|0), sy = Math.min(23, (y*24/TILE)|0);
      const q = (sy*24+sx)*3, d = ((y0+y)*W + x0+x)*4;
      rgba[d] = thumb[q]; rgba[d+1] = thumb[q+1]; rgba[d+2] = thumb[q+2]; rgba[d+3] = 255;
    }
    index[tier].push({ tile: i, file: r.file, texture: r.texture ?? 0, w: r.w, h: r.h, format: r.format, paper: r.paper, sat: r.sat, white: r.white, edge: r.edge, transparent: r.transparent, names: r.names.slice(0, 3) });
  });
  fs.writeFileSync('sheet-' + tier + '.png', encodePNG(rgba, W, H));
}
fs.writeFileSync('sheet-index.json', JSON.stringify(index, null, 1));
console.log(JSON.stringify(Object.fromEntries(Object.entries(index).map(([k, v]) => [k, v.length])), null, 2));
