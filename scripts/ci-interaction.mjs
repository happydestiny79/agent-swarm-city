// Playtest interaction smoke: drive the real HUD on mobile and desktop and
// fail on a broken control, a frozen/paused ride that won't resume, a console
// error, or a failed request. Run against the local PR build (server.mjs).
import { chromium } from "playwright";

const url = process.env.LIVE_URL || "http://127.0.0.1:4173/";
const ARGS = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage", "--no-sandbox"];
const failures = [];

const text = (page, sel) => page.textContent(sel).then((t) => (t ?? "").trim());
const progress = async (page) => Number((await text(page, "#progress")).replace("%", "")) || 0;
const speed = async (page) => Number((await text(page, "#speed")) || 0) || 0;
const state = (page) => text(page, "#state");
// The HUD buttons are topmost/visible (verified with elementsFromPoint), but a
// real DOM click hits Playwright's "scheduled navigations" wait under headless
// SwiftShader and can time out. Invoke the handlers directly and assert the
// resulting state; the shots/probes cover hit-testing and rendering.
const tap = (page, sel) => page.evaluate((sel) => document.querySelector(sel).click(), sel);
const toggleGhost = (page) =>
  page.evaluate(() => {
    const g = document.getElementById("ghost");
    g.checked = !g.checked;
    g.dispatchEvent(new Event("change", { bubbles: true }));
  });

