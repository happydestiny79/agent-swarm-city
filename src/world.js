// World step: loads the step outputs and builds the three.js scene.
// The rider is the only module that touches the page entry; this module owns
// the scene, camera, assets, and the follow camera.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const sky = 0x9fc7d8;

function makeTreeGeometry() {
  const trunk = new THREE.CylinderGeometry(0.11, 0.17, 1.4, 5);
  trunk.translate(0, 0.7, 0);
  const crownA = new THREE.ConeGeometry(1.35, 2.3, 6);
  crownA.translate(0, 2.25, 0);
  const crownB = new THREE.ConeGeometry(0.95, 1.9, 6);
  crownB.translate(0, 3.25, 0);
  return mergeGeometries([trunk, crownA, crownB], false);
}

function makeDock(dock) {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b5a47, roughness: 0.9 });
  const topMat = new THREE.MeshStandardMaterial({ color: 0x8b7358, roughness: 0.85 });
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

export async function createWorld(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(sky);
  scene.fog = new THREE.Fog(sky, 450, 1900);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 6000);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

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

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(3200, 4200),
    new THREE.MeshStandardMaterial({ color: 0x8e9b84, roughness: 1.0 })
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
  for (const water of tile.waters) {
    const shape = new THREE.Shape();
    water.coords.forEach(([x, z], i) => {
      if (i === 0) shape.moveTo(x, z);
      else shape.lineTo(x, z);
    });
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.y = 0.012;
    scene.add(mesh);
  }

  const streets = (await loader.loadAsync("assets/streets.glb")).scene;
  streets.name = "streets";
  streets.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = true;
    }
  });
  scene.add(streets);

  const buildings = (await loader.loadAsync("assets/buildings.glb")).scene;
  buildings.name = "buildings";
  buildings.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  scene.add(buildings);

  const treesData = await fetch("assets/trees.json").then((r) => r.json());
  const treeGeo = makeTreeGeometry();
  const treeMat = new THREE.MeshStandardMaterial({ color: 0x3f6b3f, roughness: 0.95 });
  const trees = new THREE.InstancedMesh(treeGeo, treeMat, treesData.rows.length);
  trees.name = "trees";
  const dummy = new THREE.Object3D();
  let seed = 11;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  treesData.rows.forEach((row, i) => {
    dummy.position.set(row.x, 0, row.z);
    const s = 0.85 + rand() * 0.55;
    dummy.scale.setScalar(s);
    dummy.rotation.y = rand() * Math.PI * 2;
    dummy.updateMatrix();
    trees.setMatrixAt(i, dummy.matrix);
  });
  trees.instanceMatrix.needsUpdate = true;
  trees.receiveShadow = true;
  scene.add(trees);

  const docksData = await fetch("assets/docks.placed.json").then((r) => r.json());
  const docks = new THREE.Group();
  docks.name = "docks";
  for (const dock of docksData.docks) docks.add(makeDock(dock));
  scene.add(docks);

  const routeData = await fetch("assets/route.json").then((r) => r.json());
  const routePoints = routeData.route.map(([x, z]) => new THREE.Vector3(x, 0.22, z));
  const routeGeo = new THREE.BufferGeometry().setFromPoints(routePoints);
  const routeLine = new THREE.Line(
    routeGeo,
    new THREE.LineDashedMaterial({ color: 0xffb45e, dashSize: 2.5, gapSize: 2, transparent: true, opacity: 0.85 })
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

  let orbitYaw = 0.72;
  let orbitPitch = 0.72;
  let orbitDist = 340;
  const desired = new THREE.Vector3();
  const follow = new THREE.Vector3(center.x, 0, center.z);
  let snap = true;

  renderer.domElement.addEventListener("pointerdown", (e) => {
    renderer.domElement.setPointerCapture(e.pointerId);
  });
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (!e.buttons) return;
    orbitYaw -= e.movementX * 0.005;
    orbitPitch = Math.min(1.35, Math.max(0.18, orbitPitch + e.movementY * 0.005));
  });
  renderer.domElement.addEventListener("wheel", (e) => {
    e.preventDefault();
    orbitDist = Math.min(1400, Math.max(80, orbitDist * Math.exp(e.deltaY * 0.001)));
  }, { passive: false });

  function updateCamera(dt, target) {
    follow.lerp(target, 1 - Math.exp(-dt * 4.5));
    const sp = Math.sin(orbitPitch);
    desired.set(
      follow.x + Math.cos(orbitYaw) * sp * orbitDist,
      follow.y + Math.cos(orbitPitch) * orbitDist,
      follow.z + Math.sin(orbitYaw) * sp * orbitDist
    );
    if (snap) {
      camera.position.copy(desired);
      snap = false;
    } else {
      camera.position.lerp(desired, 1 - Math.exp(-dt * 5));
    }
    camera.lookAt(follow.x, follow.y + 3, follow.z);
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

  return {
    scene,
    camera,
    renderer,
    center,
    pickMeshes,
    routeLine,
    setGhostVisible(v) {
      routeLine.visible = v;
    },
    updateCamera,
    render(dt, target) {
      updateCamera(dt, target);
      renderer.render(scene, camera);
    },
  };
}