# Hash every file of the four archival layers into one manifest (read-only on the sources).
import hashlib, json, os, time
LAYERS = [
    ("original-data", r"<GAME_INSTALL>\b6e28c40"),
    ("original-movies", r"<GAME_INSTALL>\ebc8c781"),
    ("extracted", r"<EXTRACTION_ROOT>"),
    ("research", r"<DIALOGUE_VIEWER>\local-data"),
]
SKIP_DIRS = {"workstream-repo-consolidation"}  # this tooling folder is not evidence
OUT = r"<RESEARCH_ROOT>\workstream-repo-consolidation\manifests\archive-files-2026-12-22.jsonl"
os.makedirs(os.path.dirname(OUT), exist_ok=True)
count = 0
started = time.time()
with open(OUT, "w", encoding="utf8") as fh:
    for layer, root in LAYERS:
        for dp, dn, fn in os.walk(root):
            dn[:] = [d for d in dn if d not in SKIP_DIRS]
            for name in fn:
                p = os.path.join(dp, name)
                rel = os.path.relpath(p, root).replace(os.sep, "/")
                rec = {"layer": layer, "path": rel, "root": root}
                try:
                    rec["size"] = os.path.getsize(p)
                    h = hashlib.sha256()
                    with open(p, "rb") as f:
                        for block in iter(lambda: f.read(1 << 20), b""):
                            h.update(block)
                    rec["sha256"] = h.hexdigest()
                except Exception as e:
                    rec["error"] = str(e)[:120]
                fh.write(json.dumps(rec) + "\n")
                fh.flush()
                count += 1
                if count % 5000 == 0:
                    print(count, round((time.time() - started) / 60, 1), "min", flush=True)
print("done", count, round((time.time() - started) / 60, 1), "min")
