// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseKTSR, buildOggStream, estimateKTSRBytes, KTSR_LIMITS} from "../src/ktsr.js";

// Entirely synthetic KTSR bytes. No game data is embedded.
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const pad = (n, fill = 0) => Buffer.alloc(n, fill);

// Independent Ogg CRC-32 implementation (polynomial 0x04C11DB7).
function oggCrc(bytes) {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    const byte = i >= 22 && i < 26 ? 0 : bytes[i];
    crc = (crc ^ (byte << 24)) >>> 0;
    for (let bit = 0; bit < 8; bit++) {
      crc = ((crc & 0x80000000) ? ((crc << 1) ^ 0x04c11db7) : (crc << 1)) >>> 0;
    }
  }
  return crc >>> 0;
}

// Ogg lacing for one packet of any size (a multiple of 255 ends with 0).
function lacing(size) {
  const laces = [];
  while (size >= 255) { laces.push(255); size -= 255; }
  laces.push(size);
  return laces;
}
// One Ogg page; each packet may span several lacing values.
function oggPage({seq = 0, headerType = 0, granule = 0n, serial = 0x003331db, packets = [Buffer.alloc(16)]} = {}) {
  const segments = packets.flatMap(packet => lacing(packet.length));
  const page = Buffer.alloc(27 + segments.length + packets.reduce((n, packet) => n + packet.length, 0));
  page.write("OggS", 0, "latin1");
  page[4] = 0; page[5] = headerType;
  page.writeBigUInt64LE(granule, 6);
  page.writeUInt32LE(serial, 14);
  page.writeUInt32LE(seq, 18);
  page[26] = segments.length;
  segments.forEach((lace, i) => { page[27 + i] = lace; });
  let at = 27 + segments.length;
  for (const packet of packets) { packet.copy(page, at); at += packet.length; }
  page.writeUInt32LE(oggCrc(page), 22);
  return page;
}

const vorbisId = ({channels = 1, rate = 48000, blocksize = 0xb8, nominal = 110000} = {}) => {
  const packet = Buffer.alloc(30);
  packet[0] = 1; packet.write("vorbis", 1, "latin1");
  packet.writeUInt32LE(0, 7);
  packet[11] = channels;
  packet.writeUInt32LE(rate, 12);
  packet.writeInt32LE(0, 16); packet.writeInt32LE(nominal, 20); packet.writeInt32LE(0, 24);
  packet[28] = blocksize; packet[29] = 1;
  return packet;
};
const vorbisComment = () => Buffer.concat([Buffer.from([3]), Buffer.from("vorbis", "latin1"),
  u32(9), Buffer.from("test tool", "latin1"), u32(0), Buffer.from([1])]);
const vorbisSetup = () => Buffer.concat([Buffer.from([5]), Buffer.from("vorbis", "latin1"), pad(16)]);
const opusHead = () => Buffer.concat([Buffer.from("OpusHead", "latin1"), Buffer.from([1, 2]), pad(9)]);
const opusTags = () => Buffer.from("OpusTags", "latin1");

// A standard Ogg stream: page 0 identification, page 1 comment (+padding),
// then audio pages ending with EOS.
function stream({id = vorbisId(), comment = vorbisComment(), audio = [pad(24, 7), pad(24, 9)]} = {}) {
  const pages = [oggPage({seq: 0, headerType: 2, packets: [id]})];
  if (comment) pages.push(oggPage({seq: 1, packets: [comment, vorbisSetup()]}));
  audio.forEach((packet, i) => pages.push(oggPage({seq: 2 + i, headerType: i === audio.length - 1 ? 4 : 0,
    granule: BigInt((i + 1) * 1024), packets: [packet]})));
  return pages;
}

// The KOVS obfuscation: the first 0x100 bytes are XORed with their offset.
function obfuscate(bytes) {
  const out = Buffer.from(bytes);
  for (let i = 0; i < Math.min(0x100, out.length); i++) out[i] ^= i & 0xff;
  return out;
}
function kovsBlock(pages) {
  const data = obfuscate(Buffer.concat(pages));
  const header = Buffer.alloc(32);
  header.write("KOVS", 0, "latin1");
  header.writeUInt32LE(data.length, 4);
  header.writeUInt32LE(4, 12);
  header.writeUInt32LE(1, 16);
  return Buffer.concat([header, data]);
}
function rawKovsBlock(data, blockSize = data.length) {
  const header = Buffer.alloc(32);
  header.write("KOVS", 0, "latin1");
  header.writeUInt32LE(blockSize, 4);
  return Buffer.concat([header, data]);
}

