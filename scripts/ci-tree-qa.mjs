// Tree QA metric check: every ?qa=<species> mode must resolve a tree.
// Fails on a null metric, console error, or failed request. Visual captures
// stay with the visual lane; this is the metric gate.
import { chromium } from "playwright";

const url = process.env.LIVE_URL || "http://127.0.0.1:4173/";
const modes = [
  { mode: "bare", species: "tree3" },
  { mode: "young", species: "tree2" },
  { mode: "trees", species: "tree4" },
  { mode: "broadleaf", species: "tree1" },
];
const failures = [];
const ARGS = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage", "--no-sandbox"];
const browser = await chromium.launch({ args: ARGS });
for (const { mode, species } of modes) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  const failed = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("requestfailed", (r) => failed.push(`${r.method()} ${r.url()}`));

  try {
    await page.goto(`${url}?qa=${mode}`, { waitUntil: "load", timeout: 60000 });
    await page.waitForFunction(
      () => { const c = document.querySelector("canvas"); return !!(c && c.width > 100 && c.height > 100); },
      null,
      { timeout: 45000 }
    );
    // __qa.tree is set by setQa("trees", { species }) after the scene boots;
    // wait for the metric to resolve (not just the field existing) so the
    // 2.5 s QA timer and the raycast fallback can't race the read.
    await page.waitForFunction(
      () => window.__qa && window.__qa.tree != null,
      null,
      { timeout: 20000 }
    ).catch(() => {});
    const qa = await page.evaluate(() => {
      const q = window.__qa || {};
      const t = q.tree;
      return {
        mode: q.mode ?? null,
        tree: t ?? null,
        treeName: t?.name ?? t?.species ?? t?.type ?? null,
        position: t?.position ?? null,
        distance: t?.distance ?? null,
      };
    });
    const ok = qa.tree !== null && qa.tree !== undefined;
    if (!ok) {
      failures.push(`${mode} (${species}): __qa.tree is null; qa=${JSON.stringify(qa).slice(0, 400)}`);
    } else {
      console.log(
        `${mode} (${species}): tree ok ${qa.treeName ?? "(no name)"}` +
          (qa.position ? ` pos=${JSON.stringify(qa.position)}` : "") +
          (qa.distance != null ? ` d=${qa.distance}` : "")
      );
    }
    if (errors.length) failures.push(`${mode}: console errors: ${errors.slice(0, 3).join(" | ")}`);
    if (failed.length) failures.push(`${mode}: failed requests: ${failed.slice(0, 3).join(" | ")}`);
  } catch (e) {
    failures.push(`${mode}: ${String(e).split("\n")[0]}`);
  } finally {
    await page.close().catch(() => {});
  }
}
await browser.close().catch(() => {});

if (failures.length) {
  console.error(`\n${failures.length} tree QA check(s) failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("tree QA ok: bare/young/trees/broadleaf all resolve a tree");