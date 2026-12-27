// F14_poc_timeline.cjs - machine-readable PoC timeline for MV00_03 (verified part + hypothesis part).
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const tev = core.parseTable(p.bytes, p.entries[22458]).strings;
const ja = core.parseTable(p.bytes, p.entries[20077]).strings;
const en = core.parseTable(p.bytes, p.entries[20078]).strings;
function ktHash(text) { const b = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const x of b) { const s = x > 127 ? x - 256 : x; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const streams = fs.readFileSync("<RESEARCH_ROOT>/workstream-f/stream-ids.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean).map(l => { const f = l.split(","); return { bank: f[0], index: +f[1], eventId: f[3], idString: f[5], seconds: f[9] === "" ? null : +f[9], channels: +f[10] }; });
const byId = new Map(); for (const s of streams) { if (!byId.has(s.eventId)) byId.set(s.eventId, []); byId.get(s.eventId).push(s); }
const lines = [];
for (let i = 0; i < tev.length; i++) if (tev[i] && tev[i].startsWith("TEV00_03_")) {
  const h = ktHash(tev[i]).toString(16).padStart(8, "0");
  lines.push({ line: i, lineKey: "fatesr/170b1e1e.bin/20077/" + String(i).padStart(4, "0"), id: tev[i], ja: ja[i] || "", en: en[i] || "", voice: (byId.get(h) || []).map(s => ({ bank: s.bank, index: s.index, seconds: s.seconds, channels: s.channels })) });
}
const voiceTotal = lines.reduce((n, l) => n + l.voice.reduce((m, v) => m + (v.seconds || 0), 0), 0);
const timeline = {
  schema: "eigetsu-$1/1",
  cutscene: { movieId: "41def5c7", mvName: "MV00_03", file: "ebc8c781/41def5c7.bin", movieTableValue: 7, container: "ASF" },
  verified: {
    durationSeconds: 75.383,
    streams: [
      { kind: "video", codec: "vc1", width: 1920, height: 1080, durationSeconds: 75.383 },
      { kind: "audio", codec: "wmapro", channels: 2, sampleRate: 48000, durationSeconds: 75.383 }
    ],
    timeline: [
      { tStart: 0, tEnd: 75.383, track: "video", evidence: "Verified: ASF stream header and PyAV probe" },
      { tStart: 0, tEnd: 75.383, track: "audio", evidence: "Verified: ASF stream header and PyAV probe" }
    ]
  },
  bgm: { status: "Unknown", reason: "The BGM id played in this cutscene is not recorded in any decoded structure. The 96 bgmNNN streams exist (F09) but no reference from MV00_03 to a bgm id was found." },
  candidateDialogue: {
    status: "Hypothesis",
    reason: "MV00_03 and TEV00_03 share the same major_minor numbering shape, but no direct reference between the movie and the TEV block was found. The voice streams themselves are verified.",
    voiceLines: lines.length, voiceSecondsTotal: +voiceTotal.toFixed(3), lines
  },
  localAssets: [
    "assets/MV00_03-asf-audio-10s.wav (first 10 s of the embedded WMA, decoded PCM 48 kHz stereo)",
    "assets/0xe43e617e-0.ogg (TEV00_00_000 voice, 5.1 s)",
    "assets/0x272c6efb-1.ogg (bgm090 stream, 16.6 s)"
  ]
};
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/poc-timeline.json", JSON.stringify(timeline, null, 1));
console.log(JSON.stringify({ cutscene: timeline.cutscene, voiceLines: lines.length, voiceSecondsTotal: voiceTotal.toFixed(3), first: lines[0] }, null, 1));
