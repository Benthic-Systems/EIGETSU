// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import * as motionTools from "../src/motion.js";
import {bindPoseMap,computeWorlds} from "../src/skeleton.js";

const {blendPoses,slerpRotation}=motionTools;

const close=(a,b,eps=1e-6)=>a.every((x,i)=>Math.abs(x-b[i])<eps);

test("slerpRotation interpolates halfway between rotations",()=>{
  const mid=slerpRotation([0,0,0,1],[0,0,Math.SQRT1_2,Math.SQRT1_2],0.5);
  assert.ok(close(mid,[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]));
});

test("slerpRotation takes the shortest arc",()=>{
  assert.ok(close(slerpRotation([0,0,0,1],[0,0,0,-1],0.5),[0,0,0,1]));
});

test("slerpRotation is exact at the endpoints and stays normalized near parallel",()=>{
  const b=[0,0,Math.SQRT1_2,Math.SQRT1_2];
  assert.deepEqual(slerpRotation([0,0,0,1],b,0),[0,0,0,1]);
  assert.ok(close(slerpRotation([0,0,0,1],b,1),b));
  const near=[1e-4,0,0,Math.sqrt(1-1e-8)], mid=slerpRotation([0,0,0,1],near,0.5);
  assert.ok(Math.abs(Math.hypot(...mid)-1)<1e-12);
});

test("blendPoses keeps the endpoints and clamps the weight",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1],translation:[1,2,3]}]]);
  const b=new Map([[0,{rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[3,4,5]}]]);
  assert.deepEqual(blendPoses(a,b,0).get(0).translation,[1,2,3]);
  assert.deepEqual(blendPoses(a,b,1).get(0).translation,[3,4,5]);
  assert.deepEqual(blendPoses(a,b,5).get(0).translation,[3,4,5]);
  assert.deepEqual(blendPoses(a,b,-1).get(0).translation,[1,2,3]);
  assert.deepEqual(blendPoses(a,b,NaN).get(0).translation,[1,2,3]);
  assert.deepEqual(blendPoses(a,b,Infinity).get(0).translation,[3,4,5]);
});

test("blendPoses interpolates translation, scale and rotation",()=>{
  const a=new Map([[2,{rotation:[0,0,0,1],translation:[0,0,0],scale:[1,1,1]}]]);
  const b=new Map([[2,{rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[2,4,6],scale:[3,3,3]}]]);
  const mid=blendPoses(a,b,0.5).get(2);
  assert.deepEqual(mid.translation,[1,2,3]);
  assert.deepEqual(mid.scale,[2,2,2]);
  assert.ok(close(mid.rotation,[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]));
});

test("blendPoses fades a bone missing from one pose toward its bind TRS",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1],translation:[4,0,0],scale:[3,3,3]}]]);
  const base=new Map([[0,{rotation:[0,0,0,1],translation:[2,0,0],scale:[2,2,2]}]]);
  const mid=blendPoses(a,new Map(),0.5,base).get(0);
  assert.deepEqual(mid.translation,[3,0,0]);
  assert.deepEqual(mid.scale,[2.5,2.5,2.5]);
  assert.ok(close(mid.rotation,[0,0,0,1]));
});

test("blendPoses falls back to identity without a base",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1],translation:[2,0,0],scale:[2,2,2]}]]);
  const mid=blendPoses(a,new Map(),0.5).get(0);
  assert.deepEqual(mid.translation,[1,0,0]);
  assert.deepEqual(mid.scale,[1.5,1.5,1.5]);
  assert.ok(close(mid.rotation,[0,0,0,1]));
});

test("blendPoses includes bones present in only one pose",()=>{
  const out=blendPoses(new Map(),new Map([[3,{translation:[6,0,0]}]]),1);
  assert.deepEqual(out.get(3).translation,[6,0,0]);
});

test("blendPoses is symmetric and never mutates its inputs",()=>{
  const a={rotation:[0,0,0,1],translation:[1,2,3]}, b={rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[3,4,5]};
  const first=new Map([[7,a]]), second=new Map([[7,b]]);
  const snapshot=JSON.stringify([...first.entries()]);
  const forward=blendPoses(first,second,0.3).get(7), backward=blendPoses(second,first,0.7).get(7);
  assert.ok(close(forward.rotation,backward.rotation,1e-9));
  assert.deepEqual(forward.translation,backward.translation);
  assert.equal(JSON.stringify([...first.entries()]),snapshot);
});

test("blendPoses fades rotation toward a non-identity base",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1]}]]);
  const base=new Map([[0,{rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2]}]]);
  assert.ok(close(blendPoses(a,new Map(),1,base).get(0).rotation,[0,0,Math.SQRT1_2,Math.SQRT1_2]));
  const mid=blendPoses(a,new Map(),0.5,base).get(0).rotation;
  assert.ok(close(mid,[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]));
});

