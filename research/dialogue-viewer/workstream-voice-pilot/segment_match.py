# Segment-level re-matching for the long unmatched streams.
import json, re, unicodedata, difflib
rows = json.load(open('pilot-results.json', encoding='utf-8'))
corpus = [json.loads(l) for l in open('corpus-ja.jsonl', encoding='utf-8')]
def norm(t):
    t = re.sub(r'<[^>]*>', '', t or ''); t = re.sub(r'\^[0-9]+', '', t)
    t = unicodedata.normalize('NFKC', t).lower()
    return re.sub(r'[\s[game text]!?.,;:[game text]()…‥[game text]\-~[game text]]', '', t)
corpus_norm = [(norm(c['ja']), c) for c in corpus]
long_ones = [r for r in rows if r['kind'] == 'speech' and r['seconds'] > 10]
out = []
for r in long_ones:
    segs = []
    for s in r['segments']:
        n = norm(s['text'])
        if not n: continue
        best, bestr = None, 0.0
        for cn, c in corpus_norm:
            if not cn: continue
            rr = difflib.SequenceMatcher(None, n, cn).ratio()
            if rr > bestr: bestr, best = rr, c
        segs.append({'text': s['text'][:36], 'ratio': round(bestr, 2), 'best': best['event'] if best else None})
    matched = len([s for s in segs if s['ratio'] >= 0.8])
    out.append({'bank': r['bank'], 'index': r['index'], 'sec': r['seconds'], 'segments': len(segs), 'matchedSegments': matched, 'details': segs[:8]})
print(json.dumps(out, ensure_ascii=False, indent=1))
