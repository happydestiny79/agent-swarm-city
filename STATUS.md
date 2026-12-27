# Status — Agent-Swarm City (Ybor)

Last updated: 2026-12-27
Live: https://happydestiny79.github.io/agent-swarm-city/
Repo: `happydestiny79/agent-swarm-city` (public, Pages via `.github/workflows/pages.yml` on push to `main`; the workflow runs `npm run verify`)

## Verified on the deployed page (2026-12-27, real Chromium, 1280×800)
- **The headless "loading one OSM tile…" stall does not reproduce in a real browser.** The boot overlay reaches `opacity: 0` and detaches; the scene renders with live telemetry (`riding lap`, speed 32, progress 0.1%, route 5182 m, `ray down 1.57 m`, `ray fwd clear`). "loading one OSM tile…" is a static string in `index.html`, and there is no runtime OSM fetch — `scripts/osm_to_tile.py` bakes the tile at build time. The headless symptom was the overlay not clearing in that environment, not a tile failure.
- `npm run verify` → 23/23 locally, including the relation fixture.
- Measured scene: 1,444 buildings (65 guessed heights, 4.5–20.8 m, 250,332 vertices), 1,368 street segments / 53.3 km / 5,472 vertices, 6,595 instanced trees, 13 docks, 116 landuse polygons, 49 amenities, 5,182 m ride clean.
- Only console error was `GET /favicon.ico 404`; fixed here with an inline SVG data-URI icon.

## Current slice: multipolygons/relations — PR #5
- Extractor assembles multipolygon relations into outer rings with inner holes; water, landuse and pier relation features are emitted, and broken/unsupported relations are logged in `meta.skippedRelations` instead of dropped silently.
- This bbox has 0 multipolygon relations (route/restriction only); the fixture covers 3 relation features (water island hole, park hole, pier) plus 1 skipped broken relation.
- Scene/geo honor holes for water, landuse, buoys, amenities, trees and docks; a browser smoke with 1 water + 1 landuse hole reported `waterHoles: 1, landuseHoles: 1` with no console errors.
- `npm run verify` → 23/23 checks, including the relation fixture.
- **State: verified and merge-ready, waiting on the owner.** PR #5 — https://github.com/happydestiny79/agent-swarm-city/pull/5 (no PR checks: `pages.yml` only runs on push to `main`).

## In review
- This PR: STATUS baton + the favicon 404. No gameplay or pipeline change.

## Known issues
- Visual polish is outstanding and scoped in issue #6 — https://github.com/happydestiny79/agent-swarm-city/issues/6 (untextured building faces, canopy-less trees, flat ground, flat sky, low chase camera, oversized help panel).
- `pages.yml` has no `pull_request` trigger, so PRs get no CI; `npm run verify` only runs on push to `main`. Adding a PR trigger would catch a broken tile before merge.

## Handoff
- One owner at a time. This repo is in the 0-to-1 lane (gameplay, tile pipeline, `verify` contract, CI). Issue #6 is written as the baton for the visual-polish lane; once the owner says the repo moves to Grok Bot, edits here pause until it comes back.

## Single next step
- Owner: merge PR #5 (verified, 23/23) or send it back with notes. Then hand issue #6 to the polish lane.
