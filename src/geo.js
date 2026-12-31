// Pure world data: geometry helpers, road graph, route, tree rows, dock placements.
// No three.js here so the Node ride sim and the browser share one source of truth.

export const ROAD_WIDTH = {
  motorway: 9, motorway_link: 5, trunk: 8, trunk_link: 5,
  primary: 7, primary_link: 5, secondary: 6, secondary_link: 5,
  tertiary: 5, tertiary_link: 4, residential: 4, unclassified: 4,
  living_street: 3.5, service: 3, cycleway: 2.5, busway: 3.5,
  footway: 1.8, steps: 1.5, pedestrian: 3, corridor: 1.5, path: 1.5, platform: 2,
};

export function roadWidth(className) {
  return ROAD_WIDTH[className] ?? 3;
}

export function pointInPolygon(x, z, coords) {
  let inside = false;
  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    const [xi, zi] = coords[i];
    const [xj, zj] = coords[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function pointInPolygonWithHoles(x, z, coords, holes = []) {
  if (!pointInPolygon(x, z, coords)) return false;
  return !(holes ?? []).some((hole) => pointInPolygon(x, z, hole));
}

export function polygonBounds(coords) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of coords) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

export function segDistancePx(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx;
  const z = az + t * dz;
  return Math.hypot(px - x, pz - z);
}

export function distanceToRoads(x, z, roads, drivableOnly = true) {
  let best = Infinity;
  for (const r of roads) {
    if (drivableOnly && !r.drivable) continue;
    const c = r.coords;
    for (let i = 0; i < c.length - 1; i++) {
      const d = segDistancePx(x, z, c[i][0], c[i][1], c[i + 1][0], c[i + 1][1]);
      if (d < best) best = d;
    }
  }
  return best;
}


export function distanceToPolygon(x, z, coords) {
  if (pointInPolygon(x, z, coords)) return 0;
  let best = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const [x1, z1] = coords[i];
    const [x2, z2] = coords[(i + 1) % coords.length];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len2 = dx * dx + dz * dz;
    let t = len2 ? ((x - x1) * dx + (z - z1) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    best = Math.min(best, Math.hypot(x - (x1 + t * dx), z - (z1 + t * dz)));
  }
  return best;
}

export function buildGraph(roads, buildings = []) {
  const nodes = new Map();
  const nodesById = new Map();
  const edges = [];
  const key = (x, z) => `${x.toFixed(2)},${z.toFixed(2)}`;
  const nodeId = (x, z) => {
    const k = key(x, z);
    const existing = nodes.get(k);
    if (existing) return existing.id;
    const id = `n${nodesById.size}`;
    const node = { id, x, z, edges: [] };
    nodes.set(k, node);
    nodesById.set(id, node);
    return id;
  };

  const edgeBlocked = (x1, z1, x2, z2) => {
    if (!buildings.length) return false;
    const len = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(1, Math.ceil(len / 2));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = x1 + (x2 - x1) * t;
      const z = z1 + (z2 - z1) * t;
      for (const b of buildings) {
        let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
        for (const [bx, bz] of b.coords) {
          if (bx < minX) minX = bx;
          if (bx > maxX) maxX = bx;
          if (bz < minZ) minZ = bz;
          if (bz > maxZ) maxZ = bz;
        }
        if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
        if (distanceToPolygon(x, z, b.coords) < 1.0) return true;
      }
    }
    return false;
  };

  for (const road of roads) {
    const c = road.coords;
    for (let i = 0; i < c.length - 1; i++) {
      const [x1, z1] = c[i];
      const [x2, z2] = c[i + 1];
      const a = nodeId(x1, z1);
      const b = nodeId(x2, z2);
      const length = Math.hypot(x2 - x1, z2 - z1);
      if (length < 0.01) continue;
      const edge = {
        id: `e${edges.length}`,
        from: a,
        to: b,
        length,
        class: road.class,
        drivable: !!road.drivable,
        blocked: edgeBlocked(x1, z1, x2, z2),
        roadId: road.id,
      };
      edges.push(edge);
      nodesById.get(a).edges.push(edge);
      nodesById.get(b).edges.push(edge);
    }
  }
  return { nodes: [...nodesById.values()], edges };
}

export function graphRoute(graph, startKey, maxMeters = 4000) {
  // DFS walk: traverse every drivable edge once, backtrack when stuck, cap by distance.
  // Backtrack distance counts toward the cap so the route does not run past the target.
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const start =
    byId.get(startKey) ??
    graph.nodes.find((n) => `${n.x.toFixed(2)},${n.z.toFixed(2)}` === startKey) ??
    graph.nodes.find((n) => n.edges.some((e) => e.drivable));
  if (!start) return [[0, 0]];

  const seenEdges = new Set();
  const route = [[start.x, start.z]];
  let distance = 0;
  const stack = [start];

  while (stack.length && distance < maxMeters) {
    const cur = stack[stack.length - 1];
    const candidates = cur.edges.filter((e) => e.drivable && !e.blocked && !seenEdges.has(e.id));
    if (candidates.length) {
      // Prefer the branch with the most unseen drivable edges, then the longer
      // edge. This keeps the ride on one long exploration instead of popping
      // into short side streets and backtracking, which is what made the old
      // route spend ~710 m retracing.
      const unvisitedDegree = (node) =>
        node.edges.filter((e) => e.drivable && !e.blocked && !seenEdges.has(e.id)).length;
      candidates.sort((a, b) => {
        const an = byId.get(a.to === cur.id ? a.from : a.to);
        const bn = byId.get(b.to === cur.id ? b.from : b.to);
        return unvisitedDegree(bn) - unvisitedDegree(an) || b.length - a.length;
      });
      const nextEdge = candidates[0];
      seenEdges.add(nextEdge.id);
      const nxt = byId.get(nextEdge.to === cur.id ? nextEdge.from : nextEdge.to);
      if (nxt) {
        distance += nextEdge.length;
        route.push([nxt.x, nxt.z]);
        stack.push(nxt);
      }
    } else {
      stack.pop();
      if (stack.length) {
        const back = stack[stack.length - 1];
        const last = route[route.length - 1];
        const seg = Math.hypot(last[0] - back.x, last[1] - back.z);
        if (seg > 0.01) {
          distance += seg;
          route.push([back.x, back.z]);
        }
      }
    }
  }
  return route.length > 1 ? route : [[start.x, start.z]];
}

