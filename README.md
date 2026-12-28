# Agent-Swarm City

One real OpenStreetMap tile — Ybor City, Tampa — turned into a self-contained 3D web prototype with a robot electric scooter that drives a computed route. Built as a file-per-owner pipeline, verified in Node before anything reaches the browser.

![status](https://img.shields.io/badge/verify-passing-brightgreen)

## What is in the tile

- Source: OpenStreetMap, ODbL. bbox `-82.455,28.000` → `-82.440,28.012` (Ybor City).
- 307 roads (207 drivable), 1,444 buildings (65 missing heights guessed and flagged), 0 piers, 1 water polygon.
- 6,595 tree instances, 13 placed docks, 116 landuse polygons, 49 amenity points, 0 railway ways, 0 multipolygon relation features (this bbox has route/restriction relations only; the fixture covers assembly).
- Route: 5,021.8 m, 126 points from central hub n143, minimum building clearance 2.51 m, no stuck; 709.5 m backtrack, max 11 consecutive segments.

Missing heights are never silently treated as real: they are guessed, written with `guessed: true`, and counted in `out/buildings.json`.

## Run it

```bash
npm ci
npm run verify     # pipeline + 26 checks, writes out/verify.json
npm start          # builds and serves http://localhost:8080
```

Use the local server for the stuck sink (`POST /api/stuck` → `out/stuck.json`). On GitHub Pages the site is static, so the browser does not post; the Node ride is the authoritative stuck check.

## Pipeline

| Step | Output | Done condition |
| --- | --- | --- |
| `01-contract` | `out/contract.json` | tile validates against `tile.schema.json`; no silent heights; relation fixture passes |
| `relations-fixture` | `out/relations-fixture.json` | 3 relation features (water/park/pier) + 1 skipped; holes preserved |
| `02-streets` | `public/assets/streets.glb` | flat ribbons, top faces front-facing, 53.3 km centerlines |
| `03-buildings` | `public/assets/buildings.glb` | 1,444 extruded footprints, heights 4.5–20.8 m, guesses flagged |
| `04-trees` | `public/assets/trees.json` | instance count equals row count (6,595) |
| `05-docks` | `public/assets/docks.placed.json` | 13 docks placed on water/pier geometry |
| `06-ride` | `out/ride.json`, `out/stuck.json` | route is graph-connected, complete, no stuck; ≤900 m backtrack and ≤15 consecutive segments |

`src/geo.js` and `src/ride-core.js` are pure data/logic with no three.js dependency, so Node and the browser share one source of truth. The rider only reads world data and writes `stuck.json`; it never patches meshes.

## What you see

- Chase cam about 14 m behind the scooter with a short look-ahead; the **Overview** button pulls out to 340 m and back.
- Raised sidewalks (0.06 m) with concrete texture and curbs; storefronts, awnings and canopies on low buildings; antennas and water tanks on tall roofs; 420 pedestrians, 700 streetlights, 80 buoys, and 13 watercraft (sail, ferry, tug and barge).
- Street furniture and crossings: zebra stripes at ~384 intersections (1,920 stripes), 160 benches, 60 bus shelters, 94 trash cans, 250 manholes, and 312 storefront signs.
- Trees: four species — 55% palms (curved trunk, 13 fronds, coconuts, leaf-noise texture), lumpy broadleaf, young trees, and a bare winter tree with a small canopy — with smooth multi-lobe canopies, per-tree hue/brightness variation, and per-tree close-up framing.
- Ground detail: 116 landuse polygons (green park/pitch/playground areas, urban residential/commercial/retail blocks, other), 49 amenity markers (transit platforms, food/services/commerce), and rail beds where present (0 ways in this tile) are drawn from the same OSM extract.
- Multipolygon relations: assembled outer rings with inner holes for water, landuse and piers; this bbox has 0 relation features (its relations are routes/restrictions), while the fixture covers split rings, an island hole, a park hole, a pier, ignored route/restriction relations, and one skipped broken relation.
- Instanced roof parapets, rooftop units and doors on the 1,444 footprints, with a brick-leaning palette; a sun disc, foam at the waterline, and bobbing boats.
- Dashed center markings on drivable roads, instanced windows across the 1,444 footprints, four tree species for the 6,595 trees — palms are 55% of the canopy, with a curved trunk, frond crown, coconuts and leaf-noise texture — plus dock railings, sky gradient with clouds, grass texture, animated water, and a scooter headlight/tail/basket.
- A camera collision ray keeps the chase cam out of buildings; drag to orbit and scroll to zoom.

## Performance

The default scene is the full detail set. On slower devices append `?lite=1` to the URL: it drops the heaviest legacy instanced layers (windows/markings) and disables shadows/retina scaling, while keeping trees, the new street-level details, and the ride.

## Mobile quality/performance

- **Quality** cycles Auto → Performance → Full. Auto picks Performance on coarse pointers/low-core/low-memory devices, and remembers the choice.
- Performance keeps the new street-life details (storefronts, pedestrians, lights, furniture, crossings, palms) but drops legacy heavy instanced layers, halves the pixel ratio, and disables shadows.
- **Pinch** on the canvas zooms the orbit camera (mouse wheel still works); drag still orbits.
- `?lite=1` forces Performance and `?qa=...` forces Full for captures; QA keeps the inspection camera and metrics.

## Share/photo snapshot

- **Share** captures a wide overview shot (route hidden), uses the Web Share API on mobile, and falls back to a PNG download. The previous camera is restored after the capture.
- **Snap** saves the current view as a PNG for debugging/records.
- Both buttons are touch-sized; on narrow screens the HUD footer collapses behind a `?` toggle while telemetry/controls stay. `?lite=1` keeps the buttons and capture path.
- HUD captures: `qa/hud-desktop.png`, `qa/hud-mobile-collapsed.png`, `qa/hud-mobile-open.png` (current build; 1280×800 / 390×844).

## QA mode

Append `?qa=...` to the URL. The HUD and route line are hidden, the ride pauses after ~2.5 s, and the camera moves to a fixed shot:

- `?qa=trees` / `?qa=palm` — nearest palm (tree4), per-tree close-up (3.6–7.5 m, 42° FOV, sun side).
- `?qa=broadleaf`, `?qa=young`, `?qa=bare` — nearest visible tree of that species, per-tree framing, sun side.
- `?qa=road` — low road chase (7 m behind, 2 m up, 65° FOV) with the scooter on-screen; road markings kept.
- `?qa=close` — largest Ybor facade, 12 m away / 3.2 m up / 50° FOV; brick courses, window frames/sills, awnings and doors in frame.
- `?qa=overview` — wide 340 m city view.

Append `?lite=1` for slower devices. In QA mode the lite preset keeps shadows and full pixel ratio (it only drops the heaviest legacy layers), so inspection shots are not flat/low-res. Metrics land on `window.__qa`: camera position/FOV, scooter screen position/`inFrame`, down/forward ray hits, tree name/position/height/distance, HUD-hidden flag, and errors. The harness reads that and captures PNGs; the shots in `qa/` were captured from the v19 build with `?lite=1`.

## Browser build

`npm run build` assembles `dist/` (`index.html`, `bundle.js`, assets, tile data, `.nojekyll`). `esbuild` bundles `src/entry.js` → `dist/bundle.js`. The page uses relative asset paths so it works from a project subpath on Pages.

## GitHub Pages

Push to `main` (or `master`). `.github/workflows/pages.yml` runs `npm ci`, `npm run verify`, then deploys `dist` with Actions. The first deployment enables Pages via `configure-pages`.

Known limits: route/restriction relations are ignored (multipolygon relations are assembled); the route is a capped DFS from a central hub, with backtracking counted in the cap and held to ~710 m / max 11 consecutive, but the tree-like network still requires some retraces; forward clearance is checked by the ride raycast. This bbox contains no multipolygon relations, so `out/relations-fixture.json` covers that path.

## Attribution

Buildings, roads, piers, and water come from © OpenStreetMap contributors, available under the Open Database License (ODbL). The tile extract and generated assets retain that attribution in `data/tile.json` and `out/contract.json`.