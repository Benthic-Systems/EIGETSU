// SPDX-License-Identifier: GPL-3.0-only
// A tiny archive in the game's container format, holding one plain colour
// sheet made here: red on the left, green on the right. No game data.
import { createHash } from "node:crypto";

export function syntheticArchive() {
  const width = 64, height = 32, pixels = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) pixels.set(i % width < 32 ? [200, 0, 0, 255] : [0, 200, 0, 255], i * 4);
  const sheet = Buffer.alloc(44 + pixels.length);
  sheet.write("GT1G0600");
  sheet.writeUInt32LE(sheet.length, 8);
  sheet.writeUInt32LE(32, 12);
  sheet.writeUInt32LE(1, 16);
  sheet.writeUInt32LE(10, 20);
  sheet.writeUInt32LE(4, 32);           // one texture, straight after its offset
  sheet.set([0x10, 0x00, 0x56], 36);    // one mip, RGBA8, 2^6 by 2^5
  sheet.set(pixels, 44);
  const header = Buffer.alloc(64);
  header.write("IDRK0000", 16);
  header.writeBigUInt64LE(BigInt(48 + sheet.length), 24);
  header.writeBigUInt64LE(BigInt(sheet.length), 32);
  header.writeBigUInt64LE(BigInt(sheet.length), 40);
  header.writeUInt32LE(0x01020304, 52);
  const entry = {
    archive: "0x00000001.fdata", offset: 16, fileId: 0x01020304, page: 0, size: 32, trim: 2,
    sha256: createHash("sha256").update(sheet).digest("hex"),
    sprites: { iori: [1, 0, 0], takeru: [21, 32, 0] },
  };
  return { archive: Buffer.concat([header, sheet]), sheet: entry };
}
