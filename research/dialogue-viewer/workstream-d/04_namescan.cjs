const fs=require("fs");
const core=require("<DIALOGUE_VIEWER>/arch-core.js");
const b=fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p=core.parseArch(b);
const names=["[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]","[game text]"];
let out="";
for (const e of p.entries) {
  const t=core.parseTable(p.bytes,e);
  if(!t) continue;
  for(let i=0;i<t.strings.length;i++){
    const s=t.strings[i];
    for(const n of names){ if(s.includes(n)){ out+=e.index+"\t"+i+"\t"+JSON.stringify(s.slice(0,160))+"\n"; break; } }
  }
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/name-hits.txt",out,"utf8");
console.log("hits",out.split("\n").length-1);
