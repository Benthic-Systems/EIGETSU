// SPDX-License-Identifier: GPL-3.0-only
import {stageAppearance,visibleStudioMeshes} from "./iori-appearance-renderer.js";
import {computeNormals} from "./formats.js";
import {IDENTITY,multiply,computeWorlds,bindTransforms,inverseBindFor} from "./skeleton.js";
import {rampRowV} from "./ramp.js";
import {ROLES,resolveSamplerPolicy,samplerStateKey} from "./sampler-policy.js";
import {glslUsesFlat,rotateLeading} from "./provoking.js";
import {planInputLayout} from "./input-layout.js";
import {CAMERA_MODES,EXPLORE_DEFAULTS,orbitEye,flyForward,lookDelta,fitFocusDistance,focusPose} from "./explore-camera.js";
export {computeWorlds} from "./skeleton.js";

export const DEFAULT_PREVIEW_LIGHT = Object.freeze({
  yawDeg: Math.round(Math.atan2(0.55, 0.45) * 180 / Math.PI * 10) / 10,
  intensity: 1,
  preset: "neutral-studio",
  lightingPreset: "neutral-studio",
  lightPreset: "neutral-studio",
  studioPreset: "neutral-studio",
  mode: "neutral-studio",
  lightingMode: "neutral-studio",
  presetId: "neutral-studio",
});
const DEFAULT_LIGHT_PITCH = Math.asin(0.82 / Math.hypot(0.45, 0.82, 0.55));

// Viewer-only generic specular scale for matte preview (#274). 1 preserves the
// exact previous highlight; 0 disables it. This does not read or infer any
// native game roughness/specular material data.
export const DEFAULT_PREVIEW_GLOSS = 1;
export const MAX_PREVIEW_GLOSS = 2;
export function normalizePreviewGloss(value) {
  const n = value == null ? NaN : Number(value);
  return Number.isFinite(n) ? clampLight(n, 0, MAX_PREVIEW_GLOSS) : DEFAULT_PREVIEW_GLOSS;
}

const PRESET_ALIASES = Object.freeze({
  "neutral": "neutral-studio",
  "neutral-studio": "neutral-studio",
  "neutral studio": "neutral-studio",
  "studio": "neutral-studio",
  "default": "neutral-studio",
  "classic": "neutral-studio",
  "original": "neutral-studio",
  "three-point": "three-point-studio",
  "three-point-studio": "three-point-studio",
  "three point": "three-point-studio",
  "three-point studio": "three-point-studio",
  "three point studio": "three-point-studio",
  "3-point": "three-point-studio",
  "3 point": "three-point-studio",
  "threepoint": "three-point-studio",
  "warm": "warm",
  "warm-studio": "warm",
  "cool": "cool",
  "cool-studio": "cool",
  "unlit": "unlit",
  "texture": "unlit",
  "texture-inspection": "unlit",
  "texture inspection": "unlit",
  "unlit-texture": "unlit",
  "unlit texture": "unlit",
  "unlit/texture inspection": "unlit",
});

export const PREVIEW_LIGHT_PRESETS = Object.freeze([
  { id: "neutral-studio", label: "Neutral Studio" },
  { id: "three-point-studio", label: "Three-Point Studio" },
  { id: "warm", label: "Warm" },
  { id: "cool", label: "Cool" },
  { id: "unlit", label: "Unlit/Texture Inspection" },
]);

export const PREVIEW_LIGHT_PRESET_IDS = Object.freeze(PREVIEW_LIGHT_PRESETS.map(p => p.id));

export function normalizePreviewLightPreset(value) {
  if (value == null) return null;
  const key = String(value).trim().toLowerCase();
  return PRESET_ALIASES[key] || (PREVIEW_LIGHT_PRESET_IDS.includes(key) ? key : null);
}

const clampLight = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function previewLightDirection(yawDeg = DEFAULT_PREVIEW_LIGHT.yawDeg) {
  const n = yawDeg == null ? NaN : Number(yawDeg);
  const yaw = (Number.isFinite(n) ? n : DEFAULT_PREVIEW_LIGHT.yawDeg) * Math.PI / 180;
  return [
    Math.cos(DEFAULT_LIGHT_PITCH) * Math.cos(yaw),
    Math.sin(DEFAULT_LIGHT_PITCH),
    Math.cos(DEFAULT_LIGHT_PITCH) * Math.sin(yaw),
  ];
}

export function normalizePreviewLight(light = {}) {
  const src = light && typeof light === "object" ? light : {};
  const yawDeg = src.yawDeg == null ? NaN : Number(src.yawDeg);
  const intensity = src.intensity == null ? NaN : Number(src.intensity);
  const result = {
    yawDeg: Number.isFinite(yawDeg) ? yawDeg : DEFAULT_PREVIEW_LIGHT.yawDeg,
    intensity: Number.isFinite(intensity) ? clampLight(intensity, 0, 2) : DEFAULT_PREVIEW_LIGHT.intensity,
  };
  const preset = normalizePreviewLightPreset(
    src.preset ?? src.lightingPreset ?? src.lightPreset ?? src.studioPreset ?? src.mode ?? src.lightingMode ?? src.presetId
  ) || "neutral-studio";
  result.preset = preset;
  result.lightingPreset = preset;
  result.lightPreset = preset;
  result.studioPreset = preset;
  result.mode = preset;
  result.lightingMode = preset;
  result.presetId = preset;

  const readNum = (keys) => {
    for (const k of keys) {
      const v = src[k];
      if (v != null && Number.isFinite(Number(v))) return Number(v);
    }
    return null;
  };
  const fill = readNum(["fillIntensity", "fill", "fillLight", "fillLevel"]);
  if (fill != null) { const c = clampLight(fill, 0, 2); result.fillIntensity = c; result.fill = c; }
  const rim = readNum(["rimIntensity", "rim", "rimLight", "rimLevel"]);
  if (rim != null) { const c = clampLight(rim, 0, 2); result.rimIntensity = c; result.rim = c; }
  const ambient = readNum(["ambientIntensity", "ambient", "ambientLight", "ambientLevel"]);
  if (ambient != null) { const c = clampLight(ambient, 0, 2); result.ambientIntensity = c; result.ambient = c; }
  if (typeof src.unlit === "boolean") result.unlit = src.unlit;
  if (Array.isArray(src.keyColor) && src.keyColor.length === 3 && src.keyColor.every(Number.isFinite)) result.keyColor = src.keyColor.map(Number);
  if (Array.isArray(src.ambientTint) && src.ambientTint.length === 3 && src.ambientTint.every(Number.isFinite)) result.ambientTint = src.ambientTint.map(Number);
  if (Array.isArray(src.fillColor) && src.fillColor.length === 3 && src.fillColor.every(Number.isFinite)) result.fillColor = src.fillColor.map(Number);
  if (Array.isArray(src.rimColor) && src.rimColor.length === 3 && src.rimColor.every(Number.isFinite)) result.rimColor = src.rimColor.map(Number);
  return result;
}

export const PREVIEW_LIGHT_PRESET_DEFAULTS = Object.freeze({
  "neutral-studio": Object.freeze({
    keyColor: Object.freeze([1.0, 0.97, 0.92]),
    fillColor: Object.freeze([0.55, 0.66, 0.85]),
    rimColor: Object.freeze([0.55, 0.65, 0.8]),
    fillIntensity: 0.38,
    rimIntensity: 0.25,
    ambientIntensity: 1.0,
    ambientTint: Object.freeze([1.0, 1.0, 1.0]),
    unlit: false,
  }),
  "three-point-studio": Object.freeze({
    keyColor: Object.freeze([1.0, 0.97, 0.92]),
    fillColor: Object.freeze([0.5, 0.6, 0.85]),
    rimColor: Object.freeze([0.8, 0.85, 1.0]),
    fillIntensity: 0.45,
    rimIntensity: 0.4,
    ambientIntensity: 0.8,
    ambientTint: Object.freeze([1.0, 1.0, 1.0]),
    unlit: false,
  }),
  "warm": Object.freeze({
    keyColor: Object.freeze([1.08, 0.9, 0.72]),
    fillColor: Object.freeze([0.95, 0.75, 0.55]),
    rimColor: Object.freeze([1.0, 0.85, 0.7]),
    fillIntensity: 0.3,
    rimIntensity: 0.2,
    ambientIntensity: 1.1,
    ambientTint: Object.freeze([1.05, 0.95, 0.85]),
    unlit: false,
  }),
  "cool": Object.freeze({
    keyColor: Object.freeze([0.78, 0.86, 1.05]),
    fillColor: Object.freeze([0.55, 0.7, 0.95]),
    rimColor: Object.freeze([0.7, 0.85, 1.0]),
    fillIntensity: 0.35,
    rimIntensity: 0.3,
    ambientIntensity: 0.9,
    ambientTint: Object.freeze([0.85, 0.9, 1.05]),
    unlit: false,
  }),
  "unlit": Object.freeze({
    keyColor: Object.freeze([1.0, 0.97, 0.92]),
    fillColor: Object.freeze([0.55, 0.66, 0.85]),
    rimColor: Object.freeze([0.55, 0.65, 0.8]),
    fillIntensity: 0.38,
    rimIntensity: 0.25,
    ambientIntensity: 1.0,
    ambientTint: Object.freeze([1.0, 1.0, 1.0]),
    unlit: true,
  }),
});

export function resolvePreviewLighting(light = {}) {
  const n = normalizePreviewLight(light);
  const base = PREVIEW_LIGHT_PRESET_DEFAULTS[n.preset] || PREVIEW_LIGHT_PRESET_DEFAULTS["neutral-studio"];
  const pick = (v, b) => (Number.isFinite(v) ? v : b);
  return {
    preset: n.preset,
    yawDeg: n.yawDeg,
    intensity: n.intensity,
    keyColor: n.keyColor || base.keyColor,
    fillColor: n.fillColor || base.fillColor,
    rimColor: n.rimColor || base.rimColor,
    fillIntensity: pick(n.fillIntensity, base.fillIntensity),
    rimIntensity: pick(n.rimIntensity, base.rimIntensity),
    ambientIntensity: pick(n.ambientIntensity, base.ambientIntensity),
    ambientTint: n.ambientTint || base.ambientTint,
    unlit: (typeof n.unlit === "boolean") ? n.unlit : base.unlit,
  };
}

const vec3Equal = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

// Exact 66615f9 default/reset state: any preset, direction, intensity, advanced
// light or custom color leaves the original fixed demo lighting path and uses
// the common renderer illumination instead.
export function isDefaultNeutralLighting(light = {}) {
  const n = normalizePreviewLight(light);
  const r = resolvePreviewLighting(n);
  const base = PREVIEW_LIGHT_PRESET_DEFAULTS["neutral-studio"];
  return r.preset === "neutral-studio"
    && r.yawDeg === DEFAULT_PREVIEW_LIGHT.yawDeg
    && r.intensity === DEFAULT_PREVIEW_LIGHT.intensity
    && !r.unlit
    && r.fillIntensity === base.fillIntensity
    && r.rimIntensity === base.rimIntensity
    && r.ambientIntensity === base.ambientIntensity
    && vec3Equal(r.keyColor, base.keyColor)
    && vec3Equal(r.fillColor, base.fillColor)
    && vec3Equal(r.rimColor, base.rimColor)
    && vec3Equal(r.ambientTint, base.ambientTint);
}

// Optional movable artist preview point light (#261 remainder). This is an
// approximate viewer-only aid in the same normalized model space as
// vPosition/uEye, NOT a reconstruction of an in-game point light and NOT
// native shader fidelity. It is kept in its own state and localStorage key
// (like previewGloss) so the shipped key/fill/rim/ambient rig, studio presets
// and the exact default/reset pixels stay byte-for-byte intact.
export const PREVIEW_POINT_POSITION_LIMIT = 3;
export const PREVIEW_POINT_INTENSITY_MAX = 2;
export const PREVIEW_POINT_RANGE_MIN = 0.2;
export const PREVIEW_POINT_RANGE_MAX = 5;
export const PREVIEW_POINT_RANGE_DEFAULT = 1;
export const DEFAULT_PREVIEW_POINT_LIGHT = Object.freeze({
  enabled: false,
  intensity: 1,
  position: Object.freeze([1.5, 1.6, 2.0]),
  color: Object.freeze([1, 1, 1]),
  range: PREVIEW_POINT_RANGE_DEFAULT,
});

export function normalizePreviewPointLight(value) {
  const src = value && typeof value === "object" ? value : {};
  const intensity = src.intensity == null ? NaN : Number(src.intensity);
  const rawPosition = Array.isArray(src.position) ? src.position : [src.x, src.y, src.z];
  const axis = (v, fallback) => {
    const n = v == null ? NaN : Number(v);
    return Number.isFinite(n)
      ? clampLight(n, -PREVIEW_POINT_POSITION_LIMIT, PREVIEW_POINT_POSITION_LIMIT)
      : fallback;
  };
  const rawColor = Array.isArray(src.color) ? src.color : [src.r, src.g, src.b];
  const colorChan = (v, fallback) => {
    const n = v == null ? NaN : Number(v);
    return Number.isFinite(n) ? clampLight(n, 0, 1) : fallback;
  };
  const range = src.range == null ? NaN : Number(src.range);
  return {
    enabled: src.enabled === true,
    intensity: Number.isFinite(intensity)
      ? clampLight(intensity, 0, PREVIEW_POINT_INTENSITY_MAX)
      : DEFAULT_PREVIEW_POINT_LIGHT.intensity,
    position: [
      axis(rawPosition[0], DEFAULT_PREVIEW_POINT_LIGHT.position[0]),
      axis(rawPosition[1], DEFAULT_PREVIEW_POINT_LIGHT.position[1]),
      axis(rawPosition[2], DEFAULT_PREVIEW_POINT_LIGHT.position[2]),
    ],
    color: [
      colorChan(rawColor[0], DEFAULT_PREVIEW_POINT_LIGHT.color[0]),
      colorChan(rawColor[1], DEFAULT_PREVIEW_POINT_LIGHT.color[1]),
      colorChan(rawColor[2], DEFAULT_PREVIEW_POINT_LIGHT.color[2]),
    ],
    range: Number.isFinite(range)
      ? clampLight(range, PREVIEW_POINT_RANGE_MIN, PREVIEW_POINT_RANGE_MAX)
      : DEFAULT_PREVIEW_POINT_LIGHT.range,
  };
}

