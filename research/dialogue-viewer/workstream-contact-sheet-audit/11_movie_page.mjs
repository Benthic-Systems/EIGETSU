// 11_movie_page.mjs - the browsable movie review page.
import fs from 'node:fs';
const index = JSON.parse(fs.readFileSync('movies-verified-index.json', 'utf8'));
const inv = JSON.parse(fs.readFileSync('movie-inventory.json', 'utf8'));
const mv = {};
const valsPath = '<RESEARCH_ROOT>/workstream-f/movie-values.json';
if (fs.existsSync(valsPath)) for (const r of JSON.parse(fs.readFileSync(valsPath, 'utf8')).rows) if (r.mv) mv[r.file] = r.mv;
const errors = inv.filter(r => r.error);
const dur = Object.fromEntries(inv.filter(r => !r.error).map(r => [r.file, r.duration]));
const play = f => '/movie/' + f.replace(/\.bin$/, '.webm');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const hd = index.filter(s => s.class === '1920x1080');
const sd = index.filter(s => s.class !== '1920x1080');
const specials = ['02bb6fe1.bin', '8d817759.bin', '41def5c7.bin'];
const WHY = { '02bb6fe1.bin': 'animated opening (registered)', '8d817759.bin': 'second copy of the opening (unregistered)', '41def5c7.bin': 'hand-drawn animatic / storyboard' };
const hdMovies = hd.flatMap(s => s.rows.map(r => r.file));
const tableRows = rows => rows.map(r => '<tr><td><a href="' + play(r.file) + '" target="_blank">' + esc(r.file) + '</a></td><td>' + (mv[r.file] || '-') + '</td><td>' + r.duration + ' s</td></tr>').join('');
const sheetHtml = s => '<div class="sheet" id="' + s.sheet + '"><h3>' + s.sheet + ' <span class="dim">(' + s.class + ', ' + s.rows.length + ' movies)</span></h3><img src="' + s.sheet + '" loading="lazy"><details><summary>movie list for this sheet</summary><table><tr><th>file (play)</th><th>MV</th><th>duration</th></tr>' + tableRows(s.rows) + '</table></details></div>';
const near = fs.existsSync('movie-near-dups-verified.json') ? JSON.parse(fs.readFileSync('movie-near-dups-verified.json', 'utf8')) : [];
const nearHtml = near.length
  ? '<p class="dim">Same effect sequences at different lengths (12-sample signature >= 0.9, then full-length monotonic match 0.76-0.97, quality 0.91-0.97). Not byte-identical - the differences are length/timing, not content.</p>' +
    '<table><tr><th>group</th><th>members (play)</th></tr>' + near.map((g, i) => '<tr><td>' + i + '</td><td>' + g.map(f => '<a href="' + play(f) + '" target="_blank">' + f + '</a>').join('<br>') + '</td></tr>').join('') + '</table>'
  : '<p class="dim">scan not finished yet</p>';
const css = 'body { background:#14161e; color:#e6e6e6; font:14px/1.45 Inter,Segoe UI,sans-serif; margin:24px; max-width:1560px }' +
  'a { color:#7fb8ff } h1 { font-size:22px } h2 { margin-top:34px; border-bottom:1px solid #333a4a; padding-bottom:4px } h3 { font-size:14px; margin:18px 0 6px }' +
  'img { max-width:100%; border-radius:6px; display:block } .dim { color:#8b93a7; font-weight:normal }' +
  'table { border-collapse:collapse; margin:8px 0; font-size:12px } td, th { border:1px solid #2c3242; padding:3px 8px; text-align:left } th { background:#1c2029 }' +
  '.note { background:#1b2030; border-left:3px solid #4b7bd4; padding:8px 12px; margin:12px 0; font-size:13px }' +
  '.grid { display:flex; flex-wrap:wrap; gap:4px } .grid a { background:#1c2230; border:1px solid #2c3242; padding:2px 7px; border-radius:5px; text-decoration:none; font-size:12px }' +
  'details { margin:6px 0 12px } summary { cursor:pointer; color:#9fb0cc; font-size:12px }';
const specialTable = '<table><tr><th>file (play)</th><th>MV</th><th>duration</th><th>why</th></tr>' +
  specials.map(f => '<tr><td><a href="' + play(f) + '" target="_blank">' + f + '</a></td><td>' + (mv[f] || '-') + '</td><td>' + dur[f] + ' s</td><td>' + WHY[f] + '</td></tr>').join('') + '</table>';
const html = '<!doctype html><meta charset="utf-8"><title>Movies - verified contact sheets</title><style>' + css + '</style>' +
  '<h1>Movies - verified contact sheets</h1>' +
  '<div class="note">Second pass after the confirmed attribution defect in the old <code>movies-1080p-overview.png</code> (retired). Every tile below was decoded from its own file and pasted immediately; the label under each tile is the <b>actual</b> frame timestamp, and the row label gives the file, registration, resolution and full duration. Verification: 2,685 non-black tiles hashed - <b>0 cross-movie duplicates</b>; sequential re-decode of sampled movies matched the tiles exactly at the recorded timestamps. Click any filename to play the movie (served from the game install, Range-capable). 1920x1080 (cinematics) first, then 480x270 (gameplay/effects).</div>' +
  (errors.length ? '<div class="note">Undecodable files: ' + errors.map(e => '<code>' + esc(e.file) + '</code> (' + esc(e.error) + ')').join(', ') + '</div>' : '') +
  '<h2>Priority - special and production-material movies</h2>' + specialTable +
  '<p class="dim">All ' + hdMovies.length + ' 1920x1080 movies are cinematics - the production-material class. Quick jump:</p>' +
  '<div class="grid">' + hdMovies.map(f => '<a href="' + play(f) + '" target="_blank">' + f.replace('.bin', '') + '</a>').join('') + '</div>' +
  '<h2>Near-duplicate candidates <span class="dim">(content signature - supporting evidence only; each pair still to be verified by full alignment)</span></h2>' + nearHtml +
  '<h2>1920x1080 sheets (' + hd.reduce((n, s) => n + s.rows.length, 0) + ' movies)</h2>' + hd.map(sheetHtml).join('') +
  '<h2>480x270 sheets (' + sd.reduce((n, s) => n + s.rows.length, 0) + ' movies)</h2>' + sd.map(sheetHtml).join('');
fs.writeFileSync('movies-verified.html', html);
console.log('written movies-verified.html', Math.round(html.length / 1024) + ' KB');
