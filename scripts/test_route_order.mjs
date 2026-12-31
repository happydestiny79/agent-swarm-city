// Regression test for the route ordering in src/geo.js.
//
// The graph is a hub with two short side streets and one long onward chain.
// The old first-unvisited-edge order dives into the side streets and backtracks;
// the degree-first order takes the long chain and never retraces inside the cap.
import assert from "node:assert/strict";
import { graphRoute } from "../src/geo.js";

function buildGraph() {
  const nodes = [];
  const edges = [];
  let counter = 0;
  const node = (x, z) => {
    const n = { id: `n${counter++}`, x, z, edges: [] };
    nodes.push(n);
    return n;
  };
  const edge = (a, b, length) => {
    const e = {
      id: `e${counter++}`,
      from: a.id,
      to: b.id,
      length,
      class: "residential",
      drivable: true,
      blocked: false,
      roadId: "test",
    };
    a.edges.push(e);
    b.edges.push(e);
    edges.push(e);
    return e;
  };

  const hub = node(0, 0);
  const side1 = node(20, 0);
  const side2 = node(0, 20);
  // Short side streets first, so the old first-unvisited order enters them
  // and backtracks before the long chain.
  edge(hub, side1, 20);
  edge(hub, side2, 20);
  let prev = hub;
  for (let i = 0; i < 6; i += 1) {
    const next = node((i + 1) * 100, 0);
    edge(prev, next, 100);
    prev = next;
  }
  return { nodes, edges, start: hub.id };
}

function segmentKey(a, b) {
  return [`${a[0].toFixed(2)},${a[1].toFixed(2)}`, `${b[0].toFixed(2)},${b[1].toFixed(2)}`]
    .sort()
    .join("~");
}

function metrics(points) {
  const seen = new Set();
  let repeats = 0;
  let backtrackM = 0;
  let maxRun = 0;
  let run = 0;
  for (let i = 1; i < points.length; i += 1) {
    const k = segmentKey(points[i - 1], points[i]);
    const m = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    if (seen.has(k)) {
      repeats += 1;
      backtrackM += m;
      run += 1;
      maxRun = Math.max(maxRun, run);
    } else {
      run = 0;
    }
    seen.add(k);
  }
  return { points: points.length, repeats, backtrackM, maxRun };
}

// Historical first-unvisited-edge walk, kept as the baseline this test guards.
function oldRoute(graph, startKey, maxMeters) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const start = byId.get(startKey) ?? graph.nodes[0];
  const seenEdges = new Set();
  const route = [[start.x, start.z]];
  let distance = 0;
  const stack = [start];
  while (stack.length && distance < maxMeters) {
    const cur = stack[stack.length - 1];
    const nextEdge = cur.edges.find((e) => e.drivable && !e.blocked && !seenEdges.has(e.id));
    if (nextEdge) {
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
  return route;
}

const graph = buildGraph();
const cap = 250;
const old = oldRoute(graph, graph.start, cap);
const fresh = graphRoute(graph, graph.start, cap);
const oldM = metrics(old);
const newM = metrics(fresh);

console.log(`old: ${JSON.stringify(oldM)}`);
console.log(`new: ${JSON.stringify(newM)}`);

assert.ok(oldM.backtrackM > 0, "old order should retrace the side streets");
assert.equal(newM.backtrackM, 0, "degree-first order should not retrace the synthetic hub");
assert.ok(newM.backtrackM < oldM.backtrackM, "new order should backtrack less than the old order");
assert.ok(fresh.length > 2, "route should contain multiple points");
console.log("route order test ok");