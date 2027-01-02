// SPDX-License-Identifier: GPL-3.0-only
// Reads character portraits from the visitor's own copy of the game. Only the
// archives listed here are opened, and only the one image sheet named in each.
// A sheet is used when its hash matches the one that was checked by eye, so a
// changed game file gives initials rather than a wrong face.
import { readFDataEntry } from "../viewer/fdata.js";
import { decodeTexture, parseG1T } from "../viewer/formats.js";

export const ARCHIVE_FOLDER = "b6e28c40";

// sprites: character id -> [number in the game's sprite names, x, y].
// README.md records how each number was tied to a character.
export const SHEETS = [
  {
    archive: "0xcf4c95af.fdata", offset: 490816, fileId: 0x116df627, page: 0, size: 288, trim: 12,
    sha256: "93164cdbcc2d0214c72443e17d5b873b66a8dd5c3fc19946abe7f0b1ddd3cf8f",
    sprites: {
      "iori": [1, 0, 0], "chiemon": [3, 290, 0], "takao": [4, 580, 0], "dorothea": [5, 870, 0], "zheng": [6, 1160, 0], "kaya": [10, 1740, 0],
      "takeru": [21, 0, 290], "jeanne": [23, 290, 290], "musashi-berserker": [24, 580, 290], "saburou": [25, 870, 290], "zhou-yu": [26, 1160, 290], "are": [27, 1450, 290], "yoshinaka": [31, 1740, 290],
      "arjuna": [32, 0, 580], "cu-chulainn": [33, 290, 580], "aria": [34, 580, 580], "circe": [35, 870, 580], "li-shuwen": [36, 1160, 580], "samson": [37, 1450, 580], "gilgamesh": [38, 1740, 580],
      "ototachibana": [39, 0, 870], "sukenoshin": [70, 290, 870], "yamabuki": [71, 580, 870], "cai-yulian": [73, 870, 870], "crimson-codex": [200, 1160, 870],
    },
  },
  {
    archive: "0x794666bf.fdata", offset: 16, fileId: 0x1bafd321, page: 0, size: 288, trim: 12,
    sha256: "9de78d23df8cee98cf81251b2ccb122843ddabb3505d7751ae9a5371343baf13",
    sprites: { "yui": [2, 0, 0], "ushi-gozen": [22, 290, 0], "ibuki": [51, 0, 290] },
  },
  {
    archive: "0x67c96d40.fdata", offset: 16, fileId: 0x9fe02022, page: 0, size: 288, trim: 12,
    sha256: "a49c3b2fa2fad8b6d0447a3e379517cbddc0f621d3aa87e18e0919eed48c77f8",
    sprites: { "munenori": [52, 0, 0] },
  },
  {
    archive: "0x564c73c1.fdata", offset: 16, fileId: 0x24106d23, page: 0, size: 288, trim: 12,
    sha256: "53123f3a09445d6f3704f2619b723f30831538061ff1f9eb189dd0f334ae5352",
    sprites: { "zhao-yun": [53, 0, 0], "kishimojin": [54, 290, 0] },
  },
  {
    // Yasuhiro's number has only an emblem in the first sheet. His map icon
    // shows him, veiled as he always is. It is last because it is the largest.
    archive: "0x6df2ba2a.fdata", offset: 2071408, fileId: 0x23d00aa2, page: 28, size: 128, trim: 14,
    sha256: "e6223bd97d476e915b40183fac2d23b4f43c1580620cf1e3977fdfb5ad441bb8",
    sprites: { "yasuhiro": [7, 1490, 1444] },
  },
];

async function readSheet(file, sheet) {
  const header = new DataView(await file.slice(sheet.offset, sheet.offset + 48).arrayBuffer());
  if (header.byteLength < 48 || header.getUint32(36, true) !== sheet.fileId) throw new Error("A different game file.");
  const long = at => Number(header.getBigUint64(at, true));
  const packed = long(16);
  const bytes = await readFDataEntry(file, { offset: sheet.offset, payload: sheet.offset + long(8) - packed, packed, raw: long(24), flags: header.getUint32(44, true) });
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join("");
  if (hash !== sheet.sha256) throw new Error("A different game file.");
  return decodeTexture(parseG1T(bytes), sheet.page);
}

// The trim removes the ring the game draws around each face.
export function crop({ width, height, rgba }, x, y, size, trim) {
  const side = size - 2 * trim, pixels = new Uint8ClampedArray(side * side * 4);
  if (x < 0 || y < 0 || x + size > width || y + size > height) throw new Error("The portrait is outside its sheet.");
  for (let row = 0; row < side; row++) {
    const from = ((y + trim + row) * width + x + trim) * 4;
    pixels.set(rgba.subarray(from, from + side * 4), row * side * 4);
  }
  return { side, pixels };
}

// open(name) resolves to a File, or null when the folder lacks that archive.
// show(id, { side, pixels }) receives each portrait as soon as it is read.
export async function readPortraits(open, show, sheets = SHEETS) {
  const missing = [], changed = [];
  for (const sheet of sheets) {
    const ids = Object.keys(sheet.sprites);
    const file = await open(sheet.archive);
    if (!file) { missing.push(...ids); continue; }
    let image;
    try { image = await readSheet(file, sheet); } catch { changed.push(...ids); continue; }
    for (const id of ids) {
      const [, x, y] = sheet.sprites[id];
      await show(id, crop(image, x, y, sheet.size, sheet.trim));
    }
  }
  return { missing, changed };
}
