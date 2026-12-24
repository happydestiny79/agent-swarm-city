// Rider sim: drive the route, report stuck.json, never patch a mesh.
// Exit code 1 if the scooter gets stuck, so verify fails loudly.

import fs from "node:fs";
import path from "node:path";
import { buildGraph, graphRoute, routeStart } from "../src/geo.js";
import { createRide } from "../src/ride-core.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const tile = JSON.parse(fs.readFileSync(path.join(ROOT, "data/tile.json"), "utf8"));

const graph = buildGraph(tile.roads, tile.buildings);
const startKey = routeStart(graph, tile.roads);
const route = graphRoute(graph, startKey, 4000);
const ride = createRide({ roads: tile.roads, buildings: tile.buildings, route, speed: 8 });

const dt = 1 / 15;
const maxSeconds = 900;
let seconds = 0;
while (seconds < maxSeconds && !ride.state.stuck && ride.state.distance < ride.length) {
  ride.step(dt);
  seconds += dt;
}

const final = ride.state;
const diag = ride.diagnostics();
const stuck = {
  ok: !final.stuck,
  stuck: final.stuck,
  reason: final.reason,
  x: final.x,
  z: final.z,
  yaw: final.yaw,
  distance: final.distance,
  routeLength: ride.length,
  progress: final.progress,
  speed: final.speed,
  elapsed: final.elapsed,
  buildingClearance: final.buildingClearance,
  offRoadClearance: final.offRoadClearance,
  minClearance: diag.minClearance,
  updatedAt: new Date().toISOString(),
};
fs.mkdirSync(path.join(ROOT, "out"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "out/stuck.json"), `${JSON.stringify(stuck, null, 2)}\n`);

const samples = [];
const N = 20;
for (let i = 0; i <= N; i++) {
  const d = (i / N) * ride.length;
  // Rebuild a quick read-only sample by stepping a throwaway ride is wasteful;
  // the route is a polyline, so sample it directly.
  let lo = 0;
  let acc = 0;
  for (let j = 0; j < route.length - 1; j++) {
    const len = Math.hypot(route[j + 1][0] - route[j][0], route[j + 1][1] - route[j][1]);
    if (acc + len >= d) {
      const t = len ? (d - acc) / len : 0;
      samples.push({
        d: +d.toFixed(1),
        x: +(route[j][0] + (route[j + 1][0] - route[j][0]) * t).toFixed(1),
        z: +(route[j][1] + (route[j + 1][1] - route[j][1]) * t).toFixed(1),
      });
      break;
    }
    acc += len;
  }
}

fs.writeFileSync(
  path.join(ROOT, "public/assets/route.json"),
  `${JSON.stringify({ meta: { startKey, routeLength: +ride.length.toFixed(1), pointCount: route.length }, route }, null, 0)}\n`
);

fs.writeFileSync(
  path.join(ROOT, "out/ride.json"),
  `${JSON.stringify(
    {
      ok: !final.stuck,
      startKey,
      routePoints: route.length,
      routeLength: +ride.length.toFixed(1),
      seconds: +seconds.toFixed(1),
      final: {
        distance: +final.distance.toFixed(1),
        progress: +final.progress.toFixed(4),
        x: +final.x.toFixed(1),
        z: +final.z.toFixed(1),
      },
      minClearance: +diag.minClearance.toFixed(2),
      stuck: final.stuck,
      reason: final.reason,
      samples,
    },
    null,
    2
  )}\n`
);

if (final.stuck) {
  console.error(`rider stuck: ${final.reason} at ${final.x.toFixed(1)}, ${final.z.toFixed(1)}`);
  process.exit(1);
}
console.log(
  `rider: ${ride.length.toFixed(1)} m route, ${final.progress >= 0.999 ? "complete route" : `complete ${final.progress.toFixed(1)}`}, ` +
    `min clearance ${diag.minClearance.toFixed(2)} m, no stuck`
);