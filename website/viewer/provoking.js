// SPDX-License-Identifier: GPL-3.0-only
// Provoking-vertex normalisation for flat-interpolated varyings.
//
// D3D11 flattens a varying to the LEADING vertex of each primitive. WebGL 2
// follows OpenGL ES and flattens to the LAST vertex. Rotating a triangle's
// index order is a cyclic permutation, so winding (and therefore culling) is
// unchanged, but the vertex the GL rasteriser treats as "last" becomes the one
// D3D used as leading. Measured on the same GPU (ANGLE over D3D11): D3D took
// the leading vertex and WebGL the last one for indexed lists 6/6, and a left
// rotation reproduced D3D on 3/3 triangles.
//
// Strips are not a plain left rotation: D3D flattens to the OLDEST vertex of
// each triangle, which for odd triangles is the second element of the GL
// winding order. A strip is expanded to a list in winding order and each
// triangle is rotated to end on that vertex (4/4 strip triangles and 2/2
// triangles after a primitive restart matched D3D). Triangle fans have no
// D3D11 topology; WebGL flattens to the last vertex (4/4) and the same
// expansion is applied so a D3D-style leading vertex would win.
//
// Evidence: verification/shader-interpolation-conformance-2026-12-21.md.
// Leading-vs-last is Verified; the fix is Verified for lists and strips on
// ANGLE over D3D11; behaviour on other WebGL backends is Unknown.

export const TRIANGLES = "triangles";
export const TRIANGLE_STRIP = "triangle-strip";
export const TRIANGLE_FAN = "triangle-fan";

// True when a GLSL source declares an in/out varying with the flat
// interpolation qualifier. Comments are stripped first so a comment that
// merely mentions flat never triggers index rotation, and uniform
// declarations (the viewer's own `uFlat` colour toggle) are ignored.
export function glslUsesFlat(...sources) {
  return sources.some(source => {
    if (typeof source !== "string") return false;
    // One left-to-right pass, so a URL inside a block comment ("/* https://
    // ... */") is removed as a comment instead of truncating it at "//".
    // Comments become a SPACE: "flat/**/out" must stay two tokens.
    let code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, " ");
    // Expand simple object-like macros (#define FLAT flat) so a macro-
    // qualified declaration is seen. The walk is in source order: a use sees
    // exactly the defines and undefs in effect at that point, so a later
    // #undef/#define never rewrites an earlier declaration. Each line is
    // expanded to a fixpoint bounded by the macro count (a chain cannot be
    // longer without a cycle, and the bound terminates cycles). Function-like
    // macros and conditional compilation stay Unknown - see the README.
    const expand=(text,macros)=>{
      let out=text;
      for(let pass=0;pass<=macros.size;pass++) {
        let changed=false;
        for(const [name,value] of macros) {
          const next=out.replace(new RegExp("\\b"+name+"\\b","g"),value);
          if(next!==out){out=next;changed=true;}
        }
        if(!changed)break;
      }
      return out;
    };
    const macros=new Map(),lines=[];
    for(const line of code.split(/\r?\n/)) {
      const define=/^\s*#define\s+([A-Za-z_]\w*)\s+(.+?)\s*$/.exec(line);
      if(define){macros.set(define[1],define[2]);continue;}
      const undef=/^\s*#undef\s+([A-Za-z_]\w*)\s*$/.exec(line);
      if(undef){macros.delete(undef[1]);continue;}
      if(/^\s*#/.test(line))continue;
      lines.push(expand(line,macros));
    }
    code=lines.join("\n");
    // Declarations are statements, so a qualifier may sit on its own line:
    // "flat\nhighp in vec4 v;" is flat just like "flat in vec4 v;".
    return code.split(";").some(statement => {
      if (/\buniform\b/.test(statement)) return false;
      return /\bflat\b/.test(statement) && /\b(?:in|out)\b/.test(statement);
    });
  });
}

