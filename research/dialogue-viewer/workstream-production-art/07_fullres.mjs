import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(process.env.EIGETSU_ROOT, 'tools/eigetsu-asset-viewer/src/formats.js')).href);
const { encodePNG } = await import(pathToFileURL('<RESEARCH_ROOT>/workstream-chapter-sprites/png-zlib.mjs').href);
const ROOT = '<EXTRACTION_ROOT>';
const targets = [
  ['buddha', 'b6e28c40\\0x6df2ba2a\\0000001f9b70_23d00aa2.g1t', 78],
  ['oni-atlas', 'b6e28c40\\0x19287892\\00001635f300_c778f0fc.g1t', 0]
];
for (const [label, rel, tex] of targets) {
  const parsed = parseG1T(fs.readFileSync(path.join(ROOT, rel)));
  const img = decodeTexture(parsed, tex, 0);
  const rgba = new Uint8Array(img.rgba);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  fs.writeFileSync(label + '-full.png', encodePNG(rgba, img.width, img.height));
  console.log(label, img.width, 'x', img.height, 'texture', tex, 'of', parsed.textures.length);
}
