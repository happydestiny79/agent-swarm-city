// Verify: rebuild every step, then check the artifacts and the rider result.
// Writes out/verify.json and exits nonzero on any failed check.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { buildGraph } from "../src/geo.js";
import { makeBareGeometry } from "../src/world.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const checks = [];
let ok = true;

function check(name, pass, detail = "") {
  checks.push({ name, pass: !!pass, detail });
  if (!pass) ok = false;
}

const steps = [
  "01-contract.mjs",
  "02-streets.mjs",
  "03-buildings.mjs",
  "04-trees.mjs",
  "05-docks.mjs",
  "06-ride.mjs",
];

const skipBuild = process.argv.includes("--no-build");
if (!skipBuild) {
  for (const step of steps) {
    const run = spawnSync(process.execPath, [path.join(ROOT, "scripts", step)], {
      cwd: ROOT,
      encoding: "utf8",
    });
    check(`run ${step}`, run.status === 0, (run.stdout + run.stderr).trim().slice(-400));
  }
}

const routeOrder = spawnSync(process.execPath, [path.join(ROOT, "scripts", "test_route_order.mjs")], {
  cwd: ROOT,
  encoding: "utf8",
});
check("route order synthetic", routeOrder.status === 0, (routeOrder.stdout + routeOrder.stderr).trim().slice(-400));

function readJSON(rel) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
  } catch (err) {
    check(`read ${rel}`, false, err.message);
    return null;
  }
}

function readHead(rel, n = 4) {
  try {
    return fs.readFileSync(path.join(ROOT, rel)).subarray(0, n).toString();
  } catch (err) {
    check(`read ${rel}`, false, err.message);
    return "";
  }
}

const contract = readJSON("out/contract.json");
const streets = readJSON("out/streets.json");
const buildings = readJSON("out/buildings.json");
const trees = readJSON("out/trees.json");
const docks = readJSON("out/docks.json");
const ride = readJSON("out/ride.json");
const stuck = readJSON("out/stuck.json");
const route = readJSON("public/assets/route.json");
const verifyRoute = readJSON("public/assets/route.json");

check("contract ok", contract?.ok === true, JSON.stringify(contract?.errors ?? []));
check("streets built", streets?.segments > 0 && streets.vertices > 0, JSON.stringify(streets ?? {}));
check("buildings built", buildings?.buildings > 0 && buildings?.skipped === 0, JSON.stringify(buildings ?? {}));
check("guessed heights flagged", buildings?.guessed > 0 && contract?.missingHeightCount === buildings.guessed, "");
check("trees rows == instances", trees?.rows === trees?.instances && trees.rows > 0, JSON.stringify(trees ?? {}));
const canopyGeo = makeBareGeometry();
const canopyPos = canopyGeo.getAttribute("position");
let canopyVerts = 0;
for (let i = 0; i < canopyPos.count; i++) {
  if (canopyPos.getY(i) > 4.8) canopyVerts += 1;
}
check("tree3 canopy", canopyVerts > 0, `${canopyVerts} canopy vertices above 4.8m`);
check("docks placed", docks?.count > 0, JSON.stringify(docks ?? {}));
check("ride completed", ride?.ok === true && ride?.stuck === false && ride?.final.progress >= 0.999, JSON.stringify(ride?.final ?? {}));
check("stuck.json clean", stuck?.ok === true && stuck?.stuck === false, JSON.stringify(stuck ?? {}));
check("route asset exists", route?.route?.length > 2, `${route?.route?.length ?? 0} points`);
check(
  "route length matches sim",
  route && ride && Math.abs(route.meta.routeLength - ride.routeLength) < 1,
  `${route?.meta?.routeLength} vs ${ride?.routeLength}`
);

const tile = readJSON("data/tile.json");
check(
  "landuse extracted",
  Array.isArray(tile?.landuse) && tile.landuse.length > 0 && tile.meta.counts.landuse === tile.landuse.length,
  `${tile?.landuse?.length ?? 0} polygons`
);
check(
  "amenities extracted",
  Array.isArray(tile?.amenities) && tile.amenities.length > 0 && tile.meta.counts.amenities === tile.amenities.length,
  `${tile?.amenities?.length ?? 0} points`
);
check(
  "railways field",
  Array.isArray(tile?.railways) && tile.meta.counts.railway === tile.railways.length,
  `${tile?.railways?.length ?? 0} ways`
);
const relationCandidates = tile?.meta?.relations;
const relationFeatures = tile?.meta?.counts?.relations;
const skippedRelations = tile?.meta?.skippedRelations;
check(
  "multipolygon relations",
  Number.isFinite(relationCandidates) &&
    Number.isFinite(relationFeatures) &&
    Array.isArray(skippedRelations) &&
    relationFeatures + skippedRelations.length <= relationCandidates,
  `${relationCandidates ?? 0} candidates, ${relationFeatures ?? 0} features, ${skippedRelations?.length ?? 0} skipped`
);
const fixture = readJSON("out/relations-fixture.json");
const fixtureOk =
  fixture &&
  fixture.meta?.counts?.piers === 1 &&
  fixture.meta?.counts?.waters === 2 &&
  fixture.meta?.counts?.landuse === 2 &&
  fixture.meta?.counts?.relations === 3 &&
  fixture.meta?.relations === 4 &&
  fixture.meta?.skippedRelations?.length === 1 &&
  fixture.waters?.some((w) => w.id.startsWith("water_rel_") && w.holes?.length === 1) &&
  fixture.landuse?.some((l) => l.id.startsWith("land_rel_") && l.holes?.length === 1) &&
  fixture.piers?.some((p) => p.id.startsWith("pier_rel_"));
