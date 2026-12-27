// 07_columns.cjs - column statistics for five-member 24-byte dialogue groups.
const fs=require("fs");
const core=require("<DIALOGUE_VIEWER>/arch-core.js");
const b=fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p=core.parseArch(b);
const tables=[]; for(const e of p.entries){ const t=core.parseTable(p.bytes,e); if(t) tables.push(t); }
// five-member groups by consecutive equal count
const groups=core.languageGroups(tables);
const out=[];
for(const g of groups){
  if(g.length!==5) continue;
  const t=g[0];
  if(t.recordSize!==24) continue;
  const wc=t.wordCount;
  const cols=Array.from({length:wc},()=>({hi:new Map(),lo:new Map(),full:new Map()}));
  for(const rec of t.records){
    for(let w=0;w<wc;w++){
      const v=rec[w]>>>0; const c=cols[w];
      c.full.set(v,(c.full.get(v)||0)+1);
      const hi=v>>>16, lo=v&0xffff;
      c.hi.set(hi,(c.hi.get(hi)||0)+1); c.lo.set(lo,(c.lo.get(lo)||0)+1);
    }
  }
  const summary={start:g[0].entry.index,count:t.count,recordSize:t.recordSize,pointerWords:t.pointerWords,columns:[]};
  for(let w=0;w<wc;w++){
    const c=cols[w];
    const top=(m)=>[...m.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8);
    summary.columns.push({word:w,hiDistinct:c.hi.size,loDistinct:c.lo.size,fullDistinct:c.full.size,
      topHi:top(c.hi),topLo:top(c.lo),topFull:top(c.full)});
  }
  // transitions of each word across consecutive rows
  summary.transitions=[];
  for(let w=0;w<wc;w++){
    let changes=0, hiChanges=0, loChanges=0, loInc=0, loDec=0;
    for(let i=1;i<t.count;i++){
      const a=t.records[i-1][w]>>>0, c=t.records[i][w]>>>0;
      if(a!==c) changes++;
      if((a>>>16)!==(c>>>16)) hiChanges++;
      if((a&0xffff)!==(c&0xffff)){ loChanges++; if((c&0xffff)>=(a&0xffff)) loInc++; else loDec++; }
    }
    summary.transitions.push({word:w,changes,hiChanges,loChanges,loInc,loDec});
  }
  out.push(summary);
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/columns-24byte.json",JSON.stringify(out,null,1),"utf8");
console.log("24-byte five-member groups:",out.map(g=>g.start+":"+g.count).join(", "));
