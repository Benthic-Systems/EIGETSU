// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only movie header probing for the asset viewer.
//
// The game's .bin movies (verification/media-and-sound-survey-2026-12-20.md)
// are 448 WebM/VP9 video-only files, 2 ASF/WMV files and 1 ARCH container.
// This module reads container headers only: no frame is decoded and nothing
// is uploaded. EBML/WebM parsing is bounds-checked and capped, and fields that
// are absent are reported as Unknown instead of being guessed. ASF/WMV
// detection is kept separate because it is not an EBML document and browsers
// cannot play it in a <video> element.
//
// Element ids and field meanings are the public EBML/Matroska/WebM grammar.
// Corpus evidence (448/448 DocType webm, V_VP9 video-only, 81 x 1920x1080 and
// 367 x 480x270) is Verified in the survey named above.

export const MOVIE_LIMITS = Object.freeze({
  maxHeaderBytes: 64 * 1024,
  maxElements: 4096,
  maxDepth: 8,
  maxStringLength: 64,
  maxTracks: 64,
  maxCodecIds: 64
});

const ID = Object.freeze({
  EBML: 0x1a45dfa3,
  DOCTYPE: 0x4282,
  DOCTYPE_VERSION: 0x4287,
  SEGMENT: 0x18538067,
  INFO: 0x1549a966,
  TIMECODE_SCALE: 0x2ad7b1,
  DURATION: 0x4489,
  TRACKS: 0x1654ae6b,
  TRACK_ENTRY: 0xae,
  TRACK_TYPE: 0x83,
  CODEC_ID: 0x86,
  VIDEO: 0xe0,
  AUDIO: 0xe1,
  PIXEL_WIDTH: 0xb0,
  PIXEL_HEIGHT: 0xba,
  CLUSTER: 0x1f43b675
});
const MASTERS = new Set([ID.EBML, ID.SEGMENT, ID.INFO, ID.TRACKS, ID.TRACK_ENTRY, ID.VIDEO, ID.AUDIO]);
// ASF header object GUID {75B22630-668E-11CF-A6D9-00AA0062CE6C}, little-endian layout.
const ASF_HEADER = Object.freeze([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11,
  0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c]);
const ARCH_MAGIC = 0x41524348; // "ARCH"

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}

function limitsOf(limits) {
  const result = {...MOVIE_LIMITS};
  if (!limits || typeof limits !== "object") return result;
  for (const key of Object.keys(MOVIE_LIMITS)) {
    const value = limits[key];
    if (Number.isSafeInteger(value) && value > 0) result[key] = value;
  }
  return result;
}

// EBML variable-length integer. IDs keep their marker bit; sizes clear it, and
// an all-ones size means "unknown length" (allowed for masters such as Segment).
function readVint(v, at, end, keepMarker) {
  if (at >= end) throw new Error("Truncated EBML variable-length integer.");
  const first = v.getUint8(at);
  if (first === 0) throw new Error("Invalid EBML variable-length integer.");
  let length = 1, mask = 0x80;
  while (!(first & mask)) { length++; mask >>= 1; }
  if (at + length > end) throw new Error("Truncated EBML variable-length integer.");
  let value = keepMarker ? first : first & (mask - 1);
  let allOnes = !keepMarker && (first & (mask - 1)) === (mask - 1);
  for (let i = 1; i < length; i++) {
    const byte = v.getUint8(at + i);
    value = value * 256 + byte;
    allOnes = allOnes && byte === 0xff;
  }
  // Unknown sizes are all ones and are reported as null; any other value must
  // stay exactly representable.
  if (!allOnes && value > Number.MAX_SAFE_INTEGER)
    throw new Error("EBML integer exceeds the safe integer range.");
  return {value, length, unknownSize: allOnes};
}

function readElement(v, at, end) {
  const id = readVint(v, at, end, true);
  const size = readVint(v, at + id.length, end, false);
  const dataAt = at + id.length + size.length;
  if (dataAt > end) throw new Error("Truncated EBML element header.");
  return {id: id.value, size: size.unknownSize ? null : size.value, dataAt};
}

