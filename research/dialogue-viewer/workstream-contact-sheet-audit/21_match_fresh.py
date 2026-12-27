# For each fresh thumb, find the best-matching stored thumb across ALL rows (uint8 data).
import base64, json
import numpy as np
fresh = json.load(open("fresh-thumbs.json"))
stored = []
for fn in ["texture-features.jsonl", "texture-features-extra.jsonl", "texture-features-bc7.jsonl"]:
    for line in open(r"<RESEARCH_ROOT>\\workstream-production-art\\" + fn, encoding="utf8"):
        r = json.loads(line)
        if r.get("thumb"): stored.append((r["file"], r.get("texture", 0), np.frombuffer(base64.b64decode(r["thumb"]), dtype=np.uint8).astype(np.int16)))
for f in fresh:
    a = np.frombuffer(base64.b64decode(f["fresh"]), dtype=np.uint8).astype(np.int16)
    scored = sorted(((float(np.abs(a - s[2]).mean()), s[0], s[1]) for s in stored))
    own = next((float(np.abs(a - s[2]).mean()) for s in stored if s[0] == f["file"] and s[1] == f["texture"]), None)
    print(f["file"].split("\\")[-1], f["format"], "own", None if own is None else round(own, 1), "| best:", [(round(d, 1), n.split("\\")[-1], t) for d, n, t in scored[:2]])
