// Buildings step: extruded footprints at constant height. Missing heights are
// guessed and flagged (guessed=true); they are never silently treated as real.

import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// GLTFExporter uses FileReader for the binary chunk; Node has no DOM.
if (typeof globalThis.FileReader !== "function") {
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        this.onloadend?.();
      });
    }
  };
}

const ROOT = path.resolve(import.meta.dirname, "..");
const tile = JSON.parse(fs.readFileSync(path.join(ROOT, "data/tile.json"), "utf8"));

const geos = [];
const manifest = [];
let skipped = 0;

const palette = [0xb9a99a, 0xae9f8d, 0xc0b0a0, 0x9f9a8e, 0xb4a494, 0x8f9491, 0x9a5b4a, 0x8a4f42, 0xa86a55, 0x7d4a3d];
for (const b of tile.buildings) {
  try {
    const shape = new THREE.Shape();
    b.coords.forEach(([x, z], i) => {
      if (i === 0) shape.moveTo(x, z);
      else shape.lineTo(x, z);
    });
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: b.height,
      bevelEnabled: true,
      bevelThickness: 0.18,
      bevelSize: 0.18,
      bevelSegments: 2,
      curveSegments: 1,
      steps: 1,
    });
    // Shape XY (x, world z) -> world XZ, extrusion depth -> +Y. A +90° X
    // rotation keeps the shape's z sign; a -90° rotation mirrors it.
    geo.rotateX(Math.PI / 2);
    geo.translate(0, b.height, 0);

    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    const hash = [...b.id].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 0);
    const c = new THREE.Color(b.guessed ? 0x9aa0a6 : palette[hash % palette.length]);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geos.push(geo);

    manifest.push({
      id: b.id,
      height: b.height,
      guessed: b.guessed,
      vertices: count,
    });
  } catch (err) {
    skipped++;
    console.warn(`skip building ${b.id}: ${err.message}`);
  }
}

if (!geos.length) {
  console.error("no buildings built");
  process.exit(1);
}

const merged = mergeGeometries(geos, false);
geos.forEach((g) => g.dispose());
if (!merged) {
  console.error("building merge failed (attribute mismatch)");
  process.exit(1);
}
merged.computeBoundingSphere();

const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0 });
const mesh = new THREE.Mesh(merged, mat);
mesh.name = "buildings";

const exporter = new GLTFExporter();
const glb = await exporter.parseAsync(mesh, { binary: true });
fs.mkdirSync(path.join(ROOT, "public/assets"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "public/assets/buildings.glb"), Buffer.from(glb));

const out = {
  ok: true,
  buildings: manifest.length,
  skipped,
  guessed: manifest.filter((m) => m.guessed).length,
  heightMin: Math.min(...manifest.map((m) => m.height)),
  heightMax: Math.max(...manifest.map((m) => m.height)),
  vertices: merged.attributes.position.count,
  bytes: Buffer.from(glb).length,
};
fs.writeFileSync(path.join(ROOT, "out/buildings.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(
  `buildings: ${manifest.length} built, ${out.guessed} guessed, ${skipped} skipped, ` +
    `${out.heightMin}–${out.heightMax} m -> public/assets/buildings.glb`
);