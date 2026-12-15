// Where the time goes: loading on a slowed CPU, then smoothness section by section, at rest and while scrolling.
//   PREVIEW_URL=http://127.0.0.1:4322/ node tests/perf-profile.mjs        (ONLY=phone limits the devices)
// For every stretch of the page it reports frame rate, the slowest frames, and how many milliseconds of each frame
// went to scripts, style and layout, plus WebGL draw calls per frame. Writes tests/artifacts/perf-profile.json.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.env.PREVIEW_URL || 'http://127.0.0.1:4322/';
const exe = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
const GL = (process.env.GL_ARGS ?? '--use-gl=angle --use-angle=gl-egl --ignore-gpu-blocklist').split(' ').filter(Boolean);
const DEVICES = [
  { key: 'phone', name: 'phone 375x812, CPU slowed 4x', w: 375, h: 812, dpr: 2, mobile: true, cpu: 4 },
  { key: 'weakphone', name: 'weak phone 360x740, CPU slowed 6x', w: 360, h: 740, dpr: 2, mobile: true, cpu: 6 },
  { key: 'nogl', name: 'phone without WebGL (frame fallback), CPU slowed 4x', w: 375, h: 812, dpr: 2, mobile: true, cpu: 4, nogl: true },
  { key: 'laptop', name: 'laptop 1440x900', w: 1440, h: 900, dpr: 1, cpu: 1 },
  { key: 'desktop', name: 'desktop 2560x1440', w: 2560, h: 1440, dpr: 1, cpu: 1 }
].filter((d) => !process.env.ONLY || process.env.ONLY.split(',').includes(d.key));

