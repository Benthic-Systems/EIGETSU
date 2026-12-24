# Duplicate detection: full SHA-256 of every movie file, grouped.
import hashlib, json, os
INSTALL = r"<GAME_INSTALL>\ebc8c781"
rows = []
for name in sorted(os.listdir(INSTALL)):
    if not name.endswith(".bin"): continue
    p = os.path.join(INSTALL, name)
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    rows.append({"file": name, "size": os.path.getsize(p), "sha256": h.hexdigest()})
json.dump(rows, open("movie-hashes.json", "w"), indent=1)
groups = {}
for r in rows: groups.setdefault(r["sha256"], []).append(r["file"])
dups = {h: g for h, g in groups.items() if len(g) > 1}
print("files", len(rows), "duplicate groups", len(dups), "files in groups", sum(len(g) for g in dups.values()))
for h, g in dups.items(): print("  ", g)