test("blending toward the bind pose reproduces the bind world transforms",()=>{
  // The bind rotation is non-identity, so a convention mismatch would show.
  const joints=[
    {parent:-1,rotation:[0,0,0,1],translation:[10,0,0],scale:[1,1,1]},
    {parent:0,rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[1,0,0],scale:[2,2,2]}
  ];
  const bind=bindPoseMap({joints});
  const pose=new Map([[1,{rotation:[0,0,0,1],translation:[4,0,0]}]]);
  const blended=blendPoses(pose,new Map(),1,bind);
  const expected=computeWorlds(joints,new Map()), actual=computeWorlds(joints,blended);
  assert.equal(actual.length,expected.length);
  for(let i=0;i<expected.length;i++)
    for(let k=0;k<16;k++)
      assert.ok(Math.abs(actual[i][k]-expected[i][k])<1e-5,"joint "+i+" element "+k);
});

test("blendFrame uses elapsed time across frame rates and holds the target endpoint",()=>{
  const {blendFrame}=motionTools;
  assert.equal(blendFrame(15,30,60,90),30);
  assert.equal(blendFrame(15,60,30,90),7.5);
  assert.equal(blendFrame(15,30,30,90),15);
  assert.equal(blendFrame(50,30,60,90),90);
  assert.equal(blendFrame(-1,30,60,90),0);
  assert.equal(blendFrame(15,0,60,90),0);
  assert.equal(blendFrame(15,30,NaN,90),0);
  assert.equal(blendFrame(15,30,60,-1),0);
});

test("reconcileBlendSelection clears invalid or reset state and preserves valid choices",()=>{
  const {reconcileBlendSelection}=motionTools;
  const cleared={selection:-1,weight:0};
  assert.deepEqual(reconcileBlendSelection(-1,1,0.65,3),cleared);
  assert.deepEqual(reconcileBlendSelection(0,-1,0.65,3),cleared);
  assert.deepEqual(reconcileBlendSelection(1,1,0.65,3),cleared);
  assert.deepEqual(reconcileBlendSelection(0,3,0.65,3),cleared);
  assert.deepEqual(reconcileBlendSelection(0,1,0.65,3,true),cleared);
  assert.deepEqual(reconcileBlendSelection(0,1,0.65,3),{selection:1,weight:0.65});
});

// Exercise the production motion controls with a minimal DOM and synthetic
// clips. The rest of the viewer requires WebGL and browser file APIs.
function motionControls(customClips){
  const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
  const start=app.indexOf("// Motion playback:");
  const end=app.indexOf("// ---- Motion discovery",start);
  const events=app.indexOf('$("motion-clear").addEventListener',end);
  const eventsEnd=app.indexOf("let dragDepth=",events);
  assert.ok(start>=0&&end>start&&events>end&&eventsEnd>events);
  const elements=new Map(), notices=[];
  function $(id){
    if(!elements.has(id))elements.set(id,{
      value:"",textContent:"",disabled:false,dataset:{},handlers:new Map(),
      setAttribute(){},replaceChildren(...children){this.children=children;},
      append(...children){this.children=(this.children??[]).concat(children);},
      addEventListener(type,fn){this.handlers.set(type,fn);}
    });
    return elements.get(id);
  }
  const skeleton={mapping:[0],joints:[{
    parent:-1,rotation:[0,0,0,1],translation:[0,0,0],scale:[1,1,1]
  }]};
  let pose=null,camera=null,raf=null;
  const viewport={skeleton,setPose(value){pose=value;return true;},
    cameraOverride:null,setCameraOverride(value){this.cameraOverride=camera=value;}};
  function clip(fps,length){
    const zero=[0,0,0];
    return {fps,length,bones:[{boneId:0,tracks:[{
      channel:1,frames:[0,length],coefs:[
        [zero,[length,0,0],zero,zero],[[length,0,0],zero,zero,zero]
      ]
    }]}]};
  }
  const clips=customClips??[clip(30,60),clip(60,90),clip(24,48)];
  function file(index){
    return {name:`${index}.g2a`,size:5,
      async arrayBuffer(){return Uint8Array.from([95,65,50,71,index]).buffer;}};
  }
  // The sliced motion block calls the C2 anchor refresh; it is a no-op here.
  const context={...motionTools,studioMode:false,bindPoseMap,$,viewport,updateClothAnchoring(){},
    animatableKind:kind=>kind==="model"||kind==="model-pack",
    selected:()=>({kind:"model",data:{skeleton}}),
    option:(value,label)=>({value:String(value),label}),
    node:(tag,text,cls)=>({tag,text,cls,children:[],append(...items){this.children.push(...items);}}),
    parseMotion:bytes=>clips[new Uint8Array(bytes)[4]],
    estimateMotionBytes:()=>1,sessionUsage:()=>0,
    MAX_FILE:1024,MAX_FILES:32,MAX_SESSION:1024,
    notice:message=>notices.push(message),cancelAnimationFrame(){},requestAnimationFrame:fn=>{raf=fn;return 1;}
  };
  const controls=runInNewContext(app.slice(start,end)+app.slice(events,eventsEnd)+"\n;({openMotions})",context);
  function input(id,value,type="change"){
    const el=$(id);el.value=String(value);
    const handler=el.handlers.get(type);assert.ok(handler,`${id} ${type}`);
    handler({target:el});
  }
  return {$,input,file,open:controls.openMotions,pose:()=>pose,camera:()=>camera,tick:now=>raf?.(now),notices};
}

