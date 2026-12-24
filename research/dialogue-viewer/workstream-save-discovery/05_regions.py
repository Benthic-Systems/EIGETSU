#!/usr/bin/env python3
"""Read-only structural comparison of the two encrypted regions in SAVEDATA.BIN."""
import hashlib, json, os

SAVE = r"<HOME>\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\Savedata\SAVEDATA.BIN"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "05_regions.json")
SIZE = os.path.getsize(SAVE)

def first_nonzero(start, end):
    with open(SAVE, "rb") as f:
        f.seek(start)
        off = start
        while off < end:
            b = f.read(min(65536, end-off))
            if not b: break
            s = b.lstrip(b"\x00")
            if s: return off + (len(b)-len(s))
            off += len(b)
    return None

def last_nonzero(start, end):
    with open(SAVE, "rb") as f:
        off = end; last = None
        while off > start:
            n = min(65536, off-start)
            off -= n
            f.seek(off)
            b = f.read(n)
            s = b.rstrip(b"\x00")
            if s: return off + len(s) - 1
    return None

def sha(start, end):
    h = hashlib.sha256()
    with open(SAVE, "rb") as f:
        f.seek(start); left = end-start
        while left > 0:
            b = f.read(min(1<<20, left))
            if not b: break
            h.update(b); left -= len(b)
    return h.hexdigest()

a_start, a_end = 0, 0x03210000
b_start_scan, b_end = 0x07F00000, SIZE
a_first = first_nonzero(a_start, a_end); a_last = last_nonzero(a_start, a_end)
b_first = first_nonzero(b_start_scan, b_end); b_last = last_nonzero(b_start_scan, b_end)

res = {
    "size": SIZE,
    "region_A": {"scan_start": a_start, "scan_end": a_end, "data_first": a_first, "data_last": a_last},
    "region_B": {"scan_start": b_start_scan, "scan_end": b_end, "data_first": b_first, "data_last": b_last},
    "region_A_sha256": sha(0, a_last+1),
    "region_B_sha256": sha(b_first, b_last+1),
    "identical": None,
}
res["identical"] = res["region_A_sha256"] == res["region_B_sha256"]
# Also compare equal-length prefix hash
n = min(a_last+1, b_last+1-b_first)
res["region_A_prefix_sha256"] = sha(0, n)
res["region_B_prefix_sha256"] = sha(b_first, b_first+n)
res["prefix_identical"] = res["region_A_prefix_sha256"] == res["region_B_prefix_sha256"]

with open(OUT, "w", encoding="utf-8") as f:
    json.dump(res, f, indent=2)
print(json.dumps(res, indent=2))
