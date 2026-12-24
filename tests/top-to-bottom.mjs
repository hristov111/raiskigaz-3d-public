// Scrolls every page from top to bottom on many screens and with the settings people really use, and looks at what
// can be read and pressed at every stop: text over text, text cut off or off the edge, buttons covered by something.
//   PREVIEW_URL=http://127.0.0.1:4322/ node tests/top-to-bottom.mjs    (ONLY=390x844 one set-up, PAGES=/,/faq/ , SHEETS=<folder> keeps pictures,
//                                                                      BROWSER=brave|webkit|firefox)
import * as pw from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:4322/');
const which = process.env.BROWSER || 'chrome', own = which === 'webkit' || which === 'firefox';
// Playwright's own Safari engine: the build it asks for, or else any that is already on the machine
const spare = () => { const dir = path.join(os.homedir(), '.cache/ms-playwright'); const w = fs.existsSync(dir) ? fs.readdirSync(dir).filter((d) => d.startsWith('webkit-')).sort().pop() : null; return w && path.join(dir, w, 'pw_run.sh'); };
const exe = own ? (which === 'webkit' && !fs.existsSync(pw.webkit.executablePath()) ? spare() : undefined) : (which === 'brave' ? ['/usr/bin/brave-browser', '/opt/brave.com/brave/brave-browser'] : [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome']).find((p) => p && fs.existsSync(p));
const phones = [[280, 653], [320, 568], [344, 882], [360, 640], [360, 800], [375, 667], [390, 844], [393, 852], [412, 915], [430, 932], [568, 320], [667, 375], [844, 390], [932, 430]];
const tablets = [[600, 960], [768, 1024], [820, 1180], [1024, 768], [1024, 1366], [1180, 820]];
const computers = [[1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 1080], [2560, 1080], [2560, 1440], [1080, 1920]];
const SETUPS = [
  ...[...phones, ...tablets].map(([w, h]) => ({ name: `${w}x${h}`, w, h, touch: true })), ...computers.map(([w, h]) => ({ name: `${w}x${h}`, w, h })),
  { name: '390x844 large text 150%', w: 390, h: 844, touch: true, text: 1.5 }, { name: '390x844 large text 200%', w: 390, h: 844, touch: true, text: 2 },
  { name: '1440x900 large text 150%', w: 1440, h: 900, text: 1.5 }, { name: '1280x800 zoom 200%', w: 640, h: 400 }, { name: '1280x1024 zoom 400%', w: 320, h: 256 },
  { name: '390x844 reduced motion', w: 390, h: 844, touch: true, reduced: true }, { name: '1440x900 reduced motion', w: 1440, h: 900, reduced: true },
  { name: '390x844 no JavaScript', w: 390, h: 844, touch: true, nojs: true }, { name: '1440x900 no JavaScript', w: 1440, h: 900, nojs: true },
  { name: '390x844 no WebGL', w: 390, h: 844, touch: true, nogl: true }, { name: '390x844 dark mode', w: 390, h: 844, touch: true, dark: true },
  { name: '390x844 high contrast', w: 390, h: 844, touch: true, forced: true }, { name: '1440x900 high contrast', w: 1440, h: 900, forced: true }
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name));

const launch = () => (own ? pw[which].launch(exe ? { executablePath: exe } : {}) : pw.chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] }));
const browser = await launch();
{ const c = await browser.newContext(); await (await c.newPage()).goto('about:blank'); await c.close(); } // the first page after launch gets no touch

