# Final pilot checks: low-ratio items and a corpus search for the long unmatched line.
import json, re, unicodedata
rows = json.load(open('pilot-results.json', encoding='utf-8'))
corpus = [json.loads(l) for l in open('corpus-ja.jsonl', encoding='utf-8')]
def norm(t):
    t = re.sub(r'<[^>]*>', '', t or ''); t = re.sub(r'\^[0-9]+', '', t)
    t = unicodedata.normalize('NFKC', t).lower()
    return re.sub(r'[\s[game text]!?.,;:[game text]()…‥[game text]\-~[game text]]', '', t)
needle = norm('[game text]')
hits = [(c['id'], c['event'], c['ja'][:40]) for c in corpus if needle and needle in norm(c['ja'])]
low = [{'bank': r['bank'], 'index': r['index'], 'sec': r['seconds'], 'text': r['text'][:40], 'ratio': r['match']['ratio'] if r['match'] else None, 'logprob': r['logprob']} for r in rows if r['kind'] == 'speech' and (not r['match'] or r['match']['ratio'] < 0.5)]
print(json.dumps({'thankYouHits': hits, 'lowRatio': low}, ensure_ascii=False, indent=1))
