// 30_summarize_workstreams.mjs - structured summaries of each workstream from its own findings docs.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = "<TEMP_WORKSPACE>\\eigetsu-research-consolidation\\research\\dialogue-viewer";
const OUT = "<RESEARCH_ROOT>\\workstream-repo-consolidation"\index-summaries.json;
const dirs = fs.readdirSync(ROOT).filter(d => fs.statSync(path.join(ROOT, d)).isDirectory()).sort();
const schema = {
  type: 'object',
  properties: {
    focus: { type: 'string' },
    findings: { type: 'array', items: { type: 'string' } },
    evidence: { type: 'string' },
    negatives: { type: 'array', items: { type: 'string' } },
    unresolved: { type: 'array', items: { type: 'string' } },
    status: { type: 'string' },
  },
  required: ['focus', 'findings', 'evidence', 'negatives', 'unresolved', 'status'],
};
const results = {};
const queue = [...dirs];
async function work(dir) {
  const files = fs.readdirSync(path.join(ROOT, dir)).filter(f => /\.(md|txt)$/i.test(f));
  const order = f => /FINDINGS|findings/i.test(f) ? 0 : /ERRATA/i.test(f) ? 1 : /README/i.test(f) ? 2 : 3;
  let text = files.sort((a, b) => order(a) - order(b)).map(f => '### ' + f + '\n' + fs.readFileSync(path.join(ROOT, dir, f), 'utf8')).join('\n\n');
  if (!text.trim()) { results[dir] = { skipped: 'no findings documents' }; return; }
  text = text.slice(0, 14000);
  const prompt = 'Summarize this research workstream record for a master research index.\n' +
    'Rules: use only what the text states; keep evidence labels exactly as written (Verified / Strongly supported / Hypothesis / Unknown); ' +
    'do not invent; negatives means closed routes, disproven ideas and unsuccessful searches; unresolved means open questions. ' +
    'Be terse (max 8 findings, 6 negatives, 6 unresolved).\n\nWORKSTREAM: ' + dir + '\n\n' + text;
  try {
    results[dir] = await llm(prompt, { schema, retries: 1 });
  } catch (e) {
    results[dir] = { error: String(e).slice(0, 200) };
  }
}
async function worker() { while (queue.length) await work(queue.shift()); }
await Promise.all([worker(), worker(), worker()]);
fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
console.log('summarized', Object.keys(results).length, 'workstreams');
