// 02_pair_and_inspect.mjs - pair each chapter texinfo with its sibling G1T and parse the G1T header.
// Read-only: imports the EIGETSU viewer parsers, never writes to the game extraction.
// Usage: node 02_pair_and_inspect.mjs <scan-chapter-names.json> <out.json>
// Env: EIGETSU_ROOT (checkout root; default <PROJECT_WORKSPACE>\\worktrees\\fatesr-tier2)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const [scanFile, outFile] = process.argv.slice(2);
const eigetsu = process.env.EIGETSU_ROOT ?? '<PROJECT_WORKSPACE>\\worktrees\\fatesr-tier2';
const { parseG1T } = await import(pathToFileURL(path.join(eigetsu, 'tools/eigetsu-asset-viewer/src/formats.js')).href);

const scan = JSON.parse(fs.readFileSync(scanFile, 'utf8'));
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const offsetOf = name => parseInt(name.split('_')[0], 16);

const byFile = new Map();
for (const r of scan.chapterRecords) {
  if (!byFile.has(r.file)) byFile.set(r.file, []);
  byFile.get(r.file).push(r);
}

const results = [];
for (const [file, records] of [...byFile.entries()].sort()) {
  const dirFiles = fs.readdirSync(path.dirname(file)).map(n => ({ name: n, off: offsetOf(n) })).sort((a, b) => a.off - b.off);
  const selfIdx = dirFiles.findIndex(f => f.name === path.basename(file));
  const next = dirFiles[selfIdx + 1];
  const prev = dirFiles[selfIdx - 1];
  const pairMode = next && next.name.endsWith('.g1t') ? 'next' : prev && prev.name.endsWith('.g1t') ? 'prev' : 'none';
  const mate = pairMode === 'next' ? next : pairMode === 'prev' ? prev : null;
  const entry = { texinfo: file, texinfoSha256: sha(file), records: records.map(r => ({ name: r.name, index: r.index, uv: r.uv, flag: r.flag })), next, prev, pairMode };
  if (mate) {
    const g1tPath = path.join(path.dirname(file), mate.name);
    entry.g1t = g1tPath;
    entry.g1tSha256 = sha(g1tPath);
    try {
      const parsed = parseG1T(fs.readFileSync(g1tPath));
      entry.g1tVersion = parsed.version;
      entry.textures = parsed.textures.map(t => ({ index: t.index, width: t.width, height: t.height, format: t.formatName, mips: t.mips, system: t.system, slices: t.slices, supported: t.supported, reason: t.reason }));
    } catch (e) { entry.g1tError = String(e); }
  } else entry.g1t = null;
  results.push(entry);
}

const summary = {
  paired: results.filter(r => r.g1t).length,
  unpaired: results.filter(r => !r.g1t).length,
  parseErrors: results.filter(r => r.g1tError).length,
  distinctG1tSha: [...new Set(results.map(r => r.g1tSha256).filter(Boolean))],
  distinctTexinfoSha: [...new Set(results.map(r => r.texinfoSha256))],
  results,
};
fs.writeFileSync(outFile, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ files: results.length, paired: summary.paired, unpaired: summary.unpaired, parseErrors: summary.parseErrors, distinctG1t: summary.distinctG1tSha.length, distinctTexinfo: summary.distinctTexinfoSha.length }, null, 2));
