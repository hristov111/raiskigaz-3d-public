// Drives the built page through a screen matrix and checks every animation at each size.
//
//   npx astro build && npx astro preview --host 127.0.0.1 --port 4322 &
//   PREVIEW_URL=http://127.0.0.1:4322/ node tests/animation-audit.mjs
//
// Writes tests/artifacts/animation-audit.json and prints a table. Exit code 1 if anything fails.
// GL_ARGS overrides the browser's GPU flags (default: real GPU through ANGLE/EGL; set GL_ARGS="" for software WebGL).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.env.PREVIEW_URL || 'http://127.0.0.1:4322/';
const exe = [process.env.CHROMIUM_PATH, '/home/hermes/.hermes/tools/chromium-1254/chrome-linux64/chrome', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
const ONLY = process.env.ONLY;

const phone = { touch: true, mobile: true };
const MATRIX = [
  { name: '320x568 phone', w: 320, h: 568, dpr: 2, ...phone },
  { name: '375x812 phone', w: 375, h: 812, dpr: 3, ...phone },
  { name: '414x896 phone', w: 414, h: 896, dpr: 2, ...phone },
  { name: '568x320 phone landscape', w: 568, h: 320, dpr: 2, ...phone },
  { name: '812x375 phone landscape', w: 812, h: 375, dpr: 3, ...phone },
  { name: '896x414 phone landscape', w: 896, h: 414, dpr: 2, ...phone },
  { name: '768x1024 tablet', w: 768, h: 1024, dpr: 2, ...phone },
  { name: '1024x768 tablet landscape', w: 1024, h: 768, dpr: 2, ...phone },
  { name: '1280x800 laptop', w: 1280, h: 800, dpr: 1 },
  { name: '1440x900 laptop', w: 1440, h: 900, dpr: 1 },
  { name: '1440x900 laptop @2x', w: 1440, h: 900, dpr: 2 },
  { name: '1920x1080 desktop', w: 1920, h: 1080, dpr: 1 },
  { name: '2560x1440 desktop', w: 2560, h: 1440, dpr: 1 },
  { name: '1080x1920 desktop portrait', w: 1080, h: 1920, dpr: 1 },
  { name: '375x812 phone, no WebGL', w: 375, h: 812, dpr: 3, ...phone, nogl: true },
  { name: '1440x900 laptop, no WebGL', w: 1440, h: 900, dpr: 1, nogl: true },
  { name: '375x812 phone, reduced motion', w: 375, h: 812, dpr: 3, ...phone, reduced: true },
  { name: '768x1024 tablet, reduced motion', w: 768, h: 1024, dpr: 2, ...phone, reduced: true },
  { name: '1440x900 laptop, reduced motion', w: 1440, h: 900, dpr: 1, reduced: true }
].filter((v) => !ONLY || v.name.includes(ONLY));

const rows = [];
const meta = {};

function add(vp, animation, ok, issue = '') {
  rows.push({ animation, breakpoint: vp.name, status: ok === null ? 'n/a' : ok ? 'pass' : 'FAIL', issue: ok ? '' : issue });
}

/** Scroll, let the page script measure and the short transitions settle. */
async function go(page, y, settle = 350) {
  await page.evaluate((top) => {
    if (window.__lenis) window.__lenis.scrollTo(top, { immediate: true, force: true });
    else window.scrollTo({ top, behavior: 'instant' });
  }, Math.max(0, Math.round(y)));
  await page.waitForTimeout(settle);
}

async function audit(browser, vp) {
  const context = await browser.newContext({
    viewport: { width: vp.w, height: vp.h },
    deviceScaleFactor: vp.dpr,
    hasTouch: !!vp.touch,
    isMobile: !!vp.mobile,
    reducedMotion: vp.reduced ? 'reduce' : 'no-preference'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (vp.nogl) await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : real.call(this, type, ...rest); };
  });
  await page.addInitScript(() => {
    window.__cls = 0;
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    } catch { /* not supported */ }
  });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1800);

  // live 3D at every size where WebGL2 exists; bottle frames on a canvas where it does not; stills under reduced motion
  const wantStage = !vp.reduced && !vp.nogl;
  const wantScrub = !vp.reduced && !!vp.nogl;

  /* ---------- mode ---------- */
  const mode = await page.evaluate(() => ({
    cls: document.documentElement.className,
    stage: document.querySelectorAll('.stage canvas').length,
    gl: (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
      } catch { return 'none'; }
    })()
  }));
  if (!vp.nogl) meta.renderer = mode.gl;
  const softwareGL = /swiftshader|llvmpipe|software/i.test(mode.gl);
  const stageOn = mode.stage === 1;
  const scrubOn = /\bscrub\b/.test(mode.cls);
  add(vp, 'Mode: 3D stage / canvas frames / stills', stageOn === wantStage && scrubOn === wantScrub,
    `expected ${wantStage ? '3D stage' : wantScrub ? 'canvas frames' : 'stills'}, got stage=${stageOn} scrub=${scrubOn}`);

  const loadCls = await page.evaluate(() => window.__cls);
  if (vp.reduced) {
    const w0 = await page.evaluate(() => getComputedStyle(document.querySelector('.wholesale .terms li')).getPropertyValue('--w').trim());
    add(vp, 'Reduced motion: wholesale text does not follow the scroll', w0 === '1', `--w is ${w0} before the section is reached`);
  }
  add(vp, 'Layout shift on load', loadCls < 0.1, `CLS ${loadCls.toFixed(3)} on load`);

  const overflow = async (where) => {
    const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    return o.sw > o.cw + 1 ? `${where}: page is ${o.sw - o.cw}px wider than the screen` : '';
  };
  const overflows = [];

  /* ---------- top bar ---------- */
  const bar = await page.evaluate(() => {
    const vis = (el) => el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
    const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
    const items = ['.logo', '.bar-links', '.btn-bar', '.bar-menu summary'].map((s) => document.querySelector(s)).filter(vis).map(r);
    let overlap = false;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (items[i].r > items[j].l + 1 && items[j].r > items[i].l + 1) overlap = true;
    const out = items.some((b) => b.l < -1 || b.r > innerWidth + 1);
    return { overlap, out, h: document.getElementById('bar').offsetHeight, menu: vis(document.querySelector('.bar-menu summary')) };
  });
  add(vp, 'Top bar layout', !bar.overlap && !bar.out, bar.overlap ? 'logo, links or button overlap' : 'an item leaves the screen');
  if (bar.menu) {
    await page.locator('.bar-menu summary').click();
    await page.waitForTimeout(350);
    const menu = await page.evaluate(() => {
      const b = document.querySelector('.bar-menu nav').getBoundingClientRect();
      return { ok: b.left >= -1 && b.right <= innerWidth + 1 && b.height > 100, bottom: b.bottom, vh: innerHeight };
    });
    add(vp, 'Menu open (icon turns into a cross)', menu.ok && menu.bottom <= menu.vh + 1,
      menu.ok ? `open menu is ${Math.round(menu.bottom - menu.vh)}px taller than the screen` : 'menu panel is misplaced');
    await page.locator('.bar-menu summary').click();
  } else {
    add(vp, 'Menu open (icon turns into a cross)', null);
  }

  /* ---------- first screen ---------- */
  await go(page, 0, 700);
  overflows.push(await overflow('first screen'));
  const hero = await page.evaluate(({ stageOn }) => {
    const vh = innerHeight;
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const barB = r('#bar').bottom;
    const h1 = r('h1'), line = r('.hero-line'), btn = r('.hero-bottom .btn'), comp = r('.compliance'), pin = r('.hero-pin'), box = r('.hero-stage'), box2 = r('.hero-stage2');
    const issues = [];
    if (h1.top < barB - 1) issues.push('heading runs under the top bar');
    if (h1.left < -1 || h1.right > innerWidth + 1) issues.push('heading wider than the screen');
    if (comp.bottom > pin.bottom + 1) issues.push(`fine print is cut off by ${Math.round(comp.bottom - pin.bottom)}px`);
    if (line.bottom > btn.top) issues.push('top text block runs into the button');
    // the two bottles' boxes: a still image stands in each, and the 3D bottles are drawn into them
    for (const [name, bx] of [['left', box], ['right', box2]]) {
      const bt = bx.top + bx.height * 0.06, bb = bx.bottom - bx.height * 0.05, bl = bx.left + bx.width * 0.3, br = bx.right - bx.width * 0.3;
      if (bx.height < 100) issues.push(`only ${Math.round(bx.height)}px of height for the ${name} bottle`);
      if (line.bottom > bt + 2 && line.right > bl && line.left < br) issues.push(`text overlaps the ${name} bottle by ${Math.round(line.bottom - bt)}px`);
      for (const b of document.querySelectorAll('.hero-bottom .btn')) {
        const q = b.getBoundingClientRect();
        if (q.top < bb - 2 && q.bottom > bt && q.right > bl && q.left < br) issues.push(`a button overlaps the ${name} bottle`);
      }
    }
    if (box.right > box2.left + 1 && box.left < box2.right - 1 && box.bottom > box2.top + 1 && box.top < box2.bottom - 1) issues.push('the two bottles overlap');
    // spray paint behind each bottle
    const sprays = [...document.querySelectorAll('.hero-spray')].map((e) => e.getBoundingClientRect());
    const sprayOk = sprays.length === 2 && sprays.every((q, i) => { const bx = i ? box2 : box; const cx = q.left + q.width / 2; return q.width >= 100 && q.height >= 100 && cx > bx.left && cx < bx.right; });
    return { issues, sprayOk, spray: sprays.map((q) => `${Math.round(q.width)}x${Math.round(q.height)}`).join(', '), vh };
  }, { stageOn });
  add(vp, 'First screen: heading, bottle and button', hero.issues.length === 0, hero.issues.join('; '));
  add(vp, 'Spray paint behind the two first-screen bottles', hero.sprayOk, `spray boxes: ${hero.spray}`);

  /* ---------- release ---------- */
  const heroPinned = await page.evaluate(() => getComputedStyle(document.querySelector('.hero-pin')).position === 'sticky');
  if (stageOn && heroPinned) {
    const pinDist = await page.evaluate(() => document.getElementById('top').offsetHeight - document.querySelector('.hero-pin').offsetHeight);
    // the marigold is a sprayed blob with a speckled edge: its solid middle (about 0.72 of its radius) must reach the farthest corner
    const sunCovers = () => page.evaluate(() => {
      const s = document.querySelector('.hero-flood').getBoundingClientRect();
      const cx = s.left + s.width / 2, cy = s.top + s.height / 2;
      return (s.width / 2) * 0.72 >= Math.hypot(Math.max(cx, innerWidth - cx), Math.max(cy, innerHeight - cy));
    });
    // the room changes colour at 0.3 of the release: the marigold must already hide it
    await go(page, pinDist * 0.31, 400);
    const early = await sunCovers();
    await go(page, pinDist * 0.5, 500);
    const mid = await page.evaluate(() => ({
      // --h does not inherit; page.ts writes it on the elements that use it
      h: Number(getComputedStyle(document.querySelector('.hero-top')).getPropertyValue('--h')),
      copy: getComputedStyle(document.querySelector('.hero-top')).visibility
    }));
    mid.covers = early && await sunCovers();
    await go(page, pinDist, 1100);
    const end = await page.evaluate(() => ({
      sun: Number(getComputedStyle(document.querySelector('.hero-flood')).opacity),
      room: getComputedStyle(document.querySelector('.room')).backgroundColor
    }));
    add(vp, 'Release: marigold sprays over the screen, first room takes over', Math.abs(mid.h - 0.5) < 0.05 && mid.covers && mid.copy === 'hidden' && end.sun === 0 && end.room === 'rgb(244, 185, 42)',
      `mid h=${mid.h} marigold covers=${mid.covers} copy=${mid.copy}; end marigold opacity=${end.sun} room=${end.room}`);
  } else {
    add(vp, 'Release: marigold sprays over the screen, first room takes over', null);
  }

  /* ---------- the travel ---------- */
  const travel = await page.evaluate(() => {
    const t = document.getElementById('products');
    const copy = t.querySelector('.chapter-copy');
    const cs = getComputedStyle(copy);
    return { top: t.getBoundingClientRect().top + scrollY, h: t.offsetHeight, n: t.querySelectorAll('.chapter').length, sticky: cs.position === 'sticky', stickyTop: parseFloat(cs.top) || 0,
      // phones and tablets: the text flows, and is under its bottle when the middle of the chapter is at the foot of the bottle's box
      foot: (() => { const z = t.querySelector('.travel-stage'), zs = getComputedStyle(z); return zs.display === 'none' ? 0 : (parseFloat(zs.top) || 0) + z.offsetHeight; })() };
  });
  const chH = travel.h / travel.n;
  const roomsSeen = new Set();
  const chapterIssues = [], bottleIssues = [], glowIssues = [], fadeIssues = [];
  for (let i = 0; i < travel.n; i++) {
    const y = travel.sticky ? travel.top + (i + 0.4) * chH - travel.stickyTop : travel.foot ? travel.top + (i + 0.5) * chH - travel.foot : travel.top + i * chH + 40;
    const rests = travel.sticky || travel.foot > 0;
    await go(page, y, 1000);
    overflows.push(await overflow(`chapter ${i + 1}`));
    const c = await page.evaluate(({ i, stageOn, scrubOn }) => {
      const vh = innerHeight, vw = innerWidth;
      const ch = document.querySelectorAll('.chapter')[i];
      const copy = ch.querySelector('.chapter-copy');
      const b = copy.getBoundingClientRect();
      const barB = document.getElementById('bar').getBoundingClientRect().bottom;
      const plate = ch.querySelector('.plate').getBoundingClientRect();
      const out = { opacity: Number(getComputedStyle(copy).opacity), top: b.top, bottom: b.bottom, left: b.left, right: b.right, vh, barB,
        plateOut: plate.left < -1 || plate.right > vw + 1, copyOut: b.left < -1 || b.right > vw + 1,
        room: getComputedStyle(document.querySelector('.room')).backgroundColor,
        // --presence does not inherit; page.ts writes it on the two lights themselves
        presence: Number(getComputedStyle(document.querySelector('.room-glow')).getPropertyValue('--presence')),
        glowAnim: document.querySelector('.room-glow').getAnimations().some((a) => a.playState === 'running') };
      const glow = document.querySelector('.room-glow').getBoundingClientRect();
      out.glowC = { x: glow.left + glow.width / 2, y: glow.top + glow.height / 2 };
      if (scrubOn) {
        const cv = document.getElementById('scrub');
        const r = cv.getBoundingClientRect();
        const px = cv.getContext('2d').getImageData(cv.width / 2 - 20, cv.height / 2 - 20, 40, 40).data;
        let alpha = 0; for (let k = 3; k < px.length; k += 4) alpha += px[k];
        const lapY = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
        const lapX = Math.min(r.right, b.right) - Math.max(r.left, b.left);
        out.canvas = { t: r.top, b: r.bottom, l: r.left, r: r.right, cx: r.left + r.width / 2, cy: r.top + r.height / 2, drawn: alpha > 0, cssH: r.height, back: cv.height, opacity: Number(getComputedStyle(cv).opacity), lap: lapX > 4 && lapY > 0 ? lapY : 0 };
      }
      if (stageOn) {
        const cv = document.querySelector('.stage canvas');
        const z = document.querySelector('.travel-stage').getBoundingClientRect();
        out.stage = { ratio: cv.width / cv.clientWidth, w: cv.clientWidth, h: cv.clientHeight };
        out.zone = { t: z.top, b: z.bottom, h: z.height, cx: z.left + z.width / 2, cy: z.top + z.height * 0.5, l: z.left, r: z.right };
      }
      // the heading must be readable on the room behind it (WCAG contrast of the two colours)
      const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const l1 = lum(getComputedStyle(ch.querySelector('h2')).color), l2 = lum(getComputedStyle(document.querySelector('.room')).backgroundColor);
      out.contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const still = ch.querySelector('.chapter-still');
      // stills are in the page only where they are shown (reduced motion)
      out.still = still && getComputedStyle(still).display !== 'none' ? still.getBoundingClientRect().height : 0;
      return out;
    }, { i, stageOn, scrubOn });
    roomsSeen.add(c.room);
    const label = `bottle ${i + 1}`;
    if (c.opacity < 0.95) chapterIssues.push(`${label}: text is at ${Math.round(c.opacity * 100)}% when it should be at rest`);
    if ((stageOn || scrubOn) && c.contrast < 4.5) chapterIssues.push(`${label}: heading contrast on its room is only ${c.contrast.toFixed(1)}`);
    if (rests && c.bottom > c.vh + 1) chapterIssues.push(`${label}: text is cut off by ${Math.round(c.bottom - c.vh)}px at the bottom`);
    if (rests && c.top < c.barB - 1) chapterIssues.push(`${label}: text runs under the top bar`);
    if (c.plateOut || c.copyOut) chapterIssues.push(`${label}: heading or plate wider than the screen`);
    if (stageOn) {
      // the 3D bottle is drawn into the .travel-stage box
      if (c.zone.h < 140) bottleIssues.push(`${label}: only ${Math.round(c.zone.h)}px of height for the bottle`);
      const lapX = Math.min(c.zone.r, c.right) - Math.max(c.zone.l, c.left);
      if (lapX > 4 && c.top < c.zone.b - c.zone.h * 0.08) bottleIssues.push(`${label}: text starts ${Math.round(c.zone.b - c.top)}px inside the bottle's box`);
      if (c.stage.ratio > 1.76) bottleIssues.push(`${label}: canvas renders at ${c.stage.ratio.toFixed(2)}x, above the 1.75x cap`);
      if (c.stage.w !== vp.w || c.stage.h !== vp.h) bottleIssues.push(`${label}: canvas is ${c.stage.w}x${c.stage.h}, not the screen`);
      if (Math.abs(c.glowC.x - c.zone.cx) > 6 || Math.abs(c.glowC.y - c.zone.cy) > c.zone.h * 0.12) glowIssues.push(`${label}: light is ${Math.round(Math.hypot(c.glowC.x - c.zone.cx, c.glowC.y - c.zone.cy))}px off the bottle's centre`);
    }
    if (scrubOn) {
      if (!c.canvas.drawn) bottleIssues.push(`${label}: no frame drawn`);
      if (c.canvas.opacity < 0.95) bottleIssues.push(`${label}: canvas at ${Math.round(c.canvas.opacity * 100)}%`);
      if (c.canvas.l < -1 || c.canvas.r > vp.w + 1 || c.canvas.t < c.barB - 2 || c.canvas.b > c.vh + 1) bottleIssues.push(`${label}: bottle canvas leaves the screen`);
      if (c.canvas.lap > c.canvas.cssH * 0.08) bottleIssues.push(`${label}: text overlaps the bottle by ${Math.round(c.canvas.lap)}px`);
      if (Math.abs(c.glowC.x - c.canvas.cx) > 6 || Math.abs(c.glowC.y - c.canvas.cy) > c.canvas.cssH * 0.12) glowIssues.push(`${label}: light is ${Math.round(Math.hypot(c.glowC.x - c.canvas.cx, c.glowC.y - c.canvas.cy))}px off the bottle's centre`);
    }
    if ((stageOn || scrubOn) && c.presence < 0.9) glowIssues.push(`${label}: light is at ${Math.round(c.presence * 100)}%`);
    if ((stageOn || scrubOn) && !c.glowAnim) glowIssues.push(`${label}: light is not breathing`);
    if (!stageOn && !scrubOn && c.still < 50) bottleIssues.push(`${label}: still image missing`);

    // leaving: at the end of the chapter the text must be gone before the next one arrives
    if (rests) {
      await go(page, travel.top + (i + 0.95) * chH - (travel.sticky ? travel.stickyTop : travel.foot), 250);
      const o = await page.evaluate((i) => Number(getComputedStyle(document.querySelectorAll('.chapter-copy')[i]).opacity), i);
      if (o > 0.05) fadeIssues.push(`${label}: still at ${Math.round(o * 100)}% when the next text arrives`);
    }
  }
  add(vp, 'Room colour change per bottle', roomsSeen.size === travel.n, `${roomsSeen.size} different rooms for ${travel.n} bottles`);
  add(vp, 'Chapter text: comes to rest unclipped', chapterIssues.length === 0, chapterIssues.join('; '));
  add(vp, 'Chapter text: fades before the next', travel.sticky || travel.foot ? fadeIssues.length === 0 : null, fadeIssues.join('; '));
  add(vp, stageOn ? 'Bottle: 3D carousel and drifting shapes' : scrubOn ? 'Bottle: frames on canvas' : 'Bottle: still image', bottleIssues.length === 0, bottleIssues.join('; '));
  add(vp, 'Light behind the bottle (breathing)', stageOn || scrubOn ? glowIssues.length === 0 : null, glowIssues.join('; '));
  if (scrubOn) {
    const soft = await page.evaluate(() => { const cv = document.getElementById('scrub'); return cv.getBoundingClientRect().height * devicePixelRatio / cv.height; });
    add(vp, 'Bottle frames sharpness (high-DPI)', soft <= 1.6, `frames are stretched ${soft.toFixed(2)}x on this screen`);
  }

  /* ---------- wholesale ---------- */
  const ws = await page.evaluate(() => { const w = document.getElementById('wholesale'); return { top: w.getBoundingClientRect().top + scrollY, h: w.offsetHeight }; });
  const hidden = [];
  for (let s = 0; s <= 12; s++) {
    await go(page, ws.top - vp.h + (ws.h + vp.h * 0.2) * (s / 12), 160);
    const bad = await page.evaluate(() => {
      const vh = innerHeight; const barB = document.getElementById('bar').getBoundingClientRect().bottom;
      const out = [];
      for (const el of document.querySelectorAll('.wholesale .rise, .wholesale .line > span, .wholesale .terms li')) {
        const b = el.getBoundingClientRect(); const mid = (b.top + b.bottom) / 2;
        const cs = getComputedStyle(el);
        const shown = el.matches('.line > span') ? (cs.translate === 'none' || /^0px( 0px)?$/.test(cs.translate) || parseFloat(cs.translate.split(' ')[1] || '0') < b.height * 0.15) : Number(cs.opacity) > 0.85;
        if (mid > barB + 10 && mid < vh * 0.62 && !shown) out.push((el.textContent || '').trim().slice(0, 18));
      }
      return out;
    });
    if (bad.length) hidden.push(`step ${s}: "${bad[0]}" on screen but not revealed`);
  }
  const wsSide = await page.evaluate(() => getComputedStyle(document.querySelector('.wholesale-copy')).position === 'sticky');
  if (wsSide) await go(page, ws.top + vp.h * 0.3, 700);
  else await go(page, await page.evaluate(() => document.querySelector('.terms li:last-child').getBoundingClientRect().top + scrollY) - vp.h * 0.4, 700);
  overflows.push(await overflow('wholesale'));
  const wsEnd = await page.evaluate(({ side }) => {
    const vh = innerHeight;
    const counts = [...document.querySelectorAll('[data-count]')].map((el) => `${el.textContent}/${el.dataset.count}`);
    const tag = document.querySelector('.wholesale .tag').getBoundingClientRect();
    const btn = document.querySelector('.wholesale .btn').getBoundingClientRect();
    const plate = document.querySelector('.wholesale .plate').getBoundingClientRect();
    const marq = [...document.querySelectorAll('.marquee')].map((m) => getComputedStyle(m).transform);
    const barB = document.getElementById('bar').getBoundingClientRect().bottom;
    return { w: Number(getComputedStyle(document.querySelector('.terms li:last-child')).getPropertyValue('--w')), counts, fits: !side || (tag.top >= barB - 1 && btn.bottom <= vh + 1), tagTop: tag.top, btnBottom: btn.bottom, vh, barB,
      plateOut: plate.right > innerWidth + 1, marq, aurora: document.querySelector('.ws-aurora i').getAnimations().some((a) => a.playState === 'running') };
  }, { side: wsSide });
  // the running words stop while off screen, so sample them with the top of the section in view
  await go(page, ws.top + 10, 500);
  const marq1 = await page.evaluate(() => [...document.querySelectorAll('.ws-word .marquee')].map((m) => getComputedStyle(m).transform));
  await page.waitForTimeout(450);
  const marq2 = await page.evaluate(() => [...document.querySelectorAll('.ws-word .marquee')].map((m) => getComputedStyle(m).transform));
  const wsIssues = [...hidden.slice(0, 2)];
  if (!wsEnd.fits) wsIssues.push(`pinned text does not fit: top ${Math.round(wsEnd.tagTop)} (bar ${Math.round(wsEnd.barB)}), button bottom ${Math.round(wsEnd.btnBottom)} of ${wsEnd.vh}`);
  if (wsEnd.plateOut) wsIssues.push('plate wider than the screen');
  if (!vp.reduced && wsEnd.counts.some((c) => c.split('/')[0] !== c.split('/')[1])) wsIssues.push(`counters stopped at ${wsEnd.counts.join(', ')}`);
  add(vp, 'Wholesale: text arrives line by line, numbers count', wsIssues.length === 0, wsIssues.join('; '));
  const wordsMoving = marq1[0] !== marq2[0] || marq1[1] !== marq2[1];
  add(vp, 'Wholesale: drifting light and running words', vp.reduced ? !wordsMoving && !wsEnd.aurora : wordsMoving && wsEnd.aurora,
    vp.reduced ? 'backdrop moves although motion is reduced' : `words moving=${wordsMoving}, light drifting=${wsEnd.aurora}`);
  if (stageOn) {
    const c = await page.evaluate(({ side }) => {
      const cv = document.querySelector('.stage canvas');
      if (!(cv.width > 0)) return 'stage canvas missing in the wholesale room';
      if (side) return '';
      const b = document.querySelector('.wholesale-visual').getBoundingClientRect();
      return b.height < 200 ? `only ${Math.round(b.height)}px of height for the pallet` : b.width > innerWidth + 1 ? 'pallet box wider than the screen' : '';
    }, { side: wsSide });
    add(vp, 'Pallet: 3D ranks drop in, wave, sweeping turn, confetti', c === '', c);
  } else {
    const v = await page.evaluate(() => { const i = document.querySelector('.wholesale-visual img'); const b = i.getBoundingClientRect(); return i.naturalWidth > 0 && b.width <= innerWidth + 1; });
    add(vp, 'Pallet: still render in its place', v, 'wholesale picture missing or wider than the screen');
  }

  /* ---------- ticker ---------- */
  const tk = await page.evaluate(() => { const t = document.querySelector('.ticker'); return t.getBoundingClientRect().top + scrollY; });
  await go(page, tk - vp.h * 0.5, 500);
  overflows.push(await overflow('ticker'));
  const t1 = await page.evaluate(() => getComputedStyle(document.querySelector('.ticker .marquee')).transform);
  await page.waitForTimeout(400);
  const t2 = await page.evaluate(() => getComputedStyle(document.querySelector('.ticker .marquee')).transform);
  add(vp, 'Ticker band', vp.reduced ? t1 === t2 : t1 !== t2, vp.reduced ? 'ticker moves although motion is reduced' : 'ticker is not moving');

  /* ---------- quote sheet ---------- */
  const q = await page.evaluate(() => { const p = document.querySelector('.sheet-phone'); return p.getBoundingClientRect().top + scrollY; });
  await go(page, q - vp.h * 0.4, 1600);
  overflows.push(await overflow('quote sheet'));
  const ph = await page.evaluate(() => {
    const p = document.querySelector('.sheet-phone'); const b = p.getBoundingClientRect();
    const digits = [...p.querySelectorAll('.digit')].map((d) => getComputedStyle(d).translate);
    const badge = document.querySelector('.badge');
    return { fits: b.left >= -1 && b.right <= innerWidth + 1, rolled: digits.every((t) => t === 'none' || /^0px/.test(t.split(' ')[1] ?? '0px')), spin: badge.getAnimations().some((a) => a.playState === 'running'), w: Math.round(b.width) };
  });
  add(vp, 'Phone number rolls in', ph.fits && ph.rolled, !ph.fits ? `number is ${ph.w}px wide, wider than the screen` : 'digits did not finish rolling in');
  add(vp, 'Badge turns', vp.reduced ? !ph.spin : ph.spin, vp.reduced ? 'badge turns although motion is reduced' : 'badge is not turning');

  /* ---------- footer film ---------- */
  await go(page, 1e7, 1500);
  overflows.push(await overflow('footer'));
  const ff = await page.evaluate(() => { const v = document.querySelector('.footer-film video'); return { playing: !v.paused, ready: v.readyState }; });
  add(vp, 'Cream film loop (footer)', vp.reduced ? !ff.playing : ff.playing, vp.reduced ? 'film plays although motion is reduced' : `film is not playing (readyState ${ff.ready})`);

  const of = overflows.filter(Boolean);
  add(vp, 'No sideways overflow anywhere', of.length === 0, of.join('; '));
  const cls = await page.evaluate(() => window.__cls);
  add(vp, 'Layout shift while scrolling', cls - loadCls < 0.1, `CLS ${(cls - loadCls).toFixed(3)} during the scroll`);

  /* ---------- reduced motion: nothing runs ---------- */
  if (vp.reduced) {
    const still = await page.evaluate(() => ({
      running: document.getAnimations().filter((a) => a.playState === 'running' && (a.effect?.getComputedTiming().duration ?? 0) > 50).length,
      copyHidden: [...document.querySelectorAll('.chapter-copy')].filter((c) => Number(getComputedStyle(c).opacity) < 1).length
    }));
    add(vp, 'Reduced motion: no animation runs, all text shown', still.running === 0 && still.copyHidden === 0, `${still.running} animations running, ${still.copyHidden} chapter texts faded`);
  }

  /* ---------- frame pacing over the first screen and two chapters ---------- */
  if (!vp.reduced) {
    await go(page, 0, 600);
    if (vp.touch) { const cdp = await context.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); }
    const frames = await page.evaluate(({ dist, ms }) => new Promise((resolve) => {
      const out = []; const start = performance.now(); let last = start; const y0 = scrollY;
      const step = (now) => {
        out.push(now - last); last = now;
        const t = (now - start) / ms;
        if (t < 1) { window.scrollTo({ top: y0 + dist * t, behavior: 'instant' }); requestAnimationFrame(step); } else resolve(out.slice(2));
      };
      requestAnimationFrame(step);
    }), { dist: (stageOn ? vp.h * 0.9 : vp.h) + chH * 2, ms: 4000 });
    const sorted = [...frames].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    const slow = frames.filter((f) => f > 34).length / frames.length;
    const fps = 1000 / (frames.reduce((a, b) => a + b, 0) / frames.length);
    const note = `${fps.toFixed(0)} fps, 95% of frames under ${p95.toFixed(0)} ms, ${(slow * 100).toFixed(0)}% slow${vp.touch ? ' (CPU slowed 4x)' : ''}`;
    if (stageOn && softwareGL) rows.push({ animation: 'Frame pacing while scrolling', breakpoint: vp.name, status: 'n/a', issue: `software WebGL in this browser, not a real GPU: ${note}` });
    else rows.push({ animation: 'Frame pacing while scrolling', breakpoint: vp.name, status: slow <= 0.1 ? 'pass' : 'FAIL', issue: note });
  }

  add(vp, 'No script errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await context.close();
}

