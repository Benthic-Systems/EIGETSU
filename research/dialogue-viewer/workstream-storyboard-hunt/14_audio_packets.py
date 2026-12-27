# Decide whether the WMA track is silent or just undecodable: compressed-packet entropy.
import av, os
import numpy as np
INSTALL = r"<GAME_INSTALL>\ebc8c781"
c = av.open(os.path.join(INSTALL, "41def5c7.bin"))
a = c.streams.audio[0]
sizes, zeros, ents = [], [], []
for pkt in c.demux(a):
    if pkt.size <= 0: continue
    b = np.frombuffer(bytes(pkt), dtype=np.uint8)
    sizes.append(len(b))
    zeros.append(float((b == 0).mean()))
    counts = np.bincount(b, minlength=256).astype(np.float64)
    p = counts[counts > 0] / len(b)
    ents.append(float(-(p * np.log2(p)).sum()))
c.close()
print("audio packets:", len(sizes), "total bytes:", sum(sizes))
print("packet sizes min/median/max:", min(sizes), int(np.median(sizes)), max(sizes))
print("zero-byte fraction mean:", round(float(np.mean(zeros)), 3))
print("byte entropy mean (bits):", round(float(np.mean(ents)), 3), "min", round(float(np.min(ents)), 3), "max", round(float(np.max(ents)), 3))
