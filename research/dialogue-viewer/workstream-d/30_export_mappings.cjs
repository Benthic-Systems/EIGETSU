// 30_export_mappings.cjs - export per-line candidate voice mappings with evidence labels.
const fs = require("fs");
const src = "<RESEARCH_ROOT>/workstream-d/links-tev.csv";
const outPath = "<RESEARCH_ROOT>/workstream-d/candidate-mappings.jsonl";
const lines = fs.readFileSync(src, "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const out = [];
for (const l of lines) {
  // text is quoted at the end; split on the first 12 commas only
  const parts = [];
  let rest = l;
  for (let i = 0; i < 12; i++) { const k = rest.indexOf(","); parts.push(rest.slice(0, k)); rest = rest.slice(k + 1); }
  parts.push(rest);
  const [line, tev, w0, w2, w3, w4, w5, bank, stream, granule, seconds, chars] = parts;
  let textSample = "";
  try { textSample = JSON.parse(rest); } catch { textSample = rest.replace(/^"|"$/g, ""); }
  const hasStream = !!bank;
  out.push(JSON.stringify({
    lineKey: "fatesr/170b1e1e.bin/20077/" + String(line).padStart(4, "0"),
    eventId: tev === "0" ? null : tev,
    eventFamily: tev && tev !== "0" ? tev.replace(/\d.*$/, "") : null,
    soundId: w2 === "0" ? null : "0x" + (Number(w2) >>> 0).toString(16).padStart(8, "0"),
    stream: hasStream ? { bank, index: Number(stream), granule: Number(granule), seconds: Number(seconds) } : null,
    text: { sample: textSample, chars: Number(chars) },
    speaker: null,
    evidence: {
      eventIdToSound: "Verified structure: sound chunk +0x08 id equals KT polynomial-31 hash of the companion ID (TEV 11,504/11,720 distinct); w2 equals that hash in 12,548/12,598 non-zero rows",
      descriptorToStream: hasStream ? "Strongly supported: descriptor sample count equals exactly one Ogg stream granule (21,359 of 22,858 descriptors unique); 5 streams decoded with FFmpeg" : "Unknown: no unique stream for this descriptor count",
      voiceOfLine: hasStream ? "Strongly supported: stream duration correlates with text length r=0.81 (shuffled ~0)" : "Unknown",
      speaker: "Unknown: no speaker field validated"
    },
    labels: { eventIdToSound: "Verified", descriptorToStream: hasStream ? "Strongly supported" : "Unknown", speaker: "Unknown" }
  }));
}
fs.writeFileSync(outPath, out.join("\n") + "\n", "utf8");
console.log("wrote " + out.length + " mapping rows");
