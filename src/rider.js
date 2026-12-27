// Rider: robot electric scooter. The only module the page entry imports.
// It drives the shared route, raycasts down/forward, and reports stuck.json.
// It never patches world meshes; if it gets stuck, the fix is elsewhere.

import * as THREE from "three";
import { createRide } from "./ride-core.js";
import { createWorld } from "./world.js";

const DOWN = new THREE.Vector3(0, -1, 0);
const FORWARD = new THREE.Vector3();

function buildScooter() {
  const group = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0xe2603a, roughness: 0.45, metalness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.55, metalness: 0.55 });
  const silver = new THREE.MeshStandardMaterial({ color: 0xb9bdc4, roughness: 0.35, metalness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x9fe8ff,
    emissive: 0x4fd6ff,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const wheelGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.09, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheel = (x, z, r = 0.16) => {
    const m = new THREE.Mesh(wheelGeo, dark);
    m.position.set(x, r, z);
    m.castShadow = true;
    group.add(m);
    return m;
  };
  const frontL = wheel(-0.28, 0.3, 0.16);
  const frontR = wheel(0.28, 0.3, 0.16);
  const rear = wheel(0, -0.32, 0.2);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 1.35), body);
  deck.position.y = 0.28;
  deck.castShadow = true;
  group.add(deck);

  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.85, 0.11), dark);
  stem.position.set(0, 0.76, 0.4);
  stem.rotation.x = -0.12;
  stem.castShadow = true;
  group.add(stem);

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 0.08), silver);
  bar.position.set(0, 1.18, 0.43);
  bar.castShadow = true;
  group.add(bar);

  const light = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xfff3b8, emissive: 0xffd35e, emissiveIntensity: 1.8 })
  );
  light.position.set(0, 0.62, 0.74);
  group.add(light);

  const headLight = new THREE.SpotLight(0xfff1d6, 120, 60, 0.5, 0.6, 1.4);
  headLight.position.set(0, 0.9, 1.0);
  const headTarget = new THREE.Object3D();
  headTarget.position.set(0, 0.1, 7);
  headLight.target = headTarget;
  group.add(headLight, headTarget);

  const tail = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xff5b4a, emissive: 0xff2a1a, emissiveIntensity: 1.4 })
  );
  tail.position.set(0, 0.58, -0.72);
  group.add(tail);

  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.32, 0.36), silver);
  basket.position.set(0, 0.62, 0.8);
  basket.castShadow = true;
  group.add(basket);

  // Robot rider: boxy body, round head, cyan eyes, one antenna.
  const rider = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.24), new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.5 }));
  torso.position.y = 0.66;
  torso.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), new THREE.MeshStandardMaterial({ color: 0xe8ebef, roughness: 0.35 }));
  head.position.set(0, 1.02, -0.08);
  head.castShadow = true;
  const eyeGeo = new THREE.BoxGeometry(0.055, 0.035, 0.02);
  const eyeL = new THREE.Mesh(eyeGeo, glass);
  eyeL.position.set(-0.065, 1.04, 0.075);
  const eyeR = new THREE.Mesh(eyeGeo, glass);
  eyeR.position.set(0.065, 1.04, 0.075);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 6), silver);
  antenna.position.set(0, 1.28, -0.08);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshStandardMaterial({ color: 0xff5b4a, emissive: 0xff3b2a, emissiveIntensity: 1.2 }));
  tip.position.set(0, 1.47, -0.08);
  rider.add(torso, head, eyeL, eyeR, antenna, tip);
  rider.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  group.add(rider);

  group.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true;
  });
  return { group, frontL, frontR, rear };
}

