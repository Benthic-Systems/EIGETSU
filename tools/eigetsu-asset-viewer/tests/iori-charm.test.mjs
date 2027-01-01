// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createIoriCharm} from "../src/iori-charm.js";

// Invented Y-up fixture. No imported positions, lengths or units.
const pivot = Object.freeze([1,2,-3]);
const spec = {pivot,length:.25,gravity:9.81};
const down = [0,-1,0];
const distance = (a,b) => Math.hypot(...a.map((x,i) => x-b[i]));
const close = (a,b,tol=1e-10) => assert.ok(distance(a,b)<tol, JSON.stringify({a,b,tol}));
const apply = (m,p) => [0,1,2].map(i => m[i]*p[0]+m[i+4]*p[1]+m[i+8]*p[2]+m[i+12]);
function running(extra={}) {
  const s = createIoriCharm({...spec,...extra});
  s.setMode("running");
  return s;
}

test("default off, exact static rest and private snapshots",() => {
  const input = pivot.slice(), s = createIoriCharm({...spec,pivot:input});
  input.fill(99);
  const off = s.state();
  assert.equal(off.mode,"off");
  assert.deepEqual(s.kick(1,1),off);
  assert.deepEqual(s.step(.05,[1.2,2,-3]),off);
  const rest = s.setMode("running");
  close(rest.matrix,[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
  for (const array of Object.values(s.state())) if (Array.isArray(array)) array.fill(NaN);
  for (let i=0;i<600;i++) s.step(1/144);
  assert.deepEqual(s.state(),rest);
  assert.deepEqual(rest.anchor,pivot);
});

test("gravity reverses the swing, damping dissipates motion and converges to exact rest",() => {
  const damped = running(), free = running({damping:0}), rest = damped.state();
  for (const s of [damped,free]) s.kick(1,0);
  const energy = ({velocity,direction}) => .5*Math.hypot(...velocity)**2 + spec.gravity/spec.length*(1+direction[1]);
  let reversed = false;
  for (let i=0;i<120;i++) {
    free.step(1/120);
    if (damped.step(1/120).direction[0]<0) reversed = true;
  }
  assert.ok(reversed);
  assert.ok(energy(free.state())>.4);
  assert.ok(energy(damped.state())<.1*energy(free.state()));
  for (let i=0;i<900;i++) damped.step(1/60);
  assert.deepEqual(damped.state(),rest);
});

test("rigid 3D transform pins the pivot and clamps the cone and speed under sustained input",() => {
  const limitRadians = .22, s = running({limitRadians,damping:0});
  const end = [1,1.75,-3], other = [1.1,1.8,-2.9];
  let hit = false;
  for (let i=1;i<=2500;i++) {
    s.kick(1e8,1e8);
    const anchor = [1+.1*Math.sin(i*.11),2+.05*Math.cos(i*.09),-3+.2*Math.sin(i*.05)];
    const {direction,velocity,matrix} = s.step(i%2 ? 1/50 : 1/175,anchor);
    assert.ok(matrix.every(Number.isFinite));
    assert.ok(Math.abs(Math.hypot(...direction)-1)<1e-12);
    assert.ok(Math.hypot(...velocity)<=12+1e-10);
    assert.ok(Math.abs(direction.reduce((sum,x,i)=>sum+x*velocity[i],0))<1e-10);
    assert.ok(-direction[1]>=Math.cos(limitRadians)-1e-12);
    if (Math.abs(-direction[1]-Math.cos(limitRadians))<1e-10) hit = true;
    close(apply(matrix,pivot),anchor);
    close(apply(matrix,end),anchor.map((x,i) => x+spec.length*direction[i]));
    assert.ok(Math.abs(distance(apply(matrix,end),apply(matrix,other))-distance(end,other))<1e-10);
  }
  assert.ok(hit);
});

test("same clock under split, variable and substep deltas for the same linear hilt path",() => {
  function trace(frames) {
    const s = running();
    s.kick(.5,-.75);
    let t = 0;
    for (const dt of frames) {
      t += dt;
      s.step(dt,[1+.25*t,2+.1*t,-3+.2*t]);
    }
    return s.state();
  }
  const reference = trace(Array(120).fill(1/120));
  for (const frames of [24,30,60,144,240].map(fps => Array(fps).fill(1/fps))
      .concat([Array.from({length:10},() => [.002,.067,.031]).flat()])) {
    const actual = trace(frames);
    close(actual.direction,reference.direction);
    close(actual.velocity,reference.velocity);
    close(actual.matrix,reference.matrix);
  }
});

test("hilt acceleration produces lag, then settles at the displaced hilt",() => {
  const s = running(), moved = [1.01,2,-3.01];
  const frame = s.step(1/120,moved);
  assert.ok(frame.direction[0]<0 && frame.direction[2]>0);
  for (let i=0;i<100;i++) s.step(.15,moved);
  assert.deepEqual(s.state().direction,down);
  close(apply(s.state().matrix,pivot),moved);
});

test("pause discards elapsed time, off restores authored placement, reset clears history",() => {
  const s = running(), control = running(), moved = [1.1,2,-3];
  for (const item of [s,control]) { item.kick(.6,.4); item.step(1/60); }
  const paused = s.setMode("paused");
  assert.deepEqual(s.step(300),paused);
  assert.deepEqual(s.kick(1,1),paused);
  assert.deepEqual(s.step(.2,moved).direction,paused.direction);
  s.setMode("running");
  close(s.step(.05).direction,control.step(.05).direction);
  assert.deepEqual(s.reset(),running().state());
  s.step(.015,moved);
  assert.deepEqual(s.setMode("off"),createIoriCharm(spec).state());
});

test("long interruptions, teleports and instantaneous repositioning rebase without recoil",() => {
  for (const [seconds,x] of [[Number.MAX_VALUE,1.1],[.201,1.1],[.01,2],[0,1.2]]) {
    const s = running(), anchor = [x,2,-3];
    s.kick(1,-1);
    s.step(.017);
    const rest = s.step(seconds,anchor);
    assert.deepEqual(rest.direction,down);
    assert.deepEqual(rest.velocity,[0,0,0]);
    assert.deepEqual(rest.anchor,anchor);
    assert.deepEqual(s.step(.1),rest);
  }
});

test("rejects malformed inputs before changing state or starting work",() => {
  for (const pivot of [null,[],[1,2],[1,2,Infinity],[NaN,1,2],Array(3),[0,1,1e12],["0",1,2]])
    assert.throws(() => createIoriCharm({...spec,pivot}),TypeError);
  for (const invalid of [{length:0},{length:1e-8},{length:NaN},{gravity:1e6},{gravity:0},
    {gravity:Infinity},{damping:-1},{damping:31},{limitRadians:2},{limitRadians:0}])
    assert.throws(() => createIoriCharm({...spec,...invalid}),RangeError);
  const s = running(), before = s.state();
  for (const dt of [-1,NaN,Infinity,"1",null]) assert.throws(() => s.step(dt),RangeError);
  assert.throws(() => s.reset([1,2,NaN]),TypeError);
  assert.throws(() => s.step(.1,[0,Infinity,0]),TypeError);
  assert.throws(() => s.setMode(true),TypeError);
  assert.throws(() => s.kick(NaN,0),TypeError);
  assert.deepEqual(s.state(),before);
});
