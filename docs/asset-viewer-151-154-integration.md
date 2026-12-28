# Asset Viewer 151–154 integration notes

The candidate starts at `d29350e7802b76263df6f81cfe1e25d2fa5e19ba`.
It combines the saved-list and catalog changes. The viewer module registry
includes `file-types.js`, so the standard build copies it to the standalone
and website viewers and includes it in the source archive.

## Dependency on #158

PR #158, at `f9f5ef846a010f7505c2a74b58631de9fc3eda48`, owns the shared
saved-list read guard. This candidate deliberately omits the source patch's
separate Favorites and Recent request counters. Concurrent successful reads
can still complete out of order until the shared guard is integrated.

When integrating #158, resolve the overlap in `listFavorites` and
`listRecent` by keeping the rendering, filtering, focus handling and error
messages from this candidate. Use #158's single guard for both lists. Check
the request and active tab before **both** rendering and handling rejection.
An older rejection must never clear a newer result, reset its count or show
an error. A current rejection must still display the appropriate storage
error. Preserve focus only if the relevant control still owns focus at the
time of the rebuild.

Extend the synthetic browser test with an older successful read resolved
after a newer result when the shared guard is integrated. The existing test
also covers an older rejection after a newer result for each list. No code
from #158 is included or executed in this candidate.
