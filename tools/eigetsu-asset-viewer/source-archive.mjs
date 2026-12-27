// SPDX-License-Identifier: GPL-3.0-only
// Deterministic, uncompressed ZIP files for the corresponding source download.
// Canonicalize text so Windows and Linux produce the same download.
export function sourceArchiveBytes(name, bytes) {
  if (name.endsWith(".ttf")) return Buffer.from(bytes);
  const text = new TextDecoder("utf-8", {fatal:true}).decode(bytes);
  const privateCorpus = ["Private", "Extraction"].join("-");
  if (text.includes("\0") || text.includes(privateCorpus) || /BEGIN (?:RSA |OPENSSH )?PRIVATE KEY/i.test(text) ||
      /[A-Z]:[\\/](?:Users|Documents and Settings)[\\/]|\/(?:Users|home)\/[^/\s]+/i.test(text)) {
    throw new Error("Private or binary content is not allowed in the source archive: " + name);
  }
  return Buffer.from(text.replaceAll("\r\n", "\n"));
}
const table=Uint32Array.from({length:256},(_,i)=>{
  let n=i;for(let k=0;k<8;k++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;return n>>>0;
});
function crc32(bytes){
  let crc=0xffffffff;for(const b of bytes)crc=table[(crc^b)&255]^(crc>>>8);
  return (crc^0xffffffff)>>>0;
}
export function makeSourceZip(entries){
  if(!Array.isArray(entries)||entries.length>65535)throw new Error("Invalid ZIP entries.");
  const local=[],central=[],seen=new Set();let offset=0,centralSize=0;
  for(const [name,input] of entries){
    if(typeof name!=="string"||!/^[A-Za-z0-9_./-]+$/.test(name)||
       name.split("/").some(p=>!p||p==="."||p==="..")||seen.has(name))throw new Error("Unsafe or duplicate ZIP path.");
    seen.add(name);
    const filename=Buffer.from(name),data=Buffer.from(input);
    if(filename.length>65535||data.length>0xffffffff||offset+30+filename.length+data.length>0xffffffff)throw new Error("ZIP size limit exceeded.");
    const crc=crc32(data),h=Buffer.alloc(30),c=Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6);
    h.writeUInt16LE(0x21,12);h.writeUInt32LE(crc,14);h.writeUInt32LE(data.length,18);
    h.writeUInt32LE(data.length,22);h.writeUInt16LE(filename.length,26);
    c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);
    c.writeUInt16LE(0x21,14);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);
    c.writeUInt32LE(data.length,24);c.writeUInt16LE(filename.length,28);c.writeUInt32LE(offset,42);
    local.push(h,filename,data);central.push(c,filename);
    offset+=h.length+filename.length+data.length;centralSize+=c.length+filename.length;
  }
  if(offset+centralSize>0xffffffff)throw new Error("ZIP size limit exceeded.");
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);
  end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,...central,end]);
}
