// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for KTSR sound banks.
//
// Observed layout (Fate/Samurai Remnant corpus, 2026-12-20, all 274 KTSR
// instances): an SRS wrapper magic[4] | u32 0 | u64 size counts from the magic
// to EOF, and the KTSR size field at +0x18 equals size - 16. TSRS wraps the
// Ogg banks in .file records (the wrapper starts at +56 of an IDRK0000 record),
// ASRS wraps .srsa and CGRS wraps .sgcbin node graphs.
//
// KTSR banks come in two families:
// - Ogg banks: from +0x60 a chain of KOVS stream blocks. Each block is a
//   32-byte KOVS header followed by a complete Ogg Vorbis stream, then 32-47
//   bytes of padding before the next block. The first 0x100 bytes of every
//   stream are XORed with their byte offset (the same obfuscation vgmstream's
//   ogg_vorbis.c reverses in kovs_ogg_decryption_callback); after that the
//   stream is plain. Page 0 is the BOS page with the identification header and
//   page 1 carries the comment and setup headers.
// - Node banks: from +0x40 a chain of {u32 type, u32 size} records whose size
//   includes the 16-byte record header.
// Every count is bounded and every range is checked before it is read.

const WRAPPERS = new Set(["TSRS", "ASRS", "CGRS"]);
const KTSR_HEADER = 0x40;
const OGG_PAGE = 27;
const KOVS_XOR_LENGTH = 0x100;
export const KTSR_LIMITS = Object.freeze({
  maxEntries: 100000,
  maxPages: 2000000,
  maxNodeRecords: 100000,
  maxPadding: 256,
  maxReassembled: 256 * 1024 * 1024
});
const MAX_ENTRIES = KTSR_LIMITS.maxEntries;
const MAX_PAGES = KTSR_LIMITS.maxPages;
const MAX_NODE_RECORDS = KTSR_LIMITS.maxNodeRecords;
const MAX_PADDING = KTSR_LIMITS.maxPadding;
const MAX_REASSEMBLED = KTSR_LIMITS.maxReassembled;
const MAX_HEADER_PACKET = 4096;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid KTSR binary range.");
  }
}
function tag(v, at) {
  span(v, at, 4);
  return String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
}
function u32(v, at, end = v.byteLength) { span(v, at, 4, end); return v.getUint32(at, true); }
function u64(v, at, end = v.byteLength) {
  span(v, at, 8, end);
  const value = v.getBigUint64(at, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("KTSR size exceeds the safe integer range.");
  return Number(value);
}
function limited(count, limit, label) {
  if (count > limit) throw new Error(label + " exceeds the viewer limit.");
  return count;
}

// Ogg CRC-32 (polynomial 0x04C11DB7, no reflection), computed over the whole
// page with the checksum field treated as zero.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i << 24;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x80000000) ? ((crc << 1) ^ 0x04c11db7) : (crc << 1);
    table[i] = crc >>> 0;
  }
  return table;
})();
// streamAt is where the Ogg stream starts; bytes before streamAt + xorLength
// are XORed with their offset relative to streamAt.
function oggCrc32(v, at, length, streamAt, xorLength) {
  let crc = 0;
  for (let i = 0; i < length; i++) {
    let byte = v.getUint8(at + i);
    const index = at - streamAt + i;
    if (index < xorLength) byte ^= index & 0xff;
    if (i >= 22 && i < 26) byte = 0;
    crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ byte) & 255]) >>> 0;
  }
  return crc;
}

function readWrapper(v, at) {
  span(v, at, 16);
  const magic = tag(v, at);
  if (!WRAPPERS.has(magic)) throw new Error("Expected a TSRS, ASRS or CGRS sound-bank wrapper.");
  if (u32(v, at + 4) !== 0) throw new Error("Invalid " + magic + " wrapper header.");
  const size = u64(v, at + 8);
  if (size < 16 + KTSR_HEADER) throw new Error("Invalid " + magic + " wrapper size.");
  if (at + size !== v.byteLength) throw new Error("The " + magic + " wrapper size does not match the file size.");
  return {magic, size};
}

