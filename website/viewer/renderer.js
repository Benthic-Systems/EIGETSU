// SPDX-License-Identifier: GPL-3.0-only
import {computeNormals} from "./formats.js";

function shader(gl,type,source) {
  const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(gl,vs,fs) {
  const p=gl.createProgram(),a=shader(gl,gl.VERTEX_SHADER,vs),b=shader(gl,gl.FRAGMENT_SHADER,fs);
  gl.attachShader(p,a);gl.attachShader(p,b);gl.linkProgram(p);gl.deleteShader(a);gl.deleteShader(b);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
  return p;
}
const VERT = [
  "#version 300 es","in vec3 aPosition; in vec3 aNormal; in vec2 aUV;",
  "uniform mat4 uVP; uniform vec3 uCenter; uniform float uScale;",
  "out vec3 vNormal; out vec2 vUV;",
  "void main(){vNormal=aNormal;vUV=aUV;gl_Position=uVP*vec4((aPosition-uCenter)*uScale,1.0);}"
].join("\n");
const FRAG = [
  "#version 300 es","precision highp float;",
  "in vec3 vNormal; in vec2 vUV; uniform vec4 uColor; uniform bool uFlat; uniform bool uTextured; uniform bool uDemo;",
  "uniform sampler2D uMap; out vec4 color;",
  "void main(){ if(uFlat){color=uColor;return;}",
  "vec4 base=uTextured?texture(uMap,vUV)*uColor:uColor;",
  "if(uTextured && base.a<0.1)discard;",
  "vec3 n=normalize(vNormal); if(!gl_FrontFacing)n=-n;",
  "float l=0.34+0.49*max(dot(n,normalize(vec3(0.5,0.85,0.6))),0.0)+0.17*max(dot(n,normalize(vec3(-0.8,0.3,-0.6))),0.0);",
  "if(uDemo)l=0.43+0.50*max(dot(n,normalize(vec3(0.5,0.85,0.6))),0.0)+0.22*max(dot(n,normalize(vec3(-0.8,0.3,-0.6))),0.0);",
  "color=vec4(base.rgb*l,base.a);}"
].join("\n");
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>{const l=Math.hypot(...a)||1;return a.map(x=>x/l);};
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
function multiply(a,b) {
  const c=new Float32Array(16);
  for(let j=0;j<4;j++)for(let i=0;i<4;i++)for(let k=0;k<4;k++)c[j*4+i]+=a[k*4+i]*b[j*4+k];
  return c;
}
function perspective(aspect) {
  const f=1/Math.tan(Math.PI/8),n=.02,far=100;
  return new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+n)/(n-far),-1, 0,0,2*far*n/(n-far),0]);
}
function lookAt(eye,target) {
  const z=norm(sub(eye,target)),x=norm(cross([0,1,0],z)),y=cross(z,x);
  return new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1]);
}
function bounds(meshes) {
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const m of meshes)for(let i=0;i<m.positions.length;i++) {
    const a=i%3,x=m.positions[i];lo[a]=Math.min(lo[a],x);hi[a]=Math.max(hi[a],x);
  }
  if(!Number.isFinite(lo[0]))return {center:[0,0,0],scale:1};
  return {center:lo.map((x,i)=>(x+hi[i])/2),scale:2/(Math.max(...hi.map((x,i)=>x-lo[i]))||1)};
}
export class ModelViewport {
  constructor(canvas) {
    this.canvas=canvas;this.gl=canvas.getContext("webgl2",{alpha:true,antialias:true});
    if(!this.gl)throw new Error("WebGL 2 is unavailable in this browser.");
    const gl=this.gl;this.prog=program(gl,VERT,FRAG);this.meshes=[];this.grid=true;this.wire=false;
    this.selected=-1;this.texture=null;this.box={center:[0,0,0],scale:1};this.frame=0;
    this.loc={};for(const key of ["uVP","uCenter","uScale","uColor","uFlat","uTextured","uDemo","uMap"])
      this.loc[key]=gl.getUniformLocation(this.prog,key);
    this.attrs=["aPosition","aNormal","aUV"].map(x=>gl.getAttribLocation(this.prog,x));
    this.gridMesh=this.makeGrid();this.reset();this.bind();
    new ResizeObserver(()=>this.request()).observe(canvas);
  }
  buffer(target,data) {
    const gl=this.gl,b=gl.createBuffer();gl.bindBuffer(target,b);gl.bufferData(target,data,gl.STATIC_DRAW);
    if(!b||gl.getError()!==gl.NO_ERROR){gl.deleteBuffer(b);throw new Error("The GPU could not allocate this model buffer.");}
    return b;
  }
  upload(m) {
    const gl=this.gl, vao=gl.createVertexArray();gl.bindVertexArray(vao);
    const bufs=[this.buffer(gl.ARRAY_BUFFER,m.positions),this.buffer(gl.ARRAY_BUFFER,m.normals),
      this.buffer(gl.ARRAY_BUFFER,m.uvs||new Float32Array(m.positions.length/3*2))];
    for(let i=0;i<3;i++){gl.bindBuffer(gl.ARRAY_BUFFER,bufs[i]);gl.enableVertexAttribArray(this.attrs[i]);gl.vertexAttribPointer(this.attrs[i],i===2?2:3,gl.FLOAT,false,0,0);}
    const ib=this.buffer(gl.ELEMENT_ARRAY_BUFFER,m.indices);
    gl.bindVertexArray(null);
    return {vao,bufs,ib,lb:null,indices:m.indices,count:m.indices.length,color:m.color||[.72,.78,.82,1],index:m.index,hasUV:m.hasUV};
  }
  wireBuffer(m) {
    if(m.lb)return;
    const gl=this.gl,lines=new Uint32Array(m.indices.length*2);
    for(let i=0,j=0;i<m.indices.length;i+=3){const a=m.indices[i],b=m.indices[i+1],c=m.indices[i+2];lines.set([a,b,b,c,c,a],j);j+=6;}
    m.lb=this.buffer(gl.ELEMENT_ARRAY_BUFFER,lines);m.lineCount=lines.length;
  }
  makeGrid() {
    const p=[],n=[],uv=[];
    for(let i=-10;i<=10;i++) {
      const x=i*.2;p.push(-2,-1.08,x,2,-1.08,x,x,-1.08,-2,x,-1.08,2);
      n.push(0,1,0,0,1,0,0,1,0,0,1,0);uv.push(0,0,0,0,0,0,0,0);
    }
    const gl=this.gl,vao=gl.createVertexArray();gl.bindVertexArray(vao);
    const bufs=[this.buffer(gl.ARRAY_BUFFER,new Float32Array(p)),this.buffer(gl.ARRAY_BUFFER,new Float32Array(n)),this.buffer(gl.ARRAY_BUFFER,new Float32Array(uv))];
    for(let i=0;i<3;i++){gl.bindBuffer(gl.ARRAY_BUFFER,bufs[i]);gl.enableVertexAttribArray(this.attrs[i]);gl.vertexAttribPointer(this.attrs[i],i===2?2:3,gl.FLOAT,false,0,0);}
    gl.bindVertexArray(null);return {vao,bufs,count:p.length/3};
  }
  clearMeshes() {
    const gl=this.gl;for(const m of this.meshes){gl.deleteVertexArray(m.vao);for(const b of m.bufs)gl.deleteBuffer(b);gl.deleteBuffer(m.ib);gl.deleteBuffer(m.lb);}
    this.meshes=[];
  }
  setModel(meshes,{demo=false}={}) {
    this.clearMeshes();
    try{for(const m of meshes)this.meshes.push(this.upload(m));}
    catch(e){this.clearMeshes();throw e;}
    this.modelMeshes=meshes;this.fullBox=bounds(meshes);this.box=this.fullBox;
    this.meshBounds=new Map();this.selected=-1;this.demoFrame=demo;this.reset();
  }
  selectSubmesh(index) {
    if(!Number.isInteger(index)||!this.modelMeshes)return false;
    if(index===-1)this.box=this.fullBox;
    else {
      const mesh=this.modelMeshes.find(m=>m.index===index);
      if(!mesh)return false;
      if(!this.meshBounds.has(index))this.meshBounds.set(index,bounds([mesh]));
      this.box=this.meshBounds.get(index);
    }
    // Keep the orbit angle while framing the selected geometry.
    this.selected=index;this.distance=this.demoFrame&&index===-1?4.25/1.2:4.25;this.pan=[0,0,0];this.request();
    return true;
  }
  setTexture(image) {
    const gl=this.gl;if(this.texture){gl.deleteTexture(this.texture);this.texture=null;}
    if(image?.rgba) {
      const max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
      if(image.width>max||image.height>max)throw new Error("Texture exceeds this GPU's size limit.");
      this.texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,image.rgba);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);
      if(!this.texture||gl.getError()!==gl.NO_ERROR){gl.deleteTexture(this.texture);this.texture=null;throw new Error("The GPU could not upload this texture.");}
    }this.request();
  }
  reset() {this.yaw=.65;this.pitch=.32;this.distance=this.demoFrame?4.25/1.2:4.25;this.pan=[0,0,0];this.request();}
  request() {if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.draw();});}
  draw() {
    const gl=this.gl,c=this.canvas;if(!c.clientWidth||!c.clientHeight)return;
    const dpr=Math.min(devicePixelRatio||1,2),w=Math.round(c.clientWidth*dpr),h=Math.round(c.clientHeight*dpr);
    if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
    gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.useProgram(this.prog);
    // Keep the demo in frame on portrait canvases, including after a resize.
    const distance=this.distance/(this.demoFrame?Math.min(1,w/h):1);
    const cp=Math.cos(this.pitch),eye=[this.pan[0]+distance*Math.sin(this.yaw)*cp,
      this.pan[1]+distance*Math.sin(this.pitch),this.pan[2]+distance*Math.cos(this.yaw)*cp];
    const vp=multiply(perspective(w/h),lookAt(eye,this.pan)),l=this.loc;
    gl.uniformMatrix4fv(l.uVP,false,vp);gl.uniform1i(l.uMap,0);gl.uniform1i(l.uDemo,this.demoFrame?1:0);
    if(this.grid) {
      gl.uniform3f(l.uCenter,0,0,0);gl.uniform1f(l.uScale,1);gl.uniform1i(l.uFlat,1);gl.uniform1i(l.uTextured,0);
      if(this.demoFrame)gl.uniform4f(l.uColor,.22,.27,.35,1);else gl.uniform4f(l.uColor,.29,.35,.46,1);
      gl.bindVertexArray(this.gridMesh.vao);gl.drawArrays(gl.LINES,0,this.gridMesh.count);
    }
    gl.uniform3fv(l.uCenter,this.box.center);gl.uniform1f(l.uScale,this.box.scale);
    for(const m of this.meshes) {
      if(this.selected>=0 && m.index!==this.selected)continue;
      gl.bindVertexArray(m.vao);gl.uniform1i(l.uFlat,this.wire?1:0);
      const textured=!this.wire&&!!this.texture&&!!m.hasUV;
      gl.uniform1i(l.uTextured,textured?1:0);
      gl.uniform4fv(l.uColor,this.wire?[.73,.63,.73,1]:textured?[1,1,1,1]:m.color);
      if(this.wire)this.wireBuffer(m);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.wire?m.lb:m.ib);
      gl.drawElements(this.wire?gl.LINES:gl.TRIANGLES,this.wire?m.lineCount:m.count,gl.UNSIGNED_INT,0);
    }
    gl.bindVertexArray(null);
  }
  bind() {
    const c=this.canvas,pointers=new Map();
    const panBy=(dx,dy)=>{
      const right=[Math.cos(this.yaw),0,-Math.sin(this.yaw)],scale=this.distance*.0015;
      for(let i=0;i<3;i++)this.pan[i]-=right[i]*dx*scale;
      this.pan[1]+=dy*scale;
    };
    const touchPair=()=>{
      const [a,b]=pointers.values();
      return {distance:Math.hypot(a.x-b.x,a.y-b.y),x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    };
    c.addEventListener("contextmenu",e=>e.preventDefault());
    c.addEventListener("pointerdown",e=>{
      const type=e.pointerType||"mouse";
      if(pointers.size&&(type!=="touch"||pointers.size>=2||[...pointers.values()].some(p=>p.type!=="touch")))return;
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,type,pan:e.button===2||e.shiftKey});
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove",e=>{
      const p=pointers.get(e.pointerId);if(!p)return;
      if(pointers.size===2&&p.type==="touch"){
        const before=touchPair();p.x=e.clientX;p.y=e.clientY;
        const after=touchPair();
        if(before.distance>0&&after.distance>0)
          this.distance=Math.max(.35,Math.min(35,this.distance*before.distance/after.distance));
        panBy(after.x-before.x,after.y-before.y);
      }else{
        const dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;
        if(p.pan||e.shiftKey)panBy(dx,dy);
        else{this.yaw-=dx*.009;this.pitch=Math.max(-1.5,Math.min(1.5,this.pitch+dy*.009));}
      }
      this.request();
    });
    for(const name of ["pointerup","pointercancel","lostpointercapture"])
      c.addEventListener(name,e=>{pointers.delete(e.pointerId);});
    c.addEventListener("wheel",e=>{e.preventDefault();this.distance=Math.max(.35,Math.min(35,this.distance*Math.exp(e.deltaY*.001)));this.request();},{passive:false});
    c.addEventListener("dblclick",()=>this.reset());
    c.addEventListener("keydown",e=>{
      if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","+","-","f","F"].includes(e.key))e.preventDefault();else return;
      if(e.key==="f"||e.key==="F")this.reset();
      else if(e.key==="+")this.distance=Math.max(.35,this.distance*.9);
      else if(e.key==="-")this.distance=Math.min(35,this.distance*1.1);
      else if(e.key==="ArrowLeft")this.yaw-=.1;
      else if(e.key==="ArrowRight")this.yaw+=.1;
      else this.pitch=Math.max(-1.5,Math.min(1.5,this.pitch+(e.key==="ArrowUp"?.1:-.1)));
      this.request();
    });
  }
}

