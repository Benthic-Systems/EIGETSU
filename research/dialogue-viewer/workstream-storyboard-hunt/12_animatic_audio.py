# Audio analysis of the MV00_03 animatic (41def5c7.bin, ASF/WMA).
import av, os
import numpy as np
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
c = av.open(os.path.join(INSTALL, "41def5c7.bin"))
a = c.streams.audio[0]
print("audio codec", a.codec_context.name, a.codec_context.sample_rate, "Hz", a.codec_context.channels, "ch")
chunks = []
for f in c.decode(audio=0):
    arr = f.to_ndarray()
    chunks.append(arr)
c.close()
pcm = np.concatenate([ch.reshape(-1) for ch in chunks]).astype(np.float32)
if pcm.max() > 1.5: pcm /= 32768.0
sr = a.codec_context.sample_rate
dur = len(pcm) / sr
win = sr // 2
frames = [pcm[i:i+win] for i in range(0, len(pcm) - win + 1, win)]
rms = np.array([float(np.sqrt(np.mean(fr**2))) for fr in frames])
silence = np.mean(rms < 0.005)
# spectral centroid + flatness per window
cents, flats = [], []
for fr in frames:
    spec = np.abs(np.fft.rfft(fr * np.hanning(len(fr))))
    freqs = np.fft.rfftfreq(len(fr), 1/sr)
    s = spec.sum() + 1e-12
    cents.append(float((spec * freqs).sum() / s))
    flats.append(float(np.exp(np.mean(np.log(spec + 1e-12))) / (spec.mean() + 1e-12)))
# speech-likeness: energy modulation in the syllable band (2-8 Hz) of the RMS envelope
env = rms - rms.mean()
mod = np.abs(np.fft.rfft(env))
modf = np.fft.rfftfreq(len(env), 0.5)
band = mod[(modf >= 2) & (modf <= 8)].sum()
total = mod[1:].sum() + 1e-12
print("duration", round(dur, 3), "s; silence fraction", round(float(silence), 3))
print("rms mean/max", round(float(rms.mean()), 4), round(float(rms.max()), 4))
print("spectral centroid mean", round(float(np.mean(cents)), 1), "Hz; flatness mean", round(float(np.mean(flats)), 4))
print("syllable-band modulation share", round(float(band / total), 3))
np.save(os.path.join(OUT, "animatic-audio.npy"), pcm)