const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ...(process.env.GL_ARGS ?? '--use-gl=angle --use-angle=gl-egl --ignore-gpu-blocklist').split(' ').filter(Boolean)] });
for (const vp of MATRIX) {
  process.stderr.write(`· ${vp.name}\n`);
  try { await audit(browser, vp); } catch (err) { rows.push({ animation: 'Audit run', breakpoint: vp.name, status: 'FAIL', issue: String(err).slice(0, 200) }); }
}
await browser.close();

const dir = path.join(process.cwd(), 'tests', 'artifacts');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'animation-audit.json'), JSON.stringify({ meta, rows }, null, 2));

const fails = rows.filter((r) => r.status === 'FAIL');
console.log(`renderer: ${meta.renderer}`);
console.log(`${rows.length} checks on ${MATRIX.length} screens: ${rows.filter((r) => r.status === 'pass').length} pass, ${fails.length} fail, ${rows.filter((r) => r.status === 'n/a').length} n/a`);
for (const r of rows.filter((r) => r.status !== 'pass' && (r.status === 'FAIL' || r.animation.startsWith('Frame')))) console.log(`${r.status} | ${r.breakpoint} | ${r.animation} | ${r.issue}`);
for (const r of rows.filter((r) => r.animation.startsWith('Frame') && r.status === 'pass')) console.log(`pass | ${r.breakpoint} | ${r.animation} | ${r.issue}`);
process.exit(fails.length ? 1 : 0);
