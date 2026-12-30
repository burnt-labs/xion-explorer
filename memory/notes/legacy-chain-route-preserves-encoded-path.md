---
title: Legacy chain redirects preserve the encoded URL path
type: module
scope: "src/router/**"
confidence: 0.99
sources: [40]
updated: 2026-12-30
---
`legacyXionRoute` in `src/router/legacy-links.ts` maps the complete `/xion` path segment to `/verona`, preserving the remaining URL.
It rewrites `to.path`, not decoded route params, and forwards `to.query` and `to.hash` explicitly.
This preserves encoded segments such as `ibc%2FDEAD` as one path segment even though the destination's `denom` parameter decodes to `ibc/DEAD`.
The segment boundary in the replacement keeps `/xionfoo` unchanged; the route also handles bare `/xion`.
`src/router/index.ts` installs this redirect alongside generated chain-parameter routes; its global guard selects the blockchain from the destination's `chain` parameter.
When changing routing, preserve this URL-level compatibility contract rather than rebuilding the suffix from decoded params.
`tests/legacy-links.test.mjs` covers destination params, query/hash retention, encoded slashes, and similarly prefixed chain names.
