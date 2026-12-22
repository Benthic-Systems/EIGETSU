# Workstream ADV - reproduction commands

Run with Node 24 from `<RESEARCH_ROOT>\workstream-adv`:

```powershell
cd <RESEARCH_ROOT>\workstream-adv
node A01-adv-structure.cjs        # ADV list vs rows, majors, runs            -> A01-adv-structure.json
node A01b-adv-rows.cjs            # per-row dump (ID, words, lengths)
node A02-adv-checks.cjs           # w2.hi == major, text reuse, w4 anomalies
node A03-cross-resource.cjs      # ADV hashes in 0xc955745d.file
node A03b-record-shape.cjs       # record shape of that file (SCV-only)
node A04-text-objects.cjs       # peek at Workstream D text objects
node A04b-text-object-join.cjs  # ADV <-> text-object join test (0 matches)
node A05-content-clues.cjs      # per-major samples/pronouns/names          -> A05-content-clues.json
node A06-sound-links.cjs        # peek at D sound-links.json
node A06b-sound-group.cjs       # (fails on shape - kept for history)
node A06c-sound-shape.cjs       # per-group sound link counts
node A07-summary.cjs           # consolidated per-major measurements      -> A07-measurements.json
node A08-adv001-006-lines.cjs  # short lines of ADV001 / ADV006
node A09-verdicts.cjs          # verdicts + structure                     -> A09-verdicts.json
```

`lib.cjs` is the shared read-only loader. Workstream D outputs are read read-only from `..\workstream-d\`.
