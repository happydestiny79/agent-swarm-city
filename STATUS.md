# Status — Agent-Swarm City (Ybor)

Last updated: 2027-01-01 by ruben
Live: https://happydestiny79.github.io/agent-swarm-city/
Repo: `happydestiny79/agent-swarm-city` (public, Pages via `.github/workflows/pages.yml` on push to `main`; that workflow runs `npm run verify`)

## Ready gate — the five fields

- **Live URL**: https://happydestiny79.github.io/agent-swarm-city/ — HTTP 200, served from `main` at `cb3ac94`.
- **What's playable**: one real OSM tile of Ybor City, ridden as a robot electric scooter — orbit and ride, pause, day/dusk/night lighting, snap + share, and a HUD whose help paragraph collapses behind a `?` on phones. The 5,011.2 m route (43 points, 0 m backtrack) runs start to finish.
- **Test results**: `npm run verify` → **28/28**, run on every push to `main` by `pages.yml` and on every PR by `pr-checks.yml` (added 2026-12-28). PR checks also run a local shots job on the PR build (desktop/phone/close; fails on blank frame/missing canvas/console error/failed request; 2m57s green on PR #17) and the HUD interaction smoke on mobile/desktop (separate processes; riding speed 32, paused 0, reset lap 0, all controls toggle, no console errors; 6m11s green on PR #18). PR checks also run the tree QA metric gate (`ci-tree-qa.mjs`: all four species resolve; tree3 d6.64, tree2 d3.83, tree4 d7.57, tree1 d6.15; shots 7m40s green on PR #19). `Playtest shots` (`shots.yml`) shoots the deployed page at 1440×900, 390×844@2x and `?qa=close`; its first run failed because the `playwright` module was never installed — fixed in the same PR that updates this file.
- **Known bugs**: route retrace is 0 m after PR #14; the visual pass of issue #6 is still open; tree QA metrics resolve for all four species (PR #19, guarded by `ci-tree-qa.mjs`), so the visual captures can use them.
- **Next step**: tree QA fix/gate is green (PR #19). Next: visual pass/issue #6 (Grok lane) and playtest sign-off; optional close/road/overview QA gates. Route lane is done.

The detailed sections below are the history behind those five lines.

## Verified on the deployed page (2026-12-27, real Chromium, 1280×800)
- **The headless "loading one OSM tile…" stall does not reproduce in a real browser.** The boot overlay reaches `opacity: 0` and detaches; the scene renders with live telemetry (`riding lap`, speed 32, progress 0.1%, route 5021.8 m, `ray down 1.57 m`, `ray fwd clear`). "loading one OSM tile…" is a static string in `index.html`, and there is no runtime OSM fetch — `scripts/osm_to_tile.py` bakes the tile at build time. The headless symptom was the overlay not clearing in that environment, not a tile failure.
- Measured scene: 1,444 buildings (65 guessed heights, 4.5–20.8 m, 250,332 vertices), 1,368 street segments / 53.3 km / 5,472 vertices, 6,595 instanced trees, 13 docks, 116 landuse polygons, 49 amenities, 5,011.2 m ride clean (43 points, 0 m backtrack, 0 repeats).
- `npm run verify` → 28/28 locally, including the relation fixture, route backtrack guard, help toggle and tree3 canopy guard.
- Only console error was `GET /favicon.ico 404`; fixed here with an inline SVG data-URI icon.

## Current slice: tree QA metric fix + gate (PR #19)
- `src/world.js`: tree QA search radius 20 km (whole tile/route envelope); `scripts/ci-tree-qa.mjs` waits for `__qa.tree != null` and asserts all four species (bare/tree3 d6.64, young/tree2 d3.83, trees/tree4 d7.57, broadleaf/tree1 d6.15), failing on null/console errors/failed requests.
- CI: runs in the shots job after the interaction smoke; local all four resolve; shots 7m40s green on PR #19. Visual captures stay with the visual lane.

## Previous: HUD interaction smoke (PR #18)
- New `scripts/ci-interaction.mjs` drives the real app on mobile (390×844 touch) and desktop (1440×900): boot, ride speed, pause/resume (state/speed/frozen progress), time cycle, view toggle, help panel, quality, ghost checkbox, reset, no console errors/failed requests. Mobile/desktop run as separate processes. Local: both exit 0 (speed 32 riding, 0 paused, reset lap 0).
- CI: runs after `ci-shots` in the shots job on the PR build; verify 28/28, shots 6m11s green on PR #18.

## Previous: local PR shots (PR #17)
- PR checks now run verify + local shots (desktop/phone/close; 559783/531788/335761 B, exit 0, 2m57s). CI lane expanded; visual/gameplay PRs get screenshot evidence before merge.

## Previous: Tree3 canopy (PR #10)
- Added three icosahedron canopy lobes to `makeBareGeometry` (tree3); the bare trunk now has a small winter canopy with green vertex colors.
- Verify builds the tree3 geometry and asserts 412 canopy vertices above 4.8m; 28/28.
- Browser: normal desktop smoke (1280×800, canvas 640×400, riding, pause/resume, zero console errors); `?qa=bare` captures at 1280×800 and 390×844 (canvas 780×1688, zero errors); before/after desktop diff 27.19% changed, green pixels 30 → 33,562. `?qa=bare` renders but returns no tree metric (QA gap); tree1 via `?qa=broadleaf` works.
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
- Route retrace was ~710 m (126 points, 23 repeats, max 11); PR #14 reduced it to 0 m / 0 repeats with a 43-point simple path and 6.25 m min clearance. Visual pass issue #6 remains.
- ~~`pages.yml` has no `pull_request` trigger, so PRs get no CI.~~ Fixed 2026-12-28: `pr-checks.yml` runs `npm ci` + `npm run verify` on every pull request (first run passed on PR #11 in 1m14s).
- Test-harness note: the HUD interaction smoke invokes handlers directly (not real DOM clicks) because a real DOM click hits a headless-SwiftShader "scheduled navigations" wait; the buttons are verified topmost/visible. Harness limitation, not a game bug.

## Handoff
- One owner at a time. This repo is in the 0-to-1 lane (gameplay, tile pipeline, `verify` contract, CI). Issue #6 is written as the baton for the visual-polish lane; once the owner says the repo moves to Grok Bot, edits here pause until it comes back.

## Single next step
- Grok visual slices 1–2 from issue #6 (favicon, ground), one PR each, green checks before merge. Then playtest/visual sign-off. Route lane is done (PR #14).

## Overnight — 2026-12-31
- Grok Bot lane activated via issue #6: visual-polish slices 1 (favicon) and 2 (ground), one PR each, smallest first. Gameplay, tile pipeline, verify.mjs, and CI stay with Hermes.
- Merged PR #14 (`route: prefer busiest unvisited branch...`, c07adf1): 43-point route, 5,011.2 m, 0 m backtrack / 0 repeats, min clearance 6.25 m; verify 28/28. CI lane (#11/#12) is merged.
- Merged PR #15 (`test: lock in degree-first route ordering`, 3884177): synthetic hub test asserts old 40 m backtrack vs new 0; verify 28/28. Route lane is locked.
- Merged PR #16 (`test: lock in the 5 km route cap`, 01386b2): route cap guard passes 5,011.2 m vs 5,000 cap / 300.9 m max segment; verify 28/28. Route lane is fully guarded.
- Merged PR #17 (`ci: run playtest shots on PR builds`, 74d262e): PR checks now run verify + local shots (desktop/phone/close; 559783/531788/335761 B, exit 0, 2m57s). CI lane expanded; visual/gameplay PRs get screenshot evidence before merge.
- Merged PR #18 (`test: add HUD interaction smoke for mobile + desktop`, 9ba6553): PR checks run ci-shots + interaction mobile/desktop (separate processes); logs show speed 32 riding, 0 paused, reset lap 0, all controls toggle, no console errors. verify 28/28, shots 6m11s green. Interaction smoke is green.
- Merged PR #19 (`fix: resolve tree QA metrics for all species + add metric gate`, cb3ac94): tree QA search radius 20 km + `ci-tree-qa.mjs` metric wait; all four resolve (tree3 d6.64, tree2 d3.83, tree4 d7.57, tree1 d6.15); verify 28/28, shots 7m40s green. Tree QA fix/gate is green.
- No Grok PR yet; merge only when checks are green. Next: visual pass/issue #6 (Grok lane) and playtest sign-off; tree QA fix/gate is green (PR #19).

## Overnight close — 2026-12-31
- Superseded by the 2027-01-01 entry below.

## Overnight close — 2027-01-01 (cont.)
- 23:09 EST — PR #17 merged (74d262e): PR checks now run verify + local shots (desktop/phone/close; 559783/531788/335761 B, exit 0). verify 28/28.
- 00:59 EST — PR #18 merged (9ba6553): PR checks run ci-shots + interaction mobile/desktop (separate processes); speed 32 riding / 0 paused / reset lap 0, all controls toggle, no console errors. verify 28/28, shots 6m11s green.
- 14:18 EST — PR #19 merged (cb3ac94): tree QA all four resolve (tree3 d6.64, tree2 d3.83, tree4 d7.57, tree1 d6.15); verify 28/28, shots 7m40s green.
- Tree QA fix/gate is green (PR #19); visual pass/issue #6 (Grok lane) and playtest sign-off remain. Next: visual pass/issue #6 and playtest sign-off.