// True when a translateShaderPair() result has at least one flat linkage
// varying. dxbc-glsl.js emits flat for constant interpolation and for integer
// varyings; it only translates shaders and never consumes indices itself.
export function varyingsUseFlat(varyings) {
  return Array.isArray(varyings) && varyings.some(varying => varying?.interpolation === "flat");
}

const sameKind = (indices, values) =>
  indices instanceof Uint32Array ? Uint32Array.from(values)
  : indices instanceof Uint16Array ? Uint16Array.from(values)
  : indices instanceof Uint8Array ? Uint8Array.from(values)
  : values;

function restartSegments(indices, restart) {
  if (restart === null || restart === undefined) return [Array.from(indices)];
  const segments = [];
  let segment = [];
  for (const index of indices) {
    if (index === restart) { if (segment.length) segments.push(segment); segment = []; }
    else segment.push(index);
  }
  if (segment.length) segments.push(segment);
  return segments;
}

// Every triangle in GL winding order together with `leading`, the position
// (0-2) inside that order of the vertex D3D would have flattened to.
function* triangleStream(indices, topology, restart) {
  if (topology === TRIANGLES) {
    if (restart !== null && restart !== undefined) {
      for (const index of indices) {
        if (index === restart) throw new RangeError("Primitive restart is not defined for triangle lists.");
      }
    }
    for (let i = 0; i + 2 < indices.length; i += 3) {
      yield {a: indices[i], b: indices[i + 1], c: indices[i + 2], leading: 0};
    }
    return;
  }
  if (topology !== TRIANGLE_STRIP && topology !== TRIANGLE_FAN) {
    throw new RangeError("Unsupported triangle topology: " + topology);
  }
  for (const segment of restartSegments(indices, restart)) {
    if (topology === TRIANGLE_STRIP) {
      for (let i = 0; i + 2 < segment.length; i++) {
        // Even triangles keep the strip order; odd triangles swap the first
        // two, and the D3D leading vertex is the oldest one in both cases.
        if (i & 1) yield {a: segment[i + 1], b: segment[i], c: segment[i + 2], leading: 1};
        else yield {a: segment[i], b: segment[i + 1], c: segment[i + 2], leading: 0};
      }
    } else {
      for (let i = 1; i + 1 < segment.length; i++) {
        yield {a: segment[0], b: segment[i], c: segment[i + 1], leading: 0};
      }
    }
  }
}

// Expand lists, strips and fans to GL triangle lists without changing
// winding. A restart index splits a strip or fan into independent segments
// (the parity restarts with each segment). Degenerate strip triangles are
// kept: they rasterise nothing, and dropping them would break strip parity.
export function expandTriangles(indices, topology = TRIANGLES, {restart = null} = {}) {
  const out = [];
  for (const {a, b, c} of triangleStream(indices, topology, restart)) out.push(a, b, c);
  return sameKind(indices, out);
}

// Rotate each triangle so the D3D leading vertex is last. `leading` holds the
// position (0-2) of that vertex per triangle; a missing entry means 0, which
// is every triangle produced by list topology. formats.js records it for
// strip-derived triangles, so the renderer can correct already-expanded lists.
export function rotateLeading(indices, leading = null) {
  const out = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const triangle = [indices[i], indices[i + 1], indices[i + 2]];
    const at = leading?.[i / 3] ?? 0;
    if (at < 0 || at > 2) throw new RangeError("Leading vertex position must be 0, 1 or 2.");
    out.push(triangle[(at + 1) % 3], triangle[(at + 2) % 3], triangle[at]);
  }
  return sameKind(indices, out);
}

// One call for a draw whose source is a list, strip or fan: expand in winding
// order, then rotate so the D3D leading vertex is last.
export function provokingTriangles(indices, topology = TRIANGLES, options = {}) {
  const list = [], leading = [];
  for (const {a, b, c, leading: at} of triangleStream(indices, topology, options.restart ?? null)) {
    list.push(a, b, c);
    leading.push(at);
  }
  return rotateLeading(sameKind(indices, list), leading);
}
