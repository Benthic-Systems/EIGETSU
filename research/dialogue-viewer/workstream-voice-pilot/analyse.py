# Analyse the pilot: ratio distribution and unmatched candidates.
import json
from collections import Counter
rows = json.load(open('pilot-results.json', encoding='utf-8'))
speech = [r for r in rows if r['kind'] == 'speech']
buckets = Counter()
for r in speech:
    ratio = r['match']['ratio'] if r['match'] else 0
    buckets['exact' if ratio >= 0.999 else 'high 0.8-1' if ratio >= 0.8 else 'mid 0.5-0.8' if ratio >= 0.5 else 'low <0.5'] += 1
unmatched = [r for r in speech if not (r['match'] and r['match']['ratio'] >= 0.8)]
interesting = sorted(unmatched, key=lambda r: -(r['match']['ratio'] if r['match'] else 0))[:10]
print(json.dumps({
  'ratioBuckets': dict(buckets),
  'meanLogprob': round(sum(r['logprob'] for r in speech if r['logprob'] is not None) / max(1, len([r for r in speech if r['logprob'] is not None])), 3),
  'topUnmatched': [{'bank': r['bank'], 'index': r['index'], 'sec': r['seconds'], 'text': r['text'][:50], 'ratio': r['match']['ratio'] if r['match'] else None, 'best': r['match']['event'] if r['match'] else None, 'logprob': r['logprob']} for r in interesting],
  'lowConfidenceSpeech': len([r for r in speech if r['logprob'] is not None and r['logprob'] < -1.0]),
  'musicSfxSample': [{'bank': r['bank'], 'index': r['index'], 'sec': r['seconds'], 'text': r['text'][:30]} for r in rows if r['kind'] == 'music/sfx'][:5],
}, ensure_ascii=False, indent=1))
