import fs from 'node:fs';
const rows = [];
for (const f of ['texture-features.jsonl', 'texture-features-extra.jsonl', 'texture-features-bc7.jsonl']) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').trim().split('\n')) rows.push(JSON.parse(line));
}
const names = JSON.parse(fs.readFileSync('texture-names.json', 'utf8'));
const ROOT = '<EXTRACTION_ROOT>';
const key = f => f.replace(/\//g, '\\');
const byFile = new Map();
for (const r of rows) if (r.thumb) byFile.set(r.file, r);
const target = 'b6e28c40\\0xcd9cb3f6\\0000035324d0_54a94020.g1t';
const trow = byFile.get(target);
const sig = t => Buffer.from(t, 'base64');
const dist = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
const dupes = [];
if (trow) for (const [file, r] of byFile) { if (file === target || (r.texture ?? 0) !== (trow.texture ?? 0)) continue; if (dist(sig(trow.thumb), sig(r.thumb)) < 4) dupes.push({ file, names: (names[key(file)] || []).slice(0, 2), w: r.w, h: r.h }); }
const ioriNamed = [];
for (const [g1t, list] of Object.entries(names)) for (const n of list) if (/^stl_eve_speech_1_|^stl_cutin_face_1_|^stl_chara_name_1_/.test(n)) ioriNamed.push({ g1t: g1t.split('\\').slice(-2).join('\\'), name: n });
console.log(JSON.stringify({ portraitPage: { file: target, dims: trow ? trow.w + 'x' + trow.h : null, names: (names[key(target)] || []).slice(0, 6), nameCount: (names[key(target)] || []).length }, duplicatePages: dupes.slice(0, 6), ioriEntries: ioriNamed.slice(0, 10), ioriEntryCount: ioriNamed.length }, null, 1));