function ktsr({blocks = [], records = null, magic4 = 0xfcdd9402, sizeAdjust = 0, fieldCAdjust = 0} = {}) {
  const header = Buffer.alloc(0x60);
  header.write("KTSR", 0, "latin1");
  header.writeUInt32LE(magic4, 4);
  header.writeUInt32LE(0x05f00001, 8);
  header.writeUInt32LE(0x003331db, 12);
  const body = records ? Buffer.concat(records) : Buffer.concat(blocks);
  const head = records ? 0x40 : 0x60;
  const size = head + body.length + sizeAdjust;
  header.writeUInt32LE(size, 0x18);
  header.writeUInt32LE(size + fieldCAdjust, 0x1c);
  return Buffer.concat([header.subarray(0, head), body]);
}
function srs(magic, payload, sizeAdjust = 0) {
  const head = Buffer.alloc(16);
  head.write(magic, 0, "latin1");
  head.writeBigUInt64LE(BigInt(16 + payload.length + sizeAdjust), 8);
  return Buffer.concat([head, payload]);
}
function idrk(wrapperBytes, spanAdjust = 0) {
  const head = Buffer.alloc(56);
  head.write("IDRK0000", 0, "latin1");
  head.writeBigUInt64LE(BigInt(56 + wrapperBytes.length + spanAdjust), 8);
  return Buffer.concat([head, wrapperBytes]);
}
// Node records have a 16-byte header {type, size, hash, flags}; size includes it.
function nodeRecord(type, payload) {
  const header = Buffer.alloc(16);
  header.writeUInt32LE(type, 0);
  header.writeUInt32LE(16 + payload.length, 4);
  header.writeUInt32LE(0xdcb1bb45, 8);
  return Buffer.concat([header, payload]);
}
const bankWith = pages => ktsr({blocks: [kovsBlock(pages)]});
const twoBlocks = () => ktsr({blocks: [kovsBlock(stream()), pad(40), kovsBlock(stream())]});

test("KTSR session estimate includes the backing buffer and decoded records",()=>{
  const bytes=twoBlocks(),bank=parseKTSR(bytes);
  assert.equal(estimateKTSRBytes(bank),bytes.buffer.byteLength+bank.entries.length*512);
});

test("KTSR parses a bare Ogg bank and recovers its headers", () => {
  const bank = parseKTSR(bankWith(stream()), {verifyCrc: true});
  assert.equal(bank.kind, "ktsr");
  assert.equal(bank.container, "raw");
  assert.equal(bank.wrapper, null);
  assert.equal(bank.family, "ogg");
  assert.equal(bank.magic4, 0xfcdd9402);
  assert.equal(bank.header8, 0x05f00001);
  assert.equal(bank.headerC, 0x003331db);
  assert.equal(bank.entries.length, 1);
  assert.equal(bank.pageCount, 4);
  const entry = bank.entries[0];
  assert.equal(entry.index, 0);
  assert.equal(entry.offset, 0x60);
  assert.equal(entry.oggOffset, 0x80);
  assert.equal(entry.oggSize, entry.blockSize);
  assert.equal(entry.pages, 4);
  assert.equal(entry.packets, 5);
  assert.equal(entry.firstSeq, 0);
  assert.equal(entry.lastSeq, 3);
  assert.equal(entry.sequential, true);
  assert.equal(entry.bos, true);
  assert.equal(entry.eos, true);
  assert.equal(entry.badCrc, 0);
  assert.equal(entry.granule, 2048);
  assert.equal(entry.estimatedSeconds, 2048 / 48000);
  assert.deepEqual(entry.identification, {codec: "vorbis", channels: 1, sampleRate: 48000,
    bitrateMaximum: 0, bitrateNominal: 110000, bitrateMinimum: 0, smallBlock: 256, largeBlock: 2048});
  assert.equal(entry.comment, true);
  assert.equal(bank.codec, "vorbis-family");
  assert.match(bank.codecLabel, /Vorbis/);
  assert.doesNotMatch(bank.codecLabel, /absent|stripped/);
  assert.deepEqual(bank.sampleRates, [48000]);
  assert.deepEqual(bank.blocksizes, ["256/2048"]);
  assert.deepEqual(bank.channelCounts, [1]);
  assert.equal(bank.serial, 0x003331db);
  assert.equal(bank.serialMatchesHeader, true);
});

