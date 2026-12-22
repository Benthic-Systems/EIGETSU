// 14_build_pages.mjs - browsable review pages for the sheet audit.
import fs from 'node:fs';
const PROD = '<RESEARCH_ROOT>/workstream-production-art';
const CHAP = '<RESEARCH_ROOT>/workstream-chapter-sprites';
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const g1t = f => '/g1t/' + f.split('\\').join('/');
const css = 'body { background:#14161e; color:#e6e6e6; font:14px/1.45 Inter,Segoe UI,sans-serif; margin:24px; max-width:1560px }' +
  'a { color:#7fb8ff } h1 { font-size:22px } h2 { margin-top:34px; border-bottom:1px solid #333a4a; padding-bottom:4px } h3 { font-size:14px; margin:18px 0 6px; word-break:break-all }' +
  'img { max-width:100%; border-radius:6px; display:block; margin:4px 0 } .dim { color:#8b93a7; font-weight:normal }' +
  'table { border-collapse:collapse; margin:8px 0; font-size:12px } td, th { border:1px solid #2c3242; padding:3px 8px; text-align:left; vertical-align:top } th { background:#1c2029 }' +
  '.note { background:#1b2030; border-left:3px solid #4b7bd4; padding:8px 12px; margin:12px 0; font-size:13px }' +
  'details { margin:6px 0 14px } summary { cursor:pointer; color:#9fb0cc; font-size:12px } .tag { display:inline-block; background:#243044; border:1px solid #33405a; border-radius:4px; padding:0 6px; font-size:11px; margin-right:4px }' +
  '.ok { color:#7ddc9a } .warn { color:#ffd479 }';
const page = (title, body) => '<!doctype html><meta charset="utf-8"><title>' + esc(title) + '</title><style>' + css + '</style><body>' + body;

function tileTable(entries) {
  if (!entries.length) return '<p class="dim">no entries</p>';
  return '<table><tr><th>tile</th><th>file (full-res asset)</th><th>tex</th><th>size</th><th>format</th><th>names</th></tr>' +
    entries.map(e => '<tr><td>' + e.tile + '</td><td><a href="' + g1t(e.file) + '">' + esc(e.file) + '</a></td><td>' + (e.texture ?? 0) + '</td><td>' + e.w + 'x' + e.h + '</td><td>' + esc(e.format) + '</td><td>' + esc((e.names || []).join(', ')) + '</td></tr>').join('') + '</table>';
}
const sheetBlock = (url, name, entries, note) => '<h3>' + esc(name) + '</h3>' + (note ? '<p class="dim">' + esc(note) + '</p>' : '') + '<img src="' + url + '" loading="lazy"><details><summary>' + entries.length + ' tiles - file index</summary>' + tileTable(entries) + '</details>';

// ---------------- art review ----------------
const browse = JSON.parse(fs.readFileSync(PROD + '/browse-index.json', 'utf8'));
const hires = JSON.parse(fs.readFileSync(PROD + '/browse-hires-index.json', 'utf8'));
const tiers = JSON.parse(fs.readFileSync(PROD + '/sheet-index.json', 'utf8'));
const refinedPaper = JSON.parse(fs.readFileSync(PROD + '/hires-paper-refined.json', 'utf8'));
const refinedColor = JSON.parse(fs.readFileSync(PROD + '/hires-color-refined.json', 'utf8'));
const texDups = JSON.parse(fs.readFileSync('texture-duplicate-thumbs.json', 'utf8')).filter(g => g.every(x => x[2] >= 256 && x[3] >= 256)).sort((a, b) => b.length - a.length);

let art = '<h1>Illustration contact sheets - verified</h1>' +
  '<div class="note">Every sheet here is generated from an explicit tile index; the audit re-rendered sampled tiles from their source G1T files and compared them pixel-exactly with the sheet (browse 2,974/2,974 tiles, tiers 432/432, hires 12/12 samples, chapter 4/4 samples - all exact). Click a file path to fetch the full-resolution G1T from the extraction (served read-only), or open the sheet at high resolution.</div>';

art += '<h2>Priority - unusual / unnamed illustrations</h2>';
const unnamed = browse.filter(p => p.bucket === 'unnamedArt');
art += unnamed.map(p => sheetBlock('/art/' + p.sheet, p.sheet + ' (96 px overview)', p.entries, 'Unnamed, opaque, >= 512x512, illustration-like after de-duplication.')).join('');
art += hires.filter(p => p.bucket === 'unnamedArt').map(p => sheetBlock('/art/' + p.sheet, p.sheet + ' (full resolution)', p.entries, 'Alpha-composited over paper.')).join('');
art += '<h3>hires-paper-refined.png</h3><img src="/art/hires-paper-refined.png" loading="lazy"><details><summary>' + refinedPaper.length + ' tiles - file index</summary>' + tileTable(refinedPaper) + '</details>';
art += '<h3>hires-color-refined.png</h3><img src="/art/hires-color-refined.png" loading="lazy"><details><summary>' + refinedColor.length + ' tiles - file index</summary>' + tileTable(refinedColor) + '</details>';

