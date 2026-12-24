const fs=require("fs");
const core=require("<DIALOGUE_VIEWER>/arch-core.js");
const b=fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p=core.parseArch(b);
let out="";
for (const idx of [18470,21231]) {
  const t=core.parseTable(p.bytes,p.entries[idx]);
  out+="=== entry "+idx+" count="+t.count+" R="+t.recordSize+" ptr="+t.pointerWords+"\n";
  for (let i=0;i<t.strings.length;i++) out+=i+"\t"+JSON.stringify(t.strings[i])+"\n";
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/dump-18470-21231.txt",out,"utf8");

// meta sidecar sample lines for the 24-byte group 20077
const lines=fs.readFileSync("<DIALOGUE_VIEWER>/local-data/fatesr-dialogue.meta.jsonl","utf8").split("\n");
const want=new Set(["20077"]);
let shown=0;
for(const l of lines){ if(!l) continue; const j=JSON.parse(l); if(j.group===20077 && shown<2){ console.log(l.slice(0,1200)); shown++; } }
