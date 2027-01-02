// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,writeFile,rm}from 'node:fs/promises';import {tmpdir}from'node:os';import path from'node:path';import {createHash}from'node:crypto';import {EventEmitter}from'node:events';import {makeLocalPoseResponder}from '../tools/iori-local-presets-route.mjs';
const headers={host:'127.0.0.1:18944','sec-fetch-site':'same-origin','sec-fetch-mode':'same-origin','x-eigetsu-local-pose':'1'};
test('private pose responder serves only an explicitly registered, unmodified fixture to the local viewer',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'iori-route-'));try{
 const raw=Buffer.from('reference fixture');await writeFile(path.join(dir,'example.json'),raw);
 const hash=createHash('sha256').update(raw).digest('hex');
 const route=makeLocalPoseResponder(dir,18944,{'/_private/iori/neutral':['example.json',raw.length,hash]});
 async function call({url='/_private/iori/neutral',method='GET',h=headers,address='127.0.0.1'}={}){
  const res=new EventEmitter();res.writeHead=(code,heads)=>{res.code=code;res.headers=heads;};res.end=x=>{res.data=x;res.emit('finish')};
  const handled=await route({url,method,headers:h,socket:{remoteAddress:address}},res);return {...res,handled};
 }
 const good=await call();assert.equal(good.code,200);assert.deepEqual(good.data,raw);assert.equal(good.headers['Cache-Control'],'no-store');assert.equal(good.headers['Cross-Origin-Resource-Policy'],'same-origin');
 assert.equal((await call({url:'/unrelated'})).handled,false);
 for(const opts of [{url:'/_private/iori/unknown'},{url:'/_private/iori/neutral?q=1'},{method:'POST'},{h:{...headers,'sec-fetch-site':'cross-site'}},{h:{...headers,origin:'https://example.invalid'}},{h:{...headers,'x-eigetsu-local-pose':''}},{h:{...headers,host:'example.invalid'}},{address:'192.0.2.1'}]){
  const r=await call(opts);assert.ok(r.code===403||r.code===404);assert.equal(r.data,undefined);
 }
 await writeFile(path.join(dir,'example.json'),Buffer.alloc(raw.length));assert.equal((await call()).code,404);
 }finally{await rm(dir,{recursive:true,force:true});}
});
