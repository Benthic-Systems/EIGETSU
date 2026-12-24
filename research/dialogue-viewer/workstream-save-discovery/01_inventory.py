#!/usr/bin/env python3
"""Read-only inventory of Fate/Samurai Remnant SAVEDATA.BIN (no modification, no copying)."""
import json, math, os, sys, datetime

SAVE = r"<HOME>\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\Savedata\SAVEDATA.BIN"
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

st = os.stat(SAVE)
out = {
    "path": SAVE,
    "size_bytes": st.st_size,
    "mtime": datetime.datetime.fromtimestamp(st.st_mtime).isoformat(),
    "ctime": datetime.datetime.fromtimestamp(st.st_ctime).isoformat(),
}

with open(SAVE, "rb") as f:
    head = f.read(4096)

out["first_256_hex"] = head[:256].hex()
out["first_64_ascii"] = "".join(chr(b) if 32 <= b < 127 else "." for b in head[:64])

def entropy(chunk):
    if not chunk: return 0.0
    counts = [0]*256
    for b in chunk: counts[b] += 1
    n = len(chunk); e = 0.0
    for c in counts:
        if c: p = c/n; e -= p*math.log2(p)
    return e

# Entropy over 64 KiB blocks
BLOCK = 65536
blocks = []
with open(SAVE, "rb") as f:
    while True:
        b = f.read(BLOCK)
        if not b: break
        blocks.append(entropy(b))
out["block_count_64k"] = len(blocks)
out["entropy_min"] = round(min(blocks), 4) if blocks else None
out["entropy_max"] = round(max(blocks), 4) if blocks else None
out["entropy_mean"] = round(sum(blocks)/len(blocks), 4) if blocks else None
# summarize low-entropy regions (plaintext/compressible)
low = [(i, round(e,3)) for i, e in enumerate(blocks) if e < 7.0]
out["low_entropy_block_count"] = len(low)
out["low_entropy_blocks_sample"] = low[:40]

# Byte histogram of header region
hist = {}
for b in head: hist[b] = hist.get(b, 0) + 1
out["header_top_bytes"] = sorted(({"byte": k, "count": v} for k, v in hist.items()), key=lambda x: -x["count"])[:10]

# Repeated-magic scan: count 4-byte signatures at 16-byte aligned offsets of the first 1 MiB
from collections import Counter
with open(SAVE, "rb") as f:
    sample = f.read(1024*1024)
sig = Counter(sample[i:i+4].hex() for i in range(0, len(sample)-4, 16))
out["aligned_4byte_signatures_top"] = [{"sig": s, "count": c} for s, c in sig.most_common(10)]

print(json.dumps(out, indent=2))