export function routeLength(route) {
  let len = 0;
  for (let i = 0; i < route.length - 1; i++) {
    len += Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][1] - route[i][1]);
  }
  return len;
}

export function routeStart(graph, roads) {
  // Prefer a central, high-degree drivable hub and return its node id.
  const drivableNodes = graph.nodes.filter((n) => n.edges.some((e) => e.drivable && !e.blocked));
  if (!drivableNodes.length) return graph.nodes[0]?.id ?? "";
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const n of drivableNodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minZ = Math.min(minZ, n.z);
    maxZ = Math.max(maxZ, n.z);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  let best = null;
  let bestScore = -Infinity;
  for (const n of drivableNodes) {
    const degree = n.edges.filter((e) => e.drivable && !e.blocked).length;
    const roadClass = n.edges.find((e) => e.drivable && !e.blocked)?.class ?? "";
    const classWeight = ["primary", "secondary", "tertiary", "residential"].includes(roadClass) ? 3 : 1;
    const central = 1 - Math.min(1, Math.hypot(n.x - cx, n.z - cz) / (span * 0.6));
    const score = degree * classWeight * (0.5 + central);
    if (score > bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return best ? best.id : drivableNodes[0].id;
}

export function makeTrees(tile, { seed = 7, spacing = 13, offset = 4.5, dedupe = 6 } = {}) {
  const { roads, buildings, waters } = tile;
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const candidates = [];
  const push = (x, z) => {
    if (x < -30 || z < -30 || x > 1800 || z > 3000) return;
    if (waters.some((w) => pointInPolygonWithHoles(x, z, w.coords, w.holes))) return;
    if (buildings.some((b) => pointInPolygon(x, z, b.coords))) return;
    if (candidates.some((c) => Math.hypot(c.x - x, c.z - z) < dedupe)) return;
    candidates.push({ x: +(x + (rand() - 0.5) * 2).toFixed(1), z: +(z + (rand() - 0.5) * 2).toFixed(1) });
  };

  for (const road of roads) {
    const c = road.coords;
    const w = roadWidth(road.class) / 2 + offset;
    for (let i = 0; i < c.length - 1; i++) {
      const [x1, z1] = c[i];
      const [x2, z2] = c[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      const nx = (-dz / len) * w;
      const nz = (dx / len) * w;
      const steps = Math.max(1, Math.floor(len / spacing));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        push(x1 + dx * t + nx, z1 + dz * t + nz);
        push(x1 + dx * t - nx, z1 + dz * t - nz);
      }
    }
  }

  // rows are the candidate rows; instances must equal rows by construction.
  return { rows: candidates, instances: candidates.length, seed, spacing, offset, dedupe };
}

export function makeDocks(tile) {
  const docks = [];
  let i = 0;
  const add = (x, z, rot, w, d, source) => {
    docks.push({ id: `dock_${i++}`, x: +x.toFixed(1), z: +z.toFixed(1), rot: +rot.toFixed(3), w: +w.toFixed(1), d: +d.toFixed(1), source });
  };

  // One platform alongside each pier, offset from its long axis.
  for (const pier of tile.piers) {
    const c = pier.coords;
    if (c.length < 2) continue;
    let cx = 0;
    let cz = 0;
    for (const [x, z] of c) {
      cx += x;
      cz += z;
    }
    cx /= c.length;
    cz /= c.length;
    // Use the pier's bounding box to put a dock just outside the long axis.
    const b = polygonBounds(c);
    const w = Math.max(4, b.maxX - b.minX);
    const d = Math.max(3, b.maxZ - b.minZ);
    const side = (i % 2 === 0 ? 1 : -1);
    add(cx + side * (d / 2 + 3), cz, side * 0.15, Math.max(6, w * 0.7), 5, `pier:${pier.id}`);
  }

  // Mooring rows in water, spaced along each water polygon's bbox edges.
  for (const water of tile.waters) {
    const b = polygonBounds(water.coords);
    const step = 26;
    for (let x = b.minX + 8; x < b.maxX - 4; x += step) {
      for (let z = b.minZ + 8; z < b.maxZ - 4; z += step) {
        if (pointInPolygonWithHoles(x, z, water.coords, water.holes)) add(x, z, Math.atan2(b.maxX - b.minX, b.maxZ - b.minZ), 5, 3, `water:${water.id}`);
      }
    }
  }

  return { docks, count: docks.length };
}