art += '<h2>Duplicate assets with meaningful differences <span class="dim">(identical thumbnails across different files, >= 256x256)</span></h2>' +
  '<p class="dim">Exact 24x24 thumbnail equality is supporting evidence of duplicated art, not proof - the full-resolution assets are linked for each group.</p>' +
  (texDups.length ? '<table><tr><th>group</th><th>size</th><th>files (full-res)</th></tr>' + texDups.slice(0, 40).map((g, i) => '<tr><td>' + i + '</td><td>' + g[0][2] + 'x' + g[0][3] + '</td><td>' + g.slice(0, 6).map(x => '<a href="' + g1t(x[0]) + '">' + esc(x[0].split('\\').pop()) + '</a>').join('<br>') + (g.length > 6 ? '<br>+' + (g.length - 6) + ' more' : '') + '</td></tr>').join('') + '</table>' : '<p class="dim">none</p>');

art += '<h2>Named art families <span class="dim">(speech busts, cut-in faces, chapter cards, name plates, theme song)</span></h2>';
art += browse.filter(p => p.bucket === 'namedArt').map(p => sheetBlock('/art/' + p.sheet, p.sheet, p.entries)).join('');
art += '<p class="dim">Higher-resolution renders of the same families: <a href="/art/gallery-hires.html">gallery-hires.html</a> (49 pages, verified sample 12/12) and <a href="/art/gallery-hires3.html">gallery-hires3.html</a> (29 pages, <b class="warn">no machine-readable index</b> - labels are baked into the images only, so attribution cannot be machine-verified; treat as visual reference).</p>';

art += '<h2>Tier overview sheets</h2>';
for (const [tier, entries] of Object.entries(tiers)) art += sheetBlock('/art/sheet-' + tier + '.png', 'sheet-' + tier + '.png', entries, 'Tier: ' + tier + '.');
fs.writeFileSync('art-review.html', page('Illustration contact sheets - verified', art));

