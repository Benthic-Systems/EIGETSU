#!/usr/bin/env python3
"""Read-only strings/keyword scan of SAVEDATA.BIN. Reports counts + structural keyword hits only."""
import json, os, re, sys

SAVE = r"<HOME>\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\Savedata\SAVEDATA.BIN"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "04_strings.json")
SIZE = os.path.getsize(SAVE)
CHUNK = 4*1024*1024
OVERLAP = 64

ascii_re = re.compile(rb"[ -~\t]{%d,}" % 6)
utf16_re = re.compile(rb"(?:[ -~]\x00){%d,}" % 6)

KEYWORDS = ["chapter", "route", "flag", "progress", "save", "slot", "clear", "ending",
            "story", "scenario", "mode", "difficulty", "kagura", "ritual", "edo", "samurai",
            "user", "player", "name", "date", "time", "ver", "koei", "tecmo"]

stats = {"path": SAVE, "size_bytes": SIZE, "regions": {}}
hits = []
ascii_total = utf16_total = 0
longest_ascii = 0; longest_utf16 = 0

# exact non-zero extent map
first_nonzero = None; last_nonzero = None
with open(SAVE, "rb") as f:
    off = 0
    while True:
        b = f.read(CHUNK)
        if not b: break
        stripped = b.rstrip(b"\x00")
        if stripped:
            if first_nonzero is None:
                first_nonzero = off + len(b) - len(b.lstrip(b"\x00"))
            last_nonzero = off + len(stripped) - 1
        off += len(b)
stats["first_nonzero_offset"] = first_nonzero
stats["last_nonzero_offset"] = last_nonzero

def region_of(off):
    if off < 0x03200000: return "A"
    if off < 0x07F00000: return "gap"
    return "B"

def scan(data, base):
    global ascii_total, utf16_total, longest_ascii, longest_utf16
    for m in ascii_re.finditer(data):
        s = m.group(); ascii_total += 1; longest_ascii = max(longest_ascii, len(s))
        low = s.lower()
        for k in KEYWORDS:
            if k.encode() in low:
                hits.append({"region": region_of(base+m.start()), "offset": base+m.start(),
                             "kind": "ascii", "len": len(s), "keyword": k})
                break
    for m in utf16_re.finditer(data):
        s = m.group(); utf16_total += 1; longest_utf16 = max(longest_utf16, len(s)//2)
        txt = s.decode("utf-16le", "replace").lower()
        for k in KEYWORDS:
            if k in txt:
                hits.append({"region": region_of(base+m.start()), "offset": base+m.start(),
                             "kind": "utf16le", "len": len(s)//2, "keyword": k})
                break

with open(SAVE, "rb") as f:
    off = 0; tail = b""
    while True:
        b = f.read(CHUNK)
        if not b: break
        data = tail + b
        scan(data, off - len(tail))
        tail = data[-OVERLAP:]
        off += len(b)

stats["ascii_strings_min6"] = ascii_total
stats["utf16_strings_min6"] = utf16_total
stats["longest_ascii"] = longest_ascii
stats["longest_utf16"] = longest_utf16
stats["keyword_hits"] = len(hits)
stats["keyword_hit_sample"] = hits[:50]
stats["keyword_hits_by_region"] = {}
for h in hits:
    stats["keyword_hits_by_region"][h["region"]] = stats["keyword_hits_by_region"].get(h["region"], 0) + 1

with open(OUT, "w", encoding="utf-8") as f:
    json.dump(stats, f, indent=2)
print(json.dumps(stats, indent=2))
