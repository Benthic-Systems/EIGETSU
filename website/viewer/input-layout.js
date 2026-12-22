// SPDX-License-Identifier: GPL-3.0-only
// Input-layout binding for translated DXBC vertex/pixel pairs.
//
// A translated pair declares its own vertex input signature (a_position0,
// a_color0, a_texcoord0, a_blendweight0, a_blendindices0, ...), while the G1M
// parser decodes a fixed set of mesh streams (positions, normals, UV layers 0
// and 1, the tangent frame, blend weights and blend indices). This module owns
// the rule set that maps one onto the other, so ModelViewport can bind a mesh
// to the program's real attribute locations instead of the preview program's
// fixed interface.
//
// Evidence labels (Verified / Strongly supported / Hypothesis / Unknown):
//
// | DXBC input            | G1M stream                    | Evidence |
// |-----------------------|-------------------------------|----------|
// | POSITION0             | positions (sem 0, layer 0)     | Verified - formats.js decodes semantic 0 as the vertex position and its layout as 3-4 components |
// | NORMAL0               | normals (sem 3, layer 0)       | Verified - formats.js decodes semantic 3 as the vertex normal (computed when absent) |
// | TEXCOORD0             | uvs (sem 5, layer 0)           | Verified - formats.js decodes semantic 5 layer 0 as the 2-component UV |
// | TEXCOORD1             | uvs1 (sem 5, layer 1)          | Verified second UV - f32x2 values in [0,1], distinct from layer 0, in the 7 files that carry it (verification/g1m-color-semantics-2026-12-22.md 3.5). Unmapped when the submesh has no layer 1 |
// | TANGENT0              | tangents (sem 6, layer 0)      | Strongly supported tangent frame - xyz unit and orthogonal to the normal, w = +/-1 (verification/g1m-color-semantics-2026-12-22.md 3.6). Unmapped when the submesh has no sem 6 |
// | BLENDWEIGHT0          | skin.weights (sem 1 layers)    | Verified - formats.js merges semantic 1 layers into 4 float weights |
// | BLENDINDICES0         | skin.joints (sem 2 layers)     | Verified - formats.js merges semantic 2 layers into 4 ubyte palette slots |
// | COLOR0..3             | none                          | Contract error. sem 4 is Disproven as COLOR0 (cloth index layer / tangent-plane offsets) and sem 10 layer 0 is Unknown (4-byte packed type 13), so no G1M colour semantic is safe (verification/g1m-color-semantics-2026-12-22.md 3.3-3.4) |
// | TEXCOORD2..N          | none                          | Contract error - no sem 5 layer 2 or above exists in the corpus (verification/g1m-color-semantics-2026-12-22.md 3.5) |
// | BINORMAL0             | none                          | sem 7 occupies the BINORMAL0 slot but on cloth carries zero-sum weights, not a binormal (verification/g1m-color-semantics-2026-12-22.md 3.6) |
// | BLENDWEIGHT1/2, BLENDINDICES1/2 | none                | Verified absence - the parser merges at most two blend layers into one 4-influence set |
// | PSIZE0, FOG0, DEPTH0, SAMPLE0  | none                  | Verified absence - no counterpart in the mesh record |
// | SV_*                  | none (system value)           | Verified - system values are not mesh streams |
//
// Component-count rules (D3D11.3 Functional Specification, verified here
// against the downloaded specification text):
// - Memory-to-Stage (4.4.3.1): every Element provides 4 components to the
//   shader, with defaults for Elements in memory containing fewer than 4.
// - Defaults for Missing Components (19.1.3.3): "0" for every component
//   except A (w), which gets "1"; for FLOAT/UNORM interpretation that is
//   1.0f, for SINT/UINT it is 0x1.
// WebGL's vertexAttribPointer/vertexAttribIPointer follow the same rule
// (missing components are (0,0,0,1)), so binding a 3-component position to a
// vec4 attribute reproduces D3D exactly. A 3-float G1M position therefore
// yields (x,y,z,1) and a 2-float UV yields (u,v,0,1).
// For an Element that is absent from the input layout entirely, D3D11 has no
// default: the IA/VS linkage reports an error at draw time (public debug-layer
// message DEVICE_SHADER_LINKAGE_SEMANTICNAME_NOT_FOUND). That is why an
// unmapped but active stream is a contract error here, not a silent default.
//
// The G1M streams are the decoded JS arrays of one submesh record from
// formats.js: {positions, normals, uvs, hasUV, tangents, hasTangent, uvs1,
// hasUV1, skin: {weights, joints}|null}.