export async function startRide() {
  const [tile, routeData] = await Promise.all([
    fetch("data/tile.json").then((r) => r.json()),
    fetch("assets/route.json").then((r) => r.json()),
  ]);
  const world = await createWorld(document.getElementById("app"));
  const ride = createRide({ roads: tile.roads, buildings: tile.buildings, route: routeData.route, speed: 9 });
  const scooter = buildScooter();
  world.scene.add(scooter.group);

  const ray = new THREE.Raycaster();
  const downOrigin = new THREE.Vector3();
  const fwdOrigin = new THREE.Vector3();

  const $ = (id) => document.getElementById(id);
  const el = {
    state: $("state"),
    speed: $("speed"),
    progress: $("progress"),
    dist: $("dist"),
    down: $("down"),
    fwd: $("fwd"),
    lap: $("lap"),
    route: $("route"),
    warn: $("warn"),
    pause: $("pause"),
    reset: $("reset"),
    view: $("view"),
    time: $("time"),
    ghost: $("ghost"),
    share: $("share"),
    snap: $("snap"),
    quality: $("quality"),
    helpBtn: $("helpBtn"),
    toast: $("toast"),
  };
  const QUALITY_ORDER = ["auto", "performance", "full"];
  const qualityLabel = (mode) => (mode === "auto" ? "Auto" : mode === "performance" ? "Performance" : "Full");

  let paused = false;
  let overview = false;
  let lap = 0;
  const look = new THREE.Vector3();
  let lastPost = 0;
  let stuckPosted = false;
  let last = performance.now();
  let shareBusy = false;
  let toastTimer = 0;

  function rayDown(x, z) {
    downOrigin.set(x, 1.6, z);
    ray.set(downOrigin, DOWN);
    ray.far = 4;
    const hit = ray.intersectObjects(world.pickMeshes, true)[0];
    return hit ? +hit.distance.toFixed(2) : null;
  }

  function rayForward(x, z, yaw) {
    fwdOrigin.set(x, 0.78, z);
    FORWARD.set(Math.sin(yaw), 0, Math.cos(yaw));
    ray.set(fwdOrigin, FORWARD);
    ray.far = 9;
    const hit = ray.intersectObjects(world.pickMeshes, true)[0];
    return hit ? +hit.distance.toFixed(2) : null;
  }

  function payload(st, down, fwd) {
    return {
      ok: !st.stuck,
      stuck: !!st.stuck,
      reason: st.reason ?? null,
      x: +st.x.toFixed(2),
      z: +st.z.toFixed(2),
      yaw: +st.yaw.toFixed(3),
      distance: +st.distance.toFixed(2),
      routeLength: +st.routeLength.toFixed(2),
      progress: +st.progress.toFixed(4),
      speed: st.speed,
      elapsed: +st.elapsed.toFixed(2),
      buildingClearance: +st.buildingClearance.toFixed(3),
      offRoadClearance: +st.offRoadClearance.toFixed(3),
      lap,
      ray: { down, forward: fwd },
      updatedAt: new Date().toISOString(),
    };
  }

  const LOCAL_SINK = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

  async function post(st, down, fwd) {
    if (!LOCAL_SINK) return;
    try {
      const res = await fetch("/api/stuck", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload(st, down, fwd)),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      el.state.textContent = "running (no local sink)";
      console.warn("stuck post failed:", err.message);
    }
  }

  function show(st, down, fwd) {
    el.state.textContent = st.stuck ? "STUCK" : paused ? "paused" : "riding";
    el.state.className = st.stuck ? "value bad" : "value";
    el.speed.textContent = paused ? "0" : (st.speed * 3.6).toFixed(0);
    el.progress.textContent = `${(st.progress * 100).toFixed(1)}%`;
    el.dist.textContent = st.distance.toFixed(0);
    el.down.textContent = down == null ? "–" : `${down} m`;
    el.fwd.textContent = fwd == null ? "clear" : `${fwd} m`;
    el.lap.textContent = String(lap);
    el.route.textContent = `${Math.round(st.routeLength)} m`;
    if (st.stuck) {
      el.warn.hidden = false;
      el.warn.textContent = `stuck: ${st.reason} at ${st.x.toFixed(1)}, ${st.z.toFixed(1)}`;
    } else {
      el.warn.hidden = true;
    }
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 3200);
  }

  function capturePng(wide) {
    const wasOverview = overview;
    if (wide && !overview) {
      overview = true;
      world.setOverview(true);
      el.view.textContent = "Ride view";
    }
    world.setGhostVisible(false);
    const data = world.capture(scooter.group, look).toDataURL("image/png");
    world.setGhostVisible(el.ghost.checked);
    if (wide && !wasOverview) {
      overview = false;
      world.setOverview(false);
      el.view.textContent = "Overview";
    }
    const encoded = data.split(",")[1];
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], `agent-swarm-city-${Date.now()}.png`, { type: "image/png" });
  }

  function downloadFile(file) {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function sharePhoto() {
    if (shareBusy) return;
    shareBusy = true;
    el.share.disabled = true;
    el.snap.disabled = true;
    showToast("Capturing wide shot…");
    try {
      const file = capturePng(true);
      const canShare = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
      if (canShare) {
        try {
          await navigator.share({ files: [file], title: "Agent-Swarm City" });
          showToast("Photo shared");
        } catch (err) {
          if (err && err.name === "AbortError") showToast("Share cancelled");
          else {
            downloadFile(file);
            showToast("Photo saved");
          }
        }
      } else {
        downloadFile(file);
        showToast("Photo saved");
      }
    } catch (err) {
      console.warn("share failed", err);
      showToast("Photo failed — see console");
    } finally {
      el.share.disabled = false;
      el.snap.disabled = false;
      shareBusy = false;
    }
  }

  function snapPhoto() {
    if (shareBusy) return;
    shareBusy = true;
    el.share.disabled = true;
    el.snap.disabled = true;
    showToast("Capturing current view…");
    try {
      downloadFile(capturePng(false));
      showToast("Photo downloaded");
    } catch (err) {
      console.warn("snap failed", err);
      showToast("Photo failed — see console");
    } finally {
      el.share.disabled = false;
      el.snap.disabled = false;
      shareBusy = false;
    }
  }

  el.share.addEventListener("click", sharePhoto);
  el.snap.addEventListener("click", snapPhoto);
  function cycleQuality() {
    const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(world.getLiteMode()) + 1) % QUALITY_ORDER.length];
    const mode = world.setLiteMode(next);
    el.quality.textContent = `Quality: ${qualityLabel(mode)}`;
    showToast(`Quality: ${qualityLabel(mode)}`);
  }
  el.quality.addEventListener("click", cycleQuality);
  el.quality.textContent = `Quality: ${qualityLabel(world.getLiteMode())}`;
  el.helpBtn.addEventListener("click", () => {
    const open = document.getElementById("hud").classList.toggle("help-open");
    el.helpBtn.setAttribute("aria-expanded", String(open));
  });

  el.pause.addEventListener("click", () => {
    paused = !paused;
    el.pause.textContent = paused ? "Resume" : "Pause";
    show(ride.state, null, null);
  });
  el.reset.addEventListener("click", () => {
    ride.reset(0);
    lap = 0;
    stuckPosted = false;
    last = performance.now();
  });
  el.ghost.addEventListener("change", () => world.setGhostVisible(el.ghost.checked));
  const TIME_LABELS = ["Day", "Dusk", "Night"];
  function cycleTime() {
    const next = (world.getTime() + 1) % 3;
    const mode = world.setTime(next);
    el.time.textContent = `Time: ${TIME_LABELS[mode]}`;
    showToast(`Time: ${TIME_LABELS[mode]}`);
  }
  el.time.addEventListener("click", cycleTime);
  el.time.textContent = `Time: ${TIME_LABELS[world.getTime()]}`;
  el.view.addEventListener("click", () => {
    overview = !overview;
    world.setOverview(overview);
    el.view.textContent = overview ? "Ride view" : "Overview";
  });
  world.setOverview(false);

  const qaParam = new URLSearchParams(location.search).get("qa");
  const treeSpecies =
    qaParam === "trees" || qaParam === "palm" ? "tree4" :
    qaParam === "broadleaf" ? "tree1" :
    qaParam === "young" ? "tree2" :
    qaParam === "bare" ? "tree3" : null;
  const qaTreeMode = qaParam === "trees" || qaParam === "palm" || qaParam === "broadleaf" || qaParam === "young" || qaParam === "bare";
  if (qaParam) {
    document.body.classList.add("qa");
    world.setGhostVisible(false);
    if (qaParam === "road") world.setQa("road", { scooter: scooter.group });
    else if (qaParam === "close") world.setQa("close", { scooter: scooter.group });
    else if (qaParam === "overview") {
      world.setOverview(true);
      world.setQa("overview");
    }
    setTimeout(() => {
      if (qaTreeMode) world.setQa("trees", { scooter: scooter.group, species: treeSpecies });
      paused = true;
      el.pause.textContent = "Resume";
      show(ride.state, null, null);
    }, 2500);
  }

  function updateQaMetrics() {
    if (!qaParam) return;
    const st = ride.state;
    const sp = scooter.group.position;
    const cam = world.camera;
    const p = new THREE.Vector3(sp.x, 1, sp.z).project(cam);
    const tree = world.getQaTree ? world.getQaTree() : null;
    const building = world.getQaBuilding ? world.getQaBuilding() : null;
    const buildingTarget = building
      ? new THREE.Vector3(building.edgeMidX + building.nx * 0.5, 4.0, building.edgeMidZ + building.nz * 0.5)
      : null;
    const buildingScreen = buildingTarget ? buildingTarget.project(cam) : null;
    const treeTarget = tree ? new THREE.Vector3(tree.x, tree.height * 0.55, tree.z) : null;
    const treeScreen = treeTarget ? treeTarget.project(cam) : null;
    window.__qa = {
      mode: qaParam,
      camera: {
        position: cam.position.toArray().map((v) => +v.toFixed(2)),
        fov: cam.fov,
      },
      scooter: {
        x: +sp.x.toFixed(2),
        z: +sp.z.toFixed(2),
        yaw: +st.yaw.toFixed(3),
        screen: [+p.x.toFixed(3), +p.y.toFixed(3)],
        inFrame: p.x > -1 && p.x < 1 && p.y > -1 && p.y < 1,
      },
      rays: { down: rayDown(sp.x, sp.z), forward: rayForward(sp.x, sp.z, st.yaw) },
      tree: tree
        ? {
            name: tree.name,
            x: +tree.x.toFixed(2),
            z: +tree.z.toFixed(2),
            height: +tree.height.toFixed(2),
            screen: treeScreen ? [+treeScreen.x.toFixed(3), +treeScreen.y.toFixed(3)] : null,
            distance: treeTarget
              ? +Math.hypot(
                tree.x - cam.position.x,
                tree.height * 0.55 - cam.position.y,
                tree.z - cam.position.z
              ).toFixed(2)
              : null,
          }
        : null,
      building: building
        ? {
            name: building.id,
            height: building.height,
            screen: buildingScreen ? [+buildingScreen.x.toFixed(3), +buildingScreen.y.toFixed(3)] : null,
            distance: buildingTarget ? +buildingTarget.distanceTo(cam.position).toFixed(2) : null,
          }
        : null,
      hudHidden: document.body.classList.contains("qa"),
      errors: window.__errors || [],
    };
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (!paused) {
      let st = ride.step(dt);
      if (st.progress >= 1) {
        lap += 1;
        ride.reset(0);
        st = ride.step(dt);
      }
      const current = ride.state;
      scooter.group.position.set(current.x, 0, current.z);
      scooter.group.rotation.y = current.yaw;
      const spin = -current.distance * 1.6;
      scooter.frontL.rotation.x = spin;
      scooter.frontR.rotation.x = spin;
      scooter.rear.rotation.x = spin;

      look.set(
        current.x + Math.sin(current.yaw) * 1.5,
        0.6,
        current.z + Math.cos(current.yaw) * 8
      );
      const down = rayDown(current.x, current.z);
      const fwd = rayForward(current.x, current.z, current.yaw);
      show(current, down, fwd);

      if (current.stuck) {
        paused = true;
        el.pause.textContent = "Resume";
        if (!stuckPosted) {
          post(current, down, fwd);
          stuckPosted = true;
        }
      } else if (now - lastPost > 2000) {
        post(current, down, fwd);
        lastPost = now;
        stuckPosted = false;
      }
    }

    world.render(dt, scooter.group, look);
    updateQaMetrics();
    requestAnimationFrame(frame);
  }

  show(ride.state, null, null);
  post(ride.state, null, null);
  requestAnimationFrame(frame);
}