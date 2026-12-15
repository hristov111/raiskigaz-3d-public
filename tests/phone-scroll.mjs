// Does the text stay put while a phone's address bar folds and unfolds?
//   PREVIEW_URL=http://127.0.0.1:4322/ node tests/phone-scroll.mjs
// Plays the worst case: a browser in which svh and lvh follow the bar (iPhone browsers other than Safari, browsers
// inside apps) and which does not hold the reader's place (iPhones before iOS 27). In every chapter the window grows
// and shrinks by the height of the bar, and neither the page nor the text may move. Then the phone is turned, where
// the layout must follow, and the page is opened with the bar already folded.
// Then the chapters are flicked through with a finger, on a processor slowed six times, and the text is followed
// frame by frame: it has to keep its place on the page, so on the screen it moves as the finger does and no other way.
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = process.env.PREVIEW_URL || 'http://127.0.0.1:4322/';
const exe = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
const GL = (process.env.GL_ARGS ?? '--use-gl=angle --use-angle=gl-egl --ignore-gpu-blocklist').split(' ').filter(Boolean);
// width, height with the bar showing, height with it folded
const PHONES = [['iPhone 14', 390, 664, 745], ['iPhone 15 Pro Max', 430, 739, 820], ['iPhone SE', 375, 553, 628], ['Pixel 7', 412, 732, 788], ['Android 360x800', 360, 647, 703]];

const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox', ...GL] });
// headless Chrome gives the first page it opens a mouse, whatever was asked for: that page is thrown away
await (await browser.newPage()).close();
let failed = 0;
const check = (ok, text) => { if (!ok) failed++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${text}`); };

for (const [name, w, small, large] of PHONES) {
  const open = async (h) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto(URL);
    await page.waitForFunction(() => document.documentElement.classList.contains('settled'), null, { timeout: 20000 });
    await page.addStyleTag({ content: '*{overflow-anchor:none!important}html{scroll-behavior:auto!important}' });
    return { ctx, page };
  };
  const size = async (page, width, height) => { await page.setViewportSize({ width, height }); await page.waitForTimeout(200); };
  const hold = (page) => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sv')) * 100);

  console.log(name);
  const { ctx, page } = await open(small);
  check(await page.evaluate(() => navigator.maxTouchPoints > 0), 'the page sees a touch screen');
  const canvas = () => page.evaluate(() => document.querySelector('.stage').offsetHeight);
  const first = await canvas();
  for (let i = 0; i < 4; i++) {
    await page.evaluate((i) => { const c = document.querySelectorAll('.chapter')[i]; scrollTo(0, c.getBoundingClientRect().top + scrollY + 60); }, i);
    await page.waitForTimeout(200);
    const at = () => page.evaluate((i) => { const c = document.querySelectorAll('.chapter')[i]; return [c, c.querySelector('.chapter-copy')].map((e) => e.getBoundingClientRect().top); }, i);
    const a = await at(); let page_ = 0, text = 0;
    for (const h of [(small + large) / 2 | 0, large, small]) { await size(page, w, h); const b = await at(); page_ = Math.max(page_, Math.abs(b[0] - a[0])); text = Math.max(text, Math.abs(b[1] - a[1])); }
    check(page_ < 1 && text < 1, `chapter ${i + 1}: page moves ${Math.round(page_)} px, text ${Math.round(text)} px`);
  }

  const cdp = await ctx.newCDPSession(page);
  await page.evaluate(() => {
    scrollTo(0, document.getElementById('products').offsetTop - innerHeight * 0.5);
    const texts = [...document.querySelectorAll('.chapter-copy, .ghost')];
    const at = () => texts.map((e) => e.getBoundingClientRect().top + scrollY);
    const home = at(); const seen = window.__seen = { frames: 0, off: 0, from: scrollY, far: 0 };
    const look = () => { at().forEach((y, i) => { seen.off = Math.max(seen.off, Math.abs(y - home[i])); }); seen.far = Math.max(seen.far, scrollY - seen.from); seen.frames++; requestAnimationFrame(look); };
    requestAnimationFrame(look);
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  for (const way of [1, 1, 1, 1, 1, -1, -1, 1, -1]) {
    const touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: w * 0.7, y, id: 1 }] });
    const a = small * (way > 0 ? 0.85 : 0.3), b = small * (way > 0 ? 0.3 : 0.85);
    await touch('touchStart', a);
    for (let k = 1; k <= 14; k++) { await page.waitForTimeout(10); await touch('touchMove', a + (b - a) * (k / 14)); }
    await touch('touchEnd'); await page.waitForTimeout(500);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const seen = await page.evaluate(() => window.__seen);
  check(seen.far > small && seen.off < 1, `flicked through ${Math.round(seen.far)} px: in ${seen.frames} frames the text left its place on the page by ${Math.round(seen.off)} px at most`);

  await size(page, w, large);
  check(await canvas() >= large, `the 3D canvas covers the taller screen (${first} then ${await canvas()} px, screen ${large})`);
  await size(page, 800, 360);
  check(Math.abs(await hold(page) - 360) < 1, 'turned on its side, the layout takes the new height');
  await size(page, w, small);
  check(Math.abs(await hold(page) - small) < 1, 'turned back, the old one');
  await ctx.close();

  const late = await open(large);
  await size(late.page, w, small);
  check(Math.abs(await hold(late.page) - small) < 1, 'opened with the bar folded: corrected at the top of the page');
  await late.ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