test("KTSR parses an SRS-wrapped bank and an IDRK .file container", () => {
  const payload = twoBlocks();
  const wrapped = parseKTSR(srs("ASRS", payload));
  assert.equal(wrapped.container, "srs");
  assert.equal(wrapped.wrapper, "ASRS");
  assert.equal(wrapped.family, "node");
  // ASRS is a node family regardless of the payload shape.
  assert.equal(wrapped.nodeCount, 0);

  const file = parseKTSR(idrk(srs("TSRS", payload)));
  assert.equal(file.container, "idrk");
  assert.equal(file.wrapper, "TSRS");
  assert.equal(file.family, "ogg");
  assert.equal(file.ktsrOffset, 72);
  assert.equal(file.wrapperSize, payload.length + 16);
  assert.equal(file.entries.length, 2);
});

test("KTSR parses a node bank with records, sample-rate constant and ADPCM-like data", () => {
  const rate = Buffer.from([0x80, 0xbb, 0, 0]);
  const metadata = Buffer.concat([pad(64), rate, pad(64)]);
  const sample = Buffer.alloc(8192, 0x0f);
  const bank = parseKTSR(srs("ASRS", ktsr({records: [
    nodeRecord(0x368c88bd, metadata), nodeRecord(0x70cbccc5, sample)
  ]})));
  assert.equal(bank.family, "node");
  assert.equal(bank.nodeCount, 2);
  assert.deepEqual(bank.records.map(r => r.type), [0x368c88bd, 0x70cbccc5]);
  assert.equal(bank.records[0].size, 16 + metadata.length);
  assert.deepEqual(bank.records[1], {index: 1, offset: 0x40 + 16 + metadata.length, type: 0x70cbccc5, size: 16 + sample.length, payload: sample.length});
  assert.equal(bank.covered, 32 + metadata.length + sample.length);
  assert.equal(bank.sampleRateAt, 0x40 + 16 + 64);
  assert.equal(bank.adpcmLike, true);
  assert.equal(bank.codec, "adpcm-like");
  assert.match(bank.codecLabel, /unverified/);
});

test("KTSR labels a zero-filled node record as a plain node graph", () => {
  const bank = parseKTSR(srs("CGRS", ktsr({records: [nodeRecord(0x368c88bd, Buffer.alloc(8192))]})));
  assert.equal(bank.adpcmLike, false);
  assert.equal(bank.codec, "node-graph");
  assert.equal(bank.sampleRateAt, null);
});

test("KTSR rejects bad wrappers, truncation and inconsistent sizes", () => {
  const payload = twoBlocks();
  const wrapped = srs("TSRS", payload);
  assert.throws(() => parseKTSR(Buffer.alloc(0)), /KTSR sound bank/);
  assert.throws(() => parseKTSR(Buffer.from("not a bank at all")), /KTSR sound bank/);
  assert.throws(() => parseKTSR(wrapped.subarray(0, 40)), /wrapper size does not match/);
  assert.throws(() => parseKTSR(srs("TSRS", payload, 8)), /wrapper size does not match/);
  assert.throws(() => parseKTSR(ktsr({blocks: [kovsBlock(stream())], fieldCAdjust: 1})), /size fields disagree/);
  assert.throws(() => parseKTSR(ktsr({blocks: [kovsBlock(stream())], sizeAdjust: 8})), /KTSR payload is truncated/);
  assert.throws(() => parseKTSR(idrk(srs("TSRS", payload), 4)), /IDRK container size/);
  const noBank = Buffer.concat([Buffer.alloc(56), pad(16)]);
  noBank.write("IDRK0000", 0, "latin1");
  noBank.writeBigUInt64LE(72n, 8);
  assert.throws(() => parseKTSR(noBank), /TSRS, ASRS or CGRS/);
});

test("KTSR rejects corrupt stream blocks", () => {
  const good = kovsBlock(stream());
  const bigBlock = Buffer.from(good); bigBlock.writeUInt32LE(0xffffffff, 4);
  assert.throws(() => parseKTSR(ktsr({blocks: [bigBlock]})), /KOVS block exceeds/);
  assert.throws(() => parseKTSR(ktsr({blocks: [rawKovsBlock(Buffer.alloc(64))]})), /no Ogg pages/);
  assert.throws(() => parseKTSR(srs("TSRS", ktsr({blocks: []}))), /No KOVS stream blocks/);
  const badVersion = stream();
  badVersion[0][4] = 1; // version byte before obfuscation
  assert.throws(() => parseKTSR(ktsr({blocks: [kovsBlock(badVersion)]})), /Ogg page version/);
  const truncated = stream();
  truncated[2] = truncated[2].subarray(0, truncated[2].length - 4);
  assert.throws(() => parseKTSR(ktsr({blocks: [kovsBlock(truncated)]})), /exceeds its stream block|trailing bytes/);
});