// The legacy fixed demo branch is only valid while the extra point light has
// no effect. A disabled or zero-intensity point light contributes nothing, so
// the exact default/reset demo pixels are preserved even if its stored
// position/intensity were edited earlier.
export function isPreviewPointLightActive(value) {
  const p = normalizePreviewPointLight(value);
  return p.enabled && p.intensity > 0;
}

export function isDefaultPreviewPointLight(value) {
  const p = normalizePreviewPointLight(value);
  const d = DEFAULT_PREVIEW_POINT_LIGHT;
  return p.enabled === d.enabled
    && p.intensity === d.intensity
    && p.position.every((v, i) => v === d.position[i])
    && p.color.every((v, i) => v === d.color[i])
    && p.range === d.range;
}

// Packed byte indices address palette slots 0, 3, ... 255.
const MAX_BLEND_SLOTS=86;
// Semantic sampler tokens from sampler-policy.js -> WebGL enum names.
const MIN_FILTER_ENUMS={linear:"LINEAR",nearest:"NEAREST","linear-mipmap-linear":"LINEAR_MIPMAP_LINEAR"};
const MAG_FILTER_ENUMS={linear:"LINEAR",nearest:"NEAREST"};
const WRAP_ENUMS={repeat:"REPEAT",clamp:"CLAMP_TO_EDGE",mirror:"MIRRORED_REPEAT"};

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
  "#version 300 es","in vec3 aPosition; in vec3 aNormal; in vec2 aUV; in vec4 aJoints; in vec4 aWeights;",
  "uniform mat4 uVP; uniform vec3 uCenter; uniform float uScale; uniform highp sampler2D uBones; uniform bool uSkinned;",
  "out vec3 vNormal; out vec2 vUV; out vec3 vPosition;",
  "mat4 bone(float slot){int i=int(slot+0.5);return mat4(texelFetch(uBones,ivec2(0,i),0),texelFetch(uBones,ivec2(1,i),0),texelFetch(uBones,ivec2(2,i),0),texelFetch(uBones,ivec2(3,i),0));}",
  "vec3 skinNormal(mat3 m,vec3 n){",
  "vec3 largest=max(max(abs(m[0]),abs(m[1])),abs(m[2]));float scale=max(max(largest.x,largest.y),largest.z);",
  "if(!(scale>0.0) || isnan(scale) || isinf(scale))return n;m/=scale;",
  // Cofactors give the inverse transpose up to a scalar. Keep the determinant
  // sign for reflections and use the input normal for a singular blend.
  "vec3 c0=cross(m[1],m[2]),c1=cross(m[2],m[0]),c2=cross(m[0],m[1]);",
  "float det=dot(m[0],c0),volume=length(m[0])*length(m[1])*length(m[2]);",
  "if(!(abs(det)>1e-6*volume))return n;",
  "vec3 result=mat3(c0,c1,c2)*n*sign(det);",
  "if(any(isnan(result)) || any(isinf(result)))return n;",
  "float extent=max(max(abs(result.x),abs(result.y)),abs(result.z));",
  "return extent>0.0?normalize(result/extent):n;}",
  "void main(){vec4 position=vec4(aPosition,1.0);vec3 normal=aNormal;",
  "if(uSkinned){mat4 skin=aWeights.x*bone(aJoints.x/3.0)+aWeights.y*bone(aJoints.y/3.0)+aWeights.z*bone(aJoints.z/3.0)+aWeights.w*bone(aJoints.w/3.0);position=skin*position;normal=skinNormal(mat3(skin),normal);}",
  "vPosition=(position.xyz-uCenter)*uScale;vNormal=normal;vUV=aUV;gl_Position=uVP*vec4(vPosition,1.0);}"
].join("\n");
const FRAG = [
  "#version 300 es","precision highp float;",
  "in vec3 vNormal; in vec2 vUV; in vec3 vPosition; uniform vec3 uEye; uniform vec4 uColor; uniform bool uFlat; uniform bool uTextured; uniform bool uDemo;",
  "uniform sampler2D uMap; uniform bool uToon; uniform sampler2D uRamp; uniform float uRampV; uniform vec3 uLightDir; uniform float uLightIntensity; uniform float uFillIntensity; uniform float uRimIntensity; uniform float uAmbientIntensity; uniform vec3 uKeyColor; uniform vec3 uFillColor; uniform vec3 uRimColor; uniform vec3 uAmbientTint; uniform float uUnlit; uniform float uGlossIntensity; uniform float uPointEnabled; uniform vec3 uPointPosition; uniform float uPointIntensity; uniform vec3 uPointColor; uniform float uPointFalloff; out vec4 color;",
  "void main(){ if(uFlat){color=uColor;return;}",
  "vec4 base=uTextured?texture(uMap,vUV)*uColor:uColor;",
  "if(uTextured && base.a<0.1)discard;",
  "if(uUnlit>0.5){color=base;return;}",
  "vec3 n=normalize(vNormal); if(!gl_FrontFacing)n=-n;",
  // Exact 66615f9 neutral default/reset demo lighting (uDemo is only set in
  // that state); presets and any light adjustment use the common path below.
  "if(uDemo){float l=0.43+0.50*max(dot(n,normalize(vec3(0.5,0.85,0.6))),0.0)+0.22*max(dot(n,normalize(vec3(-0.8,0.3,-0.6))),0.0);color=vec4(base.rgb*l,base.a);return;}",
  // Shade in linear space: the albedo is sRGB, the result is tonemapped back.
  "vec3 albedo=pow(base.rgb,vec3(2.2));",
  "vec3 keyDir=normalize(uLightDir), fillDir=normalize(vec3(-0.65,0.3,-0.55));",
  "vec3 viewDir=normalize(uEye-vPosition);",
  "float key=max(dot(n,keyDir),0.0);",
  "float fill=max(dot(n,fillDir),0.0);",
  "float rim=pow(1.0-max(dot(n,viewDir),0.0),3.0);",
  "vec3 ambient=mix(vec3(0.03,0.035,0.045),vec3(0.12,0.13,0.16),0.5+0.5*n.y)*uAmbientIntensity*uAmbientTint;",
  "vec3 light=ambient+(uKeyColor*key*1.25+uFillColor*fill*uFillIntensity+uRimColor*rim*uRimIntensity)*uLightIntensity;",
  // Generic viewer-only specular approximation (not native game roughness).
  // uGlossIntensity=1 is the exact previous default; 0 is matte.
  "vec3 spec=vec3(1.0)*pow(max(dot(n,normalize(keyDir+viewDir)),0.0),48.0)*0.25*uLightIntensity*uGlossIntensity;",
  // Optional movable artist point light (#261). The block is skipped entirely
  // when disabled, leaving the shipped rig math and default pixels unchanged.
  "if(uPointEnabled>0.5){",
  "vec3 toPoint=uPointPosition-vPosition; float pointDistance=length(toPoint); vec3 pointDir=toPoint/max(pointDistance,0.001);",
  "float pointAttenuation=1.0/(1.0+uPointFalloff*pointDistance*pointDistance);",
  "float pointDiffuse=max(dot(n,pointDir),0.0)*uPointIntensity*pointAttenuation;",
  "light+=uPointColor*pointDiffuse;",
  "spec+=uPointColor*pow(max(dot(n,normalize(pointDir+viewDir)),0.0),48.0)*0.25*uPointIntensity*pointAttenuation*uGlossIntensity;",
  "}",
  // EXPERIMENTAL toon ramp: scale only the diffuse term by the sampled ramp
  // row using the key light response as the horizontal coordinate. Both the
  // row mapping and light response are unverified (see ramp.js). The specular
  // highlight remains separate and the default shading path is unchanged.
  "vec3 diffuse=albedo*light;",
  "if(uToon && uRampV>=0.0)diffuse*=texture(uRamp,vec2(key,uRampV)).rgb;",
  "vec3 mapped=(diffuse+spec)*1.15; mapped=mapped/(mapped+vec3(1.0)); mapped=pow(mapped,vec3(1.0/2.2));",
  "color=vec4(mapped,base.a);}"
].join("\n");
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>{const l=Math.hypot(...a)||1;return a.map(x=>x/l);};
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
function perspective(aspect,fov=Math.PI/4,far=100) {
  const f=1/Math.tan(fov/2),n=.02;
  return new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+n)/(n-far),-1, 0,0,2*far*n/(n-far),0]);
}
function lookAt(eye,target,up=[0,1,0]) {
  const z=norm(sub(eye,target));
  let x=cross(up,z);
  // Looking along the up axis leaves the cross product degenerate; pick a
  // different reference so the view matrix stays orthonormal.
  if(Math.hypot(...x)<1e-6)x=cross(Math.abs(z[0])<0.9?[1,0,0]:[0,1,0],z);
  x=norm(x);const y=cross(z,x);
  return new Float32Array([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1]);
}
// Shared-frame box view used only by compare panes in shared-scale mode.
const sharedBox = frame => ({center: [...frame.center], scale: frame.scale, radius: frame.radius});

function bounds(meshes) {
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const m of meshes)for(let i=0;i<m.positions.length;i++) {
    const a=i%3,x=m.positions[i];lo[a]=Math.min(lo[a],x);hi[a]=Math.max(hi[a],x);
  }
  if(!Number.isFinite(lo[0]))return {center:[0,0,0],scale:1,radius:1};
  const size=hi.map((x,i)=>x-lo[i]);
  return {center:lo.map((x,i)=>(x+hi[i])/2),scale:2/(Math.max(...size)||1),radius:Math.hypot(...size)/2};
}
// A texture's alpha decides its draw pass: fully opaque texels stay in the
// opaque pass, binary alpha keeps the cutout discard, and any intermediate
// alpha is drawn in a blended pass after the opaque meshes.
export function alphaClass(image) {
  const rgba=image?.rgba;
  if(!rgba?.length)return "opaque";
  let solid=true,binary=true;
  for(let i=3;i<rgba.length;i+=4){
    const a=rgba[i];
    if(a>=250)continue;
    solid=false;
    if(a>8){binary=false;break;}
  }
  if(solid)return "opaque";
  return binary?"cutout":"blend";
}

// Collision overlays are display-only line geometry built from parsed G1CO
// shapes (hull triangle edges, OBB edges and capsule-like axis lines). They are
// kept outside the model meshes, so exports can never include them.
// Collision overlays are display-only line geometry built from parsed G1CO
// shapes (hull triangle edges, OBB edges and capsule-like axis lines). They are
// kept outside the model meshes, so exports can never include them.
export function collisionOverlayGeometry(shapes, maxSegments = Infinity) {
  const positions = [], indices = [];
  const push = (x, y, z) => { const i = positions.length / 3; positions.push(x, y, z); return i; };
  const segment = (a, b) => {
    if (indices.length / 2 >= maxSegments) throw new Error("Overlay exceeds the viewer line limit.");
    indices.push(push(...a), push(...b));
  };
  for (const shape of shapes ?? []) {
    if (shape?.type === "hull") {
      const seen = new Set(), p = shape.positions;
      for (let i = 0; i < shape.indices.length; i += 3) {
        const tri = [shape.indices[i], shape.indices[i + 1], shape.indices[i + 2]];
        for (const [a, b] of [[tri[0], tri[1]], [tri[1], tri[2]], [tri[2], tri[0]]]) {
          const key = a < b ? a + ":" + b : b + ":" + a;
          if (seen.has(key)) continue;
          seen.add(key);
          segment([p[a * 3], p[a * 3 + 1], p[a * 3 + 2]], [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]]);
        }
      }
    } else if (shape?.type === "box") {
      const [cx, cy, cz] = shape.center, [ex, ey, ez] = shape.extents, [r0, r1, r2] = shape.rotation;
      const corner = (sx, sy, sz) => [cx + sx * ex * r0[0] + sy * ey * r1[0] + sz * ez * r2[0],
        cy + sx * ex * r0[1] + sy * ey * r1[1] + sz * ez * r2[1],
        cz + sx * ex * r0[2] + sy * ey * r1[2] + sz * ez * r2[2]];
      const c = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
        [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(s => corner(...s));
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) {
        segment(c[a], c[b]);
      }
    } else if (shape?.type === "capsule") {
      // Normalize again so a hand-built shape cannot skew the line. The
      // larger scalar is used as the half-length because which scalar is the
      // radius is Unknown; both scalars are labeled in the listing.
      const length = Math.hypot(...shape.axis) || 1, p = shape.position;
      const axis = shape.axis.map(x => x / length), half = Math.max(...shape.scalars);
      segment([p[0] - axis[0] * half, p[1] - axis[1] * half, p[2] - axis[2] * half],
        [p[0] + axis[0] * half, p[1] + axis[1] * half, p[2] + axis[2] * half]);
    } else if (shape?.type === "sphere") {
      // Three great circles, enough to read as a sphere from any orbit angle.
      const [cx, cy, cz] = shape.center, r = shape.radius;
      if (!(r > 0) || ![cx, cy, cz, r].every(Number.isFinite)) continue;
      const steps = 32;
      for (const [u, w] of [[[1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, 1]], [[0, 1, 0], [0, 0, 1]]]) {
        for (let i = 0; i < steps; i++) {
          const a = 2 * Math.PI * i / steps, b = 2 * Math.PI * (i + 1) / steps;
          segment([cx + (u[0] * Math.cos(a) + w[0] * Math.sin(a)) * r, cy + (u[1] * Math.cos(a) + w[1] * Math.sin(a)) * r, cz + (u[2] * Math.cos(a) + w[2] * Math.sin(a)) * r],
            [cx + (u[0] * Math.cos(b) + w[0] * Math.sin(b)) * r, cy + (u[1] * Math.cos(b) + w[1] * Math.sin(b)) * r, cz + (u[2] * Math.cos(b) + w[2] * Math.sin(b)) * r]);
        }
      }
    } else if (shape?.type === "polyline") {
      const points = shape.points ?? [];
      for (let i = 1; i < points.length; i++) segment(points[i - 1], points[i]);
    } else if (shape?.type === "segments") {
      const points = shape.points ?? [];
      for (let i = 1; i < points.length; i += 2) segment(points[i - 1], points[i]);
    }
  }
  const packed = new Float32Array(positions);
  // Finite input floats can overflow when box corners or capsule endpoints
  // are converted back to GPU float32 coordinates.
  if (!packed.every(Number.isFinite)) throw new Error("Collision geometry exceeds the GPU coordinate range.");
  return {positions: packed, indices: new Uint32Array(indices)};
}

