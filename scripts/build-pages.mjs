// Assemble the static site for GitHub Pages: dist/ with relative asset paths.
// Run after the pipeline build; esbuild then writes dist/bundle.js.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");

fs.rmSync(path.join(DIST, "assets"), { recursive: true, force: true });
fs.rmSync(path.join(DIST, "data"), { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, "assets"), { recursive: true });
fs.mkdirSync(path.join(DIST, "data"), { recursive: true });

fs.copyFileSync(path.join(ROOT, "index.html"), path.join(DIST, "index.html"));
fs.cpSync(path.join(ROOT, "public/assets"), path.join(DIST, "assets"), { recursive: true });
fs.copyFileSync(path.join(ROOT, "data/tile.json"), path.join(DIST, "data/tile.json"));
fs.writeFileSync(path.join(DIST, ".nojekyll"), "");

const required = [
  "index.html",
  "assets/streets.glb",
  "assets/buildings.glb",
  "assets/trees.json",
  "assets/docks.placed.json",
  "assets/route.json",
  "data/tile.json",
];
for (const rel of required) {
  if (!fs.existsSync(path.join(DIST, rel))) {
    console.error(`missing dist/${rel}`);
    process.exit(1);
  }
}

const total = ["assets/streets.glb", "assets/buildings.glb", "data/tile.json"]
  .map((rel) => fs.statSync(path.join(DIST, rel)).size)
  .reduce((a, b) => a + b, 0);

console.log(
  `pages dist ready: index + assets + data (${(total / 1024 / 1024).toFixed(2)} MB core assets)`
);