// ---------------- chapter artwork ----------------
const ui = fs.readFileSync('<RESEARCH_ROOT>/workstream-story-ui-catalogue/story-ui-elements.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l));
const sheets = JSON.parse(fs.readFileSync(CHAP + '/sheets.json', 'utf8'));
const sheetByName = new Map(sheets.map(s => [s.name, s]));
const fams = {};
for (const e of ui) (fams[e.family] ??= []).push(e);
const fmtUv = u => u ? [u.u0, u.v0, u.u1, u.v1].map(v => v.toFixed(3)).join(', ') : '-';
const fmtCrop = c => c ? c.width + 'x' + c.height : '-';
const fmtAtlas = a => a ? a.width + 'x' + a.height + ' ' + esc(a.format) : '<span class="warn">undecoded</span>';
const payloadPrefix = '<EXTRACTION_ROOT>\\';
const rel = p => p.startsWith(payloadPrefix) ? p.slice(payloadPrefix.length) : p;
let chapter = '<h1>Chapter artwork - catalogue</h1>' +
  '<div class="note">From <code>story-ui-elements.jsonl</code> (' + ui.length + ' elements: ' + Object.entries(fams).map(([f, l]) => f + ' ' + l.length).join(', ') + '). UV crops and confidence are the catalogue\'s own fields; the chapter sprite sheets they came from were re-verified (4/4 sampled rows exact). The visual identity (chapter card art) was verified earlier by reading exported crops.</div>';
for (const [fam, list] of Object.entries(fams)) {
  chapter += '<h2>' + esc(fam) + ' <span class="dim">(' + list.length + ')</span></h2>';
  chapter += '<table><tr><th>element</th><th>resource (full-res)</th><th>tex</th><th>UV</th><th>crop</th><th>atlas</th><th>identity</th><th>sheet</th></tr>' +
    list.map(e => {
      const s = sheetByName.get(e.element);
      return '<tr><td>' + esc(e.element) + '</td><td><a href="' + g1t(rel(e.resource.g1t)) + '">' + esc(rel(e.resource.g1t)) + '</a></td><td>' + e.resource.textureIndex + '</td><td>' +
        fmtUv(e.uv) + '</td><td>' + fmtCrop(e.crop) + '</td><td>' + fmtAtlas(e.atlas) + '</td><td>' + esc(e.visualIdentity.confidence) + (e.visualIdentity.confirmed ? ' (confirmed)' : '') + '</td><td>' + (s ? '<a href="/chapter/sheets/' + esc(s.file.split('\\').pop()) + '">sheet</a>' : '-') + '</td></tr>';
    }).join('') + '</table>';
}
chapter += '<h2>Chapter sprite sheets <span class="dim">(' + sheets.length + ', verified)</span></h2><ul>' +
  sheets.map(s => '<li><a href="/chapter/sheets/' + esc(s.file.split('\\').pop()) + '">' + esc(s.name) + '</a> <span class="dim">' + s.clusters.length + ' clusters, ' + s.width + 'x' + s.height + '</span></li>').join('') + '</ul>';
fs.writeFileSync('chapter-art.html', page('Chapter artwork - catalogue', chapter));

// ---------------- portraits ----------------
const ART = /^(stl_(eve_speech|cutin_face|chara_name|vs_name)|text_(chara_name|themesong))/;
const famMap = {};
for (const p of browse) for (const e of p.entries) for (const n of (e.names || [])) {
  if (!ART.test(n)) continue;
  const fam = n.replace(/[0-9_]+$/, '').replace(/_$/, '');
  (famMap[fam] ??= []).push({ ...e, name: n, sheet: p.sheet });
}
let portraits = '<h1>Character portrait families - index</h1>' +
  '<div class="note">Every named portrait/cut-in/name-plate sprite in the verified browse sheets, grouped by texinfo family. Full-resolution G1T links per entry; the sheet page and tile number locate the preview.</div>';
for (const [fam, list] of Object.entries(famMap).sort((a, b) => b[1].length - a[1].length)) {
  portraits += '<h2>' + esc(fam) + ' <span class="dim">(' + list.length + ')</span></h2><details><summary>entries</summary><table><tr><th>name</th><th>file (full-res)</th><th>tex</th><th>size</th><th>sheet</th><th>tile</th></tr>' +
    list.map(e => '<tr><td>' + esc(e.name) + '</td><td><a href="' + g1t(e.file) + '">' + esc(e.file) + '</a></td><td>' + (e.texture ?? 0) + '</td><td>' + e.w + 'x' + e.h + '</td><td><a href="/art/' + esc(e.sheet) + '">' + esc(e.sheet) + '</a></td><td>' + e.tile + '</td></tr>').join('') + '</table></details>';
}
portraits += '<h2>Iori portrait page - deep dive</h2>' +
  '<div class="note"><b>Verified:</b> <code>b6e28c40\\0xcd9cb3f6\\0000035324d0_54a94020.g1t</code> is a 3-texture BC7 page: t0 2048x2048 base portrait, t1 1024x512 eye-open overlay, t2 1024x512 eye-closed overlay. The paired texinfo names (stl_chapter_06_01/06_02) are genuine metadata but the page art is a character portrait - layout-name reuse. <b>Hypothesis (not confirmed):</b> a link to final-chapter events. <b>Unknown:</b> whether the portrait is used, unused or an alternate.</div>' +
  '<h3>t0 base (2048x2048) - identical file to the chapter06_02 page export</h3><img src="/art/iori-db-t0.png">' +
  '<h3>t1 eye-open overlay</h3><img src="/art/iori-db-t1.png">' +
  '<h3>t2 eye-closed overlay</h3><img src="/art/iori-db-t2.png">' +
  '<h3>the named UV region (stl_chapter_06_02_num) on the page</h3><img src="/art/chapter06-02-bc7-numcrop.png">' +
  '<h3>bust vs portrait comparison</h3><img src="/art/iori-bust-vs-portrait.png">' +
  '<p class="dim">Full findings: <a href="/art/IORI-PORTRAIT-FINDINGS.md">IORI-PORTRAIT-FINDINGS.md</a></p>';
fs.writeFileSync('portraits.html', page('Character portrait families', portraits));

// ---------------- hub ----------------
const hub = '<h1>EIGETSU contact-sheet audit - review hub</h1>' +
  '<div class="note">Second-pass visual review after the confirmed attribution defect in the old movie overview sheet. All material is local; everything is served read-only from the original folders.</div>' +
  '<h2>Review pages</h2><ul>' +
  '<li><a href="movies-verified.html">Movies - verified contact sheets</a> (450 movies, per-file decode, actual timestamps, playable links)</li>' +
  '<li><a href="art-review.html">Illustration contact sheets - verified</a> (named/unnamed art, tiers, refined sheets, duplicate groups)</li>' +
  '<li><a href="chapter-art.html">Chapter artwork - catalogue</a> (282 elements with UV crops and sheet links)</li>' +
  '<li><a href="portraits.html">Character portrait families - index</a> (speech busts, cut-in faces, name plates, Iori deep dive)</li>' +
  '<li><a href="AUDIT.md">AUDIT.md</a> - the audit findings and evidence labels</li>' +
  '<li><a href="/storyboard/cutscenes.html">Storyboard hunt - playable cutscenes and OP</a></li></ul>' +
  '<h2>Direct access</h2><p>Movies play from <code>/movie/&lt;name&gt;.webm</code>; full-resolution textures download from <code>/g1t/&lt;path&gt;</code>. Both stream from the original game install / extraction with Range support.</p>';
fs.writeFileSync('index.html', page('EIGETSU contact-sheet audit', hub));
console.log('pages written:', ['index.html', 'art-review.html', 'chapter-art.html', 'portraits.html'].join(', '));
console.log('duplicate groups >=256px:', texDups.length, 'largest:', texDups.slice(0, 3).map(g => g.length));
