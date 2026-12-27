// Extract a stratified pilot of 100 unknown-family Ogg streams + dump the Japanese corpus.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const BANKS = '<GAME_INSTALL>/b6e28c40/data/';
const rows = fs.readFileSync('<RESEARCH_ROOT>/workstream-f/stream-ids.csv', 'utf8').trim().split('\n').slice(1).map(l => {
  const [bank, index, offset, eventId, family, idString, oggSize, blockSize, granule, seconds, channels] = l.split(',');
  return { bank, index: +index, eventId, family, idString, oggSize: +oggSize, blockSize: +blockSize, granule: +granule, seconds: +seconds, channels: +channels };
});
const unk = rows.filter(r => r.family === 'unknown').sort((a, b) => a.seconds - b.seconds);
fs.mkdirSync(path.join(here, 'ogg'), { recursive: true });
const picked = [];
for (let k = 0; k < 100; k++) picked.push(unk[Math.floor((k + 0.5) * unk.length / 100)]);
const byBank = new Map();
for (const p of picked) { if (!byBank.has(p.bank)) byBank.set(p.bank, []); byBank.get(p.bank).push(p); }
const out = [];
for (const [bank, list] of byBank) {
  const buf = fs.readFileSync(BANKS + bank);
  const span = Number(buf.readBigUInt64LE(8)), packed = Number(buf.readBigUInt64LE(16));
  const payload = span - packed;
  const base = payload + 16;
  const end = base + buf.readUInt32LE(base + 0x18);
  let at = base + 0x60, index = 0;
  const want = new Map(list.map(p => [p.index, p]));
  while (at + 32 <= end && want.size) {
    let kovs = -1;
    for (let i = at; i + 32 <= Math.min(end, at + 256); i++) if (buf.toString('latin1', i, i + 4) === 'KOVS') { kovs = i; break; }
    if (kovs < 0) break;
    const blockSize = buf.readUInt32LE(kovs + 4);
    if (blockSize < 27 || kovs + 32 + blockSize > end) break;
    if (want.has(index)) {
      const bytes = Buffer.from(buf.subarray(kovs + 32, kovs + 32 + blockSize));
      for (let i = 0; i < Math.min(0x100, bytes.length); i++) bytes[i] ^= i & 0xff;
      const name = 'ogg/' + bank.replace('.file', '') + '_' + index + '.ogg';
      fs.writeFileSync(path.join(here, name), bytes);
      out.push({ ...want.get(index), name });
      want.delete(index);
    }
    index++; at = kovs + 32 + blockSize;
  }
}
fs.writeFileSync(path.join(here, 'pilot-list.json'), JSON.stringify(out, null, 1));
console.log('extracted', out.length, 'of', picked.length);

// Japanese corpus dump for transcript matching.
const { load, arch } = require(path.join(here, '..', 'workstream-e', 'lib.cjs'));
const d = load();
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const stream = fs.createWriteStream(path.join(here, 'corpus-ja.jsonl'));
for (const group of d.groups) {
  if (group.length !== 5 || arch.isIdList(group[0])) continue;
  for (let i = 0; i < group[0].count; i++) {
    const ja = group[0].strings[i] || '';
    if (!ja.trim()) continue;
    let eventId = null;
    for (const table of group) {
      for (let w = 0; w < table.records[i].length; w++) {
        if (table.pointerWords.includes(w)) continue;
        const hit = hashId.get(table.records[i][w]);
        if (hit) { eventId = hit; break; }
      }
      if (eventId) break;
    }
    stream.write(JSON.stringify({ id: 'fatesr/170b1e1e.bin/' + group[0].entry.index + '/' + String(i).padStart(4, '0'), event: eventId, ja }) + '\n');
  }
}
stream.end();
