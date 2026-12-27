import json, os
ROOT = r"<RESEARCH_ROOT>"
detail = json.load(open(os.path.join(ROOT, "workstream-f", "bgm-detail.json")))
rows = detail.get("bgmRows", detail if isinstance(detail, list) else [])
cand = [r for r in rows if r.get("name") in ("bgm025", "bgm026")]
print("candidate rows:", [(r["name"], r.get("id"), r.get("bank"), r.get("stream")) for r in cand])
needles = ["bgm025", "bgm026", "0x272c6efb", "272c6efb"]
for r in cand:
    if r.get("id"): needles.append(r["id"])
exts = (".json", ".jsonl", ".csv", ".txt", ".md", ".cjs", ".mjs", ".js", ".py")
hits = []
scanned = 0
for dp, dn, fn in os.walk(ROOT):
    for name in fn:
        if not name.lower().endswith(exts): continue
        p = os.path.join(dp, name)
        try: text = open(p, encoding="utf8", errors="replace").read()
        except Exception: continue
        scanned += 1
        low = text.lower()
        for n in needles:
            if n.lower() in low:
                # count and find context
                c = low.count(n.lower())
                i = low.find(n.lower())
                hits.append((os.path.relpath(p, ROOT), n, c, text[max(0, i - 50):i + 90].replace("\n", " ")[:140]))
print("files scanned:", scanned)
for h in hits[:25]: print(h)
print("total hits:", len(hits))
