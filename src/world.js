// World step: loads the step outputs and builds the three.js scene.
// The rider is the only module that touches the page entry; this module owns
// the scene, camera, assets, and the follow camera.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { roadWidth, pointInPolygon, pointInPolygonWithHoles } from "./geo.js";

const MARK_CLASSES = new Set([
  "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
  "secondary", "secondary_link", "tertiary", "tertiary_link", "residential",
  "unclassified", "living_street", "service",
]);

function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeGrassTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#6d7b5c";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const g = 80 + Math.random() * 60;
    ctx.fillStyle = `rgba(${g - 20}, ${g}, ${g - 45}, ${0.08 + Math.random() * 0.12})`;
    ctx.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(180, 235);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeCloudTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d");
  for (let i = 0; i < 18; i++) {
    const x = 30 + Math.random() * 196;
    const y = 40 + Math.random() * 50;
    const r = 18 + Math.random() * 38;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(255,255,255,0.85)");
    g.addColorStop(0.6, "rgba(255,255,255,0.35)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function colorize(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return geo;
}

function hash01(x, z, seed) {
  const v = Math.sin(x * 12.9898 + z * 78.233 + seed * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

function mergeParts(parts) {
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false);
}

function makeLeafTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 0.4 + Math.random() * 1.8;
    const dark = Math.random() < 0.55;
    const [r0, g0, b0] = dark
      ? [18 + Math.random() * 30, 55 + Math.random() * 50, 30 + Math.random() * 35]
      : [140 + Math.random() * 80, 190 + Math.random() * 60, 90 + Math.random() * 70];
    ctx.fillStyle = `rgba(${r0 | 0},${g0 | 0},${b0 | 0},${0.05 + Math.random() * 0.14})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function treeNoise(x, y, z) {
  return (
    Math.sin(x * 2.1 + y * 1.7 + z * 2.9) * 0.5 +
    Math.sin(x * 4.3 - y * 2.9 + z * 3.7) * 0.3 +
    Math.sin(x * 7.1 + y * 5.3 - z * 6.1) * 0.2
  );
}

function displace(geo, amp, freq = 1) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const d = amp * treeNoise(x * freq, y * freq, z * freq);
    if (nor) {
      const nx = nor.getX(i);
      const ny = nor.getY(i);
      const nz = nor.getZ(i);
      pos.setXYZ(i, x + nx * d, y + ny * d, z + nz * d);
    } else {
      pos.setXYZ(i, x + x * d, y + y * d, z + z * d);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

const TREE_CAM_OFFSET = 5.5;
const TREE_CAM_Y = 2.8;
const TREE_CAM_ANGLE = 0.9; // camera on the sun side so close-ups are lit
const TREE_CAM_FOV = 42;

function makeConiferGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.14, 0.24, 4.8, 8);
  trunk.translate(0, 2.4, 0);
  displace(trunk, 0.035, 1.2);
  parts.push(colorize(trunk, 0x5a4632));
  const layers = [
    [1.95, 2.3, 2.0, 0x1f4d2a],
    [1.65, 2.1, 2.8, 0x24582f],
    [1.35, 1.9, 3.5, 0x2a6335],
    [1.05, 1.6, 4.1, 0x326d3b],
    [0.75, 1.3, 4.6, 0x3a7742],
    [0.45, 1.0, 5.05, 0x42804a],
  ];
  for (const [r, h, y, c] of layers) {
    const cone = new THREE.ConeGeometry(r, h, 9);
    cone.translate(0, y, 0);
    displace(cone, r * 0.07, 2.2);
    parts.push(colorize(cone, c));
  }
  return mergeParts(parts);
}

function makeBroadleafGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.2, 0.3, 4.2, 8);
  trunk.translate(0, 2.1, 0);
  displace(trunk, 0.04, 1.4);
  parts.push(colorize(trunk, 0x5b4636));
  const lobes = [
    [1.75, 0, 4.4, 0, 1.0, 0.85, 1.0, 0x2f6b33],
    [1.4, -1.3, 4.0, 0.45, 0.9, 0.8, 0.9, 0x37743a],
    [1.35, 1.2, 4.1, -0.4, 0.9, 0.8, 0.9, 0x2b6330],
    [1.1, 0.2, 5.05, 0.2, 0.8, 0.7, 0.8, 0x3d7a40],
    [0.85, -0.6, 4.75, -0.75, 0.75, 0.7, 0.75, 0x458147],
  ];
  for (const [r, x, y, z, sx, sy, sz, c] of lobes) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    displace(g, r * 0.11, 2.4);
    parts.push(colorize(g, c));
  }
  return mergeParts(parts);
}

function makeYoungGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.14, 0.24, 3.0, 7);
  trunk.translate(0, 1.5, 0);
  displace(trunk, 0.03, 1.4);
  parts.push(colorize(trunk, 0x5b4636));
  const lobes = [
    [1.15, 0, 3.0, 0, 1.0, 0.85, 1.0, 0x357038],
    [0.95, -0.85, 2.7, 0.3, 0.9, 0.8, 0.9, 0x3d7a40],
    [0.9, 0.85, 2.8, -0.25, 0.9, 0.8, 0.9, 0x2b6330],
    [0.75, -0.2, 3.35, 0.55, 0.8, 0.7, 0.8, 0x458147],
  ];
  for (const [r, x, y, z, sx, sy, sz, c] of lobes) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    displace(g, r * 0.12, 2.6);
    parts.push(colorize(g, c));
  }
  return mergeParts(parts);
}

export function makeBareGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.26, 4.4, 7);
  trunk.translate(0, 2.2, 0);
  displace(trunk, 0.03, 1.3);
  parts.push(colorize(trunk, 0x5a4632));
  for (let i = 0; i < 9; i++) {
    const len = 1.5 + (i % 4) * 0.45;
    const b = new THREE.CylinderGeometry(0.025, 0.055, len, 6);
    b.translate(0, len / 2, 0);
    b.rotateZ((i % 2 ? 1 : -1) * (0.55 + (i % 3) * 0.22));
    b.rotateY(i * 1.15 + 0.4);
    b.translate(0, 3.1, 0);
    displace(b, 0.02, 2.0);
    parts.push(colorize(b, 0x5a4632));
  }
  // Small winter canopy so the bare species is not a trunk-only silhouette.
  const canopy = new THREE.IcosahedronGeometry(1.1, 1);
  canopy.scale(1.25, 0.8, 1.25);
  canopy.translate(0, 4.65, 0);
  displace(canopy, 0.12, 2.2);
  parts.push(colorize(canopy, 0x3d7a40));
  const canopyLow = new THREE.IcosahedronGeometry(0.8, 1);
  canopyLow.scale(1.1, 0.9, 1.1);
  canopyLow.translate(-0.6, 4.35, 0.35);
  displace(canopyLow, 0.1, 2.2);
  parts.push(colorize(canopyLow, 0x458147));
  const canopyHigh = new THREE.IcosahedronGeometry(0.55, 1);
  canopyHigh.scale(1.0, 0.9, 1.0);
  canopyHigh.translate(0.55, 5.0, -0.3);
  displace(canopyHigh, 0.08, 2.2);
  parts.push(colorize(canopyHigh, 0x3d7a40));
  return mergeParts(parts);
}

function makePalmGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.14, 0.24, 8, 7, 12);
  trunk.translate(0, 4, 0);
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i);
    const t = Math.max(0, y / 8);
    tp.setXYZ(
      i,
      tp.getX(i) + Math.sin(t * 2.4) * 0.55 * t,
      y,
      tp.getZ(i) + Math.cos(t * 1.9) * 0.35 * t
    );
  }
  trunk.computeVertexNormals();
  parts.push(colorize(trunk, 0x6b5138));

  const frondCount = 13;
  for (let i = 0; i < frondCount; i++) {
    const a = (i / frondCount) * Math.PI * 2 + 0.35;
    const len = 4.0 + ((i * 37) % 11) * 0.3;
    const width = 0.2 + ((i * 13) % 7) * 0.035;
    const droop = 1.0 + (i % 4) * 0.22;
    const segs = 4;
    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];
    const base = new THREE.Color(0x2f6b33);
    const tint = 0.88 + ((i % 5) * 0.06);
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const along = t * len;
      const w = width * Math.sin(Math.PI * (0.12 + 0.88 * t)) * (1 - t * 0.35);
      const y = 8 - Math.sin(t * Math.PI) * droop * 0.55 - t * droop * 0.75;
      const cx = Math.cos(a) * 0.55 + Math.sin(a) * along;
      const cz = Math.sin(a) * 0.55 + Math.cos(a) * along;
      const sideX = -Math.sin(a) * 0.9;
      const sideZ = Math.cos(a) * 0.9;
      positions.push(cx - sideX * w, y, cz - sideZ * w);
      positions.push(cx + sideX * w, y, cz + sideZ * w);
      uvs.push(t * 2, 0, t * 2, 1);
      const r = base.r * tint;
      const g = base.g * tint;
      const b = base.b * tint;
      colors.push(r, g, b, r, g, b);
      if (s < segs) {
        const b0 = s * 2;
        indices.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3);
      }
    }
    const frond = new THREE.BufferGeometry();
    frond.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    frond.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    frond.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    frond.setIndex(indices);
    frond.computeVertexNormals();
    parts.push(frond);
  }

  for (let i = 0; i < 4; i++) {
    const c = new THREE.IcosahedronGeometry(0.22, 0);
    c.translate(Math.cos(i * 1.7) * 0.55, 7.9, Math.sin(i * 1.7) * 0.55);
    parts.push(colorize(c, 0x6b4a2f));
  }
  return mergeParts(parts);
}

function makeDock(dock) {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b5a47, roughness: 0.9 });
  const topMat = new THREE.MeshStandardMaterial({ color: 0x8b7358, roughness: 0.85 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x5b4b3a, roughness: 0.8 });
  const main = new THREE.Mesh(new THREE.BoxGeometry(dock.w, 0.18, dock.d), wood);
  main.position.y = 0.12;
  const top = new THREE.Mesh(new THREE.BoxGeometry(dock.w - 0.2, 0.08, dock.d - 0.2), topMat);
  top.position.y = 0.27;
  group.add(main, top);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.9, 6), wood);
    piling.position.set(dx * (dock.w / 2 - 0.4), 0.55, dz * (dock.d / 2 - 0.4));
    group.add(piling);
  }
  for (const side of [1, -1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(dock.w, 0.06, 0.06), railMat);
    rail.position.set(0, 1.0, (side * dock.d) / 2 - 0.05);
    group.add(rail);
    for (let x = -dock.w / 2 + 1; x <= dock.w / 2; x += 4) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.06), railMat);
      post.position.set(x, 0.5, (side * dock.d) / 2 - 0.12);
      group.add(post);
    }
  }
  group.position.set(dock.x, 0.04, dock.z);
  group.rotation.y = dock.rot;
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return group;
}

function makeBoat() {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xb8453a, roughness: 0.6 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.8 });
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.8 });
  const hull = new THREE.Mesh(
    new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.5),
    hullMat
  );
  hull.scale.set(4.2, 1.1, 8.5);
  hull.position.y = 0.9;
  hull.castShadow = true;
  hull.receiveShadow = true;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.0, 1.8, 5.0), cabinMat);
  cabin.position.set(0, 2.2, -0.6);
  cabin.castShadow = true;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 7, 6), mastMat);
  mast.position.set(0, 5.0, 0.5);
  mast.castShadow = true;
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(3.4, 0);
  sailShape.lineTo(0, 3.4);
  sailShape.closePath();
  const sailGeo = new THREE.ShapeGeometry(sailShape);
  const sail = new THREE.Mesh(
    sailGeo,
    new THREE.MeshStandardMaterial({ color: 0xf2efe4, roughness: 0.9, side: THREE.DoubleSide })
  );
  sail.position.set(0, 3.4, 0.5);
  sail.castShadow = true;
  group.add(hull, cabin, mast, sail);
  return group;
}

function makeFerry() {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xd9d3c5, roughness: 0.55 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x2f6f8f, roughness: 0.6 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.8 });
  const hull = new THREE.Mesh(
    new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.5),
    hullMat
  );
  hull.scale.set(3.2, 1.2, 6.5);
  hull.position.y = 0.9;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.35, 11.0), trimMat);
  deck.position.y = 1.45;
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(5.0, 2.0, 6.0), cabinMat);
  cabin.position.set(0, 2.9, -0.8);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  group.add(cabin);
  const funnel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.4, 2.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.8 })
  );
  funnel.position.set(0, 4.8, 2.0);
  funnel.castShadow = true;
  group.add(funnel);
  const lightMat = new THREE.MeshStandardMaterial({
    color: 0xffd27a,
    emissive: 0xff9a3c,
    emissiveIntensity: 0.6,
  });
  for (const z of [5.2, -5.2]) {
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 4), lightMat);
    light.position.set(0, 1.6, z);
    group.add(light);
  }
  return group;
}

function makeTug() {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xb85a3a, roughness: 0.6 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.8 });
  const hull = new THREE.Mesh(
    new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.5),
    hullMat
  );
  hull.scale.set(1.9, 1.0, 4.2);
  hull.position.y = 0.8;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 7.0), hullMat);
  deck.position.y = 1.3;
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, 3.0), cabinMat);
  cabin.position.set(0, 2.2, -0.4);
  cabin.castShadow = true;
  group.add(cabin);
  const funnel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 1.6, 6),
    new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.8 })
  );
  funnel.position.set(0, 3.4, 1.2);
  funnel.castShadow = true;
  group.add(funnel);
  return group;
}

function makeBarge() {
  const group = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x8a7a63, roughness: 0.9 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x6f5a45, roughness: 0.95 });
  const cargoMat = new THREE.MeshStandardMaterial({ color: 0x9a8a70, roughness: 0.9 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.8 });
  const hull = new THREE.Mesh(
    new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.5),
    hullMat
  );
  hull.scale.set(4.2, 1.0, 7.5);
  hull.position.y = 0.8;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.3, 14.0), deckMat);
  deck.position.y = 1.4;
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(7.0, 2.2, 12.0), cargoMat);
  cargo.position.set(0, 2.6, 0);
  cargo.castShadow = true;
  cargo.receiveShadow = true;
  group.add(cargo);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.5, 2.5), cabinMat);
  cabin.position.set(0, 3.6, -4.5);
  cabin.castShadow = true;
  group.add(cabin);
  return group;
}

function addRoadMarkings(scene, roads) {
  const dashGeo = new THREE.BoxGeometry(1, 1, 1);
  const groups = { major: [], minor: [] };
  const dummy = new THREE.Object3D();

  for (const road of roads) {
    if (!road.drivable || !MARK_CLASSES.has(road.class)) continue;
    const major = road.class === "motorway" || road.class === "trunk";
    const arr = major ? groups.major : groups.minor;
    for (let i = 0; i < road.coords.length - 1; i++) {
      const [x1, z1] = road.coords[i];
      const [x2, z2] = road.coords[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      const ux = dx / len;
      const uz = dz / len;
      let d = 1.0;
      while (d < len - 1.0) {
        const a = d;
        const b = Math.min(d + 1.8, len - 1.0);
        const mx = x1 + ux * ((a + b) / 2);
        const mz = z1 + uz * ((a + b) / 2);
        dummy.position.set(mx, 0.055, mz);
        dummy.scale.set(0.22, 0.035, b - a);
        dummy.rotation.y = Math.atan2(ux, uz);
        dummy.updateMatrix();
        arr.push(dummy.matrix.clone());
        d = b + 1.6;
      }
    }
  }

  const add = (arr, color) => {
    if (!arr.length) return;
    const mesh = new THREE.InstancedMesh(dashGeo, new THREE.MeshBasicMaterial({ color }), arr.length);
    arr.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = "markings";
    scene.add(mesh);
  };
  add(groups.major, 0xd8bf72);
  add(groups.minor, 0xf0ecdd);
}

function addBuildingWindows(scene, buildings, rand) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.28,
    metalness: 0.35,
    emissive: 0x081015,
  });
  mat.name = "windowGlass";
  const matrices = [];
  const colors = [];
  const frameMatrices = [];
  const sillMatrices = [];
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (const b of buildings) {
    if (b.height < 4 || !b.coords || b.coords.length < 3) continue;
    const pts = b.coords;
    let cx = 0;
    let cz = 0;
    for (const [x, z] of pts) {
      cx += x;
      cz += z;
    }
    cx /= pts.length;
    cz /= pts.length;

    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[(i + 1) % pts.length];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 1.5) continue;
      let nx = dz;
      let nz = -dx;
      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;
      if (nx * (mx - cx) + nz * (mz - cz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      const angle = Math.atan2(nx, nz);

      for (let y = 2.2; y < b.height - 1.0; y += 3.6) {
        for (let d = 1.8; d < len - 1.8; d += 6.5) {
          dummy.position.set(x1 + (dx / len) * d + nx * 0.08, y, z1 + (dz / len) * d + nz * 0.08);
          dummy.scale.set(1.15, 1.55, 0.08);
          dummy.rotation.set(0, angle, 0);
          dummy.updateMatrix();
          matrices.push(dummy.matrix.clone());
          if (rand() < 0.07) tint.setHex(0xffd6a0);
          else tint.setHex(0x1b2630);
          colors.push(tint.r, tint.g, tint.b);
          dummy.position.set(x1 + (dx / len) * d + nx * 0.11, y, z1 + (dz / len) * d + nz * 0.11);
          dummy.scale.set(1.35, 1.85, 0.06);
          dummy.updateMatrix();
          frameMatrices.push(dummy.matrix.clone());
          dummy.position.set(x1 + (dx / len) * d + nx * 0.14, y - 0.92, z1 + (dz / len) * d + nz * 0.14);
          dummy.scale.set(1.55, 0.12, 0.10);
          dummy.updateMatrix();
          sillMatrices.push(dummy.matrix.clone());
        }
      }
    }
  }

  if (!matrices.length) return;
  const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  const c = new THREE.Color();
  matrices.forEach((_, i) => {
    c.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
    mesh.setColorAt(i, c);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const frameMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.85 });
  const sillMat = new THREE.MeshStandardMaterial({ color: 0xc9c2b2, roughness: 0.9 });
  const frameMesh = new THREE.InstancedMesh(geo, frameMat, frameMatrices.length);
  frameMatrices.forEach((m, i) => frameMesh.setMatrixAt(i, m));
  frameMesh.instanceMatrix.needsUpdate = true;
  frameMesh.receiveShadow = true;
  frameMesh.frustumCulled = false;
  frameMesh.name = "windowFrames";
  scene.add(frameMesh);
  const sillMesh = new THREE.InstancedMesh(geo, sillMat, sillMatrices.length);
  sillMatrices.forEach((m, i) => sillMesh.setMatrixAt(i, m));
  sillMesh.instanceMatrix.needsUpdate = true;
  sillMesh.receiveShadow = true;
  sillMesh.frustumCulled = false;
  sillMesh.name = "windowSills";
  scene.add(sillMesh);
}



function makeConcreteTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#b8b4a7";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const g = 150 + Math.random() * 40;
    ctx.fillStyle = `rgba(${g - 18}, ${g - 20}, ${g - 34}, ${0.08 + Math.random() * 0.14})`;
    ctx.fillRect(x, y, 1 + Math.random() * 2.5, 1 + Math.random() * 2.5);
  }
  ctx.strokeStyle = "rgba(92, 88, 78, 0.35)";
  ctx.lineWidth = 2;
  for (const v of [0, 64, 128, 192]) {
    ctx.beginPath();
    ctx.moveTo(v, 0);
    ctx.lineTo(v, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, v);
    ctx.lineTo(256, v);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Concrete/brick-ish surface for walls and roofs. Mostly near-white so the
// per-building vertex colours stay the dominant tint; the noise/lines break up
// the flat, blocky look.
function makeBuildingTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#e8e2d6";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const g = 110 + Math.random() * 90;
    ctx.fillStyle = `rgba(${g - 24}, ${g - 26}, ${g - 40}, ${0.04 + Math.random() * 0.10})`;
    ctx.fillRect(x, y, 1 + Math.random() * 4, 1 + Math.random() * 4);
  }
  ctx.strokeStyle = "rgba(92, 86, 74, 0.16)";
  ctx.lineWidth = 2;
  for (const v of [0, 64, 128, 192, 256, 320, 384, 448]) {
    ctx.beginPath(); ctx.moveTo(v, 0); ctx.lineTo(v, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, v); ctx.lineTo(512, v); ctx.stroke();
  }
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.strokeStyle = `rgba(70, 66, 58, ${0.06 + Math.random() * 0.10})`;
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() * 80 - 40), y + (Math.random() * 80 - 40));
    ctx.stroke();
  }
  // Brick courses: mortar lines and staggered joints, plus subtle brick tints.
  ctx.strokeStyle = "rgba(70, 62, 52, 0.32)";
  ctx.lineWidth = 2;
  for (let y = 0; y < 512; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
  }
  for (let row = 0; row < 16; row++) {
    const offset = (row % 2) * 16;
    for (let x = offset; x < 512; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, row * 32); ctx.lineTo(x, Math.min(512, row * 32 + 32)); ctx.stroke();
    }
  }
  for (let i = 0; i < 80; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillStyle = `rgba(${120 + Math.random() * 50}, ${60 + Math.random() * 40}, ${45 + Math.random() * 30}, ${0.05 + Math.random() * 0.10})`;
    ctx.fillRect(x, y, 12 + Math.random() * 40, 8 + Math.random() * 24);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.22, 0.22);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Dark asphalt base is near-white so the per-class vertex colours stay visible;
// the specks/patches add road-surface detail.
function makeAsphaltTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#e6e2d8";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const g = 80 + Math.random() * 90;
    ctx.fillStyle = `rgba(${g - 20}, ${g - 22}, ${g - 34}, ${0.05 + Math.random() * 0.14})`;
    ctx.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  for (let i = 0; i < 18; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.strokeStyle = `rgba(70, 66, 58, ${0.05 + Math.random() * 0.10})`;
    ctx.lineWidth = 1 + Math.random() * 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() * 120 - 60), y + (Math.random() * 120 - 60));
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function applySurfaceMap(root, tex) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m.map) {
        m.map = tex;
        m.needsUpdate = true;
      }
    }
  });
}

function addSidewalks(scene, roads) {
  const classes = new Set([
    "primary", "primary_link", "secondary", "secondary_link", "tertiary",
    "tertiary_link", "residential", "unclassified", "living_street", "service",
  ]);
  const positions = [];
  const uvs = [];
  const indices = [];
  const curbMatrices = [];
  const curbDummy = new THREE.Object3D();
  let offset = 0;

  for (const road of roads) {
    if (!road.drivable || !classes.has(road.class)) continue;
    const half = (roadWidth(road.class) * 0.92) / 2;
    const sw = 2.2;
    for (let i = 0; i < road.coords.length - 1; i++) {
      const [x1, z1] = road.coords[i];
      const [x2, z2] = road.coords[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const nx = -dz / len;
      const nz = dx / len;
      for (const side of [1, -1]) {
        const inner = half + 0.12;
        const outer = inner + sw;
        const i1x = x1 + nx * inner * side;
        const i1z = z1 + nz * inner * side;
        const i2x = x2 + nx * inner * side;
        const i2z = z2 + nz * inner * side;
        const o1x = x1 + nx * outer * side;
        const o1z = z1 + nz * outer * side;
        const o2x = x2 + nx * outer * side;
        const o2z = z2 + nz * outer * side;
        const base = offset;
        positions.push(i1x, 0.06, i1z, o1x, 0.06, o1z, o2x, 0.06, o2z, i2x, 0.06, i2z);
        uvs.push(i1x / 8, i1z / 8, o1x / 8, o1z / 8, o2x / 8, o2z / 8, i2x / 8, i2z / 8);
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
        offset += 4;

        curbDummy.position.set(
          (x1 + x2) / 2 + nx * (half + 0.05) * side,
          0.045,
          (z1 + z2) / 2 + nz * (half + 0.05) * side
        );
        curbDummy.scale.set(0.16, 0.04, len);
        curbDummy.rotation.y = Math.atan2(dx, dz);
        curbDummy.updateMatrix();
        curbMatrices.push(curbDummy.matrix.clone());
      }
    }
  }

  if (!positions.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      map: makeConcreteTexture(),
      color: 0xffffff,
      roughness: 0.95,
      side: THREE.DoubleSide,
    })
  );
  mesh.name = "sidewalks";
  mesh.receiveShadow = true;
  scene.add(mesh);

  if (curbMatrices.length) {
    const curbs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xcfcabb, roughness: 0.9, map: makeConcreteTexture() }),
      curbMatrices.length
    );
    curbMatrices.forEach((m, i) => curbs.setMatrixAt(i, m));
    curbs.instanceMatrix.needsUpdate = true;
    curbs.name = "curbs";
    curbs.receiveShadow = true;
    curbs.frustumCulled = false;
    scene.add(curbs);
  }
}

function addEdgeLines(scene, roads) {
  const classes = new Set([
    "primary", "primary_link", "secondary", "secondary_link", "tertiary",
    "tertiary_link", "residential", "unclassified", "living_street", "service",
  ]);
  const matrices = [];
  const dummy = new THREE.Object3D();

  for (const road of roads) {
    if (!road.drivable || !classes.has(road.class)) continue;
    const half = (roadWidth(road.class) * 0.92) / 2;
    for (let i = 0; i < road.coords.length - 1; i++) {
      const [x1, z1] = road.coords[i];
      const [x2, z2] = road.coords[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      const nx = -dz / len;
      const nz = dx / len;
      for (const side of [1, -1]) {
        dummy.position.set((x1 + x2) / 2 + nx * half * side, 0.048, (z1 + z2) / 2 + nz * half * side);
        dummy.scale.set(0.14, 0.03, len);
        dummy.rotation.y = Math.atan2(dx, dz);
        dummy.updateMatrix();
        matrices.push(dummy.matrix.clone());
      }
    }
  }

  if (!matrices.length) return;
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xe8e4d8, transparent: true, opacity: 0.75 }),
    matrices.length
  );
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = "edgeLines";
  mesh.frustumCulled = false;
  scene.add(mesh);
}

function addBuildingRoofDetails(scene, buildings, rand) {
  const parapets = [];
  const roof = [];
  const doors = [];
  const roofColors = [];
  const doorColors = [];
  const storefronts = [];
  const awnings = [];
  const canopies = [];
  const antennas = [];
  const tanks = [];
  const antennaLights = [];
  const awningColors = [];
  const canopyColors = [];
  const tankColors = [];
  const signs = [];
  const signColors = [];
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (const b of buildings) {
    if (!b.coords || b.coords.length < 3) continue;
    const pts = b.coords;
    let cx = 0;
    let cz = 0;
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of pts) {
      cx += x;
      cz += z;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    cx /= pts.length;
    cz /= pts.length;

    const edges = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[(i + 1) % pts.length];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 1.0) continue;
      let nx = dz;
      let nz = -dx;
      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;
      if (nx * (mx - cx) + nz * (mz - cz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      edges.push({ x1, z1, x2, z2, dx, dz, len, nx, nz, angle: Math.atan2(dx, dz) });
    }

    for (const e of edges) {
      const mx = (e.x1 + e.x2) / 2;
      const mz = (e.z1 + e.z2) / 2;
      dummy.position.set(mx + e.nx * 0.10, b.height + 0.27, mz + e.nz * 0.10);
      dummy.scale.set(0.30, 0.54, e.len);
      dummy.rotation.set(0, e.angle, 0);
      dummy.updateMatrix();
      parapets.push(dummy.matrix.clone());
    }

    const longest = edges.reduce((a, b) => (b.len > a.len ? b : a), edges[0]);
    if (longest) {
      const doorCount = b.height < 10 ? 2 : 1;
      for (let d = 0; d < doorCount; d++) {
        const t = doorCount === 1 ? 0.5 : 0.3 + d * 0.4;
        const px = longest.x1 + (longest.x2 - longest.x1) * t + longest.nx * 0.12;
        const pz = longest.z1 + (longest.z2 - longest.z1) * t + longest.nz * 0.12;
        dummy.position.set(px, 1.2, pz);
        dummy.scale.set(1.4, 2.4, 0.12);
        dummy.rotation.set(0, Math.atan2(-longest.dz, longest.dx), 0);
        dummy.updateMatrix();
        doors.push(dummy.matrix.clone());
        tint.setHex(rand() < 0.3 ? 0x5a4632 : 0x2a2b2e);
        doorColors.push(tint.r, tint.g, tint.b);
      }
    }

    if (longest && b.height > 5 && b.height < 18 && longest.len > 3) {
      const sw = Math.min(6, Math.max(2.5, longest.len * 0.3));
      const addStorefront = (t) => {
        dummy.position.set(
          longest.x1 + (longest.x2 - longest.x1) * t + longest.nx * 0.10,
          1.5,
          longest.z1 + (longest.z2 - longest.z1) * t + longest.nz * 0.10
        );
        dummy.scale.set(sw, 2.4, 0.12);
        dummy.rotation.set(0, Math.atan2(-longest.dz, longest.dx), 0);
        dummy.updateMatrix();
        storefronts.push(dummy.matrix.clone());
      };
      addStorefront(0.25);
      addStorefront(0.75);

      const awningY = Math.min(3.4, b.height - 0.6);
      dummy.position.set(
        (longest.x1 + longest.x2) / 2 + longest.nx * 0.65,
        awningY,
        (longest.z1 + longest.z2) / 2 + longest.nz * 0.65
      );
      dummy.scale.set(sw + 0.8, 0.14, 1.25);
      dummy.rotation.set(0, Math.atan2(-longest.dz, longest.dx), 0);
      dummy.updateMatrix();
      awnings.push(dummy.matrix.clone());
      tint.setHex([0xc94f3d, 0x2f6f8f, 0xd9a441, 0x5b7d4a, 0xd8d2c4][Math.floor(rand() * 5)]);
      awningColors.push(tint.r, tint.g, tint.b);

      dummy.position.set(
        (longest.x1 + longest.x2) / 2 + longest.nx * 0.75,
        awningY + 0.38,
        (longest.z1 + longest.z2) / 2 + longest.nz * 0.75
      );
      dummy.scale.set(sw + 1.0, 0.28, 0.10);
      dummy.rotation.set(0, Math.atan2(-longest.dz, longest.dx), 0);
      dummy.updateMatrix();
      signs.push(dummy.matrix.clone());
      tint.setHex([0xd94f3d, 0x2f6f8f, 0xd9a441, 0x5b7d4a, 0xe8e2d2][Math.floor(rand() * 5)]);
      signColors.push(tint.r, tint.g, tint.b);

      if (b.height > 8 && longest.len > 4) {
        dummy.position.set(
          (longest.x1 + longest.x2) / 2 + longest.nx * 0.70,
          3.6,
          (longest.z1 + longest.z2) / 2 + longest.nz * 0.70
        );
        dummy.scale.set(3.0, 0.16, 1.4);
        dummy.rotation.set(0, Math.atan2(-longest.dz, longest.dx), 0);
        dummy.updateMatrix();
        canopies.push(dummy.matrix.clone());
        tint.setHex(rand() < 0.5 ? 0x8d887d : 0x6f6a60);
        canopyColors.push(tint.r, tint.g, tint.b);
      }
    }

    if (Math.max(maxX - minX, maxZ - minZ) > 12 || b.height > 18) {
      const units = 1 + Math.floor(rand() * 3);
      for (let u = 0; u < units; u++) {
        const x = minX + 2 + rand() * Math.max(1, maxX - minX - 4);
        const z = minZ + 2 + rand() * Math.max(1, maxZ - minZ - 4);
        if (!pointInPolygon(x, z, pts)) continue;
        const w = 1.5 + rand() * 3.0;
        const d = 1.5 + rand() * 2.5;
        const h = 0.8 + rand() * 1.2;
        dummy.position.set(x, b.height + h / 2, z);
        dummy.scale.set(w, h, d);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.updateMatrix();
        roof.push(dummy.matrix.clone());
        tint.setHex(rand() < 0.5 ? 0x6f7378 : 0x8b8f92);
        roofColors.push(tint.r, tint.g, tint.b);
      }
    }

    if (b.height > 35 && rand() < 0.6) {
      const h = 8 + rand() * 14;
      const x = minX + 2 + rand() * Math.max(1, maxX - minX - 4);
      const z = minZ + 2 + rand() * Math.max(1, maxZ - minZ - 4);
      if (!pointInPolygon(x, z, pts)) continue;
      dummy.position.set(x, b.height + h / 2, z);
      dummy.scale.set(0.12, h, 0.12);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.updateMatrix();
      antennas.push(dummy.matrix.clone());
      dummy.position.set(x, b.height + h + 0.35, z);
      dummy.scale.set(0.42, 0.42, 0.42);
      dummy.updateMatrix();
      antennaLights.push(dummy.matrix.clone());
    }

    if (b.height > 22 && rand() < 0.35) {
      const r = 2 + rand() * 2.5;
      const h = 3 + rand() * 2;
      const x = minX + 2 + rand() * Math.max(1, maxX - minX - 4);
      const z = minZ + 2 + rand() * Math.max(1, maxZ - minZ - 4);
      if (!pointInPolygon(x, z, pts)) continue;
      dummy.position.set(x, b.height + h / 2, z);
      dummy.scale.set(r, h, r);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.updateMatrix();
      tanks.push(dummy.matrix.clone());
      tint.setHex(rand() < 0.5 ? 0xd8d2c4 : 0x9aa0a6);
      tankColors.push(tint.r, tint.g, tint.b);
    }
  }

  const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
  const add = (matrices, colors, material, name, geo = new THREE.BoxGeometry(1, 1, 1)) => {
    if (!matrices.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    if (colors) {
      const c = new THREE.Color();
      matrices.forEach((_, i) => {
        c.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
        mesh.setColorAt(i, c);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };

  add(parapets, null, new THREE.MeshStandardMaterial({ color: 0x8d887d, roughness: 0.95 }), "parapets");
  add(roof, roofColors, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.4 }), "roofUnits");
  add(doors, doorColors, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), "doors");
  add(storefronts, null, new THREE.MeshStandardMaterial({ color: 0x2b3a3e, roughness: 0.15, metalness: 0.2 }), "storefronts");
  add(awnings, awningColors, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), "awnings");
  add(canopies, canopyColors, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), "canopies");
  add(signs, signColors, new THREE.MeshBasicMaterial({ color: 0xffffff }), "signs");
  add(antennas, null, new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.6, metalness: 0.6 }), "antennas", cylGeo);
  add(tanks, tankColors, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), "tanks", cylGeo);
  add(antennaLights, null, new THREE.MeshBasicMaterial({ color: 0xff4444 }), "antennaLights");
}

function makeSunTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,250,225,1)");
  g.addColorStop(0.25, "rgba(255,235,170,0.9)");
  g.addColorStop(1, "rgba(255,220,140,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addFoam(scene, tile, docksData, rand) {
  const matrices = [];
  const dummy = new THREE.Object3D();

  const addEdge = (x1, z1, x2, z2, nx, nz, offset) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.8) return;
    const steps = Math.max(1, Math.floor(len / 8));
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const cx = (x1 + (x2 - x1) * t0 + x1 + (x2 - x1) * t1) / 2 + nx * offset;
      const cz = (z1 + (z2 - z1) * t0 + z1 + (z2 - z1) * t1) / 2 + nz * offset;
      dummy.position.set(cx, 0.045, cz);
      dummy.scale.set((t1 - t0) * len, 0.03, 0.7);
      dummy.rotation.set(0, Math.atan2(dx, dz), 0);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }
  };

  for (const w of tile.waters) {
    const pts = w.coords;
    let cx = 0;
    let cz = 0;
    for (const [x, z] of pts) {
      cx += x;
      cz += z;
    }
    cx /= pts.length;
    cz /= pts.length;
    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[(i + 1) % pts.length];
      let nx = -(z2 - z1);
      let nz = x2 - x1;
      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;
      if (nx * (mx - cx) + nz * (mz - cz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const nl = Math.hypot(nx, nz) || 1;
      addEdge(x1, z1, x2, z2, nx / nl, nz / nl, 0.45);
    }
  }

  for (const dock of docksData.docks) {
    const { x, z, rot, w, d } = dock;
    const corners = [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [w / 2, d / 2],
      [-w / 2, d / 2],
    ].map(([lx, lz]) => [
      x + Math.cos(rot) * lx - Math.sin(rot) * lz,
      z + Math.sin(rot) * lx + Math.cos(rot) * lz,
    ]);
    for (let i = 0; i < corners.length; i++) {
      const [x1, z1] = corners[i];
      const [x2, z2] = corners[(i + 1) % corners.length];
      let nx = -(z2 - z1);
      let nz = x2 - x1;
      const mx = (x1 + x2) / 2;
      const mz = (z1 + z2) / 2;
      if (nx * (mx - x) + nz * (mz - z) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const nl = Math.hypot(nx, nz) || 1;
      addEdge(x1, z1, x2, z2, nx / nl, nz / nl, 0.5);
    }
  }

  if (!matrices.length) return;
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({
      color: 0xf2f6f2,
      transparent: true,
      opacity: 0.55,
      roughness: 0.7,
      depthWrite: false,
    }),
    matrices.length
  );
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.name = "foam";
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}


function addPedestrians(scene, roads, buildings, rand) {
  const classes = new Set([
    "primary", "primary_link", "secondary", "secondary_link", "tertiary",
    "tertiary_link", "residential", "unclassified", "living_street", "service",
  ]);
  const bodyGeo = new THREE.CapsuleGeometry(0.18, 0.72, 4, 8);
  bodyGeo.translate(0, 0.92, 0);
  const headGeo = new THREE.SphereGeometry(0.16, 8, 6);
  headGeo.translate(0, 1.62, 0);
  const bodyMatrices = [];
  const headMatrices = [];
  const bodyColors = [];
  const headColors = [];
  const shirt = [0xd9d2c4, 0x2f6f8f, 0xc94f3d, 0x5b7d4a, 0xd9a441, 0x6b5a47, 0x8b8f92, 0xb8453a];
  const skin = [0xe0b08a, 0xc68b5e, 0x8d5a3b, 0xf0c8a8, 0x5a3a2a];
  const tint = new THREE.Color();
  const dummy = new THREE.Object3D();
  let placed = 0;

  for (const road of roads) {
    if (!road.drivable || !classes.has(road.class)) continue;
    const half = (roadWidth(road.class) * 0.92) / 2;
    for (let i = 0; i < road.coords.length - 1 && placed < 420; i++) {
      const [x1, z1] = road.coords[i];
      const [x2, z2] = road.coords[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const steps = Math.max(1, Math.floor(len / 16));
      for (let st = 0; st < steps && placed < 420; st++) {
        const side = placed % 2 ? 1 : -1;
        const t = (st + 0.5) / steps + (rand() - 0.5) * 0.18;
        const offset = half + 0.8 + rand() * 1.0;
        const x = x1 + dx * t + nx * offset * side;
        const z = z1 + dz * t + nz * offset * side;
        let inBuilding = false;
        for (const b of buildings) {
          if (b.coords && pointInPolygon(x, z, b.coords)) {
            inBuilding = true;
            break;
          }
        }
        if (inBuilding) continue;
        const yaw = Math.atan2(dx, dz) + (side > 0 ? 0 : Math.PI) + (rand() - 0.5) * 0.7;
        const sc = 0.9 + rand() * 0.25;
        dummy.position.set(x, 0, z);
        dummy.rotation.y = yaw;
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        const m = dummy.matrix.clone();
        bodyMatrices.push(m);
        headMatrices.push(m);
        tint.setHex(shirt[Math.floor(rand() * shirt.length)]);
        bodyColors.push(tint.r, tint.g, tint.b);
        tint.setHex(skin[Math.floor(rand() * skin.length)]);
        headColors.push(tint.r, tint.g, tint.b);
        placed++;
      }
    }
  }

  const make = (matrices, colors, material, name, geo) => {
    if (!matrices.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    const c = new THREE.Color();
    matrices.forEach((_, i) => {
      c.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
      mesh.setColorAt(i, c);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };

  make(bodyMatrices, bodyColors, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), "pedestrians", bodyGeo);
  make(headMatrices, headColors, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), "pedestrianHeads", headGeo);
}

function addStreetLights(scene, roads, buildings, rand) {
  const classes = new Set([
    "primary", "secondary", "tertiary", "residential", "unclassified", "living_street",
  ]);
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 4.6, 6);
  poleGeo.translate(0, 2.3, 0);
  const headGeo = new THREE.BoxGeometry(0.42, 0.14, 0.62);
  const poleMatrices = [];
  const headMatrices = [];
  const dummy = new THREE.Object3D();
  let placed = 0;

  for (const road of roads) {
    if (!road.drivable || !classes.has(road.class)) continue;
    const half = (roadWidth(road.class) * 0.92) / 2;
    for (let i = 0; i < road.coords.length - 1 && placed < 700; i++) {
      const [x1, z1] = road.coords[i];
      const [x2, z2] = road.coords[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const steps = Math.max(1, Math.floor(len / 35));
      for (let st = 0; st < steps && placed < 700; st++) {
        const side = (placed + st) % 2 ? 1 : -1;
        const t = (st + 0.5) / steps;
        const offset = half + 1.2;
        const x = x1 + dx * t + nx * offset * side;
        const z = z1 + dz * t + nz * offset * side;
        let inBuilding = false;
        for (const b of buildings) {
          if (b.coords && pointInPolygon(x, z, b.coords)) {
            inBuilding = true;
            break;
          }
        }
        if (inBuilding) continue;
        dummy.position.set(x, 0, z);
        dummy.rotation.y = Math.atan2(dx, dz);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        poleMatrices.push(dummy.matrix.clone());
        dummy.position.y = 4.55;
        dummy.updateMatrix();
        headMatrices.push(dummy.matrix.clone());
        placed++;
      }
    }
  }

  const make = (matrices, geo, material, name) => {
    if (!matrices.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };

  make(poleMatrices, poleGeo, new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.65, metalness: 0.5 }), "streetLights");
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffe2b0,
    emissive: 0xffb45e,
    emissiveIntensity: 0.7,
    roughness: 0.5,
  });
  lampMat.name = "lampGlass";
  make(headMatrices, headGeo, lampMat, "lampHeads");
}

function addBuoys(scene, tile, docksData, rand) {
  const geo = new THREE.ConeGeometry(0.18, 0.9, 6);
  geo.translate(0, 0.45, 0);
  const matrices = [];
  const colors = [];
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (const w of tile.waters) {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of w.coords) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    let attempts = 0;
    while (matrices.length < 80 && attempts < 500) {
      attempts++;
      const x = minX + rand() * (maxX - minX);
      const z = minZ + rand() * (maxZ - minZ);
      if (!pointInPolygonWithHoles(x, z, w.coords, w.holes)) continue;
      let near = false;
      for (const dock of docksData.docks) {
        const dx = x - dock.x;
        const dz = z - dock.z;
        if (dx * dx + dz * dz < Math.pow((dock.w + dock.d) / 2 + 3, 2)) {
          near = true;
          break;
        }
      }
      if (near) continue;
      dummy.position.set(x, 0.55, z);
      dummy.scale.setScalar(0.9 + rand() * 0.5);
      dummy.rotation.y = rand() * Math.PI * 2;
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
      tint.setHex(rand() < 0.5 ? 0xd94f3d : 0x3f8f6a);
      colors.push(tint.r, tint.g, tint.b);
    }
  }

  if (!matrices.length) return;
  const mesh = new THREE.InstancedMesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }),
    matrices.length
  );
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  const c = new THREE.Color();
  matrices.forEach((_, i) => {
    c.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
    mesh.setColorAt(i, c);
  });
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = "buoys";
  mesh.frustumCulled = false;
  scene.add(mesh);
}


function ribbonGeometry(coords, width, y) {
  const pos = [], uv = [], idx = [];
  let offset = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const [x1, z1] = coords[i], [x2, z2] = coords[i + 1];
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = (-dz / len) * (width / 2), nz = (dx / len) * (width / 2);
    const A = [x1 + nx, y, z1 + nz], B = [x1 - nx, y, z1 - nz];
    const C = [x2 + nx, y, z2 + nz], D = [x2 - nx, y, z2 - nz];
    pos.push(...A, ...B, ...C, ...D);
    uv.push(0, 0, len / 4, 0, len / 4, 1, 0, 1);
    idx.push(offset, offset + 2, offset + 1, offset, offset + 3, offset + 2);
    offset += 4;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function addLanduse(scene, tile) {
  const groups = new Map();
  for (const l of tile.landuse ?? []) {
    let geo;
    try {
      const shape = new THREE.Shape();
      l.coords.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, z) : shape.lineTo(x, z)));
      shape.closePath();
      for (const hole of l.holes ?? []) {
        const holePath = new THREE.Path();
        hole.forEach(([x, z], i) => (i === 0 ? holePath.moveTo(x, z) : holePath.lineTo(x, z)));
        holePath.closePath();
        shape.holes.push(holePath);
      }
      geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0.006, 0);
    } catch {
      continue;
    }
    if (!groups.has(l.group)) groups.set(l.group, []);
    groups.get(l.group).push(geo);
  }
  const colors = { green: 0x6f8f5a, urban: 0xa89a86, other: 0x9a9184 };
  for (const [group, geos] of groups) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({ color: colors[group] ?? 0x9a9184, roughness: 1 })
    );
    mesh.receiveShadow = true;
    mesh.name = `landuse-${group}`;
    scene.add(mesh);
  }
}

function addRailways(scene, tile) {
  const ways = tile.railways ?? [];
  if (!ways.length) return;
  const beds = [], rails = [];
  for (const r of ways) {
    beds.push(ribbonGeometry(r.coords, 2.2, 0.035));
    rails.push(ribbonGeometry(r.coords, 0.35, 0.05));
  }
  const add = (geos, color, name) => {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.1 })
    );
    mesh.receiveShadow = true;
    mesh.name = name;
    scene.add(mesh);
  };
  add(beds, 0x4f4d49, "rail-bed");
  add(rails, 0xb9b3a4, "rail-line");
}

const AMENITY_GROUPS = {
  platform: "transit", bus_station: "transit", ferry_terminal: "transit",
  subway_entrance: "transit", taxi: "transit",
  cafe: "food", restaurant: "food", bar: "food", pub: "food",
  fast_food: "food", bakery: "food", butcher: "food", ice_cream: "food",
  confectionery: "food",
  bank: "services", pharmacy: "services", hospital: "services", fuel: "services",
  police: "services", fire_station: "services", townhall: "services",
  library: "services", place_of_worship: "services", community_centre: "services",
  post_office: "services",
  supermarket: "commerce", car: "commerce", car_repair: "commerce",
  bicycle_parking: "commerce", parking: "commerce", parking_entrance: "commerce",
};
const AMENITY_COLORS = {
  transit: 0x3f6fa8, food: 0xc98a3b, services: 0x7d6a8a,
  commerce: 0x7a7f85, other: 0x8a8a8a,
};

function addAmenities(scene, tile) {
  const items = (tile.amenities ?? []).filter((a) => {
    if ((tile.waters ?? []).some((w) => pointInPolygonWithHoles(a.x, a.z, w.coords, w.holes))) return false;
    if ((tile.buildings ?? []).some((b) => pointInPolygon(a.x, a.z, b.coords))) return false;
    return true;
  });
  if (!items.length) return;
  const geo = new THREE.CylinderGeometry(0.16, 0.22, 0.6, 6);
  geo.translate(0, 0.3, 0);
  const mesh = new THREE.InstancedMesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
    items.length
  );
  const dummy = new THREE.Object3D(), color = new THREE.Color();
  items.forEach((a, i) => {
    dummy.position.set(a.x, 0.075, a.z);
    dummy.rotation.y = hash01(a.x, a.z, 7) * Math.PI * 2;
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    const group = AMENITY_GROUPS[a.kind] ?? "other";
    color.setHex(AMENITY_COLORS[group] ?? AMENITY_COLORS.other);
    mesh.setColorAt(i, color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.name = "amenities";
  mesh.frustumCulled = false;
  scene.add(mesh);
}

function addCrosswalks(scene, roads) {
  const classes = new Set([
    "primary", "primary_link", "secondary", "secondary_link", "tertiary",
    "tertiary_link", "residential", "unclassified", "living_street", "service",
  ]);
  const byEndpoint = new Map();
  for (const road of roads) {
    if (!road.drivable || !classes.has(road.class)) continue;
    const pts = road.coords;
    for (const [x, z] of [pts[0], pts[pts.length - 1]]) {
      const k = `${x.toFixed(1)},${z.toFixed(1)}`;
      let e = byEndpoint.get(k);
      if (!e) {
        e = { x, z, roads: [] };
        byEndpoint.set(k, e);
      }
      e.roads.push(road);
    }
  }

  const matrices = [];
  const dummy = new THREE.Object3D();
  for (const e of byEndpoint.values()) {
    if (e.roads.length < 2) continue;
    const sorted = [...e.roads].sort((a, b) => roadWidth(a.class) - roadWidth(b.class));
    const minor = sorted[0];
    const pts = minor.coords;
    if (pts.length < 2) continue;
    let seg = null;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      if (Math.hypot(ax - e.x, az - e.z) < 0.2) seg = { x1: ax, z1: az, x2: bx, z2: bz };
      else if (Math.hypot(bx - e.x, bz - e.z) < 0.2) seg = { x1: bx, z1: bz, x2: ax, z2: az };
    }
    if (!seg) continue;
    const dx = seg.x2 - seg.x1;
    const dz = seg.z2 - seg.z1;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const ddx = dx / len;
    const ddz = dz / len;
    const width = roadWidth(minor.class) * 0.92;
    const start = 1.5;
    const stripes = 5;
    const spacing = 3.4 / stripes;
    for (let i = 0; i < stripes; i++) {
      const t = start + (i + 0.5) * spacing;
      dummy.position.set(e.x + ddx * t, 0.058, e.z + ddz * t);
      dummy.scale.set(0.45, 0.03, width);
      dummy.rotation.y = Math.atan2(-ddz, ddx);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }
  }

  if (!matrices.length) return;
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xf2efe4, roughness: 0.8 }),
    matrices.length
  );
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = "crosswalks";
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}

function addStreetFurniture(scene, roads, buildings, rand) {
  const classes = new Set([
    "primary", "primary_link", "secondary", "secondary_link", "tertiary",
    "tertiary_link", "residential", "unclassified", "living_street", "service",
  ]);
  const box = (w, h, d, x = 0, y = 0, z = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    return g;
  };
  const benchGeo = mergeGeometries([
    box(1.8, 0.12, 0.5, 0, 0.45, 0),
    box(1.8, 0.5, 0.12, 0, 0.75, 0.32),
    box(0.1, 0.45, 0.1, -0.8, 0.225, 0),
    box(0.1, 0.45, 0.1, 0.8, 0.225, 0),
  ], false);
  const busGeo = mergeGeometries([
    box(0.08, 2.4, 0.08, -0.9, 1.2, 0),
    box(0.08, 2.4, 0.08, 0.9, 1.2, 0),
    box(1.8, 0.12, 0.5, 0, 0.45, 0),
    box(1.8, 0.5, 0.12, 0, 0.75, 0.32),
    box(2.2, 0.12, 1.4, 0, 2.6, 0),
    box(2.0, 0.05, 1.2, 0, 2.5, 0),
  ], false);
  const can1 = new THREE.CylinderGeometry(0.28, 0.28, 1.0, 10);
  can1.translate(0, 0.5, 0);
  const can2 = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 10);
  can2.translate(0, 1.04, 0);
  const canGeo = mergeGeometries([can1, can2], false);

  const buckets = { benches: [], busStops: [], trashCans: [] };
  const colors = { benches: [], busStops: [], trashCans: [] };
  const palettes = {
    benches: [0x7a5a42, 0x8b8f92, 0x5b7d4a, 0x6b5a47],
    busStops: [0x3f5b6b, 0x8b8f92, 0xb8453a, 0x5b7d4a],
    trashCans: [0x3f6b4a, 0x4a4d50, 0x8b8f92, 0xb8453a],
  };
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const occupied = [];
  const nearFurniture = (x, z) => occupied.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 16);
  const inside = (x, z) => buildings.some((b) => b.coords && pointInPolygon(x, z, b.coords));

  const addType = (kind, useClasses, step, offset, cap) => {
    let placed = 0;
    let side = 1;
    for (const road of roads) {
      if (!road.drivable || !useClasses.has(road.class)) continue;
      const half = (roadWidth(road.class) * 0.92) / 2;
      for (let i = 0; i < road.coords.length - 1 && placed < cap; i++) {
        const [x1, z1] = road.coords[i];
        const [x2, z2] = road.coords[i + 1];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < step) continue;
        const nx = -dz / len;
        const nz = dx / len;
        const steps = Math.max(1, Math.floor(len / step));
        for (let st = 0; st < steps && placed < cap; st++) {
          side *= -1;
          const t = (st + 0.5) / steps;
          const x = x1 + dx * t + nx * (offset + rand() * 0.35) * side;
          const z = z1 + dz * t + nz * (offset + rand() * 0.35) * side;
          if (inside(x, z) || nearFurniture(x, z)) continue;
          dummy.position.set(x, 0.06, z);
          dummy.rotation.y = Math.atan2(dx, dz);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          buckets[kind].push(dummy.matrix.clone());
          occupied.push({ x, z });
          tint.setHex(palettes[kind][Math.floor(rand() * palettes[kind].length)]);
          colors[kind].push(tint.r, tint.g, tint.b);
          placed++;
        }
      }
    }
  };

  addType("benches", classes, 45, 1.4, 160);
  addType("busStops", new Set(["primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link"]), 35, 1.5, 60);
  addType("trashCans", classes, 40, 1.6, 160);

  const make = (arr, colArr, geo, material, name) => {
    if (!arr.length) return;
    const mesh = new THREE.InstancedMesh(geo, material, arr.length);
    arr.forEach((m, i) => mesh.setMatrixAt(i, m));
    const c = new THREE.Color();
    arr.forEach((_, i) => {
      c.setRGB(colArr[i * 3], colArr[i * 3 + 1], colArr[i * 3 + 2]);
      mesh.setColorAt(i, c);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };

  make(buckets.benches, colors.benches, benchGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), "benches");
  make(buckets.busStops, colors.busStops, busGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), "busStops");
  make(buckets.trashCans, colors.trashCans, canGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), "trashCans");
}

function addManholes(scene, roads, rand) {
  const geo = new THREE.CylinderGeometry(0.35, 0.35, 0.04, 12);
  geo.translate(0, 0.02, 0);
  const matrices = [];
  const dummy = new THREE.Object3D();
  let placed = 0;

  for (const road of roads) {
    if (!road.drivable) continue;
    for (let i = 0; i < road.coords.length - 1 && placed < 250; i++) {
      const [x1, z1] = road.coords[i];
      const [x2, z2] = road.coords[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;
      const steps = Math.max(1, Math.floor(len / 35));
      for (let st = 0; st < steps && placed < 250; st++) {
        const t = (st + 0.5) / steps;
        dummy.position.set(x1 + dx * t, 0.04, z1 + dz * t);
        dummy.scale.setScalar(1);
        dummy.rotation.y = rand() * Math.PI * 2;
        dummy.updateMatrix();
        matrices.push(dummy.matrix.clone());
        placed++;
      }
    }
  }

  if (!matrices.length) return;
  const mesh = new THREE.InstancedMesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.9 }),
    matrices.length
  );
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = "manholes";
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}

function addTraffic(scene, roads, rand) {
  const group = new THREE.Group();
  group.name = "traffic";
  const vehicles = [];
  const wheelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.1, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.9 });
  const makeCar = () => {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2f3a44, roughness: 0.4, metalness: 0.4 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fc7ff, roughness: 0.15, metalness: 0.5, emissive: 0x0a1a22 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 0.9), bodyMat);
    body.position.y = 0.65;
    g.add(body);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.45, 0.8), glassMat);
    cabin.position.set(0, 1.15, 0);
    g.add(cabin);
    for (const [x, z] of [[-0.72, -0.38], [0.72, -0.38], [-0.72, 0.38], [0.72, 0.38]]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(x, 0.22, z);
      g.add(w);
    }
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfff3b8, emissive: 0xffd35e, emissiveIntensity: 1.2 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0xff5b4a, emissive: 0xff2a1a, emissiveIntensity: 1.2 });
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.06), headMat);
    hl.position.set(0, 0.72, 0.47);
    g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.06), tailMat);
    tl.position.set(0, 0.72, -0.47);
    g.add(tl);
    return g;
  };
  const makeScooter = () => {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.5 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.6 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 1.2), bodyMat);
    deck.position.y = 0.42;
    g.add(deck);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), dark);
    stem.position.set(0, 0.9, 0.35);
    g.add(stem);
    const wheelGeo2 = new THREE.CylinderGeometry(0.16, 0.16, 0.08, 12);
    wheelGeo2.rotateZ(Math.PI / 2);
    for (const z of [-0.45, 0.45]) {
      const w = new THREE.Mesh(wheelGeo2, dark);
      w.position.set(0, 0.16, z);
      g.add(w);
    }
    return g;
  };
  const pointAt = (road, t) => {
    const pts = road.coords;
    if (!pts || pts.length < 2) return null;
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 1e-6) continue;
      segs.push({ x1, z1, x2, z2, len, start: total });
      total += len;
    }
    if (!segs.length) return null;
    const d = (((t % 1) + 1) % 1) * total;
    for (const seg of segs) {
      if (d <= seg.start + seg.len || seg === segs[segs.length - 1]) {
        const k = Math.max(0, Math.min(1, (d - seg.start) / seg.len));
        return {
          x: seg.x1 + (seg.x2 - seg.x1) * k,
          z: seg.z1 + (seg.z2 - seg.z1) * k,
          angle: Math.atan2(seg.x2 - seg.x1, seg.z2 - seg.z1),
        };
      }
    }
    return null;
  };
  const candidates = roads.filter((r) => r.drivable !== false && r.coords && r.coords.length > 1);
  const addVehicle = (road, type, t, speed, offset, lane, parked) => {
    const p = pointAt(road, t);
    if (!p) return;
    const mesh = type === "car" ? makeCar() : makeScooter();
    const side = lane === 0 ? 1 : -1;
    const off = (0.55 + Math.abs(offset) * 0.9) * side;
    mesh.position.set(p.x + Math.cos(p.angle + Math.PI / 2) * off, 0.22, p.z + Math.sin(p.angle + Math.PI / 2) * off);
    mesh.rotation.y = p.angle;
    group.add(mesh);
    vehicles.push({ mesh, road, t, speed, offset, lane, parked, type });
  };
  for (let i = 0; i < 18; i++) {
    const road = candidates[Math.floor(rand() * candidates.length)];
    if (!road) break;
    const lane = i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2;
    addVehicle(road, "car", rand(), 0.2 + rand() * 0.6, rand() * 2.5, lane, i % 4 === 0);
  }
  for (let i = 0; i < 12; i++) {
    const road = candidates[Math.floor(rand() * candidates.length)];
    if (!road) break;
    addVehicle(road, "scooter", rand(), 0.5 + rand() * 1.1, rand() * 2.2, i % 2, false);
  }
  scene.add(group);
  return { group, vehicles, pointAt };
}

export async function createWorld(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdce2d4);
  scene.fog = new THREE.Fog(0xd8dfd2, 500, 2200);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 6000);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(3000, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x5f9fc4) },
        uBottom: { value: new THREE.Color(0xdce2d4) },
      },
      vertexShader: "varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "varying vec3 vPos; uniform vec3 uTop; uniform vec3 uBottom; void main(){ float h = normalize(vPos).y; vec3 c = mix(uBottom, uTop, smoothstep(-0.08, 0.55, h)); gl_FragColor = vec4(c, 1.0); }",
    })
  );
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  const cloudTexture = makeCloudTexture();
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.SpriteMaterial({
      map: cloudTexture,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      fog: false,
    });
    const sp = new THREE.Sprite(mat);
    const a = Math.random() * Math.PI * 2;
    const r = 700 + Math.random() * 900;
    sp.position.set(Math.cos(a) * r, 260 + Math.random() * 220, Math.sin(a) * r);
    const s = 260 + Math.random() * 320;
    sp.scale.set(s, s * 0.45, 1);
    scene.add(sp);
  }

  const hemi = new THREE.HemisphereLight(0xdfeaf2, 0x6b6a55, 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.1);
  sun.position.set(220, 360, 180);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -280;
  sun.shadow.camera.right = 280;
  sun.shadow.camera.top = 280;
  sun.shadow.camera.bottom = -280;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 900;
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0x9fc7ff, 0.4);
  fill.position.set(-250, 180, -200);
  scene.add(fill);
  const sunSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeSunTexture(),
      color: 0xfff3d0,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      fog: false,
    })
  );
  sunSprite.scale.set(180, 180, 1);
  sunSprite.name = "sun";
  scene.add(sunSprite);
  const moonSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: makeSunTexture(),
      color: 0xfff4d0,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      fog: false,
    })
  );
  moonSprite.scale.set(140, 140, 1);
  moonSprite.name = "moon";
  moonSprite.visible = false;
  scene.add(moonSprite);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(3200, 4200),
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: makeGrassTexture(), roughness: 1.0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const tile = await fetch("data/tile.json").then((r) => r.json());
  const loader = new GLTFLoader();

  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x4f7f8f,
    roughness: 0.25,
    metalness: 0.05,
    transparent: true,
    opacity: 0.88,
  });
  let waterTime = 0;
  for (const water of tile.waters) {
    const shape = new THREE.Shape();
    water.coords.forEach(([x, z], i) => {
      if (i === 0) shape.moveTo(x, z);
      else shape.lineTo(x, z);
    });
    shape.closePath();
    for (const hole of water.holes ?? []) {
      const holePath = new THREE.Path();
      hole.forEach(([x, z], i) => (i === 0 ? holePath.moveTo(x, z) : holePath.lineTo(x, z)));
      holePath.closePath();
      shape.holes.push(holePath);
    }
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.y = 0.012;
    scene.add(mesh);
  }

  let timeMode = 0;
  function applyTime() {
    const day = timeMode === 0;
    const dusk = timeMode === 1;
    const night = timeMode === 2;
    sun.color.set(day ? 0xfff0d8 : dusk ? 0xffb45e : 0x9fc7ff);
    sun.intensity = day ? 2.1 : dusk ? 1.1 : 0.25;
    sun.position.set(day ? 220 : -180, day ? 360 : dusk ? 120 : 80, 180);
    hemi.color.set(day ? 0xdfeaf2 : dusk ? 0x8a7a86 : 0x2a3a55);
    hemi.groundColor.set(day ? 0x6b6a55 : dusk ? 0x4a3a3a : 0x0b1424);
    hemi.intensity = day ? 0.85 : dusk ? 0.45 : 0.25;
    fill.intensity = day ? 0.4 : dusk ? 0.3 : 0.4;
    waterMat.color.set(day ? 0x4f7f8f : dusk ? 0x3f5f6f : 0x1b2b3a);
    waterMat.opacity = day ? 0.88 : dusk ? 0.9 : 0.95;
    skyDome.material.uniforms.uTop.value.set(day ? 0x5f9fc4 : dusk ? 0x2b4a6b : 0x0b1424);
    skyDome.material.uniforms.uBottom.value.set(day ? 0xdce2d4 : dusk ? 0xd9a06a : 0x1b2b3a);
    sunSprite.visible = day || dusk;
    sunSprite.material.color.set(day ? 0xfff3d0 : 0xffb45e);
    moonSprite.visible = night;
    scene.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.name === "windowGlass") {
          m.emissive.set(night ? 0xffd6a0 : dusk ? 0xffb45e : 0x081015);
          m.emissiveIntensity = night ? 0.8 : dusk ? 0.25 : 0;
        }
        if (m.name === "lampGlass") {
          m.emissive.set(0xffb45e);
          m.emissiveIntensity = night ? 1.6 : dusk ? 1.0 : 0.7;
        }
      }
    });
  }
  function setTime(mode) {
    timeMode = mode === 1 || mode === 2 ? mode : 0;
    applyTime();
    return timeMode;
  }
  function getTime() {
    return timeMode;
  }
  applyTime();

  const streets = (await loader.loadAsync("assets/streets.glb")).scene;
  streets.name = "streets";
  streets.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = true;
    }
  });
  scene.add(streets);

  addLanduse(scene, tile);

  const buildings = (await loader.loadAsync("assets/buildings.glb")).scene;
  buildings.name = "buildings";
  buildings.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  scene.add(buildings);
  applySurfaceMap(streets, makeAsphaltTexture());
  applySurfaceMap(buildings, makeBuildingTexture());
  addBuildingWindows(scene, tile.buildings, makeRandom(777));
  addBuildingRoofDetails(scene, tile.buildings, makeRandom(4242));

  addRoadMarkings(scene, tile.roads);
  addSidewalks(scene, tile.roads);
  addEdgeLines(scene, tile.roads);
  addRailways(scene, tile);
  addPedestrians(scene, tile.roads, tile.buildings, makeRandom(31415));
  addStreetLights(scene, tile.roads, tile.buildings, makeRandom(2718));
  addCrosswalks(scene, tile.roads);
  addStreetFurniture(scene, tile.roads, tile.buildings, makeRandom(606));
  addManholes(scene, tile.roads, makeRandom(5150));
  addAmenities(scene, tile);
  const traffic = addTraffic(scene, tile.roads, makeRandom(2024));

  const treesData = await fetch("assets/trees.json").then((r) => r.json());
  const rand = makeRandom(11);
  const dummy = new THREE.Object3D();
  const species = [
    { geo: makePalmGeometry(), scale: [0.9, 1.4], name: "tree4", leaves: true },
    { geo: makeBroadleafGeometry(), scale: [0.9, 1.5], name: "tree1", leaves: true },
    { geo: makeYoungGeometry(), scale: [0.7, 1.1], name: "tree2", leaves: true },
    { geo: makeBareGeometry(), scale: [0.8, 1.4], name: "tree3", leaves: false },
  ];
  const buckets = species.map(() => []);
  const tints = species.map(() => []);
  const treeMeshes = [];
  for (const row of treesData.rows) {
    dummy.position.set(row.x, 0, row.z);
    const h = hash01(row.x, row.z, 17);
    const idx = h < 0.55 ? 0 : h < 0.78 ? 1 : h < 0.90 ? 2 : 3;
    const sp = species[idx];
    const s = sp.scale[0] + rand() * (sp.scale[1] - sp.scale[0]);
    dummy.scale.setScalar(s);
    dummy.rotation.y = rand() * Math.PI * 2;
    dummy.updateMatrix();
    buckets[idx].push(dummy.matrix.clone());
    const tr = 0.9 + rand() * 0.12;
    const tg = 0.92 + rand() * 0.1;
    const tb = 0.78 + rand() * 0.12;
    tints[idx].push(tr, tg, tb);
  }

  const leafTexture = makeLeafTexture();
  const makeTree = (matrices, tintsArr, geo, name, leaves) => {
    if (!matrices.length) return;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      vertexColors: true,
      map: leaves ? leafTexture : null,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    const c = new THREE.Color();
    matrices.forEach((_, i) => {
      c.setRGB(tintsArr[i * 3], tintsArr[i * 3 + 1], tintsArr[i * 3 + 2]);
      mesh.setColorAt(i, c);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.frustumCulled = false;
    scene.add(mesh);
    treeMeshes.push(mesh);
  };
  species.forEach((sp, i) => makeTree(buckets[i], tints[i], sp.geo, sp.name, sp.leaves));

  const docksData = await fetch("assets/docks.placed.json").then((r) => r.json());
  const docks = new THREE.Group();
  docks.name = "docks";
  for (const dock of docksData.docks) docks.add(makeDock(dock));
  scene.add(docks);

  const boats = new THREE.Group();
  boats.name = "boats";
  const vesselMakers = { sail: makeBoat, ferry: makeFerry, tug: makeTug, barge: makeBarge };
  const vesselTypes = ["sail", "ferry", "tug", "barge"];
  docksData.docks.slice(0, 16).forEach((dock, i) => {
    const type = vesselTypes[i % vesselTypes.length];
    const boat = vesselMakers[type]();
    boat.userData.vessel = type;
    const side = i % 2 ? 1 : -1;
    const off = dock.w / 2 + 3.5;
    const lx = side * off;
    boat.position.set(
      dock.x + Math.cos(dock.rot) * lx,
      0.12,
      dock.z + Math.sin(dock.rot) * lx
    );
    boat.rotation.y = dock.rot + (side > 0 ? 0 : Math.PI);
    boat.scale.setScalar(0.8 + (i % 3) * 0.15);
    boats.add(boat);
  });
  scene.add(boats);
  window.__detailCounts = {
    landuse: tile.landuse?.length ?? 0,
    railway: tile.railways?.length ?? 0,
    amenities: tile.amenities?.length ?? 0,
    vessels: boats.children.length,
    landuseMeshes: ["landuse-green", "landuse-urban", "landuse-other"].filter(
      (n) => scene.getObjectByName(n)
    ).length,
    railMeshes: ["rail-bed", "rail-line"].filter((n) => scene.getObjectByName(n)).length,
    amenitiesMesh: scene.getObjectByName("amenities") ? 1 : 0,
    waterHoles: (tile.waters ?? []).reduce((n, w) => n + (w.holes?.length ?? 0), 0),
    landuseHoles: (tile.landuse ?? []).reduce((n, l) => n + (l.holes?.length ?? 0), 0),
  };
  addFoam(scene, tile, docksData, makeRandom(99));
  addBuoys(scene, tile, docksData, makeRandom(808));

  const routeData = await fetch("assets/route.json").then((r) => r.json());
  const routePoints = routeData.route.map(([x, z]) => new THREE.Vector3(x, 0.09, z));
  const routeGeo = new THREE.BufferGeometry().setFromPoints(routePoints);
  const routeLine = new THREE.Line(
    routeGeo,
    new THREE.LineDashedMaterial({ color: 0xffb45e, dashSize: 1.8, gapSize: 1.2, transparent: true, opacity: 0.9 })
  );
  routeLine.computeLineDistances();
  routeLine.name = "route";
  scene.add(routeLine);

  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  const grow = (x, z) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  };
  for (const b of tile.buildings) for (const [x, z] of b.coords) grow(x, z);
  for (const r of tile.roads) for (const [x, z] of r.coords) grow(x, z);
  const center = new THREE.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2);

  let orbitYaw = 0.0;
  let orbitPitch = 1.1;
  let orbitPitchGoal = 1.1;
  let orbitDist = 14;
  let orbitDistGoal = 14;
  const camRay = new THREE.Raycaster();
  const follow = new THREE.Vector3(routePoints[0].x, 0, routePoints[0].z);
  const desired = new THREE.Vector3();
  let snap = true;
  let qaMode = null;
  let qaScooter = null;
  let qaTree = null;
  let qaBuilding = null;

  const pointers = new Map();
  let pinchStart = 0;
  let pinching = false;
  const clampDistance = (v) => Math.min(1400, Math.max(12, v));
  renderer.domElement.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    renderer.domElement.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
      pinching = pinchStart > 0;
    } else {
      pinching = false;
    }
  });
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinching && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchStart > 0 && d > 0) orbitDistGoal = clampDistance(orbitDistGoal * (pinchStart / d));
      return;
    }
    if (pointers.size !== 1) return;
    orbitYaw -= (e.clientX - prev.x) * 0.005;
    orbitPitchGoal = Math.min(1.35, Math.max(0.18, orbitPitchGoal + (e.clientY - prev.y) * 0.005));
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinching = false;
    if (pointers.size === 1) pinchStart = 0;
  };
  renderer.domElement.addEventListener("pointerup", endPointer);
  renderer.domElement.addEventListener("pointercancel", endPointer);
  renderer.domElement.addEventListener("wheel", (e) => {
    e.preventDefault();
    orbitDistGoal = clampDistance(orbitDistGoal * Math.exp(e.deltaY * 0.001));
  }, { passive: false });

  function setOverview(v) {
    orbitDistGoal = v ? 340 : 14;
    orbitPitchGoal = v ? 0.9 : 1.1;
    orbitDist = orbitDistGoal;
    orbitPitch = orbitPitchGoal;
    snap = true;
  }

  function updateCamera(dt, target, look) {
    const followPos = target.isObject3D ? target.position : target;
    const yaw = target.isObject3D ? target.rotation.y : 0;
    follow.lerp(followPos, 1 - Math.exp(-dt * 4.5));
    orbitDist += (orbitDistGoal - orbitDist) * (1 - Math.exp(-dt * 6));
    orbitPitch += (orbitPitchGoal - orbitPitch) * (1 - Math.exp(-dt * 6));
    const horizontal = orbitDist * Math.sin(orbitPitch);
    const height = orbitDist * Math.cos(orbitPitch);
    const azimuth = yaw + Math.PI + orbitYaw;
    desired.set(
      follow.x + Math.sin(azimuth) * horizontal,
      follow.y + height,
      follow.z + Math.cos(azimuth) * horizontal
    );
    if (orbitDist < 80) {
      const origin = new THREE.Vector3(followPos.x, 1, followPos.z);
      const dir = desired.clone().sub(origin);
      const dist = dir.length();
      dir.normalize();
      camRay.set(origin, dir);
      camRay.far = dist;
      const hit = camRay.intersectObjects(pickMeshes, true)[0];
      if (hit && hit.distance < dist - 1.0) {
        desired.copy(origin).addScaledVector(dir, Math.max(4, hit.distance - 1.2));
        desired.y = Math.max(1.5, desired.y);
      }
    }
    if (snap) {
      camera.position.copy(desired);
      snap = false;
    } else {
      camera.position.lerp(desired, 1 - Math.exp(-dt * 5));
    }
    const lookAt = look || followPos;
    camera.lookAt(lookAt.x, lookAt.y + 1.0, lookAt.z);

    sun.position.set(follow.x + 240, 420, follow.z + 200);
    sunSprite.position.copy(sun.position);
    sun.target.position.set(follow.x, 0, follow.z);
    sun.target.updateMatrixWorld();
    sun.shadow.camera.left = -160;
    sun.shadow.camera.right = 160;
    sun.shadow.camera.top = 160;
    sun.shadow.camera.bottom = -160;
    sun.shadow.camera.updateProjectionMatrix();

    skyDome.position.copy(camera.position);

    if (qaMode === "road" && qaScooter) {
      const pos = qaScooter.position;
      const yaw = qaScooter.rotation.y;
      const desired = new THREE.Vector3(pos.x - Math.sin(yaw) * 7, 2.0, pos.z - Math.cos(yaw) * 7);
      const lookAt = new THREE.Vector3(pos.x + Math.sin(yaw) * 26, 1.2, pos.z + Math.cos(yaw) * 26);
      const origin = new THREE.Vector3(pos.x, 1.2, pos.z);
      const dir = desired.clone().sub(origin);
      const dist = dir.length();
      dir.normalize();
      camRay.set(origin, dir);
      camRay.far = dist;
      const hit = camRay.intersectObjects(pickMeshes, true)[0];
      if (hit && hit.distance < dist - 1.0) {
        desired.copy(origin).addScaledVector(dir, Math.max(4, hit.distance - 1.2));
        desired.y = Math.max(1.8, desired.y);
      }
      camera.fov = 65;
      camera.updateProjectionMatrix();
      camera.position.copy(desired);
      camera.lookAt(lookAt);
    } else if (qaMode === "trees" && qaTree) {
      const c = qaTree;
      const camPos = new THREE.Vector3(
        c.x + Math.cos(TREE_CAM_ANGLE) * (c.camDist || TREE_CAM_OFFSET),
        TREE_CAM_Y,
        c.z + Math.sin(TREE_CAM_ANGLE) * (c.camDist || TREE_CAM_OFFSET)
      );
      const lookAt = new THREE.Vector3(c.x, c.height * 0.55, c.z);
      camera.fov = TREE_CAM_FOV;
      camera.updateProjectionMatrix();
      camera.position.copy(camPos);
      camera.lookAt(lookAt);
    } else if (qaMode === "close" && qaBuilding) {
      const b = qaBuilding;
      camera.fov = 50;
      camera.updateProjectionMatrix();
      camera.position.set(b.edgeMidX + b.nx * 12, 3.2, b.edgeMidZ + b.nz * 12);
      camera.lookAt(b.edgeMidX + b.nx * 0.5, 4.0, b.edgeMidZ + b.nz * 0.5);
    } else if (qaMode === "overview") {
      camera.fov = 48;
      camera.updateProjectionMatrix();
    }
  }

  const TREE_HEIGHT = { tree1: 5.0, tree2: 3.4, tree3: 5.5, tree4: 9.0 };

  function findTreeNear(x, z, maxDist = 1000, species = null) {
    const candidates = [];
    for (const mesh of treeMeshes) {
      const name = mesh.name;
      if (species && name !== species) continue;
      for (let i = 0; i < mesh.count; i++) {
        const m = new THREE.Matrix4();
        mesh.getMatrixAt(i, m);
        const p = new THREE.Vector3();
        const q = new THREE.Quaternion();
        const s = new THREE.Vector3();
        m.decompose(p, q, s);
        const d = Math.hypot(p.x - x, p.z - z);
        if (d > maxDist) continue;
        candidates.push({
          x: p.x,
          z: p.z,
          scale: s.x,
          name,
          height: (TREE_HEIGHT[name] || 5) * s.x,
          camDist: Math.max(3.6, Math.min(7.5, ((TREE_HEIGHT[name] || 5) * s.x) * 0.85)),
          d,
        });
      }
    }
    candidates.sort((a, b) => a.d - b.d);
    const ray = new THREE.Raycaster();
    for (const c of candidates) {
      const offset = new THREE.Vector3(
        Math.cos(TREE_CAM_ANGLE) * c.camDist,
        0,
        Math.sin(TREE_CAM_ANGLE) * c.camDist
      );
      const camPos = new THREE.Vector3(c.x + offset.x, TREE_CAM_Y, c.z + offset.z);
      const target = new THREE.Vector3(c.x, c.height * 0.55, c.z);
      ray.set(camPos, target.sub(camPos).normalize());
      ray.far = camPos.distanceTo(target) - 0.6;
      if (!ray.intersectObjects(pickMeshes, true)[0]) return c;
    }
    return candidates[0] || null;
  }

  function findBuildingClose() {
    let best = null;
    for (const b of tile.buildings) {
      if (!b.coords || b.coords.length < 3) continue;
      const pts = b.coords;
      let area = 0;
      for (let i = 0; i < pts.length; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[(i + 1) % pts.length];
        area += x1 * z2 - x2 * z1;
      }
      area = Math.abs(area) / 2;
      const score = area * Math.max(1, b.height);
      if (!best || score > best.score) {
        let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
        for (const [x, z] of pts) {
          minX = Math.min(minX, x);
          minZ = Math.min(minZ, z);
          maxX = Math.max(maxX, x);
          maxZ = Math.max(maxZ, z);
        }
        let longest = null;
        for (let i = 0; i < pts.length; i++) {
          const [x1, z1] = pts[i];
          const [x2, z2] = pts[(i + 1) % pts.length];
          const dx = x2 - x1;
          const dz = z2 - z1;
          const len = Math.hypot(dx, dz);
          if (len < 1.0) continue;
          let nx = dz;
          let nz = -dx;
          const mx = (x1 + x2) / 2;
          const mz = (z1 + z2) / 2;
          const ccx = (minX + maxX) / 2;
          const ccz = (minZ + maxZ) / 2;
          if (nx * (mx - ccx) + nz * (mz - ccz) < 0) {
            nx = -nx;
            nz = -nz;
          }
          const nl = Math.hypot(nx, nz) || 1;
          nx /= nl;
          nz /= nl;
          if (!longest || len > longest.len) longest = { x1, z1, x2, z2, len, nx, nz };
        }
        best = {
          id: b.id,
          height: b.height,
          area,
          score,
          x: (minX + maxX) / 2,
          z: (minZ + maxZ) / 2,
          nx: longest?.nx ?? 0,
          nz: longest?.nz ?? 0,
          edgeMidX: longest ? (longest.x1 + longest.x2) / 2 : (minX + maxX) / 2,
          edgeMidZ: longest ? (longest.z1 + longest.z2) / 2 : (minZ + maxZ) / 2,
          edgeLen: longest?.len ?? 0,
        };
      }
    }
    return best;
  }

  function setQa(mode, opts = {}) {
    qaMode = mode;
    qaScooter = opts.scooter || null;
    if (mode === "trees") {
      if (qaScooter) qaScooter.visible = false;
      qaTree = findTreeNear(
        qaScooter?.position?.x ?? 0,
        qaScooter?.position?.z ?? 0,
        // Tree QA modes need the whole tile: species away from the scooter
        // (>1000 m, and even >5000 m) returned null before, so bare/trees
        // had no metric. 20 km covers the tile/route envelope.
        20000,
        opts.species || null
      );
    }
    if (mode === "close") {
      qaBuilding = findBuildingClose();
      if (qaScooter) qaScooter.visible = false;
    }
    if (mode === "overview") setOverview(true);
  }

  function getQaTree() {
    return qaTree;
  }

  function getQaBuilding() {
    return qaBuilding;
  }

  function resize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener("resize", resize);

  const pickMeshes = [];
  pickMeshes.push(streets, buildings);
  buildings.traverse((o) => {
    if (o.isMesh) pickMeshes.push(o);
  });
  docks.traverse((o) => {
    if (o.isMesh) pickMeshes.push(o);
  });

  const params = new URLSearchParams(location.search);
  const QA = params.has("qa");
  const liteParam = params.has("lite");
  const QUALITY_KEY = "agent-swarm-city:quality";
  const KEEP_LITE = new Set([
    "storefronts", "awnings", "canopies", "antennas", "tanks", "antennaLights",
    "pedestrians", "pedestrianHeads", "streetLights", "lampHeads", "buoys",
    "curbs", "edgeLines", "foam", "signs", "crosswalks",
    "benches", "busStops", "trashCans", "manholes", "markings",
  ]);
  function detectLowEnd() {
    const cores = navigator.hardwareConcurrency || 8;
    const memory = navigator.deviceMemory || 8;
    const coarse = window.matchMedia?.("(pointer: coarse)").matches;
    return cores <= 4 || memory <= 4 || (coarse && (cores <= 6 || memory <= 4));
  }
  function readQualityMode() {
    if (QA) return "full";
    if (liteParam) return "performance";
    let saved = null;
    try { saved = localStorage.getItem(QUALITY_KEY); } catch {}
    if (saved === "performance" || saved === "full") return saved;
    return detectLowEnd() ? "performance" : "full";
  }
  let liteMode = readQualityMode();
  function applyLite() {
    const full = liteMode === "full" || (liteMode === "auto" && !detectLowEnd()) || QA;
    if (full) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      scene.traverse((o) => {
        if (o.isInstancedMesh) o.visible = true;
        if (o.isLight) o.castShadow = true;
        if (o.material) {
          o.material.castShadow = true;
          o.material.receiveShadow = true;
        }
      });
      return;
    }
    renderer.setPixelRatio(0.5);
    renderer.shadowMap.enabled = false;
    const hideLayer = (o) => o.isInstancedMesh && !o.name.startsWith("tree") && !KEEP_LITE.has(o.name);
    scene.traverse((o) => {
      if (hideLayer(o)) o.visible = false;
      if (o.isLight) o.castShadow = false;
      if (o.material) {
        o.material.castShadow = false;
        o.material.receiveShadow = false;
      }
    });
  }
  function setLiteMode(mode) {
    if (mode !== "auto" && mode !== "performance" && mode !== "full") return liteMode;
    liteMode = mode;
    try { localStorage.setItem(QUALITY_KEY, mode); } catch {}
    applyLite();
    return liteMode;
  }
  function getLiteMode() {
    return liteMode;
  }
  applyLite();

  return {
    scene,
    camera,
    renderer,
    center,
    pickMeshes,
    routeLine,
    setOverview,
    setQa,
    getQaTree,
    getQaBuilding,
    setGhostVisible(v) {
      routeLine.visible = v;
    },
    setLiteMode,
    getLiteMode,
    capture(target, look) {
      updateCamera(0, target, look);
      renderer.render(scene, camera);
      return renderer.domElement;
    },
    updateCamera,
    setTime,
    getTime,
    render(dt, target, look) {
      updateCamera(dt, target, look);
      waterTime += dt;
      waterMat.color.setRGB(
        0x4f / 255 + Math.sin(waterTime * 0.7) * 0.01,
        0x7f / 255,
        0x8f / 255 + Math.cos(waterTime * 0.5) * 0.01
      );
      boats.children.forEach((b, i) => {
        b.position.y = 0.12 + Math.sin(waterTime * 0.9 + i * 1.7) * 0.07;
        b.rotation.z = Math.sin(waterTime * 0.6 + i) * 0.012;
        b.rotation.x = Math.cos(waterTime * 0.7 + i * 1.3) * 0.01;
      });
      traffic.vehicles.forEach((v) => {
        if (v.parked) return;
        v.t += v.speed * dt;
        if (v.t > 1) v.t -= 1;
        const p = traffic.pointAt(v.road, v.t);
        if (!p) return;
        const side = v.lane === 0 ? 1 : -1;
        const off = (0.55 + Math.abs(v.offset) * 0.9) * side;
        v.mesh.position.set(p.x + Math.cos(p.angle + Math.PI / 2) * off, 0.22, p.z + Math.sin(p.angle + Math.PI / 2) * off);
        v.mesh.rotation.y = p.angle;
      });
      renderer.render(scene, camera);
    },
  };
}