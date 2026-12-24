const fs=require("fs"); const path=require("path");
function find(root, name){ for(const e of fs.readdirSync(root,{withFileTypes:true})){ const p=path.join(root,e.name); if(e.isDirectory()){ const r=find(p,name); if(r) return r; } else if(e.name===name) return p; } return null; }
const file=find("<EXTRACTION_ROOT>","000003207940_6d011726.kidsobjdb");
const b=fs.readFileSync(file);
const SIZES={0:1,1:1,2:2,3:2,4:4,5:4,6:8,7:8,8:4,10:16,12:8,13:12};
const headerSize=b.readUInt32LE(8), num=b.readUInt32LE(16);
let at=headerSize; const out=[];
for(let i=0;i<num;i++){
  const start=at; const sig=b.toString("latin1",at,at+4); const entrySize=b.readUInt32LE(at+8); const ktid=b.readUInt32LE(at+12);
  let p=at+16, typeInfo=null;
  if(sig==="IDOK"){ typeInfo=b.readUInt32LE(p); p+=4; } else { typeInfo=b.readUInt32LE(p+4); p+=8; }
  const ncols=b.readUInt32LE(p); p+=4; const cols=[];
  for(let c=0;c<ncols;c++){ cols.push({type:b.readInt32LE(p),rows:b.readUInt32LE(p+4),prop:b.readUInt32LE(p+8)}); p+=12; }
  if(ktid===0x61ad16cf){
    out.push("record "+i+" sig="+sig+" entrySize="+entrySize+" ktid=0x"+ktid.toString(16)+" typeInfo=0x"+typeInfo.toString(16)+" columns="+ncols);
    for(const col of cols){
      const size=SIZES[col.type]; const vals=[];
      for(let r=0;r<col.rows;r++){
        let v;
        if(col.type===0) v=b.readUInt8(p);
        else if(col.type===1) v=b.readUInt8(p);
        else if(col.type===2) v=b.readInt16LE(p);
        else if(col.type===3) v=b.readUInt16LE(p);
        else if(col.type===4) v=b.readInt32LE(p);
        else if(col.type===5) v=b.readUInt32LE(p);
        else if(col.type===8) v=b.readFloatLE(p);
        else v=b.toString("hex",p,p+size);
        vals.push(v); p+=size;
      }
      out.push("  prop=0x"+col.prop.toString(16)+" type="+col.type+" rows="+col.rows);
      if(col.rows<=40) out.push("    values: "+JSON.stringify(vals));
      else out.push("    first 40: "+JSON.stringify(vals.slice(0,40))+" ... last 5: "+JSON.stringify(vals.slice(-5)));
      if(col.prop===0x4d269345){
        // byte array: interpret as utf16le, utf8, and u16
        const buf=Buffer.from(vals.map(v=>v&255));
        out.push("    utf16le: "+JSON.stringify(buf.toString("utf16le").slice(0,400)));
        out.push("    utf8: "+JSON.stringify(buf.toString("utf8").slice(0,400)));
        const u16=[]; for(let k=0;k+1<buf.length;k+=2) u16.push(buf.readUInt16LE(k));
        out.push("    u16 first 80: "+JSON.stringify(u16.slice(0,80)));
        out.push("    u16 distinct: "+new Set(u16).size);
      }
    }
  }
  at=start+entrySize; if(at%4) at+=4-(at%4);
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/char-record-dump.txt",out.join("\n"),"utf8");
console.log("file:",file,"records:",num);