test("KTSR enforces entry and page caps", () => {
  const bank = twoBlocks();
  assert.throws(() => parseKTSR(bank, {maxEntries: 1}), /stream block count exceeds the viewer limit/);
  assert.throws(() => parseKTSR(bank, {maxPages: 1}), /Ogg page count exceeds the viewer limit/);
  assert.ok(KTSR_LIMITS.maxEntries >= 6278);
  assert.ok(KTSR_LIMITS.maxPages >= 109814);
});

test("KTSR applies the same padding window between and after stream blocks", () => {
  const block = kovsBlock(stream());
  // Within the 256-byte search window the walk cannot tell padding from
  // trailing bytes, so both positions accept it; beyond it both reject.
  assert.equal(parseKTSR(ktsr({blocks: [block, pad(200)]})).entries.length, 1);
  assert.equal(parseKTSR(ktsr({blocks: [block, pad(200), block]})).entries.length, 2);
  assert.throws(() => parseKTSR(ktsr({blocks: [block, pad(300)]})), /Unexpected bytes after the last KTSR stream block/);
  assert.throws(() => parseKTSR(ktsr({blocks: [block, pad(300), block]})), /Unexpected bytes after the last KTSR stream block/);
});

test("KTSR marks a family chosen without a wrapper as a heuristic", () => {
  const bareOgg = parseKTSR(twoBlocks());
  assert.equal(bareOgg.family, "ogg");
  assert.equal(bareOgg.familyConfidence, "heuristic");
  assert.match(bareOgg.familyNote, /KOVS block at \+0x60/);
  const bareNode = parseKTSR(ktsr({records: [nodeRecord(0x368c88bd, pad(32))]}));
  assert.equal(bareNode.family, "node");
  assert.equal(bareNode.familyConfidence, "heuristic");
  assert.match(bareNode.familyNote, /node bank/);
  const wrapped = parseKTSR(srs("TSRS", twoBlocks()));
  assert.equal(wrapped.familyConfidence, "wrapper");
  assert.equal(wrapped.familyNote, "");
});

test("KTSR applies the KOVS XOR only to the first 0x100 bytes", () => {
  const pages = stream();
  const plain = Buffer.concat(pages);
  const bank = parseKTSR(bankWith(pages));
  const entry = bank.entries[0];
  const stored = Buffer.from(bank.view.buffer, bank.view.byteOffset + bank.ktsrOffset + entry.oggOffset, entry.oggSize);
  assert.notDeepEqual(stored.subarray(0, 0x100), plain.subarray(0, 0x100));
  assert.deepEqual(stored.subarray(0x100), plain.subarray(0x100));
  for (let i = 0; i < Math.min(0x100, plain.length); i++) assert.equal(stored[i] ^ (i & 0xff), plain[i]);
  const assembled = buildOggStream(bank, 0);
  assert.deepEqual(Buffer.from(assembled.bytes), plain);
  assert.equal(assembled.blob.size, plain.length);
  assert.equal(assembled.blob.type, "audio/ogg");
});

test("Ogg reassembly recovers the identification and comment headers", () => {
  const bank = parseKTSR(bankWith(stream({id: vorbisId({channels: 2, blocksize: 0xb8, nominal: 192000})})));
  const out = buildOggStream(bank, 0);
  assert.equal(out.bos, true);
  assert.equal(out.identification, "vorbis");
  assert.equal(out.comment, true);
  assert.equal(out.channels, 2);
  assert.equal(out.sampleRate, 48000);
  assert.deepEqual(out.blocksizes, [256, 2048]);
  assert.equal(out.badCrc, 0);
  assert.deepEqual(out.missing, []);
  assert.equal(out.playable, true);
  assert.equal(out.reason, "");
  assert.equal(out.firstSeq, 0);
  assert.equal(out.eos, true);
});

test("Ogg reassembly keeps CRC verification on the de-obfuscated data", () => {
  const pages = stream();
  const block = kovsBlock(pages);
  // Corrupt one byte of the identification packet (inside the XOR region).
  block[32 + 40] ^= 0xff;
  const bank = parseKTSR(ktsr({blocks: [block]}));
  const out = buildOggStream(bank, 0);
  assert.equal(out.badCrc, 1);
  assert.equal(out.playable, false);
  assert.match(out.reason, /checksum/);
  assert.equal(bank.entries[0].badCrc, null);
  const verified = parseKTSR(ktsr({blocks: [block]}), {verifyCrc: true});
  assert.equal(verified.entries[0].badCrc, 1);
});

