// Phone-viewport screenshots from 4 angles + a contact sheet + headless fps (NOT phone fps).
// Usage: node scripts/shots.mjs [url] [outdir]
import fs from 'node:fs';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:5179/';
const out = process.argv[3] ?? new URL('../shots/', import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(url);
await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
await page.waitForTimeout(1500);

// mid-play town: ~35% of lots, 1-4 taps each, seeded
await page.evaluate(() => {
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const k of window.__toy.lots()) if (rnd() < 0.35) { const n = rnd() < 0.12 ? 7 : 1 + Math.floor(rnd() * 4); for (let i = 0; i < n; i++) window.__toy.tapLot(k); }
});
const houses = await page.evaluate(() => window.__toy.houses());
const towers = await page.evaluate(() => window.__toy.towers());
const backend = await page.evaluate(() => window.__toy.backend);

const views = ['start', 'bridge', 'oldtown', 'kampa'];
const fps = {};
for (const v of views) {
  await page.evaluate((v) => window.__toy.setView(v), v);
  await page.waitForTimeout(2500);
  fps[v] = +(await page.evaluate(() => window.__toy.fps())).toFixed(1);
  await page.screenshot({ path: `${out}${v}.png` });
}
// tap size: adjacent lots in the start view must be >= 28 CSS px apart (a child's fingertip)
await page.evaluate(() => window.__toy.setView('start')); await page.waitForTimeout(800);
const lotPx = await page.evaluate(() => {
  const d = []; for (const k of window.__toy.lots()) { const [b, i, j] = k.split(':'); const n = `${b}:${+i + 1}:${j}`; if (!window.__toy.lots().includes(n)) continue;
    const p = window.__toy.screenOf(k), q = window.__toy.screenOf(n); if (p[2] < 1 && p[0] > 0 && p[0] < 390 && p[1] > 300 && p[1] < 844) d.push(Math.hypot(p[0] - q[0], p[1] - q[1])); if (d.length > 60) break; }
  d.sort((a, b) => a - b); return d[d.length >> 1] ?? 0; });
// a real touch tap on a block must grow a house (proves picking + the street/river guard path)
const before = await page.evaluate(() => window.__toy.houses());
const targets = await page.evaluate(() => window.__toy.lots().filter((k) => !window.__toy.built(k)).map((k) => window.__toy.screenOf(k)).filter(([x, y, z]) => x > 40 && x < 350 && y > 120 && y < 780 && z < 1).slice(0, 400).filter((_, i) => i % 100 === 0));
for (const [x, y] of targets) { await page.touchscreen.tap(x, y); await page.waitForTimeout(150); }
// and a tap on open water must not build anything
const wet = await page.evaluate(() => window.__toy.houses()); const [wx, wy] = await page.evaluate(() => window.__toy.screenOfBoard(30, -120, -1.1)); await page.touchscreen.tap(wx, wy); await page.waitForTimeout(150);
const wetAfter = await page.evaluate(() => window.__toy.houses());
const afterTap = await page.evaluate(() => window.__toy.houses());

const sheet = await browser.newPage({ viewport: { width: 4 * 390 + 5 * 8, height: 844 + 16 + 28 } });
const img = (v) => `data:image/png;base64,${fs.readFileSync(`${out}${v}.png`).toString('base64')}`;
await sheet.setContent(`<body style="margin:0;background:#2b2420;display:flex;gap:8px;padding:8px;font:13px system-ui;color:#eee">${views.map((v) => `<figure style="margin:0"><img src="${img(v)}" width="390" height="844" style="display:block;border-radius:6px"><figcaption>${v} · ${fps[v]} fps headless</figcaption></figure>`).join('')}</body>`);
await sheet.screenshot({ path: `${out}contact-sheet.png` });
await browser.close();
const result = { backend, towers, medianLotPxStart: +lotPx.toFixed(1), waterTapBuilt: wetAfter - wet, tapHousesBefore: before, tapHousesAfter: afterTap, houses, fpsHeadless: fps, errors };
fs.writeFileSync(`${out}result.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
if (towers < 1) { console.error('FAIL: no spires in the seeded town'); process.exitCode = 1; }
if (lotPx < 28) { console.error('FAIL: lots too small to tap in the start view'); process.exitCode = 1; }
if (wetAfter !== wet) { console.error('FAIL: a tap on the river built something'); process.exitCode = 1; }
if (errors.length) { console.error('FAIL: page errors'); process.exitCode = 1; }
if (afterTap <= before) { console.error('FAIL: touch taps did not grow a house'); process.exitCode = 1; }
