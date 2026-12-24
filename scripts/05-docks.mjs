// Docks step: place platforms beside piers and mooring rows in the water polygons.
// Output is the placement log the scene consumes.

import fs from "node:fs";
import path from "node:path";
import { makeDocks } from "../src/geo.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const tile = JSON.parse(fs.readFileSync(path.join(ROOT, "data/tile.json"), "utf8"));
const result = makeDocks(tile);

if (result.count === 0) {
  console.error("no docks placed");
  process.exit(1);
}

fs.mkdirSync(path.join(ROOT, "public/assets"), { recursive: true });
fs.writeFileSync(
  path.join(ROOT, "public/assets/docks.placed.json"),
  `${JSON.stringify({ meta: { source: "OSM piers + water polygons", count: result.count }, docks: result.docks }, null, 2)}\n`
);
fs.writeFileSync(
  path.join(ROOT, "out/docks.json"),
  `${JSON.stringify({ ok: true, count: result.count, sources: [...new Set(result.docks.map((d) => d.source.split(":")[0]))] }, null, 2)}\n`
);
console.log(`docks: ${result.count} placed`);