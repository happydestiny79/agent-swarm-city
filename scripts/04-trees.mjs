// Trees step: deterministic rows along road edges. Runtime instancing must use
// exactly `instances` objects; the verifier checks instances === rows.

import fs from "node:fs";
import path from "node:path";
import { makeTrees } from "../src/geo.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const tile = JSON.parse(fs.readFileSync(path.join(ROOT, "data/tile.json"), "utf8"));

const result = makeTrees(tile);
if (result.instances !== result.rows.length) {
  console.error(`tree invariant failed: instances=${result.instances} rows=${result.rows.length}`);
  process.exit(1);
}

const out = {
  ok: true,
  rows: result.rows.length,
  instances: result.instances,
  seed: result.seed,
  spacing: result.spacing,
  offset: result.offset,
  dedupe: result.dedupe,
};
fs.mkdirSync(path.join(ROOT, "public/assets"), { recursive: true });
fs.writeFileSync(
  path.join(ROOT, "public/assets/trees.json"),
  `${JSON.stringify({ meta: { seed: result.seed, spacing: result.spacing, offset: result.offset, dedupe: result.dedupe }, rows: result.rows }, null, 0)}\n`
);
fs.writeFileSync(path.join(ROOT, "out/trees.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(`trees: ${result.rows.length} rows = ${result.instances} instances`);