check(
  "relations fixture",
  fixtureOk,
  fixtureOk ? "water/park/pier holes + ignored relations" : "fixture mismatch"
);
const graph = tile ? buildGraph(tile.roads, tile.buildings) : null;
const nodeById = new Map((graph?.nodes ?? []).map((n) => [n.id, n]));
const edgeKeys = new Set(
  (graph?.edges ?? []).map((e) => {
    const a = nodeById.get(e.from);
    const b = nodeById.get(e.to);
    return [`${a.x.toFixed(2)},${a.z.toFixed(2)}`, `${b.x.toFixed(2)},${b.z.toFixed(2)}`]
      .sort()
      .join("|");
  })
);
let jumps = 0;
if (route?.route) {
  for (let i = 0; i < route.route.length - 1; i++) {
    const [a, b] = [route.route[i], route.route[i + 1]];
    const key = [`${a[0].toFixed(2)},${a[1].toFixed(2)}`, `${b[0].toFixed(2)},${b[1].toFixed(2)}`]
      .sort()
      .join("|");
    if (!edgeKeys.has(key)) jumps += 1;
  }
}
check("route edges adjacent", jumps === 0, `${jumps} jumps of ${route?.route?.length - 1 ?? 0}`);

const segmentKey = (a, b) =>
  [`${a[0].toFixed(2)},${a[1].toFixed(2)}`, `${b[0].toFixed(2)},${b[1].toFixed(2)}`]
    .sort()
    .join("~");
function routeMetrics(points) {
  const seen = new Set();
  let repeats = 0;
  let backtrackM = 0;
  let maxRun = 0;
  let run = 0;
  for (let i = 1; i < points.length; i++) {
    const k = segmentKey(points[i - 1], points[i]);
    const m = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    if (seen.has(k)) {
      repeats += 1;
      backtrackM += m;
      run += 1;
      maxRun = Math.max(maxRun, run);
    } else {
      run = 0;
    }
    seen.add(k);
  }
  return { points: points.length, repeats, backtrackM, maxRun };
}
const rm = route?.route ? routeMetrics(route.route) : null;
check(
  "route backtrack",
  Boolean(rm) && rm.maxRun <= 15 && rm.backtrackM <= 900,
  `${rm?.backtrackM.toFixed(1) ?? 0} m backtrack, max ${rm?.maxRun ?? 0} consecutive, ${rm?.repeats ?? 0} repeats`
);

const CAP = 5000;
const maxSeg = route?.route
  ? Math.max(...route.route.slice(1).map(([x, z], i) => Math.hypot(x - route.route[i][0], z - route.route[i][1])))
  : 0;
check(
  "route cap",
  Boolean(ride) && Boolean(route) && ride.routeLength <= CAP + maxSeg && ride.routeLength >= CAP - 1,
  `${ride?.routeLength?.toFixed(1) ?? 0} m (cap ${CAP}, max segment ${maxSeg.toFixed(1)} m)`
);

const DIST = path.join(ROOT, "dist");
check("dist index", fs.existsSync(path.join(DIST, "index.html")));
check("dist bundle", fs.existsSync(path.join(DIST, "bundle.js")));
check(
  "dist references bundle",
  fs.existsSync(path.join(DIST, "index.html")) &&
    fs.readFileSync(path.join(DIST, "index.html"), "utf8").includes('src="./bundle.js')
);
check(
  "help toggle",
  fs.readFileSync(path.join(DIST, "index.html"), "utf8").includes('id="helpBtn"') &&
    fs.readFileSync(path.join(DIST, "index.html"), "utf8").includes('id="help"') &&
    fs.readFileSync(path.join(DIST, "index.html"), "utf8").includes("max-width: 760px") &&
    fs.readFileSync(path.join(DIST, "bundle.js"), "utf8").includes("help-open"),
  "mobile help toggle present"
);
check("dist streets glb", readHead("dist/assets/streets.glb") === "glTF");
check(
  "dist tile matches",
  readJSON("dist/data/tile.json")?.meta?.counts?.buildings === tile?.buildings.length
);
check("streets.glb magic", readHead("public/assets/streets.glb") === "glTF", "");
check("buildings.glb magic", readHead("public/assets/buildings.glb") === "glTF", "");

const out = {
  ok,
  at: new Date().toISOString(),
  checks,
  summary: {
    passed: checks.filter((c) => c.pass).length,
    failed: checks.filter((c) => !c.pass).length,
  },
};
fs.mkdirSync(path.join(ROOT, "out"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "out/verify.json"), `${JSON.stringify(out, null, 2)}\n`);

for (const c of checks) console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.name}${c.detail ? ` — ${c.detail}` : ""}`);
console.log(`\n${out.summary.passed} passed, ${out.summary.failed} failed`);
process.exit(ok ? 0 : 1);