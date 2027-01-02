// SPDX-License-Identifier: GPL-3.0-only
// Private-loopback installation only; never serve a caller-supplied path.
import path from 'node:path';
import {open, realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
export const LOCAL_FILES=Object.freeze({});
export function makeLocalPoseResponder(base,port=18946,entries=LOCAL_FILES){
  let active=0;const host='127.0.0.1:'+port,origin='http://'+host;
  return async function respond(req,res){
    if(!req.url.startsWith('/_private/'))return false;
    const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer'};
    const end=(status,data,extra={})=>{res.writeHead(status,{...headers,...extra});res.end(data);return true;};
    if(req.method!=='GET'||req.headers.host!==host||req.socket.remoteAddress!=='127.0.0.1'||!Object.hasOwn(entries,req.url))return end(404);
    if(req.headers['sec-fetch-site']!=='same-origin'||req.headers['sec-fetch-mode']!=='same-origin'||req.headers['x-eigetsu-local-pose']!=='1'||(req.headers.origin&&req.headers.origin!==origin))return end(403);
    if(active>=2)return end(429);
    active++;let done=false;
    const release=()=>{if(!done){done=true;active--;}};
    res.once("finish",release);res.once("close",release);let fd;
    try{
      const [name,size,hash]=entries[req.url];
      if(!Number.isSafeInteger(size)||size<1||size>128*1024)return end(404);
      const root=await realpath(base),candidate=path.join(root,name);
      if(path.dirname(candidate)!==root||await realpath(candidate)!==candidate)return end(404);
      fd=await open(candidate,'r');const st=await fd.stat();
      if(!st.isFile()||st.size!==size)return end(404);
      const data=Buffer.alloc(size);let at=0;while(at<size){const {bytesRead}=await fd.read(data,at,size-at,at);if(!bytesRead)return end(404);at+=bytesRead;}
      if((await fd.stat()).size!==size||createHash('sha256').update(data).digest('hex')!==hash)return end(404);
      return end(200,data,{'Content-Type':'application/octet-stream','Content-Length':size});
    }catch{return end(404);}finally{await fd?.close().catch(()=>{});}
  };
}