export class ModelViewport {
  // preserveFitOnResize is opt-in for the main preview and comparison panes:
  // small helper canvases keep their original request-only resize behavior.
  constructor(canvas, shaders = null, {preserveFitOnResize = false} = {}) {
    this.canvas=canvas;this.gl=canvas.getContext("webgl2",{alpha:true,antialias:true});
    if(!this.gl)throw new Error("WebGL 2 is unavailable in this browser.");
    const gl=this.gl;
    // Lifecycle bookkeeping: disposal cancels queued frames, removes input
    // listeners/resize observation and releases this viewport's GL objects.
    this.disposed=false;this.cameraChangeListener=null;
    this.abortController=typeof AbortController!=="undefined"?new AbortController():null;
    this.resizeObserver=null;
    this.preserveFitOnResize=!!preserveFitOnResize;
    // Explicit denominator of the normalized orbit zoom, updated only by
    // camera/layout writes (reset, reframing, model swap, shared snapshot,
    // input and real viewport resize), never by read-only fitDistance().
    this.fitDenominator=0;
    // A caller that draws translated game shaders can pass its own program
    // pair; the preview pair stays the default.
    const vs=shaders?.vs??VERT, fs=shaders?.fs??FRAG;
    this.prog=program(gl,vs,fs);this.meshes=[];this.studioSceneGroup=null;this.studioSceneVisible=false;this.studioVisiblePartIds=new Set();this.grid=true;this.wire=false;this.cull=false;
    // WebGL flattens to the last vertex while D3D flattens to the leading one,
    // so triangle indices are rotated at upload when (and only when) the draw
    // program declares a flat varying. The flag is derived from the program
    // actually in use: the viewer's preview shader has none, so its rendering
    // is untouched, and a translated program with flat varyings activates the
    // correction automatically; see provoking.js for the evidence.
    this.flatVaryings=glslUsesFlat(vs,fs);
    this.selected=-1;this.texture=null;this.textureRole=ROLES.UNKNOWN;this.textureAlpha="opaque";this.materialTextures=new Map();this.materialAlpha=new Map();this.materialRoles=new Map();this.samplerOverrides=new Map();this.samplerCache=new Map();this.hidden=new Set();this.box={center:[0,0,0],scale:1};this.frame=0;
    // Compare-only common framing (#290); null leaves single-view and default
    // fit-each compare framing completely unchanged.
    this.sharedFrame=null;
    this.materialGeneration=0;this.materialStages=new Set();this.materialCleanupQuarantine=new Set();
    this.previewLight={...DEFAULT_PREVIEW_LIGHT};this.previewGloss=DEFAULT_PREVIEW_GLOSS;
    this.previewPointLight={enabled:DEFAULT_PREVIEW_POINT_LIGHT.enabled,intensity:DEFAULT_PREVIEW_POINT_LIGHT.intensity,position:[...DEFAULT_PREVIEW_POINT_LIGHT.position],color:[...DEFAULT_PREVIEW_POINT_LIGHT.color],range:DEFAULT_PREVIEW_POINT_LIGHT.range};
    // The toon ramp is EXPERIMENTAL and off by default, so existing rendering
    // and screenshots are unchanged. The ramp occupies texture unit 2 because
    // unit 0 is the diffuse map and unit 1 is the bone palette.
    this.toon=false;this.rampTexture=null;this.rampHeight=0;this.rampIndices=null;
    this.loc={};for(const key of ["uVP","uCenter","uScale","uEye","uDemo","uColor","uFlat","uTextured","uMap","uBones","uSkinned","uToon","uRamp","uRampV","uLightDir","uLightIntensity","uFillIntensity","uRimIntensity","uAmbientIntensity","uKeyColor","uFillColor","uRimColor","uAmbientTint","uUnlit","uGlossIntensity","uPointEnabled","uPointPosition","uPointIntensity","uPointColor","uPointFalloff"])
      this.loc[key]=gl.getUniformLocation(this.prog,key);
    // A translated DXBC pair exposes its own input signature through
    // translateShaderPair().attributes. When that metadata is supplied the
    // preview interface below does not apply: input-layout.js binds each G1M
    // mesh stream to the program's real attribute locations per mesh, and the
    // binder selects vertexAttribIPointer for integer inputs.
    this.inputAttributes=Array.isArray(shaders?.attributes)?shaders.attributes:null;
    this.attrs=[];
    this.skinAttrs=[];
    if(!this.inputAttributes) {
    this.attrs=["aPosition","aNormal","aUV"].map(x=>gl.getAttribLocation(this.prog,x));
    // The viewport binds mesh data by these names, so a caller-supplied pair
    // must consume the same interface.
    try {
    if(this.attrs.some(x=>x<0))throw new Error("The shader pair must declare aPosition, aNormal and aUV.");
    this.skinAttrs=["aJoints","aWeights"].map(x=>gl.getAttribLocation(this.prog,x));
    // vertexAttribPointer feeds float data, so an integer attribute type
    // (e.g. ivec3 aPosition) would only fail later with GL_INVALID_OPERATION
    // (1282) at draw time; require float types up front.
    const attributeTypes=new Map();
    for(let i=0,count=gl.getProgramParameter(this.prog,gl.ACTIVE_ATTRIBUTES);i<count;i++){
      const info=gl.getActiveAttrib(this.prog,i);
      if(info)attributeTypes.set(info.name,info.type);
    }
    // getActiveAttrib reports the full type enum (FLOAT_VEC3 for vec3), so
    // accept the whole float family and reject the integer/bool ones.
    const floatTypes=new Set([gl.FLOAT,gl.FLOAT_VEC2,gl.FLOAT_VEC3,gl.FLOAT_VEC4]);
    for(const [name,location] of [["aPosition",this.attrs[0]],["aNormal",this.attrs[1]],["aUV",this.attrs[2]],["aJoints",this.skinAttrs[0]],["aWeights",this.skinAttrs[1]]]){
      if(location>=0&&!floatTypes.has(attributeTypes.get(name)))throw new Error(name+" must be a float attribute; integer attributes need vertexAttribIPointer, which the viewer does not use.");
    }
    } catch(error) {
      // A rejected pair must not leave its linked program on the GPU.
      gl.deleteProgram(this.prog);
      throw error;
    }
    }
    this.boneTexture=null;this.skeleton=null;this.palettes=null;this.pose=new Map();
    this.bindWorlds=null;this.invBind=null;this.skinWorlds=null;this.skinMatrixCache=new Map();
    this.gridMesh=this.makeGrid();this.collision=null;this.collisionVisible=true;
    // Authored-camera override (G1A camera motion) plus the orbit snapshot
    // that is restored when it is cleared.
    this.cameraOverride=null;this.cameraSaved=null;
    // Free exploration camera state (explore-camera.js). It is separate from
    // the orbit fields, so a mode switch can never move the scene or change a
    // model transform.
    this.cameraMode=CAMERA_MODES.ORBIT;this.fly=null;this.flySensitivity=EXPLORE_DEFAULTS.lookSensitivity;
    this.cloth=null;this.clothVisible=true;this.nuno=null;this.nunoVisible=true;
    this.topology=null;this.topologyVisible=true;this.stageInstance=null;this.stageInstanceVisible=true;
    this.stageInstanceOverlayColor=null;
    this.reset();this.bind();
    if(typeof ResizeObserver!=="undefined"){
      // Comparison panes opt in to normalized full-fit-preserving resize:
      // canvas aspect changes alter fitDistance(), the denominator of the
      // shared zoom, so distance is rescaled by the new fit (preserving the
      // manual zoom ratio) instead of drifting into clipping or too far away.
      this.resizeObserver=new ResizeObserver(()=>{
        if(this.sharedFrame?.onResize)this.sharedFrame.onResize();
        else if(this.preserveFitOnResize)this.rescaleForResize();
        this.request();
      });
      this.resizeObserver.observe(canvas);
    }
  }
  buffer(target,data) {
    const gl=this.gl,b=gl.createBuffer();
    try{gl.bindBuffer(target,b);gl.bufferData(target,data,gl.STATIC_DRAW);}
    catch(error){gl.deleteBuffer(b);throw error;}
    if(!b||gl.getError()!==gl.NO_ERROR){gl.deleteBuffer(b);throw new Error("The GPU could not allocate this model buffer.");}
    return b;
  }
  upload(m) {
    if(this.inputAttributes)return this.uploadTranslated(m);
    const gl=this.gl, skinned=!!(m.skin?.joints && m.skin?.weights);
    // Validate before allocating anything, so a rejected upload leaks nothing.
    if(skinned&&(this.skinAttrs[0]<0||this.skinAttrs[1]<0))throw new Error("The shader pair does not declare aJoints/aWeights, so a skinned mesh cannot be drawn.");
    const vao=gl.createVertexArray();gl.bindVertexArray(vao);
    const created=[],make=(target,data)=>{const b=this.buffer(target,data);created.push(b);return b;};
    try {
      const bufs=[make(gl.ARRAY_BUFFER,m.positions),make(gl.ARRAY_BUFFER,m.normals),
        make(gl.ARRAY_BUFFER,m.uvs||new Float32Array(m.positions.length/3*2))];
      for(let i=0;i<3;i++){gl.bindBuffer(gl.ARRAY_BUFFER,bufs[i]);gl.enableVertexAttribArray(this.attrs[i]);gl.vertexAttribPointer(this.attrs[i],i===2?2:3,gl.FLOAT,false,0,0);}
      // Provoking-vertex correction: a winding-preserving rotation that puts
      // the D3D leading vertex last for WebGL. `leading` comes from the strip
      // expansion in formats.js and is null for ordinary triangle lists. With
      // no flat varying the original array is uploaded unchanged.
      const indices=this.flatVaryings?rotateLeading(m.indices,m.leading):m.indices;
      const ib=make(gl.ELEMENT_ARRAY_BUFFER,indices);
      if(skinned) {
        const jointBuffer=make(gl.ARRAY_BUFFER,m.skin.joints);bufs.push(jointBuffer);
        gl.bindBuffer(gl.ARRAY_BUFFER,jointBuffer);gl.enableVertexAttribArray(this.skinAttrs[0]);gl.vertexAttribPointer(this.skinAttrs[0],4,m.skin.joints.BYTES_PER_ELEMENT===2?gl.UNSIGNED_SHORT:gl.UNSIGNED_BYTE,false,0,0);
        const weightBuffer=make(gl.ARRAY_BUFFER,m.skin.weights);bufs.push(weightBuffer);
        gl.bindBuffer(gl.ARRAY_BUFFER,weightBuffer);gl.enableVertexAttribArray(this.skinAttrs[1]);gl.vertexAttribPointer(this.skinAttrs[1],4,gl.FLOAT,false,0,0);
      }
      gl.bindVertexArray(null);
      const center=[0,0,0],vertices=m.positions.length/3||1;
      for(let i=0;i<m.positions.length;i+=3){center[0]+=m.positions[i];center[1]+=m.positions[i+1];center[2]+=m.positions[i+2];}
      for(let i=0;i<3;i++)center[i]/=vertices;
      return {vao,bufs,ib,lb:null,indices,count:indices.length,color:m.color||[.72,.78,.82,1],index:m.index,hasUV:m.hasUV,skinned,material:m.material,paletteIndex:m.paletteIndex,meshType:m.meshType??0,center};
    } catch(error) {
      // A failed upload must not leave the VAO or its buffers on the GPU, nor
      // the half-built VAO bound.
      gl.bindVertexArray(null);
      gl.deleteVertexArray(vao);
      for(const b of created)gl.deleteBuffer(b);
      throw error;
    }
  }
  // Binds one G1M submesh to a translated pair's real attribute locations.
  // Every attribute that is active in the linked program must map to a
  // decoded mesh stream; an unmapped one is a contract error naming the
  // semantic, never a silently dropped stream.
  uploadTranslated(m) {
    const gl=this.gl, active=new Set();
    for(const attribute of this.inputAttributes){
      if(gl.getAttribLocation(this.prog,attribute.name)>=0)active.add(attribute.name);
    }
    const plan=planInputLayout(this.inputAttributes,m,{active});
    if(plan.unmapped.length) {
      const names=plan.unmapped.map(x=>x.semantic+(x.index??0)).join(", ");
      throw new Error("The translated shader pair reads vertex input "+names+" that the G1M mesh cannot supply (no decoded stream).");
    }
    const vao=gl.createVertexArray();gl.bindVertexArray(vao);
    const created=[],make=(target,data)=>{const b=this.buffer(target,data);created.push(b);return b;};
    try {
      const streams={},streamBuffer=name=>{
        if(streams[name])return streams[name];
        const data=name==="positions"?m.positions:name==="normals"?m.normals:
          name==="uvs"?(m.uvs||new Float32Array(m.positions.length/3*2)):
          name==="uvs1"?m.uvs1:name==="tangents"?m.tangents:
          name==="weights"?m.skin.weights:m.skin.joints;
        streams[name]=make(gl.ARRAY_BUFFER,data);
        return streams[name];
      };
      for(const binding of plan.bindings) {
        gl.bindBuffer(gl.ARRAY_BUFFER,streamBuffer(binding.stream));
        gl.enableVertexAttribArray(binding.location);
        if(binding.integer)gl.vertexAttribIPointer(binding.location,binding.size,(binding.stream==="joints"&&m.skin.joints.BYTES_PER_ELEMENT===2?gl.UNSIGNED_SHORT:gl[binding.glType]),0,0);
        else gl.vertexAttribPointer(binding.location,binding.size,(binding.stream==="joints"&&m.skin.joints.BYTES_PER_ELEMENT===2?gl.UNSIGNED_SHORT:gl[binding.glType]),binding.normalized,0,0);
      }
      const indices=this.flatVaryings?rotateLeading(m.indices,m.leading):m.indices;
      const ib=make(gl.ELEMENT_ARRAY_BUFFER,indices);
      gl.bindVertexArray(null);
      const center=[0,0,0],vertices=m.positions.length/3||1;
      for(let i=0;i<m.positions.length;i+=3){center[0]+=m.positions[i];center[1]+=m.positions[i+1];center[2]+=m.positions[i+2];}
      for(let i=0;i<3;i++)center[i]/=vertices;
      return {vao,bufs:Object.values(streams),ib,lb:null,indices,count:indices.length,color:m.color||[.72,.78,.82,1],index:m.index,hasUV:m.hasUV,skinned:false,material:m.material,paletteIndex:m.paletteIndex,center};
    } catch(error) {
      gl.bindVertexArray(null);
      gl.deleteVertexArray(vao);
      for(const b of created)gl.deleteBuffer(b);
      throw error;
    }
  }
  wireBuffer(m) {
    if(m.lb)return;
    const gl=this.gl,lines=new Uint32Array(m.indices.length*2);
    for(let i=0,j=0;i<m.indices.length;i+=3){const a=m.indices[i],b=m.indices[i+1],c=m.indices[i+2];lines.set([a,b,b,c,c,a],j);j+=6;}
    m.lb=this.buffer(gl.ELEMENT_ARRAY_BUFFER,lines);m.lineCount=lines.length;
  }
  makeGrid() {
    // The grid uses the preview program's attribute interface; a translated
    // pair has its own layout, so it draws without a grid.
    if(!this.attrs.length)return null;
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
  clearNativeMounts() {
    const group=this.nativeMounts;if(!group)return;this.nativeMounts=null;
    for(const tex of group.maps.values())this.gl.deleteTexture(tex);
    this.disposeStudioScene(group);
  }
  presentNativeMounts(parts) {
    const gl=this.gl,group={maps:new Map(),meshes:[],cloth:new Map(),props:[]};
    if(this.disposed||gl.isContextLost?.())throw Error("Cannot mount during context loss.");
    try{
      for(const [id,image] of parts.imgs){
        if(!image.rgba||image.rgba.byteLength!==image.width*image.height*4||Math.max(image.width,image.height)>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error("Mount image is invalid.");
        const tex=gl.createTexture();if(!tex)throw Error("Mount texture allocation failed.");group.maps.set(id,tex);
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,image.rgba);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      }
      for(const m of parts.meshes){const gpu=this.upload(m);group.meshes.push(gpu);group.props.push(gpu);gpu.nativeMount=true;
        gpu.nativeTexture=group.maps.get(m.nativeMapId)??null;gpu.nativeAlpha=m.nativeMapId?alphaClass(parts.imgs.get(m.nativeMapId)):"opaque";}
      for(const m of parts.cloth??[]){const gpu=this.upload(m);group.meshes.push(gpu);group.cloth.set(m.index,gpu);}
      if(gl.isContextLost?.()||gl.getError()!==gl.NO_ERROR)throw Error("GPU rejected the local mount group.");
    }catch(e){for(const tex of group.maps.values())gl.deleteTexture(tex);this.disposeStudioScene(group);throw e;}
    this.clearNativeMounts();this.nativeMounts=group;this.request();
  }
  clearMeshes() {
    const gl=this.gl;for(const m of this.meshes){gl.deleteVertexArray(m.vao);for(const b of m.bufs)gl.deleteBuffer(b);gl.deleteBuffer(m.ib);gl.deleteBuffer(m.lb);}
    this.meshes=[];
  }
  // Synthetic Studio scene groups have their own GPU allocations and never
  // replace the primary preview array. Presentation only changes which group
  // the draw loop reads; camera, selection, preview textures and Compare state
  // remain owned by the existing viewport.
  stageStudioScene(scene) {
    if(this.disposed)throw new Error("The preview renderer is closed.");
    if(!scene||!(scene.kind==="synthetic-iori-scene/1"||scene.kind==="approved-iori-scene/1")||scene.mode!=="model"||!Array.isArray(scene.parts))throw new TypeError("Unsupported Studio scene.");
    const meshes=[],partMeshes=new Map(),partIdByMesh=new Map(),boundSources=[];
    try {
      for(let index=0;index<scene.parts.length;index++) {
        const part=scene.parts[index],positions=new Float32Array(part.geometry.positions.length),normals=new Float32Array(part.geometry.normals.length);
        for(let i=0;i<positions.length;i+=3) {
          positions[i]=part.geometry.positions[i]*part.scale[0]+part.position[0];
          positions[i+1]=part.geometry.positions[i+1]*part.scale[1]+part.position[1];
          positions[i+2]=part.geometry.positions[i+2]*part.scale[2]+part.position[2];
          const n=[part.geometry.normals[i]/part.scale[0],part.geometry.normals[i+1]/part.scale[1],part.geometry.normals[i+2]/part.scale[2]],length=Math.hypot(...n)||1;
          normals[i]=n[0]/length;normals[i+1]=n[1]/length;normals[i+2]=n[2]/length;
        }
        const source={positions,normals,uvs:part.geometry.uvs,indices:new Uint32Array(part.geometry.indices),color:part.kind==="body"||part.kind==="approved-body"?[.7,.77,.86,1]:part.kind==="unassigned-prop"?[.65,.42,.78,1]:[.89,.61,.31,1],index,hasUV:false};
        boundSources.push({positions});
        const mesh=this.upload(source);mesh.studioVertices=positions.length/3;meshes.push(mesh);partMeshes.set(part.id,mesh);partIdByMesh.set(mesh,part.id);
      }
      return {poseId:scene.poseId,meshes,partMeshes,partIdByMesh,box:bounds(boundSources),disposed:false};
    } catch(error) {this.disposeStudioScene({meshes,disposed:false});throw error;}
  }
  stageStudioAppearance(group,plan,signal,reviewedLargePlan=false) {
    return stageAppearance(this,group,plan,signal,{decodeBC7,alphaClass,reviewedLargePlan});
  }
  disposeStudioScene(group) {
    if(!group||group.disposed)return;
    group.appearance?.close();group.appearance=null;
    if(this.studioSceneGroup===group){this.studioSceneGroup=null;this.studioSceneVisible=false;this.studioVisiblePartIds.clear();}
    const gl=this.gl;for(const m of group.meshes??[]){gl.deleteVertexArray(m.vao);for(const b of m.bufs)gl.deleteBuffer(b);gl.deleteBuffer(m.ib);gl.deleteBuffer(m.lb);}
    group.meshes=[];group.partMeshes?.clear();group.partIdByMesh?.clear();group.disposed=true;this.request();
  }
  presentStudioScene(group,visiblePartIds) {
    if(this.disposed||!group||group.disposed)throw new Error("Studio scene is no longer available.");
    this.studioSceneGroup=group;this.studioVisiblePartIds=new Set(visiblePartIds);this.studioSceneVisible=true;this.request();
  }
  dismissStudioScene(group) {
    if(this.studioSceneGroup!==group)return;
    this.studioSceneVisible=false;this.request();
  }
  setStudioScenePartVisible(group,id,visible) {
    if(this.studioSceneGroup!==group||group.disposed||!group.partMeshes.has(id))throw new Error("Unknown active Studio scene part.");
    if(visible)this.studioVisiblePartIds.add(id);else this.studioVisiblePartIds.delete(id);
    this.request();
  }
  // Display-only overlays: one line VAO each in model space, drawn after the
  // model. They never enter this.meshes, so export paths cannot see them.
  setCollisionShapes(shapes) {this.setLineOverlay("collision",shapes);}
  clearCollisionShapes() {this.clearLineOverlay("collision");}
  setCollisionVisible(visible) {this.collisionVisible=!!visible;this.request();}
  // COLL primitives and NUNO control points reuse the collision line pipeline
  // but keep their own buffers and toggles, so the G1CO overlay is untouched.
  setClothOverlay(shapes) {this.setLineOverlay("cloth",shapes);}
  clearClothOverlay() {this.clearLineOverlay("cloth");}
  setClothVisible(visible) {this.clothVisible=!!visible;this.request();}
  setNunoOverlay(shapes) {this.setLineOverlay("nuno",shapes);}
  clearNunoOverlay() {this.clearLineOverlay("nuno");}
  setNunoVisible(visible) {this.nunoVisible=!!visible;this.request();}
  // The cloth topology is display-only grid edges and node markers. It keeps
  // its own buffer and toggle so it can be shown without the NUNO point overlay.
  setTopologyOverlay(shapes) {this.setLineOverlay("topology",shapes);}
  clearTopologyOverlay() {this.clearLineOverlay("topology");}
  setTopologyVisible(visible) {this.topologyVisible=!!visible;this.request();}
  // Stage instance placement boxes. Like every overlay it is display-only and
  // never enters the model meshes, so exports cannot include it.
  setStageInstanceOverlay(shapes) {this.setLineOverlay("stageInstance",shapes);}
  clearStageInstanceOverlay() {this.clearLineOverlay("stageInstance");}
  setStageInstanceVisible(visible) {this.stageInstanceVisible=!!visible;this.request();}
  // Display-only line colour override for the placement boxes; null keeps the
  // pale yellow default. The app swaps it in on bright surfaces.
  setStageInstanceOverlayColor(color) {this.stageInstanceOverlayColor=Array.isArray(color)?color:null;this.request();}
  // Dynamic overlays for the cloth dynamics approximation: buffers are
  // allocated once and updated with bufferSubData, so an animation never
  // re-creates GL objects per frame (the static path above does exactly that
  // and is not frame-safe). Like every overlay they live outside this.meshes
  // and can never reach an export path.
  setDynamicLineOverlay(key,capacity) {
    if(!this.attrs.length)throw new Error("Line overlays require the preview shader program.");
    this.clearLineOverlay(key);
    if(!(capacity>0)){this.request();return;}
    const gl=this.gl,vao=gl.createVertexArray(),buffers=[];
    if(!vao)throw new Error("The GPU could not allocate the "+key+" overlay vertex array.");
    gl.bindVertexArray(vao);
    try {
      const position=this.buffer(gl.ARRAY_BUFFER,new Float32Array(capacity*3));buffers.push(position);
      gl.bindBuffer(gl.ARRAY_BUFFER,position);
      gl.enableVertexAttribArray(this.attrs[0]);gl.vertexAttribPointer(this.attrs[0],3,gl.FLOAT,false,0,0);
      const indices=new Uint32Array(capacity);
      for(let i=0;i<capacity;i++)indices[i]=i;
      const index=this.buffer(gl.ELEMENT_ARRAY_BUFFER,indices);buffers.push(index);
      this[key]={vao,position,index,capacity,count:0};
    } catch(error) {
      gl.bindVertexArray(null);
      gl.deleteVertexArray(vao);
      for(const b of buffers)gl.deleteBuffer(b);
      throw error;
    }
    gl.bindVertexArray(null);
    this.request();
  }
  updateDynamicLineOverlay(key,positions) {
    const overlay=this[key];
    if(!overlay)return;
    if(!(positions instanceof Float32Array))positions=Float32Array.from(positions);
    if(positions.length/3>overlay.capacity)throw new Error("The "+key+" overlay update exceeds its allocated capacity.");
    if(positions.length){
      const gl=this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER,overlay.position);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,positions);
    }
    overlay.count=positions.length/3;
    this.request();
  }
  setClothDynamicsVisible(visible) {this.clothDynamicsVisible=!!visible;this.request();}
  clearClothDynamics() {this.clearLineOverlay("dynamics");this.clearLineOverlay("clothPins");}
  setLineOverlay(key,shapes) {
    if(!this.attrs.length)throw new Error("Line overlays require the preview shader program.");
    this.clearLineOverlay(key);
    const geometry=collisionOverlayGeometry(shapes,key==="collision"?Infinity:500000);
    if(!geometry.indices.length){this.request();return;}
    const gl=this.gl,vao=gl.createVertexArray(),buffers=[];
    if(!vao)throw new Error("The GPU could not allocate the "+key+" overlay vertex array.");
    gl.bindVertexArray(vao);
    try {
      const position=this.buffer(gl.ARRAY_BUFFER,geometry.positions);buffers.push(position);
      gl.bindBuffer(gl.ARRAY_BUFFER,position);
      gl.enableVertexAttribArray(this.attrs[0]);gl.vertexAttribPointer(this.attrs[0],3,gl.FLOAT,false,0,0);
      const index=this.buffer(gl.ELEMENT_ARRAY_BUFFER,geometry.indices);buffers.push(index);
      const p=geometry.positions,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
      for(let i=0;i<p.length;i+=3)for(let k=0;k<3;k++){min[k]=Math.min(min[k],p[i+k]);max[k]=Math.max(max[k],p[i+k]);}
      this[key]={vao,position,index,count:geometry.indices.length,bounds:{min,max}};
    } catch(error) {
      gl.bindVertexArray(null);
      gl.deleteVertexArray(vao);
      for(const b of buffers)gl.deleteBuffer(b);
      throw error;
    }
    gl.bindVertexArray(null);
    this.request();
  }
  clearLineOverlay(key) {
    const gl=this.gl,overlay=this[key];
    if(!overlay)return;
    gl.deleteVertexArray(overlay.vao);
    gl.deleteBuffer(overlay.position);
    if(overlay.index)gl.deleteBuffer(overlay.index);
    this[key]=null;
  }
  // Frame a standalone line overlay: fit the line geometry to the viewport
  // and reset the orbit, so a hull or box is visible without a model.
  frameLineOverlay(key) {
    const overlay=this[key];
    if(!overlay)return false;
    const {min,max}=overlay.bounds;
    const center=min.map((x,i)=>(x+max[i])/2);
    const size=max.map((x,i)=>x-min[i]);
    const scale=2/(Math.max(...size)||1);
    // radius is in world units, like center: focus fits the sphere, so an
    // overlay without it was framed at an arbitrary unit radius.
    this.box={center,scale,radius:Math.hypot(...size)/2};
    this.yaw=.65;this.pitch=.32;this.distance=4.25;this.pan=[0,0,0];
    if(this.fly)this.resetFlyFromOrbit();
    this.request();return true;
  }
  frameCollision() { return this.frameLineOverlay("collision"); }
  // keepCamera restores the orbit state after a model swap, so a display
  // toggle can re-upload the same asset without reframing it.
  setModel(meshes,{demo=false,keepCamera=false}={}) {
    this.invalidateMaterialStages();
    this.clearMeshes();
    try{for(const m of meshes)this.meshes.push(this.upload(m));}
    catch(e){this.clearMeshes();throw e;}
    const selection=this.selected;
    const camera=keepCamera?{yaw:this.yaw,pitch:this.pitch,distance:this.distance,pan:this.pan.slice()}:null;
    this.modelMeshes=meshes;this.fullBox=bounds(meshes);this.box=this.fullBox;
    this.meshBounds=new Map();this.selected=-1;this.demoFrame=demo;this.rampIndices=null;
    this.box=this.sharedFrame?sharedBox(this.sharedFrame):this.fullBox;
    this.reset();
    if(camera&&selection>=0)this.selectSubmesh(selection);
    if(camera){this.yaw=camera.yaw;this.pitch=camera.pitch;this.distance=camera.distance;this.pan=camera.pan;this.request();}
  }
  // Bind-pose skeleton from G1MS plus the joint palettes. Pose overrides are
  // local rotations keyed by local joint index; the inverse bind matrices come
  // from the bind pose, so an unposed skeleton produces identity skin matrices.
  setSkeleton(skeleton,palettes,inverseBinds=null) {
    this.skeleton=null;this.palettes=null;this.pose=new Map();
    this.bindWorlds=null;this.invBind=null;this.inverseBinds=null;this.skinWorlds=null;this.skinMatrixCache=new Map();
    if(skeleton) {
      let bind;
      try {bind=bindTransforms(skeleton.joints);}
      catch {this.request();return false;}
      this.skeleton=skeleton;this.palettes=palettes??null;
      this.inverseBinds=inverseBinds??null;
      this.bindWorlds=bind.worlds;this.invBind=bind.inverses;this.skinWorlds=bind.worlds;
    }
    this.request();return true;
  }
  poseJoint(index,rotation) {
    if(!this.skeleton)return false;
    if(rotation)this.pose.set(index,rotation);else this.pose.delete(index);
    this.skinWorlds=computeWorlds(this.skeleton.joints,this.pose);
    this.skinMatrixCache.clear();
    this.request();return true;
  }
  // Replace a sampled pose in one operation and discard cached skin matrices.
  setPose(pose) {
    if(!this.skeleton)return false;
    const next=pose instanceof Map?pose:new Map(),worlds=computeWorlds(this.skeleton.joints,next);
    if(worlds.some(matrix=>!matrix.every(Number.isFinite)))
      throw new Error("Motion produces a non-finite skeleton transform.");
    this.pose=next;this.skinWorlds=worlds;
    this.skinMatrixCache.clear();
    this.request();return true;
  }
  // The submesh selects a palette by index. Palette joints index local
  // G1MS joint records for the single supported skeleton.
  paletteEntries(mesh) {
    return this.palettes?.[mesh.paletteIndex]??[];
  }
  // One mat4 per palette slot: animated world * inverse bind.
  skinMatrixFor(mesh) {
    const worlds=this.skinWorlds??this.bindWorlds, entries=this.paletteEntries(mesh);
    const meshType=mesh.meshType??0;
    // Cloth and ordinary meshes can never share a cached palette: their
    // inverse binds come from different sources (G1MM vs the derived bind).
    const cacheKey=(meshType===1?"cloth:":"ordinary:")+mesh.paletteIndex;
    const cached=this.skinMatrixCache.get(cacheKey);
    if(cached)return cached;
    const count=Math.min(entries.length,MAX_BLEND_SLOTS),data=new Float32Array(count*16);
    for(let slot=0;slot<count;slot++){
      const entry=entries[slot];
      const local=entry.joint;
      const inverseBind=inverseBindFor(entry,meshType,this.invBind,this.inverseBinds);
      data.set(multiply(worlds?.[local]??IDENTITY,inverseBind??IDENTITY),slot*16);
    }
    if(count)this.skinMatrixCache.set(cacheKey,data);
    return data;
  }
  selectSubmesh(index) {
    if(!Number.isInteger(index)||!this.modelMeshes)return false;
    if(index===-1)this.box=this.sharedFrame?sharedBox(this.sharedFrame):this.fullBox;
    else {
      const mesh=this.modelMeshes.find(m=>m.index===index);
      if(!mesh)return false;
      if(!this.meshBounds.has(index))this.meshBounds.set(index,bounds([mesh]));
      this.box=this.meshBounds.get(index);
    }
    // Keep the orbit angle while framing the selected geometry.
    const fit=this.fitDistance();
    this.selected=index;this.distance=this.demoFrame&&index===-1?fit/1.2:fit;this.pan=[0,0,0];
    if(this.preserveFitOnResize)this.fitDenominator=fit;
    this.request();
    return true;
  }
  setTexture(image, role = ROLES.UNKNOWN) {
    this.invalidateMaterialStages();
    const gl=this.gl;gl.activeTexture(gl.TEXTURE0);
    this.textureRole = role ?? ROLES.UNKNOWN;
    if(this.texture){gl.deleteTexture(this.texture);this.texture=null;}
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
    }this.textureAlpha=image?.rgba?alphaClass(image):"opaque";this.request();
  }
  // Per-material diffuse textures for automatic stage assignment. Each entry
  // is the decoded image for one material index; meshes without an entry fall
  // back to the single preview texture. Replacing the map releases the old
  // GPU textures.
  setMaterialTextures(images) {
    this.invalidateMaterialStages();
    const gl=this.gl;
    for(const texture of this.materialTextures?.values()??[])gl.deleteTexture(texture);
    this.materialTextures=new Map();this.materialAlpha=new Map();this.materialRoles=new Map();
    const entries=images instanceof Map?images:new Map(Object.entries(images??{}));
    try {
      for(const [material,image] of entries) {
        const index=Number(material);
        if(!Number.isSafeInteger(index)||index<0||!image?.rgba)continue;
        const max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
        if(image.width>max||image.height>max)throw new Error("Texture exceeds this GPU's size limit.");
        const texture=gl.createTexture();
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,image.rgba);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);
        if(!texture||gl.getError()!==gl.NO_ERROR){gl.deleteTexture(texture);throw new Error("The GPU could not upload a material texture.");}
        this.materialTextures.set(index,texture);
        this.materialAlpha.set(index,alphaClass(image));
      }
    } catch(error) {
      // A later failure must not leave earlier uploads bound: release every
      // texture this call created and keep the maps empty.
      for(const texture of this.materialTextures.values())gl.deleteTexture(texture);
      this.materialTextures=new Map();this.materialAlpha=new Map();this.materialRoles=new Map();
      throw error;
    }
    this.request();
  }
  // Build an isolated material replacement. `preflight(plan)` runs before the
  // first GL allocation and may return false or {ok:false, reason} to refuse.
  // It is the caller's place to apply its accepted byte/count ledger. The
  // renderer deliberately does not keep a cross-viewport cache or ledger.
  stageMaterialResources({images=new Map(),roles=new Map(),fallbackImage, fallbackRole=ROLES.UNKNOWN,
    preflight=null,onCleanupFailure=null}={}) {
    if(this.disposed)throw new Error("Cannot stage materials on a disposed viewport.");
    const entries=images instanceof Map?images:new Map(Object.entries(images??{}));
    const roleEntries=roles instanceof Map?roles:new Map(Object.entries(roles??{}));
    const materialIndex=value=>{
      if(typeof value==="number"&&Number.isSafeInteger(value)&&value>=0)return value;
      if(typeof value==="string"&&/^(0|[1-9][0-9]*)$/.test(value)) {
        const index=Number(value);if(Number.isSafeInteger(index))return index;
      }
      throw new Error("Material IDs must be canonical non-negative safe integers.");
    };
    const planned=[],materialIds=new Set();
    for(const [material,image] of entries) {
      const index=materialIndex(material);
      if(materialIds.has(index))throw new Error(`Duplicate canonical material ID: ${index}.`);
      materialIds.add(index);
      if(!image||!image.rgba)throw new Error(`Material ${index} has no pixel data.`);
      if(!Number.isSafeInteger(image.width)||image.width<1||!Number.isSafeInteger(image.height)||image.height<1||
        !Number.isSafeInteger(image.width*image.height*4)||image.rgba.byteLength!==image.width*image.height*4)
        throw new Error(`Material ${index} has invalid texture dimensions or pixel data.`);
      planned.push({kind:"material",index,image});
    }
    const hasFallback=Object.prototype.hasOwnProperty.call(arguments[0]??{},"fallbackImage");
    if(hasFallback&&fallbackImage!=null) {
      if(!fallbackImage.rgba||!Number.isSafeInteger(fallbackImage.width)||fallbackImage.width<1||
        !Number.isSafeInteger(fallbackImage.height)||fallbackImage.height<1||
        !Number.isSafeInteger(fallbackImage.width*fallbackImage.height*4)||
        fallbackImage.rgba.byteLength!==fallbackImage.width*fallbackImage.height*4)
        throw new Error("Fallback texture has invalid dimensions or pixel data.");
      planned.push({kind:"fallback",image:fallbackImage});
    }
    const roleIds=new Set(),normalizedRoles=[];
    for(const [material,role] of roleEntries) {
      const index=materialIndex(material);
      if(roleIds.has(index))throw new Error(`Duplicate canonical material role ID: ${index}.`);
      roleIds.add(index);normalizedRoles.push([index,role]);
    }
    const gl=this.gl;
    if(gl.isContextLost?.())throw new Error("Cannot stage materials while the WebGL context is lost.");
    const max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    for(const item of planned)if(item.image.width>max||item.image.height>max)
      throw new Error("Texture exceeds this GPU's size limit.");
    const bytes=planned.reduce((sum,item)=>sum+Math.max(item.image.rgba.byteLength,
      Number(item.image.width)*Number(item.image.height)*4),0);
    const plan=Object.freeze({textureCount:planned.length,bytes,
      materials:planned.filter(x=>x.kind==="material").length,fallback:planned.some(x=>x.kind==="fallback")});
    const planningGeneration=this.materialGeneration;
    const decision=preflight?.(plan);
    if(decision===false||decision?.ok===false)throw new Error(decision?.reason||"Material texture preflight refused the staged resources.");
    if(this.disposed||this.materialGeneration!==planningGeneration||gl.isContextLost?.())
      throw new Error("Material state changed during preflight.");
    const resources=[];
    const stage={owner:this,generation:this.materialGeneration,state:"staging",resources,
      textures:new Map(),alpha:new Map(),roles:new Map(),hasFallback,fallback:null,
      fallbackAlpha:"opaque",fallbackRole:fallbackRole??ROLES.UNKNOWN,onCleanupFailure};
    for(const [index,role] of normalizedRoles)stage.roles.set(index,role);
    this.materialStages.add(stage);
    try {
      for(const item of planned) {
        const image=item.image;
        if(gl.isContextLost?.())throw new Error("The WebGL context was lost while staging materials.");
        const texture=gl.createTexture();
        if(!texture)throw new Error("The GPU could not allocate a material texture.");
        resources.push(texture);
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,image.rgba);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);
        if(gl.getError()!==gl.NO_ERROR||gl.isContextLost?.())throw new Error("The GPU could not upload a material texture.");
        if(item.kind==="fallback") {stage.fallback=texture;stage.fallbackAlpha=alphaClass(image);}
        else {stage.textures.set(item.index,texture);stage.alpha.set(item.index,alphaClass(image));}
      }
      stage.state="ready";return stage;
    } catch(error) {
      this.rollbackMaterialResources(stage);
      throw error;
    }
  }
  // Hosts call this when their own context/model identity changes. setModel()
  // and dispose() call it automatically.
  invalidateMaterialStages() {
    this.materialGeneration=(this.materialGeneration??0)+1;
    for(const stage of [...(this.materialStages??[])])this.rollbackMaterialResources(stage);
  }
  // `isCurrent` must check caller identity/liveness immediately before swap.
  // Model replacement and disposal invalidate every outstanding stage.
  commitMaterialResources(stage,options={}) {
    if(!this.materialStages.has(stage)||stage?.owner!==this||stage.state!=="ready")return false;
    const isCurrent=typeof options?.isCurrent==="function"?options.isCurrent:()=>true;
    let current=false;
    try{current=!this.disposed&&stage.generation===this.materialGeneration&&!this.gl.isContextLost?.()&&isCurrent();}
    catch{current=false;}
    // Caller guards may synchronously cause a model swap or another commit.
    // Recheck renderer-owned identity after the untrusted callback returns.
    current=current&&!this.disposed&&this.materialStages.has(stage)&&stage.state==="ready"&&
      stage.owner===this&&stage.generation===this.materialGeneration&&!this.gl.isContextLost?.();
    if(!current) {
      this.rollbackMaterialResources(stage);return false;
    }
    // A commit replaces the entire effective texture set: a material-only
    // stage releases the previous fallback too, so no stale pane texture lives
    // on after replacement.
    const old=[...this.materialTextures.values()];if(this.texture)old.push(this.texture);
    this.materialTextures=stage.textures;this.materialAlpha=stage.alpha;this.materialRoles=stage.roles;
    this.texture=stage.hasFallback?stage.fallback:null;
    this.textureAlpha=stage.hasFallback?stage.fallbackAlpha:"opaque";
    this.textureRole=stage.hasFallback?stage.fallbackRole:ROLES.UNKNOWN;
    stage.state="committed";this.materialStages.delete(stage);this.materialGeneration++;
    for(const pending of [...this.materialStages])this.rollbackMaterialResources(pending);
    this._disposeMaterialResources(old,stage.onCleanupFailure);
    this.request();return true;
  }
  rollbackMaterialResources(stage) {
    if(!this.materialStages.has(stage)||stage?.owner!==this||stage.state==="committed"||stage.state==="rolled-back")return false;
    this.materialStages.delete(stage);stage.state="rolled-back";
    this._disposeMaterialResources(stage.resources,stage.onCleanupFailure);stage.resources.length=0;return true;
  }
  _disposeMaterialResources(resources,onCleanupFailure) {
    const failures=[];
    if(!(this.materialCleanupQuarantine instanceof Set))this.materialCleanupQuarantine=new Set();
    for(const texture of new Set(resources))try{this.gl.deleteTexture(texture);this.materialCleanupQuarantine.delete(texture);}catch(error){
      const failure={texture,error};failures.push(failure);this.materialCleanupQuarantine.add(texture);
      try{onCleanupFailure?.(failure);}catch{}
    }
    return failures;
  }
  // Sampler policy state for the material textures. Roles come from decoded
  // evidence (see sampler-policy.js); overrides are user choices in the
  // inspector. Both are plain maps keyed by material index.
  setMaterialRoles(roles) {
    this.invalidateMaterialStages();
    this.materialRoles=new Map();
    for(const [material, role] of roles instanceof Map ? roles : Object.entries(roles ?? {})) {
      const index=Number(material);
      if(Number.isSafeInteger(index) && index >= 0) this.materialRoles.set(index, role);
    }
    this.request();
  }
  setSamplerOverrides(overrides) {
    this.samplerOverrides=overrides instanceof Map ? new Map(overrides) : new Map(Object.entries(overrides ?? {}));
    this.request();
  }
  materialRole(material) {
    const index=Number.isSafeInteger(material) ? material : 0;
    return this.materialRoles?.get(index) ?? this.textureRole ?? ROLES.UNKNOWN;
  }
  // Resolve and bind one sampler through a WebGLSampler object on the given
  // texture unit. The fidelity matrix found independent sampler objects over
  // one texture exact, so this is the hardware-first path. Without sampler
  // objects (older mocks, a lost context) the texture's own parameters remain
  // in effect and the resolved state is still returned for inspection.
  applySampler(unit, role, material = null) {
    const gl=this.gl, override=material === null ? null : this.samplerOverrides?.get(material);
    const state=resolveSamplerPolicy(role, override, {mipmaps:false});
    if(typeof gl?.createSampler !== "function" || typeof gl.bindSampler !== "function") return state;
    if(!this.samplerCache) this.samplerCache=new Map();
    const key=samplerStateKey(state);
    let sampler=this.samplerCache.get(key);
    if(!sampler) {
      sampler=gl.createSampler();
      if(!sampler) return state;
      gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, gl[MIN_FILTER_ENUMS[state.minFilter]]);
      gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, gl[MAG_FILTER_ENUMS[state.magFilter]]);
      gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, gl[WRAP_ENUMS[state.wrapS]]);
      gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, gl[WRAP_ENUMS[state.wrapT]]);
      if(state.comparison && gl.TEXTURE_COMPARE_MODE !== undefined) {
        gl.samplerParameteri(sampler, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
        gl.samplerParameteri(sampler, gl.TEXTURE_COMPARE_FUNC, gl.LESS);
      }
      this.samplerCache.set(key, sampler);
    }
    gl.bindSampler(unit, sampler);
    return state;
  }
  // EXPERIMENTAL: designate a decoded G1T texture as the toon ramp. The row
  // mapping v = (rampIndex - 0.5) / height is unverified for this game.
  setRampTexture(image) {
    const gl=this.gl;gl.activeTexture(gl.TEXTURE0);
    if(!image?.rgba){
      if(this.rampTexture)gl.deleteTexture(this.rampTexture);
      this.rampTexture=null;this.rampHeight=0;gl.activeTexture(gl.TEXTURE0);this.request();return;
    }
    const max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if(image.width>max||image.height>max)throw new Error("Ramp texture exceeds this GPU's size limit.");
    const next=gl.createTexture();
    if(!next)throw new Error("The GPU could not upload this ramp texture.");
    try{
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,next);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,image.rgba);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      if(gl.getError()!==gl.NO_ERROR)throw new Error("The GPU could not upload this ramp texture.");
    }catch(e){
      gl.deleteTexture(next);gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.rampTexture);throw e;
    }finally{gl.activeTexture(gl.TEXTURE0);}
    if(this.rampTexture)gl.deleteTexture(this.rampTexture);
    this.rampTexture=next;this.rampHeight=image.height;this.request();
  }
  // Submesh indices hidden by the mesh-group toggles. A selected submesh is
  // still drawn so an explicit choice always previews.
  setHidden(indices) {this.hidden=new Set(indices??[]);this.request();}
  // Raw rampIndex per material parameter group (see ramp.js). The renderer
  // maps each mesh's material index to a row v coordinate at draw time.
  setRampIndices(indices) {this.rampIndices=Array.isArray(indices)?indices:null;this.request();}
  // Frame the model by fitting its bounding sphere with a small margin for the
  // actual canvas aspect. Reset view and double-click use the same rule.
  // Pure read: diagnostics and camera normalization may call this between a
  // layout change and the ResizeObserver without erasing the old denominator.
  fitDistance(radius = (this.box?.radius ?? 1) * (this.box?.scale ?? 1)) {
    if(this.sharedFrame?.fitDistance)return this.sharedFrame.fitDistance();
    if(Number.isFinite(this.sharedFrame?.distance))return this.sharedFrame.distance;
    const aspect = this.canvas?.clientWidth && this.canvas?.clientHeight
      ? this.canvas.clientWidth / this.canvas.clientHeight : 1;
    return fitFocusDistance(radius, aspect);
  }
  // Real viewport resize: rescale the orbit distance by the ratio of the new
  // fit to the recorded denominator so a full fit stays a full fit and a manual
  // zoom keeps its normalized ratio. Never guesses a constraining axis.
  rescaleForResize() {
    if(this.disposed||!this.preserveFitOnResize)return;
    const c=this.canvas;
    if(!c?.clientWidth||!c?.clientHeight)return;
    const previous=this.fitDenominator,next=this.fitDistance();
    if(!Number.isFinite(next)||next<=0)return;
    if(Number.isFinite(previous)&&previous>0&&Math.abs(next-previous)>1e-9){
      if(Number.isFinite(this.distance)&&this.distance>0
        &&!this.cameraOverride&&(!this.fly||this.cameraMode===CAMERA_MODES.ORBIT))
        this.distance=Math.max(.35,Math.min(35,next*(this.distance/previous)));
      if(this.cameraSaved&&Number.isFinite(this.cameraSaved.distance)&&this.cameraSaved.distance>0)
        this.cameraSaved.distance=Math.max(.35,Math.min(35,next*(this.cameraSaved.distance/previous)));
    }
    this.fitDenominator=next;
  }
  // Compare-only common framing: frame is null (restore per-model fit-each) or
  // {center, scale, radius, groundY, fov} from both models' raw model-space
  // bounds. Identical box, FOV and bounded distance in both panes mean one
  // model unit projects to the same length and Y=groundY aligns on screen.
  // Preserves the normalized orbit zoom ratio across the transition.
  setSharedFrame(frame) {
    const valid=frame && Array.isArray(frame.center) && frame.center.length===3
      && frame.center.every(Number.isFinite) && Number.isFinite(frame.scale) && frame.scale>0
      && Number.isFinite(frame.radius) && frame.radius>=0;
    const denominator=this.fitDenominator>0?this.fitDenominator:this.fitDistance();
    const zoom=Number.isFinite(this.distance)&&this.distance>0&&denominator>0?this.distance/denominator:1;
    this.sharedFrame=valid?{center:[...frame.center],scale:frame.scale,radius:frame.radius,
      groundY:Number.isFinite(frame.groundY)?frame.groundY:0,
      fov:Number.isFinite(frame.fov)?frame.fov:Math.PI/4,
      distance:frame.distance,fitDistance:frame.fitDistance,onResize:frame.onResize}:null;
    this.box=this.sharedFrame?sharedBox(this.sharedFrame):(this.fullBox??{center:[0,0,0],scale:1,radius:1});
    const fit=this.fitDistance();
    this.fitDenominator=this.preserveFitOnResize?fit:0;
    this.distance=Math.max(.35,Math.min(35,fit*Math.max(.01,Math.min(100,zoom))));
    this.request();
    return {fit,zoom:this.distance/fit};
  }
  reset() {this.yaw=.65;this.pitch=.32;const fit=this.fitDistance();this.distance=this.demoFrame?fit/1.2:fit;this.pan=[0,0,0];
    if(this.preserveFitOnResize)this.fitDenominator=fit;
    if(this.fly)this.resetFlyFromOrbit();
    this.request();}
  // Drive the viewport from an authored camera track (G1A opcode 102) instead
  // of the orbit. The orbit state is snapshotted once when an override first
  // becomes active and restored when it is cleared, so free orbit resumes
  // exactly where it left off. state = {eye, at, up, fov} is world space with
  // fov in radians; up defaults to (0, 1, 0). A null state clears the override.
  setCameraOverride(state) {
    if(state) {
      for(const key of ["eye","at"]) {
        const vector=state[key];
        if(!vector||vector.length<3||![vector[0],vector[1],vector[2]].every(Number.isFinite))
          throw new Error("Camera "+key+" must be three finite components.");
      }
      if(!Number.isFinite(state.fov))throw new Error("Camera fov must be finite.");
      if(!this.cameraOverride)this.cameraSaved={yaw:this.yaw,pitch:this.pitch,distance:this.distance,pan:[...this.pan]};
      this.cameraOverride=state;
    } else {
      this.cameraOverride=null;
      if(this.cameraSaved) {
        this.yaw=this.cameraSaved.yaw;this.pitch=this.cameraSaved.pitch;
        this.distance=this.cameraSaved.distance;this.pan=this.cameraSaved.pan;
        this.cameraSaved=null;
      }
    }
    this.request();
  }
  // ---- Free exploration camera (explore-camera.js) ----
  // The orbit fields (yaw/pitch/distance/pan) are never written while a free
  // camera is active, and a mode switch never touches the loaded scene: the
  // meshes, textures, overlays and this.box stay exactly as they were.
  setCameraMode(mode) {
    this.cameraMode=mode===CAMERA_MODES.FLY||mode===CAMERA_MODES.WALK?mode:CAMERA_MODES.ORBIT;
    this.request();return this.cameraMode;
  }
  setFlySensitivity(value) {
    if(Number.isFinite(value)&&value>0)this.flySensitivity=value;
    return this.flySensitivity;
  }
  // Replace the free camera state; null returns to orbit.
  setFlyCamera(state) {
    if(!state){this.fly=null;this.cameraMode=CAMERA_MODES.ORBIT;}
    else this.fly={position:[...state.position],yaw:state.yaw,pitch:state.pitch,velocity:[...(state.velocity??[0,0,0])]};
    this.request();return this.fly;
  }
  // Start the free camera where the orbit camera is.
  resetFlyFromOrbit() {
    this.fly={position:orbitEye({yaw:this.yaw,pitch:this.pitch,distance:this.distance,pan:this.pan}),
      yaw:this.yaw,pitch:this.pitch,velocity:[0,0,0]};
    return this.fly;
  }
  // Apply one framing pose in the camera's normalized space: orbit moves its
  // pivot and distance, free-fly keeps yaw/pitch and backs away along the view
  // direction. The scene is never modified.
  applyFocusPose(center,radius) {
    const aspect=this.canvas?.clientWidth&&this.canvas?.clientHeight
      ? this.canvas.clientWidth/this.canvas.clientHeight : 1;
    const distance=fitFocusDistance(radius,aspect);
    if(this.cameraMode===CAMERA_MODES.ORBIT){this.pan=[...center];this.distance=distance;}
    else if(this.fly){
      const forward=flyForward(this.fly.yaw,this.fly.pitch);
      this.fly.position=center.map((value,i)=>value-forward[i]*distance);
      this.fly.velocity=[0,0,0];
    } else return false;
    this.request();return true;
  }
  // Frame the current selection (a selected submesh, else the whole model or
  // overlay) in either camera. Geometry is normalized around box.center, so
  // the selection's camera-space centre is the origin and its radius is the
  // stored bounding-sphere radius times the view scale.
  focusCamera() {
    const box=this.box;
    if(!box)return false;
    return this.applyFocusPose([0,0,0],(box.radius??1)*(box.scale??1));
  }
  // Frame a world-space AABB (rotation and scale already baked into its
  // corners by the caller). Returns false when the bounds cannot be resolved.
  focusBounds(bounds) {
    const valid=bounds&&Array.isArray(bounds.min)&&Array.isArray(bounds.max)&&
      bounds.min.length===3&&bounds.max.length===3&&
      [...bounds.min,...bounds.max].every(Number.isFinite)&&
      bounds.min.every((value,i)=>value<=bounds.max[i]);
    if(!valid)return false;
    const aspect=this.canvas?.clientWidth&&this.canvas?.clientHeight
      ? this.canvas.clientWidth/this.canvas.clientHeight : 1;
    const exploring=this.cameraMode!==CAMERA_MODES.ORBIT&&!!this.fly;
    const pose=focusPose({bounds,transform:this.box??{},yaw:exploring?this.fly.yaw:this.yaw,
      pitch:exploring?this.fly.pitch:this.pitch,mode:this.cameraMode,aspect});
    return pose?this.applyFocusPose(pose.center,pose.radius):false;
  }
  setPreviewLight(light={}) {
    const src = light && typeof light === "object" ? light : {};
    const hasPreset = src.preset != null || src.lightingPreset != null || src.lightPreset != null || src.studioPreset != null || src.mode != null || src.lightingMode != null || src.presetId != null;
    let base = {...this.previewLight};
    if (hasPreset) {
      for (const k of ["fillIntensity","fill","rimIntensity","rim","ambientIntensity","ambient","keyColor","ambientTint","fillColor","rimColor","unlit"]) delete base[k];
    }
    this.previewLight=normalizePreviewLight({...base,...src});
    this.request();
    return {...this.previewLight};
  }
  resetPreviewLight() {
    this.previewLight={...DEFAULT_PREVIEW_LIGHT};
    this.request();
    return {...this.previewLight};
  }
  getPreviewLight() {
    return {...this.previewLight};
  }
  setPreviewGloss(value = DEFAULT_PREVIEW_GLOSS) {
    this.previewGloss = normalizePreviewGloss(value);
    this.request();
    return this.previewGloss;
  }
  getPreviewGloss() {
    return normalizePreviewGloss(this.previewGloss);
  }
  resetPreviewGloss() {
    return this.setPreviewGloss(DEFAULT_PREVIEW_GLOSS);
  }
  setPreviewPointLight(patch={}) {
    const src = patch && typeof patch === "object" ? patch : {};
    this.previewPointLight = normalizePreviewPointLight({...this.previewPointLight, ...src});
    this.request();
    return this.getPreviewPointLight();
  }
  getPreviewPointLight() {
    const p = normalizePreviewPointLight(this.previewPointLight);
    return {enabled:p.enabled, intensity:p.intensity, position:[...p.position], color:[...p.color], range:p.range};
  }
  resetPreviewPointLight() {
    this.previewPointLight = normalizePreviewPointLight(null);
    this.request();
    return this.getPreviewPointLight();
  }
  request() {if(this.disposed)return;if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;if(!this.disposed)this.draw();});}
  draw() {
    if(this.disposed)return;
    const gl=this.gl,c=this.canvas;if(!c.clientWidth||!c.clientHeight)return;
    const studioGroup=this.studioSceneVisible?this.studioSceneGroup:null;
    const dpr=Math.min(devicePixelRatio||1,2),w=Math.round(c.clientWidth*dpr),h=Math.round(c.clientHeight*dpr);
    if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
    gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);if(this.cull)gl.enable(gl.CULL_FACE);else gl.disable(gl.CULL_FACE);gl.useProgram(this.prog);
    // Keep the demo in frame on portrait canvases, including after a resize.
    let eye,target=this.pan,up=[0,1,0],fov=Math.PI/4;
    if(this.cameraOverride&&!studioGroup) {
      // Authored eye/at are world-space, so normalize them with the same
      // center/scale transform the vertex shader applies to the geometry.
      const box=this.box,override=this.cameraOverride;
      eye=override.eye.map((x,i)=>(x-box.center[i])*box.scale);
      target=override.at.map((x,i)=>(x-box.center[i])*box.scale);
      up=override.up??up;
      // Same guard as the reference viewer: keep the default 45 deg otherwise.
      if(override.fov>0.05&&override.fov<3)fov=override.fov;
    } else if(this.cameraMode!==CAMERA_MODES.ORBIT&&this.fly) {
      // Free exploration camera: the eye is its own position, outside the
      // orbit pivot, and looks along its yaw/pitch.
      eye=[...this.fly.position];
      const forward=flyForward(this.fly.yaw,this.fly.pitch);
      target=[eye[0]+forward[0],eye[1]+forward[1],eye[2]+forward[2]];
    } else {
      eye=orbitEye({yaw:this.yaw,pitch:this.pitch,pan:this.pan,
        distance:this.distance/(this.demoFrame?Math.min(1,w/h):1)});
    }
    // Authored cameras can sit far from the framed geometry; extend the far
    // plane with the view distance so the model stays visible. The clamp keeps
    // the projection finite and its depth range usable.
    const far=Math.min(1e5,Math.max(100,Math.hypot(eye[0]-target[0],eye[1]-target[1],eye[2]-target[2])*2+10));
    const vp=multiply(perspective(w/h,fov,far),lookAt(eye,target,up)),l=this.loc;
    gl.uniformMatrix4fv(l.uVP,false,vp);gl.uniform1i(l.uMap,0);gl.uniform3fv(l.uEye,eye);
    const previewLight=normalizePreviewLight(this.previewLight);
    const resolvedLight=resolvePreviewLighting(previewLight);
    const pointLight=normalizePreviewPointLight(this.previewPointLight);
    const pointActive=isPreviewPointLightActive(pointLight);
    gl.uniform1i(l.uDemo,!studioGroup&&this.demoFrame&&isDefaultNeutralLighting(previewLight)&&!pointActive?1:0);
    const previewLightDir=previewLightDirection(previewLight.yawDeg);
    if(l.uLightDir)gl.uniform3f(l.uLightDir,previewLightDir[0],previewLightDir[1],previewLightDir[2]);
    if(l.uLightIntensity)gl.uniform1f(l.uLightIntensity,previewLight.intensity);
    if(l.uFillIntensity)gl.uniform1f(l.uFillIntensity,resolvedLight.fillIntensity);
    if(l.uRimIntensity)gl.uniform1f(l.uRimIntensity,resolvedLight.rimIntensity);
    if(l.uAmbientIntensity)gl.uniform1f(l.uAmbientIntensity,resolvedLight.ambientIntensity);
    if(l.uKeyColor)gl.uniform3f(l.uKeyColor,resolvedLight.keyColor[0],resolvedLight.keyColor[1],resolvedLight.keyColor[2]);
    if(l.uFillColor)gl.uniform3f(l.uFillColor,resolvedLight.fillColor[0],resolvedLight.fillColor[1],resolvedLight.fillColor[2]);
    if(l.uRimColor)gl.uniform3f(l.uRimColor,resolvedLight.rimColor[0],resolvedLight.rimColor[1],resolvedLight.rimColor[2]);
    if(l.uAmbientTint)gl.uniform3f(l.uAmbientTint,resolvedLight.ambientTint[0],resolvedLight.ambientTint[1],resolvedLight.ambientTint[2]);
    if(l.uUnlit)gl.uniform1f(l.uUnlit,resolvedLight.unlit?1:0);
    if(l.uGlossIntensity)gl.uniform1f(l.uGlossIntensity,normalizePreviewGloss(this.previewGloss));
    if(l.uPointEnabled)gl.uniform1f(l.uPointEnabled,pointActive?1:0);
    if(l.uPointPosition)gl.uniform3f(l.uPointPosition,pointLight.position[0],pointLight.position[1],pointLight.position[2]);
    if(l.uPointIntensity)gl.uniform1f(l.uPointIntensity,pointLight.intensity);
    if(l.uPointColor)gl.uniform3f(l.uPointColor,pointLight.color[0],pointLight.color[1],pointLight.color[2]);
    if(l.uPointFalloff)gl.uniform1f(l.uPointFalloff,0.35/(pointLight.range*pointLight.range));
    // Unit 2 keeps the ramp separate from the diffuse map (0) and bones (1).
    if(this.rampTexture){
      this.applySampler(2,ROLES.TOON_RAMP);
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,this.rampTexture);
      gl.activeTexture(gl.TEXTURE0);gl.uniform1i(l.uRamp,2);
    }else gl.uniform1i(l.uRamp,0);
    if(this.grid && this.gridMesh) {
      gl.uniform3f(l.uCenter,0,0,0);gl.uniform1f(l.uScale,1);gl.uniform1i(l.uFlat,1);gl.uniform1i(l.uTextured,0);
      gl.uniform1i(l.uSkinned,0);
      if(this.demoFrame)gl.uniform4f(l.uColor,.22,.27,.35,1);else gl.uniform4f(l.uColor,.29,.35,.46,1);
      gl.bindVertexArray(this.gridMesh.vao);gl.drawArrays(gl.LINES,0,this.gridMesh.count);
    }
    const drawBox=studioGroup?.box??this.box;
    gl.uniform3fv(l.uCenter,drawBox.center);gl.uniform1f(l.uScale,drawBox.scale);
    let maxBoneRows=null,uploadedPalette=null;
    // Split the visible meshes into the opaque pass and a blended pass drawn
    // back to front, so semi-transparent textures do not hide behind each other.
    const visible=studioGroup?visibleStudioMeshes(studioGroup,this.studioVisiblePartIds):this.meshes.filter(m=>this.selected>=0?m.index===this.selected:!this.hidden?.has(m.index));
    if(!studioGroup&&this.nativeMounts){
      for(let i=0;i<visible.length;i++)visible[i]=this.nativeMounts.cloth.get(visible[i].index)??visible[i];
      if(this.selected<0)visible.push(...this.nativeMounts.props);
    }
    const alphaOf=m=>{
      if(m.nativeMount)return m.nativeAlpha;
      if(studioGroup)return m.studioAlpha??"opaque";
      const key=m.material??0;
      if(this.materialTextures?.has(key))return this.materialAlpha?.get(key)??"opaque";
      return this.textureAlpha??"opaque";
    };
    const blended=!this.wire?visible.filter(m=>m.hasUV&&alphaOf(m)==="blend"):[];
    const depth=m=>{
      // The centroid is in model space; the eye is in the normalized space the
      // vertex shader produces, so apply the same center/scale transform.
      const c=m.center??[0,0,0], b=drawBox;
      let total=0;
      for(let i=0;i<3;i++){const delta=(c[i]-b.center[i])*b.scale-eye[i];total+=delta*delta;}
      return total;
    };
    if(blended.length)blended.sort((a,b)=>depth(b)-depth(a));
    const blendedSet=new Set(blended);
    for(const m of [...visible.filter(m=>!blendedSet.has(m)),...blended]) {
      if(blendedSet.has(m)){
        gl.enable(gl.BLEND);
        // RGB source is straight; framebuffer alpha must accumulate coverage for
        // the browser's premultiplied canvas composite, including over opaque depth.
        gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        // Coplanar overlays (decals, brows) sit at exactly the opaque depth.
        gl.depthFunc(gl.LEQUAL);
      }
      else if(blended.length){gl.disable(gl.BLEND);gl.depthMask(true);gl.depthFunc(gl.LESS);}
      gl.bindVertexArray(m.vao);gl.uniform1i(l.uFlat,this.wire?1:0);
      // Automatic assignment gives each material its own texture; a manual
      // preview selection applies one texture to every mesh instead.
      const materialHasMap=!studioGroup&&this.materialTextures?.has(m.material??0);
      const map=m.nativeMount?m.nativeTexture:studioGroup?m.studioTexture:((materialHasMap?this.materialTextures.get(m.material??0):null)??this.texture);
      const textured=!this.wire&&!!map&&!!m.hasUV;
      if(map){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,map);}
      // A manual preview texture still belongs to the mesh's material, so
      // that material's sampler overrides keep applying.
      if(studioGroup||m.nativeMount)this.applySampler(0,m.studioRole??ROLES.UNKNOWN);
      else this.applySampler(0,materialHasMap?this.materialRole(m.material??0):(this.textureRole??ROLES.UNKNOWN),m.material??0);
      gl.uniform1i(l.uTextured,textured?1:0);
      // The group<->material association is inferred, so this row is a guess.
      const rampV=!m.nativeMount&&!studioGroup&&this.rampTexture?rampRowV(this.rampIndices?.[m.material],this.rampHeight):null;
      gl.uniform1i(l.uToon,this.toon&&rampV!==null?1:0);
      gl.uniform1f(l.uRampV,rampV??-1);
      gl.uniform4fv(l.uColor,this.wire?[.73,.63,.73,1]:textured?[1,1,1,1]:m.color);
      const skinned=!studioGroup&&m.skinned&&this.skeleton;
      let applied=false;
      if(skinned) {
        const rows=Math.min(this.paletteEntries(m).length,MAX_BLEND_SLOTS);
        maxBoneRows??=gl.getParameter(gl.MAX_TEXTURE_SIZE);
        if(rows>0 && rows<=maxBoneRows) {
          if(uploadedPalette!==m.paletteIndex) {
            const matrices=this.skinMatrixFor(m);
            if(!this.boneTexture)this.boneTexture=gl.createTexture();
            this.applySampler(1,ROLES.DISCRETE_LOOKUP);
            gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.boneTexture);
            gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,4,rows,0,gl.RGBA,gl.FLOAT,matrices);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
            gl.activeTexture(gl.TEXTURE0);uploadedPalette=m.paletteIndex;
          }
          gl.uniform1i(l.uBones,1);gl.activeTexture(gl.TEXTURE0);
          applied=true;
        }
      }
      gl.uniform1i(l.uSkinned,applied?1:0);
      if(m.studioBase){
        const base=m.studioBase;
        if(this.wire)this.wireBuffer(base);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.wire?base.lb:base.ib);
        const factor=this.wire?2:1;
        gl.drawElements(this.wire?gl.LINES:gl.TRIANGLES,m.count*factor,gl.UNSIGNED_INT,m.firstIndex*4*factor);
        continue;
      }
      if(this.wire)this.wireBuffer(m);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.wire?m.lb:m.ib);
      gl.drawElements(this.wire?gl.LINES:gl.TRIANGLES,this.wire?m.lineCount:m.count,gl.UNSIGNED_INT,0);
    }
    if(blended.length){gl.disable(gl.BLEND);gl.depthMask(true);gl.depthFunc(gl.LESS);}
    // G1CO collision, COLL primitives, NUNO control points and cloth topology
    // draw as separate line overlays after the model, each with its own toggle.
    // Preview overlays stay owned through Studio but are not drawn in Studio's
    // separate model space.
    if(!studioGroup)for(const [overlay,visible,color] of [
      [this.collision,this.collisionVisible,[1,.62,.25,1]],
      [this.cloth,this.clothVisible,[.2,.85,1,1]],
      [this.nuno,this.nunoVisible,[1,.45,.9,1]],
      [this.topology,this.topologyVisible,[.45,1,.5,1]],
      [this.dynamics,this.clothDynamicsVisible,[1,.72,.22,1]],
      [this.clothPins,this.clothDynamicsVisible,[1,.4,.9,1]],
      [this.stageInstance,this.stageInstanceVisible!==false,this.stageInstanceOverlayColor||[.95,.9,.45,1]]
    ]) {
      if(!overlay || !visible) continue;
      gl.bindVertexArray(overlay.vao);
      gl.uniform1i(l.uFlat,1);gl.uniform1i(l.uTextured,0);gl.uniform1i(l.uSkinned,0);
      gl.uniform4f(l.uColor,...color);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,overlay.index);
      gl.drawElements(gl.LINES,overlay.count,gl.UNSIGNED_INT,0);
    }
    gl.bindVertexArray(null);
  }
  setCameraChangeListener(listener) {this.cameraChangeListener=typeof listener==="function"?listener:null;}
  // User input is a camera write: if it arrives after a layout change but
  // before the ResizeObserver, settle the pending refit first so the observer
  // cannot rescale the same distance a second time.
  notifyCameraChange() {if(!this.disposed){this.rescaleForResize();this.cameraChangeListener?.();}}
  // A comparison or another secondary preview can be torn down independently
  // without touching the primary preview viewport.
  dispose() {
    this.clearNativeMounts();
    if(this.disposed)return;
    this.disposed=true;
    this.invalidateMaterialStages();
    if(this.frame){if(typeof cancelAnimationFrame==="function")cancelAnimationFrame(this.frame);this.frame=0;}
    this.resizeObserver?.disconnect();this.resizeObserver=null;
    this.abortController?.abort();this.abortController=null;
    this.cameraChangeListener=null;
    const gl=this.gl;
    try{
      this.clearMeshes();
      this.disposeStudioScene(this.studioSceneGroup);
      for(const key of ["collision","cloth","nuno","topology","stageInstance","dynamics","clothPins"])this.clearLineOverlay(key);
      if(this.gridMesh){gl.deleteVertexArray(this.gridMesh.vao);for(const b of this.gridMesh.bufs)gl.deleteBuffer(b);this.gridMesh=null;}
      if(this.texture){gl.deleteTexture(this.texture);this.texture=null;}
      for(const texture of this.materialTextures?.values()??[])gl.deleteTexture(texture);
      this.materialTextures=new Map();this.materialAlpha=new Map();this.materialRoles=new Map();
      for(const sampler of this.samplerCache?.values()??[])gl.deleteSampler?.(sampler);
      this.samplerOverrides=new Map();this.samplerCache=new Map();
      this.skinMatrixCache?.clear();this.meshBounds?.clear();
      if(this.rampTexture){gl.deleteTexture(this.rampTexture);this.rampTexture=null;}
      if(this.boneTexture){gl.deleteTexture(this.boneTexture);this.boneTexture=null;}
      if(this.prog){gl.deleteProgram(this.prog);this.prog=null;}
      gl.getExtension?.("WEBGL_lose_context")?.loseContext?.();
    }catch{}
    this.meshes=[];this.modelMeshes=null;
  }
  bind() {
    const c=this.canvas,pointers=new Map();
    const on=(type,handler,options)=>{c.addEventListener(type,handler,{...(options||{}),...(this.abortController?{signal:this.abortController.signal}:{})});};
    const panBy=(dx,dy)=>{
      const right=[Math.cos(this.yaw),0,-Math.sin(this.yaw)],scale=this.distance*.0015;
      for(let i=0;i<3;i++)this.pan[i]-=right[i]*dx*scale;
      this.pan[1]+=dy*scale;
    };
    const touchPair=()=>{
      const [a,b]=pointers.values();
      return {distance:Math.hypot(a.x-b.x,a.y-b.y),x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    };
    on("contextmenu",e=>e.preventDefault());
    on("pointerdown",e=>{
      const type=e.pointerType||"mouse";
      if(pointers.size&&(type!=="touch"||pointers.size>=2||[...pointers.values()].some(p=>p.type!=="touch")))return;
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,type,pan:e.button===2||e.shiftKey});
      c.setPointerCapture(e.pointerId);
    });
    on("pointermove",e=>{
      const p=pointers.get(e.pointerId);if(!p)return;
      this.rescaleForResize();
      const exploring=this.cameraMode!==CAMERA_MODES.ORBIT&&!!this.fly;
      if(pointers.size===2&&p.type==="touch"){
        const before=touchPair();p.x=e.clientX;p.y=e.clientY;
        const after=touchPair();
        // Pinch zoom and two-finger pan belong to the orbit camera; the free
        // camera keeps its own state untouched.
        if(!exploring){
          if(before.distance>0&&after.distance>0)
            this.distance=Math.max(.35,Math.min(35,this.distance*before.distance/after.distance));
          panBy(after.x-before.x,after.y-before.y);
        }
      }else{
        const dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;
        if(exploring){
          const look=lookDelta(this.fly.yaw,this.fly.pitch,dx,dy,this.flySensitivity);
          this.fly.yaw=look.yaw;this.fly.pitch=look.pitch;
        }else if(p.pan||e.shiftKey)panBy(dx,dy);
        else{this.yaw-=dx*.009;this.pitch=Math.max(-1.5,Math.min(1.5,this.pitch+dy*.009));}
      }
      this.request();this.notifyCameraChange();
    });
    for(const name of ["pointerup","pointercancel","lostpointercapture"])
      on(name,e=>{pointers.delete(e.pointerId);});
    on("wheel",e=>{e.preventDefault();
      // In exploration the wheel adjusts the movement speed (explore-camera.js).
      if(this.fly&&this.cameraMode!==CAMERA_MODES.ORBIT)return;
      this.rescaleForResize();
      this.distance=Math.max(.35,Math.min(35,this.distance*Math.exp(e.deltaY*.001)));this.request();this.notifyCameraChange();},{passive:false});
    on("dblclick",()=>{this.reset();this.notifyCameraChange();});
    on("keydown",e=>{
      // The free camera owns the keyboard while it is active.
      if(this.fly&&this.cameraMode!==CAMERA_MODES.ORBIT)return;
      if(["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","+","-","f","F"].includes(e.key))e.preventDefault();else return;
      this.rescaleForResize();
      if(e.key==="f"||e.key==="F")this.reset();
      else if(e.key==="+")this.distance=Math.max(.35,this.distance*.9);
      else if(e.key==="-")this.distance=Math.min(35,this.distance*1.1);
      else if(e.key==="ArrowLeft")this.yaw-=.1;
      else if(e.key==="ArrowRight")this.yaw+=.1;
      else this.pitch=Math.max(-1.5,Math.min(1.5,this.pitch+(e.key==="ArrowUp"?.1:-.1)));
      this.request();this.notifyCameraChange();
    });
  }
}