test("Ogg reassembly requires the BOS page to be the first page", () => {
  const pages = stream();
  pages[0][5] = 0; // clear BOS on page 0
  pages[1][5] = 2; // move it to page 1
  const bank = parseKTSR(bankWith(pages));
  const out = buildOggStream(bank, 0);
  assert.equal(out.bos, false);
  assert.equal(out.playable, false);
  assert.ok(out.missing.some(missing => missing.startsWith("Ogg BOS page")));
});

test("Ogg reassembly validates the comment header for Vorbis and Opus", () => {
  const vorbis = parseKTSR(bankWith(stream({comment: null})));
  const vorbisOut = buildOggStream(vorbis, 0);
  assert.equal(vorbisOut.identification, "vorbis");
  assert.equal(vorbisOut.comment, false);
  assert.equal(vorbisOut.playable, false);
  assert.ok(vorbisOut.missing.some(missing => /Vorbis comment header/.test(missing)));

  const opus = parseKTSR(bankWith(stream({id: opusHead(), comment: null})));
  const opusOut = buildOggStream(opus, 0);
  assert.equal(opusOut.identification, "opus");
  assert.equal(opusOut.playable, false);
  assert.ok(opusOut.missing.some(missing => /OpusTags/.test(missing)));

  const opusComplete = parseKTSR(bankWith(stream({id: opusHead(), comment: opusTags()})));
  assert.equal(buildOggStream(opusComplete, 0).playable, true);
});

test("KTSR rejects a page whose segment table exceeds the block", () => {
  const header = Buffer.alloc(27);
  header.write("OggS", 0, "latin1");
  header[5] = 2;
  header[26] = 255; // no lacing bytes follow
  assert.throws(() => parseKTSR(ktsr({blocks: [kovsBlock([header])]})), /segment table exceeds its stream block/);
});

test("Ogg reassembly keeps a header packet longer than the capture cap", () => {
  // A valid comment header beyond the 4096-byte capture cap must not be
  // reported missing and must not be confused with a later packet.
  const comment = Buffer.concat([Buffer.from([3]), Buffer.from("vorbis", "latin1"), pad(4338, 0x41)]);
  const bank = parseKTSR(bankWith(stream({comment})));
  const out = buildOggStream(bank, 0);
  assert.equal(out.identification, "vorbis");
  assert.equal(out.comment, true);
  assert.deepEqual(out.missing, []);
  assert.equal(out.playable, true);
});

// Low-level page builder for lacing that splits one packet across pages.
function rawPage({seq, headerType = 0, granule = 0n, laces, body}) {
  const page = Buffer.alloc(27 + laces.length + body.length);
  page.write("OggS", 0, "latin1");
  page[5] = headerType;
  page.writeBigUInt64LE(granule, 6);
  page.writeUInt32LE(0x003331db, 14);
  page.writeUInt32LE(seq, 18);
  page[26] = laces.length;
  laces.forEach((lace, i) => { page[27 + i] = lace; });
  body.copy(page, 27 + laces.length);
  page.writeUInt32LE(oggCrc(page), 22);
  return page;
}

test("Ogg reassembly continues a header packet across pages", () => {
  // A valid 600-byte comment packet split 510/90 over two pages.
  const comment = Buffer.concat([Buffer.from([3]), Buffer.from("vorbis", "latin1"), pad(593, 0x43)]);
  assert.equal(comment.length, 600);
  const pages = [
    oggPage({seq: 0, headerType: 2, packets: [vorbisId()]}),
    rawPage({seq: 1, laces: [255, 255], body: comment.subarray(0, 510)}),
    rawPage({seq: 2, headerType: 1, laces: [90, vorbisSetup().length], body: Buffer.concat([comment.subarray(510), vorbisSetup()])}),
    oggPage({seq: 3, headerType: 4, granule: 2048n, packets: [pad(24, 9)]})
  ];
  const bank = parseKTSR(bankWith(pages), {verifyCrc: true});
  assert.equal(bank.entries[0].badCrc, 0);
  const out = buildOggStream(bank, 0);
  assert.equal(out.identification, "vorbis");
  assert.equal(out.comment, true);
  assert.deepEqual(out.missing, []);
  assert.equal(out.playable, true);
});

