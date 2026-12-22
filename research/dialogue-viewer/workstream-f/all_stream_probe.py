import csv
rows = []
with open("stream-ids.csv", encoding="utf8") as fh:
    for r in csv.DictReader(fh):
        try: rows.append(r)
        except: pass
print("streams", len(rows))
cand = []
for r in rows:
    try: s = float(r["seconds"]) if r["seconds"] else None
    except: s = None
    if s is not None and abs(s - 117.12) <= 0.6:
        cand.append((round(s, 3), r["family"], r["idString"], r["bank"], r["index"]))
cand.sort()
for c in cand[:20]: print(c)
print("within 0.6 s:", len(cand))
