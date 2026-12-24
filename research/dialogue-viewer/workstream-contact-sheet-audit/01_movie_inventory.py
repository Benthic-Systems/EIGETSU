# Full movie inventory by verified header decode (no frame sampling yet).
import av, json, os
from collections import Counter
INSTALL = r"<GAME_INSTALL>\ebc8c781"
OUT = os.path.dirname(os.path.abspath(__file__))
rows = []
for name in sorted(os.listdir(INSTALL)):
    if not name.endswith(".bin"): continue
    try:
        c = av.open(os.path.join(INSTALL, name))
        s = c.streams.video[0]
        dur = float(s.duration * s.time_base) if s.duration else (float(c.duration) / 1e6 if c.duration else 0.0)
        rows.append({"file": name, "w": s.codec_context.width, "h": s.codec_context.height,
                     "duration": round(dur, 3), "codec": s.codec_context.name,
                     "audio": len(c.streams.audio) > 0})
        c.close()
    except Exception as e:
        rows.append({"file": name, "error": str(e)[:100]})
json.dump(rows, open(os.path.join(OUT, "movie-inventory.json"), "w"), indent=1)
ok = [r for r in rows if "error" not in r]
print("files", len(rows), "ok", len(ok))
print(Counter((r["w"], r["h"]) for r in ok).most_common(10))
print("total duration hours", round(sum(r["duration"] for r in ok) / 3600, 2))
print("with audio", [r["file"] for r in ok if r["audio"]])
print("errors", [r["file"] for r in rows if "error" in r][:10])
