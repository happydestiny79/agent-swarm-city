# Status — Agent-Swarm City (Ybor)

## Current slice: multipolygons/relations

- Extractor assembles multipolygon relations into outer rings with inner holes; water, landuse and pier relation features are emitted, and broken/unsupported relations are logged in `meta.skippedRelations` instead of dropped silently.
- This bbox has 0 multipolygon relations (route/restriction only); the fixture covers 3 relation features (water island hole, park hole, pier) plus 1 skipped broken relation.
- Scene/geo honor holes for water, landuse, buoys, amenities, trees and docks; a browser smoke with 1 water + 1 landuse hole reported `waterHoles: 1, landuseHoles: 1` with no console errors.
- `npm run verify` → 23/23 checks, including the relation fixture.
- PR: #5 — https://github.com/happydestiny79/agent-swarm-city/pull/5


