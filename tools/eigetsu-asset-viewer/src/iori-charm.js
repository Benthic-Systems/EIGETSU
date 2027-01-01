// SPDX-License-Identifier: GPL-3.0-only
// Display-only spherical pendulum. All distances are in authored viewer units.
const H = 1 / 120;
const MAX_STEPS = 24;
const MAX_SPEED = 12;
const DOWN = [0, -1, 0];
const ZERO = [0, 0, 0];
const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const add = (a,b,k) => a.map((v,i) => v + k*b[i]);
const scale = (a,k) => a.map(v => v*k);
const tangent = (v,n) => add(v,n,-dot(v,n));
const limit = (v,max) => scale(v, max / Math.max(max, Math.hypot(...v)));

function bounded(n,min,max) {
  return Number.isFinite(n) && n >= min && n <= max;
}

function point(p) {
  if (!Array.isArray(p) || p.length !== 3 || ![0,1,2].every(i => bounded(p[i],-1e6,1e6)))
    throw new TypeError("Expected three finite viewer coordinates within ±1e6.");
  return [p[0],p[1],p[2]];
}

// Minimal twist from -Y to the simulated direction, expressed as a column-major
// T(current hilt) R T(-authored pivot). Rest preserves the authored orientation.
function rigidMatrix([x,y,z], pivot, anchor) {
  const k = 1 / (1-y);
  const m = [1-k*x*x,x,-k*x*z,0, -x,-y,-z,0, -k*x*z,z,1-k*z*z,0, 0,0,0,1];
  for (let i=0;i<3;i++) m[12+i] = anchor[i] - (m[i]*pivot[0]+m[i+4]*pivot[1]+m[i+8]*pivot[2]);
  return m;
}

export function createIoriCharm({pivot, length, gravity, damping=3.5, limitRadians=Math.PI/4}) {
  pivot = point(pivot);
  if (!bounded(length,1e-5,1e4) || !bounded(gravity,1e-6,1e6) ||
      !bounded(gravity/length,0.01,1600) || !bounded(damping,0,30) ||
      !bounded(limitRadians,0.01,Math.PI/2))
    throw new RangeError("Invalid charm length, gravity, damping or swing cone.");

  const radius = Math.sin(limitRadians), floor = Math.cos(limitRadians);
  const decay = Math.exp(-damping*H);
  let mode = "off", anchor = pivot, direction = DOWN, velocity = ZERO;
  let sampled = pivot, hiltSpeed = ZERO, carry = 0;

  function state() {
    return {mode, anchor:anchor.slice(), direction:direction.slice(), velocity:velocity.slice(),
      matrix:rigidMatrix(direction,pivot,anchor)};
  }

  function rebase(next) {
    anchor = sampled = next;
    hiltSpeed = ZERO;
    carry = 0;
  }

  function reset(next=pivot) {
    const p = point(next);
    rebase(mode === "off" ? pivot : p);
    direction = DOWN;
    velocity = ZERO;
    return state();
  }

  function setMode(next) {
    if (!["off","paused","running"].includes(next)) throw new TypeError("Invalid charm mode.");
    if (mode === next) return state();
    mode = next;
    if (mode === "off") return reset();
    rebase(anchor);
    return state();
  }

  // Optional explicit nudge in the horizontal plane, in radians/second.
  function kick(x,z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new TypeError("Invalid charm impulse.");
    if (mode === "running") velocity = limit(add(velocity,tangent(limit([x,0,z],2),direction),1),MAX_SPEED);
    return state();
  }

  function integrate(next) {
    // Integrate the relative acceleration (gravity - hilt acceleration)/length
    // on the unit sphere. Reprojecting removes any radial velocity.
    const speed = scale(add(next,sampled,-1),1/H);
    const delta = add(speed,hiltSpeed,-1);
    sampled = next;
    hiltSpeed = speed;
    const impulse = scale(add(delta,DOWN,-gravity*H),-1/length);
    const v = limit(scale(tangent(add(velocity,impulse,1),direction),decay),MAX_SPEED);
    const trial = add(direction,v,H);
    direction = scale(trial,1/Math.hypot(...trial));
    if (-direction[1] < floor) {
      const [x,,z] = direction, r = Math.hypot(x,z);
      direction = [radius*x/r,-floor,radius*z/r];
      // Inelastic stop at the cone. Preserve tangential motion along the rim.
      const rim = [-z/r,0,x/r];
      velocity = scale(rim,dot(v,rim));
    } else {
      velocity = tangent(v,direction);
    }
    if (direction[1] < 0 && Math.hypot(direction[0],direction[2]) < 1e-8 &&
        Math.hypot(...velocity) < 1e-8) {
      direction = DOWN;
      velocity = ZERO;
    }
  }

  function step(seconds, hilt=anchor) {
    const next = point(hilt);
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("Invalid charm frame duration.");
    if (mode === "off") return state();
    const movement = add(next,anchor,-1);
    const distance = Math.hypot(...movement);
    if (distance > 2*length || (seconds === 0 && distance > 0)) return reset(next);
    if (mode === "paused") {
      rebase(next);
      return state();
    }
    if (seconds > MAX_STEPS*H) return reset(next);
    // Sample the piecewise linear hilt path on a fixed clock, even for frames
    // shorter than H. The visible pivot always follows the latest input.
    const total = carry + seconds;
    const count = Math.min(MAX_STEPS,Math.floor(total/H + 1e-10));
    for (let i=1;i<=count;i++) {
      const t = Math.min(1,(i*H-carry)/seconds);
      integrate(add(anchor,movement,t));
    }
    carry = Math.max(0,total-count*H);
    anchor = next;
    return state();
  }

  return {state,setMode,reset,kick,step};
}
