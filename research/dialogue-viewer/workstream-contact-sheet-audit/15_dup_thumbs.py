# Exact duplicate 24x24 thumbnails across different G1T files (candidate duplicate textures).
import base64, collections, json, os
groups = collections.defaultdict(list)
for fn in ["texture-features.jsonl", "texture-features-extra.jsonl", "texture-features-bc7.jsonl"]:
    if not os.path.exists(fn): continue
    for line in open(fn, encoding="utf8"):
        r = json.loads(line)
        if r.get("thumb"): groups[r["thumb"]].append((r["file"], r.get("texture", 0), r["w"], r["h"], r["format"]))
dups = [g for g in groups.values() if len({x[0] for x in g}) > 1]
print("thumb groups", len(groups), "duplicate groups", len(dups), "records in dups", sum(len(g) for g in dups))
dups.sort(key=lambda g: -len(g))
for g in dups[:15]: print(len(g), g[:3])
json.dump(dups, open(r"<RESEARCH_ROOT>\\workstream-contact-sheet-audit\\texture-duplicate-thumbs.json", "w"), indent=1)
