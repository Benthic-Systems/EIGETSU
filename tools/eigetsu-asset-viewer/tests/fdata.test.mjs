// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {deflateSync} from "node:zlib";
import {indexFData, readFDataEntry} from "../src/fdata.js";

const MODEL = 0x563bdef1;
const TEXTURE = 0xafbec60c;
const TEXTURE_ALT = 0xad57ebba;
const CHUNK = 16384;
const align = n => Math.ceil(n / 16) * 16;
const bytes = n => Buffer.from(Array.from({length:n}, (_, i) => (i * 29 + (i >>> 8)) & 255));

// Independent fixture writer. IDRK entries start at 0x10 and are 16-byte aligned.
// The payload sits at the end of the declared entry, after any header padding.
function archive(specs) {
  const parts = specs.map((spec, i) => {
    const data = spec.data ?? Buffer.from("_M1Gtest");
    const mode = spec.mode ?? 0;
    let packed = data;
    if (mode === 1 || mode === 4 || spec.framed) {
      const chunks = [];
      for (let p = 0; p < data.length; p += CHUNK) {
        const z = deflateSync(data.subarray(p, p + CHUNK));
        const prefix = Buffer.alloc(mode === 1 ? 4 : 10);
        if (mode === 1) prefix.writeUInt32LE(z.length);
        else prefix.writeUInt16LE(z.length);
        chunks.push(prefix, z);
      }
      packed = Buffer.concat(chunks);
    }
    if (spec.packed) packed = spec.packed;
    const pad = spec.padding ?? 0;
    const span = 48 + pad + packed.length;
    const part = Buffer.alloc(align(span));
    part.writeUInt32LE(0x4b524449, 0);
    part.writeUInt32LE(0x30303030, 4);
    part.writeBigUInt64LE(BigInt(span), 8);
    part.writeBigUInt64LE(BigInt(packed.length), 16);
    part.writeBigUInt64LE(BigInt(spec.raw ?? data.length), 24);
    part.writeUInt32LE(1, 32);
    part.writeUInt32LE(spec.id ?? (0x1000 + i), 36);
    part.writeUInt32LE(spec.type ?? MODEL, 40);
    part.writeUInt32LE((mode << 20) >>> 0, 44);
    packed.copy(part, 48 + pad);
    return part;
  });
  return Buffer.concat([Buffer.alloc(16), ...parts]);
}
const blob = b => new Blob([b]);
async function decoded(data, mode, options = {}) {
  const file = blob(archive([{data, mode, ...options}]));
  const entries = await indexFData(file);
  assert.equal(entries.length, 1);
  return Buffer.from(await readFDataEntry(file, entries[0]));
}

test("indexes recognized types in order, skips unknown types, preserves IDs and offsets", async () => {
  const file = blob(archive([
    {type:0x12345678, data:bytes(17)},
    {type:MODEL, id:0x12345678, data:bytes(19), padding:12},
    {type:TEXTURE, id:0x98765432, data:bytes(23)},
    {type:TEXTURE_ALT, id:0x01020304, data:bytes(7)}
  ]));
  const entries = await indexFData(file);
  assert.deepEqual(entries.map(e => [e.ext, e.id]), [
    ["g1m", 0x12345678], ["g1t", 0x98765432], ["g1t", 0x01020304]
  ]);
  assert.ok(entries.every(e => e.offset % 16 === 0 && e.payload >= e.offset + 48));
  assert.deepEqual(Buffer.from(await readFDataEntry(file, entries[0])), bytes(19));
});

test("raw entries and mode 1 and 4 compressed entries round-trip at chunk boundaries", async () => {
  for (const mode of [0, 1, 4]) {
    for (const n of [1, CHUNK - 1, CHUNK, CHUNK + 1, CHUNK * 2 + 23]) {
      const data = bytes(n);
      assert.deepEqual(await decoded(data, mode), data, `mode ${mode}, size ${n}`);
    }
  }
});

test("mode 0 with unequal packed and raw size uses v2 chunk framing", async () => {
  const data = bytes(CHUNK + 5);
  assert.deepEqual(await decoded(data, 0, {framed:true}), data);
});

