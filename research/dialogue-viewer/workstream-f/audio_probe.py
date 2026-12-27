import av, os
import numpy as np
files = [os.path.join(r"<RESEARCH_ROOT>\workstream-f\audio-probe", n) for n in ("0x272c6efb-65.ogg", "0x272c6efb-66.ogg")]
sigs = {}
for f in files:
    c = av.open(f)
    dur = float(c.duration) / 1e6 if c.duration else None
    print(os.path.basename(f), "duration", round(dur, 3) if dur else None, "metadata", dict(c.metadata))
    for s in c.streams:
        print("  stream", s.type, s.codec_context.name, getattr(s.codec_context, "sample_rate", None), getattr(s.codec_context, "channels", None))
    # decode mono 8 kHz envelope for comparison
    res = av.open(f)
    rs = res.streams.audio[0]
    rs.thread_type = "AUTO"
    arr = []
    for frame in res.decode(audio=0):
        a = frame.to_ndarray()
        if a.ndim > 1: a = a.mean(axis=0)
        arr.append(a)
    res.close()
    x = np.concatenate(arr).astype(np.float32)
    sr = rs.codec_context.sample_rate
    hop = sr // 10
    n = len(x) // hop
    env = np.sqrt((x[:n * hop].reshape(n, hop) ** 2).mean(axis=1))
    sigs[f] = env
    print("  decoded seconds", round(len(x) / sr, 3), "samples", len(x))
a = sigs[files[0]]; b = sigs[files[1]]
n = min(len(a), len(b))
def norm(v): return (v - v.mean()) / (v.std() + 1e-9)
pairs = []
for off in range(0, min(200, n // 3), 5):
    seg = a[:n - off]; other = b[off:off + n - off]
    pairs.append((float(np.dot(norm(seg), norm(other)) / len(seg)), off))
best = max(pairs, key=lambda x: x[0])
print("bgm026 vs bgm025 best corr", round(best[0], 3), "at offset", best[1], "tenths of a second")
