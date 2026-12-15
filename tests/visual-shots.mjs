// Captures every scene of the page at every size, for a person (or a review agent) to look at.
//   PREVIEW_URL=http://127.0.0.1:4322/ node tests/visual-shots.mjs
// Writes tests/artifacts/shots/<size>/NN-scene.jpg. ONLY=1440x900,375x812 limits the sizes.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.env.PREVIEW_URL || 'http://127.0.0.1:4322/';
const exe = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
const phone = { touch: true, mobile: true };
const SIZES = [
  { name: '320x568', w: 320, h: 568, dpr: 2, ...phone }, { name: '375x812', w: 375, h: 812, dpr: 2, ...phone }, { name: '414x896', w: 414, h: 896, dpr: 2, ...phone },
  { name: '568x320', w: 568, h: 320, dpr: 2, ...phone }, { name: '812x375', w: 812, h: 375, dpr: 2, ...phone }, { name: '896x414', w: 896, h: 414, dpr: 2, ...phone },
  { name: '768x1024', w: 768, h: 1024, dpr: 1, ...phone }, { name: '1024x768', w: 1024, h: 768, dpr: 1, ...phone },
  { name: '1280x800', w: 1280, h: 800, dpr: 1 }, { name: '1440x900', w: 1440, h: 900, dpr: 1 },
  { name: '1920x1080', w: 1920, h: 1080, dpr: 1 }, { name: '2560x1440', w: 2560, h: 1440, dpr: 1 }, { name: '1080x1920', w: 1080, h: 1920, dpr: 1 }
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name));
const out = path.join(process.cwd(), 'tests', 'artifacts', 'shots');
if (!process.env.ONLY) fs.rmSync(out, { recursive: true, force: true });

const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] });
for (const s of SIZES) {
  const dir = path.join(out, s.name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: s.dpr, hasTouch: !!s.touch, isMobile: !!s.mobile });
  const page = await ctx.newPage();
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(3500);
  let n = 0;
  const shot = async (name, y, wait = 1500) => {
    if (y !== null) await page.evaluate((top) => { if (window.__lenis) window.__lenis.scrollTo(top, { immediate: true, force: true }); else window.scrollTo({ top, behavior: 'instant' }); }, Math.max(0, Math.round(y)));
    await page.waitForTimeout(wait);
    await page.screenshot({ path: path.join(dir, `${String(++n).padStart(2, '0')}-${name}.jpg`), type: 'jpeg', quality: 82, scale: 'css' });
  };
  const g = await page.evaluate(() => {
    const top = (sel) => document.querySelector(sel).getBoundingClientRect().top + scrollY;
    const t = document.getElementById('products'); const cs = getComputedStyle(t.querySelector('.chapter-copy'));
    return { stage: document.querySelectorAll('.stage canvas').length === 1, pin: document.getElementById('top').offsetHeight - innerHeight,
      pinned: getComputedStyle(document.querySelector('.hero-pin')).position === 'sticky', side: getComputedStyle(document.querySelector('.wholesale-copy')).position === 'sticky', visual: top('.wholesale-visual'),
      travel: top('#products'), chH: t.offsetHeight / 4, sticky: cs.position === 'sticky' ? parseFloat(cs.top) : (() => { const z = t.querySelector('.travel-stage'), zs = getComputedStyle(z); return zs.display === 'none' ? 0 : (parseFloat(zs.top) || 0) + z.offsetHeight; })(),
      ws: top('#wholesale'), terms: top('.terms'), quote: top('#quote'), phone: top('.sheet-phone'), faq: top('#faq'), menu: getComputedStyle(document.querySelector('.bar-menu')).display !== 'none' };
  });
  await shot('first-screen', 0, 2500);
  if (g.stage && g.pinned) await shot('release-halfway', (await page.evaluate(() => document.getElementById('top').offsetHeight - document.querySelector('.hero-pin').offsetHeight)) * 0.5);
  for (let i = 0; i < 4; i++) await shot(`bottle-${i + 1}-at-rest`, g.travel + (i + 0.5) * g.chH - g.sticky, 1800);
  await shot('between-bottle-1-and-2', g.travel + 0.97 * g.chH - g.sticky, 1200);
  await shot('wholesale-arriving', g.ws - s.h * 0.45, 1500);
  await shot('wholesale-settled', g.side ? g.ws + s.h * 0.35 : g.visual - 80, 2600);
  if (!g.side) await shot('wholesale-terms', g.terms - s.h * 0.45, 1500);
  await shot('ticker-and-quote-top', g.quote - s.h * 0.35, 1200);
  await shot('quote-phone-number', g.phone - s.h * 0.35, 2000);
  await shot('questions', g.faq - 40, 1000);
  await shot('footer', 1e7, 1500);
  if (g.menu) { await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })); await page.locator('.bar-menu summary').click(); await shot('menu-open', null, 600); }
  console.log(s.name, n, 'shots', g.stage ? '(3D stage)' : '(no 3D)');
  await ctx.close();
}
await browser.close();
