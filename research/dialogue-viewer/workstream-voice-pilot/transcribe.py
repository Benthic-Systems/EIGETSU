# Pilot ASR: faster-whisper (Japanese) on the 100 extracted streams, matched to the corpus.
import json, time, re, unicodedata, difflib
import av
import numpy as np
from faster_whisper import WhisperModel

items = json.load(open('pilot-list.json', encoding='utf-8'))
corpus = [json.loads(l) for l in open('corpus-ja.jsonl', encoding='utf-8')]

def norm(t):
    t = re.sub(r'<[^>]*>', '', t or '')
    t = re.sub(r'\^[0-9]+', '', t)
    t = unicodedata.normalize('NFKC', t).lower()
    return re.sub(r'[\s[game text]!?.,;:[game text]()…‥[game text]\-~[game text]]', '', t)
corpus_norm = [(norm(c['ja']), c) for c in corpus]

model = WhisperModel('small', device='cpu', compute_type='int8')
results = []
t0 = time.time()
for it in items:
    path = it['name']
    c = av.open(path); a = c.streams.audio[0]
    pcm = np.concatenate([f.to_ndarray().reshape(-1) for f in c.decode(audio=0)]).astype(np.float32)
    sr = a.codec_context.sample_rate; c.close()
    if len(pcm) and pcm.max() > 1.5: pcm /= 32768.0
    rms = float(np.sqrt(np.mean(pcm ** 2))) if len(pcm) else 0.0
    dur = len(pcm) / sr if sr else 0.0
    # faster-whisper wants 16 kHz; resample here because its file loader
    # uses a PyAV keyword this PyAV version lacks.
    if sr != 16000 and len(pcm):
        n16 = int(len(pcm) * 16000 / sr)
        pcm16 = np.interp(np.linspace(0, len(pcm) - 1, n16), np.arange(len(pcm)), pcm).astype(np.float32)
    else:
        pcm16 = pcm
    segments, info = model.transcribe(pcm16, language='ja', vad_filter=True, beam_size=5)
    segs = [{'start': round(s.start, 2), 'end': round(s.end, 2), 'text': s.text.strip(), 'noSpeech': round(s.no_speech_prob, 3), 'logprob': round(s.avg_logprob, 3)} for s in segments]
    text = ''.join(s['text'] for s in segs).strip()
    no_speech = max([s['noSpeech'] for s in segs], default=1.0)
    logprob = float(np.mean([s['logprob'] for s in segs])) if segs else None
    kind = 'silence' if rms < 0.002 else ('music/sfx' if not text and no_speech > 0.5 else ('speech' if text else 'unintelligible'))
    match = None
    if text:
        n = norm(text)
        exact = [c2 for cn, c2 in corpus_norm if n and cn == n]
        best, bestr = None, 0.0
        if exact:
            best, bestr = exact[0], 1.0
        else:
            for cn, c2 in corpus_norm:
                if not cn: continue
                r = difflib.SequenceMatcher(None, n, cn).ratio()
                if r > bestr: bestr, best = r, c2
        match = {'ratio': round(bestr, 3), 'id': best['id'] if best else None, 'event': best['event'] if best else None, 'ja': best['ja'][:40] if best else None, 'exact': bestr >= 0.999}
    base = {k: it[k] for k in ('bank', 'index', 'seconds', 'channels', 'eventId', 'idString')}
    results.append({**base, 'rms': round(rms, 4), 'pcmSeconds': round(dur, 2), 'kind': kind, 'text': text, 'segments': segs, 'noSpeech': round(no_speech, 3), 'logprob': None if logprob is None else round(logprob, 3), 'match': match})
elapsed = time.time() - t0
json.dump(results, open('pilot-results.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
kinds = {}
for r in results: kinds[r['kind']] = kinds.get(r['kind'], 0) + 1
speech = [r for r in results if r['kind'] == 'speech']
matched = [r for r in speech if r['match'] and r['match']['ratio'] >= 0.8]
unmatched = [r for r in speech if not (r['match'] and r['match']['ratio'] >= 0.8)]
summary = {'kinds': kinds, 'speech': len(speech), 'matched': len(matched), 'unmatched': len(unmatched),
           'elapsedSeconds': round(elapsed, 1), 'perStreamSeconds': round(elapsed / len(items), 2),
           'estimatedFullHours': round(elapsed / len(items) * 3252 / 3600, 2)}
json.dump(summary, open('pilot-summary.json', 'w'), indent=1)
print(json.dumps(summary))