test("rejects invalid magic, version, truncated header, and invalid span bounds", async () => {
  const valid = archive([{data:bytes(50)}]);
  const variants = [];
  let b = Buffer.from(valid); b.writeUInt32LE(0, 16); variants.push(b);
  b = Buffer.from(valid); b.writeUInt32LE(0, 20); variants.push(b);
  variants.push(valid.subarray(0, 35));
  b = Buffer.from(valid); b.writeBigUInt64LE(47n, 24); variants.push(b);
  b = Buffer.from(valid); b.writeBigUInt64LE(999999n, 24); variants.push(b);
  b = Buffer.from(valid); b.writeBigUInt64LE(999999n, 32); variants.push(b);
  for (const input of variants) {
    await assert.rejects(() => indexFData(blob(input)), undefined, `malformed header ${input.length}`);
  }
});

test("unsupported compression and oversized declared output fail safely", async () => {
  const badMode = blob(archive([{data:bytes(32), mode:7}]));
  const badSize = blob(archive([{data:bytes(32), raw: 300 * 1024 * 1024}]));
  for (const file of [badMode, badSize]) {
    await assert.rejects(async () => {
      const [entry] = await indexFData(file);
      assert.ok(entry);
      await readFDataEntry(file, entry);
    });
  }
  const unsafe = archive([{data:bytes(1)}]);
  unsafe.writeBigUInt64LE(9007199254740993n, 16 + 24);
  await assert.rejects(async () => {
    const f = blob(unsafe), [entry] = await indexFData(f);
    assert.ok(entry);
    await readFDataEntry(f, entry);
  });
});

test("rejects corrupt, truncated, and oversized compressed chunks", async () => {
  const data = bytes(64);
  const z = deflateSync(data);
  const framed = (body, declared = body.length) => {
    const prefix = Buffer.alloc(10); prefix.writeUInt16LE(declared);
    return Buffer.concat([prefix, body]);
  };
  const corrupt = Buffer.from(z); corrupt[corrupt.length - 1] ^= 255;
  for (const packed of [framed(corrupt), framed(z.subarray(0, z.length - 2)), framed(z, z.length + 50), Buffer.alloc(3)]) {
    const file = blob(archive([{data, mode:4, packed}]));
    await assert.rejects(async () => {
      const [entry] = await indexFData(file);
      await readFDataEntry(file, entry);
    });
  }
});

test("rejects compressed output larger or smaller than the declared chunk", async () => {
  const data = bytes(100);
  const z = deflateSync(data);
  const prefix = Buffer.alloc(10); prefix.writeUInt16LE(z.length);
  const packed = Buffer.concat([prefix,z]);
  for (const raw of [99, 101]) {
    const file = blob(archive([{data, mode:4, packed, raw}]));
    await assert.rejects(async () => {
      const [entry] = await indexFData(file);
      await readFDataEntry(file, entry);
    });
  }
});


test("indexes sparse archives beyond 4 GiB without 32-bit offset wrap or large reads", async () => {
  const first = archive([{type:0x12345678, data:Buffer.alloc(0)}]).subarray(16,64);
  const span = 0x100000030;
  first.writeBigUInt64LE(BigInt(span), 8);
  const second = archive([{type:MODEL, id:42, data:Buffer.from("mesh")}]).subarray(16);
  const secondOffset = align(16 + span);
  const segments = [[16,first],[secondOffset,second]];
  let maxRead = 0;
  const sparse = {
    size:secondOffset + second.length,
    slice(start, end) {
      maxRead = Math.max(maxRead, end - start);
      assert.ok(end - start <= 256 * 1024, "unexpectedly large read");
      const out = Buffer.alloc(end - start);
      for (const [at, data] of segments) {
        const lo = Math.max(start,at), hi = Math.min(end,at + data.length);
        if (hi > lo) data.copy(out,lo-start,lo-at,hi-at);
      }
      return new Blob([out]);
    }
  };
  const entries = await indexFData(sparse);
  assert.equal(entries.length,1);
  assert.equal(entries[0].offset,secondOffset);
  assert.equal(entries[0].id,42);
  assert.equal(Buffer.from(await readFDataEntry(sparse,entries[0])).toString(),"mesh");
  assert.ok(maxRead <= 256 * 1024);
});

test("rejects invalid descriptors before reading outside the local file", async () => {
  const file = blob(archive([{data:bytes(8)}]));
  const [entry] = await indexFData(file);
  for (const patch of [
    {offset:-1}, {payload:entry.offset}, {payload:file.size + 1},
    {packed:file.size}, {raw:Infinity}, {flags:-1}, {raw:2 ** 53}
  ]) {
    await assert.rejects(() => readFDataEntry(file,{...entry,...patch}));
  }
});

