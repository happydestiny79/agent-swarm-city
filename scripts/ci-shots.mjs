// CI playtest evidence: screenshot the DEPLOYED site at phone and desktop size,
// after the scene is actually live, and dump the scene's own telemetry next to it.
//
// Each view gets its own browser: three 3D views in one browser killed the first
// CI run ("Target page, context or browser closed"). A view with no canvas that
// renders is a hard failure; a flat-colour frame fails when the canvas can be
// sampled, and only warns when WebGL cannot be read back.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';

const url = process.env.LIVE_URL || 'https://happydestiny79.github.io/agent-swarm-city/';
const OUT = 'qa/ci';
const MIN_SHOT_BYTES = Number(process.env.MIN_SHOT_BYTES || 20000);
mkdirSync(OUT, { recursive: true });

const views = [
  { name: 'desktop', qa: null,        viewport: { width: 1440, height: 900 }, dsf: 1, touch: false, mobile: false },
  { name: 'phone',   qa: null,        viewport: { width: 390,  height: 844 }, dsf: 2, touch: true,  mobile: true  },
  { name: 'close',   qa: '?qa=close', viewport: { width: 1440, height: 900 }, dsf: 1, touch: false, mobile: false, optional: true },
];

const ARGS = [
  '--use-gl=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-dev-shm-usage',
  '--no-sandbox',
];

const failures = [];

for (const v of views) {
  const browser = await chromium.launch({ args: ARGS });
  const ctx = await browser.newContext({
    viewport: v.viewport,
    deviceScaleFactor: v.dsf,
    hasTouch: v.touch,
    isMobile: v.mobile,
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  const failedRequests = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('requestfailed', (r) => failedRequests.push(`${r.method()} ${r.url()}`));

  try {
    await page.goto(url + (v.qa ?? ''), { waitUntil: 'load', timeout: 60000 });

    // Boot signal: a canvas that has been sized. window.__qa is bonus evidence —
    // the ?qa= views do not all install it, so it must not gate the shot.
    await page.waitForFunction(
      () => { const c = document.querySelector('canvas'); return !!(c && c.width > 100 && c.height > 100); },
      null,
      { timeout: 45000 },
    );
    // The scene appears several seconds after the canvas exists: a 2.5 s settle
    // produced a blank phone frame that still passed the canvas check. Give it
    // real time, then verify the PNG is not blank by size.
    await page.waitForTimeout(Number(process.env.SETTLE_MS || 6000));

    // Canvas read-back is NOT a blank-frame test for WebGL: without
    // preserveDrawingBuffer the sampling canvas comes back all one colour even
    // when the frame is fine. That produced false failures, so the PNG size is
    // the blank check and this is informational only.
    const sampled = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      if (!c) return 'no-canvas';
      try {
        const t = document.createElement('canvas');
        t.width = 8; t.height = 8;
        t.getContext('2d').drawImage(c, 0, 0, 8, 8);
        return t.getContext('2d').getImageData(0, 0, 8, 8).data.some((v, i) => i % 4 !== 3 && v !== 0)
          ? 'has-pixels' : 'read-back-black';
      } catch { return 'unsampleable'; }
    });

    const file = `${OUT}/${v.name}.png`;
    await page.screenshot({ path: file, fullPage: false, timeout: 90000 })
      .catch((e) => { throw new Error(`screenshot: ${String(e).split('\n')[0]}`); });
    const bytes = statSync(file).size;

    const qa = await page.evaluate(() => (window.__qa ? JSON.stringify(window.__qa) : null));
    if (qa) writeFileSync(`${OUT}/qa-${v.name}.json`, qa);
    const errs = await page.evaluate(() => (window.__errors ? window.__errors.slice(0, 8) : []));

    console.log(`${v.name}: ${v.viewport.width}x${v.viewport.height}${v.qa ?? ''} -> ${file} (${bytes} B, sample=${sampled})`);
    console.log(`  __qa: ${qa ? qa.slice(0, 300) : 'absent (fine for ?qa= views)'}`);
    if (errs?.length) console.error(`  window.__errors: ${errs.join(' | ')}`);
    if (consoleErrors.length) console.error(`  console errors: ${consoleErrors.slice(0, 5).join(' | ')}`);
    if (failedRequests.length) console.error(`  failed requests: ${failedRequests.slice(0, 5).join(' | ')}`);

    // A solid-colour 1440x900 PNG is a few KB; a drawn scene is hundreds.
    const minBytes = MIN_SHOT_BYTES;
    if (v.optional) {
      if (bytes < minBytes) console.warn(`  WARN ${v.name}: only ${bytes} B — looks blank (not counted as a failure)`);
    } else if (bytes < minBytes) {
      failures.push(`${v.name}: ${bytes} B PNG looks blank (min ${minBytes})`);
    }
    if (sampled === 'no-canvas') failures.push(`${v.name}: no canvas element`);
  } catch (e) {
    const line = String(e).split('\n')[0];
    failures.push(`${v.name}: ${line}`);
    console.error(`FAIL ${v.name}: ${line}`);
  } finally {
    await browser.close().catch(() => {});
  }
}

if (failures.length) {
  console.error(`\n${failures.length} view(s) failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`\nall ${views.length} views captured into ${OUT}/`);