/** Runs in the page before anything else: long tasks, paints, layout shift, and a count of WebGL draw calls. */
function instrument(coarse) {
  // headless Chrome reports a mouse even when it emulates a phone; the page asks, so the answer is corrected here
  if (coarse) { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/pointer:\s*fine|hover:\s*hover/.test(q) ? { matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : /pointer:\s*coarse/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q)); }
  window.__long = []; window.__cls = 0; window.__lcp = 0; window.__draws = 0;
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = Math.round(e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch { /* older browser */ }
  const P = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype;
  if (P) for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const orig = P[fn];
    P[fn] = function (...a) { window.__draws++; return orig.apply(this, a); };
  }
  // frame times from the very first frame, for the intro
  window.__ft = []; let last = performance.now();
  const tick = (t) => { window.__ft.push([Math.round(t), Math.round((t - last) * 10) / 10]); last = t; if (t < 9000) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

const metricsOf = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

/** Measures one stretch: holds still for `ms`, or scrolls from the current position to `to` in `ms`. */
async function stretch(page, cdp, name, ms, to) {
  const before = await metricsOf(cdp);
  const r = await page.evaluate(({ ms, to }) => new Promise((resolve) => {
    const out = []; const t0 = performance.now(); let last = t0; const y0 = scrollY; const d0 = window.__draws;
    const step = (t) => {
      out.push(t - last); last = t;
      const k = (t - t0) / ms;
      if (k < 1) { if (to !== null) window.scrollTo({ top: y0 + (to - y0) * k, behavior: 'instant' }); requestAnimationFrame(step); }
      else { if (to !== null) window.scrollTo({ top: to, behavior: 'instant' }); resolve({ frames: out.slice(1), draws: window.__draws - d0 }); }
    };
    requestAnimationFrame(step);
  }), { ms, to: to ?? null });
  const after = await metricsOf(cdp);
  const f = r.frames; const n = f.length || 1;
  const sorted = [...f].sort((a, b) => a - b);
  const per = (k) => Math.round(((after[k] - before[k]) * 1000 / n) * 10) / 10;
  return {
    name, moving: to != null, frames: n,
    fps: Math.round((n / f.reduce((a, b) => a + b, 0)) * 1000),
    p95: Math.round(sorted[Math.floor(n * 0.95)] ?? 0), worst: Math.round(sorted[n - 1] ?? 0),
    missed: Math.round((f.filter((x) => x > 25).length / n) * 100),
    script: per('ScriptDuration'), style: per('RecalcStyleDuration'), layout: per('LayoutDuration'), task: per('TaskDuration'),
    draws: Math.round(r.draws / n)
  };
}

const results = [];
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ...GL] });
for (const dev of DEVICES) {
  const ctx = await browser.newContext({ viewport: { width: dev.w, height: dev.h }, deviceScaleFactor: dev.dpr, hasTouch: !!dev.mobile, isMobile: !!dev.mobile });
  const page = await ctx.newPage();
  await page.addInitScript(instrument, !!dev.mobile);
  if (dev.nogl) await page.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  if (dev.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: dev.cpu });

  /* ---------- loading ---------- */
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction((nogl) => nogl || document.documentElement.classList.contains('stage-ready') || performance.now() > 9000, !!dev.nogl, { timeout: 20000 }).catch(() => {});
  const readyAt = await page.evaluate(() => Math.round(performance.now()));
  await page.waitForTimeout(4500);
  const load = await page.evaluate((readyAt) => {
    const paint = Object.fromEntries(performance.getEntriesByType('paint').map((e) => [e.name, Math.round(e.startTime)]));
    const long = window.__long;
    const intro = window.__ft.filter(([t]) => t > 300);
    const slow = intro.filter(([, d]) => d > 50).map(([t, d]) => [t, Math.round(d)]);
    return {
      fcp: paint['first-contentful-paint'], lcp: window.__lcp, ready3d: document.documentElement.classList.contains('stage-ready') ? readyAt : null,
      blocked: long.reduce((a, [, d]) => a + Math.max(0, d - 50), 0), longTasks: long.filter(([, d]) => d >= 80),
      introSlowFrames: slow, cls: Math.round(window.__cls * 1000) / 1000,
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      nodes: document.querySelectorAll('*').length
    };
  }, readyAt);

  /* ---------- smoothness, section by section ---------- */
  const at = await page.evaluate(() => {
    const vh = innerHeight; const q = (s) => document.querySelector(s);
    const t = q('#products'); const ch = t.offsetHeight / t.querySelectorAll('.chapter').length;
    const cs = getComputedStyle(t.querySelector('.chapter-copy'));
    const st = cs.position === 'sticky' ? parseFloat(cs.top) || 0 : (() => { const z = t.querySelector('.travel-stage'), zs = getComputedStyle(z); return zs.display === 'none' ? 0 : (parseFloat(zs.top) || 0) + z.offsetHeight; })();
    const w = q('#wholesale'); const top = (el) => el.getBoundingClientRect().top + scrollY;
    return {
      vh, c: [0, 1, 2, 3].map((i) => Math.round(top(t) + (i + 0.5) * ch - st)),
      ws: Math.round(top(w) + Math.max(0, w.offsetHeight - vh) * 0.75), quote: Math.round(top(q('#quote'))), faq: Math.round(top(q('#faq'))),
      end: document.documentElement.scrollHeight - vh
    };
  });
  const secs = (from, to) => Math.max(1400, Math.round((Math.abs(to - from) / at.vh) * 1100));
  const rows = [];
  rows.push(await stretch(page, cdp, 'first screen, at rest', 2000));
  rows.push(await stretch(page, cdp, 'first screen -> bottle 1', secs(0, at.c[0]), at.c[0]));
  rows.push(await stretch(page, cdp, 'bottle 1, at rest', 1500));
  for (let i = 1; i < 4; i++) rows.push(await stretch(page, cdp, `bottle ${i} -> bottle ${i + 1}`, secs(at.c[i - 1], at.c[i]), at.c[i]));
  rows.push(await stretch(page, cdp, 'bottle 4 -> wholesale', secs(at.c[3], at.ws), at.ws));
  rows.push(await stretch(page, cdp, 'wholesale, at rest', 2000));
  rows.push(await stretch(page, cdp, 'wholesale -> quote', secs(at.ws, at.quote), at.quote));
  rows.push(await stretch(page, cdp, 'quote, at rest', 1500));
  rows.push(await stretch(page, cdp, 'quote -> footer', secs(at.quote, at.end), at.end));
  rows.push(await stretch(page, cdp, 'footer, at rest', 1500));
  rows.push(await stretch(page, cdp, 'footer -> top, fast', 2600, 0));
  const lateLong = await page.evaluate(() => window.__long.filter(([s, d]) => s > 9000 && d >= 60));
  results.push({ device: dev.name, load, rows, lateLong });
  await ctx.close();

  console.log(`\n== ${dev.name} ==`);
  console.log(`load: first paint ${load.fcp} ms, largest paint ${load.lcp} ms, 3D ready ${load.ready3d ?? 'never'} ms, main thread blocked ${load.blocked} ms, layout shift ${load.cls}, heap ${load.heapMB} MB, ${load.nodes} elements`);
  console.log(`  long tasks (start, length): ${load.longTasks.map(([s, d]) => `${s}:${d}`).join('  ') || 'none'}`);
  console.log(`  frames over 50 ms in the first seconds (at, length): ${load.introSlowFrames.map(([s, d]) => `${s}:${d}`).join('  ') || 'none'}`);
  console.log('stretch                        fps  p95 worst missed | per frame: task script style layout | draws');
  for (const r of rows) console.log(`${r.name.padEnd(30)} ${String(r.fps).padStart(3)} ${String(r.p95).padStart(4)} ${String(r.worst).padStart(5)} ${String(r.missed).padStart(5)}% | ${String(r.task).padStart(15)} ${String(r.script).padStart(6)} ${String(r.style).padStart(5)} ${String(r.layout).padStart(6)} | ${String(r.draws).padStart(4)}`);
  if (lateLong.length) console.log(`  long tasks while scrolling: ${lateLong.map(([s, d]) => `${s}:${d}`).join('  ')}`);
}
await browser.close();
const out = path.join(process.cwd(), 'tests', 'artifacts');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'perf-profile.json'), JSON.stringify(results, null, 1));
