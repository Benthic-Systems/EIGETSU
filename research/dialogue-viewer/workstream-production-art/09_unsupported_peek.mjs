import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T } = await import(pathToFileURL(path.join(process.env.EIGETSU_ROOT, 'tools/eigetsu-asset-viewer/src/formats.js')).href);
const ROOT = '<EXTRACTION_ROOT>';
const files = [
  'b6e28c40\\0x05398e09\\000000000010_64e2fa82.g1t',
  'b6e28c40\\0x05398e09\\000000029a40_e4d203ce.g1t',
  'b6e28c40\\0x38f972af\\0000953f0680_b9da942c.g1t',
  'b6e28c40\\0x38f972af\\00009624cad0_c62b9142.g1t',
  'b6e28c40\\0x38f972af\\00009a72d9f0_a1808630.g1t'
];
for (const rel of files) {
  const parsed = parseG1T(fs.readFileSync(path.join(ROOT, rel)));
  const t = parsed.textures[0];
  console.log(rel.split('\\').pop(), JSON.stringify({ version: parsed.version, textures: parsed.textures.length, w: t.width, h: t.height, format: t.formatName, system: t.system, slices: t.slices, mips: t.mips, supported: t.supported, reason: t.reason }));
}
