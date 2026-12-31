# Status — Agent-Swarm City (Ybor)

Last updated: 2026-12-28
Live: https://happydestiny79.github.io/agent-swarm-city/
Repo: `happydestiny79/agent-swarm-city` (public, Pages via `.github/workflows/pages.yml` on push to `main`; that workflow runs `npm run verify`)

## Ready gate — the five fields

- **Live URL**: https://happydestiny79.github.io/agent-swarm-city/ — HTTP 200, served from `main` at `6f46e23`.
- **What's playable**: one real OSM tile of Ybor City, ridden as a robot electric scooter — orbit and ride, pause, day/dusk/night lighting, snap + share, and a HUD whose help paragraph collapses behind a `?` on phones. The 5,021.8 m route runs start to finish.
- **Test results**: `npm run verify` → **26/26**, run on every push to `main` by `pages.yml` and on every PR by `pr-checks.yml` (added 2026-12-28). `Playtest shots` (`shots.yml`) shoots the deployed page at 1440×900, 390×844@2x and `?qa=close`; its first run failed because the `playwright` module was never installed — fixed in the same PR that updates this file.
- **Known bugs**: ~710 m of the route retraces edges (max 11 consecutive); the visual pass of issue #6 is still open; `?qa=bare` does not populate `window.__qa`, so QA metrics are missing for that view.
- **Next step**: confirm `Playtest shots` is green on `main`, then open the single `ready-for-playtest` issue (label already exists on this repo).

The detailed sections below are the history behind those five lines.

## Verified on the deployed page (2026-12-27, real Chromium, 1280×800)
- **The headless "loading one OSM tile…" stall does not reproduce in a real browser.** The boot overlay reaches `opacity: 0` and detaches; the scene renders with live telemetry (`riding lap`, speed 32, progress 0.1%, route 5021.8 m, `ray down 1.57 m`, `ray fwd clear`). "loading one OSM tile…" is a static string in `index.html`, and there is no runtime OSM fetch — `scripts/osm_to_tile.py` bakes the tile at build time. The headless symptom was the overlay not clearing in that environment, not a tile failure.
- Measured scene: 1,444 buildings (65 guessed heights, 4.5–20.8 m, 250,332 vertices), 1,368 street segments / 53.3 km / 5,472 vertices, 6,595 instanced trees, 13 docks, 116 landuse polygons, 49 amenities, 5,021.8 m ride clean (126 points, 709.5 m backtrack, max 11 consecutive).
- `npm run verify` → 26/26 locally, including the relation fixture, route backtrack guard, help toggle and tree3 canopy guard.
- Only console error was `GET /favicon.ico 404`; fixed here with an inline SVG data-URI icon.

## Current slice: Tree3 canopy (PR #10)
- Added three icosahedron canopy lobes to `makeBareGeometry` (tree3); the bare trunk now has a small winter canopy with green vertex colors.
- Verify builds the tree3 geometry and asserts 412 canopy vertices above 4.8m; 26/26.
- Browser: normal desktop smoke (1280×800, canvas 640×400, riding, pause/resume, zero console errors); `?qa=bare` captures at 1280×800 and 390×844 (canvas 780×1688, zero errors); before/after desktop diff 27.19% changed, green pixels 30 → 33,562. `?qa=bare` does not populate `window.__qa` (QA metrics gap), but the close-up renders.
- State: **merged 2026-12-28** as `6a6ad9a` — PR #10, https://github.com/happydestiny79/agent-swarm-city/pull/10

## Previous: HUD (PR #9)
- On screens ≤760 px the HUD help paragraph is collapsed behind a `?` toggle; desktop keeps it visible. Telemetry/controls unchanged. Captured at 1280×800 and 390×844, zero console errors.
- `npm run verify` → 25/25 at that time, including the static help-toggle check. PR #9 — https://github.com/happydestiny79/agent-swarm-city/pull/9 (merged).

## Previous: route (PR #8)
- Central hub start n143; backtrack distance counts toward the 5,000 m cap. Route 5,021.8 m / 126 points, 709.5 m backtrack, max 11 consecutive, 23 repeats; minimum clearance 2.51 m; ride complete.
- `npm run verify` → 24/24 at that time, including the route backtrack guard and relation fixture. PR #8 — https://github.com/happydestiny79/agent-swarm-city/pull/8 (merged).

## Previous: multipolygons/relations — PR #5
- Extractor assembles multipolygon relations into outer rings with inner holes; water, landuse and pier relation features are emitted, and broken/unsupported relations are logged in `meta.skippedRelations` instead of dropped silently.
- This bbox has 0 multipolygon relations (route/restriction only); the fixture covers 3 relation features (water island hole, park hole, pier) plus 1 skipped broken relation.
- Scene/geo honor holes for water, landuse, buoys, amenities, trees and docks; a browser smoke with 1 water + 1 landuse hole reported `waterHoles: 1, landuseHoles: 1` with no console errors.
- PR #5 — https://github.com/happydestiny79/agent-swarm-city/pull/5 (merged; no PR checks: `pages.yml` only runs on push to `main`).

## Known issues
- Polish pass (issue #6 — https://github.com/happydestiny79/agent-swarm-city/issues/6): ground/buildings/sky and the tree3 canopy are in the tree; remaining are the camera/full visual review and final captures at 390×844 and 1280×800 for the whole pass.
- The 5 km route still includes ~710 m of retraced edges (max 11 consecutive) because the network is tree-like; a future route pass can reduce it further.
- ~~`pages.yml` has no `pull_request` trigger, so PRs get no CI.~~ Fixed 2026-12-28: `pr-checks.yml` runs `npm ci` + `npm run verify` on every pull request (first run passed on PR #11 in 1m14s).

## Handoff
- One owner at a time. This repo is in the 0-to-1 lane (gameplay, tile pipeline, `verify` contract, CI). Issue #6 is written as the baton for the visual-polish lane; once the owner says the repo moves to Grok Bot, edits here pause until it comes back.

## Single next step
- Get `Playtest shots` green on `main` (this PR), then open the one `ready-for-playtest` issue. After that the camera/full-pass captures in issue #6 are the next slice.

## Overnight — 2026-12-31
- Grok Bot lane activated via issue #6: visual-polish slices 1 (favicon) and 2 (ground), one PR each, smallest first. Gameplay, tile pipeline, verify.mjs, and CI stay with Hermes.
- No Grok PR yet; merge only when checks are green. Next: Grok visual slices, then playtest/visual sign-off.