// DXBC semantic key (upper-case name + index) -> G1M mesh stream.
export const INPUT_STREAM_MAP = Object.freeze({
  POSITION0: Object.freeze({stream: "positions", components: 3, dataType: "float"}),
  NORMAL0: Object.freeze({stream: "normals", components: 3, dataType: "float"}),
  TEXCOORD0: Object.freeze({stream: "uvs", components: 2, dataType: "float"}),
  TEXCOORD1: Object.freeze({stream: "uvs1", components: 2, dataType: "float", requires: "hasUV1"}),
  TANGENT0: Object.freeze({stream: "tangents", components: 4, dataType: "float", requires: "hasTangent"}),
  BLENDWEIGHT0: Object.freeze({stream: "weights", components: 4, dataType: "float", skin: true}),
  BLENDINDICES0: Object.freeze({stream: "joints", components: 4, dataType: "ubyte", skin: true})
});

function fail(message) {
  throw new Error("INPUT-LAYOUT: " + message);
}

// SPIRV-Cross reflection reports each active stage input with its SPIR-V
// location and the flags=1 interface name (a_<location>), but vkd3d does not
// preserve the DXBC semantic as an OpName, so the reflection alone cannot say
// whether a_0 is POSITION0 or TEXCOORD0. The DXBC ISGN chunk still carries that
// declaration. Pairing is by location order, following the observed vkd3d
// assignment (ISGN order, checked on the validated G1S pair - not proven for
// the whole corpus); the count check below refuses to guess when the lists
// disagree. This merges the two lists into the attribute metadata
// planInputLayout consumes.
//
// componentType follows the REFLECTED GLSL base type (uint -> 1, int -> 2,
// float -> 3), not the ISGN declaration: the linked program's type decides
// whether the attribute needs vertexAttribIPointer. mask/usedMask stay from
// ISGN because they describe which memory-to-stage components are real.
export function wasmInputAttributes(inputs, elements) {
  if (!Array.isArray(inputs)) fail("expected SPIRV-Cross reflection inputs.");
  if (!Array.isArray(elements)) fail("expected the DXBC input signature elements.");
  const active = inputs
    .filter(entry => entry && entry.builtin == null && Number.isInteger(entry.location) && entry.location >= 0)
    .sort((a, b) => a.location - b.location);
  if (active.length !== elements.length) {
    fail("the linked program has " + active.length + " active vertex input" +
      (active.length === 1 ? "" : "s") + " but the DXBC signature declares " + elements.length +
      "; cannot pair them by location order.");
  }
  return elements.map((element, index) => {
    const reflected = active[index];
    const type = String(reflected.type ?? "");
    const componentType = type.startsWith("uvec") || type.startsWith("uint") ? 1
      : type.startsWith("ivec") || type.startsWith("int") ? 2
      : type.startsWith("vec") || type.startsWith("float") ? 3
      : type.startsWith("bvec") || type.startsWith("bool") ? 0
      : null;
    if (componentType === null) fail("unsupported reflected input type " + JSON.stringify(type) + " for a_" + reflected.location + ".");
    if (!element.name) fail("DXBC input element " + index + " has no semantic name.");
    return {
      name: reflected.glslName,
      location: reflected.location,
      semantic: element.name,
      index: element.index ?? 0,
      register: element.register,
      mask: element.mask,
      usedMask: element.usedMask ?? element.mask,
      componentType,
      type
    };
  });
}
function semanticKey(attribute) {
  return String(attribute.semantic ?? "").toUpperCase() + (attribute.index ?? 0);
}
function maskBits(text) {
  let bits = 0;
  for (const character of text ?? "") {
    const index = "xyzw".indexOf(character);
    if (index >= 0) bits |= 1 << index;
  }
  return bits;
}

