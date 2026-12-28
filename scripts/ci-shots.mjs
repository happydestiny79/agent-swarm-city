// CI playtest evidence: screenshot the DEPLOYED site at phone and desktop size,
// after the scene is actually live, and dump the scene's own telemetry next to it.
// Fails if the app never boots, so a blank page cannot pass as evidence.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const url = process.env.LIVE_URL || 'https://happydestiny79.github.io/agent-swarm-city/';
const OUT = 'qa/ci';
mkdirSync(OUT, { recursive: true });

const views = [
  { name: 'desktop', qa: null,          viewport: { width: 1440, height: 900 }, dsf: 1, touch: false, mobile: false },
  { name: 'phone',   qa: null,          viewport: { width: 390,  height: 844 }, dsf: 2, touch: true,  mobile: true  },
  { name: 'close',   qa: '?qa=close',   viewport: { width: 1440, height: 900 }, dsf: 1, touch: false, mobile: false },
];

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
let failed = false;

for (const v of views) {
  const ctx = await browser.newContext({
    viewport: v.viewport,
    deviceScaleFactor: v.dsf,
    hasTouch: v.touch,
    isMobile: v.mobile,
  });
  const page = await ctx.newPage();
  const errors = [];
  const failedRequests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('requestfailed', (r) => failedRequests.push(`${r.method()} ${r.url()}`));

  await page.goto(url + (v.qa ?? ''), { waitUntil: 'load' });

  // The app installs window.__qa once the scene is live — a real boot signal,
  // not a guess based on load order.
  let booted = true;
  try {
    await page.waitForFunction(
      () => !!(window.__qa && window.__qa.camera) &&
            (() => { const c = document.querySelector('canvas'); return !!(c && c.width > 100 && c.height > 100); })(),
      null,
      { timeout: 45000 },
    );
  } catch {
    booted = false;
    failed = true;
    console.error(`FAIL: ${v.name} — the scene never booted (no window.__qa with a sized canvas) within 45s`);
  }
  await page.waitForTimeout(2500);

  await page.screenshot({ path: `${OUT}/${v.name}.png`, fullPage: false });
  const qa = await page.evaluate(() => (window.__qa ? JSON.stringify(window.__qa) : null));
  if (qa) writeFileSync(`${OUT}/qa-${v.name}.json`, qa);
  const errs = await page.evaluate(() => (window.__errors ? window.__errors.slice(0, 8) : []));

  console.log(`${v.name}: ${v.viewport.width}x${v.viewport.height}${v.qa ?? ''} -> ${OUT}/${v.name}.png  booted=${booted}`);
  console.log(`  __qa: ${qa ? qa.slice(0, 400) : 'absent'}`);
  if (errs?.length) console.error(`  window.__errors: ${errs.join(' | ')}`);
  if (errors.length) console.error(`  console errors: ${errors.slice(0, 5).join(' | ')}`);
  if (failedRequests.length) console.error(`  failed requests: ${failedRequests.slice(0, 5).join(' | ')}`);

  await ctx.close();
}

await browser.close();
if (failed) process.exit(1);
