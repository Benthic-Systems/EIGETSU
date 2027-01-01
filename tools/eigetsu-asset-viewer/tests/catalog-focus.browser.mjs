// SPDX-License-Identifier: GPL-3.0-only
// Runs against an isolated headless Chromium profile with no external packages.
import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {access, mkdir, mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {connectCDP, findChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {g1m,g1t,g1tCollection,ktsrFixture} from "./fixtures.mjs";
import {CHAIN} from "../src/autolink.js";
import bc7Oracle from "./bc7-decode-oracle.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";

// Synthetic G1A camera clip: dataType 1, one opcode-102 block with nine
// two-key constant curves (eye 10,20,30 / at 40,50,60 / roll 0 / fov 45 deg).
function cameraMotionFixture(){
  const block=Buffer.alloc(80+9*48), values=[10,20,30,40,50,60,0,Math.PI/4,1];
  block.writeUInt32LE(102,0);
  values.forEach((value,channel)=>{
    const at=80+channel*48;
    block.writeUInt32LE(2,4+channel*8);
    block.writeUInt32LE(at/16,8+channel*8);
    for(let key=0;key<2;key++){
      block.writeFloatLE(0,at+key*16);block.writeFloatLE(0,at+key*16+4);
      block.writeFloatLE(0,at+key*16+8);block.writeFloatLE(value,at+key*16+12);
      block.writeFloatLE(key,at+32+key*4);
    }
  });
  const file=Buffer.alloc(0x40+block.length);
  file.write("_A1G",0);file.write("2400",4);file.writeUInt8(1,0x0C);
  file.writeFloatLE(1,0x10);file.writeUInt16LE(1,0x30);file.writeUInt32LE(1,0x38);
  block.copy(file,0x40);
  return file;
}

// Minimal synthetic kidsobjdb and bind-table payloads (same layout as the
// autolink unit fixtures): no game data is embedded.
const VALUE_SIZES={0:1,1:1,2:2,3:2,4:4,5:4,6:8,7:8,8:4,10:16,12:8,13:12};
function dokValueBytes(props){
  const parts=[];
  for(const prop of props){
    const size=VALUE_SIZES[prop.type];
    for(const value of prop.values??[]){
      const b=Buffer.alloc(size);
      if(size===1)b.writeUInt8(value);
      else if(size===2)b.writeUInt16LE(value);
      else if(size===4)b.writeUInt32LE(value>>>0);
      parts.push(b);
    }
  }
  return Buffer.concat(parts);
}
function dokRecord(kind,{object,typeInfo=0,props=[]}){
  const head=kind==="IDOK"?24:28,values=dokValueBytes(props);
  const size=head+props.length*12+values.length;
  const bytes=Buffer.alloc(size+((4-size%4)%4));
  bytes.write(kind,0,"ascii");bytes.write("0100",4,"ascii");
  bytes.writeUInt32LE(size,8);bytes.writeUInt32LE(object>>>0,12);bytes.writeUInt32LE(typeInfo>>>0,16);
  bytes.writeUInt32LE(props.length,head-4);
  props.forEach((prop,i)=>{
    const at=head+i*12;
    bytes.writeUInt32LE(prop.type,at);bytes.writeUInt32LE(prop.values?.length??0,at+4);bytes.writeUInt32LE(prop.name>>>0,at+8);
  });
  values.copy(bytes,head+props.length*12);
  return bytes;
}
function dokDatabase(...records){
  const header=Buffer.alloc(28),body=Buffer.concat(records);
  header.write("_DOK0000",0,"ascii");header.writeUInt32LE(28,8);header.writeUInt32LE(10,12);
  header.writeUInt32LE(records.length,16);header.writeUInt32LE(28+body.length,24);
  return Buffer.concat([header,body]);
}
function ktidTable(...records){
  const bytes=Buffer.alloc(records.length*8);
  records.forEach((rec,i)=>{bytes.writeUInt32LE(rec.slot,i*8);bytes.writeUInt32LE(rec.object>>>0,i*8+4);});
  return bytes;
}
// Synthetic two-key translation clip for exercising the playback controls.
function motionFixture(fps=60){
  const bytes=Buffer.alloc(112);
  bytes.write("_A2G0400");bytes.writeFloatLE(fps,12);
  bytes.writeUInt32LE(((4<<18)|10)>>>0,16);bytes.writeUInt32LE(12,20);
  bytes.writeUInt32LE(1,32);bytes.writeUInt16LE(1,36);bytes.writeUInt16LE(2,38);
  bytes.writeUInt16LE(0,44);bytes.writeUInt16LE(10,46);
  for(let i=0;i<8;i++)bytes.writeUInt32LE((0xf0000000|((i===0||i===1?1:i===4?2:0)<<8))>>>0,48+i*8+4);
  return bytes;
}

// Synthetic G1CO payloads for the collision preview: an HLP_3 tetrahedron
// hull, a primitive OBB and an HVB_2 header. No game data is embedded.
function g1coFixture(kind = "hull") {
  if (kind === "hvb") {
    const nodes = 4, body = 0x28 + nodes * 48, bytes = Buffer.alloc(16 + body);
    bytes.write("OC1G", 0); bytes.writeUInt32LE(50, 4);
    bytes.writeUInt32LE(0x01010000, 8); bytes.writeUInt32LE(bytes.length, 12);
    bytes.write("HVB_2", 16);
    bytes.writeUInt32LE(body, 16 + 0x0c); bytes.writeUInt32LE(nodes, 16 + 0x10);
    bytes.writeUInt32LE(48, 16 + 0x14); bytes.writeUInt32LE(88, 16 + 0x18);
    bytes.writeUInt32LE((nodes + 1) * 48, 16 + 0x1c); bytes.writeUInt32LE(158, 16 + 0x20);
    bytes.writeUInt32LE(1968, 16 + 0x24);
    return bytes;
  }
  if (kind === "box") {
    const bytes = Buffer.alloc(0x11 + 5 * 16);
    bytes.write("OC1G", 0); bytes.writeUInt32LE(50, 4);
    bytes.writeUInt32LE(0x00010000, 8); bytes.writeUInt32LE(bytes.length, 12);
    const vectors = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [2, 3, 4]];
    vectors.forEach((vector, i) => vector.forEach((x, k) => bytes.writeFloatLE(x, 17 + i * 16 + k * 4)));
    return bytes;
  }
  const payload = 0xb4, bytes = Buffer.alloc(16 + payload);
  bytes.write("OC1G", 0); bytes.writeUInt32LE(50, 4);
  bytes.writeUInt32LE(0x02010000, 8); bytes.writeUInt32LE(bytes.length, 12);
  bytes.write("HLP_3", 16);
  bytes.writeUInt32LE(payload, 16 + 0x0c); bytes.writeUInt32LE(4, 16 + 0x10);
  bytes.writeUInt32LE(0x50, 16 + 0x14); bytes.writeUInt32LE(4, 16 + 0x18);
  bytes.writeUInt16LE(0x68, 16 + 0x1c); bytes.writeUInt16LE(0xac, 16 + 0x1e);
  const positions = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const triangles = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
  triangles.forEach((triangle, i) => triangle.forEach((x, k) => bytes.writeUInt16LE(x, 16 + 0x50 + i * 6 + k * 2)));
  positions.forEach((position, i) => position.forEach((x, k) => bytes.writeFloatLE(x, 16 + 0x68 + i * 16 + k * 4)));
  return bytes;
}




test("Catalog accepts pointer and keyboard input across viewport sizes", {timeout:120000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-browser-test-"));
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if(req.method==="GET"&&pathname==="/folder-fixture"){
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}).end("<!doctype html><title>Folder fixture</title>");
      return;
    }
    const name = (pathname.startsWith("/viewer/") ? pathname.slice(8) : pathname.slice(1)) || "index.html";
    if (req.method !== "GET" || !assets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (e) {
          if (e.code !== "ENOENT") throw e;
          bytes = await readFile(new URL("../../../website/" + name, import.meta.url));
        }
      } else bytes = await readBrowserAsset(name, import.meta.url);
      res.writeHead(200, {"Content-Type":assets.get(name), "Cache-Control":"no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let browser, cdp, exited, spawnError, stderr = "";
  t.after(async () => {
    if (cdp) {
      try { await cdp.call("Browser.close"); } catch {}
      cdp.close();
    }
    if (browser && browser.exitCode === null && browser.signalCode === null) browser.kill();
    if (exited) await Promise.race([exited, delay(3000, undefined, {ref:false})]);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile);
    const parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-browser-test-")) {
      throw new Error("Refusing to remove an unexpected browser profile path.");
    }
    await rm(actual, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  browser = spawn(executable, [
    "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-background-networking", "--disable-component-update", "--disable-default-apps",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, "about:blank"
  ], {stdio:["ignore", "ignore", "pipe"], windowsHide:true});
  browser.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-2000); });
  browser.on("error", error => { spawnError = error; });
  exited = new Promise(resolve => { browser.once("exit", resolve); browser.once("error", resolve); });
  const endpoint = await waitFor(async () => {
    if (spawnError) throw spawnError;
    // Windows launchers can exit successfully before the browser writes its
    // debugging port. Keep waiting for DevToolsActivePort in that case.
    if ((browser.exitCode !== null && browser.exitCode !== 0) || browser.signalCode !== null) {
      throw new Error("Chromium exited before starting: " + stderr);
    }
    try {
      const [port, route] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/);
      return /^\d+$/.test(port) && route?.startsWith("/devtools/browser/") ?
        "ws://127.0.0.1:" + port + route : false;
    } catch { return false; }
  }, "Chromium debugging endpoint", 20000);
  cdp = await connectCDP(endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url:"about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten:true});
  const send = (method, params) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const response = await send("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description??response.exceptionDetails.text);
    return response.result.value;
  };
  let downloads=0;
  const downloadExport=async (button,name)=>{
    const directory=path.join(profile,"download-"+(++downloads));
    await mkdir(directory);
    await cdp.call("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:directory});
    await evaluate('document.querySelector('+JSON.stringify("#"+button)+').click()');
    return waitFor(async()=>{
      try{return await readFile(path.join(directory,name),"utf8");}catch{return false;}
    },name+" download");
  };
  const key = async (key, code, virtualKey) => {
    const fields = {key, code, windowsVirtualKeyCode:virtualKey, nativeVirtualKeyCode:virtualKey};
    await send("Input.dispatchKeyEvent", {type:"keyDown", ...fields, ...(key === "Enter" ? {text:"\r"} : {})});
    await send("Input.dispatchKeyEvent", {type:"keyUp", ...fields});
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.getFrameTree");
  const nav = await send("Page.navigate", {url:"http://127.0.0.1:" + server.address().port + "/"});
  if (nav.errorText) throw new Error(nav.errorText);
  await waitFor(async () => {
    try { return await evaluate('document.querySelector("#folder-tab")?.getAttribute("aria-pressed") === "true"'); }
    catch { return false; }
  }, "viewer initialization");

  // Remembering is enabled on a fresh profile. A real cloneable directory
  // handle survives navigation without a second picker interaction.
  await waitFor(()=>evaluate('!document.querySelector("#folder-remember").disabled'),"folder storage ready");
  assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),true);
  assert.equal(await evaluate('document.querySelector("#folder-forget").hidden'),true);
  const privateDirectory=await evaluate(`(async()=>{
    if(!navigator.storage?.getDirectory)return false;
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Default game",{create:true});
    const file=await dir.getFileHandle("sample.g1m",{create:true});
    const writer=await file.createWritable();await writer.write("fixture");await writer.close();
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  const viewerOrigin="http://127.0.0.1:"+server.address().port;
  if(privateDirectory){
    await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("remembered on this device")'),"default folder save");
    await send("Page.navigate",{url:viewerOrigin+"/?default=1"});
    await waitFor(async()=>{try{return await evaluate('location.search==="?default=1" && document.querySelector("#folder-status")?.textContent.includes("Found 1 loose")');}catch{return false;}},"default folder restored");
    assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),true);
    await evaluate('document.querySelector("#folder-forget").click();true');
    await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"forget default folder");
  }else{
    await evaluate('document.querySelector("#folder-remember").click();true');
    await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"disable remembering");
  }
  assert.equal(await evaluate(`(async()=>{const m=await import("./folder-store.js");return (await m.createFolderStore().state()).remember;})()`),false);
  await send("Page.navigate",{url:viewerOrigin+"/?optout=1"});
  await waitFor(async()=>{try{return await evaluate('location.search==="?optout=1" && !!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled');}catch{return false;}},"opt-out restored");
  assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),false,
    JSON.stringify(await evaluate('({preference:localStorage.getItem("eigetsu.remember-folder.v1"),status:document.querySelector("#folder-storage-status").textContent})')));
  assert.equal(await evaluate('document.querySelector("#folder-forget").hidden'),true);
  await evaluate('document.querySelector("#folder-remember").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-remember").checked && !document.querySelector("#folder-remember").disabled'),"enable remembering");
  assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),true);

  // Keep headings and a labeled help action easy to find on the opening screen.
  // Round two names the disclosure "Folder settings" and groups the card under "Source".
  assert.equal(await evaluate('document.querySelector(".library h2").textContent'),"Asset library");
  assert.equal(await evaluate('document.querySelector("#folder-management > summary").textContent'),"Folder settings");
  assert.equal(await evaluate('document.querySelector("#folder-management h2").textContent'),"Source");
  assert.equal(await evaluate('document.querySelector("#folder-choose").textContent'),"Choose game folder");
  assert.equal(await evaluate('document.querySelector("#help .help-text").textContent'),"Help");
  await evaluate('document.querySelector("#help").click()');
  assert.equal(await evaluate('document.querySelector("#help-dialog").open'),true);
  assert.match(await evaluate('document.querySelector("#help-dialog").textContent'),/arrow keys.*\+.*zoom.*F/s);
  await evaluate('document.querySelector("#close-help").click()');

  const fonts = await evaluate(`Promise.all([
    '400 20px "Cormorant Garamond"', '700 20px "Cormorant Garamond"',
    '400 15px Inter', '700 15px Inter'
  ].map(font => document.fonts.load(font).then(faces => faces.map(face => face.status))))`);
  assert.deepEqual(fonts, [["loaded"], ["loaded"], ["loaded"], ["loaded"]]);

  // The opening screen offers a keyboard-accessible, permission-free sample.
  const sample = await evaluate(`(()=>{
    const button=document.querySelector("#viewer-start-sample");
    const rect=button.getBoundingClientRect();
    window.samplePickerCalls=0;
    const inputs=["file-input","folder-input"].map(id=>document.getElementById(id));
    const preventPicker=e=>{window.samplePickerCalls++;e.preventDefault();};
    for(const input of inputs)input.addEventListener("click",preventPicker,true);
    const picker=window.showDirectoryPicker;
    window.restoreSamplePickers=()=>{
      for(const input of inputs)input.removeEventListener("click",preventPicker,true);
      if(picker)window.showDirectoryPicker=picker;else delete window.showDirectoryPicker;
    };
    window.showDirectoryPicker=()=>{window.samplePickerCalls++;throw Error("Unexpected folder permission");};
    button.focus();
    return {visible:rect.width>0&&rect.height>0,focused:document.activeElement===button};
  })()`);
  assert.equal(sample.visible,true);
  assert.equal(sample.focused,true);
  await key("Enter","Enter",13);
  const preview = await evaluate(`({
    title:document.querySelector("#asset-title").textContent,
    focus:document.activeElement.id,
    session:document.querySelector("#files-tab").getAttribute("aria-pressed"),
    panelHidden:document.querySelector("#folder-panel").hidden,
    canvasHidden:document.querySelector("#model-canvas").hidden,
    pickerCalls:window.samplePickerCalls
  })`);
  assert.deepEqual(preview,{title:"Procedural gate",focus:"asset-title",session:"true",
    panelHidden:true,canvasHidden:false,pickerCalls:0});
  assert.equal(await evaluate('document.querySelector("#viewport").classList.contains("demo-preview")'),true);
  await evaluate('window.restoreSamplePickers();delete window.restoreSamplePickers;delete window.samplePickerCalls;document.querySelector("#folder-tab").click()');

  // Exercise actual WebGL drawing when the browser exposes a context.
  const graphics=await evaluate(`(async()=>{
    const canvas=document.createElement("canvas");
    canvas.style.cssText="position:fixed;left:-1000px;top:0;width:320px;height:240px";
    document.body.append(canvas);
    const gl=canvas.getContext("webgl2",{alpha:true,antialias:true});
    if(!gl){canvas.remove();return {supported:false};}
    try{
      const [{ModelViewport},{demoModel},{parseG1M}]=await Promise.all([import("./renderer.js"),import("./demo.js"),import("./formats.js")]);
      const view=new ModelViewport(canvas),meshes=demoModel().submeshes;
      view.grid=false;view.setModel(meshes);
      const capture=()=>{
        view.draw();
        const pixels=new Uint8Array(canvas.width*canvas.height*4);
        gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        return pixels;
      };
      const read=()=>{
        const pixels=capture();
        let opaque=0,checksum=0;
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i+3])opaque++;
          checksum=(checksum+pixels[i]+pixels[i+1]+pixels[i+2]+pixels[i+3])>>>0;
        }
        return {opaque,checksum,error:gl.getError()};
      };
      view.setModel(meshes,{demo:true});view.distance=4.25;
      const demoLight=read();
      view.setModel(meshes);const solid=read();
      view.wire=true;const wire=read();
      const selected=view.selectSubmesh(meshes[0].index),focused=read();
      const restored=view.selectSubmesh(-1);
      const bytes=Uint8Array.from(atob("${g1m({blend:true,skeleton:2,palettes:[[0,1]],jointValue:3}).toString("base64")}"),c=>c.charCodeAt(0));
      const model=parseG1M(bytes);
      view.wire=false;view.setSkeleton(model.skeleton,model.palettes);view.setModel(model.submeshes);
      const bind=read();
      view.poseJoint(1,[0,0,Math.SQRT1_2,Math.SQRT1_2]);
      const posed=read();
      view.wire=true;view.poseJoint(1,null);const wireBind=read();
      view.poseJoint(1,[0,0,Math.SQRT1_2,Math.SQRT1_2]);const wirePosed=read();
      // Compare GPU skinning against a separately transformed static mesh.
      const scaledBytes=Uint8Array.from(atob("${g1m({blend:true,skeleton:2,palettes:[[0,1]],jointValue:3,jointOverrides:{0:{scale:[2,1,1]}}}).toString("base64")}"),c=>c.charCodeAt(0));
      const scaled=parseG1M(scaledBytes),mesh=scaled.submeshes[0];
      for(let i=0;i<mesh.normals.length;i+=3)mesh.normals.set([1,0,0],i);
      view.wire=false;view.setSkeleton(scaled.skeleton,scaled.palettes);view.setModel(scaled.submeshes);
      view.poseJoint(1,[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]);
      const gpu=capture(),box=view.box,m=view.skinMatrixFor(mesh).subarray(16,32);
      const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
      const a=[m[0],m[1],m[2]],b=[m[4],m[5],m[6]],c=[m[8],m[9],m[10]];
      const cof=[cross(b,c),cross(c,a),cross(a,b)],det=dot(a,cof[0]);
      const n=cof[0].map(x=>x/det),length=Math.hypot(...n),normal=n.map(x=>x/length);
      const wrong=a.map(x=>x/Math.hypot(...a));
      const normalDifference=Math.hypot(...normal.map((x,i)=>x-wrong[i]));
      const positions=new Float32Array(mesh.positions.length),normals=new Float32Array(mesh.normals.length);
      for(let i=0;i<positions.length;i+=3){
        const p=mesh.positions.subarray(i,i+3);
        for(let k=0;k<3;k++)positions[i+k]=m[k]*p[0]+m[4+k]*p[1]+m[8+k]*p[2]+m[12+k];
        normals.set(normal,i);
      }
      view.setSkeleton(null,null);view.setModel([{...mesh,positions,normals,skin:null}]);view.box=box;
      const reference=capture();
      let difference=0,samples=0;
      for(let i=0;i<gpu.length;i+=4)if(gpu[i+3]===255 && reference[i+3]===255){
        difference+=Math.abs(gpu[i]-reference[i])+Math.abs(gpu[i+1]-reference[i+1])+Math.abs(gpu[i+2]-reference[i+2]);samples++;
      }
      const normalCheck={difference:samples?difference/(samples*3):Infinity,samples,normalDifference,error:gl.getError()};
      view.clearMeshes();
      return {supported:true,demoLight,solid,wire,focused,selected,restored,bind,posed,wireBind,wirePosed,normalCheck};
    }finally{
      gl.getExtension("WEBGL_lose_context")?.loseContext();canvas.remove();
    }
  })()`);
  if(!graphics.supported)t.diagnostic("WebGL unavailable; rendering and motion-control assertions skipped.");
  if(graphics.supported){
    for(const frame of [graphics.demoLight,graphics.solid,graphics.wire,graphics.focused,graphics.bind,graphics.posed,graphics.wireBind,graphics.wirePosed]){
      assert.ok(frame.opaque>0,"Expected visible geometry");
      assert.equal(frame.error,0,"WebGL draw error");
    }
    assert.notEqual(graphics.solid.checksum,graphics.wire.checksum,"Wireframe should change rendered pixels");
    assert.notEqual(graphics.demoLight.checksum,graphics.solid.checksum,"Synthetic lighting should change rendered pixels");
    assert.notEqual(graphics.bind.checksum,graphics.posed.checksum,"Posing a joint should change rendered pixels");
    assert.notEqual(graphics.wireBind.checksum,graphics.wirePosed.checksum,"Wireframe should follow the pose");
    assert.ok(graphics.normalCheck.normalDifference>.2,"The fixture must distinguish inverse-transpose from direct normals");
    assert.ok(graphics.normalCheck.samples>100,"Expected enough overlapping reference pixels");
    assert.ok(graphics.normalCheck.difference<2,"Nonuniform skinning should match inverse-transpose reference: "+JSON.stringify(graphics.normalCheck));
    assert.equal(graphics.normalCheck.error,0,"Nonuniform WebGL draw error");
    assert.equal(graphics.selected,true);assert.equal(graphics.restored,true);
    // BC7 decoding is byte-identical to the pre-change per-texture path (the
    // oracle) and every decode shares one WebGL context.
    const bc7=await evaluate(`(async()=>{
      const {decodeBC7}=await import("./renderer.js");
      const original=HTMLCanvasElement.prototype.getContext;
      let contexts=0;
      HTMLCanvasElement.prototype.getContext=function(...args){
        const result=original.apply(this,args);
        if(args[0]==="webgl2"&&result)contexts++;
        return result;
      };
      try{
        const output=${JSON.stringify(bc7Oracle.cases)}.map(c=>{
          const compressed=Uint8Array.from(atob(c.compressed),x=>x.charCodeAt(0));
          const decoded=decodeBC7({width:c.width,height:c.height,compressed});
          return btoa(String.fromCharCode(...decoded.rgba));
        });
        return {output,contexts};
      }finally{HTMLCanvasElement.prototype.getContext=original;}
    })()`);
    assert.equal(bc7.contexts,1,"Every BC7 decode shares one WebGL context");
    for(const [i,c] of bc7Oracle.cases.entries())
      assert.equal(bc7.output[i],c.rgba,"BC7 decode differs from the pre-change path for "+c.name);
  }else t.diagnostic("WebGL 2 unavailable; renderer unit tests cover draw submission.");

  // Type filters are independent between the session and folder views.
  // Return to preview from browse mode, then select the files rail.
  await evaluate('(()=>{const s=document.querySelector("#preview-shortcut"); if(!s.disabled) s.click(); document.querySelector("#files-tab").click();})()');
  assert.equal(await evaluate('document.querySelectorAll(".asset-row").length'),2);
  await evaluate('document.querySelector("#type-filter").value="texture";document.querySelector("#type-filter").dispatchEvent(new Event("change"))');
  assert.equal(await evaluate('document.querySelectorAll(".asset-row").length'),1);
  assert.match(await evaluate('document.querySelector(".asset-row").textContent'),/Wave pattern/);
  assert.equal(await evaluate('document.querySelector("#library-count").textContent'),"1");
  await evaluate('document.querySelector("#folder-tab").click()');
  assert.equal(await evaluate('document.querySelector("#type-filter").value'),"all");
  await evaluate('document.querySelector("#type-filter").value="model";document.querySelector("#type-filter").dispatchEvent(new Event("change"));document.querySelector("#catalog-tab").click()');
  assert.equal(await evaluate('document.querySelector("#type-filter-label").hidden'),true);
  await evaluate('document.querySelector("#files-tab").click()');
  assert.equal(await evaluate('document.querySelector("#type-filter").value'),"texture");
  await evaluate('document.querySelector("#type-filter").value="all";document.querySelector("#type-filter").dispatchEvent(new Event("change"));document.querySelector("#folder-tab").click()');
  assert.equal(await evaluate('document.querySelector("#type-filter").value'),"model");
  await evaluate('document.querySelector("#type-filter").value="all";document.querySelector("#type-filter").dispatchEvent(new Event("change"))');

  // Static geometry exports must download with and without an assigned texture.
  await evaluate('document.querySelector("#files-tab").click();[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("Procedural gate")).click()');
  const demoGltf=JSON.parse(await downloadExport("gltf-export","Procedural gate.gltf"));
  assert.ok(demoGltf.meshes.length);assert.equal(demoGltf.images?.length??0,0);
  assert.match(await downloadExport("dae-export","Procedural gate.dae"),/<library_geometries>/);
  await evaluate('(()=>{const s=document.querySelector("#surface");s.value=[...s.options].find(o=>o.textContent==="Wave pattern").value;s.dispatchEvent(new Event("change"));})()');
  const texturedGltf=JSON.parse(await downloadExport("gltf-export","Procedural gate.gltf"));
  assert.equal(texturedGltf.images.length,1);
  assert.match(await downloadExport("dae-export","Procedural gate.dae"),/<library_images>\s*<image /);
  await evaluate('document.querySelector("#surface").value="";document.querySelector("#surface").dispatchEvent(new Event("change"))');

  // A G1T can contain several entries, including unsupported formats.
  const red=Buffer.from(Array(16).fill([255,0,0,255]).flat());
  const blue=Buffer.from(Array(16).fill([0,0,255,255]).flat());
  const model=g1m({materials:[[0],[1],[2]],stageTypes:[3,1,1]}).toString("base64");
  const textures=g1tCollection(g1t({format:0,blocks:red}),g1t({format:254}),g1t({format:0,blocks:blue})).toString("base64");
  if(graphics.supported)await evaluate(`(async()=>{
    const {ModelViewport}=await import("./renderer.js"),original=ModelViewport.prototype.setTexture;
    ModelViewport.prototype.setTexture=function(image){
      window.testSurface=image?.rgba?[...image.rgba.slice(0,4)]:null;
      return original.call(this,image);
    };
    window.restoreSurface=()=>{ModelViewport.prototype.setTexture=original;};
  })()`);
  await evaluate(`(()=>{
    const file=(base64,name)=>new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],name);
    const transfer=new DataTransfer();
    transfer.items.add(file(`+JSON.stringify(model)+`,"sample-model.g1m"));
    transfer.items.add(file(`+JSON.stringify(textures)+`,"sample-textures.g1t"));
    const input=document.querySelector("#file-input");input.files=transfer.files;
    input.dispatchEvent(new Event("change"));return true;
  })()`);
  await waitFor(async()=>await evaluate('document.querySelector("#asset-title").textContent==="sample-textures.g1t"'),"synthetic textures");
  await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("sample-model.g1m")).click()');
  assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),"sample-model.g1m");
  assert.equal(await evaluate('document.querySelector("#viewport").classList.contains("demo-preview")'),false);
  assert.equal(await evaluate('document.querySelector("#view-hint").textContent.includes("F to reset")'),false);
  assert.ok(JSON.parse(await downloadExport("gltf-export","sample-model.gltf")).meshes.length);
  assert.match(await downloadExport("dae-export","sample-model.dae"),/<library_geometries>/);
  await evaluate('(()=>{const s=document.querySelector("#surface");s.value=[...s.options].find(o=>o.textContent==="sample-textures.g1t").value;s.dispatchEvent(new Event("change"));})()');
  assert.equal(await evaluate('document.querySelector("#surface-entry-label").hidden'),false);
  assert.equal(await evaluate('document.querySelector("#surface-entry").value'),"0");
  assert.equal(await evaluate('document.querySelector("#surface-entry").options[1].disabled'),true);
  await evaluate('document.querySelector("#surface-entry").value="2";document.querySelector("#surface-entry").dispatchEvent(new Event("change"))');
  if(graphics.supported)assert.deepEqual(await evaluate('window.testSurface'),[0,0,255,255]);
  await evaluate('document.querySelector("#surface-entry").value="1";document.querySelector("#surface-entry").dispatchEvent(new Event("change"))');
  assert.equal(await evaluate('document.querySelector("#surface-entry").value'),"2");
  await evaluate('document.querySelector("#surface").value="";document.querySelector("#surface").dispatchEvent(new Event("change"))');
  assert.equal(await evaluate('document.querySelector("#surface-entry-label").hidden'),true);
  // Material stages resolve against the loaded G1T entries in load order, and
  // auto-assign goes through the same surface path as manual assignment.
  assert.equal(await evaluate('document.querySelectorAll("#stage-list li").length'),3);
  assert.match(await evaluate('document.querySelector("#stage-list").textContent'),/Material 0/);
  assert.equal(await evaluate('document.querySelector("#auto-assign").disabled'),false);
  await evaluate('document.querySelector("#auto-assign").click()');
  assert.equal(await evaluate('[...document.querySelector("#surface").options].find(o=>o.textContent==="sample-textures.g1t").value'),
    await evaluate('document.querySelector("#surface").value'));
  assert.equal(await evaluate('document.querySelector("#surface-entry").value'),"2");
  if(graphics.supported)assert.deepEqual(await evaluate('window.testSurface'),[0,0,255,255]);
  // Material 1 points at the unsupported G1T entry, so it stays unresolved.
  assert.match(await evaluate('document.querySelectorAll("#stage-list li")[1].textContent'),/Unresolved/);
  // Stage rows are keyboard-focusable buttons in the Textures tab that preview that material.
  await evaluate('document.querySelector("#inspector-tab-textures").click();document.querySelector("#stage-list button").focus()');
  assert.equal(await evaluate('document.activeElement.className'),"stage-row");
  assert.match(await evaluate('document.activeElement.textContent'),/Normal map · verified/);
  await evaluate('document.activeElement.click()');
  if(graphics.supported)assert.deepEqual(await evaluate('window.testSurface'),[255,0,0,255]);
  assert.equal(await evaluate('document.querySelector("#surface-entry").value'),"0");
  assert.equal(await evaluate('document.querySelector("#stage-list button").getAttribute("aria-current")'),"true");
  // Export controls live in the More tab's export section and remain keyboard-reachable.
  await evaluate('document.querySelector("#inspector-tab-more").click()');
  assert.equal(await evaluate('document.querySelector("#gltf-export").disabled'),false);
  await evaluate('document.querySelector("#gltf-export").focus()');
  assert.equal(await evaluate('document.activeElement.id'),"gltf-export");
  // The COLLADA export button sits next to it and is just as reachable.
  assert.equal(await evaluate('document.querySelector("#dae-export").disabled'),false);
  await evaluate('document.querySelector("#dae-export").focus()');
  assert.equal(await evaluate('document.activeElement.id'),"dae-export");
  // Return to Appearance, where the surface warning is presented.
  await evaluate('document.querySelector("#inspector-tab-model").click()');

  // Surface warnings survive rerenders and mobile navigation without replacing
  // the model's other notices. Mixed UVs follow the actual export assignments.
  const noUV=g1m({uvOffset:1000}).toString("base64");
  const mixedUV=g1m({mixedUV:true,materials:[[0],[2]],stageTypes:[1,1],submeshes:[
    {materialIndex:0,primitives:[{}]},{materialIndex:1,primitives:[{vertexStart:4}]}
  ]}).toString("base64");
  await evaluate(`(()=>{
    const transfer=new DataTransfer(),file=(data,name)=>new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name);
    transfer.items.add(file(${JSON.stringify(mixedUV)},"mixed-uv.g1m"));
    transfer.items.add(file(${JSON.stringify(noUV)},"no-uv.g1m"));
    const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="no-uv.g1m"'),"UV fixtures");
  const chooseTexture=()=>evaluate('(()=>{const s=document.querySelector("#surface");s.value=[...s.options].find(o=>o.textContent==="sample-textures.g1t").value;s.dispatchEvent(new Event("change"));})()');
  const warning=()=>evaluate('({hidden:document.querySelector("#surface-warning").hidden,text:document.querySelector("#surface-warning").textContent})');
  const otherNotice=await evaluate('document.querySelector("#notice").textContent');
  await chooseTexture();
  assert.match((await warning()).text,/no texture coordinates/);
  assert.equal((await warning()).hidden,false);
  assert.equal(await evaluate('document.querySelector("#notice").textContent'),otherNotice);
  await evaluate('document.querySelector("#catalog-tab").click();document.querySelector("#files-tab").click()');
  assert.match((await warning()).text,/no texture coordinates/);
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await evaluate('document.querySelector("#catalog-tab").click();document.querySelector("#files-tab").click();document.querySelector("#mobile-inspector-toggle").click()');
  assert.equal(await evaluate('document.querySelector("#surface-warning").getBoundingClientRect().height>0'),true);
  assert.match((await warning()).text,/no texture coordinates/);
  // A skipped source must never get an isolate button, and untagged
  // drawable sources remain individually controllable in the real DOM.
  {
    const meshBank=g1m({submeshes:[
      {primitives:[{}]},{primitives:[{}]},{primitives:[{indexCount:0}]}
    ],meshGroups:[{name:"Tagged",indices:[0,2]}]}).toString("base64");
    await evaluate(`(async()=>{
      const {ModelViewport}=await import("./renderer.js"),original=ModelViewport.prototype.setHidden,
        select=ModelViewport.prototype.selectSubmesh;
      ModelViewport.prototype.setHidden=function(indices){window.hiddenSources=[...indices];return original.call(this,indices);};
      ModelViewport.prototype.selectSubmesh=function(index){window.selectedMesh=index;return select.call(this,index);};
      window.restoreHidden=()=>{ModelViewport.prototype.setHidden=original;ModelViewport.prototype.selectSubmesh=select;};
      const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(meshBank)}),c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes],"mesh-controls.g1m"));
      const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="mesh-controls.g1m"'),"mesh controls model");
    await evaluate('document.querySelectorAll(".mesh-group-tree")[0].open=true');
    await waitFor(()=>evaluate('document.querySelectorAll(".mesh-group-tree")[0].querySelectorAll(".mesh-submesh-row").length===1'),"tagged tree populated");
    assert.equal(await evaluate('!!document.querySelector(\'[aria-label="Isolate submesh 2"]\')'),false);
    await evaluate('document.querySelectorAll(".mesh-group-tree")[1].open=true');
    await waitFor(()=>evaluate('!!document.querySelector(\'[aria-label="Isolate submesh 1"]\')'),"ungrouped tree populated");
    await evaluate('document.querySelector("#submesh").value="0";document.querySelector("#submesh").dispatchEvent(new Event("change"))');
    await evaluate('document.querySelectorAll(".mesh-group-tree")[1].querySelector("input").click()');
    assert.equal(await evaluate('document.querySelector("#submesh").value'),"-1","hiding exits explicit framing");
    if(graphics.supported)assert.equal(await evaluate('window.selectedMesh'),-1);
    if(graphics.supported)assert.deepEqual(await evaluate('window.hiddenSources'),[1]);
    await evaluate('document.querySelector("#submesh").value="1";document.querySelector("#submesh").dispatchEvent(new Event("change"))');
    await evaluate('document.querySelector(\'[aria-label="Isolate submesh 0"]\').click()');
    assert.equal(await evaluate('document.querySelector("#submesh").value'),"-1","isolate exits explicit framing");
    if(graphics.supported)assert.equal(await evaluate('window.selectedMesh'),-1);
    assert.equal(await evaluate('document.querySelector(\'[aria-label="Isolate submesh 0"]\').getAttribute("aria-pressed")'),"true");
    if(graphics.supported)assert.deepEqual(await evaluate('window.hiddenSources'),[1]);
    await evaluate('document.querySelector(".mesh-group-toolbar button").click()');
    if(graphics.supported)assert.deepEqual(await evaluate('window.hiddenSources'),[]);
    // The main-groups preset is a heuristic: with no 0x20000 record it falls
    // back to every group instead of blanking the model.
    await evaluate('document.querySelector("#mesh-group-actions button:nth-child(2)").click()');
    assert.match(await evaluate('document.querySelector("#mesh-group-set-status").textContent'),/No 0x20000 groups/);
    if(graphics.supported)assert.deepEqual(await evaluate('window.hiddenSources'),[]);
    // Tag search only filters the inspector; Show/Hide filtered are explicit.
    await evaluate('document.querySelector("#mesh-group-search").value="Tagged";document.querySelector("#mesh-group-search").dispatchEvent(new Event("input"))');
    assert.equal(await evaluate('document.querySelectorAll("#mesh-group-content .mesh-group").length'),1,"the search filters rows");
    if(graphics.supported)assert.deepEqual(await evaluate('window.hiddenSources'),[],"the search changes no visibility");
    await evaluate('document.querySelector("#mesh-group-hide-filtered").click()');
    if(graphics.supported)assert.deepEqual(await evaluate('window.hiddenSources'),[0],"hide filtered hides the match");
    await evaluate('document.querySelector("#mesh-group-show-filtered").click()');
    if(graphics.supported)assert.deepEqual(await evaluate('window.hiddenSources'),[],"show filtered restores it");
    await evaluate('document.querySelector("#mesh-group-search").value="";document.querySelector("#mesh-group-search").dispatchEvent(new Event("input"))');
    // The list parent follows its rows (the mixed state is unit-tested).
    await evaluate('document.querySelector("#mesh-group-content .mesh-group-row input").click()');
    assert.equal(await evaluate('document.querySelector("#mesh-group-list1").checked'),false,"the list parent follows its rows");
    // Save the current mask, reset, restore it.
    await evaluate('document.querySelector("#mesh-group-set-name").value="Only tagged";document.querySelector("#mesh-group-set-save").click()');
    await waitFor(()=>evaluate('document.querySelector("#mesh-group-set-rows").textContent.includes("Only tagged")'),"saved set listed");
    await evaluate('document.querySelector("#mesh-group-actions button").click()');
    if(graphics.supported)assert.deepEqual(await evaluate('window.hiddenSources'),[]);
    await evaluate('document.querySelector("#mesh-group-set-rows .mesh-group-set button").click()');
    if(graphics.supported)await waitFor(()=>evaluate('window.hiddenSources.length===1&&window.hiddenSources[0]===0'),"saved mask restored");
    // A record saved for another geometry revision is listed but refused.
    await evaluate(`(async()=>{
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("eigetsu-mesh-groups-v1");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      const tx=db.transaction("sets","readwrite"),store=tx.objectStore("sets");
      const all=await new Promise((resolve,reject)=>{const r=store.getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      const record=all.find(x=>x.name==="Only tagged");
      if(!record)throw Error("saved record missing");
      await new Promise((resolve,reject)=>{const r=store.put({...record,id:record.id+" stale",name:"Stale",geometryFingerprint:"fnv1a128:stale"});r.onsuccess=resolve;r.onerror=()=>reject(r.error);});
      return true;
    })()`);
    await evaluate('window.restoreHidden();delete window.restoreHidden');
  }
  await send("Emulation.clearDeviceMetricsOverride");
  await evaluate('document.querySelector("#surface").value="";document.querySelector("#surface").dispatchEvent(new Event("change"))');
  assert.deepEqual(await warning(),{hidden:true,text:""});
  await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("mixed-uv.g1m")).click()');
  await chooseTexture();
  assert.equal((await warning()).hidden,true,"The manually selected diffuse stage targets a UV-enabled material");
  await evaluate('document.querySelector("#surface-entry").value="2";document.querySelector("#surface-entry").dispatchEvent(new Event("change"))');
  assert.match((await warning()).text,/Submesh 1 lacks texture coordinates/);
  await evaluate('document.querySelector("#surface-entry").value="0";document.querySelector("#surface-entry").dispatchEvent(new Event("change"))');
  assert.equal((await warning()).hidden,true,"A valid target clears the prior warning");
  await evaluate('document.querySelector("#auto-assign").click();document.querySelector("#stage-list button").click()');
  assert.match((await warning()).text,/Submesh 1 lacks texture coordinates/,"Auto-assigned exports retain their warning when previewing a different stage");
  await evaluate('document.querySelector("#surface").value="";document.querySelector("#surface").dispatchEvent(new Event("change"))');
  assert.deepEqual(await warning(),{hidden:true,text:""});
  if(graphics.supported){
    // Track the actual viewport so the controls are checked against rendered pose state.
    await evaluate(`(async()=>{
      const {ModelViewport}=await import("./renderer.js"),original=ModelViewport.prototype.setPose;
      ModelViewport.prototype.setPose=function(pose){window.testView=this;return original.call(this,pose);};
      window.restorePose=()=>{ModelViewport.prototype.setPose=original;};
    })()`);
    const rig=g1m({blend:true,skeleton:2,palettes:[[0,1]]}).toString("base64");
    const clip=motionFixture().toString("base64"),slowClip=motionFixture(30).toString("base64");
    await evaluate(`(()=>{
      const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(rig)}),c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes],"rigged.g1m"));
      const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="rigged.g1m"'),"rigged model");
    await evaluate(`(()=>{
      const transfer=new DataTransfer();
      for(const [name,encoded] of [["first.g2a",${JSON.stringify(clip)}],["second.g2a",${JSON.stringify(slowClip)}]]){
        const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));transfer.items.add(new File([bytes],name));
      }
      const input=document.querySelector("#motion-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#motion-select").value==="1"'),"motion selection");
    assert.equal(await evaluate('window.testView.pose.size'),1);
    assert.equal(await evaluate('window.testView.pose.get(0).translation[0]'),1);
    await evaluate('document.querySelector("#motion-select").value="";document.querySelector("#motion-select").dispatchEvent(new Event("change"))');
    assert.equal(await evaluate('window.testView.pose.size'),0);
    assert.equal(await evaluate('document.querySelector("#motion-play").disabled'),true);
    await evaluate('document.querySelector("#motion-select").value="0";document.querySelector("#motion-select").dispatchEvent(new Event("change"));document.querySelector("#motion-time").value="10";document.querySelector("#motion-time").dispatchEvent(new Event("input"));document.querySelector("#motion-loop").checked=false');
    assert.equal(await evaluate('window.testView.pose.get(0).translation[0]'),2);
    await evaluate(`(()=>{
      const select=document.querySelector("#motion-blend-select"),weight=document.querySelector("#motion-blend");
      select.value="1";select.dispatchEvent(new Event("change"));
      weight.value="100";weight.dispatchEvent(new Event("input"));
    })()`);
    assert.equal(await evaluate('window.testView.pose.get(0).translation[0]'),1.5,
      "The 30 fps target samples halfway through at the 60 fps primary endpoint");
    assert.equal(await evaluate('document.querySelector("#motion-blend-label").textContent'),"Blend 100%");
    await evaluate('document.querySelector("#motion-select").value="";document.querySelector("#motion-select").dispatchEvent(new Event("change"))');
    assert.deepEqual(await evaluate(`({target:document.querySelector("#motion-blend-select").value,
      weight:document.querySelector("#motion-blend").value,disabled:document.querySelector("#motion-blend").disabled})`),
      {target:"",weight:"0",disabled:true});
    await evaluate(`(()=>{
      const primary=document.querySelector("#motion-select"),target=document.querySelector("#motion-blend-select"),weight=document.querySelector("#motion-blend");
      primary.value="0";primary.dispatchEvent(new Event("change"));
      target.value="1";target.dispatchEvent(new Event("change"));weight.value="65";weight.dispatchEvent(new Event("input"));
      target.value="";target.dispatchEvent(new Event("change"));
    })()`);
    assert.equal(await evaluate('document.querySelector("#motion-blend").value'),"0");
    await evaluate(`(()=>{
      const target=document.querySelector("#motion-blend-select"),weight=document.querySelector("#motion-blend");
      target.value="1";target.dispatchEvent(new Event("change"));weight.value="65";weight.dispatchEvent(new Event("input"));
      const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(clip)}),c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes],"third.g2a"));
      const input=document.querySelector("#motion-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#motion-select").value==="2"'),"new motion selection");
    assert.deepEqual(await evaluate(`({target:document.querySelector("#motion-blend-select").value,
      weight:document.querySelector("#motion-blend").value,disabled:document.querySelector("#motion-blend").disabled})`),
      {target:"",weight:"0",disabled:true});
    await evaluate('document.querySelector("#motion-select").value="0";document.querySelector("#motion-select").dispatchEvent(new Event("change"));document.querySelector("#motion-time").value="10";document.querySelector("#motion-time").dispatchEvent(new Event("input"))');
    assert.equal(await evaluate('(()=>{document.querySelector("#motion-play").click();return document.querySelector("#motion-time").value;})()'),"0");
    await waitFor(()=>evaluate('document.querySelector("#motion-play").textContent==="Play"'),"motion reaches its end");
    assert.equal(await evaluate('(()=>{document.querySelector("#motion-play").click();return document.querySelector("#motion-time").value;})()'),"0");
    await evaluate('document.querySelector("#motion-play").click();[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("sample-model.g1m")).click()');
    assert.equal(await evaluate('window.testView.pose.size'),0);
    assert.equal(await evaluate('document.querySelector("#motion-play").disabled'),true);
    await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("rigged.g1m")).click()');
    assert.equal(await evaluate('window.testView.pose.size'),1);
    // A camera clip drives the viewport camera while its toggle is on and
    // restores the orbit when toggled off or deselected.
    const cameraClip=cameraMotionFixture().toString("base64");
    await evaluate(`(()=>{
      const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(cameraClip)}),c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes],"camera.g1a"));
      const input=document.querySelector("#motion-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#motion-select").value==="3"'),"camera motion selection");
    assert.equal(await evaluate('document.querySelector("#motion-camera").disabled'),false);
    assert.equal(await evaluate('document.querySelector("#motion-camera").checked'),true);
    assert.deepEqual(await evaluate('window.testView.cameraOverride.eye'),[10,20,30]);
    assert.deepEqual(await evaluate('window.testView.cameraOverride.at'),[40,50,60]);
    assert.ok(Math.abs(await evaluate('window.testView.cameraOverride.fov')-Math.PI/4)<1e-6);
    await evaluate('document.querySelector("#motion-camera").click()');
    assert.equal(await evaluate('window.testView.cameraOverride'),null);
    await evaluate('document.querySelector("#motion-camera").click()');
    assert.deepEqual(await evaluate('window.testView.cameraOverride.eye'),[10,20,30]);
    await evaluate('document.querySelector("#motion-select").value="";document.querySelector("#motion-select").dispatchEvent(new Event("change"))');
    assert.equal(await evaluate('window.testView.cameraOverride'),null);
    // A non-model selection keeps its own preview beneath the camera grid.
    await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("Wave pattern")).click()');
    await evaluate('document.querySelector("#motion-select").value="3";document.querySelector("#motion-select").dispatchEvent(new Event("change"))');
    assert.equal(await evaluate('document.querySelector("#camera-preview").hidden'),false);
    assert.equal(await evaluate('document.querySelector("#camera-preview-canvas").getClientRects().length>0'),true);
    assert.equal(await evaluate('document.querySelector("#motion-play").disabled'),false);
    await evaluate('document.querySelector("#motion-play").click();document.querySelector("#motion-play").click()');
    assert.equal(await evaluate('document.querySelector("#camera-preview").hidden'),true);
    assert.equal(await evaluate('document.querySelector("#texture-wrap").hidden'),false);
    await evaluate('document.querySelector("#motion-time").value="10";document.querySelector("#motion-time").dispatchEvent(new Event("input"))');
    assert.equal(await evaluate('document.querySelector("#camera-preview").hidden'),false);
    await evaluate('document.querySelector("#motion-camera").click()');
    assert.equal(await evaluate('document.querySelector("#camera-preview").hidden'),true);
    await evaluate('document.querySelector("#motion-clear").click();window.restorePose();delete window.restorePose;delete window.testView');
    assert.equal(await evaluate('document.querySelector("#motion-select").value'),"");
  }
  if(graphics.supported)await evaluate('window.restoreSurface();delete window.restoreSurface;delete window.testSurface');

  // G1CO collision preview: listing, standalone view and overlay ownership.
  {
    const drop=async(name,bytes)=>{
      await evaluate(`(()=>{
        const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(bytes.toString("base64"))}),c=>c.charCodeAt(0));
        transfer.items.add(new File([bytes],${JSON.stringify(name)}));
        const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
      })()`);
      await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==='+JSON.stringify(name)),"G1CO preview "+name);
    };
    await drop("sample-collision.g1co",g1coFixture("hull"));
    const listing=await evaluate(`({
      summary:document.querySelector("#g1co-summary").textContent,
      panel:!document.querySelector("#g1co-panel").hidden,
      rows:[...document.querySelectorAll("#g1co-rows tr")].map(row=>row.textContent),
      controls:!document.querySelector("#collision-controls").hidden,
      checked:document.querySelector("#collision-overlay").checked,
      canvas:!document.querySelector("#model-canvas").hidden
    })`);
    assert.match(listing.summary,/HLP_3/);
    assert.equal(listing.panel,true);
    assert.ok(listing.rows.some(row=>row.includes("Triangle hull")));
    assert.equal(listing.controls,true);
    // Technical overlays are off by default; the collision view is one toggle away.
    assert.equal(listing.checked,false);
    assert.equal(listing.canvas,true,"a hull gets a standalone 3D view");
    // The selected G1CO owns the overlay, so a model selected afterwards keeps it.
    await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("sample-model.g1m")).click()');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample-model.g1m"'),"model after collision");
    assert.equal(await evaluate('!document.querySelector("#collision-controls").hidden'),true,"overlay follows the model");
    // Any other selection releases the overlay.
    await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("sample-textures.g1t")).click()');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample-textures.g1t"'),"texture after collision");
    assert.equal(await evaluate('document.querySelector("#collision-controls").hidden'),true,"non-model selection clears the overlay");
    // OBBs also get a standalone view; HVB_2 stays a listing.
    await drop("sample-box.g1co",g1coFixture("box"));
    assert.match(await evaluate('document.querySelector("#g1co-summary").textContent'),/Primitive/);
    assert.ok((await evaluate('[...document.querySelectorAll("#g1co-rows tr")].map(row=>row.textContent)')).some(row=>row.includes("Oriented box")));
    assert.equal(await evaluate('!document.querySelector("#model-canvas").hidden'),true,"a box gets a standalone 3D view");
    await drop("sample-tree.g1co",g1coFixture("hvb"));
    assert.match(await evaluate('document.querySelector("#g1co-summary").textContent'),/HVB_2/);
    assert.equal(await evaluate('document.querySelector("#model-canvas").hidden'),true,"HVB_2 has no 3D view");
    assert.match(await evaluate('document.querySelector("#g1co-view-note").textContent'),/Unknown/);
    await evaluate('document.querySelector("#collision-overlay").click()');
    assert.equal(await evaluate('document.querySelector("#collision-overlay").checked'),true);
  }
  // Loose folder entries must reach the same preview paths as individual files.
  // Large tables keep a fixed number of DOM rows while paging.
  {
    const grp=Buffer.alloc(205*32);
    for(let i=0;i<205;i++)grp.writeUInt32LE(i,i*32);
    const swg=Buffer.alloc(20+205*72);swg.write("SWGQ");swg.writeUInt32LE(20,4);
    swg.writeUInt16LE(205,8);swg.write("def013",12);
    const g1em=Buffer.alloc(80);g1em.write("ME1G1000");g1em.writeUInt32LE(17,8);
    g1em.writeUInt16LE(1,12);g1em.writeUInt16LE(3,14);
    const rigbin=Buffer.alloc(32);rigbin.write("BGIR");rigbin.writeUInt32LE(2,4);
    rigbin.writeUInt32LE(32,8);rigbin.writeUInt32LE(7,12);rigbin.writeFloatLE(0.5,16);
    const kids=Buffer.alloc(48);kids.write("_RGK0000");kids.writeUInt32LE(32,8);
    kids.writeUInt32LE(10,12);kids.writeUInt32LE(1,16);kids.writeUInt32LE(0x71d601ff,20);
    kids.writeUInt32LE(0,24);kids.writeUInt32LE(48,28);kids.write("INGK0000",32);
    kids.writeUInt32LE(16,40);kids.writeUInt32LE(0x102e0433,44);
    const ktf2=Buffer.alloc(56);ktf2.write("2FTK0000");ktf2.writeUInt32LE(10,8);
    ktf2.writeUInt32LE(56,12);ktf2.writeUInt32LE(32,28);ktf2.write("_MHK0100",32);
    ktf2.writeUInt32LE(10,40);ktf2.writeUInt32LE(24,44);ktf2.writeUInt16LE(16,48);
    ktf2.writeUInt16LE(16,50);ktf2.writeFloatLE(500,52);
    const sid=Buffer.alloc(12+205*8);sid.writeUInt32LE(2,4);sid.writeUInt32LE(205,8);
    for(let i=0;i<205;i++){sid.writeUInt32LE(i,12+i*8);sid.writeUInt32LE(i+1000,16+i*8);}
    // Synthetic KSCL node table with a root and 204 children.
    const count=205, names=Array.from({length:count},(_,i)=>Buffer.from("node"+i));
    const nameBytes=names.reduce((n,b)=>n+4+b.length,0);
    const nameBlock=8+4*(count-1)+nameBytes+8;
    const sectionA=Buffer.alloc(count*22*4),sectionB=Buffer.alloc(nameBlock+4);
    for(let i=0;i<count;i++){
      const at=i*22*4;sectionA.writeUInt32LE(1,at);
      sectionA.writeUInt32LE((i===0?count-1:0)<<16,at+12*4);
      sectionA.writeUInt32LE(((i+1)<<16)|(i+1),at+21*4);
    }
    sectionB.writeUInt32LE(count,0);sectionB.writeUInt32LE(nameBlock,4);
    let offset=12+4*(count-1),cumulative=0;
    names.forEach((b,i)=>{
      if(i>0)sectionB.writeUInt32LE(cumulative,12+(i-1)*4);
      sectionB.writeUInt32LE(b.length,offset);b.copy(sectionB,offset+4);
      offset+=4+b.length;cumulative+=4+b.length;
    });
    sectionB.writeUInt32LE(5,offset);
    const kscl=Buffer.alloc(0x50+0x1c+sectionA.length+sectionB.length);
    kscl.write("LCSK1600");kscl.writeUInt32LE(kscl.length,8);kscl.writeUInt32LE(1,12);
    kscl.writeUInt32LE(count,0x14);kscl.writeUInt32LE(0x1c+sectionA.length+sectionB.length,0x50);
    kscl.writeUInt32LE(sectionA.length,0x54);kscl.writeUInt32LE(sectionB.length,0x58);
    kscl.writeUInt16LE(8,0x5c);kscl.writeUInt16LE(count,0x5e);kscl.writeUInt32LE(0x1c,0x60);
    sectionA.copy(kscl,0x6c);sectionB.copy(kscl,0x6c+sectionA.length);
    const efpl=Buffer.alloc(64,0xff);
    const pairs=Buffer.alloc(8);pairs.writeUInt32LE(0x00010001,0);pairs.writeUInt32LE(0x00020001,4);
    const files=[["pairs.6dbd6ea6",pairs],["payload.efpl",efpl],["layout.kscl",kscl],["groups.GRP",grp],["params.SWG",swg],["effects.G1EM",g1em],["binds.133d2c3b",sid],
      ["rigs.RIGBIN",rigbin],["objects.kidsrender",kids],["container.5b2970fc",ktf2]];
    await evaluate(`(()=>{
      const transfer=new DataTransfer();
      for(const [name,base64] of ${JSON.stringify(files.map(([name,bytes])=>[name,bytes.toString("base64")]))}){
        const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));transfer.items.add(new File([bytes],name));
      }
      const input=document.querySelector("#folder-input");input.files=transfer.files;
      input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Found 10 loose")'),"new loose folder formats");
    const open=async(name,wrap)=>{
      await evaluate(`[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes(${JSON.stringify(name)})).click()`);
      await waitFor(()=>evaluate('!document.querySelector("#folder-selection-open").disabled'),"selected Folder asset");
      await evaluate('document.querySelector("#folder-selection-open").click()');
      await waitFor(()=>evaluate(`document.querySelector("#asset-title").textContent===${JSON.stringify(name)}`),name);
      assert.equal(await evaluate(`document.querySelector("#${wrap}-wrap").hidden`),false);
      for(const other of ["grp","swg","g1em","rigbin","kidsdb","ktf2","sid","kscl","efpl","oneoff"].filter(x=>x!==wrap))
        assert.equal(await evaluate(`document.querySelector("#${other}-wrap").hidden`),true);
    };
    await open("groups.GRP","grp");
    assert.equal(await evaluate('document.querySelectorAll("#grp-rows tr").length'),101);
    await evaluate('[...document.querySelectorAll("#grp-rows button")].find(x=>x.textContent==="Next").click()');
    assert.match(await evaluate('document.querySelector("#grp-rows tr").textContent'),/^100/);
    await evaluate('[...document.querySelectorAll("#grp-rows button")].find(x=>x.textContent==="Next").click()');
    assert.equal(await evaluate('document.querySelectorAll("#grp-rows tr").length'),6);
    await evaluate('document.querySelector("#folder-tab").click()');
    await open("params.SWG","swg");
    await evaluate('[...document.querySelectorAll("#swg-rows button")].find(x=>x.textContent==="Next").click()');
    assert.match(await evaluate('document.querySelector("#swg-rows tr").textContent'),/^100/);
    await evaluate('document.querySelector("#folder-tab").click()');
    await open("effects.G1EM","g1em");
    assert.match(await evaluate('document.querySelector("#g1em-summary").textContent'),/17 entries/);
    await evaluate('document.querySelector("#folder-tab").click()');
    await open("rigs.RIGBIN","rigbin");
    assert.match(await evaluate('document.querySelector("#rigbin-summary").textContent'),/1 record/);
    await evaluate('document.querySelector("#folder-tab").click()');
    await open("objects.kidsrender","kidsdb");
    assert.match(await evaluate('document.querySelector("#kidsdb-summary").textContent'),/1 INGK record/);
    await evaluate('document.querySelector("#folder-tab").click()');
    await open("container.5b2970fc","ktf2");
    assert.match(await evaluate('document.querySelector("#ktf2-summary").textContent'),/Strongly supported/);
    await evaluate('document.querySelector("#folder-tab").click()');
    await open("payload.efpl","efpl");
    assert.match(await evaluate('document.querySelector("#efpl-summary").textContent'),/filler/i);
    assert.ok((await evaluate('document.querySelector("#efpl-hex").textContent')).length>0);
    await evaluate('document.querySelector("#folder-tab").click()');
    await open("pairs.6dbd6ea6","oneoff");
    assert.match(await evaluate('document.querySelector("#oneoff-summary").textContent'),/2 words/);
    assert.equal(await evaluate('document.querySelectorAll("#oneoff-rows tr").length'),2);
    await evaluate('document.querySelector("#folder-tab").click()');
    await open("layout.kscl","kscl");
    assert.match(await evaluate('document.querySelector("#kscl-summary").textContent'),/205 nodes/);
    assert.equal(await evaluate('document.querySelectorAll("#kscl-rows tr").length'),101);
    await evaluate('[...document.querySelectorAll("#kscl-rows button")].find(x=>x.textContent==="Next").click()');
    assert.match(await evaluate('document.querySelector("#kscl-rows tr").textContent'),/^101/);
    await evaluate('document.querySelector("#folder-tab").click()');
    await open("binds.133d2c3b","sid");
    assert.match(await evaluate('document.querySelector("#sid-summary").textContent'),/205 records/);
    assert.equal(await evaluate('document.querySelectorAll("#sid-rows tr").length'),101);
    await evaluate('[...document.querySelectorAll("#sid-rows button")].find(x=>x.textContent==="Next").click()');
    assert.match(await evaluate('document.querySelector("#sid-rows tr").textContent'),/^100/);
  }
  // Exercise sound-bank selection, paging and playback lifecycle with a
  // synthetic decoder. The parser tests independently check Ogg bytes and CRCs.
  {
    const slots=Buffer.alloc(28);slots.write("GSTK");slots.writeUInt16LE(1,8);
    assert.deepEqual(await evaluate(`({
      siblings:["g1e-wrap","texinfo-wrap","mtl-wrap","g1co-wrap","ktsr-wrap","kts-wrap","view-error","view-hint"]
        .every(id=>document.getElementById(id)?.parentElement===document.getElementById("viewport")),
      overlays:document.querySelectorAll("#drop-overlay").length
    })`),{siblings:true,overlays:1});
    slots.writeUInt16LE(1,20);
    const uploadSlots=async()=>{
      await evaluate(`(()=>{
        const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(slots.toString("base64"))}),c=>c.charCodeAt(0));
        transfer.items.add(new File([bytes],"sample.kts"));
        const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
      })()`);
      await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample.kts"'),"KTS preview");
      assert.equal(await evaluate('document.querySelector("#kts-wrap").getClientRects().length>0'),true);
      assert.equal(await evaluate('document.querySelector("#ktsr-wrap").hidden'),true);
      assert.match(await evaluate('document.querySelector("#asset-subtitle").textContent'),/Texture slot/);
    };
    await uploadSlots();
    const ktid=Buffer.alloc(8);ktid.writeUInt32LE(0x12345678,4);
    await evaluate(`(()=>{
      const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(ktid.toString("base64"))}),c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes],"sample.ktid"));
      const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample.ktid"'),"KTID preview");
    await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("sample.kts")).click()');
    await waitFor(()=>evaluate('document.querySelector("#kts-rows").textContent.includes("12345678")'),"positional KTID join");
    assert.match(await evaluate('document.querySelector("#kts-join").textContent'),/positional, not a verified mapping/);
    // A later page must retain the positional KTID offset and switching
    // assets must reset the page.
    const manySlots=Buffer.alloc(16+105*12);manySlots.write("GSTK");manySlots.writeUInt16LE(105,8);
    const manyIds=Buffer.alloc(105*8);
    for(let i=0;i<105;i++){manySlots.writeUInt32LE(i,16+i*12);manyIds.writeUInt32LE(0x12340000+i,i*8+4);}
    for(const [name,data] of [["many.ktid",manyIds],["many.kts",manySlots]]){
      await evaluate(`(()=>{
        const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(data.toString("base64"))}),c=>c.charCodeAt(0));
        transfer.items.add(new File([bytes],${JSON.stringify(name)}));
        const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
      })()`);
      await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==='+JSON.stringify(name)),name);
    }
    await evaluate('[...document.querySelectorAll("#kts-rows button")].find(x=>x.textContent==="Next").click()');
    assert.match(await evaluate('document.querySelector("#kts-rows tr").textContent'),/12340064/i);
    await evaluate('[...document.querySelectorAll("#kts-rows button")].find(x=>x.textContent==="Previous").click()');
    assert.match(await evaluate('document.querySelector("#kts-rows tr").textContent'),/12340000/i);
    await evaluate('[...document.querySelectorAll("#kts-rows button")].find(x=>x.textContent==="Next").click();[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("sample.kts")).click()');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample.kts"'),"switch KTS");
    await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("many.kts")).click()');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="many.kts"'),"return to KTS");
    assert.match(await evaluate('document.querySelector("#kts-rows tr").textContent'),/12340000/i);
    const bytes=ktsrFixture(105).toString("base64");
    await evaluate(`(()=>{
      const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(bytes)}),c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes],"sample.ktsr"));
      const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample.ktsr"'),"KTSR preview");
    assert.equal(await evaluate('document.querySelector("#kts-wrap").hidden'),true);
    await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("sample.kts")&&!x.textContent.includes("sample.ktsr")).click()');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample.kts"'),"KTS after KTSR");
    assert.equal(await evaluate('document.querySelector("#ktsr-wrap").hidden'),true);
    assert.equal(await evaluate('document.querySelector("#kts-wrap").getClientRects().length>0'),true);
    await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("sample.ktsr")).click()');
    assert.equal(await evaluate('!document.querySelector("#ktsr-wrap").hidden'),true);
    assert.equal(await evaluate('document.querySelectorAll("#ktsr-rows tr").length'),101);
    await evaluate('document.querySelector("#ktsr-entry").value="104";document.querySelector("#ktsr-entry").dispatchEvent(new Event("change"))');
    assert.match(await evaluate('document.querySelector("#ktsr-rows tr").textContent'),/^100/);
    await evaluate(`(()=>{
      window.originalAudioContext=window.AudioContext;window.audioStarts=0;window.audioStops=0;
      window.AudioContext=class {
        state="running";destination={};
        decodeAudioData(bytes){window.decodedMagic=String.fromCharCode(...new Uint8Array(bytes,0,4));
          return new Promise(resolve=>{window.finishDecode=()=>resolve({duration:1,numberOfChannels:1});});}
        createBufferSource(){const source={connect(){},start(){window.audioStarts++;},
          stop(){window.audioStops++;}};window.lastAudioSource=source;return source;}
      };
      document.querySelector("#ktsr-play").click();
    })()`);
    assert.equal(await evaluate('window.decodedMagic'),"OggS");
    await evaluate('document.querySelector("#ktsr-entry").value="1";document.querySelector("#ktsr-entry").dispatchEvent(new Event("change"));window.finishDecode()');
    assert.equal(await evaluate('window.audioStarts'),0,"a superseded decode must not start");
    await evaluate('document.querySelector("#ktsr-play").click();window.finishDecode()');
    await waitFor(()=>evaluate('window.audioStarts===1'),"KTSR playback");
    await evaluate('window.lastAudioSource.onended()');
    assert.match(await evaluate('document.querySelector("#ktsr-play-status").textContent'),/Finished entry 1/);
    await evaluate(`(()=>{
      const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
      URL.createObjectURL=blob=>{window.savedOgg=blob;return create.call(URL,blob);};
      HTMLAnchorElement.prototype.click=function(){window.savedName=this.download;};
      document.querySelector("#ktsr-save").click();
      URL.createObjectURL=create;HTMLAnchorElement.prototype.click=click;
    })()`);
    assert.equal(await evaluate('window.savedName'),"sample_1.ogg");
    assert.equal(await evaluate('window.savedOgg.slice(0,4).text()'),"OggS");
    await evaluate('document.querySelector("#ktsr-play").click();window.finishDecode()');
    await waitFor(()=>evaluate('window.audioStarts===2'),"second KTSR playback");
    await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("sample-textures.g1t")).click()');
    assert.equal(await evaluate('window.audioStops'),1,"changing assets stops playback");
    await evaluate('window.AudioContext=window.originalAudioContext;delete window.originalAudioContext;delete window.finishDecode;delete window.lastAudioSource');
  }
  await evaluate('document.querySelector("#clear").click();document.querySelector("#folder-tab").click()');

  // Selecting a model on a narrow screen lands at the preview, with a route back.
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await evaluate('document.querySelector("#files-tab").click()');
  const phonePanel=()=>evaluate(`({panel:document.querySelector(".workspace").dataset.mobilePanel,
    library:document.querySelector(".library").getBoundingClientRect().height,
    canvas:document.querySelector("#model-canvas").getBoundingClientRect().height,
    inspector:document.querySelector("#preview-inspector").getBoundingClientRect().height})`);
  let phone=await phonePanel();
  assert.equal(phone.panel,"preview");assert.equal(phone.library,0);
  assert.ok(phone.canvas>=300,"Preview should have a usable height");assert.equal(phone.inspector,0);
  await evaluate('document.querySelector("#mobile-inspector-toggle").click()');
  assert.equal(await evaluate('document.querySelector("#mobile-inspector-toggle").getAttribute("aria-expanded")'),"true");
  assert.ok((await phonePanel()).inspector>0,"Inspector opens on request");
  await evaluate('document.querySelector("#mobile-inspector-toggle").click();document.querySelector("#preview-back").click()');
  phone=await phonePanel();assert.equal(phone.panel,"library");assert.ok(phone.library>0);assert.equal(phone.canvas,0);
  const phoneRows=await evaluate(`(()=>{const list=document.querySelector("#library-list"),rows=[...list.querySelectorAll(".asset-row")];
    return {width:list.clientWidth,scroll:list.scrollWidth,rects:rows.map(r=>{const b=r.getBoundingClientRect();return {x:b.left,y:b.top,w:b.width}}),
      labels:rows.map(r=>r.querySelector(".asset-kind").textContent)};})()`);
  assert.equal(phoneRows.scroll,phoneRows.width,"Session rows must not scroll horizontally");
  assert.equal(phoneRows.rects.length,2);
  assert.ok(phoneRows.rects[0].y<phoneRows.rects[1].y,"Session rows stack on a phone");
  assert.ok(phoneRows.rects.every(r=>r.x===phoneRows.rects[0].x&&r.w>=300),"Session rows use the phone width, so names are not squeezed");
  assert.deepEqual(phoneRows.labels,["Synthetic · G1 model","Synthetic · G1 texture"]);
  await evaluate(`(()=>{const input=document.querySelector("#file-input"),files=new DataTransfer();
    files.items.add(new File(["invalid"],"unsupported.txt"));input.files=files.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await waitFor(()=>evaluate('document.querySelector("#notice").textContent.includes("unsupported file type")'),"invalid file notice");
  assert.ok(await evaluate('document.querySelector("#notice").getBoundingClientRect().height>0'),"Errors remain visible from the library");
  await evaluate('document.querySelector("#folder-tab").click()');
  assert.equal(await evaluate('document.querySelector("#notice").hidden'),true,"Changing tabs clears stale errors");
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#library-list")).flexDirection'),"column","Folder results use a vertical phone list");
  await evaluate('(()=>{const s=document.querySelector("#preview-shortcut"); if(!s.hidden) s.click(); document.querySelector("#files-tab").click(); document.querySelector("#preview-back").click();})()');
  await evaluate('document.querySelector(".asset-row").click()');
  await evaluate(`(()=>{const input=document.querySelector("#file-input"),files=new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob(`+JSON.stringify(model)+`),c=>c.charCodeAt(0))],"mixed.g1m"));
    files.items.add(new File(["invalid"],"mixed.txt"));input.files=files.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await waitFor(()=>evaluate('document.querySelector("#preview-notice").textContent.includes("unsupported file type")'),"partial import notice");
  assert.ok(await evaluate(`(()=>{const r=document.querySelector("#preview-notice").getBoundingClientRect();
    return r.height>0&&r.top>=0&&r.top<innerHeight;})()`),"Partial import feedback stays in view");
  const mobilePreview=await evaluate(`({focus:document.activeElement.id,
    titleTop:document.querySelector("#asset-title").getBoundingClientRect().top,
    shortcut:getComputedStyle(document.querySelector("#preview-shortcut")).display,
    back:getComputedStyle(document.querySelector("#preview-back")).display,
    grid:document.querySelector("#grid-button").textContent.trim(),
    reset:document.querySelector("#fit").textContent.trim()})`);
  assert.equal(mobilePreview.focus,"asset-title");
  // The topbar is fixed in the workspace shell (and wraps at phone width), so
  // the heading parks below it but is still on screen.
  assert.ok(mobilePreview.titleTop>=0&&mobilePreview.titleTop<300,"Preview heading should be in view below the topbar: "+mobilePreview.titleTop);
  // The header Preview control stays available on mobile, including session mode.
  assert.notEqual(mobilePreview.shortcut,"none");
  assert.equal(await evaluate('document.querySelector("#preview-shortcut").disabled'),false);
  // Inside the flex preview panel the back button is a flex item (blockified).
  assert.notEqual(mobilePreview.back,"none");
  assert.equal(mobilePreview.grid,"Grid");assert.equal(mobilePreview.reset,"Reset view");
  assert.equal(await evaluate('document.querySelector("#cull-button").getAttribute("aria-pressed")'),"false");
  await evaluate('document.querySelector("#cull-button").click()');
  assert.equal(await evaluate('document.querySelector("#cull-button").getAttribute("aria-pressed")'),"true");
  if(graphics.supported)assert.equal(await evaluate(`(async()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const gl=document.querySelector("#model-canvas").getContext("webgl2");return gl.isEnabled(gl.CULL_FACE);
  })()`),true);
  await evaluate('document.querySelector("#cull-button").click()');
  assert.equal(await evaluate('document.querySelector("#cull-button").getAttribute("aria-pressed")'),"false");
  await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:2});
  await waitFor(()=>evaluate('matchMedia("(pointer: coarse), (hover: none)").matches'),"touch hints");
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".compact-hint")).display'),"flex");
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".touch-hint")).display'),"none");
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".desktop-hint")).display'),"none");
  if(graphics.supported){
    await evaluate(`(async()=>{
      const {ModelViewport}=await import("./renderer.js"),original=ModelViewport.prototype.request;
      ModelViewport.prototype.request=function(...args){window.testViewport=this;return original.apply(this,args)};
      window.restoreViewport=()=>{ModelViewport.prototype.request=original;};
      document.querySelector("#fit").click();
    })()`);
    const point=await evaluate('(()=>{const r=document.querySelector("#model-canvas").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()');
    const before=await evaluate('window.testViewport.distance');
    const points=(spread)=>[{id:1,x:point.x-30,y:point.y},{id:2,x:point.x+spread,y:point.y}];
    await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:points(30)});
    await send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:points(55)});
    await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    assert.ok(await evaluate('window.testViewport.distance')<before,"Pinching should zoom in");
    await evaluate('document.querySelector("#fit").click();window.restoreViewport();delete window.restoreViewport;delete window.testViewport');
  }
  await send("Emulation.setTouchEmulationEnabled",{enabled:false});
  await evaluate('document.querySelector("#preview-back").click()');
  assert.equal(await evaluate('document.activeElement.id'),"files-tab");
  // Return to preview via the selected row (visible control; preview-shortcut is browse-only).
  await evaluate(`(() => {
    const row = document.querySelector('#library-list .asset-row[aria-current="true"]') || document.querySelector('#library-list .asset-row');
    row.click();
  })()`);
  await waitFor(()=>evaluate('document.activeElement.id==="asset-title"'),"preview focused from row");
  await evaluate('document.querySelector("#folder-tab").click()');
  // Opening an already-loaded folder asset should return to the preview too.
  await evaluate('(()=>{const transfer=new DataTransfer();transfer.items.add(new File([Uint8Array.from(atob('+JSON.stringify(model)+'),c=>c.charCodeAt(0))],"folder-model.g1m"));const input=document.querySelector("#folder-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));return true;})()');
  await waitFor(()=>evaluate('document.querySelector(".asset-row")?.textContent.includes("folder-model.g1m")'),"folder fixture");
  await evaluate('document.querySelector(".asset-row").click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.activeElement.id==="asset-title" && document.querySelector("#asset-title").textContent==="folder-model.g1m"'),"first folder preview");
  await evaluate('document.querySelector("#folder-tab").click();document.querySelector(".asset-row").click();document.querySelector("#folder-selection-open").click()');
  assert.equal(await evaluate('document.activeElement.id'),"asset-title");
  assert.equal(await evaluate('document.querySelector("#files-tab").getAttribute("aria-pressed")'),"true");
  await evaluate('document.querySelector("#folder-tab").click()');
  // Tablet controls keep their full accessible names and provide a round trip
  // to the inspector without pushing the preview below the library.
  await send("Emulation.setDeviceMetricsOverride",{width:768,height:1024,deviceScaleFactor:1,mobile:false});
  await evaluate('document.querySelector("#files-tab").click()');
  const tablet=await evaluate(`(()=>{const q=s=>document.querySelector(s),r=e=>e.getBoundingClientRect();
    return {page:document.documentElement.scrollWidth,width:document.documentElement.clientWidth,
      privacy:getComputedStyle(q(".statusbar .status-privacy")).display,
      short:getComputedStyle(q("#files-tab .tab-short")).display,
      label:q("#files-tab").getAttribute("aria-label"),jump:r(q("#tablet-inspector-jump")).height,
      canvas:r(q("#model-canvas")).width};})()`);
  assert.equal(tablet.page,tablet.width,"Tablet layout has no horizontal overflow");
  assert.equal(tablet.privacy,"flex");assert.equal(tablet.short,"inline");
  assert.equal(tablet.label,"Session files");assert.ok(tablet.jump>0&&tablet.canvas>400);
  await evaluate('document.querySelector("#tablet-inspector-jump").click()');
  assert.equal(await evaluate('document.activeElement.id'),"preview-inspector");
  await evaluate('document.querySelector("#tablet-inspector-back").click()');
  assert.equal(await evaluate('document.activeElement.id'),"asset-title");
  await evaluate('document.querySelector("#folder-tab").click()');
  for (const width of [320, 375, 800, 1024, 1440]) {
    await send("Emulation.setDeviceMetricsOverride", {width, height:900, deviceScaleFactor:1, mobile:false});
    const layout = await evaluate(`(() => {
      const tabs = document.querySelector(".library-tabs").getBoundingClientRect();
      return {page:document.documentElement.scrollWidth, viewport:document.documentElement.clientWidth,
        tabsFit:[...document.querySelectorAll(".library-tabs button")].every(button => {
          const rect = button.getBoundingClientRect();
          return rect.left >= tabs.left && rect.right <= tabs.right;
        })};
    })()`);
    assert.equal(layout.page, layout.viewport, "Horizontal overflow at " + width);
    assert.equal(layout.tabsFit, true, "Library tabs overflow at " + width);
    const point = await evaluate(`(() => {
      const button = document.querySelector("#catalog-tab");
      button.scrollIntoView({block:"nearest"});
      const rect = button.getBoundingClientRect(), x = (rect.left+rect.right)/2, y = (rect.top+rect.bottom)/2;
      return {x, y, hit:document.elementFromPoint(x,y)?.closest("button")?.id};
    })()`);
    assert.equal(point.hit, "catalog-tab", "Catalog is covered at " + width);
    await send("Input.dispatchMouseEvent", {type:"mousePressed",x:point.x,y:point.y,button:"left",clickCount:1});
    await send("Input.dispatchMouseEvent", {type:"mouseReleased",x:point.x,y:point.y,button:"left",clickCount:1});
    assert.equal(await evaluate('document.querySelector("#catalog-tab").getAttribute("aria-pressed")'),
      "true", "Catalog did not open at " + width);
    await evaluate('document.querySelector("#folder-tab").click()');
  }
  await send("Emulation.clearDeviceMetricsOverride");

  // Standard mode: identified assets and local cinematic remain visible; scene references and DLC candidates are Research-only.
  await evaluate('document.querySelector("#catalog-tab").focus()');
  await key("Enter", "Enter", 13);
  await waitFor(() => evaluate('document.querySelector("#catalog-tab").getAttribute("aria-pressed") === "true"'), "Catalog");
  await evaluate('document.querySelector("#search").focus()');
  // Tab reaches the catalog rows (filter controls may sit between search and the list).
  for (let i = 0; i < 8; i++) { await key("Tab", "Tab", 9); if (await evaluate('document.activeElement.classList?.contains("asset-row")')) break; }
  assert.equal(await evaluate('document.activeElement.querySelector(".asset-name")?.textContent'), "Archer", "First alphabetically sorted identified character must be keyboard accessible");
  const standardRows = await evaluate('[...document.querySelectorAll("#library-list .asset-row")].map(row=>({name:row.querySelector(".asset-name")?.textContent||"",kind:row.querySelector(".asset-kind")?.textContent||"",variant:row.querySelector(".asset-variant")?.textContent||""}))');
  assert.ok(standardRows.some(row=>row.name==="Saber"), "Identified Saber remains in Standard");
  assert.ok(!standardRows.some(row=>/Saber scene reference/.test(row.name)), "Scene reference is Research-only");
  assert.ok(standardRows.some(row=>/A Wish/.test(row.name)), "Local cinematic remains in Standard");
  assert.ok(!standardRows.some(row=>/DLC scene reference|Strongest candidate|Linked LOD candidate|Seated candidate|Kneeling candidate/.test(row.name+" "+row.kind+" "+row.variant)), "Unverified scene and candidate entries are Research-only");

  // Research mode retains the four unverified candidates before the scene reference, after identified assets.
  await evaluate('document.querySelector("#mode-research").click()');
  await waitFor(() => evaluate('document.querySelector("#mode-research").getAttribute("aria-pressed") === "true"'), "research mode");
  await evaluate('document.querySelector("#search").focus()');
  for (let i = 0; i < 8; i++) { await key("Tab", "Tab", 9); if (await evaluate('document.activeElement.classList?.contains("asset-row")')) break; }
  assert.equal(await evaluate('document.activeElement.querySelector(".asset-name")?.textContent'), "Archer");
  const researchRowCount = await evaluate('document.querySelectorAll("#library-list .asset-row").length');
  for (let i = 0; i < researchRowCount; i++) { if (await evaluate('/Strongest candidate/.test(document.activeElement.querySelector(".asset-variant")?.textContent||"")')) break; await key("Tab", "Tab", 9); }
  assert.match(await evaluate('document.activeElement.querySelector(".asset-variant")?.textContent'), /Strongest candidate/);
  assert.equal(await evaluate('document.activeElement.querySelector(".asset-name")?.textContent'), "Saber DLC candidate");
  await key("Tab", "Tab", 9);
  assert.match(await evaluate('document.activeElement.querySelector(".asset-variant")?.textContent'), /Linked LOD candidate/);
  await key("Enter", "Enter", 13);
  const selected = await evaluate('({kind:document.activeElement.querySelector(".asset-variant")?.textContent, current:document.activeElement.getAttribute("aria-current"), detail:document.querySelector("#catalog-subtitle").textContent})');
  assert.match(selected.kind || "", /Linked LOD candidate/);
  assert.equal(selected.current, "true");
  assert.match(selected.detail, /Linked LOD candidate/);
  await key("Tab", "Tab", 9);
  assert.match(await evaluate('document.activeElement.querySelector(".asset-variant")?.textContent'), /Seated candidate/);
  await key("Tab", "Tab", 9);
  assert.match(await evaluate('document.activeElement.querySelector(".asset-variant")?.textContent'), /Kneeling candidate/);
  const researchKinds = await evaluate('[...document.querySelectorAll("#library-list .asset-row .asset-variant")].map(x=>x.textContent)');
  assert.deepEqual(researchKinds.map(t => /DLC scene reference|Strongest|Linked LOD|Seated|Kneeling/.exec(t)?.[0] ?? null).filter(Boolean),
    ["Strongest","Linked LOD","Seated","Kneeling","DLC scene reference"],
    "Research mode keeps the four candidates before the unverified scene reference");
  await evaluate('document.querySelector("#mode-research").click()');
  await waitFor(() => evaluate('document.querySelector("#mode-research").getAttribute("aria-pressed") === "false"'), "standard mode restored");

  // An FData extraction inventory loads directly, with or without archives.
  {
    const inventoryEntry = (over = {}) => ({
      source: "a/0x0001.fdata", offset: 16, file_id: "2d442b8d", type_id: "563bdef1",
      bytes: 160, sha256: "a".repeat(64), output: "payloads/a/0x0001/000000000010_2d442b8d.g1m", ...over
    });
    const inventoryArchive = {source: "a/0x0001.fdata", bytes: 50978, sha256: "b".repeat(64), unchanged: true, extracted: 5, errors: 0};
    const loadInventory = files => evaluate(`(() => {
      const transfer = new DataTransfer();
      for (const [name, lines] of ${JSON.stringify(files)}) transfer.items.add(new File([lines.join("\\n") + "\\n"], name));
      const input = document.querySelector("#catalog-input");
      input.files = transfer.files; input.dispatchEvent(new Event("change"));
    })()`);
    await loadInventory([
      ["entries.jsonl", [JSON.stringify(inventoryEntry()),
        JSON.stringify(inventoryEntry({file_id: "afbec60c", type_id: "afbec60c", bytes: 20, sha256: "c".repeat(64), output: "payloads/a/0x0001/0000000000d0_afbec60c.g1t"}))]],
      ["archives.jsonl", [JSON.stringify(inventoryArchive)]]
    ]);
    await waitFor(() => evaluate('document.querySelector("#catalog-import-status").textContent.includes("2 entries")'), "inventory catalog");
    assert.match(await evaluate('document.querySelector("#catalog-import-status").textContent'),
      /Loaded entries\.jsonl \+ archives\.jsonl: 2 entries · 2 extensions · 1 archives/);
    assert.equal(await evaluate('document.querySelector("#library-count").textContent'), "2");
    assert.match(await evaluate('document.querySelector("#filter-ext").textContent'), /g1m \(1\)/);
    assert.equal(await evaluate('document.querySelector(".asset-row").getAttribute("aria-current")'), "true");
    assert.match(await evaluate('document.querySelector("#asset-info").textContent'),
      new RegExp("Archive SHA-256" + "b".repeat(64)));
    // Selection updates the inspector without removing keyboard focus from the row.
    await evaluate('document.querySelectorAll(".asset-row")[1].focus();document.querySelectorAll(".asset-row")[1].click()');
    assert.equal(await evaluate('document.activeElement === document.querySelectorAll(".asset-row")[1]'), true);
    assert.equal(await evaluate('document.querySelectorAll(".asset-row")[1].getAttribute("aria-current")'), "true");
    await evaluate('document.querySelector("#filter-ext").value="g1m";document.querySelector("#filter-ext").dispatchEvent(new Event("change"))');
    assert.equal(await evaluate('document.querySelector(".asset-row").getAttribute("aria-current")'), "true");
    assert.match(await evaluate('document.querySelector("#asset-info").textContent'), /\.g1m/);
    await evaluate('document.querySelector("#catalog-clear").click()');
    await loadInventory([["entries.jsonl", [JSON.stringify(inventoryEntry())]]]);
    await waitFor(() => evaluate('document.querySelector("#catalog-import-status").textContent.includes("archives.jsonl not loaded")'), "entries-only inventory");
    assert.equal(await evaluate('document.querySelector(".asset-row").getAttribute("aria-current")'), "true");
    assert.match(await evaluate('document.querySelector("#asset-info").textContent'), /Archive SHA-256Unknown/);
    // Clearing while another import is reading must cancel its eventual result.
    await evaluate(`(() => { const original=File.prototype.text;
      File.prototype.text=function(){return new Promise(resolve=>{window.finishCatalogRead=()=>original.call(this).then(resolve);});};
      window.restoreCatalogRead=()=>{File.prototype.text=original;}; })()`);
    await loadInventory([["entries.jsonl", [JSON.stringify(inventoryEntry())]]]);
    await evaluate(`(async()=>{document.querySelector("#catalog-clear").click(); await window.finishCatalogRead(); window.restoreCatalogRead(); await new Promise(resolve=>setTimeout(resolve,0));})()`);
    assert.match(await evaluate('document.querySelector("#catalog-import-status").textContent'), /No catalog loaded/);
  }

  // Exercise real IndexedDB, a metadata-only restore, reconnect and removal.
  await evaluate(`(async () => {
    const m=await import("./folder-store.js");
    const store=m.createFolderStore(),state=await store.state();
    await store.save(m.folderSnapshot("Game",[
      {key:"saved-1",name:"0x12345678.g1m",ext:"g1m",path:"Game/data.fdata",fileId:"12345678"}
    ],false),null,state.revision);
    return true;
  })()`);
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/?restore=1"});
  await waitFor(async()=>{try{return await evaluate('location.search==="?restore=1" && !document.querySelector("#folder-reconnect")?.hidden && /partial index/.test(document.querySelector("#folder-status").textContent)');}catch{return false;}},"saved index restoration");
  assert.match(await evaluate('document.querySelector("#folder-status").textContent'),/partial index/);
  assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),true);
  await evaluate('document.querySelector(".asset-row").click();document.querySelector("#folder-selection-open").click()');
  assert.equal(await evaluate('document.activeElement.id'),"viewer-start-reconnect","focus moves to the visible reconnect action");
  // The saved record has no handle, so the action is re-selection, not reconnection.
  assert.match(await evaluate('document.querySelector("#folder-status").textContent'),/Re-select/);
  await evaluate(`window.showDirectoryPicker=undefined;
    document.querySelector("#folder-input").click=()=>{window.standardPickerUsed=true;};
    document.querySelector("#viewer-start-reconnect").click(); true`);
  assert.equal(await evaluate("window.standardPickerUsed"),true);
  // Simulate a directory picker. Its non-cloneable handle exercises metadata-only storage.
  await evaluate(`window.showDirectoryPicker=async()=>({
    name:"Game",kind:"directory",
    async *entries(){yield ["sample_12345678.g1m",{kind:"file",
      async getFile(){return new File(["fixture"],"sample_12345678.g1m");}}];}
  }); document.querySelector("#folder-reconnect").click(); true`);
  await waitFor(async()=>await evaluate('document.querySelector("#folder-storage-status").textContent.includes("Select the folder again")'),"metadata-only save");
  assert.match(await evaluate('document.querySelector("#folder-status").textContent'),/Found 1 loose/);
  await evaluate('document.querySelector("#type-filter").value="texture";document.querySelector("#type-filter").dispatchEvent(new Event("change"))');
  assert.equal(await evaluate('document.querySelectorAll(".asset-row").length'),0);
  await evaluate('document.querySelector("#type-filter").value="model";document.querySelector("#type-filter").dispatchEvent(new Event("change"))');
  assert.equal(await evaluate('document.querySelectorAll(".asset-row").length'),1);
  await evaluate('document.querySelector("#type-filter").value="all";document.querySelector("#type-filter").dispatchEvent(new Event("change"))');
  // A canceled replacement leaves the previously saved folder intact and
  // explicitly identifies it in the status.
  await evaluate(`window.Worker=class {
    constructor(){window.replacementIndexer=this;} postMessage(){} terminate(){}
  };
  window.showDirectoryPicker=async()=>({name:"Replacement",async *entries(){
    yield ["data.fdata",{kind:"file",async getFile(){return new File([],"data.fdata");}}];
  }});document.querySelector("#folder-choose").click();true`);
  await waitFor(async()=>await evaluate('!!window.replacementIndexer'),"replacement indexer");
  await evaluate('document.querySelector("#folder-cancel").click();true');
  const canceled=await evaluate('document.querySelector("#folder-storage-status").textContent');
  assert.match(canceled,/Replacement has not been saved/);
  assert.match(canceled,/saved folder remains Game/);
  // Clearing the live folder before the asynchronous deletion completes must
  // never restore its forgotten cached index in the current page.
  await evaluate('document.querySelector("#folder-forget").click();document.querySelector("#folder-clear").click();true');
  await waitFor(async()=>await evaluate('!document.querySelector("#folder-remember").checked && document.querySelector("#folder-storage-status").textContent.includes("removed")'),"forget saved folder");
  assert.equal(await evaluate('document.querySelector("#folder-reconnect").hidden'),true);
  assert.equal(await evaluate(`(async()=>{const m=await import("./folder-store.js");return await m.createFolderStore().load()===null;})()`),true);
  await evaluate('document.querySelector("#folder-remember").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-remember").checked && !document.querySelector("#folder-remember").disabled'),"enable after forgetting");

  // Origin-private synthetic directory handles can be cloned by supported browsers.
  // This checks handle storage without a native picker or access to a user directory.
  const handleSupport=await evaluate(`(async()=>{
    if(!navigator.storage?.getDirectory)return {supported:false};
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Synthetic game",{create:true});
    const file=await dir.getFileHandle("sample.g1m",{create:true});
    const writer=await file.createWritable();await writer.write("fixture");await writer.close();
    const m=await import("./folder-store.js");
    const store=m.createFolderStore(),state=await store.state();
    const result=await store.save(m.folderSnapshot("Synthetic game",[
      {key:"saved-2",name:"sample.g1m",ext:"g1m",path:"Synthetic game/sample.g1m",fileId:null}
    ],true),dir,state.revision);
    const record=await store.load();
    return {supported:true,handleSaved:result.handleSaved,kind:record.handle?.kind,
      revision:(await store.state()).revision,permission:await m.folderPermission(record.handle)};
  })()`);
  if(handleSupport.supported){
    assert.equal(handleSupport.handleSaved,true);
    assert.equal(handleSupport.kind,"directory");
    assert.equal(handleSupport.permission,"granted");
    await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/?handle=1"});
    await waitFor(async()=>{try{return await evaluate('location.search==="?handle=1" && document.querySelector("#folder-status")?.textContent.includes("Found 1 loose")');}catch{return false;}},"automatic handle reconnection");
    assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),true);
    const unchangedRevision=await evaluate(`(async()=>{const m=await import("./folder-store.js");return (await m.createFolderStore().state()).revision;})()`);
    assert.equal(unchangedRevision,handleSupport.revision,"An unchanged reconnect must not rewrite the index");
    await evaluate('document.querySelector("#folder-forget").click()');
    await waitFor(async()=>await evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"remove synthetic handle");

    // Both tabs begin indexing the same saved handle. The second tab has no
    // BroadcastChannel, so only the IndexedDB revision check can stop its
    // delayed write after the first tab forgets the folder.
    await evaluate('document.querySelector("#folder-remember").click();true');
    await evaluate(`(async()=>{
      const m=await import("./folder-store.js"),store=m.createFolderStore();
      const root=await navigator.storage.getDirectory();
      const dir=await root.getDirectoryHandle("Synthetic game");
      await dir.getFileHandle("pending.fdata",{create:true});
      const state=await store.state();
      const result=await store.save(m.folderSnapshot("Synthetic game",[
        {key:"saved-3",name:"sample.g1m",ext:"g1m",path:"Synthetic game/sample.g1m",fileId:null}
      ],false),dir,state.revision);
      if(!result.saved)throw Error("Seed conflict");return true;
    })()`);
    const delayWorker=`window.Worker=class {
      constructor(){window.pendingIndexer=this;}
      postMessage(){} terminate(){}
    };`;
    const delayWorkerScript=await send("Page.addScriptToEvaluateOnNewDocument",{source:delayWorker});
    await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/?race=first"});
    await waitFor(async()=>{try{return await evaluate('location.search==="?race=first" && !!window.pendingIndexer');}catch{return false;}},"first delayed indexer");
    const second=await cdp.call("Target.createTarget",{url:"about:blank"});
    const attached=await cdp.call("Target.attachToTarget",{targetId:second.targetId,flatten:true});
    const secondSend=(method,params)=>cdp.call(method,params,attached.sessionId);
    const secondEval=async expression=>{
      const response=await secondSend("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
      if(response.exceptionDetails)throw Error(response.exceptionDetails.text);
      return response.result.value;
    };
    try{
      await secondSend("Page.enable");
      await secondSend("Page.addScriptToEvaluateOnNewDocument",{source:"window.BroadcastChannel=undefined;"+delayWorker});
      await secondSend("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/?race=second"});
      await waitFor(async()=>{try{return await secondEval('location.search==="?race=second" && !!window.pendingIndexer');}catch{return false;}},"second delayed indexer");
      await evaluate('document.querySelector("#folder-forget").click();true');
      await waitFor(async()=>await evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"forget in first tab");
      await secondEval('window.pendingIndexer.onmessage({data:{type:"done",done:1,errors:0,truncated:false,failures:[]}});true');
      await waitFor(async()=>await secondEval('document.querySelector("#folder-storage-status").textContent.includes("disabled in another tab")'),"reject stale write");
      assert.equal(await evaluate(`(async()=>{const m=await import("./folder-store.js");return await m.createFolderStore().load()===null;})()`),true);
      assert.equal(await secondEval('document.querySelector("#folder-remember").checked'),false);

      // A suspended tab can miss a Forget notification even when its index
      // is unchanged. Delay its directory read until after the first tab forgets.
      await evaluate('document.querySelector("#folder-remember").click();true');
      await waitFor(()=>evaluate('document.querySelector("#folder-remember").checked && !document.querySelector("#folder-remember").disabled'),"enable unchanged folder");
      await evaluate(`(async()=>{
        const m=await import("./folder-store.js"),store=m.createFolderStore();
        const root=await navigator.storage.getDirectory();
        const dir=await root.getDirectoryHandle("Unchanged game",{create:true});
        const file=await dir.getFileHandle("sample.g1m",{create:true});
        const writer=await file.createWritable();await writer.write("fixture");await writer.close();
        const state=await store.state();
        const result=await store.save(m.folderSnapshot("Unchanged game",[
          {key:"saved-4",name:"sample.g1m",ext:"g1m",path:"Unchanged game/sample.g1m",fileId:null}
        ],true),dir,state.revision);
        if(!result.saved)throw Error("Seed conflict");return true;
      })()`);
      await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/?noop=first"});
      await waitFor(async()=>{try{return await evaluate('location.search==="?noop=first" && document.querySelector("#folder-status")?.textContent.includes("Found 1 loose")');}catch{return false;}},"first unchanged reconnect");
      await secondSend("Page.addScriptToEvaluateOnNewDocument",{source:`{
        const getFile=FileSystemFileHandle.prototype.getFile;
        FileSystemFileHandle.prototype.getFile=async function(...args){
          await new Promise(resolve=>{window.releaseFile=resolve;});
          return getFile.apply(this,args);
        };
      }`});
      await secondSend("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/?noop=second"});
      await waitFor(async()=>{try{return await secondEval('location.search==="?noop=second" && typeof window.releaseFile==="function"');}catch{return false;}},"suspended unchanged reconnect");
      await evaluate('document.querySelector("#folder-forget").click();true');
      await waitFor(async()=>await evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"forget unchanged folder");
      await secondEval('window.releaseFile();true');
      await waitFor(async()=>await secondEval('document.querySelector("#folder-storage-status").textContent.includes("disabled in another tab")'),"detect stale unchanged index");
      assert.equal(await secondEval('document.querySelector("#folder-remember").checked'),false);
      assert.equal(await evaluate(`(async()=>{const m=await import("./folder-store.js");const store=m.createFolderStore();return await store.load()===null;})()`),true);
    }finally{
      await cdp.call("Target.closeTarget",{targetId:second.targetId});
      // Later sections use the real indexer again.
      await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:delayWorkerScript.identifier});
    }
  }
  // Exercise upgrades from the version-one database, including a previously
  // forgotten folder and an interrupted legacy opt-out with a surviving index.
  let fixtureStep=0;
  const navigateFixture=async()=>{
    const step=++fixtureStep;
    await send("Page.navigate",{url:viewerOrigin+"/folder-fixture?step="+step});
    await waitFor(async()=>{try{return await evaluate(`location.pathname==="/folder-fixture" && location.search==="?step=${step}"`);}catch{return false;}},"folder fixture");
  };
  const navigateViewer=async tag=>{
    await send("Page.navigate",{url:viewerOrigin+"/?persistence="+tag});
    await waitFor(async()=>{try{return await evaluate(`location.search==="?persistence=${tag}" && !!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled`);}catch{return false;}},"folder viewer "+tag);
  };
  const readState=()=>evaluate(`(async()=>{const m=await import("./folder-store.js");return m.createFolderStore().state();})()`);
  const seedLegacy=async (record,preference)=>{
    await navigateFixture();
    await evaluate(`(async()=>{
      const name="eigetsu-folder-v1";
      await new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase(name);r.onsuccess=resolve;r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error("blocked deletion"));});
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>r.result.createObjectStore("folder");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      await new Promise((resolve,reject)=>{const tx=db.transaction("folder","readwrite"),s=tx.objectStore("folder");
        const record=${JSON.stringify(record)};s.put(record,"remembered");s.put(record.revision,"revision");
        tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();
      const preference=${JSON.stringify(preference)};
      if(preference===null)localStorage.removeItem("eigetsu.remember-folder.v1");
      else localStorage.setItem("eigetsu.remember-folder.v1",preference);
      return true;
    })()`);
  };
  const legacySnapshot={version:1,name:"Legacy game",complete:true,entries:[
    {key:"legacy",name:"sample.g1m",ext:"g1m",path:"Legacy game/sample.g1m",fileId:null}
  ]};
  await seedLegacy({revision:4,snapshot:null,handle:null},null);
  await navigateViewer("legacy-off");
  assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),false);
  assert.equal((await readState()).remember,false,"A legacy tombstone remains opted out");
  assert.equal((await readState()).revision,5,"Migration advances the revision");
  assert.equal(await evaluate(`(async()=>{const m=await import("./folder-store.js"),s=m.createFolderStore(),r=await s.state();return (await s.save(m.folderSnapshot("New game",[${JSON.stringify(legacySnapshot.entries[0])}]),null,r.revision)).saved;})()`),false,"Saving while opted out is rejected");
  await navigateViewer("legacy-off-reload");
  assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),false);
  await seedLegacy({revision:4,snapshot:null,handle:null},"on");
  // A selection made before a slow migration finishes must respect the
  // migrated opt-out, even if indexing finishes first.
  const slowStorage=await send("Page.addScriptToEvaluateOnNewDocument",{source:`{
    const open=IDBFactory.prototype.open,success=Object.getOwnPropertyDescriptor(IDBRequest.prototype,"onsuccess");
    IDBFactory.prototype.open=function(...args){
      const request=open.apply(this,args);
      Object.defineProperty(request,"onsuccess",{set(handler){success.set.call(request,event=>setTimeout(()=>handler.call(request,event),350));}});
      return request;
    };
    window.showDirectoryPicker=async()=>({name:"Early game",async *entries(){
      yield ["sample.g1m",{kind:"file",async getFile(){return new File(["fixture"],"sample.g1m");}}];
    }});
    document.addEventListener("DOMContentLoaded",()=>document.querySelector("#folder-choose").click());
  }`});
  await navigateViewer("stale-legacy-on");
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Found 1 loose")'),"early selection");
  assert.equal((await readState()).remember,false,"A stale legacy on hint cannot override Forget");
  assert.equal((await readState()).record,null,"Early selection cannot save before migration");
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:slowStorage.identifier});
  await seedLegacy({revision:7,snapshot:legacySnapshot,handle:null},"off");
  await navigateViewer("interrupted-legacy-forget");
  const removed=await readState();
  assert.equal(removed.remember,false);
  assert.equal(removed.record,null,"An interrupted legacy Forget removes the surviving record");
  assert.equal(removed.revision,8);
  await seedLegacy({revision:10,snapshot:legacySnapshot,handle:null},null);
  const failedMigration=await send("Page.addScriptToEvaluateOnNewDocument",{source:`{
    const put=IDBObjectStore.prototype.put;window.restorePut=()=>{IDBObjectStore.prototype.put=put;};
    IDBObjectStore.prototype.put=function(value,...args){
      if(value&&typeof value==="object"&&"remember" in value)throw Error("fixture migration failure");
      return put.call(this,value,...args);
    };
  }`});
  await send("Page.navigate",{url:viewerOrigin+"/?persistence=migration-failure"});
  await waitFor(async()=>{try{return await evaluate('location.search==="?persistence=migration-failure" && document.querySelector("#folder-storage-status")?.textContent.includes("Could not migrate")');}catch{return false;}},"migration failure recovery");
  assert.equal(await evaluate('document.querySelector("#folder-remember").disabled'),true);
  assert.equal(await evaluate('!document.querySelector("#folder-forget").hidden && !document.querySelector("#folder-forget").disabled'),true);
  assert.equal((await readState()).record.snapshot.name,"Legacy game");
  await evaluate('window.restorePut();document.querySelector("#folder-forget").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"forget after failed migration");
  assert.deepEqual({remember:(await readState()).remember,record:(await readState()).record},{remember:false,record:null});
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:failedMigration.identifier});
  // An inaccessible legacy preference cannot prove that a surviving index
  // was opted in. Keep it available for removal without restoring it.
  await seedLegacy({revision:11,snapshot:legacySnapshot,handle:null},null);
  const blockedReads=await send("Page.addScriptToEvaluateOnNewDocument",{source:`Storage.prototype.getItem=function(){throw new DOMException("blocked","SecurityError");};`});
  await send("Page.navigate",{url:viewerOrigin+"/?persistence=blocked-legacy-read"});
  await waitFor(async()=>{try{return await evaluate('location.search==="?persistence=blocked-legacy-read" && document.querySelector("#folder-storage-status")?.textContent.includes("Could not migrate")');}catch{return false;}},"unverifiable legacy preference");
  assert.equal(await evaluate('document.querySelector("#folder-remember").disabled && !document.querySelector("#folder-remember").checked'),true);
  assert.equal(await evaluate('document.querySelector("#folder-reconnect").hidden'),true);
  await evaluate('document.querySelector("#folder-forget").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"forget unverifiable legacy index");
  assert.equal((await readState()).record,null);
  await navigateFixture();
  await evaluate(`new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase("eigetsu-folder-v1");
    r.onsuccess=()=>resolve(true);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error("blocked deletion"));})`);
  await navigateViewer("fresh-blocked-legacy-read");
  assert.equal((await readState()).remember,false,"An unverifiable fresh preference starts off");
  await evaluate('document.querySelector("#folder-remember").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-remember").checked && !document.querySelector("#folder-remember").disabled'),"explicit opt-in with blocked reads");
  await navigateViewer("fresh-blocked-legacy-read-reload");
  assert.equal((await readState()).remember,true,"The explicit opt-in survives blocked localStorage reads");
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:blockedReads.identifier});
  await seedLegacy({revision:9,snapshot:legacySnapshot,handle:null},null);
  await navigateViewer("legacy-saved");
  assert.equal((await readState()).record.snapshot.name,"Legacy game");
  assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),true);
  assert.equal(await evaluate(`new Promise(resolve=>{
    const r=indexedDB.open("eigetsu-folder-v1",1);
    r.onsuccess=()=>{r.result.close();resolve("opened");};r.onerror=()=>resolve(r.error.name);
  })`),"VersionError","Old viewers cannot write after migration");

  // Forget must not delete a newer selection when a tab missed its notification.
  await evaluate(`(async()=>{
    const m=await import("./folder-store.js"),s=m.createFolderStore(),state=await s.state();
    const result=await s.save(m.folderSnapshot("Newer game",${JSON.stringify(legacySnapshot.entries)},true),null,state.revision);
    if(!result.saved)throw Error("fixture save failed");return true;
  })()`);
  await evaluate('document.querySelector("#folder-forget").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("Newer game") && document.querySelector("#folder-storage-status").textContent.includes("Forget again")'),"reject stale Forget");
  assert.equal((await readState()).record.snapshot.name,"Newer game");
  await evaluate('document.querySelector("#folder-forget").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"confirm current Forget");
  assert.equal((await readState()).record,null);

  // A failed transaction keeps the retry action visible and never claims the
  // stored data was removed. Retrying commits both the opt-out and deletion.
  await evaluate('document.querySelector("#folder-remember").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-remember").checked && !document.querySelector("#folder-remember").disabled'),"enable after confirmed Forget");
  await evaluate(`(async()=>{const m=await import("./folder-store.js"),s=m.createFolderStore(),state=await s.state();
    const result=await s.save(m.folderSnapshot("Legacy game",${JSON.stringify(legacySnapshot.entries)},true),null,state.revision);
    if(!result.saved)throw Error("fixture save failed");return true;})()`);
  await navigateViewer("failed-forget");
  await evaluate(`window.originalPut=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,...args){if(value?.remember===false)throw Error("fixture write failure");return window.originalPut.call(this,value,...args);};
    document.querySelector("#folder-forget").click();true`);
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("Could not remove")'),"failed deletion reported");
  assert.equal((await readState()).record.snapshot.name,"Legacy game");
  assert.equal(await evaluate('document.querySelector("#folder-forget").hidden'),false);
  await evaluate(`(async()=>{
    IDBObjectStore.prototype.put=window.originalPut;delete window.originalPut;
    const m=await import("./folder-store.js"),s=m.createFolderStore(),state=await s.state();
    const changed=await s.enable(state.revision),channel=new BroadcastChannel("eigetsu-folder-changes-v1");
    channel.postMessage({revision:changed.revision});channel.close();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-remember").checked && document.querySelector("#folder-storage-status").textContent.includes("Could not remove")'),"failed deletion remains visible after a cross-tab change");
  await evaluate('document.querySelector("#folder-forget").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"retry deletion");
  assert.deepEqual({remember:(await readState()).remember,record:(await readState()).record},{remember:false,record:null});

  // An ordinary save in another tab must leave remembering enabled, so a
  // later selection in that tab can replace the saved folder.
  await evaluate('document.querySelector("#folder-remember").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-remember").checked && !document.querySelector("#folder-remember").disabled'),"enable cross-tab saving");
  const crossTab=await cdp.call("Target.createTarget",{url:"about:blank"});
  const crossSession=await cdp.call("Target.attachToTarget",{targetId:crossTab.targetId,flatten:true});
  const crossSend=(method,params)=>cdp.call(method,params,crossSession.sessionId);
  const crossEval=async expression=>{
    const result=await crossSend("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const selectSynthetic=(run,name)=>run(`(async()=>{
    const name=${JSON.stringify(name)};
    if(navigator.storage?.getDirectory){
      const root=await navigator.storage.getDirectory(),dir=await root.getDirectoryHandle(name,{create:true});
      const file=await dir.getFileHandle("sample.g1m",{create:true}),writer=await file.createWritable();
      await writer.write("fixture");await writer.close();window.showDirectoryPicker=async()=>dir;
    }else{
      window.showDirectoryPicker=async()=>({name,async *entries(){yield ["sample.g1m",{kind:"file",async getFile(){return new File(["fixture"],"sample.g1m");}}];}});
    }
    document.querySelector("#folder-choose").click();return true;
  })()`);
  try{
    await crossSend("Page.enable");
    await crossSend("Page.navigate",{url:viewerOrigin+"/?cross-tab=2"});
    await waitFor(async()=>{try{return await crossEval('location.search==="?cross-tab=2" && !!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled');}catch{return false;}},"second tab ready");
    await crossEval(`(async()=>{const m=await import("./folder-store.js");await m.createFolderStore().saveSession({version:1,
      folderName:"Cross B",asset:null,camera:null,motion:null,texture:null,panel:null,workspace:null,
      restoreEnabled:true,savedAt:Date.now()});return true;})()`);
    await selectSynthetic(evaluate,"Cross A");
    await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("Cross A") && document.querySelector("#folder-storage-status").textContent.includes("remembered")'),"save first tab");
    await waitFor(async()=>await crossEval('document.querySelector("#folder-storage-status").textContent.includes("Cross A") && !document.querySelector("#folder-remember").disabled'),"sync second tab");
    assert.equal(await crossEval('document.querySelector("#folder-remember").checked'),true);
    await selectSynthetic(crossEval,"Cross B");
    await waitFor(async()=>await crossEval('document.querySelector("#folder-storage-status").textContent.includes("Cross B") && document.querySelector("#folder-storage-status").textContent.includes("remembered")'),"save second tab");
    await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("Cross B")'),"sync first tab");
    assert.equal((await readState()).record.snapshot.name,"Cross B");
    assert.equal(await crossEval('(async()=>{const m=await import("./folder-store.js");return (await m.createFolderStore().loadSession())?.folderName??null;})()'),
      "Cross B","A save in tab A never overwrites tab B's session");
    // A slow index from an earlier selection must not overwrite a later
    // selection made in another tab when its worker eventually finishes.
    await evaluate(`window.Worker=class {constructor(){window.slowWorker=this;}postMessage(){}terminate(){}};
      window.showDirectoryPicker=async()=>({name:"Slow game",async *entries(){
        for(const name of ["sample.g1m","data.fdata"])yield [name,{kind:"file",async getFile(){return new File(["fixture"],name);}}];
      }});document.querySelector("#folder-choose").click();true`);
    await waitFor(()=>evaluate('!!window.slowWorker'),"slow index started");
    await selectSynthetic(crossEval,"Cross C");
    await waitFor(async()=>await crossEval('document.querySelector("#folder-storage-status").textContent.includes("Cross C") && document.querySelector("#folder-storage-status").textContent.includes("remembered")'),"save newer selection");
    await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("Cross C")'),"sync newer selection");
    await evaluate('window.slowWorker.onmessage({data:{type:"done",done:1,errors:0,truncated:false,failures:[]}});true');
    await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("not saved because")'),"reject delayed older index");
    assert.equal((await readState()).record.snapshot.name,"Cross C");
    await navigateViewer("cross-tab-reload");
    assert.equal((await readState()).record.snapshot.name,"Cross C");
    assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),true);
  }finally{await cdp.call("Target.closeTarget",{targetId:crossTab.targetId});}

  // A newer selection in this tab should follow an already-started save.
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Found 1 loose") || document.querySelector("#folder-status").textContent.includes("saved index")'),"restore before overlapping saves");
  await evaluate(`{
    const open=IDBFactory.prototype.open,success=Object.getOwnPropertyDescriptor(IDBRequest.prototype,"onsuccess");
    window.restoreOpen=()=>{IDBFactory.prototype.open=open;};window.holdNextOpen=true;
    IDBFactory.prototype.open=function(...args){
      const request=open.apply(this,args);
      if(window.holdNextOpen){window.holdNextOpen=false;
        Object.defineProperty(request,"onsuccess",{set(handler){success.set.call(request,event=>{window.releaseSave=()=>handler.call(request,event);});}});
      }
      return request;
    };
  }`);
  await selectSynthetic(evaluate,"Same A");
  await waitFor(()=>evaluate('typeof window.releaseSave==="function"'),"hold first save");
  await selectSynthetic(evaluate,"Same B");
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("Same B")'),"select newer folder");
  await evaluate('window.restoreOpen();window.releaseSave();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("Same B") && document.querySelector("#folder-storage-status").textContent.includes("remembered")'),"save newer same-tab selection");
  assert.equal((await readState()).record.snapshot.name,"Same B");
  await evaluate('window.releaseSave=null;window.holdNextOpen=true;true');
  // Reinstall the held-open hook for a save followed by Forget.
  await evaluate(`{
    const open=IDBFactory.prototype.open,success=Object.getOwnPropertyDescriptor(IDBRequest.prototype,"onsuccess");
    window.restoreOpen=()=>{IDBFactory.prototype.open=open;};
    IDBFactory.prototype.open=function(...args){const request=open.apply(this,args);
      if(window.holdNextOpen){window.holdNextOpen=false;Object.defineProperty(request,"onsuccess",{set(handler){
        success.set.call(request,event=>{window.releaseSave=()=>handler.call(request,event);});}});}
      return request;
    };
  }`);
  await selectSynthetic(evaluate,"Same C");
  await waitFor(()=>evaluate('typeof window.releaseSave==="function"'),"hold save before Forget");
  await evaluate('document.querySelector("#folder-forget").click();window.restoreOpen();window.releaseSave();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"forget after local save");
  assert.equal((await readState()).record,null);

  // Preference writes use IndexedDB even when localStorage cannot be written.
  const noLocalWrites=await send("Page.addScriptToEvaluateOnNewDocument",{source:`Storage.prototype.setItem=function(){throw new DOMException("blocked","QuotaExceededError");};`});
  await navigateViewer("blocked-local-storage");
  await evaluate('document.querySelector("#folder-remember").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-remember").checked && !document.querySelector("#folder-remember").disabled'),"enable without localStorage writes");
  await evaluate('document.querySelector("#folder-remember").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"disable without localStorage");
  await navigateViewer("blocked-local-storage-reload");
  assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),false);
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:noLocalWrites.identifier});

  // Opening a model while a folder is still being read must retry linking
  // when archive indexing completes.
  await navigateViewer("autolink-during-restore");
  await evaluate(`window.Worker=class {constructor(){window.indexWorker=this;}postMessage(){}terminate(){}};
    window.showDirectoryPicker=async()=>({name:"Delayed game",async *entries(){
      await new Promise(resolve=>{window.releaseTraversal=resolve;});
      yield ["data.fdata",{kind:"file",async getFile(){return new File(["fixture"],"data.fdata");}}];
    }});document.querySelector("#folder-choose").click();true`);
  await waitFor(()=>evaluate('typeof window.releaseTraversal==="function"'),"delayed folder traversal");
  const autoModel=g1m().toString("base64");
  await evaluate(`(()=>{const data=Uint8Array.from(atob(${JSON.stringify(autoModel)}),c=>c.charCodeAt(0));
    const transfer=new DataTransfer();transfer.items.add(new File([data],"0x11111111.g1m"));
    const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));return true;})()`);
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="0x11111111.g1m"'),"model before folder restore");
  assert.match(await evaluate('document.querySelector("#autolink-status").textContent'),/Open a game folder/);
  await evaluate('window.releaseTraversal();true');
  await waitFor(()=>evaluate('!!window.indexWorker'),"delayed archive index");
  await evaluate('window.indexWorker.onmessage({data:{type:"done",done:1,errors:0,truncated:false,failures:[]}});true');
  await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes("No kidsobjdb")'),"retry linking after folder indexing");

  // Opening a folder model resolves its hash for subsequent label searches.
  {
    const bytes=g1m().toString("base64");
    await evaluate(`(()=>{
      const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(bytes)}),c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes],"folder-label.g1m"));
      const input=document.querySelector("#folder-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Found 1 loose")'),"label folder");
    await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("folder-label.g1m")).click();document.querySelector("#folder-selection-open").click()');
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="folder-label.g1m"'),"folder model");
    await evaluate('document.querySelector("#label-model").click();document.querySelector("#label-name").value="Local test name";document.querySelector("#label-aliases").value="Local test alias";document.querySelector("#label-evidence").value="Test note";document.querySelector("#label-form").requestSubmit()');
    await waitFor(()=>evaluate('document.querySelector("#catalog-title").textContent==="Local test name"'),"save personal label");
    await evaluate('document.querySelector("#folder-tab").click();document.querySelector("#search").value="Local test alias";document.querySelector("#search").dispatchEvent(new Event("input"))');
    assert.match(await evaluate('document.querySelector("#library-list").textContent'),/Local test name/);
    assert.match(await evaluate('document.querySelector("#library-list").textContent'),/SHA-256 match/);
    await evaluate('document.querySelector("#catalog-tab").click();window.confirm=()=>true;document.querySelector("#catalog-remove").click();');
  }

  // Global nav menu provides the Explore entry; verify route and standalone semantics.
  const origin="http://127.0.0.1:"+server.address().port;
  await send("Page.navigate",{url:origin+"/viewer/"});
  await waitFor(async()=>{try{return await evaluate('location.pathname==="/viewer/" && !!document.querySelector(".eigetsu-primary-nav")');}catch{return false;}},"hosted viewer nav");
  const exploreLink = await evaluate(`(()=>{
    const trigger=[...document.querySelectorAll('.eigetsu-primary-nav [data-eigetsu-nav-trigger]')].find(a=>(a.textContent||'').trim().startsWith('Explore'));
    const panelId=trigger?.getAttribute('aria-controls');
    const panel=panelId?document.getElementById(panelId):document.querySelector('#eigetsu-nav-explore');
    const archive=[...(panel?.querySelectorAll('a')||[])].find(a=>(a.querySelector('.eigetsu-nav-link-label')?.textContent||'').trim()==='Image Archive');
    const r=(trigger||archive)?.getBoundingClientRect();
    return {trigger:!!trigger,triggerText:(trigger?.textContent||'').trim().replace(/\s+/g,' '),archiveText:(archive?.querySelector('.eigetsu-nav-link-label')?.textContent||'').trim(),archivePathname:archive?.pathname,archiveHidden:!archive||archive.hidden,left:r?.left??0,right:r?.right??0};
  })()`);
  assert.equal(exploreLink.trigger,true,"Global Explore menu entry is present");
  assert.equal(exploreLink.triggerText.startsWith("Explore"),true,"Explore trigger is labelled Explore");
  assert.equal(exploreLink.archiveText,"Image Archive","Explore dropdown exposes Image Archive");
  assert.equal(exploreLink.archivePathname,"/archive/","Explore Image Archive route resolves to /archive/");
  for(const width of [390,768,1440]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:844,deviceScaleFactor:1,mobile:false});
    const layout=await evaluate(`(()=>{const trigger=[...document.querySelectorAll('.eigetsu-primary-nav [data-eigetsu-nav-trigger]')].find(a=>(a.textContent||'').trim().startsWith('Explore'));
      const a=trigger||document.querySelector('.eigetsu-primary-nav a[href$="archive/"]');
      const r=a.getBoundingClientRect();
      return {left:r.left,right:r.right,width:document.documentElement.scrollWidth,viewport:innerWidth};})()`);
    assert.ok(layout.left>=0&&layout.right<=width+2,"Explore nav link should fit at "+width);
    assert.ok(layout.width<=layout.viewport+2,"Hosted viewer should not overflow at "+width);
  }
  await send("Emulation.clearDeviceMetricsOverride");
  await send("Page.navigate",{url:origin+"/"});
  await waitFor(async()=>{try{return await evaluate('location.pathname==="/" && document.readyState==="complete" && !!document.querySelector(".eigetsu-primary-nav")');}catch{return false;}},"standalone viewer");
  const standaloneNav = await evaluate(`(()=>{
    const panel=document.querySelector('#eigetsu-nav-explore');
    const archive=[...(panel?.querySelectorAll('a')||document.querySelectorAll('.eigetsu-primary-nav a'))].find(a=>(a.querySelector('.eigetsu-nav-link-label')?.textContent||'').trim()==='Image Archive');
    return {present:!!archive,pathname:archive?.pathname,hidden:!archive||archive.hidden,text:(archive?.querySelector('.eigetsu-nav-link-label')?.textContent||'').trim()};
  })()`);
  assert.equal(standaloneNav.present,true,"Standalone preview keeps the global nav entry");
  assert.equal(standaloneNav.text,"Image Archive","Standalone Explore dropdown exposes Image Archive");
  assert.equal(standaloneNav.pathname,"/archive/","Standalone Explore Image Archive route resolves consistently");
  assert.equal(standaloneNav.hidden,false,"Standalone nav entry is not hidden");
  // ---- Workspace shell: presets, splitters, timeline, overlays, diagnostics ----
  const navigateShell=async query=>{
    await send("Page.navigate",{url:viewerOrigin+"/"+query});
    await waitFor(async()=>{try{return await evaluate(`location.search===${JSON.stringify(query)} && !document.querySelector("#folder-remember").disabled`);}catch{return false;}},"viewer "+query);
    // Enter the normal preview from the now full-width initial folder browser.
    await waitFor(()=>evaluate('!document.querySelector("#preview-shortcut").disabled && document.querySelector("#preview-shortcut").getBoundingClientRect().width>0'),"return to preview enabled");
    await evaluate('document.querySelector("#preview-shortcut").click()');
    await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.libraryView==="files" && !document.querySelector("#preview-panel").hidden'),"preview workspace");
  };
  await navigateShell("?shell=1");
  // Start from a clean preference state to check the defaults.
  await evaluate('localStorage.removeItem("eigetsu.overlays.v1");true');
  await navigateShell("?shell=1b");
  // Technical overlays are off by default.
  assert.equal(await evaluate('document.querySelector("#grid-button").getAttribute("aria-pressed")'),"false");
  for(const id of ["collision-overlay","coll-overlay","nuno-overlay","topology-overlay"])
    assert.equal(await evaluate('document.querySelector("#'+id+'").checked'),false,id+" is off by default");
  // The timeline is the single home of the transport controls.
  for(const id of ["motion-select","motion-play","motion-time","motion-loop","motion-camera","motion-blend-select","motion-blend","motion-status"])
    assert.equal(await evaluate('document.querySelector("#timeline").contains(document.querySelector("#'+id+'"))'),true,id+" is in the timeline");
  assert.equal(await evaluate('document.querySelector("#model-controls").contains(document.querySelector("#motion-select"))'),false);
  assert.equal(await evaluate('document.querySelector("#timeline").contains(document.querySelector("#motion-load"))'),false,
    "File actions stay in the inspector");
  // Splitter keyboard: arrows resize, Shift takes a bigger step, Enter collapses.
  await evaluate('document.querySelector("#splitter-library").focus()');
  const libraryWidth=()=>evaluate('parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--library-width"))');
  const widthBefore=await libraryWidth();
  await evaluate('document.querySelector("#splitter-library").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}))');
  assert.equal(await libraryWidth(),widthBefore+8);
  await evaluate('document.querySelector("#splitter-library").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",shiftKey:true,bubbles:true}))');
  assert.equal(await libraryWidth(),widthBefore+40,"Shift takes a bigger step");
  await evaluate('document.querySelector("#splitter-library").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))');
  assert.equal(await evaluate('document.body.classList.contains("library-collapsed")'),true,"Enter collapses the panel");
  await evaluate('document.querySelector("#splitter-library").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))');
  assert.equal(await evaluate('document.body.classList.contains("library-collapsed")'),false,"Enter expands it again");
  // Pointer drag resizes, and a double-click restores the preset size.
  const splitterPoint=await evaluate('(()=>{const r=document.querySelector("#splitter-library").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+60};})()');
  assert.equal(await evaluate('(()=>{const e=document.querySelector("#splitter-library"),r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.left+r.width/2,r.top+60));})()'),true,"Pointer targets the visible library splitter");
  const dragBefore=await libraryWidth();
  await send("Input.dispatchMouseEvent",{type:"mousePressed",x:splitterPoint.x,y:splitterPoint.y,button:"left",clickCount:1});
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:splitterPoint.x+40,y:splitterPoint.y,button:"left"});
  await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:splitterPoint.x+40,y:splitterPoint.y,button:"left",clickCount:1});
  assert.equal(await libraryWidth(),dragBefore+40,"Pointer drag resizes the library");
  await evaluate('document.querySelector("#splitter-library").dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))');
  assert.equal(await libraryWidth(),280,"Double-click restores the preset size");  // Panel collapse buttons.
  await evaluate('document.querySelector("#collapse-inspector").click()');
  assert.equal(await evaluate('document.body.classList.contains("inspector-collapsed")'),true);
  await evaluate('document.querySelector("#expand-inspector").click()');
  assert.equal(await evaluate('document.body.classList.contains("inspector-collapsed")'),false);
  // Overlay preferences are remembered.
  await evaluate('document.querySelector("#topology-overlay").click()');
  assert.equal(await evaluate('document.querySelector("#topology-overlay").checked'),true);
  // A layout preset only changes sizes and collapsed states; it is remembered.
  await evaluate('const s=document.querySelector("#layout-preset");s.value="viewport";s.dispatchEvent(new Event("change"));true');
  assert.equal(await evaluate('document.body.classList.contains("library-collapsed")'),true);
  assert.equal(await evaluate('document.body.classList.contains("inspector-collapsed")'),true);
  assert.equal(await evaluate('document.body.classList.contains("timeline-collapsed")'),true);
  await navigateShell("?shell=2");
  assert.equal(await evaluate('document.querySelector("#layout-preset").value'),"viewport","The preset is remembered");
  assert.equal(await evaluate('document.querySelector("#topology-overlay").checked'),true,"The overlay preference is remembered");
  await evaluate('document.querySelector("#topology-overlay").click()');
  // Reset layout restores the Balanced defaults.
  await evaluate('document.querySelector("#layout-reset").click()');
  assert.equal(await evaluate('document.querySelector("#layout-preset").value'),"balanced");
  assert.equal(await evaluate('document.body.classList.contains("library-collapsed")'),false);
  assert.equal(await evaluate('document.body.classList.contains("timeline-collapsed")'),false);
  // Fullscreen/distraction-free toggle and Escape.
  await evaluate('document.querySelector("#fullscreen-toggle").click();true');
  assert.equal(await evaluate('document.body.classList.contains("distraction-free")'),true);
  await evaluate('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  if(await evaluate('!!document.fullscreenElement'))await evaluate('document.querySelector("#fullscreen-toggle").click();true');
  assert.equal(await evaluate('document.body.classList.contains("distraction-free")'),false);
  // ---- Stage 2 revisions: viewport-first layout ----
  assert.equal(await evaluate('document.querySelector("#preview-inspector").contains(document.querySelector("#summary-grid"))'),true,
    "Overview statistics live in the inspector");
  assert.equal(await evaluate('document.querySelector("#preview-panel").contains(document.querySelector("#summary-grid"))'),false,
    "Nothing is stacked beneath the viewport");
  assert.ok(await evaluate('parseFloat(getComputedStyle(document.querySelector("#asset-title")).fontSize)<=24'),
    "The asset header is compact");
  assert.equal(await evaluate('!!document.querySelector("#timeline .timeline-row")'),true,"The timeline is one row");
  // Inspector tabs are real tab panels with arrow-key navigation.
  await evaluate('document.querySelector("#files-tab").click();document.querySelector(".asset-row").click();true');
  assert.equal(await evaluate('document.querySelector("#inspector-tab-overview").getAttribute("aria-selected")'),"true");
  assert.equal(await evaluate('document.querySelector("#inspector-panel-overview").hidden'),false);
  assert.equal(await evaluate('document.querySelector("#inspector-panel-model").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#inspector-panel-overview").contains(document.querySelector("#summary-grid"))'),true,
    "Research tables live behind their tab");
  await evaluate('document.querySelector("#inspector-tab-overview").focus();document.querySelector("#inspector-tab-overview").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}))');
  assert.equal(await evaluate('document.activeElement.id'),"inspector-tab-model","Arrow keys move between tabs");
  assert.equal(await evaluate('document.querySelector("#inspector-panel-model").hidden'),false);
  assert.equal(await evaluate('document.querySelector("#inspector-panel-overview").hidden'),true);
  // The timeline collapses in folder and catalog views, not only per asset kind.
  await evaluate('document.querySelector("#folder-tab").click();true');
  assert.equal(await evaluate('document.body.classList.contains("timeline-collapsed")'),true,"Timeline collapses in the folder view");
  await evaluate('document.querySelector("#catalog-tab").click();true');
  assert.equal(await evaluate('document.body.classList.contains("timeline-collapsed")'),true,"Timeline collapses in the catalog view");
  await evaluate('document.querySelector("#preview-shortcut").click();true');
  // One folder management surface: the header Folder tab opens it, not a second picker.
  assert.equal(await evaluate('!!document.querySelector("#open-folder")'),false,"No duplicated picker in the topbar");
  await evaluate('document.querySelector("#folder-tab").click();true');
  assert.equal(await evaluate('document.querySelector("#folder-panel").hidden'),false,"Folder tab opens the folder management surface");
  await evaluate('document.querySelector("#preview-shortcut").click();true');
  // The timeline follows the asset kind and remembers each kind.
  await evaluate('document.querySelector("#files-tab").click();[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("Wave pattern")).click()');
  await waitFor(()=>evaluate('document.body.classList.contains("timeline-collapsed")'),"timeline collapses for a texture");
  await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("Procedural gate")).click()');
  await waitFor(()=>evaluate('!document.body.classList.contains("timeline-collapsed")'),"timeline expands for a model");
  // Recheck: the inspector scrolls when its content overflows.
  const inspectorScroll=await evaluate(`(()=>{const el=document.querySelector(".inspector-content");const style=getComputedStyle(el);
    return {overflow:style.overflowY,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight};})()`);
  assert.equal(inspectorScroll.overflow,"auto");
  assert.ok(inspectorScroll.scrollHeight>inspectorScroll.clientHeight,
    "The inspector content overflows and scrolls: "+JSON.stringify(inspectorScroll));
  // Recheck: the canvas drawing buffer follows a viewport resize.
  await send("Emulation.setDeviceMetricsOverride",{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  await delay(400);
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const resized=await evaluate(`(()=>{const canvas=document.querySelector("#model-canvas"),
    rect=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
    return {buffer:[canvas.width,canvas.height],expected:[Math.round(rect.width*dpr),Math.round(rect.height*dpr)]};})()`);
  assert.deepEqual(resized.buffer,resized.expected,"The canvas drawing buffer follows the viewport size");
  await send("Emulation.clearDeviceMetricsOverride");  // Diagnostics consolidate existing messages.
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const shellMetrics=await evaluate(`(()=>{const stage=document.querySelector(".stage").getBoundingClientRect(),
    viewport=document.querySelector("#viewport").getBoundingClientRect();
    return {stage:stage.height,viewport:viewport.height,
      pageOverflow:document.documentElement.scrollHeight>document.documentElement.clientHeight};})()`);
  assert.ok(shellMetrics.viewport>shellMetrics.stage*0.5,"The viewport dominates the stage: "+JSON.stringify(shellMetrics));
  // The page itself cannot scroll: only the panels do.
  assert.equal(await evaluate('getComputedStyle(document.body).overflow'),"hidden");
  assert.equal(await evaluate('window.scrollTo(0,500);window.scrollY'),0,"No whole-page scrolling");
  await send("Emulation.clearDeviceMetricsOverride");
  await evaluate(`(()=>{const input=document.querySelector("#file-input"),files=new DataTransfer();
    files.items.add(new File(["invalid"],"unsupported.txt"));input.files=files.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await waitFor(()=>evaluate('document.querySelector("#notice").textContent.includes("unsupported file type")'),"diagnostic notice");
  await evaluate('document.querySelector("#diagnostics-button").click()');
  assert.match(await evaluate('document.querySelector("#diagnostics-list").textContent'),/unsupported file type/);
  assert.equal(await evaluate('document.querySelector("#diagnostics-button").getAttribute("aria-expanded")'),"true");
  await evaluate('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  assert.equal(await evaluate('document.querySelector("#diagnostics-button").getAttribute("aria-expanded")'),"false");
  // ---- Texture assignment formatting across inspector widths ----
  // The reported values and a long identifier exercise wrapping and clipping.
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const inspectorWidthBefore=await evaluate('document.documentElement.style.getPropertyValue("--inspector-width")');
  await evaluate('document.querySelector("#inspector-tab-textures").click();document.querySelector("#linked-textures-disclosure").open=true;true');
  const originalStats=await evaluate(`["assignment-required","assignment-linked","assignment-missing"].map(id=>document.getElementById(id).textContent)`);
  await evaluate(`(()=>{
    document.getElementById("assignment-required").textContent="120";
    document.getElementById("assignment-linked").textContent="120";
    document.getElementById("assignment-missing").textContent="0";
    const row=document.createElement("li");
    row.dataset.synthetic="1";row.title="synthetic row";
    row.append(Object.assign(document.createElement("span"),{className:"mono texture-name",textContent:"0x12345678.g1t"}),
      Object.assign(document.createElement("span"),{className:"field-note texture-id",textContent:"0x56554c9f"}));
    document.getElementById("linked-textures-list").append(row);
  })()`);
  for(const width of [260,274,300,420]){
    await evaluate('document.documentElement.style.setProperty("--inspector-width","'+width+'px");true');
    await delay(120);
    const box=await evaluate(`(()=>{const panel=document.querySelector("#texture-assignment");
      const p=panel.getBoundingClientRect();
      const stats=[...panel.querySelectorAll(".assignment-counts .stat")].map(stat=>{
        const value=stat.querySelector(".stat-value"),v=value.getBoundingClientRect();
        const label=stat.querySelector(".stat-label").getBoundingClientRect();
        return {valueLines:value.getClientRects().length,valueTop:v.top,labelBottom:label.bottom,
          valueOverflow:value.scrollWidth>value.clientWidth+1,cellOverflow:stat.scrollWidth>stat.clientWidth+1};});
      const rows=[...panel.querySelectorAll(".linked-textures-list li")].map(row=>{
        const id=row.querySelector(".texture-id").getBoundingClientRect();
        return {rowOverflow:row.scrollWidth>row.clientWidth+1,idRight:id.right};});
      return {panelOverflow:panel.scrollWidth>panel.clientWidth+1,panelRight:p.right,stats,rows};})()`);
    assert.equal(box.panelOverflow,false,"No horizontal overflow at "+width);
    assert.equal(box.stats.length,3);
    for(const stat of box.stats){
      assert.equal(stat.valueLines,1,"The value stays on one line at "+width);
      assert.ok(stat.valueTop>=stat.labelBottom,"The label and value are separated at "+width);
      assert.equal(stat.valueOverflow,false,"The value is not clipped at "+width);
      assert.equal(stat.cellOverflow,false,"The statistic cell does not overflow at "+width);
    }
    assert.ok(box.rows.length>0,"A linked texture row exists at "+width);
    for(const row of box.rows){
      assert.equal(row.rowOverflow,false,"The linked row does not overflow at "+width);
      assert.ok(row.idRight<=box.panelRight,"The identifier stays inside the panel at "+width);
    }
  }
  await evaluate(`(()=>{
    const values=${JSON.stringify(originalStats)};
    ["assignment-required","assignment-linked","assignment-missing"].forEach((id,index)=>{document.getElementById(id).textContent=values[index];});
    document.querySelector('[data-synthetic="1"]')?.remove();
  })()`);
  await evaluate('document.documentElement.style.setProperty("--inspector-width",'+JSON.stringify(inspectorWidthBefore)+");true");
  await send("Emulation.clearDeviceMetricsOverride");

  // ---- Diagnostic severity: a rendering limitation is a warning ----
  await evaluate(`(()=>{const transfer=new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(g1m({blend:true,skeleton:2,palettes:[[0,1]],jointValue:3}).toString("base64"))}),c=>c.charCodeAt(0))],"limitation.g1m"));
    const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));})()`);
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="limitation.g1m"'),"limitation model opened");
  await delay(200);
  assert.equal(await evaluate('document.querySelector("#notice").hidden'),true,"A rendering limitation does not show the prominent strip");
  const limitation=await evaluate(`(()=>{const row=[...document.querySelectorAll("#diagnostics-list li")]
    .find(li=>li.textContent.includes("Cloth and material effects are not applied"));
    return row?{severity:row.querySelector(".severity")?.dataset.severity,text:row.querySelector(".severity")?.textContent}:null;})()`);
  assert.ok(limitation,"The limitation is recorded once");
  assert.equal(limitation.severity,"warning","The limitation classifies as a warning");
  // ---- Diagnostic severity: an induced failure stays an error ----
  await evaluate(`(()=>{const full=Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0));
    const transfer=new DataTransfer();transfer.items.add(new File([full.slice(0,24)],"broken.g1m"));
    const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));})()`);
  await waitFor(()=>evaluate('document.querySelector("#notice").textContent.includes("broken.g1m")'),"truncated file error");
  assert.equal(await evaluate('document.querySelector("#notice").hidden'),false,"A genuine failure keeps the prominent strip");
  assert.equal(await evaluate(`(()=>{const row=[...document.querySelectorAll("#diagnostics-list li")]
    .find(li=>li.textContent.includes("broken.g1m"));return row?row.querySelector(".severity")?.dataset.severity:null;})()`),"error");
  if(graphics.supported){
    // Designate a ramp before opening any model. The hidden canvas must not
    // leave the active texture unit pointing at the ramp during a later upload.
    await evaluate(`(async()=>{
      const {ModelViewport}=await import("./renderer.js"),original=ModelViewport.prototype.setRampTexture;
      ModelViewport.prototype.setRampTexture=function(image){window.rampTestView=this;return original.call(this,image);};
    })()`);
    const firstTexture=g1t({format:0,blocks:Buffer.from(Array(16).fill([255,0,0,255]).flat())}).toString("base64");
    await evaluate(`(()=>{
      const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(firstTexture)}),c=>c.charCodeAt(0));
      transfer.items.add(new File([bytes],"first-ramp.g1t"));
      const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="first-ramp.g1t"'),"texture-first preview");
    await evaluate('document.querySelector("#ramp-use").click()');
    assert.match(await evaluate('document.querySelector("#toon-status").textContent'),/first-ramp.g1t/);
    assert.equal(await evaluate(`(()=>{
      const view=window.rampTestView,gl=view.gl,ramp=view.rampTexture;
      view.setTexture({width:1,height:1,rgba:new Uint8Array([255,255,255,255])});
      const diffuseOnZero=gl.getParameter(gl.TEXTURE_BINDING_2D)===view.texture;
      gl.activeTexture(gl.TEXTURE2);const rampOnTwo=gl.getParameter(gl.TEXTURE_BINDING_2D)===ramp;
      gl.activeTexture(gl.TEXTURE0);
      try{view.setRampTexture({width:gl.getParameter(gl.MAX_TEXTURE_SIZE)+1,height:1,rgba:new Uint8Array(4)});}catch{}
      return diffuseOnZero&&rampOnTwo&&view.rampTexture===ramp&&gl.getParameter(gl.ACTIVE_TEXTURE)===gl.TEXTURE0;
    })()`),true,"Texture units and the existing ramp survive a rejected replacement");
    const bands=await evaluate(`(async()=>{
      const {ModelViewport}=await import("./renderer.js"),canvas=document.createElement("canvas");
      canvas.style.cssText="position:fixed;left:-1000px;top:0;width:320px;height:240px";document.body.append(canvas);
      const view=new ModelViewport(canvas),gl=view.gl;
      const quad=(index,x0,x1,n)=>({
        index,material:0,hasUV:true,color:[1,1,1,1],
        positions:new Float32Array([x0,-.7,0,x1,-.7,0,x1,.7,0,x0,.7,0]),
        normals:new Float32Array([...n,...n,...n,...n]),uvs:new Float32Array([0,0,1,0,1,1,0,1]),
        indices:new Uint32Array([0,1,2,0,2,3])
      });
      try{
        view.grid=false;view.setModel([quad(0,-1,-.1,[.45,.82,.55]),quad(1,.1,1,[-.45,-.82,-.55])]);
        view.setRampIndices([1]);view.toon=true;view.yaw=0;view.pitch=0;view.distance=4.25;view.pan=[0,0,0];
        view.setRampTexture({width:2,height:1,rgba:new Uint8Array([255,0,0,255,0,0,255,255])});
        view.setTexture({width:1,height:1,rgba:new Uint8Array([255,255,255,255])});
        view.draw();
        const pixel=x=>{const p=new Uint8Array(4);gl.readPixels(x,120,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);return [...p];};
        return {left:pixel(110),right:pixel(210),error:gl.getError()};
      }finally{if(view.frame)cancelAnimationFrame(view.frame);gl.getExtension("WEBGL_lose_context")?.loseContext();canvas.remove();}
    })()`);
    assert.equal(bands.error,0);
    assert.ok(bands.left[2]>bands.left[0]&&bands.right[0]>bands.right[2],
      "Different key-light responses sample different ramp colors: "+JSON.stringify(bands));
  }
  // ---- Phase 1: session restore, saved-index reuse and no-picker labels ----
  const navigateQuery=async query=>{
    await send("Page.navigate",{url:viewerOrigin+"/"+query});
    // Wait for initialization, not just the static markup: the folder
    // listeners are attached by the module and storage has settled when the
    // Remember checkbox is no longer disabled. A session restore may switch
    // to the files tab, so the tab state is not a readiness signal.
    await waitFor(async()=>{try{return await evaluate(`location.search===${JSON.stringify(query)} && !document.querySelector("#folder-remember").disabled`);}catch{return false;}},"viewer "+query);
  };
  const folderSettled=()=>evaluate('document.querySelector("#folder-cancel").hidden && document.querySelector("#folder-status").textContent.includes("models and textures")');
  const readSession=()=>evaluate(`(async()=>{const m=await import("./folder-store.js");return await m.createFolderStore().loadSession();})()`);
  const readSnapshot=()=>evaluate(`(async()=>{const m=await import("./folder-store.js");const s=await m.createFolderStore().state();return s.record?.snapshot??null;})()`);
  const readRevision=()=>evaluate(`(async()=>{const m=await import("./folder-store.js");return (await m.createFolderStore().state()).revision;})()`);
  // Earlier sections may leave remembering off; these scenarios need saves.
  const ensureRemembering=async()=>{
    // The checkbox starts checked in the markup and follows storage once it
    // initializes, so wait for the settled disabled state first.
    await waitFor(()=>evaluate('!document.querySelector("#folder-remember").disabled'),"folder storage ready");
    if(await evaluate('document.querySelector("#folder-remember").checked'))return;
    await evaluate('document.querySelector("#folder-remember").click();true');
    await waitFor(()=>evaluate('document.querySelector("#folder-remember").checked && !document.querySelector("#folder-remember").disabled'),"remembering enabled");
  };
  // Minimal valid FData archive with one uncompressed G1M entry.
  const fdataFixture=(payload,id)=>{
    const header=Buffer.alloc(16+48);
    header.write("IDRK",16);header.write("0000",20);
    header.writeBigUInt64LE(BigInt(48+payload.length),24);
    header.writeBigUInt64LE(BigInt(payload.length),32);
    header.writeBigUInt64LE(BigInt(payload.length),40);
    header.writeUInt32LE(1,48);header.writeUInt32LE(id,52);
    header.writeUInt32LE(0x563bdef1,56);header.writeUInt32LE(0,60);
    return Buffer.concat([header,payload]);
  };
  // FData archive with several uncompressed entries: [{payload,id,type}].
  const fdataArchive=entries=>{
    const parts=[];let offset=16;
    for(const {payload,id,type} of entries){
      const header=Buffer.alloc(48);
      header.write("IDRK",0);header.write("0000",4);
      header.writeBigUInt64LE(BigInt(48+payload.length),8);
      header.writeBigUInt64LE(BigInt(payload.length),16);
      header.writeBigUInt64LE(BigInt(payload.length),24);
      header.writeUInt32LE(1,32);header.writeUInt32LE(id,36);
      header.writeUInt32LE(type,40);header.writeUInt32LE(0,44);
      parts.push(header,payload);
      offset+=48+payload.length;
      const pad=(16-offset%16)%16;
      if(pad)parts.push(Buffer.alloc(pad));
      offset+=pad;
    }
    return Buffer.concat([Buffer.alloc(16),...parts]);
  };

  // A version 2 database must survive the version 3 upgrade untouched.
  // Seed it from the blank fixture page so no live viewer holds the database.
  await navigateFixture();
  await evaluate(`(async()=>{
    await new Promise((resolve,reject)=>{
      const r=indexedDB.deleteDatabase("eigetsu-folder-v1");
      r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error);r.onblocked=()=>{};
    });
    const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open("eigetsu-folder-v1",2);
      r.onupgradeneeded=()=>r.result.createObjectStore("folder");
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    });
    await new Promise((resolve,reject)=>{
      const tx=db.transaction("folder","readwrite"),store=tx.objectStore("folder");
      store.put({snapshot:{version:1,name:"Upgrade game",complete:true,
        entries:[{key:"u1",name:"u.g1m",ext:"g1m",path:"Upgrade game/u.g1m",fileId:null}]}},"remembered");
      store.put(5,"revision");
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
    db.close();
    localStorage.removeItem("eigetsu.remember-folder.v1");
    return true;
  })()`);
  await navigateQuery("?upgrade=1");
  assert.equal((await readSnapshot()).name,"Upgrade game");
  assert.equal(await evaluate('document.querySelector("#folder-remember").checked'),true);
  // Session restore: the last asset, camera and motion settings return after
  // the folder reconnects, and the persisted record stays metadata-only.
  await navigateQuery("?session=1");
  await ensureRemembering();
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Session game",{create:true});
    const file=await dir.getFileHandle("sample.g1m",{create:true});
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();
    for(const clipName of ["clip.g1a","clip2.g1a"]){
      const clip=await dir.getFileHandle(clipName,{create:true});
      const clipWriter=await clip.createWritable();
      await clipWriter.write(Uint8Array.from(atob(${JSON.stringify(cameraMotionFixture().toString("base64"))}),c=>c.charCodeAt(0)));
      await clipWriter.close();
    }
    const surfaceFile=await dir.getFileHandle("surface.g1t",{create:true});
    const surfaceWriter=await surfaceFile.createWritable();
    await surfaceWriter.write(Uint8Array.from(atob(${JSON.stringify(g1tCollection(g1t({format:0,blocks:red}),g1t({format:0,blocks:blue})).toString("base64"))}),c=>c.charCodeAt(0)));
    await surfaceWriter.close();
    window.sessionDir=dir;
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);

  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"session folder indexed");
  // Seed the session directly: the restore path is what this section proves,
  // and a direct seed cannot race the viewer's own queued save.
  const seedSession=(motion,texture=null)=>evaluate(`(async()=>{
    const m=await import("./folder-store.js"),store=m.createFolderStore();
    const result=await store.saveSession({version:1,folderName:"Session game",
      asset:{path:"Session game/sample.g1m",name:"sample.g1m",ext:"g1m",fileId:null},
      camera:{yaw:1.1,pitch:.4,distance:6,pan:[.5,.25,0]},
      motion:${JSON.stringify(motion)},
      texture:${JSON.stringify(texture)},panel:null,workspace:null,restoreEnabled:true,savedAt:Date.now()});
    if(result?.saved===false)throw Error("seed refused");
    return true;
  })()`);
  await seedSession({clip:"clip.g1a",source:"folder",path:"Session game/clip.g1a",
    blend:{clip:"clip2.g1a",source:"folder",path:"Session game/clip2.g1a"},frame:5,blendWeight:.6,loop:false,camera:true},
  {index:0,slice:0,surface:{path:"Session game/surface.g1t",name:"surface.g1t",fileId:null,index:1,slice:0}});
  const folderRevisionWithSession=await readRevision();
  await navigateQuery("?session=2");
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample.g1m"'),"session asset restored");
  assert.equal(await readRevision(),folderRevisionWithSession,"Session saves never rewrite the folder record");
  await waitFor(async()=>{try{return (await readSession())?.camera?.yaw===1.1;}catch{return false;}},"session camera restored");
  assert.deepEqual((await readSession()).camera,{yaw:1.1,pitch:.4,distance:6,pan:[.5,.25,0]});
  // The saved camera may already be present before the UI finishes restoring.
  await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session") && !document.querySelector("#motion-loop").checked && document.querySelector("#motion-camera").checked'),"session controls restored");
  assert.equal(await evaluate('document.querySelector("#motion-loop").checked'),false);
  assert.equal(await evaluate('document.querySelector("#motion-camera").checked'),true);
  assert.match(await evaluate('document.querySelector("#session-status").textContent'),/Restored the last session/);
  // The surface was not loaded in this session: it is reopened from the folder index.
  await waitFor(()=>evaluate('document.querySelector("#surface-entry").value==="1"'),"surface resolved from the folder index");
  assert.equal((await readSession()).texture.surface.name,"surface.g1t");
  assert.equal(await evaluate('document.querySelector("#surface").selectedOptions[0]?.textContent'),"surface.g1t",
    "The restored surface is reflected in the dropdown");
  // Folder-sourced clips are reloaded from their saved paths, including the
  // blend target, and the blend weight is restored rather than reset to 0.
  await waitFor(async()=>{try{const s=await readSession();
    return s?.motion?.clip==="clip.g1a"&&s?.motion?.source==="folder"&&
      s?.motion?.blend?.clip==="clip2.g1a"&&s?.motion?.blendWeight===.6;}catch{return false;}},"folder motion and blend reloaded");
  assert.notEqual(await evaluate('document.querySelector("#motion-select").value'),"");
  assert.equal(await evaluate('document.querySelector("#motion-time").value'),"5");
  assert.equal(await evaluate('document.querySelector("#motion-blend").value'),"60");
  assert.match(await evaluate('document.querySelector("#motion-blend-select").selectedOptions[0]?.textContent??""'),/clip2\.g1a/);

  // A surface identity from another folder is never applied here.
  await seedSession({clip:"clip.g1a",source:"folder",path:"Session game/clip.g1a",blend:null,frame:0,blendWeight:0,loop:true,camera:true},
    {index:0,slice:0,surface:{path:"Foreign game/surface.g1t",name:"surface.g1t",fileId:null,index:1,slice:0}});
  await navigateQuery("?session=foreign");
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample.g1m"'),"foreign surface restore");
  assert.equal(await evaluate('document.querySelector("#surface").value'),"","A surface from another folder is not applied");
  await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("could not be reopened")'),"foreign surface reported");
  assert.equal((await readSession()).texture,null,"The unusable surface identity is dropped");
  // A folder switch while the texture read is pending must neither apply nor
  // save that texture.
  const holdTexture=await send("Page.addScriptToEvaluateOnNewDocument",{source:`{
    const arrayBuffer=Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer=async function(...args){
      if(window.holdTextureRead&&typeof this.name==="string"&&this.name==="surface.g1t")
        await new Promise(resolve=>{window.releaseTextureRead=resolve;});
      return arrayBuffer.apply(this,args);
    };
    window.holdTextureRead=true;
  }`});
  await seedSession({clip:"clip.g1a",source:"folder",path:"Session game/clip.g1a",blend:null,frame:0,blendWeight:0,loop:true,camera:true},
    {index:0,slice:0,surface:{path:"Session game/surface.g1t",name:"surface.g1t",fileId:null,index:1,slice:0}});
  await send("Page.navigate",{url:viewerOrigin+"/?session=race"});
  await waitFor(async()=>{try{return await evaluate('typeof window.releaseTextureRead==="function"');}catch{return false;}},"held texture read");
  // Switch folders while the read is pending.
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Switch game",{create:true});
    const file=await dir.getFileHandle("switch.g1m",{create:true});
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();
    window.switchDir=dir;
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Found 1 loose")'),"switched folder indexed");
  await evaluate('window.releaseTextureRead();true');
  await delay(500);
  assert.equal(await evaluate('document.querySelector("#surface").value'),"","The pending texture is not applied after a folder switch");
  assert.equal(await evaluate('document.querySelector("#surface-entry").value'),"","The surface entry select stays empty");
  // A later save in the new folder must not contain the foreign texture.
  await evaluate('document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true}));true');
  await waitFor(async()=>{try{return (await readSession())?.folderName==="Switch game";}catch{return false;}},"session saved for the switched folder");
  assert.equal((await readSession()).texture,null,"The foreign texture is not saved into the new session");
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:holdTexture.identifier});
  // Reconnect the session folder for the scenarios that follow.
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Session game");
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"back to the session folder");

  // AC8: the stored session is plain bounded metadata, never a File or buffer.
  const sessionShape=await evaluate(`new Promise((resolve,reject)=>{
    const open=indexedDB.open("eigetsu-folder-v1",3);
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction("folder","readonly");
      const request=tx.objectStore("folder").get("session");
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const raw=request.result,problems=[];
        const walk=(value,label,depth)=>{
          if(value===null||["string","number","boolean"].includes(typeof value))return;
          if(depth>8){problems.push(label+": too deep");return;}
          if(Array.isArray(value)){value.forEach((x,i)=>walk(x,label+"["+i+"]",depth+1));return;}
          if(Object.getPrototypeOf(value)===Object.prototype){
            for(const [key,x] of Object.entries(value))walk(x,label+"."+key,depth+1);return;
          }
          problems.push(label+": "+Object.prototype.toString.call(value));
        };
        walk(raw,"session",0);
        resolve({problems,keys:Object.keys(raw??{}),bytes:JSON.stringify(raw).length});
        db.close();
      };
    };
  })`);
  assert.deepEqual(sessionShape.problems,[]);
  assert.deepEqual(sessionShape.keys.sort(),["asset","camera","folderName","motion","panel","restoreEnabled","savedAt","texture","version","workspace"]);
  assert.ok(sessionShape.bytes<8192,"The session record stays small: "+sessionShape.bytes);

  // A file-input clip cannot be reloaded; its settings stay and the record is
  // kept instead of being nulled by the restore's own re-save. The same holds
  // for a blend target that cannot be reloaded: its weight is not reset to 0.
  await seedSession({clip:"file-only.g1a",source:"file",path:null,
    blend:{clip:"blend-only.g1a",source:"file",path:null},frame:0,blendWeight:.4,loop:true,camera:false});
  await navigateQuery("?session=file");
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample.g1m"'),"file motion restore");
  assert.match(await evaluate('document.querySelector("#motion-status").textContent'),/Load the motion file again to resume playback/);
  assert.match(await evaluate('document.querySelector("#motion-status").textContent'),/blend target must be loaded again/);
  await waitFor(async()=>{try{const s=await readSession();
    return s?.motion?.clip==="file-only.g1a"&&s?.motion?.blend?.clip==="blend-only.g1a"&&s?.motion?.blendWeight===.4;}catch{return false;}},"file motion settings kept");
  assert.equal((await readSession()).texture,null,"A model selection without a surface stores no texture preview state");

  // The preference toggle stops restoring without deleting the record, and
  // turning it back on must not overwrite the saved session with an empty one.
  await evaluate('localStorage.setItem("eigetsu.session-restore.v1","off")');
  await navigateQuery("?session=3");
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"reconnect with restore off");
  assert.equal(await evaluate('document.querySelector("#session-restore").checked'),false);
  assert.notEqual(await evaluate('document.querySelector("#asset-title").textContent'),"sample.g1m");
  assert.equal((await readSession())?.asset?.name,"sample.g1m","Turning restore off keeps the saved session");
  await evaluate('document.querySelector("#session-restore").click();true');
  assert.equal(await evaluate('document.querySelector("#session-restore").checked'),true);
  assert.equal((await readSession())?.asset?.name,"sample.g1m","Enabling restore does not save an empty session");
  await navigateQuery("?session=4");
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="sample.g1m"'),"restore after enabling again");
  // Camera changes are captured after an interaction, not on every frame.
  const distanceBefore=(await readSession()).camera.distance;
  await evaluate('document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true}));true');
  await waitFor(async()=>{try{return (await readSession()).camera.distance!==distanceBefore;}catch{return false;}},"camera captured after zoom");
  // A pending motion identity does not leak into a different folder's session.
  await evaluate(`(() => {
    document.querySelector("#folder-tab").click();
    const search=document.querySelector("#search");
    search.value="previous folder only";
    search.dispatchEvent(new Event("input",{bubbles:true}));
    document.querySelector("#preview-shortcut").click();
    return true;
  })()`);
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Leak game",{create:true});
    for(const [name,bytes] of ${JSON.stringify([["other.g1m",g1m().toString("base64")],["other2.g1m",g1m({skeleton:1}).toString("base64")]])}){
      const file=await dir.getFileHandle(name,{create:true});
      const writer=await file.createWritable();
      await writer.write(Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)));
      await writer.close();
    }
    window.leakDir=dir;
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Found 2 loose")'),"second folder indexed");
  await evaluate('document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true}));true');
  await waitFor(async()=>{try{return (await readSession())?.folderName==="Leak game";}catch{return false;}},"session saved for the second folder");
  assert.equal((await readSession()).motion,null,"A pending motion identity does not leak into another folder");
  // Switching between opened assets persists the latest selection.
  await evaluate('document.querySelector("#folder-tab").click();true');
  assert.equal(await evaluate('document.querySelector("#search").value'),"","the replacement folder does not inherit the old search");
  await waitFor(()=>evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(x=>x.textContent.includes("other.g1m"))'),"replacement folder result");
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("other.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="other.g1m"'),"first asset opened");
  await waitFor(async()=>{try{return (await readSession())?.asset?.name==="other.g1m";}catch{return false;}},"first asset saved");
  await evaluate('document.querySelector("#folder-tab").click();[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("other2.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="other2.g1m"'),"second asset opened");
  await waitFor(async()=>{try{return (await readSession())?.asset?.name==="other2.g1m";}catch{return false;}},"second asset saved");
  // Switching back through the session list must save the change itself.
  await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("other.g1m")).click()');
  await waitFor(async()=>{try{return (await readSession())?.asset?.name==="other.g1m";}catch{return false;}},"switched asset saved");
  // A catalog selection saves the newly selected asset too. The session is
  // cleared first so exactly one opened model shares the catalog SHA-256.
  await evaluate('document.querySelector("#clear").click();true');
  await evaluate('document.querySelector("#folder-tab").click();[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("other.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="other.g1m"'),"catalog asset opened");
  await waitFor(async()=>{try{return (await readSession())?.asset?.name==="other.g1m";}catch{return false;}},"catalog asset saved");
  await evaluate('document.querySelector("#label-model").click();document.querySelector("#label-name").value="Catalog test";document.querySelector("#label-evidence").value="Catalog save test";document.querySelector("#label-form").requestSubmit();true');
  await waitFor(()=>evaluate('document.querySelector("#catalog-title").textContent==="Catalog test"'),"catalog label created");
  await evaluate('document.querySelector("#folder-tab").click();[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("other2.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="other2.g1m"'),"third asset opened");
  await waitFor(async()=>{try{return (await readSession())?.asset?.name==="other2.g1m";}catch{return false;}},"third asset saved");
  await evaluate('document.querySelector("#catalog-tab").click();[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("Catalog test")).click()');
  await waitFor(()=>evaluate('document.querySelector("#catalog-open").textContent==="Open in Preview"'),"catalog open ready");
  await evaluate('document.querySelector("#catalog-open").click();true');
  await waitFor(async()=>{try{return (await readSession())?.asset?.name==="other.g1m";}catch{return false;}},"catalog selection saved");
  // The catalog label is shown next to the filename with its evidence.
  assert.match(await evaluate('document.querySelector("#identity-badge").textContent'),/Catalog test/,
    "The catalog label appears next to the filename");
  assert.match(await evaluate('document.querySelector("#identity-badge").textContent'),/SHA-256 match/,
    "The identity evidence is preserved");
  // An inventory selection that opens an already loaded asset saves it too.
  const catalogSha=await evaluate('JSON.parse(localStorage.getItem("eigetsu.personal-labels.v1")).find(x=>x.name==="Catalog test").sha256');
  assert.match(catalogSha,/^[0-9a-f]{64}$/);
  const catalogText=[
    JSON.stringify({kind:"meta",schema:"eigetsu-catalog/2",generated:"2026-12-21T00:00:00.000Z",
      source:{entries:1,archives:1,extensions:1,bytes:1,duplicateGroups:0,duplicateRows:0},
      archives:{"Leak game/data.fdata":{bytes:1,sha256:"0".repeat(64)}}}),
    JSON.stringify({kind:"asset",fileId:"12345678",typeId:"563bdef1",ext:"g1m",size:100,
      sha256:catalogSha,archive:"Leak game/data.fdata",offset:16})
  ].join("\n");
  await evaluate(`(()=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(catalogText)}],"test-catalog.jsonl"));
    const input=document.querySelector("#catalog-input");input.files=transfer.files;
    input.dispatchEvent(new Event("change"));return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#catalog-import-status").textContent.includes("Loaded")'),"inventory loaded");
  // Make a different asset current, then open the inventory entry.
  await evaluate('document.querySelector("#folder-tab").click();[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("other2.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="other2.g1m"'),"inventory base asset");
  await waitFor(async()=>{try{return (await readSession())?.asset?.name==="other2.g1m";}catch{return false;}},"inventory base saved");
  await evaluate('document.querySelector("#catalog-tab").click();document.querySelector("#library-list .asset-row").click();true');
  await waitFor(()=>evaluate('!document.querySelector("#asset-open").hidden'),"inventory asset selected");
  await evaluate('document.querySelector("#asset-open").click();true');
  await waitFor(async()=>{try{return (await readSession())?.asset?.name==="other.g1m";}catch{return false;}},"inventory selection saved");
  // Reset invalidates a restore that is still awaiting a file read.
  const holdRead=await send("Page.addScriptToEvaluateOnNewDocument",{source:`{
    const arrayBuffer=Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer=async function(...args){
      if(window.holdAssetRead&&typeof this.name==="string"&&this.name==="other.g1m")
        await new Promise(resolve=>{window.releaseAssetRead=resolve;});
      return arrayBuffer.apply(this,args);
    };
    window.holdAssetRead=true;
  }`});
  await navigateQuery("?session=hold");
  await waitFor(async()=>{try{return await evaluate('typeof window.releaseAssetRead==="function"');}catch{return false;}},"held asset read");
  await evaluate('document.querySelector("#session-reset").click();true');
  await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Session reset")'),"reset during restore");
  await evaluate('window.releaseAssetRead();true');
  await delay(800);
  assert.equal(await readSession(),null,"An in-flight restore cannot undo Reset session");
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:holdRead.identifier});

  // Texture surface selection restores by stable identity and saved entry index.
  await navigateQuery("?texture=1");
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Texture game",{create:true});
    const file=await dir.getFileHandle("surface.g1t",{create:true});
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(g1tCollection(g1t({format:0,blocks:red}),g1t({format:0,blocks:blue})).toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();
    const model=await dir.getFileHandle("model.g1m",{create:true});
    const modelWriter=await model.createWritable();
    await modelWriter.write(Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0)));
    await modelWriter.close();
    window.textureDir=dir;window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"texture folder indexed");
  await evaluate(`(async()=>{
    const m=await import("./folder-store.js");
    const result=await m.createFolderStore().saveSession({version:1,folderName:"Texture game",
      asset:{path:"Texture game/surface.g1t",name:"surface.g1t",ext:"g1t",fileId:null},
      camera:null,motion:null,
      texture:{index:0,slice:0,surface:{path:"Texture game/surface.g1t",name:"surface.g1t",fileId:null,index:1,slice:0}},
      panel:null,workspace:null,restoreEnabled:true,savedAt:Date.now()});
    if(result?.saved===false)throw Error("seed refused");
    return true;
  })()`);
  await navigateQuery("?texture=2");
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="surface.g1t"'),"texture asset restored");
  await waitFor(()=>evaluate('document.querySelector("#surface-entry").value==="1"'),"surface entry index restored");  // A session save rebases onto this tab's own folder save instead of being
  // refused as stale when the folder save advances the revision.
  await evaluate('document.querySelector("#folder-tab").click();[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("model.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="model.g1m"'),"rebase model opened");
  await waitFor(async()=>{try{return Number.isFinite((await readSession())?.camera?.distance);}catch{return false;}},"rebase camera saved");
  const rebaseDistance=(await readSession()).camera.distance;
  await delay(300);
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Rebase game",{create:true});
    const file=await dir.getFileHandle("rebase.g1m",{create:true});
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();
    window.rebaseDir=dir;window.showDirectoryPicker=async()=>dir;
    return true;
  })()`);
  await evaluate(`{
    delete window.releaseSave;
    const open=IDBFactory.prototype.open,success=Object.getOwnPropertyDescriptor(IDBRequest.prototype,"onsuccess");
    window.restoreOpen=()=>{IDBFactory.prototype.open=open;};window.holdNextOpen=true;
    IDBFactory.prototype.open=function(...args){
      const request=open.apply(this,args);
      if(window.holdNextOpen){window.holdNextOpen=false;
        Object.defineProperty(request,"onsuccess",{set(handler){success.set.call(request,event=>{window.releaseSave=()=>handler.call(request,event);});}});
      }
      return request;
    };
  }`);
  await evaluate('document.querySelector("#folder-choose").click();true');
  await waitFor(()=>evaluate('typeof window.releaseSave==="function"'),"held folder save");
  await evaluate('document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true}));true');
  // Let the debounced session save queue behind the held folder save.
  await delay(600);
  await evaluate('window.restoreOpen();window.releaseSave();true');
  await waitFor(async()=>{try{return (await readSession())?.camera?.distance!==rebaseDistance;}catch{return false;}},"session rebased on the folder save");
  // An older save from another tab is refused instead of overwriting the newer one.
  const guard=await evaluate(`(async()=>{
    const m=await import("./folder-store.js"),store=m.createFolderStore();
    const current=await store.loadSession(),future=Date.now()+1000;
    const newer=await store.saveSession({...current,savedAt:future});
    const older=await store.saveSession({...current,savedAt:future-2000});
    const loaded=await store.loadSession();
    return {newer,older,loadedAt:loaded.savedAt,future};
  })()`);
  assert.equal(guard.newer.saved,true);
  assert.equal(guard.older.saved,false);
  assert.equal(guard.loadedAt,guard.future);
  await evaluate('document.querySelector("#session-reset").click()');
  await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Session reset")'),"reset session");
  assert.equal(await readSession(),null);
  // A delayed session write cannot land after Reset: the delete is serialized
  // behind it and the queued write re-checks the authority.
  await evaluate(`{
    delete window.releaseSave;
    document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:-120,cancelable:true}));
    const open=IDBFactory.prototype.open,success=Object.getOwnPropertyDescriptor(IDBRequest.prototype,"onsuccess");
    window.restoreOpen=()=>{IDBFactory.prototype.open=open;};window.holdNextOpen=true;
    IDBFactory.prototype.open=function(...args){
      const request=open.apply(this,args);
      if(window.holdNextOpen){window.holdNextOpen=false;
        Object.defineProperty(request,"onsuccess",{set(handler){success.set.call(request,event=>{window.releaseSave=()=>handler.call(request,event);});}});
      }
      return request;
    };
  }`);
  await waitFor(()=>evaluate('typeof window.releaseSave==="function"'),"held session write");
  await evaluate('document.querySelector("#session-reset").click();true');
  await evaluate('window.restoreOpen();window.releaseSave();true');
  await delay(600);
  assert.equal(await readSession(),null,"A delayed session write cannot undo Reset session");

  // AC9: Forget removes the folder record and the session record together.
  await evaluate(`(async()=>{const m=await import("./folder-store.js");await m.createFolderStore().saveSession({version:1,
    folderName:"Session game",asset:null,camera:null,motion:null,texture:null,panel:null,workspace:null,
    restoreEnabled:true,savedAt:Date.now()});return true;})()`);
  await evaluate('document.querySelector("#folder-forget").click()');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"forget folder and session");
  assert.equal(await readSession(),null);
  // Interacting after Forget must not recreate an orphaned session.
  await evaluate('document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true}));true');
  await delay(700);
  assert.equal(await readSession(),null,"No session is saved after Forget");
  // A stale tab cannot recreate a forgotten session: writes follow the folder
  // tombstone and the revision the session was captured under.
  const stale=await evaluate(`(async()=>{
    const m=await import("./folder-store.js"),store=m.createFolderStore();
    const base={version:1,folderName:"Leak game",asset:null,camera:null,motion:null,texture:null,
      panel:null,workspace:null,restoreEnabled:true,savedAt:Date.now()};
    const afterForget=await store.saveSession(base,0);
    const state=await store.state();
    await store.enable(state.revision);
    const enabled=await store.state();
    const saved=await store.saveSession(base,enabled.revision);
    const staleRevision=await store.saveSession({...base,savedAt:Date.now()+1},enabled.revision-1);
    return {afterForget,saved,staleRevision,loaded:(await store.loadSession())?.savedAt??null};
  })()`);
  assert.equal(stale.afterForget.saved,false);
  assert.equal(stale.afterForget.reason,"forgotten");
  assert.equal(stale.saved.saved,true);
  assert.equal(stale.staleRevision.saved,false);
  assert.equal(stale.staleRevision.reason,"stale");
  // An open from folder A that finishes after switching to folder B must not
  // become the visible asset or be saved into B's session.
  await navigateQuery("?openrace=1");
  await ensureRemembering();
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    for(const [folderName,fileName] of [["Open race game","held.g1m"],["Switch target","target.g1m"]]){
      const dir=await root.getDirectoryHandle(folderName,{create:true});
      const file=await dir.getFileHandle(fileName,{create:true});
      const writer=await file.createWritable();
      await writer.write(Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0)));
      await writer.close();
    }
    // Start in B and open its asset, so B has a visible selection to protect.
    const dir=await root.getDirectoryHandle("Switch target");
    window.switchDir=dir;window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"switch folder indexed");
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("target.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="target.g1m"'),"target asset opened");
  // Step 1: start opening A's asset and hold its read.
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Open race game");
    window.openRaceDir=dir;window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"open race folder indexed");
  await evaluate(`{
    const arrayBuffer=Blob.prototype.arrayBuffer;
    window.restoreArrayBuffer=()=>{Blob.prototype.arrayBuffer=arrayBuffer;};
    Blob.prototype.arrayBuffer=async function(...args){
      if(window.holdAssetRead&&typeof this.name==="string"&&this.name==="held.g1m")
        await new Promise(resolve=>{window.releaseAssetRead=resolve;});
      return arrayBuffer.apply(this,args);
    };
    window.holdAssetRead=true;
  }`);
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("held.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(async()=>{try{return await evaluate('typeof window.releaseAssetRead==="function"');}catch{return false;}},"held asset open");
  // Step 2: switch back to B while the read is pending.
  await evaluate('window.showDirectoryPicker=async()=>window.switchDir;document.querySelector("#folder-choose").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"folder switched during open");
  const sessionBeforeRelease=await readSession();
  // Step 3: release A's read.
  await evaluate('window.holdAssetRead=false;window.releaseAssetRead();true');
  await delay(500);
  // Step 4: A never becomes visible or selected.
  assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),"target.g1m","A stale open does not become the visible asset");
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-row")].some(x=>x.textContent.includes("held.g1m"))'),false,"A stale open is not added to the session list");
  assert.deepEqual(await readSession(),sessionBeforeRelease,"The stale open does not write B's session");
  // A camera move saves B's session without any trace of A.
  await evaluate('document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true}));true');
  await waitFor(async()=>{try{return (await readSession())?.savedAt!==sessionBeforeRelease?.savedAt;}catch{return false;}},"session saved after the stale open");
  assert.notEqual((await readSession())?.asset?.name,"held.g1m","B's session never records the stale asset");
  await evaluate('window.restoreArrayBuffer();true');

  // A folder change invalidates loaded motion clips: they belong to the old
  // folder and must not stay selectable or reach the new folder's session.
  await navigateQuery("?motionfolder=1");
  await ensureRemembering();
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    for(const folderName of ["Motion A","Motion B"]){
      const dir=await root.getDirectoryHandle(folderName,{create:true});
      const file=await dir.getFileHandle("model.g1m",{create:true});
      const writer=await file.createWritable();
      await writer.write(Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0)));
      await writer.close();
    }
    const dir=await root.getDirectoryHandle("Motion A");
    window.motionFolderA=dir;
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"motion folder A indexed");
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("model.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="model.g1m"'),"motion model opened");
  const loadMotion=name=>evaluate(`(()=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(cameraMotionFixture().toString("base64"))}),c=>c.charCodeAt(0))],${JSON.stringify(name)}));
    const input=document.querySelector("#motion-input");input.files=transfer.files;
    input.dispatchEvent(new Event("change"));return true;
  })()`);
  await loadMotion("clip.g1a");
  await waitFor(()=>evaluate('document.querySelector("#motion-select").options.length===2'),"motion loaded in folder A");
  // Switch folders.
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Motion B");
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"motion folder B indexed");
  assert.equal(await evaluate('document.querySelector("#motion-select").options.length'),1,"The motion list is cleared on a folder change");
  assert.equal(await evaluate('document.querySelector("#motion-select").value'),"");
  assert.equal(await evaluate('document.querySelector("#motion-blend-select").options.length'),1);
  assert.match(await evaluate('document.querySelector("#motion-status").textContent'),/No motion loaded/);
  assert.equal(await evaluate('document.querySelector("#motion-play").disabled'),true,"The stale clip cannot be played");
  // The new folder's session records no motion.
  await evaluate('document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true}));true');
  await waitFor(async()=>{try{return (await readSession())?.folderName==="Motion B";}catch{return false;}},"session saved for motion folder B");
  assert.equal((await readSession()).motion,null,"No foreign motion is saved into the new folder's session");
  // A motion loaded in the new folder still works.
  await loadMotion("clip-b.g1a");
  await waitFor(()=>evaluate('document.querySelector("#motion-select").options.length===2'),"motion loaded in folder B");
  // Saved-index reuse: unchanged archives keep their saved descriptors and are
  // not sent through the worker again.
  const reuseModel=g1m(), archiveA=fdataFixture(reuseModel,0x11111111), archiveB=fdataFixture(reuseModel,0x22222222);
  await navigateQuery("?reuse=1");
  await ensureRemembering();
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Reuse game",{create:true});
    const put=async(name,base64)=>{
      const file=await dir.getFileHandle(name,{create:true});
      const writer=await file.createWritable();
      await writer.write(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)));
      await writer.close();
    };
    await put("a.fdata",${JSON.stringify(archiveA.toString("base64"))});
    await put("b.fdata",${JSON.stringify(archiveB.toString("base64"))});
    await put("loose.g1m",${JSON.stringify(reuseModel.toString("base64"))});
    window.reuseDir=dir;
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(folderSettled,"reuse folder indexed");
  const firstSnapshot=await readSnapshot();
  assert.equal(firstSnapshot.version,3);
  assert.equal(firstSnapshot.databases.length,0,"This folder has no database entries");
  assert.equal(firstSnapshot.archives.length,2);
  assert.equal(firstSnapshot.entries.filter(entry=>entry.descriptor).length,2);
  assert.equal(firstSnapshot.entries.filter(entry=>!entry.descriptor&&Number.isSafeInteger(entry.size)).length,1);
  const revisionBefore=await readRevision();
  await evaluate('window.showDirectoryPicker=async()=>window.reuseDir;document.querySelector("#folder-reconnect").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Reused 2 archives; no archives changed")'),"unchanged reuse");
  assert.equal(await readRevision(),revisionBefore,"An unchanged re-selection must not rewrite the index");
  // A rewritten archive is fingerprinted as changed and only it is indexed.
  const archiveA2=fdataFixture(g1m({skeleton:2}),0x11111111);
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Reuse game");
    const file=await dir.getFileHandle("a.fdata");
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(archiveA2.toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();return true;
  })()`);
  await evaluate('window.showDirectoryPicker=async()=>window.reuseDir;document.querySelector("#folder-reconnect").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Reused 1 archives; indexed 1 changed archives")'),"changed archive reuse");
  // A removed archive is dropped from the saved index.
  await evaluate(`(async()=>{const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Reuse game");await dir.removeEntry("b.fdata");return true;})()`);
  await evaluate('window.showDirectoryPicker=async()=>window.reuseDir;document.querySelector("#folder-reconnect").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Reused 1 archives; no archives changed (1 removed)")'),"removed archive reuse");
  // Database entries survive a reuse-only reconnect: automatic linking works
  // without a worker pass.
  const databaseModel=0x11111111,databaseKtid=0x22222222,databaseG1t=0x33333333,databaseG1tB=0x44444444;
  const databaseModelObject=0xA0000001,databaseTexturesObject=0xB0000002,databaseTextureObject=0xC0000003,databaseTextureObjectB=0xC0000004;
  const kidsobjdbPayload=dokDatabase(
    dokRecord("IDOK",{object:databaseModelObject,typeInfo:CHAIN.typeModel,props:[
      {type:4,name:CHAIN.modelData,values:[databaseModel]},
      {type:4,name:CHAIN.texturesState,values:[databaseTexturesObject]}]}),
    dokRecord("IDOK",{object:databaseTexturesObject,typeInfo:CHAIN.typeTextures,props:[
      {type:4,name:CHAIN.bindTable,values:[databaseKtid]}]}),
    dokRecord("IDOK",{object:databaseTextureObject,typeInfo:CHAIN.typeTextureStatic,props:[
      {type:4,name:CHAIN.texContext,values:[databaseG1t]}]}),
    dokRecord("IDOK",{object:databaseTextureObjectB,typeInfo:CHAIN.typeTextureStatic,props:[
      {type:4,name:CHAIN.texContext,values:[databaseG1tB]}]}));
  // The archived KTID table points at texture B; the loose KTID below points
  // at texture A with the same file ID, so only the order decides.
  const databaseArchive=fdataArchive([
    {payload:kidsobjdbPayload,id:0x44444444,type:0x20a6a0bb},
    {payload:ktidTable({slot:0,object:databaseTextureObjectB}),id:databaseKtid,type:0x8e39aa37}
  ]);
  await navigateQuery("?databases=1");
  await ensureRemembering();
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Database game",{create:true});
    const put=async(name,base64)=>{
      const file=await dir.getFileHandle(name,{create:true});
      const writer=await file.createWritable();
      await writer.write(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)));
      await writer.close();
    };
    await put("data.fdata",${JSON.stringify(databaseArchive.toString("base64"))});
    await put("0x11111111.g1m",${JSON.stringify(g1m().toString("base64"))});
    await put("0x33333333.g1t",${JSON.stringify(g1t({format:0,blocks:red}).toString("base64"))});
    await put("0x44444444.g1t",${JSON.stringify(g1t({format:0,blocks:blue}).toString("base64"))});
    // A loose KTID with the same file ID as the archived one.
    await put("0x22222222.ktid",${JSON.stringify(ktidTable({slot:0,object:databaseTextureObject}).toString("base64"))});
    window.databaseDir=dir;window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(folderSettled,"database folder indexed");
  await evaluate(`{
    window.__textureStates=[];
    const el=document.querySelector("#texture-progress");
    new MutationObserver(()=>{const s=el.dataset.state;
      if(s&&window.__textureStates.at(-1)!==s)window.__textureStates.push(s);}).observe(el,{attributes:true,attributeFilter:["data-state"]});
  }`);
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("0x11111111.g1m")).click();document.querySelector("#folder-selection-open").click()');
  const surfaceNames=()=>evaluate('[...document.querySelectorAll("#surface option")].map(o=>o.textContent).join(",")');
  await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes("Linked 1 texture")'),"automatic linking after the full index");
  // The indicator follows real processing states and disappears after success.
  const textureStates=await evaluate("window.__textureStates");
  assert.ok(textureStates.includes("resolving"),"resolving state shown: "+textureStates.join(","));
  assert.ok(textureStates.includes("loading"),"loading state shown: "+textureStates.join(","));
  assert.ok(["complete","missing"].includes(textureStates.at(-1)),textureStates.join(","));
  assert.equal(await evaluate('document.querySelector("#texture-progress-detail").textContent.length>0'),true);
  await delay(1800);
  assert.equal(await evaluate('document.querySelector("#texture-progress").hidden'),true,"The indicator disappears after success");
  // The Textures tab reports the real assignment instead of being empty.
  await evaluate('document.querySelector("#inspector-tab-textures").click()');
  assert.ok(await evaluate('Number(document.querySelector("#assignment-required").textContent.replaceAll(",",""))>0'),
    "Required count is shown");
  assert.ok(await evaluate('Number(document.querySelector("#assignment-linked").textContent.replaceAll(",",""))>0'),
    "Linked count is shown");
  assert.match(await evaluate('document.querySelector("#texture-assignment-state").textContent'),/Complete|Missing/);
  assert.ok(await evaluate('Number(document.querySelector("#linked-textures-count").textContent)>0'),
    "Linked texture names are listed");
  assert.equal(await evaluate('document.querySelector("#retry-autolink").disabled'),false,"Retry is available");
  await evaluate('document.querySelector("#inspector-tab-overview").click()');
  assert.match(await surfaceNames(),/0x33333333\.g1t/,"The loose KTID wins in a fresh index");
  assert.doesNotMatch(await surfaceNames(),/0x44444444\.g1t/);
  await waitFor(async()=>{try{const s=await readSnapshot();return s?.version===3&&s.databases?.length===3;}catch{return false;}},"database snapshot saved");
  const databaseSnapshot=await readSnapshot();
  assert.equal(databaseSnapshot.databases.filter(entry=>entry.descriptor).length,2,"Archive database entries keep their descriptors");
  assert.equal(databaseSnapshot.databases[0].descriptor,undefined,"Loose databases come first in the snapshot");
  const revisionWithDatabases=await readRevision();
  // Re-select unchanged: reuse only, no worker pass, databases from the snapshot.
  await evaluate('document.querySelector("#autolink-status").textContent="";true');
  await evaluate('window.showDirectoryPicker=async()=>window.databaseDir;document.querySelector("#folder-reconnect").click();true');
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Reused 1 archives; no archives changed")'),"database reuse");
  assert.equal(await readRevision(),revisionWithDatabases,"Database reuse does not rewrite the index");
  await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes("Linked 1 texture")'),"automatic linking after reuse");
  assert.match(await surfaceNames(),/0x33333333\.g1t/,"A reopen resolves the same KTID table as a fresh index");
  assert.doesNotMatch(await surfaceNames(),/0x44444444\.g1t/);

  // A version 2 snapshot without databases is upgraded once with a full index.
  await evaluate(`(async()=>{
    const m=await import("./folder-store.js"),store=m.createFolderStore();
    const state=await store.state(),saved=state.record.snapshot;
    const v2=m.folderSnapshot(saved.name,saved.entries,true,saved.archives);
    const result=await store.save(v2,state.record.handle,state.revision);
    if(!result.saved)throw Error("v2 seed failed");
    return true;
  })()`);
  await navigateQuery("?databases=2");
  await waitFor(async()=>{try{return (await readSnapshot())?.version===3&&(await readSnapshot())?.databases?.length===3;}catch{return false;}},"migrated snapshot saved");
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("0x11111111.g1m")).click();document.querySelector("#folder-selection-open").click()');
  await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes("Linked 1 texture")'),"automatic linking after the migration");
  // The object index is persisted, restored on reload, invalidated by the
  // archive fingerprints and removed with the folder data.
  const readObjectIndex=()=>evaluate(`(async()=>{
    const db=await new Promise((res,rej)=>{const r=indexedDB.open("eigetsu-folder-v1",3);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
    const value=await new Promise((res,rej)=>{const tx=db.transaction("folder","readonly");const q=tx.objectStore("folder").get("object-index");q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});
    db.close();
    return value?{version:value.version,folderName:value.folderName,archives:value.archives,objects:value.index?.objects??null,bytes:JSON.stringify(value).length,savedAt:value.savedAt??null}:null;
  })()`);
  const objectSource=()=>evaluate('document.querySelector("#autolink-status").dataset.objectIndex??null');
  const objectRecord=await readObjectIndex();
  assert.ok(objectRecord,"The object index is persisted");
  assert.equal(objectRecord.folderName,"Database game");
  // Mirrors autolink.js OBJECT_INDEX_VERSION: bumped when the retained chain grows.
  assert.equal(objectRecord.version,4);
  assert.ok(objectRecord.objects>0&&objectRecord.bytes>0);
  const revisionWithObjectIndex=await readRevision();
  await navigateQuery("?databases=3");
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="0x11111111.g1m"'),"object index asset restored");
  await waitFor(async()=>{try{return await objectSource()==="restored";}catch{return false;}},"object index restored from storage");
  assert.equal(await readRevision(),revisionWithObjectIndex,"A restore does not rewrite the folder record");
  // A saved index is rejected when its recorded database order differs: the
  // object index resolves duplicate hashes by first match.
  await evaluate(`(async()=>{
    const m=await import("./folder-store.js"),store=m.createFolderStore();
    const record=await store.loadObjectIndex();
    const state=await store.state();
    const result=await store.saveObjectIndex({...record,databaseOrder:[...record.databaseOrder].reverse()},state.revision);
    if(!result.saved)throw Error("reverse seed failed");
    return true;
  })()`);
  await navigateQuery("?databases=7");
  await waitFor(async()=>{try{return await objectSource()==="indexed";}catch{return false;}},"reversed database order forces a rebuild");
  // Editing a loose database file invalidates the saved object index.
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Database game");
    const file=await dir.getFileHandle("0x22222222.ktid");
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(ktidTable({slot:0,object:databaseTextureObject},{slot:1,object:databaseTextureObjectB}).toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();return true;
  })()`);
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Database game");
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(folderSettled,"database folder reselected after a loose database edit");
  await waitFor(async()=>{try{return await objectSource()==="indexed";}catch{return false;}},"loose database edit forces a rebuild");

  // A temporary database read failure is never persisted as a partial index.
  // The record is invalidated by a loose-database edit (not deleted) so the
  // page must rebuild, and a race with a pending save cannot mask the result.
  const recordBeforeFailure=await readObjectIndex();
  // Target the exact FData byte range of the kidsobjdb payload, so only that
  // read is affected no matter what else reads from the archive.
  const databaseDescriptor=((await readSnapshot()).databases.find(entry=>entry.ext==="kidsobjdb")).descriptor;
  const failRead=await send("Page.addScriptToEvaluateOnNewDocument",{source:`{
    const slice = Blob.prototype.slice, arrayBuffer = Blob.prototype.arrayBuffer;
    Blob.prototype.slice = function(start,end,...rest){
      const result = slice.call(this,start,end,...rest);
      try { result.__range = [start,end]; } catch {}
      return result;
    };
    Blob.prototype.arrayBuffer = async function(...args){
      const target = window.__databaseRange;
      if(window.__databaseHook && target && this.__range &&
          this.__range[0] === target[0] && this.__range[1] === target[1]){
        window.__databaseHook = false;
        throw new Error("forced database read failure");
      }
      return arrayBuffer.apply(this,args);
    };
    window.__databaseHook = true;
    window.__databaseRange = [${databaseDescriptor.payload},${databaseDescriptor.payload + databaseDescriptor.raw}];
  }`});
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Database game");
    const file=await dir.getFileHandle("0x22222222.ktid");
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(ktidTable({slot:0,object:databaseTextureObject},{slot:1,object:databaseTextureObjectB},{slot:2,object:databaseTextureObject}).toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();return true;
  })()`);
  await navigateQuery("?databases=4");
  await waitFor(async()=>{try{return await objectSource()==="indexed";}catch{return false;}},"object index built with a failed read");
  await delay(400);

  assert.equal((await readObjectIndex())?.savedAt,recordBeforeFailure.savedAt,"A failed read is not persisted");
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:failRead.identifier});
  await navigateQuery("?databases=5");
  await waitFor(async()=>{try{return await objectSource()==="indexed";}catch{return false;}},"object index rebuilt after the failure");
  await waitFor(async()=>{try{const r=await readObjectIndex();return r&&r.savedAt!==recordBeforeFailure.savedAt;}catch{return false;}},"a later successful build persists");
  // A rejected database read after a folder switch persists nothing under the
  // new folder's identity. The record is invalidated (not deleted) so a build
  // must run while the read is held.
  const recordBeforeSwitch=await readObjectIndex();
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Database game");
    const file=await dir.getFileHandle("0x22222222.ktid");
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(ktidTable({slot:0,object:databaseTextureObject},{slot:1,object:databaseTextureObjectB},{slot:2,object:databaseTextureObject},{slot:3,object:databaseTextureObjectB}).toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();return true;
  })()`);
  const switchDescriptor=((await readSnapshot()).databases.find(entry=>entry.ext==="kidsobjdb")).descriptor;
  const holdDatabase=await send("Page.addScriptToEvaluateOnNewDocument",{source:`{
    const slice = Blob.prototype.slice, arrayBuffer = Blob.prototype.arrayBuffer;
    Blob.prototype.slice = function(start,end,...rest){
      const result = slice.call(this,start,end,...rest);
      try { result.__range = [start,end]; } catch {}
      return result;
    };
    Blob.prototype.arrayBuffer = async function(...args){
      const target = window.__databaseRange;
      if(window.__databaseHook && target && this.__range &&
          this.__range[0] === target[0] && this.__range[1] === target[1]){
        window.__databaseHook = false;
        const mode = await new Promise(resolve => { window.releaseDatabaseRead = resolve; });
        if(mode === "fail") throw new Error("held database read failed");
      }
      return arrayBuffer.apply(this,args);
    };
    window.__databaseHook = true;
    window.__databaseRange = [${switchDescriptor.payload},${switchDescriptor.payload + switchDescriptor.raw}];
  }`});
  await navigateQuery("?databases=6");
  await waitFor(async()=>{try{return await evaluate('typeof window.releaseDatabaseRead==="function"');}catch{return false;}},"held database read");
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Index switch",{create:true});
    const file=await dir.getFileHandle("switch.g1m",{create:true});
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();
    window.switchIndexDir=dir;window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("loose asset")'),"index switch folder indexed");
  await evaluate('window.releaseDatabaseRead("fail");true');
  await delay(700);
  const afterSwitch=await readObjectIndex();
  assert.ok(afterSwitch===null||afterSwitch.folderName===recordBeforeSwitch?.folderName,
    "A rejected read after a folder switch persists nothing for the new folder");
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:holdDatabase.identifier});
  // Reconnect the database folder for the sections that follow.
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Database game");
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(folderSettled,"database folder reconnected after the switch test");

  // A changed archive invalidates the stored index and it is rebuilt.
  const kidsobjdbPayload2=Buffer.concat([kidsobjdbPayload,
    dokRecord("IDOK",{object:0xD0000005,typeInfo:CHAIN.typeModel,props:[{type:4,name:CHAIN.modelData,values:[0xDEADBEEF]}]})]);
  // Keep the _DOK header consistent with the appended record.
  kidsobjdbPayload2.writeUInt32LE(kidsobjdbPayload2.readUInt32LE(16)+1,16);
  kidsobjdbPayload2.writeUInt32LE(kidsobjdbPayload2.length,24);
  const databaseArchive2=fdataArchive([
    {payload:kidsobjdbPayload2,id:0x44444444,type:0x20a6a0bb},
    {payload:ktidTable({slot:0,object:databaseTextureObjectB}),id:databaseKtid,type:0x8e39aa37}
  ]);
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Database game");
    const file=await dir.getFileHandle("data.fdata");
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(databaseArchive2.toString("base64"))}),c=>c.charCodeAt(0)));
    await writer.close();return true;
  })()`);
  await evaluate('window.showDirectoryPicker=async()=>window.databaseDir;document.querySelector("#folder-reconnect").click();true');
  await waitFor(folderSettled,"changed database archive indexed");
  await waitFor(async()=>{try{return await objectSource()==="indexed";}catch{return false;}},"object index rebuilt after an archive change");
  await waitFor(async()=>{try{const r=await readObjectIndex();return r&&r.archives[0].size!==objectRecord.archives[0].size;}catch{return false;}},"object index record follows the new archive");
  // A partial folder index never persists an object index.
  await evaluate('delete document.querySelector("#autolink-status").dataset.objectIndex;true');
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Partial game",{create:true});
    const put=async(name,bytes)=>{
      const file=await dir.getFileHandle(name,{create:true});
      const writer=await file.createWritable();
      await writer.write(bytes);await writer.close();
    };
    await put("data.fdata",Uint8Array.from(atob(${JSON.stringify(databaseArchive.toString("base64"))}),c=>c.charCodeAt(0)));
    await put("bad.fdata",Uint8Array.from([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]));
    await put("partial.g1m",Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0)));
    window.partialDir=dir;window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("models and textures")'),"partial folder indexed");
  await evaluate('[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("partial.g1m")).click()');
  await waitFor(async()=>{try{return await objectSource()==="indexed";}catch{return false;}},"object index built for the partial folder");
  await delay(400);
  assert.notEqual((await readObjectIndex())?.folderName,"Partial game","A partial folder index is never persisted");
  // Reconnect the database folder for the sections that follow.
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Database game");
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(folderSettled,"database folder reconnected after the partial test");

  // Forget removes it with the folder data.
  await evaluate('document.querySelector("#folder-forget").click()');
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed")'),"forget after object index");


  assert.equal(await readObjectIndex(),null,"Forget removes the object index");
  // A save started before Forget cannot recreate the object index: it is held
  // at its IDB open while Forget runs, then released.
  const lateSave=await evaluate(`(async()=>{
    const m=await import("./folder-store.js"),store=m.createFolderStore();
    const record={version:1,folderName:"Race game",archives:[],
      index:{version:1,records:0,objects:0,files:0,bytes:0,skipped:0,truncated:false,reason:null,data:[]},
      savedAt:Date.now()};
    const state=await store.state();
    await store.enable(state.revision);
    const enabled=await store.state();
    const open=IDBFactory.prototype.open,success=Object.getOwnPropertyDescriptor(IDBRequest.prototype,"onsuccess");
    let release,heldOnce=false;
    const held=new Promise(resolve=>{release=resolve;});
    IDBFactory.prototype.open=function(...args){
      const request=open.apply(this,args);
      if(!heldOnce){heldOnce=true;
        Object.defineProperty(request,"onsuccess",{set(handler){success.set.call(request,event=>{release(()=>handler.call(request,event));});}});
      }
      return request;
    };
    try{
      const saving=store.saveObjectIndex(record,enabled.revision);
      await new Promise(resolve=>setTimeout(resolve,50));
      const cleared=await store.clear(enabled.revision);
      (await held)();
      const saved=await saving;
      return {cleared,saved,after:!!(await store.loadObjectIndex())};
    }finally{IDBFactory.prototype.open=open;}
  })()`);
  assert.equal(lateSave.cleared.saved,true);
  assert.equal(lateSave.saved.saved,false,"A save started before Forget is refused");
  assert.equal(lateSave.saved.reason,"forgotten");
  assert.equal(lateSave.after,false,"A late save cannot recreate the object index");
  // Decoded textures are cached by stable identity, and a folder change clears
  // the memory-only cache.
  const cacheStats=()=>evaluate(`(async()=>{const {textureCache}=await import("./texture-cache.js");return textureCache.stats();})()`);
  const openTextureRow=async name=>{
    await evaluate(`document.querySelector("#folder-tab").click();[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes(${JSON.stringify(name)})).click();document.querySelector("#folder-selection-open").click()`);
    await waitFor(()=>evaluate(`document.querySelector("#asset-title").textContent===${JSON.stringify(name)}`),"texture "+name+" opened");
  };
  const cacheBefore=await cacheStats();
  await openTextureRow("0x33333333.g1t");
  await openTextureRow("0x44444444.g1t");
  const cacheMiddle=await cacheStats();
  assert.ok(cacheMiddle.misses>cacheBefore.misses,"Textures decode on first use");
  await openTextureRow("0x33333333.g1t");
  const cacheAfter=await cacheStats();
  assert.equal(cacheAfter.misses,cacheMiddle.misses,"Re-opening a texture decodes nothing new");
  assert.ok(cacheAfter.hits>cacheMiddle.hits,"Re-opening a texture hits the cache");
  assert.equal(cacheAfter.entries,2);
  assert.ok(cacheAfter.bytes>0&&cacheAfter.bytes<=cacheAfter.maxBytes);
  // A folder change clears the cache instead of serving the previous folder.
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle("Database game");
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(folderSettled,"folder reselected for the cache clear");
  const cacheCleared=await cacheStats();
  assert.equal(cacheCleared.entries,0,"A folder change clears the decoded texture cache");
  assert.equal(cacheCleared.bytes,0);
  assert.equal(cacheCleared.hits,cacheAfter.hits,"No cached texture is served after the folder change");

  // No-picker branch (Brave by default): labels say re-selection, the
  // explanation names the limitation, and one viewer click opens the dialog.
  await navigateQuery("?nopicker=seed");
  await ensureRemembering();
  await evaluate(`(async()=>{
    const m=await import("./folder-store.js"),store=m.createFolderStore();
    const state=await store.state();
    const result=await store.save(m.folderSnapshot("Brave game",[
      {key:"saved-1",name:"0x12345678.g1m",ext:"g1m",path:"Brave game/data.fdata",fileId:"12345678"}
    ],true,[]),null,state.revision);
    if(!result.saved)throw Error("seed failed");return true;
  })()`);
  // Shadow the prototype property: a plain assignment can fail silently.
  const noPicker=await send("Page.addScriptToEvaluateOnNewDocument",{source:'Object.defineProperty(window,"showDirectoryPicker",{value:undefined,configurable:true});'});
  await navigateQuery("?nopicker=1");
  assert.equal(await evaluate('document.querySelector("#folder-reconnect").textContent'),"Re-select game folder");
  assert.match(await evaluate('document.querySelector("#folder-storage-status").textContent'),/cannot keep folder access/);
  assert.match(await evaluate('document.querySelector("#folder-why-text").textContent'),/brave:\/\/flags\/#file-system-access-api/);
  assert.equal(await evaluate('document.querySelector("#folder-standard").hidden'),true);
  await waitFor(()=>evaluate('document.querySelector("#library-count").textContent==="1"'),"saved index listed");
  await evaluate('window.pickerClicks=0;document.querySelector("#folder-input").click=()=>{window.pickerClicks++;};document.querySelector("#folder-reconnect").click();true');
  assert.equal(await evaluate("window.pickerClicks"),1,"Exactly one viewer click before the folder dialog");
  // The standard input path always saves the index without a directory handle.
  await evaluate(`(()=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0))],"sample.g1m"));
    const input=document.querySelector("#folder-input");input.files=transfer.files;
    input.dispatchEvent(new Event("change"));return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-storage-status").textContent.includes("cannot keep folder access")'),"handle-less save message");
  const handleless=await evaluate(`(async()=>{const m=await import("./folder-store.js");const s=await m.createFolderStore().state();return {handle:s.record?.handle??null,remember:s.remember,version:s.record?.snapshot?.version??null};})()`);
  assert.deepEqual(handleless,{handle:null,remember:true,version:3});
  await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:noPicker.identifier});

  // A saved mesh-group visibility set survives a page reload: after
  // navigation the same model is reopened and its sets are listed again.
  await send("Page.navigate",{url:viewerOrigin+"/?meshset=1"});
  await waitFor(async()=>{try{return await evaluate('document.querySelector("#folder-tab")?.getAttribute("aria-pressed") === "true"');}catch{return false;}},"viewer reloaded for visibility sets");
  const meshBankReload=g1m({submeshes:[{primitives:[{}]},{primitives:[{}]},{primitives:[{indexCount:0}]}],
    meshGroups:[{name:"Tagged",indices:[0,2]}]}).toString("base64");
  await evaluate(`(()=>{
    const transfer=new DataTransfer(),bytes=Uint8Array.from(atob(${JSON.stringify(meshBankReload)}),c=>c.charCodeAt(0));
    transfer.items.add(new File([bytes],"mesh-controls.g1m"));
    const input=document.querySelector("#file-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="mesh-controls.g1m"'),"mesh model reopened");
  await waitFor(()=>evaluate('document.querySelector("#mesh-group-set-rows").textContent.includes("Only tagged")&&document.querySelector("#mesh-group-set-rows").textContent.includes("Stale")'),"visibility sets survived reload");
  await evaluate('[...document.querySelectorAll("#mesh-group-set-rows .mesh-group-set")].find(row=>row.textContent.includes("Stale")).querySelector("button").click()');
  await waitFor(()=>evaluate('document.querySelector("#mesh-group-set-status").textContent.includes("fingerprint mismatch")'),"incompatible set refused after reload");
  await evaluate('[...document.querySelectorAll("#mesh-group-set-rows .mesh-group-set")].find(row=>row.textContent.includes("Only tagged")).querySelector("button").click()');
  await waitFor(()=>evaluate('document.querySelector("#mesh-group-content .mesh-group-row input").checked===false'),"saved mask applied after reload");
});