let paths = process.env.PAGES?.split(',');
if (!paths) { const r = await (await browser.newContext()).request.get(new URL('sitemap-0.xml', ROOT).href); paths = [...(await r.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => new URL(m[1]).pathname); }

// runs in the page at every stop
const look = () => {
  const vw = document.documentElement.clientWidth, vh = innerHeight, out = { over: [], cut: [], edge: [], covered: [] }, inks = [];
  const solid = (e) => { let o = 1; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.visibility === 'hidden' || s.display === 'none') return 0; o *= +s.opacity; } return o; };
  const name = (e) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''} "${e.textContent.trim().replace(/\s+/g, ' ').slice(0, 26)}"`;
  const fixed = (e) => { for (let p = e; p; p = p.parentElement) if (getComputedStyle(p).position === 'fixed') return true; return false; };
  const bar = [...document.querySelectorAll('header')].find((h) => getComputedStyle(h).position === 'fixed')?.getBoundingClientRect().bottom ?? 0;
  const items = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const t = walk.currentNode, e = t.parentElement; if (!t.textContent.trim() || e.closest('[aria-hidden=true],script,style,noscript,svg,.skip,.sr-only')) continue;
    const r = document.createRange(); r.selectNodeContents(t);
    const rects = [...r.getClientRects()].filter((b) => b.width > 2 && b.height > 2 && b.bottom > 0 && b.top < vh);
    if (!rects.length || !e.checkVisibility() || solid(e) < 0.6) continue; // a closed fold-out is not visible
    // what a box with hidden overflow really shows
    let L = -1e9, R = 1e9, T = -1e9, B = 1e9, scroller = false;
    for (let p = e; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const b = p.getBoundingClientRect(); L = Math.max(L, b.left); R = Math.min(R, b.right); T = Math.max(T, b.top); B = Math.min(B, b.bottom); if (/auto|scroll/.test(s.overflowX + s.overflowY)) scroller = true; } }
    if (e.closest('.line')) continue; // the wholesale heading rises line by line with the scroll; animation-audit.mjs checks it at rest
    const shown = rects.filter((b) => b.right > L && b.left < R && b.bottom > T && b.top < B);
    if (!shown.length) continue;
    for (const b of shown) {
      if (b.right > vw + 1.5 || b.left < -1.5) out.edge.push(name(e));
      else if (!scroller && !e.closest('section.hero') && (b.right > R + 2 || b.left < L - 2 || b.bottom > B + b.height * 0.3 || b.top < T - b.height * 0.3)) out.cut.push(name(e));
      // the letters themselves, not the line box around them: big headings have lines tighter than their boxes
      const f = parseFloat(getComputedStyle(e).fontSize) * 0.36, m = (b.top + b.bottom) / 2;
      items.push({ e, b: { left: b.left, right: b.right, top: m - f, bottom: m + f, height: 2 * f }, fixed: fixed(e) });
      const cs = getComputedStyle(e), big = f / 0.36 >= 24 || (f / 0.36 >= 18.6 && +cs.fontWeight >= 700);
      if (solid(e) > 0.97 && (b.top >= bar || fixed(e)) && b.top > 0 && b.bottom < vh && b.left >= 0 && b.right <= vw && !e.getAnimations().length && (!cs.webkitTextStrokeWidth || cs.webkitTextStrokeWidth === '0px')) inks.push({ n: name(e), c: cs.color, need: big ? 3 : 4.5, x: b.left, y: b.top, w: b.width, h: b.height });
    }
  }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const p = items[i], q = items[j]; if (p.e === q.e || p.fixed !== q.fixed) continue; // text goes under the fixed top bar while it scrolls
    const x = Math.min(p.b.right, q.b.right) - Math.max(p.b.left, q.b.left), y = Math.min(p.b.bottom, q.b.bottom) - Math.max(p.b.top, q.b.top);
    if (x > 4 && y > Math.min(p.b.height, q.b.height) * 0.35) out.over.push(`${name(p.e)} + ${name(q.e)}`);
  }
  for (const a of document.querySelectorAll('a[href],button,summary')) {
    const b = a.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
    if (a.closest('[inert]') || a.matches('.skip') || b.width < 3 || x < 0 || x > vw || y < 4 || y > vh - 4 || (y < bar + 4 && !fixed(a)) || solid(a) < 0.9) continue;
    const hit = document.elementFromPoint(x, y);
    if (hit && !a.contains(hit) && !hit.contains(a)) out.covered.push(`${name(a)} under ${name(hit)}`);
  }
  for (const k of Object.keys(out)) out[k] = [...new Set(out[k])];
  return { out, inks };
};

// contrast from the real pixels: the colour of the letters against the colour that fills most of the box around them
const lum = (c) => { const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
async function contrast(page, inks) {
  if (!inks.length) return [];
  const { data, info } = await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const k = info.width / page.viewportSize().width, bad = [];
  for (const t of inks) {
    if (!/^rgba?\(/.test(t.c)) continue;
    const c = t.c.match(/[\d.]+/g).map(Number); if (c.length > 3 && c[3] < 0.95) continue;
    const bins = new Map();
    for (let y = Math.max(0, Math.floor((t.y - 2) * k)); y < Math.min(info.height, (t.y + t.h + 2) * k); y++) for (let x = Math.max(0, Math.floor((t.x - 3) * k)); x < Math.min(info.width, (t.x + t.w + 3) * k); x++) {
      const q = (y * info.width + x) * 3, p = [data[q], data[q + 1], data[q + 2]];
      if (Math.abs(p[0] - c[0]) + Math.abs(p[1] - c[1]) + Math.abs(p[2] - c[2]) < 60) continue; // the letters
      const key = (p[0] >> 4) * 256 + (p[1] >> 4) * 16 + (p[2] >> 4), v = bins.get(key) ?? [0, 0, 0, 0]; v[0]++; v[1] += p[0]; v[2] += p[1]; v[3] += p[2]; bins.set(key, v);
    }
    const top = [...bins.values()].sort((a, b) => b[0] - a[0])[0]; if (!top) { bad.push(`${t.n} cannot be told from its background`); continue; }
    const got = ratio(c, [top[1] / top[0], top[2] / top[0], top[3] / top[0]]);
    if (got < t.need - 0.05) bad.push(`${t.n} ${got.toFixed(1)} of ${t.need}`);
  }
  return bad;
}

const LABEL = { over: 'text over text', cut: 'text cut off', edge: 'text off the edge', covered: 'button covered', faint: 'too little contrast' };
let stops = 0; const found = new Map(), note = (what, setup, y) => { const k = what; if (!found.has(k)) found.set(k, []); found.get(k).push(`${setup}@${y}`); };
for (const s of SETUPS) {
  const options = { viewport: { width: s.w, height: s.h }, hasTouch: !!s.touch, javaScriptEnabled: !s.nojs, reducedMotion: s.reduced ? 'reduce' : 'no-preference', colorScheme: s.dark ? 'dark' : 'light', ...(s.forced ? { forcedColors: 'active' } : {}), ...(which === 'firefox' ? {} : { isMobile: !!s.touch }) };
  const ctx = await browser.newContext(options);
  if (s.nogl) await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  // a larger text size, in place before the page measures itself, as when it is set in the browser
  if (s.text) await ctx.addInitScript((t) => { new MutationObserver((_, o) => { if (!document.head) return; o.disconnect(); const e = document.createElement('style'); e.textContent = `html{font-size:${t * 100}%!important}`; document.head.append(e); }).observe(document, { childList: true, subtree: true }); }, s.text);
  for (const at of paths) {
    const page = await ctx.newPage(), errors = [], where = `${at} ${s.name}`;
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL(at.slice(1), ROOT).href, { waitUntil: 'load', timeout: 90000 });
    await page.waitForTimeout(2300);
    let y = 0, n = 0;
    for (;;) {
      const clean = async () => { const { out, inks } = await page.evaluate(look); return { ...out, faint: s.forced ? [] : await contrast(page, inks) }; };
      let r = await clean(); stops++;
      // something may have been caught half-way through an animation: only what is still there a second later counts
      if (Object.values(r).some((v) => v.length)) { await page.waitForTimeout(1100); const b = await clean(); r = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.filter((x) => b[k].some((z) => z.split(' ').slice(0, 2).join() === x.split(' ').slice(0, 2).join()))])); }
      for (const [k, v] of Object.entries(r)) for (const x of v) note(`${LABEL[k]} | ${at} | ${x}`, s.name, y);
      if (process.env.SHEETS) { const dir = `${process.env.SHEETS}/${(which + ' ' + where).replace(/[^\w%]+/g, '_')}`; fs.mkdirSync(dir, { recursive: true }); await page.screenshot({ path: `${dir}/${String(n).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 70 }); }
      const moved = await page.evaluate(({ step }) => { const a = scrollY; scrollTo({ top: a + step, behavior: 'instant' }); return [a, scrollY, document.documentElement.scrollHeight]; }, { step: Math.round(s.h * 0.55) });
      n++; if (moved[1] <= moved[0] + 1 || n > 90) break;
      y = Math.round(moved[1]); await page.waitForTimeout(650);
    }
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) note(`page scrolls sideways | ${at} | ${over}px`, s.name, 0);
    for (const e of errors) note(`script error | ${at} | ${e}`, s.name, 0);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
for (const [k, v] of [...found].sort((a, b) => b[1].length - a[1].length)) console.log(`FAIL  ${k}\n        ${[...new Set(v)].slice(0, 9).join(', ')}${v.length > 9 ? ` … ${v.length} in all` : ''}`);
console.log(`\n${which}: ${paths.length} page(s), ${SETUPS.length} set-ups, ${stops} stops, ${found.size} different problems`);
process.exit(found.size ? 1 : 0);
