// build-catalogue.mjs - assemble the Story UI element catalogue from verified research records.
// One entry per resource copy. Visual identity and narrative usage are separate fields.
import fs from 'node:fs';
import path from 'node:path';
const SRC = '<RESEARCH_ROOT>/workstream-chapter-sprites';
const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'export-manifest.json'), 'utf8'));
const labels = JSON.parse(fs.readFileSync(path.join(SRC, 'labels.json'), 'utf8'));
const labelByName = labels.names || labels;

const entries = [];
const byName = new Map();
for (const r of manifest.records) {
  const base = r.name;
  const entry = {
    element: base,
    family: 'chapter-title',
    resource: { g1t: r.g1t, texinfo: r.texinfo, textureIndex: r.texture?.index ?? 0 },
    uv: r.uv ? { u0: r.uv.u0, v0: r.uv.v0, u1: r.uv.u1, v1: r.uv.v1 } : null,
    crop: r.crop || null,
    atlas: r.texture ? { width: r.texture.width, height: r.texture.height, format: r.texture.format } : null,
    languageVariants: (() => { const l = labelByName[base]; return l ? Object.keys(l).filter(k => ['ja','en','ko','zh-Hans','zh-Hant'].includes(k)) : []; })(),
    visualIdentity: { confirmed: false, depicts: null, confidence: 'Unknown', evidence: null },
    narrativeUsage: { confirmed: false, context: null, confidence: 'Unknown', evidence: null },
    notes: []
  };
  if (r.status === 'exported') { entry.visualIdentity = { confirmed: true, depicts: 'chapter card art', confidence: 'Verified', evidence: 'workstream-chapter-sprites FINDINGS: text read by eye on exported crops' }; }
  else if (r.status === 'bc7-needs-gpu') { entry.notes.push('BC7 atlas - not decoded in the original export'); }
  entries.push(entry);
  if (!byName.has(base)) byName.set(base, []);
  byName.get(base).push(entry);
}

// Per-name label table (multilingual text read from the cards).
for (const [name, list] of byName) {
  const l = labelByName[name];
  for (const e of list) {
    if (!l) continue;
    e.languageVariants = Object.keys(l).filter(k => ['ja','en','ko','zh-Hans','zh-Hant'].includes(k));
    e.visualIdentity.labelText = Object.fromEntries(Object.entries(l).filter(([k]) => ['ja','en','ko','zh-Hans','zh-Hant'].includes(k)));
  }
}

// Corrected individual verifications (2026-12-22).
for (const [name, checks] of Object.entries({
  'stl_chapter_06_02_num': [
    { atlasSuffix: '54a94020.g1t', visual: { confirmed: true, depicts: 'sliver of an Iori portrait page - NOT chapter art at this UV', confidence: 'Verified', evidence: 'WebGL BC7 decode + UV crop, workstream-production-art/chapter06-02-bc7-numcrop.png' }, note: 'Layout-name reuse: the page holds an unrelated portrait.' },
    { atlasSuffix: '0daa5486.g1t', visual: { confirmed: true, depicts: 'chapter card art', confidence: 'Verified', evidence: 'exported crop viewed (Final Chapter / [game text])' } }
  ],
  'stl_chapter_06_01_num': [
    { atlasSuffix: null, visual: { confirmed: true, depicts: 'chapter card art', confidence: 'Verified', evidence: 'exported crop viewed (Final Chapter / [game text])' } }
  ]
})) {
  for (const e of byName.get(name) || []) {
    const check = checks.find(c => !c.atlasSuffix || (e.resource.g1t || '').endsWith(c.atlasSuffix));
    if (!check) continue;
    e.visualIdentity = check.visual;
    if (check.note) e.notes.push(check.note);
  }
}

// Hand-curated non-chapter entries from verified records.
const curated = [
  {
    element: 'dialogue box base (win_base_log / parts_ev_speech_base)',
    family: 'dialogue-ui',
    resource: { g1t: 'b6e28c40\\0x6df2ba2a\\0000001f9b70_23d00aa2.g1t', texinfo: '0f63f8d7 (index 18/23)', textureIndex: 23 },
    uv: null, crop: null, atlas: { width: 2048, height: 2048, format: 'BC3' },
    languageVariants: [], visualIdentity: { confirmed: false, depicts: 'dialogue box', confidence: 'Strongly supported', evidence: 'texinfo-ui-texture-link-2026-12-22: name/UV/KSCL size chain (620x56, 52x68, 60x48, 328)' },
    narrativeUsage: { confirmed: true, context: 'dialogue box shown during conversation', confidence: 'Strongly supported', evidence: 'KSCL layout node sizes reproduced' }, notes: ['UV rect not reproduced in this catalogue entry - the report has it']
  },
  {
    element: 'Iori portrait (2048x2048 page)',
    family: 'character-portrait',
    resource: { g1t: 'b6e28c40\\0xcd9cb3f6\\0000035324d0_54a94020.g1t', texinfo: '000003532430_46662ca5', textureIndex: 0 },
    uv: null, crop: null, atlas: { width: 2048, height: 2048, format: 'BC7' }, languageVariants: [],
    visualIdentity: { confirmed: true, depicts: 'Iori portrait, head and shoulders', confidence: 'Verified', evidence: 'decoded and viewed 2026-12-22 (workstream-production-art/chapter06-02-bc7-page.png)' },
    narrativeUsage: { confirmed: false, context: null, confidence: 'Unknown', evidence: 'no record ties it to a scene or line' }, notes: ['Named stl_chapter_06_02_num by texinfo - layout-name reuse.']
  },
  {
    element: 'Saber speech busts (character 021)',
    family: 'character-portrait',
    resource: { g1t: 'various (116 textures)', texinfo: 'stl_eve_speech_* / stl_cutin_face_*', textureIndex: null },
    uv: null, crop: null, atlas: null, languageVariants: [],
    visualIdentity: { confirmed: true, depicts: 'Saber speech busts with eye/mouth layers', confidence: 'Verified', evidence: 'memory record fsr-2d-ui-art (Asset Viewer team)' },
    narrativeUsage: { confirmed: true, context: 'shown during dialogue', confidence: 'Strongly supported', evidence: 'speech bust naming' }, notes: []
  },
  {
    element: 'name plates (stl_chara_name_*)',
    family: 'nameplate',
    resource: { g1t: 'various', texinfo: 'stl_chara_name_* / text_chara_name_*', textureIndex: null },
    uv: null, crop: null, atlas: null, languageVariants: [],
    visualIdentity: { confirmed: true, depicts: 'character name plates', confidence: 'Verified', evidence: 'viewed crops: Yagyu Munenori, Rogue Saber (black-tiles-comparison.png)' },
    narrativeUsage: { confirmed: true, context: 'speaker name plate', confidence: 'Strongly supported', evidence: 'UI naming' }, notes: []
  }
];

fs.writeFileSync('story-ui-elements.jsonl', [...entries, ...curated].map(e => JSON.stringify(e)).join('\n') + '\n');
const summary = { chapterEntries: entries.length, chapterNames: byName.size, curated: curated.length, bc7Undecoded: entries.filter(e => e.notes.some(n => n.includes('BC7'))).length, notChapterArt: entries.filter(e => e.visualIdentity.depicts && e.visualIdentity.depicts.includes('NOT chapter art')).length };
fs.writeFileSync('catalogue-summary.json', JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
