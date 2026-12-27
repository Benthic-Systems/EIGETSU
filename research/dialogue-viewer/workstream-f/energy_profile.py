# Energy profile of the two opening-length BGM candidates (10 s RMS, normalised).
import av, os
import numpy as np
files = [("bgm026", r"<RESEARCH_ROOT>\workstream-f\audio-probe\0x272c6efb-65.ogg"), ("bgm025", r"<RESEARCH_ROOT>\workstream-f\audio-probe\0x272c6efb-66.ogg")]
for name, f in files:
    c = av.open(f)
    arr = []
    for fr in c.decode(audio=0):
        a = fr.to_ndarray()
        if a.ndim > 1: a = a.mean(axis=0)
        arr.append(a)
    sr = c.streams.audio[0].codec_context.sample_rate
    c.close()
    x = np.concatenate(arr).astype(np.float32)
    hop = sr * 10
    n = len(x) // hop
    rms = np.sqrt((x[:n * hop].reshape(n, hop) ** 2).mean(axis=1))
    peak = rms.max() + 1e-9
    bars = ''.join(' .:-=+*#%@'[min(9, int(v / peak * 10))] for v in rms)
    print(name, 'duration', round(len(x) / sr, 2), 's  (10 s per char)')
    print('  ', bars)
    # tail behaviour: last 3 s energy vs average
    tail = np.sqrt((x[-3 * sr:] ** 2).mean())
    print('   tail 3 s RMS', round(float(tail), 4), 'overall RMS', round(float(np.sqrt((x ** 2).mean())), 4))
