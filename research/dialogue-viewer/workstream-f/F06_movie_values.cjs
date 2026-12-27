// F06_movie_values.cjs - join the movie table values with WebM duration/resolution.
const fs = require("fs");
const path = require("path");
const dir = "<GAME_INSTALL>/ebc8c781";
const table = JSON.parse(fs.readFileSync("<RESEARCH_ROOT>/workstream-f/movie-table.json", "utf8"));
// minimal EBML walker for Segment/Info/Duration and Tracks/TrackEntry/PixelWidth/Height
function vint(buf, at, keepMarker) { const first = buf[at]; let len = 1; while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++; let v = keepMarker ? first : first & (0xff >> len); for (let i = 1; i < len; i++) v = v * 256 + buf[at + i]; return { value: v, length: len }; }
function readWebmHeader(file) {
  const buf = fs.readFileSync(file).subarray(0, 65536);
  if (!(buf[0] === 0x1a && buf[1] === 0x45)) return null;
  let res = { duration: null, width: null, height: null };
  let at = 0;
  function walk(start, end, pathStr) {
    let p = start;
    while (p < end) {
      const id = vint(buf, p, true); if (!id.length || p + id.length > end) return;
      const sz = vint(buf, p + id.length, false);
      const dataStart = p + id.length + sz.length, dataEnd = Math.min(end, dataStart + sz.value);
      const hex = id.value.toString(16);
      if (hex === "18538067") walk(dataStart, dataEnd, "Segment");
      else if (hex === "1549a966") walk(dataStart, dataEnd, "Info");
      else if (hex === "1654ae6b") walk(dataStart, dataEnd, "Tracks");
      else if (hex === "ae") walk(dataStart, dataEnd, "TrackEntry");
      else if (hex === "4489") { res.duration = dataEnd - dataStart === 4 ? buf.readFloatBE(dataStart) : buf.readDoubleBE(dataStart); }
      else if (hex === "b0") { let w = 0; for (let i = dataStart; i < dataEnd; i++) w = w * 256 + buf[i]; res.width = w; }
      else if (hex === "ba") { let h = 0; for (let i = dataStart; i < dataEnd; i++) h = h * 256 + buf[i]; res.height = h; }
      else if (hex === "1f43b675") return; // Cluster
      p = dataEnd;
    }
  }
  walk(0, buf.length, "");
  return res;
}
const rows = table.records.map(r => {
  const file = r.id.padStart(8, "0") + ".bin";
  let h = null;
  try { h = readWebmHeader(path.join(dir, file)); } catch {}
  return { ...r, file, duration: h && h.duration ? h.duration / 1000 : null, width: h && h.width, height: h && h.height };
});
const zero = rows.filter(r => r.value === 0), nonzero = rows.filter(r => r.value !== 0);
const summary = {
  rows: rows.length,
  zero: zero.length, nonzero: nonzero.length,
  zeroDurations: zero.map(r => r.duration).filter(x => x !== null).sort((a, b) => a - b).slice(0, 5).concat(zero.map(r => r.duration).filter(x => x !== null).sort((a, b) => a - b).slice(-5)),
  zeroResolutions: [...new Set(zero.map(r => r.width + "x" + r.height))],
  nonzeroResolutions: [...new Set(nonzero.map(r => r.width + "x" + r.height))],
  nonzeroDurationRange: [Math.min(...nonzero.map(r => r.duration).filter(x => x !== null)), Math.max(...nonzero.map(r => r.duration).filter(x => x !== null))],
  zeroDurationRange: [Math.min(...zero.map(r => r.duration).filter(x => x !== null)), Math.max(...zero.map(r => r.duration).filter(x => x !== null))],
  first40: rows.slice(0, 40).map(r => [r.mv, r.value, r.duration && Math.round(r.duration), r.width + "x" + r.height]),
  valueGaps: (() => { const s = []; for (let i = 1; i < rows.length; i++) if (rows[i].value !== rows[i - 1].value + 1 && rows[i].value !== rows[i - 1].value) s.push([i, rows[i - 1].mv, rows[i - 1].value, rows[i].mv, rows[i].value]); return s.slice(0, 20); })(),
  zeroBlock: (() => { let start = -1; for (let i = 0; i < rows.length; i++) { if (rows[i].value === 0 && start < 0) start = i; if (rows[i].value !== 0 && start >= 0) return { start, end: i - 1, n: i - start }; } return null; })()
};
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/movie-values.json", JSON.stringify({ summary, rows }, null, 1));
console.log(JSON.stringify(summary, null, 1));