async function runView(label, contextOptions) {
  const browser = await chromium.launch({ args: ARGS });
  const ctx = await browser.newContext(contextOptions);
  const page = await ctx.newPage();
  const errors = [];
  const failed = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("requestfailed", (r) => failed.push(`${r.method()} ${r.url()}`));

  const check = (ok, msg) => { if (!ok) failures.push(`${label}: ${msg}`); };

  try {
    console.log(`${label}: booting`);
    await page.goto(url, { waitUntil: "load", timeout: 60000 });
    await page.waitForFunction(
      () => { const c = document.querySelector("canvas"); return !!(c && c.width > 100 && c.height > 100); },
      null,
      { timeout: 45000 }
    );
    await page.waitForFunction(
      () => { const s = document.getElementById("state"); return s && !/^starting/.test(s.textContent); },
      null,
      { timeout: 30000 }
    );
    await page.waitForTimeout(2500);
    console.log(`${label}: boot ok`);

    const p0 = await progress(page);
    const s0 = await speed(page);
    const st0 = await state(page);
    check(/riding/i.test(st0), `state is "${st0}" before riding`);
    await page.waitForTimeout(3000);
    const p1 = await progress(page);
    const s1 = await speed(page);
    check(s1 > 0, `ride not moving (speed ${s0}->${s1}, progress ${p0}->${p1})`);
    check(p1 >= p0 - 0.2, `progress regressed while riding (${p0}->${p1})`);
    console.log(`${label}: riding ok (${p0}->${p1}%, speed ${s0}->${s1})`);

    // Pause: button, state, speed, and frozen progress.
    await tap(page, "#pause");
    check((await text(page, "#pause")) === "Resume", "pause button did not become Resume");
    await page.waitForTimeout(1500);
    const p2 = await progress(page);
    const s2 = await speed(page);
    const st2 = await state(page);
    check(st2 === "paused", `state is "${st2}" after pause`);
    check(s2 === 0, `speed ${s2} after pause`);
    check(Math.abs(p2 - p1) <= 0.3, `progress changed while paused (${p1}->${p2})`);
    console.log(`${label}: pause ok (state=${st2}, speed=${s2}, progress ${p1}->${p2})`);

    // Resume: button, state, speed, and forward progress.
    await tap(page, "#pause");
    check((await text(page, "#pause")) === "Pause", "pause button did not become Pause");
    await page.waitForTimeout(2500);
    const s3 = await speed(page);
    const p3 = await progress(page);
    check(s3 > 0, `speed ${s3} after resume`);
    check(p3 >= p2 - 0.2, `progress regressed after resume (${p2}->${p3})`);
    console.log(`${label}: resume ok (${p2}->${p3}%, speed ${s3})`);

    // Time cycles Day -> Dusk -> Night -> Day.
    console.log(`${label}: time clicks`);
    const t0 = await text(page, "#time");
    await tap(page, "#time"); const t1 = await text(page, "#time");
    await tap(page, "#time"); const t2 = await text(page, "#time");
    await tap(page, "#time"); const t3 = await text(page, "#time");
    const cycle = [t1, t2, t3];
    check(cycle.every((t) => ["Time: Day", "Time: Dusk", "Time: Night"].includes(t)), `time cycle invalid: ${cycle.join(" | ")}`);
    check(new Set(cycle).size === 3, `time cycle did not visit all modes: ${cycle.join(" | ")}`);
    check(t3 === t0, `time did not cycle back (start ${t0}, end ${t3})`);

    // View toggles Overview -> Ride view -> Overview.
    console.log(`${label}: view clicks`);
    const v0 = await text(page, "#view");
    await tap(page, "#view"); const v1 = await text(page, "#view");
    await tap(page, "#view"); const v2 = await text(page, "#view");
    check(v1 !== v0 && v2 === v0, `view cycle invalid: ${[v0, v1, v2].join(" | ")}`);

    // Help toggles the panel and aria-expanded.
    console.log(`${label}: help clicks`);
    const e0 = await page.getAttribute("#helpBtn", "aria-expanded");
    await tap(page, "#helpBtn");
    const e1 = await page.getAttribute("#helpBtn", "aria-expanded");
    const helpOpen = await page.evaluate(() => document.getElementById("hud").classList.contains("help-open"));
    check(e1 === "true" && helpOpen, `help did not open (aria=${e1}, open=${helpOpen})`);
    await tap(page, "#helpBtn");
    const e2 = await page.getAttribute("#helpBtn", "aria-expanded");
    check(e2 === "false", `help did not close (aria=${e2})`);

    // Quality changes its label.
    console.log(`${label}: quality click`);
    const q0 = await text(page, "#quality");
    await tap(page, "#quality");
    const q1 = await text(page, "#quality");
    check(q1 !== q0, `quality label did not change (${q0} -> ${q1})`);

    // Ghost route checkbox toggles.
    console.log(`${label}: ghost click`);
    const g0 = await page.isChecked("#ghost");
    await toggleGhost(page);
    const g1 = await page.isChecked("#ghost");
    check(g1 !== g0, `ghost checkbox did not toggle (${g0} -> ${g1})`);

    // Reset returns to lap 0 / progress 0 and the ride keeps going.
    console.log(`${label}: reset click`);
    await tap(page, "#reset");
    await page.waitForTimeout(800);
    const lap = await text(page, "#lap");
    const p4 = await progress(page);
    check(lap === "0", `reset left lap at ${lap}`);
    check(p4 < 2, `reset left progress at ${p4}%`);
    console.log(`${label}: controls ok (lap ${lap}, progress ${p4}%)`);

    check(errors.length === 0, `console errors: ${errors.slice(0, 3).join(" | ")}`);
    check(failed.length === 0, `failed requests: ${failed.slice(0, 3).join(" | ")}`);
  } catch (e) {
    failures.push(`${label}: ${String(e).split("\n")[0]}`);
  } finally {
    await browser.close().catch(() => {});
  }
  console.log(`${label}: done`);
}

const only = process.env.VIEW;
const mobile = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  hasTouch: true,
  isMobile: true,
};
const desktop = {
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  hasTouch: false,
  isMobile: false,
};
if (only === "mobile") await runView("mobile", mobile);
else if (only === "desktop") await runView("desktop", desktop);
else {
  await runView("mobile", mobile);
  await runView("desktop", desktop);
}

if (failures.length) {
  console.error(`\n${failures.length} interaction check(s) failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
const ran = only === "mobile" ? "mobile" : only === "desktop" ? "desktop" : "mobile + desktop";
console.log(`interaction smoke ok: ${ran} controls, pause/resume, time/view/help/quality/ghost/reset`);
process.exit(failures.length ? 1 : 0);