function readString(v, element, limits) {
  if (element.size > limits.maxStringLength)
    throw new Error("EBML string exceeds the viewer limit of " + limits.maxStringLength + " bytes.");
  let length = element.size;
  // EBML strings are zero-padded to their element size.
  while (length > 0 && v.getUint8(element.dataAt + length - 1) === 0) length--;
  let text = "";
  for (let i = 0; i < length; i++) text += String.fromCharCode(v.getUint8(element.dataAt + i));
  return text;
}

function readUint(v, element) {
  if (element.size > 8) throw new Error("EBML unsigned integer is longer than 8 bytes.");
  let value = 0;
  for (let i = 0; i < element.size; i++) value = value * 256 + v.getUint8(element.dataAt + i);
  if (!Number.isSafeInteger(value)) throw new Error("EBML integer exceeds the safe integer range.");
  return value;
}

function readFloat(v, element, state) {
  if (element.size === 4) return v.getFloat32(element.dataAt);
  if (element.size === 8) return v.getFloat64(element.dataAt);
  if (element.size === 0) return 0;
  state.warnings.push("Ignored a Duration element with an unsupported length of " + element.size + " bytes.");
  return null;
}

function commitTrack(state, frame, limits) {
  const video = frame.video || frame.type === 1, audio = frame.audio || frame.type === 2;
  if (video) {
    state.videoTracks++;
    if (state.width === null) state.width = frame.width;
    if (state.height === null) state.height = frame.height;
    if (state.codecId === null) state.codecId = frame.codecId;
  }
  if (audio) state.audioTracks++;
  if (frame.codecId !== null && state.codecIds.length < limits.maxCodecIds) state.codecIds.push(frame.codecId);
}

function readLeaf(v, element, state, limits, frame) {
  switch (element.id) {
    case ID.DOCTYPE: state.docType = readString(v, element, limits); break;
    case ID.DOCTYPE_VERSION: state.docTypeVersion = readUint(v, element); break;
    case ID.TIMECODE_SCALE: state.timecodeScale = readUint(v, element); break;
    case ID.DURATION: state.durationTicks = readFloat(v, element, state); break;
    case ID.TRACK_TYPE: if (frame) frame.type = readUint(v, element); break;
    case ID.CODEC_ID: if (frame) frame.codecId = readString(v, element, limits); break;
    case ID.PIXEL_WIDTH: if (frame) frame.width = readUint(v, element); break;
    case ID.PIXEL_HEIGHT: if (frame) frame.height = readUint(v, element); break;
    default: break; // Other EBML elements are skipped by their declared size.
  }
}

function walk(v, start, end, depth, state, limits, frame) {
  let at = start;
  while (at < end) {
    const element = readElement(v, at, end);
    if (++state.elements > limits.maxElements)
      throw new Error("EBML element count exceeds the viewer limit of " + limits.maxElements + ".");
    // Movie metadata (Info, Tracks) precedes the first Cluster; stop there
    // instead of walking megabytes of frame data.
    if (element.id === ID.CLUSTER) { state.stoppedAtCluster = true; return; }
    if (MASTERS.has(element.id)) {
      if (depth + 1 > limits.maxDepth)
        throw new Error("EBML nesting depth exceeds the viewer limit of " + limits.maxDepth + ".");
      const childEnd = element.size === null ? end : Math.min(element.dataAt + element.size, end);
      if (element.size !== null && element.dataAt + element.size > end)
        state.warnings.push("Movie metadata extends beyond the parsed header window.");
      if (element.id === ID.VIDEO && frame) frame.video = true;
      if (element.id === ID.AUDIO && frame) frame.audio = true;
      let childFrame = frame;
      if (element.id === ID.TRACK_ENTRY) {
        if (++state.trackCount > limits.maxTracks)
          throw new Error("EBML track count exceeds the viewer limit of " + limits.maxTracks + ".");
        childFrame = {type: null, codecId: null, width: null, height: null, video: false, audio: false};
      }
      walk(v, element.dataAt, childEnd, depth + 1, state, limits, childFrame);
      if (element.id === ID.TRACK_ENTRY) commitTrack(state, childFrame, limits);
      if (element.size === null) return; // Unknown-size master: it runs to the end of the window.
      at = element.dataAt + element.size;
      if (at > end) return;
    } else {
      if (element.size === null) throw new Error("EBML element has an unknown size.");
      if (element.dataAt + element.size > end) throw new Error("Truncated EBML element.");
      readLeaf(v, element, state, limits, frame);
      at = element.dataAt + element.size;
    }
  }
}

