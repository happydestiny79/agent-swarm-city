// Fixture test: multipolygon relation assembly, holes, and ignored relations.
// Runs the real extractor on a small synthetic OSM XML and asserts the tile.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const fixture = path.join(ROOT, "scripts/fixtures/relations.osm");
const out = path.join(ROOT, "out/relations-fixture.json");

execFileSync(
  "python3",
  [
    path.join(ROOT, "scripts/osm_to_tile.py"),
    fixture,
    out,
    "-82.456",
    "27.999",
    "-82.454",
    "28.001",
  ],
  { stdio: "inherit" }
);

const tile = JSON.parse(fs.readFileSync(out, "utf8"));
assert.equal(tile.meta.counts.roads, 0);
assert.equal(tile.meta.counts.buildings, 0);
assert.equal(tile.meta.counts.piers, 1, "one multipolygon pier");
assert.equal(tile.meta.counts.waters, 2, "one standalone + one relation water");
assert.equal(tile.meta.counts.landuse, 2, "one standalone + one relation landuse");
assert.equal(tile.meta.counts.railway, 0);
assert.equal(tile.meta.counts.amenities, 0);
assert.equal(tile.meta.counts.relations, 3, "water, park and pier relation features");
assert.equal(tile.meta.relations, 4, "three valid candidates + one broken relation");
assert.equal(tile.meta.skippedRelations.length, 1);
assert.equal(tile.meta.skippedRelations[0].id, "204");

const relWater = tile.waters.find((w) => w.id.startsWith("water_rel_"));
assert.ok(relWater, "relation water present");
assert.equal(relWater.coords.length, 4, "split outer ways stitched");
assert.equal(relWater.holes.length, 1, "island hole preserved");
assert.equal(relWater.holes[0].length, 4);

const relLand = tile.landuse.find((l) => l.id.startsWith("land_rel_"));
assert.ok(relLand, "relation landuse present");
assert.equal(relLand.holes.length, 1, "park hole preserved");
assert.equal(relLand.kind, "grass");
assert.equal(relLand.group, "green");

const relPier = tile.piers.find((p) => p.id.startsWith("pier_rel_"));
assert.ok(relPier, "relation pier present");
assert.equal(relPier.coords.length, 4, "closed way ring preserved");

const standaloneWater = tile.waters.find((w) => w.id === "water_108");
assert.ok(standaloneWater, "standalone water preserved");
assert.equal(standaloneWater.holes, undefined, "standalone has no holes");

const standaloneLand = tile.landuse.find((l) => l.id === "land_109");
assert.ok(standaloneLand, "standalone landuse preserved");
assert.equal(standaloneLand.holes, undefined, "standalone has no holes");

const ids = [
  ...tile.piers.map((p) => p.id),
  ...tile.waters.map((w) => w.id),
  ...tile.landuse.map((l) => l.id),
];
assert.equal(new Set(ids).size, ids.length, "feature ids unique");

console.log(
  `relations fixture ok: ${tile.meta.counts.piers} pier, ${tile.meta.counts.waters} waters, ` +
    `${tile.meta.counts.landuse} landuse, ${tile.meta.counts.relations} relation features, ` +
    `${tile.meta.skippedRelations.length} skipped`
);