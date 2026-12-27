import json, os, re
root = r"<TEMP_WORKSPACE>\eigetsu-research-consolidation\research\dialogue-viewer"
pat = re.compile("[\u3040-\u30ff\u4e00-\u9fff]")
rows = []
for dp, dn, fn in os.walk(root):
    for name in fn:
        p = os.path.join(dp, name)
        try: text = open(p, encoding="utf8").read()
        except Exception: continue
        hits = pat.findall(text)
        if hits:
            runs = re.findall("[\u3040-\u30ff\u4e00-\u9fff]{2,}", text)
            rows.append((os.path.relpath(p, root), len(hits), runs[:3]))
rows.sort(key=lambda r: -r[1])
for rel, n, runs in rows[:20]:
    print(rel, n, json.dumps(runs, ensure_ascii=True)[:160])
print("files with Japanese:", len(rows))