function matchesText(bytes, at, text) {
  if (at + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}
function identificationFromPacket(packet) {
  if (!packet) return null;
  if (packet[0] === 1 && matchesText(packet, 1, "vorbis") && packet.length >= 30) {
    const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    const blocksize = packet[28];
    const small = blocksize & 15, large = blocksize >> 4;
    if (view.getUint32(7, true) !== 0 || !packet[11] || !view.getUint32(12, true) ||
        small < 6 || large > 13 || small > large || !(packet[29] & 1)) return null;
    return {codec: "vorbis", channels: packet[11], sampleRate: view.getUint32(12, true),
      bitrateMaximum: view.getInt32(16, true), bitrateNominal: view.getInt32(20, true),
      bitrateMinimum: view.getInt32(24, true),
      smallBlock: 1 << (blocksize & 15), largeBlock: 1 << (blocksize >> 4)};
  }
  if (packet.length >= 19 && matchesText(packet, 0, "OpusHead") && packet[8] <= 15 && packet[9])
    return {codec: "opus", channels: packet[9], sampleRate: 48000, smallBlock: null, largeBlock: null};
  return null;
}
function hasCommentHeader(packet, codec) {
  if (!packet) return false;
  if (codec === "vorbis") return packet[0] === 3 && matchesText(packet, 1, "vorbis");
  if (codec === "opus") return matchesText(packet, 0, "OpusTags");
  return false;
}

// Walk Ogg pages from streamAt. The first xorLength bytes of the stream are
// read XORed with their offset, matching the KOVS obfuscation. The first two
// packets (identification and comment headers) are retained up to a bound.
function parseOggPages(v, streamAt, end, verifyCrc, xorLength = 0, maxPages = MAX_PAGES) {
  const pages = {count: 0, packets: 0, badCrc: 0, bos: false, eos: false,
    firstSeq: null, lastSeq: null, sequential: true, consistent: true, serial: null, granule: null, headers: []};
  const byte = index => {
    const value = v.getUint8(streamAt + index);
    return index < xorLength ? value ^ (index & 0xff) : value;
  };
  const word = index => (byte(index) | (byte(index + 1) << 8) | (byte(index + 2) << 16) | (byte(index + 3) << 24)) >>> 0;
  // Header-packet capture state is per stream, not per page: a packet may
  // continue on the next page.
  let p = streamAt, previous = null, prefix = null, prefixBytes = 0, packetStart = true;
  while (p + OGG_PAGE <= end &&
      String.fromCharCode(byte(p - streamAt), byte(p - streamAt + 1), byte(p - streamAt + 2), byte(p - streamAt + 3)) === "OggS") {
    const index = p - streamAt;
    limited(pages.count + 1, maxPages, "Ogg page count");
    if (byte(index + 4) !== 0) throw new Error("Unsupported Ogg page version.");
    const headerType = byte(index + 5);
    let granule = 0n;
    for (let i = 7; i >= 0; i--) granule = (granule << 8n) | BigInt(byte(index + 6 + i));
    const serial = word(index + 14), sequence = word(index + 18), checksum = word(index + 22);
    if (pages.count && (serial !== pages.serial || (headerType & 2) || pages.eos)) pages.consistent = false;
    if (Boolean(headerType & 1) !== !packetStart || (headerType & ~7)) pages.consistent = false;
    const segments = byte(index + 26);
    // The segment table itself must fit: a 27-byte header may claim 255
    // lacing bytes that are not there.
    if (p + OGG_PAGE + segments > end) throw new Error("Ogg page segment table exceeds its stream block.");
    let body = 0;
    for (let i = 0; i < segments; i++) body += byte(index + OGG_PAGE + i);
    const length = OGG_PAGE + segments + body;
    if (p + length > end) throw new Error("Ogg page exceeds its stream block.");
    if (pages.firstSeq === null) { pages.firstSeq = sequence; pages.serial = serial; }
    else if (sequence !== ((previous + 1) >>> 0)) pages.sequential = false;
    previous = sequence;
    pages.lastSeq = sequence;
    pages.count++;
    // A BOS flag only counts on the first page: later pages are data.
    if (pages.count === 1 && (headerType & 2)) pages.bos = true;
    if (headerType & 4) pages.eos = true;
    // Keep the last known granule: some pages carry the Ogg "unknown" value.
    if (granule !== 0xffffffffffffffffn) pages.granule = Number(granule);
    // Header packets keep only a bounded prefix: classification needs the
    // first bytes, and a packet longer than the cap must not resume collecting
    // mid-packet (its prefix still identifies it). The state persists across
    // pages so a packet split over pages stays one packet.
    let bodyAt = index + OGG_PAGE + segments;
    for (let i = 0; i < segments; i++) {
      const lace = byte(index + OGG_PAGE + i);
      if (packetStart) {
        prefix = pages.headers.length < 3 ? [] : null;
        prefixBytes = 0; packetStart = false;
      }
      if (prefix !== null && prefixBytes + lace <= MAX_HEADER_PACKET) {
        const part = new Uint8Array(lace);
        for (let j = 0; j < lace; j++) part[j] = byte(bodyAt + j);
        prefix.push(part); prefixBytes += lace;
      }
      bodyAt += lace;
      if (lace < 255) {
        pages.packets++;
        if (prefix !== null && pages.headers.length < 3) {
          const packet = new Uint8Array(prefixBytes);
          let offset = 0;
          for (const part of prefix) { packet.set(part, offset); offset += part.length; }
          pages.headers.push(packet);
        }
        prefix = null; packetStart = true;
      }
    }
    if (verifyCrc && oggCrc32(v, p, length, streamAt, xorLength) !== checksum) pages.badCrc++;
    p += length;
  }
  if (!packetStart) pages.consistent = false;
  return {pages, end: p};
}

function parseOggBank(v, base, end, {verifyCrc, maxEntries, maxPages}) {
  const entries = [];
  let at = base + 0x60, pageCount = 0;
  while (at + 32 <= end) {
    let kovs = -1;
    const limit = Math.min(end, at + MAX_PADDING);
    for (let i = at; i + 32 <= limit; i++) if (tag(v, i) === "KOVS") { kovs = i; break; }
    if (kovs < 0) break;
    limited(entries.length + 1, maxEntries, "KTSR stream block count");
    const blockSize = u32(v, kovs + 4);
    if (blockSize < OGG_PAGE) throw new Error("Invalid KOVS block size.");
    if (kovs + 32 + blockSize > end) throw new Error("KOVS block exceeds the KTSR payload.");
    const stream = kovs + 32, blockEnd = stream + blockSize;
    const {pages, end: pagesEnd} = parseOggPages(v, stream, blockEnd, verifyCrc, KOVS_XOR_LENGTH, maxPages - pageCount);
    if (!pages.count) throw new Error("The KOVS block has no Ogg pages.");
    if (pagesEnd !== blockEnd) throw new Error("The stream block has trailing bytes after its Ogg pages.");
    limited(pageCount + pages.count, maxPages, "Ogg page count");
    pageCount += pages.count;
    const identification = identificationFromPacket(pages.headers[0]);
    entries.push({
      index: entries.length,
      offset: kovs - base,
      blockSize,
      totalSize: 32 + blockSize,
      oggOffset: stream - base,
      oggSize: blockSize,
      pages: pages.count,
      packets: pages.packets,
      firstSeq: pages.firstSeq,
      lastSeq: pages.lastSeq,
      sequential: pages.sequential,
      serial: pages.serial,
      granule: pages.granule,
      // The 48 kHz granule rate was verified against the .srsa sample counts.
      estimatedSeconds: pages.granule === null || !identification?.sampleRate ? null : pages.granule / identification.sampleRate,
      bos: pages.bos,
      eos: pages.eos,
      badCrc: verifyCrc ? pages.badCrc : null,
      identification,
      comment: hasCommentHeader(pages.headers[1], identification?.codec)
    });
    at = blockEnd;
  }
  if (!entries.length) throw new Error("No KOVS stream blocks were found.");
  // The chain walk searches at most MAX_PADDING bytes ahead for the next KOVS,
  // so trailing bytes inside the same window are indistinguishable from
  // inter-block padding and are accepted. Bytes beyond it could hide a block,
  // so they are rejected. Real banks end with 0-15 trailing bytes and pad
  // 32-47 bytes between blocks.
  if (end - at > MAX_PADDING) throw new Error("Unexpected bytes after the last KTSR stream block.");
  return {entries, pageCount};
}

function parseNodeBank(v, base, end) {
  const records = [];
  let at = base + KTSR_HEADER;
  while (at + 16 <= end) {
    limited(records.length + 1, MAX_NODE_RECORDS, "KTSR record count");
    const type = u32(v, at), size = u32(v, at + 4);
    if (size < 16 || at + size > end) break;
    records.push({index: records.length, offset: at - base, type, size, payload: size - 16});
    at += size;
  }
  const largest = records.reduce((best, record) => !best || record.payload > best.payload ? record : best, null);
  let sampleRateAt = null;
  const scanEnd = Math.min(end, base + 65536) - 4;
  for (let i = base; i <= scanEnd; i++) if (v.getUint32(i, true) === 48000) { sampleRateAt = i - base; break; }
  // The survey's evidence for 4-bit ADPCM is a symmetric, zero-centred nibble
  // histogram in the large sample records. This check is a heuristic, not a
  // codec identification.
  let adpcmLike = false;
  if (largest && largest.payload >= 4096) {
    const start = base + largest.offset + 16, sample = Math.min(largest.payload, 65536);
    const counts = new Array(16).fill(0);
    for (let i = start; i < start + sample; i++) {
      const byte = v.getUint8(i);
      counts[byte & 15]++; counts[byte >> 4]++;
    }
    const total = sample * 2;
    let asymmetry = 0;
    for (let i = 1; i < 8; i++) asymmetry = Math.max(asymmetry, Math.abs(counts[i] - counts[15 - i]) / total);
    adpcmLike = asymmetry <= 0.06 && counts[0] / total <= 0.5;
  }
  return {records, covered: at - (base + KTSR_HEADER), trailing: end - at, largest, sampleRateAt, adpcmLike};
}

export function parseKTSR(input, options = {}) {
  const v = viewOf(input);
  const verifyCrc = options.verifyCrc === true;
  const maxEntries = options.maxEntries ?? MAX_ENTRIES;
  const maxPages = options.maxPages ?? MAX_PAGES;
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 0 || maxEntries > MAX_ENTRIES ||
      !Number.isSafeInteger(maxPages) || maxPages < 0 || maxPages > MAX_PAGES)
    throw new Error("Invalid KTSR count limits.");
  let base = 0, container = "raw", wrapper = null, wrapperSize = null;
  if (v.byteLength >= 4 && tag(v, 0) === "KTSR") {
    base = 0;
  } else if (v.byteLength >= 4 && WRAPPERS.has(tag(v, 0))) {
    const w = readWrapper(v, 0);
    wrapper = w.magic; wrapperSize = w.size; base = 16; container = "srs";
  } else if (v.byteLength >= 8 && tag(v, 0) === "IDRK") {
    span(v, 0, 56 + 16);
    if (u64(v, 8) !== v.byteLength) throw new Error("The IDRK container size does not match the file size.");
    const w = readWrapper(v, 56);
    wrapper = w.magic; wrapperSize = w.size; base = 72; container = "idrk";
  } else {
    throw new Error("Expected a KTSR sound bank or its SRS wrapper.");
  }
  span(v, base, KTSR_HEADER);
  if (tag(v, base) !== "KTSR") throw new Error("Expected KTSR at the wrapper payload.");
  const size = u32(v, base + 0x18), sizeAgain = u32(v, base + 0x1C);
  if (size !== sizeAgain) throw new Error("The KTSR size fields disagree.");
  if (size < KTSR_HEADER) throw new Error("Invalid KTSR size.");
  if (base + size > v.byteLength) throw new Error("The KTSR payload is truncated.");
  if (wrapper !== null && size !== wrapperSize - 16) throw new Error("The KTSR size does not match its SRS wrapper.");
  if (wrapper === null && base + size !== v.byteLength) throw new Error("The KTSR size does not match the file size.");
  const end = base + size;
  // The wrapper magic decides the family for every wrapped corpus file. A
  // bare KTSR has no such marker, so it is classified from the block at +0x60
  // and the result says that the choice is a heuristic.
  let family, familyConfidence, familyNote;
  if (wrapper === "TSRS") { family = "ogg"; familyConfidence = "wrapper"; familyNote = ""; }
  else if (wrapper === "ASRS" || wrapper === "CGRS") { family = "node"; familyConfidence = "wrapper"; familyNote = ""; }
  else {
    familyConfidence = "heuristic";
    if (end >= base + 0x64 && tag(v, base + 0x60) === "KOVS") {
      family = "ogg"; familyNote = "Bare KTSR: classified as an Ogg bank from the KOVS block at +0x60.";
    } else {
      family = "node"; familyNote = "Bare KTSR: no KOVS block at +0x60, so it is listed as a node bank; an Ogg bank with a different layout would be misclassified.";
    }
  }
  const result = {
    kind: "ktsr", container, wrapper, wrapperSize, ktsrOffset: base, size,
    magic4: u32(v, base + 4), header8: u32(v, base + 8), headerC: u32(v, base + 0x0c),
    family, familyConfidence, familyNote, entries: [], pageCount: 0, records: [], nodeCount: 0,
    covered: 0, trailing: 0, sampleRateAt: null, adpcmLike: false,
    codec: "node-graph", codecLabel: "KTSR node graph (no audio payload identified)", view: v
  };
  if (family === "ogg") {
    const {entries, pageCount} = parseOggBank(v, base, end, {verifyCrc, maxEntries, maxPages});
    result.entries = entries; result.pageCount = pageCount; result.entryCount = entries.length;
    const codecs = new Set(entries.map(entry => entry.identification?.codec ?? "unknown"));
    result.codec = codecs.size === 1 && codecs.has("vorbis") ? "vorbis-family"
      : codecs.size === 1 && codecs.has("opus") ? "opus"
      : codecs.has("vorbis") || codecs.has("opus") ? "ogg-mixed" : "ogg-unknown";
    result.codecLabel = codecs.size === 1 && codecs.has("opus")
      ? "Ogg/Opus (capture headers XOR-obfuscated, recovered)"
      : codecs.has("vorbis") && codecs.has("opus")
        ? "Ogg (mixed Vorbis/Opus; capture headers XOR-obfuscated, recovered)"
        : codecs.has("vorbis")
          ? "Ogg/Vorbis (capture headers XOR-obfuscated, recovered)"
          : "Ogg stream (codec unverified)";
    result.sampleRates = [...new Set(entries.map(entry => entry.identification?.sampleRate).filter(rate => rate))];
    result.blocksizes = [...new Set(entries.flatMap(entry => entry.identification?.smallBlock
      ? [entry.identification.smallBlock + "/" + entry.identification.largeBlock] : []))];
    result.channelCounts = [...new Set(entries.map(entry => entry.identification?.channels).filter(count => count))].sort((a, b) => a - b);
    result.serial = entries[0].serial;
    result.serialMatchesHeader = entries[0].serial === result.headerC;
  } else {
    const nodes = parseNodeBank(v, base, end);
    result.records = nodes.records; result.nodeCount = nodes.records.length; result.entryCount = nodes.records.length;
    result.covered = nodes.covered; result.trailing = nodes.trailing;
    result.largestRecord = nodes.largest;
    result.sampleRateAt = nodes.sampleRateAt;
    result.adpcmLike = nodes.adpcmLike;
    result.codec = nodes.adpcmLike ? "adpcm-like" : "node-graph";
    result.codecLabel = nodes.adpcmLike ? "ADPCM-like sample data (unverified)" : "KTSR node graph (no audio payload identified)";
  }
  return result;
}