// Decode a BC7 mip via the optional WebGL BPTC extension into ordinary RGBA.
export function decodeBC7(image) {
  const canvas=document.createElement("canvas"),gl=canvas.getContext("webgl2",{antialias:false});
  if(!gl)throw new Error("BC7 requires WebGL 2.");
  let p=null,src=null,dst=null,fb=null;
  try {
  const ext=gl.getExtension("EXT_texture_compression_bptc");
  if(!ext)throw new Error("BC7 requires the WebGL BPTC extension on this device.");
  if(image.width>gl.getParameter(gl.MAX_TEXTURE_SIZE)||image.height>gl.getParameter(gl.MAX_TEXTURE_SIZE))
    throw new Error("Texture exceeds the GPU limit.");
  p=program(gl,[
    "#version 300 es","out vec2 uv; void main(){",
    "vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=p;gl_Position=vec4(p*2.0-1.0,0,1);}"].join("\n"),
    ["#version 300 es","precision highp float; in vec2 uv; uniform sampler2D tex; out vec4 color; void main(){color=texture(tex,uv);}"].join("\n"));
  src=gl.createTexture();dst=gl.createTexture();fb=gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D,dst);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,dst,0);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error("BC7 framebuffer unavailable.");
    gl.bindTexture(gl.TEXTURE_2D,src);
    gl.compressedTexImage2D(gl.TEXTURE_2D,0,ext.COMPRESSED_RGBA_BPTC_UNORM_EXT,image.width,image.height,0,image.compressed);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    if(gl.getError()!==gl.NO_ERROR)throw new Error("GPU rejected this BC7 texture.");
    gl.viewport(0,0,image.width,image.height);gl.useProgram(p);gl.uniform1i(gl.getUniformLocation(p,"tex"),0);
    gl.drawArrays(gl.TRIANGLES,0,3);const rgba=new Uint8ClampedArray(image.width*image.height*4);
    gl.readPixels(0,0,image.width,image.height,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    if(gl.getError()!==gl.NO_ERROR)throw new Error("BC7 readback failed.");
    return {...image,rgba};
  } finally {
    gl.deleteTexture(src);gl.deleteTexture(dst);gl.deleteFramebuffer(fb);gl.deleteProgram(p);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
