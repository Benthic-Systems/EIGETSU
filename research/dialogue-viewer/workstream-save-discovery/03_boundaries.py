#!/usr/bin/env python3
"""Read-only boundary inspection of SAVEDATA.BIN regions."""
import os, sys
SAVE = r"<HOME>\OneDrive\Documents\KoeiTecmo\FateSamuraiRemnant\Savedata\SAVEDATA.BIN"
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

def dump(f, off, n, label):
    f.seek(off)
    b = f.read(n)
    print(f"--- {label} @ {off:#x} ({n} bytes) ---")
    for i in range(0, len(b), 32):
        chunk = b[i:i+32]
        hexs = " ".join(f"{x:02x}" for x in chunk)
        asc = "".join(chr(x) if 32 <= x < 127 else "." for x in chunk)
        print(f"{off+i:#010x}  {hexs:<96}  {asc}")

size = os.path.getsize(SAVE)
with open(SAVE, "rb") as f:
    dump(f, 0, 64, "file start")
    dump(f, 0x031FFF00, 256, "end of region A")
    dump(f, 0x03200000, 256, "low-entropy block")
    dump(f, 0x0320FF00, 256, "end of low block")
    dump(f, 0x07F00000, 64, "start of region B")
    dump(f, size-128, 128, "file end")
    # compare first 16 bytes of regions
    f.seek(0); a = f.read(16)
    f.seek(0x07F00000); b = f.read(16)
    print("region A prefix:", a.hex())
    print("region B prefix:", b.hex())
