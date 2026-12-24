// Tiny static server for the prototype + a sink for rider stuck reports.
// Run: node server.mjs  →  http://localhost:8080

import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PROJECT_ROOT = import.meta.dirname;
const DIST = path.join(PROJECT_ROOT, "dist");
const ROOT = process.env.SITE_ROOT ? path.resolve(process.env.SITE_ROOT) : DIST;
const PORT = Number(process.env.PORT ?? 8080);
const OUT = path.join(PROJECT_ROOT, "out/stuck.json");

if (!fs.existsSync(path.join(ROOT, "index.html"))) {
  console.error(`no site at ${ROOT}; run "npm run build" first`);
  process.exit(1);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (req.method === "POST" && url.pathname === "/api/stuck") {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      try {
        const parsed = JSON.parse(body || "{}");
        fs.writeFileSync(OUT, `${JSON.stringify(parsed, null, 2)}\n`);
        res.writeHead(204);
        res.end();
      } catch (err) {
        res.writeHead(400, { "content-type": "text/plain" });
        res.end(`bad json: ${err.message}`);
      }
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/stuck") {
    fs.readFile(OUT, (err, data) => {
      if (err) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "no stuck report yet" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(data);
    });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "content-type": "text/plain" });
    res.end("method not allowed");
    return;
  }

  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.resolve(ROOT, "." + rel);
  if (!file.startsWith(ROOT)) {
    res.writeHead(403, { "content-type": "text/plain" });
    res.end("forbidden");
    return;
  }

  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end(`not found: ${url.pathname}`);
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    if (req.method === "HEAD") res.end();
    else res.end(data);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Agent-Swarm City: http://localhost:${PORT}`);
  console.log(`sink: POST /api/stuck → ${path.relative(ROOT, OUT)}`);
});