export function parseWebmHeader(input, limits = {}) {
  const v = viewOf(input), caps = limitsOf(limits);
  const end = Math.min(v.byteLength, caps.maxHeaderBytes);
  if (end < 4) throw new Error("Truncated EBML header.");
  if (readElement(v, 0, end).id !== ID.EBML) throw new Error("Not an EBML document.");
  const state = {
    elements: 0, warnings: [], docType: null, docTypeVersion: null, timecodeScale: null,
    durationTicks: null, durationSeconds: null, codecId: null, codecIds: [],
    width: null, height: null, trackCount: 0, videoTracks: 0, audioTracks: 0,
    trackTypes: [], stoppedAtCluster: false
  };
  walk(v, 0, end, 1, state, caps, null);
  if (state.durationTicks !== null) {
    if (!Number.isFinite(state.durationTicks) || state.durationTicks < 0) {
      state.warnings.push("Ignored an invalid Duration value.");
    } else {
      // TimecodeScale is nanoseconds per Duration tick (EBML default 1,000,000).
      const scale = state.timecodeScale ?? 1000000;
      if (state.timecodeScale === null)
        state.warnings.push("TimecodeScale is missing; the EBML default of 1,000,000 ns was used.");
      state.durationSeconds = state.durationTicks * (scale / 1e9);
    }
  }
  const unknown = [];
  if (!state.docType) unknown.push("DocType");
  if (state.timecodeScale === null) unknown.push("TimecodeScale");
  if (state.durationTicks === null) unknown.push("Duration");
  if (state.codecId === null) unknown.push("Video CodecID");
  if (state.width === null) unknown.push("PixelWidth");
  if (state.height === null) unknown.push("PixelHeight");
  if (!state.trackCount) unknown.push("Tracks");
  return {
    docType: state.docType, docTypeVersion: state.docTypeVersion,
    timecodeScale: state.timecodeScale, durationSeconds: state.durationSeconds,
    codecId: state.codecId, codecIds: state.codecIds,
    width: state.width, height: state.height,
    trackCount: state.trackCount, videoTrackCount: state.videoTracks, audioTrackCount: state.audioTracks,
    trackTypes: state.trackTypes, stoppedAtCluster: state.stoppedAtCluster,
    warnings: state.warnings, unknown
  };
}

export function isAsfHeader(input) {
  const v = viewOf(input);
  if (v.byteLength < ASF_HEADER.length) return false;
  return ASF_HEADER.every((byte, i) => v.getUint8(i) === byte);
}

export function isArchHeader(input) {
  const v = viewOf(input);
  return v.byteLength >= 4 && v.getUint32(0) === ARCH_MAGIC;
}

function movieStub(container, playable) {
  return {
    container, playable, error: null,
    docType: null, docTypeVersion: null, timecodeScale: null, durationSeconds: null,
    codecId: null, codecIds: [], width: null, height: null,
    trackCount: null, videoTrackCount: null, audioTrackCount: null,
    trackTypes: [], warnings: [], unknown: []
  };
}

// One header probe for folder indexing. Returns null for anything that is not
// a movie: the ARCH container, other EBML documents and unrelated files.
export function classifyMovieHeader(input, limits = {}) {
  const v = viewOf(input);
  if (isArchHeader(v)) return null;
  if (isAsfHeader(v)) {
    const movie = movieStub("asf", false);
    movie.warnings = ["ASF/WMV container: the browser cannot play it."];
    movie.unknown = ["Duration", "Resolution", "Codec", "Tracks"];
    return movie;
  }
  if (v.byteLength < 4 || v.getUint32(0) !== ID.EBML) return null;
  let header;
  try {
    header = parseWebmHeader(v, limits);
  } catch (error) {
    // EBML magic was present but the header is unreadable. Report the error
    // instead of silently dropping the file; callers decide whether to index it.
    const movie = movieStub("ebml", false);
    movie.error = String(error?.message ?? error);
    movie.warnings = [movie.error];
    movie.unknown = ["DocType", "Duration", "Resolution", "Codec", "Tracks"];
    return movie;
  }
  if (header.docType !== "webm") return null;
  return {container: "webm", playable: true, error: null, ...header};
}