// One lazily created WebGL context decodes every BC7 mip. Creating a context
// and compiling the shader per texture dominated small decodes; the context is
// released with the folder's decoded textures.
let bc7Context=null;
function bc7() {
  if (bc7Context) return bc7Context;
  const canvas=document.createElement("canvas"),gl=canvas.getContext("webgl2",{antialias:false});
  if(!gl)throw new Error("BC7 requires WebGL 2.");
  const ext=gl.getExtension("EXT_texture_compression_bptc");
  if(!ext)throw new Error("BC7 requires the WebGL BPTC extension on this device.");
  const p=program(gl,[
    "#version 300 es","out vec2 uv; void main(){",
    "vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=p;gl_Position=vec4(p*2.0-1.0,0,1);}"].join("\n"),
    ["#version 300 es","precision highp float; in vec2 uv; uniform sampler2D tex; out vec4 color; void main(){color=texture(tex,uv);}"].join("\n"));
  bc7Context={gl,ext,p,src:gl.createTexture(),dst:gl.createTexture(),fb:gl.createFramebuffer(),
    tex:gl.getUniformLocation(p,"tex"),maxTextureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE)};
  return bc7Context;
}
export function disposeBC7Context() {
  if (!bc7Context) return;
  const {gl,p,src,dst,fb}=bc7Context;
  gl.deleteTexture(src);gl.deleteTexture(dst);gl.deleteFramebuffer(fb);gl.deleteProgram(p);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  bc7Context=null;
}
// Decode a BC7 mip via the optional WebGL BPTC extension into ordinary RGBA.
export function decodeBC7(image) {
  const {gl,ext,p,src,dst,fb,tex,maxTextureSize}=bc7();
  if(image.width>maxTextureSize||image.height>maxTextureSize)
    throw new Error("Texture exceeds the GPU limit.");
  gl.bindTexture(gl.TEXTURE_2D,dst);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,image.width,image.height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,dst,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error("BC7 framebuffer unavailable.");
  gl.bindTexture(gl.TEXTURE_2D,src);
  gl.compressedTexImage2D(gl.TEXTURE_2D,0,ext.COMPRESSED_RGBA_BPTC_UNORM_EXT,image.width,image.height,0,image.compressed);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  if(gl.getError()!==gl.NO_ERROR)throw new Error("GPU rejected this BC7 texture.");
  gl.viewport(0,0,image.width,image.height);gl.useProgram(p);gl.uniform1i(tex,0);
  gl.drawArrays(gl.TRIANGLES,0,3);const rgba=new Uint8ClampedArray(image.width*image.height*4);
  gl.readPixels(0,0,image.width,image.height,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
  if(gl.getError()!==gl.NO_ERROR)throw new Error("BC7 readback failed.");
  return {...image,rgba};
}
