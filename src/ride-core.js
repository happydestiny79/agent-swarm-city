// Ride logic: pure, shared by the browser rider and the Node verification sim.
// The rider never patches world meshes. If it gets stuck, it reports stuck.json.

import { distanceToRoads, pointInPolygon } from "./geo.js";

const OFF_ROAD_TOLERANCE = 2.2;

export function createRide({ roads, buildings, route, speed = 7, startDistance = 0 }) {
  if (route.length < 2) throw new Error("route needs at least two points");

  const cum = [0];
  for (let i = 0; i < route.length - 1; i++) {
    cum.push(cum[i] + Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][1] - route[i][1]));
  }
  const length = cum[cum.length - 1];

  function pointAt(d) {
    const dd = Math.max(0, Math.min(length, d));
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= dd) lo = mid;
      else hi = mid;
    }
    const segLen = cum[lo + 1] - cum[lo] || 1;
    const t = (dd - cum[lo]) / segLen;
    return {
      x: route[lo][0] + (route[lo + 1][0] - route[lo][0]) * t,
      z: route[lo][1] + (route[lo + 1][1] - route[lo][1]) * t,
      heading: Math.atan2(route[lo + 1][1] - route[lo][1], route[lo + 1][0] - route[lo][0]),
    };
  }

  function buildingClearance(x, z) {
    let best = Infinity;
    for (const b of buildings) {
      if (pointInPolygon(x, z, b.coords)) return 0;
      // distance to the footprint edges
      const c = b.coords;
      for (let i = 0; i < c.length; i++) {
        const [x1, z1] = c[i];
        const [x2, z2] = c[(i + 1) % c.length];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len2 = dx * dx + dz * dz;
        let t = len2 ? ((x - x1) * dx + (z - z1) * dz) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(x - (x1 + t * dx), z - (z1 + t * dz));
        if (d < best) best = d;
      }
    }
    return best;
  }

  let distance = Math.max(0, Math.min(length, startDistance));
  let stuck = false;
  let reason = null;
  let stuckTimer = 0;
  let elapsed = 0;
  let lastSpeed = 0;
  let minClearance = Infinity;

  const initial = pointAt(distance);
  let state = {
    x: initial.x,
    z: initial.z,
    yaw: initial.heading,
    distance,
    routeLength: length,
    progress: length ? distance / length : 0,
    speed: 0,
    stuck: false,
    reason: null,
    elapsed: 0,
    buildingClearance: buildingClearance(initial.x, initial.z),
    offRoadClearance: distanceToRoads(initial.x, initial.z, roads),
  };
  minClearance = state.buildingClearance;

  function finish() {
    const p = pointAt(distance);
    state = {
      ...state,
      x: p.x,
      z: p.z,
      yaw: p.heading,
      progress: length ? distance / length : 0,
      speed: 0,
      stuck,
      reason,
      buildingClearance: buildingClearance(p.x, p.z),
      offRoadClearance: distanceToRoads(p.x, p.z, roads),
    };
    minClearance = Math.min(minClearance, state.buildingClearance);
    return state;
  }

  function step(dt) {
    if (stuck) return finish();
    elapsed += dt;
    const next = distance + speed * dt;
    const segments = Math.max(1, Math.ceil(Math.abs(next - distance) / 0.5));
    let blocked = null;

    for (let i = 1; i <= segments; i++) {
      const d = distance + ((next - distance) * i) / segments;
      const p = pointAt(d);
      const insideBuilding = buildings.some((b) => pointInPolygon(p.x, p.z, b.coords));
      if (insideBuilding) {
        blocked = { x: p.x, z: p.z, clearance: 0, d };
        break;
      }
      const off = distanceToRoads(p.x, p.z, roads);
      if (off > OFF_ROAD_TOLERANCE) {
        blocked = { x: p.x, z: p.z, clearance: off, d, offRoad: true };
        break;
      }
      minClearance = Math.min(minClearance, buildingClearance(p.x, p.z));
    }

    if (blocked) {
      stuck = true;
      reason = blocked.offRoad ? "off-road" : "building";
      distance = blocked.d;
      state = {
        ...state,
        stuck,
        reason,
        buildingClearance: blocked.clearance,
        offRoadClearance: blocked.offRoad ? blocked.clearance : state.offRoadClearance,
        speed: 0,
      };
      return finish();
    }

    distance = next;
    lastSpeed = speed;
    const p = pointAt(distance);
    state = {
      ...state,
      x: p.x,
      z: p.z,
      yaw: p.heading,
      distance,
      progress: length ? distance / length : 0,
      speed,
      stuck,
      reason,
      elapsed,
      buildingClearance: buildingClearance(p.x, p.z),
      offRoadClearance: distanceToRoads(p.x, p.z, roads),
    };
    minClearance = Math.min(minClearance, state.buildingClearance);
    return state;
  }

  return {
    step,
    reset(start = 0) {
      distance = Math.max(0, Math.min(length, start));
      stuck = false;
      reason = null;
      stuckTimer = 0;
      elapsed = 0;
      const p = pointAt(distance);
      state = {
        x: p.x,
        z: p.z,
        yaw: p.heading,
        distance,
        routeLength: length,
        progress: length ? distance / length : 0,
        speed: 0,
        stuck: false,
        reason: null,
        elapsed: 0,
        buildingClearance: buildingClearance(p.x, p.z),
        offRoadClearance: distanceToRoads(p.x, p.z, roads),
      };
      minClearance = state.buildingClearance;
      return state;
    },
    get state() {
      return state;
    },
    get length() {
      return length;
    },
    diagnostics: () => ({ minClearance, stuck, reason, routeLength: length }),
  };
}