test("Ogg reassembly handles a stream shorter than the XOR region", () => {
  const bank = parseKTSR(bankWith([oggPage({seq: 0, headerType: 2, packets: [pad(16)]})]));
  const out = buildOggStream(bank, 0);
  assert.equal(out.pages, 1);
  assert.equal(out.badCrc, 0);
  assert.equal(out.playable, false);
  assert.ok(out.missing.some(missing => /identification header/.test(missing)));
});

test("Ogg reassembly verifies a page spanning the XOR boundary", () => {
  const comment = Buffer.concat([Buffer.from([3]), Buffer.from("vorbis", "latin1"), pad(200, 0x42)]);
  const bank = parseKTSR(bankWith(stream({comment})), {verifyCrc: true});
  assert.equal(bank.entries[0].badCrc, 0);
  const out = buildOggStream(bank, 0);
  assert.equal(out.badCrc, 0);
  assert.equal(out.playable, true);
});

test("KTSR aggregates mixed sample rates and channel counts", () => {
  const bank = parseKTSR(ktsr({blocks: [
    kovsBlock(stream({id: vorbisId({channels: 1, rate: 48000})})),
    pad(40),
    kovsBlock(stream({id: vorbisId({channels: 2, rate: 44100})}))
  ]}));
  assert.equal(bank.codec, "vorbis-family");
  assert.deepEqual(bank.sampleRates, [48000, 44100]);
  assert.deepEqual(bank.channelCounts, [1, 2]);
});

test("KTSR labels an Opus-only bank as Opus", () => {
  const bank = parseKTSR(bankWith(stream({id: opusHead(), comment: opusTags()})));
  assert.equal(bank.codec, "opus");
  assert.match(bank.codecLabel, /Opus/);
});

test("KTSR labels mixed Vorbis and Opus entries", () => {
  const bank = parseKTSR(ktsr({blocks: [
    kovsBlock(stream()),
    pad(40),
    kovsBlock(stream({id: opusHead(), comment: opusTags()}))
  ]}));
  assert.equal(bank.codec, "ogg-mixed");
  assert.match(bank.codecLabel, /mixed Vorbis\/Opus/);
});

test("Ogg reassembly is rejected for node banks", () => {
  const bank = parseKTSR(srs("ASRS", ktsr({records: [nodeRecord(0x368c88bd, pad(32))]})));
  assert.throws(() => buildOggStream(bank, 0), /parsed Ogg KTSR bank/);
  assert.throws(() => buildOggStream({kind: "ktsr", family: "node"}, 0), /parsed Ogg KTSR bank/);
});

test("Ogg playback rejects missing setup, invalid identification and broken page continuity", () => {
  const id = vorbisId();
  const invalidId = vorbisId({channels: 0});
  const pages = (identification, setup, seq = 2, serial = 0x003331db, flags = 4) => [
    oggPage({seq: 0, headerType: 2, packets: [identification]}),
    oggPage({seq: 1, packets: [vorbisComment(), setup]}),
    oggPage({seq, serial, headerType: flags, packets: [pad(12)]})
  ];
  for (const [input, expected] of [
    [pages(id, pad(16)), /setup header/],
    [pages(invalidId, vorbisSetup()), /identification header/],
    [pages(id, vorbisSetup(), 3), /page sequence/],
    [pages(id, vorbisSetup(), 2, 123), /page sequence/],
    [pages(id, vorbisSetup(), 2, 0x003331db, 5), /page sequence/],
    [pages(id, vorbisSetup(), 2, 0x003331db, 0), /EOS page/]
  ]) {
    const out = buildOggStream(parseKTSR(bankWith(input)), 0);
    assert.equal(out.badCrc, 0);
    assert.equal(out.playable, false);
    assert.match(out.reason, expected);
  }
});

test("KTSR limits are bounded and durations use the identified sample rate", () => {
  const bank = bankWith(stream({id: vorbisId({rate: 44100})}));
  assert.equal(parseKTSR(bank).entries[0].estimatedSeconds, 2048 / 44100);
  for (const options of [{maxPages: NaN}, {maxEntries: -1}, {maxPages: Infinity},
    {maxEntries: KTSR_LIMITS.maxEntries + 1}]) {
    assert.throws(() => parseKTSR(bank, options), /Invalid KTSR count limits/);
  }
  assert.throws(() => parseKTSR(bank, {maxPages: 2}), /Ogg page count/);
});
