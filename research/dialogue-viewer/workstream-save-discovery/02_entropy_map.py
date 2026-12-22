#!/usr/bin/env python3
"""Read-only entropy map + zero-region layout of SAVEDATA.BIN."""
import json, math, os, sys

SAVE = r"<HOME>\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\Savedata\SAVEDATA.BIN"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "02_entropy_map.json")
BLOCK = 65536

def entropy(b):
    counts = [0]*256
    for x in b: counts[x] += 1
    n = len(b); e = 0.0
    for c in counts:
        if c: p = c/n; e -= p*math.log2(p)
    return e

def klass(b, e):
    if b == b"\x00"*len(b) or not b.strip(b"\x00"):
        return "zero"
    if e < 4: return "low"
    if e < 7: return "mid"
    return "high"

blocks = []
with open(SAVE, "rb") as f:
    idx = 0
    while True:
        b = f.read(BLOCK)
        if not b: break
        blocks.append((idx, len(b), round(entropy(b), 3), klass(b, entropy(b))))
        idx += 1

# RLE
runs = []
for idx, n, e, k in blocks:
    if runs and runs[-1]["class"] == k:
        runs[-1]["end_block"] = idx
        runs[-1]["blocks"] += 1
    else:
        runs.append({"class": k, "start_block": idx, "end_block": idx, "blocks": 1})
for r in runs:
    r["start_offset"] = r["start_block"]*BLOCK
    r["end_offset"] = min((r["end_block"]+1)*BLOCK, os.path.getsize(SAVE)) - 1

summary = {"path": SAVE, "size_bytes": os.path.getsize(SAVE), "block_size": BLOCK, "block_count": len(blocks),
           "class_block_counts": {}}
for _, _, _, k in blocks:
    summary["class_block_counts"][k] = summary["class_block_counts"].get(k, 0) + 1
summary["runs"] = runs

with open(OUT, "w", encoding="utf-8") as f:
    json.dump(summary, f, indent=2)

# compact console view
print(f"size={summary['size_bytes']} blocks={summary['block_count']} classes={summary['class_block_counts']}")
for r in runs:
    print(f"{r['class']:5s} blocks {r['start_block']:5d}-{r['end_block']:5d}  offsets {r['start_offset']:#010x}-{r['end_offset']:#010x}  ({r['blocks']} blocks)")