// The parsed bank retains its backing buffer and per-entry metadata.
export function estimateKTSRBytes(bank) {
  return bank.view.buffer.byteLength + bank.entries.length * 512 + bank.records.length * 192;
}

// Reassemble one Ogg entry from a parsed bank. The first 0x100 bytes of the
// stream are de-obfuscated exactly as vgmstream does (byte i XOR i), giving a
// standard Ogg Vorbis stream: page 0 is the BOS page with the identification
// header and page 1 holds the comment and setup headers. Pages are returned
// with their stored sequence numbers and CRCs (verified after de-obfuscation).
export function buildOggStream(bank, index) {
  if (!bank || bank.kind !== "ktsr" || bank.family !== "ogg") throw new Error("Expected a parsed Ogg KTSR bank.");
  const entry = bank.entries[index];
  if (!entry) throw new Error("KTSR entry index is out of range.");
  if (entry.oggSize > MAX_REASSEMBLED) throw new Error("The Ogg stream exceeds the viewer size limit.");
  const v = bank.view, start = bank.ktsrOffset + entry.oggOffset;
  const bytes = new Uint8Array(v.buffer, v.byteOffset + start, entry.oggSize).slice();
  for (let i = 0; i < Math.min(KOVS_XOR_LENGTH, bytes.length); i++) bytes[i] ^= i & 0xff;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const {pages} = parseOggPages(view, 0, bytes.byteLength, true, 0);
  const identification = identificationFromPacket(pages.headers[0]);
  const comment = hasCommentHeader(pages.headers[1], identification?.codec);
  const setup = identification?.codec !== "vorbis" ||
    (pages.headers[2]?.[0] === 5 && matchesText(pages.headers[2], 1, "vorbis"));
  const missing = [];
  if (!pages.bos) missing.push("Ogg BOS page (the first page must carry the BOS flag)");
  if (!identification) missing.push("Vorbis identification header");
  else if (!comment) missing.push(identification.codec === "opus" ? "OpusTags comment header" : "Vorbis comment header (0x03 vorbis)");
  if (identification && !setup) missing.push("Vorbis setup header (0x05 vorbis)");
  if (!pages.consistent || !pages.sequential || pages.firstSeq !== 0) missing.push("consistent Ogg page sequence");
  if (!pages.eos) missing.push("Ogg EOS page");
  const playable = missing.length === 0 && pages.badCrc === 0;
  const reason = playable ? "" : "The stream is missing required capture headers (" + missing.join("; ") + ")" +
    (pages.badCrc ? " and " + pages.badCrc + " page checksum" + (pages.badCrc === 1 ? "" : "s") + " failed" : "") + ".";
  return {
    bytes, blob: typeof Blob === "function" ? new Blob([bytes], {type: "audio/ogg"}) : null,
    pages: pages.count, packets: pages.packets, badCrc: pages.badCrc, sequential: pages.sequential,
    firstSeq: pages.firstSeq, lastSeq: pages.lastSeq, granule: pages.granule,
    bos: pages.bos, eos: pages.eos, identification: identification?.codec ?? null,
    channels: identification?.channels ?? null, sampleRate: identification?.sampleRate ?? null,
    blocksizes: identification?.smallBlock ? [identification.smallBlock, identification.largeBlock] : null,
    comment, missing, playable, reason
  };
}
