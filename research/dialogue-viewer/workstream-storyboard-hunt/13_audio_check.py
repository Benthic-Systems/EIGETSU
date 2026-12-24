import av, os, wave
import numpy as np
INSTALL = r"<GAME_INSTALL>\ebc8c781"
WAV = r"<RESEARCH_ROOT>\workstream-f\assets\MV00_03-asf-audio-10s.wav"
if os.path.exists(WAV):
    w = wave.open(WAV)
    n, sr, ch = w.getnframes(), w.getframerate(), w.getnchannels()
    data = np.frombuffer(w.readframes(n), dtype=np.int16).astype(np.float32) / 32768
    print("existing 10s WAV:", sr, "Hz", ch, "ch", round(n / sr, 2), "s; peak", float(np.abs(data).max()), "rms", float(np.sqrt((data ** 2).mean())))
else:
    print("existing WAV missing")
c = av.open(os.path.join(INSTALL, "41def5c7.bin"))
print("container duration", round(float(c.duration) / 1e6, 3) if c.duration else None)
for s in c.streams:
    print("stream", s.type, s.codec_context.name, "duration", round(float(s.duration * s.time_base), 3) if s.duration else None)
frames = [f for f in c.decode(audio=0)]
print("decoded audio frames:", len(frames), "sample_rate", frames[0].sample_rate, "samples/frame", frames[0].samples, "format", frames[0].format.name, "layout", frames[0].layout.name)
arr = np.concatenate([f.to_ndarray().astype(np.float32).reshape(-1) for f in frames])
print("decoded samples", len(arr), "seconds", round(len(arr) / 48000, 3), "peak", float(np.abs(arr).max()))
# Try a planar-aware read of one frame.
print("frame 0 shape", frames[0].to_ndarray().shape, "max", float(np.abs(frames[0].to_ndarray()).max()))
c.close()
