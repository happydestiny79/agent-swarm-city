// Streets step: flat ribbons, one vertex-colored geometry, exported as GLB.
// Streets never raise above the road plane; the rider stays at y=0.

import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { roadWidth } from "../src/geo.js";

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

const COLORS = {
  motorway: 0x8d8375, motorway_link: 0x8d8375, trunk: 0x94897a, trunk_link: 0x8d8375,
  primary: 0x9b8f7d, primary_link: 0x8d8375, secondary: 0x8d8375, secondary_link: 0x81786b,
  tertiary: 0x81786b, tertiary_link: 0x776f63, residential: 0x776f63,
  unclassified: 0x776f63, living_street: 0x6f675c, service: 0x6d675e,
  cycleway: 0x6f7f8a, busway: 0x6d675e, footway: 0x8b8b8b, steps: 0x6f6f6f,
  pedestrian: 0x8b8b8b, corridor: 0x8b8b8b, path: 0x8b8b8b, platform: 0x8b8b8b,
};

const positions = [];
const normals = [];
const colors = [];
const uvs = [];
const indices = [];
let offset = 0;
let segments = 0;
let length = 0;
const classStats = new Map();

for (const road of tile.roads) {
  const c = road.coords;
  const width = roadWidth(road.class) * 0.92;
  const col = new THREE.Color(COLORS[road.class] ?? 0x777777);
  let roadU = 0;
  for (let i = 0; i < c.length - 1; i++) {
    const [x1, z1] = c[i];
    const [x2, z2] = c[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = (-dz / len) * (width / 2);
    const nz = (dx / len) * (width / 2);
    const u0 = roadU / 4;
    const u1 = (roadU + len) / 4;
    const base = offset;
    positions.push(
      x1 - nx, 0.03, z1 - nz,
      x2 - nx, 0.03, z2 - nz,
      x2 + nx, 0.03, z2 + nz,
      x1 + nx, 0.03, z1 + nz
    );
    for (let k = 0; k < 4; k++) normals.push(0, 1, 0);
    for (let k = 0; k < 4; k++) colors.push(col.r, col.g, col.b);
    uvs.push(u0, 0, u1, 0, u1, 1, u0, 1);
    indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    offset += 4;
    roadU += len;
    segments++;
    length += len;
    classStats.set(road.class, (classStats.get(road.class) ?? 0) + len);
  }
}

const geo = new THREE.BufferGeometry();
geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
geo.setIndex(indices);
geo.computeBoundingSphere();

const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });
const mesh = new THREE.Mesh(geo, mat);
mesh.name = "streets";

const exporter = new GLTFExporter();
const glb = await exporter.parseAsync(mesh, { binary: true });
fs.mkdirSync(path.join(ROOT, "public/assets"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "public/assets/streets.glb"), Buffer.from(glb));

const out = {
  ok: true,
  segments,
  lengthMeters: +length.toFixed(1),
  vertices: positions.length / 3,
  classes: Object.fromEntries([...classStats.entries()].sort((a, b) => b[1] - a[1])),
  bytes: Buffer.from(glb).length,
};
fs.mkdirSync(path.join(ROOT, "out"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "out/streets.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(`streets: ${segments} segments, ${out.lengthMeters} m, ${out.vertices} vertices -> public/assets/streets.glb`);