test("motion controls sample the second clip at its own frame rate and clamp its end",async()=>{
  const ui=motionControls();
  await ui.open([ui.file(0),ui.file(1)]);
  ui.input("motion-select",0);
  ui.input("motion-blend-select",1);
  ui.input("motion-blend",100,"input");
  ui.input("motion-time",15,"input");
  assert.equal(ui.pose().get(0).translation[0],30);
  ui.input("motion-time",50,"input");
  assert.equal(ui.pose().get(0).translation[0],90);
  ui.input("motion-select",1);
  ui.input("motion-blend-select",0);
  ui.input("motion-blend",100,"input");
  ui.input("motion-time",15,"input");
  assert.equal(ui.pose().get(0).translation[0],7.5);
  assert.deepEqual(ui.notices,[]);
});

test("motion controls clear the target and weight when primary is None or a clip loads",async()=>{
  const ui=motionControls();
  await ui.open([ui.file(0),ui.file(1)]);
  ui.input("motion-select",0);
  ui.input("motion-blend-select",1);
  ui.input("motion-blend",65,"input");
  ui.input("motion-select","");
  assert.equal(ui.$("motion-blend-select").value,"");
  assert.equal(ui.$("motion-blend").value,"0");
  assert.equal(ui.$("motion-blend").disabled,true);
  ui.input("motion-select",0);
  assert.equal(ui.$("motion-blend-select").value,"");
  ui.input("motion-blend-select",1);
  ui.input("motion-blend",65,"input");
  await ui.open([ui.file(2)]);
  assert.equal(ui.$("motion-select").value,"2");
  assert.equal(ui.$("motion-blend-select").value,"");
  assert.equal(ui.$("motion-blend").value,"0");
  ui.input("motion-blend-select",1);
  assert.equal(ui.$("motion-blend").value,"0");
  assert.deepEqual(ui.notices,[]);
});

// A synthetic camera track: nine channels, eye x ramps 10 -> 20 over 60 frames.
function cameraClip(){
  const first=[10,20,30,40,50,60,0,Math.PI/4,1], zero=first.map(()=>0);
  const slope=first.map((_,i)=>i===0?10:0);
  return {fps:60,length:60,duration:1,bones:[],cameraTracks:[{
    channel:3,frames:Float64Array.of(0,60),
    coefs:[[first,slope,zero,zero],[first.map((x,i)=>i===0?20:x),zero,zero,zero]],
    channels:9,keyCount:18,componentKeyCounts:Array(9).fill(2)
  }]};
}

test("motion controls drive the viewport camera from a camera track and restore it",async()=>{
  const ui=motionControls([cameraClip(),{
    fps:60,length:90,bones:[{boneId:0,tracks:[{channel:1,frames:[0,90],coefs:[
      [[0,0,0],[90,0,0],[0,0,0],[0,0,0]],[[90,0,0],[0,0,0],[0,0,0],[0,0,0]]
    ]}]}]
  }]);
  await ui.open([ui.file(0)]);
  assert.deepEqual(ui.camera().eye,[10,20,30]);
  assert.deepEqual(ui.camera().at,[40,50,60]);
  assert.equal(ui.camera().fov,Math.PI/4);
  // The camera clip is listed read-only with channel and key counts.
  assert.equal(ui.$("motion-camera-panel").hidden,false);
  assert.match(ui.$("motion-camera-list").children[0].children[0].text,/9 channels/);
  assert.match(ui.$("motion-camera-list").children[0].children[0].text,/18 keys/);
  // Toggling the camera motion off restores the orbit.
  ui.$("motion-camera").checked=false;
  ui.$("motion-camera").handlers.get("change")();
  assert.equal(ui.camera(),null);
  ui.$("motion-camera").checked=true;
  ui.$("motion-camera").handlers.get("change")();
  assert.deepEqual(ui.camera().eye,[10,20,30]);
  // Playback samples the cubic and restores the orbit when the clip ends.
  ui.$("motion-loop").checked=false;
  ui.$("motion-play").handlers.get("click")();
  ui.tick(1);ui.tick(501);
  assert.deepEqual(ui.camera().eye,[15,20,30]);
  ui.tick(1001);
  assert.equal(ui.camera(),null);
  // Re-selecting previews frame 0 again; clearing the motion restores the orbit.
  ui.input("motion-select",0);
  assert.deepEqual(ui.camera().eye,[10,20,30]);
  ui.input("motion-select","");
  assert.equal(ui.camera(),null);
  assert.deepEqual(ui.notices,[]);
});
