const fs=require("fs");
const core=require("<DIALOGUE_VIEWER>/arch-core.js");
const b=fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p=core.parseArch(b);
for (const idx of [21231,18470,21236,21470]) {
  const t=core.parseTable(p.bytes,p.entries[idx]);
  console.log("=== entry "+idx+" count="+t.count+" R="+t.recordSize+" ptr="+t.pointerWords);
  for (let i=0;i<t.strings.length;i++) console.log(i+"\t"+JSON.stringify(t.strings[i]));
}