// Plans the binding of one translated vertex input signature to one G1M
// submesh. Returns:
//   bindings  - [{attribute, location, semantic, index, stream, size, glType,
//                normalized, integer, defaults}]
//   unmapped  - [{attribute, location, semantic, index, reason}]
//   skipped   - [{attribute, location, semantic, index, reason}] for declared
//               attributes that are not active in the linked program (the GL
//               compiler eliminated them, so no stream is consumed)
// active is the set of attribute names getAttribLocation reports >= 0 for;
// when omitted every declared attribute is treated as active.
export function planInputLayout(attributes, mesh, {active = null} = {}) {
  if (!Array.isArray(attributes)) fail("expected the translated pair's attribute metadata.");
  if (!mesh || !mesh.positions) fail("expected a decoded G1M submesh.");
  const bindings = [], unmapped = [], skipped = [];
  const seen = new Set();
  for (const attribute of attributes) {
    const key = semanticKey(attribute);
    const entry = {
      attribute: attribute.name,
      location: attribute.location,
      semantic: attribute.semantic,
      index: attribute.index ?? 0
    };
    if (seen.has(key)) fail("duplicate vertex input semantic " + key + ".");
    seen.add(key);
    if (active && !active.has(attribute.name)) {
      skipped.push({...entry, reason: "not active in the linked program"});
      continue;
    }
    if (!Number.isInteger(attribute.location) || attribute.location < 0) {
      fail("attribute " + attribute.name + " has no valid attribute location.");
    }
    if (String(attribute.semantic ?? "").toUpperCase().startsWith("SV_")) {
      unmapped.push({...entry, reason: "system value - not a G1M mesh stream"});
      continue;
    }
    const rule = INPUT_STREAM_MAP[key];
    if (!rule) {
      unmapped.push({...entry, reason: "no decoded G1M stream for " + key});
      continue;
    }
    if (rule.skin && !mesh.skin) {
      unmapped.push({...entry, reason: "the mesh carries no blend streams"});
      continue;
    }
    // Optional streams (second UV, tangent frame) exist only in some layouts;
    // when the submesh lacks one, D3D11 has no default and the draw would fail
    // linkage, so it stays a contract error.
    if (rule.requires && !mesh[rule.requires]) {
      unmapped.push({...entry, reason: "the submesh carries no " + rule.stream + " stream"});
      continue;
    }
    // Component type compatibility. Float attributes accept every stream.
    // Integer attributes (uint/sint) need integer buffer data: only the ubyte
    // joint stream is integer, and only it can be bound with
    // vertexAttribIPointer. The float weight stream cannot feed an integer
    // input.
    const componentType = attribute.componentType ?? 3;
    const integer = componentType === 1 || componentType === 2;
    if (integer && rule.dataType !== "ubyte") {
      unmapped.push({...entry, reason: "integer shader input over float mesh data"});
      continue;
    }
    const usedBits = maskBits(attribute.usedMask ?? attribute.mask ?? "xyzw");
    const defaultBits = usedBits & ~((1 << rule.components) - 1);
    bindings.push({
      ...entry,
      stream: rule.stream,
      size: rule.components,
      glType: rule.dataType === "ubyte" ? "UNSIGNED_BYTE" : "FLOAT",
      normalized: false,
      integer,
      // Components the shader reads beyond the stream width get the documented
      // memory-to-stage defaults (0 for x/y/z, 1 for w).
      defaults: defaultBits ? [..."xyzw"].filter((_, i) => defaultBits & (1 << i)).join("") : ""
    });
  }
  return {bindings, unmapped, skipped};
}
