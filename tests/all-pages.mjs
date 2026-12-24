// Opens EVERY page of the built site (found by following links from the home page, plus the sitemap and the 404)
// on a phone, a small phone, a tablet and a computer, and checks that each one works.
//   PREVIEW_URL=http://127.0.0.1:4322/ node tests/all-pages.mjs        (BROWSER=brave|firefox for another browser)
import { chromium, firefox } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import fs from 'node:fs';

const ROOT = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:4322/');
const which = process.env.BROWSER || 'chrome';
const exe = which === 'firefox' ? undefined : (which === 'brave'
  ? [process.env.BRAVE_PATH, '/usr/bin/brave-browser', '/opt/brave.com/brave/brave-browser']
  : [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome']).find((p) => p && fs.existsSync(p));
const SCREENS = [
  { name: 'phone 320x568', w: 320, h: 568, touch: true }, { name: 'phone 390x844', w: 390, h: 844, touch: true },
  { name: 'tablet 820x1180', w: 820, h: 1180, touch: true }, { name: 'computer 1440x900', w: 1440, h: 900 }
];
const SHOTS = process.env.SHOTS; // a folder: keeps a picture of every page there

const browser = which === 'firefox' ? await firefox.launch()
  : await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox', '--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] });
{ const c = await browser.newContext(); await (await c.newPage()).goto('about:blank'); await c.close(); } // the first page after launch gets no touch

// every internal address, by following links with JavaScript off (as a crawler does)
const crawl = await browser.newContext({ javaScriptEnabled: true });
const finder = await crawl.newPage();
const pages = new Map(), broken = [], ids = new Map(), wanted = [];
const queue = [ROOT.href];
try {
  const res = await crawl.request.get(new URL('sitemap-0.xml', ROOT).href);
  if (res.ok()) for (const m of (await res.text()).matchAll(/<loc>(.*?)<\/loc>/g)) queue.push(new URL(new URL(m[1]).pathname.replace(/^\//, ''), ROOT).href);
} catch { /* no sitemap: the links are enough */ }
while (queue.length) {
  const url = queue.shift(); if (pages.has(url)) continue;
  const res = await crawl.request.get(url);
  pages.set(url, res.status());
  if (!res.ok() || !(res.headers()['content-type'] || '').includes('html')) continue;
  const found = await finder.evaluate((html) => {
    const d = new DOMParser().parseFromString(html, 'text/html');
    return { links: [...d.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')), ids: [...d.querySelectorAll('[id]')].map((e) => e.id) };
  }, await res.text());
  ids.set(url, new Set(found.ids));
  for (const href of found.links) {
    if (/^(tel:|mailto:|javascript:)/.test(href)) continue;
    const to = new URL(href, url); if (to.origin !== ROOT.origin) continue;
    const hash = decodeURIComponent(to.hash.slice(1)); to.hash = '';
    wanted.push({ from: url, href, to: to.href, hash }); queue.push(to.href);
  }
}
for (const w of wanted) {
  if (pages.get(w.to) !== 200) broken.push(`${new URL(w.from).pathname}: link "${w.href}" answers ${pages.get(w.to)}`);
  else if (w.hash && ids.has(w.to) && !ids.get(w.to).has(w.hash)) broken.push(`${new URL(w.from).pathname}: link "${w.href}" points at a place that is not there`);
}
await crawl.close();
const list = [...ids.keys()];
const missing = new URL('this-page-does-not-exist/', ROOT).href;

let bad = 0, good = 0;
const say = (ok, name, why) => { if (ok) good++; else { bad++; console.log(`FAIL  ${name}${why ? ` | ${why}` : ''}`); } };
console.log(`${which}: ${list.length} pages found: ${list.map((u) => new URL(u).pathname).join(' ')}`);
say(!broken.length, 'every internal link leads somewhere', [...new Set(broken)].join('; '));

for (const s of SCREENS) {
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, hasTouch: !!s.touch, ...(which === 'firefox' ? {} : { isMobile: !!s.touch }) });
  for (const url of [...list, missing]) {
    const name = `${s.name} ${new URL(url).pathname}`, page = await ctx.newPage(), errors = [];
    const expect404 = url === missing;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !(expect404 && /404/.test(m.text()))) errors.push(m.text()); });
    page.on('response', (r) => { if (r.status() >= 400 && r.url() !== url) errors.push(`${r.status()} ${r.url()}`); });
    const res = await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(1900); // the entrance animations end
    say(res.status() === (expect404 ? 404 : 200), `${name}: answers`, `status ${res.status()}`);
    say(!errors.length, `${name}: no errors`, errors.slice(0, 3).join(' / '));
    const m = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth, seen = (e) => e.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0;
      const clip = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true; return false; };
      const label = (e) => `${e.tagName.toLowerCase()}${e.className && e.className.baseVal === undefined ? '.' + String(e.className).split(' ')[0] : ''} "${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 28)}"`;
      const text = [...document.querySelectorAll('h1,h2,h3,p,li,dt,dd,td,th,summary,a,blockquote')].filter(seen).filter((e) => !e.matches('.skip'));  // the skip link waits off screen until it has the focus
      return {
        over: document.documentElement.scrollWidth - vw, h1: document.querySelectorAll('h1').length, main: document.querySelectorAll('main').length,
        off: text.filter((e) => { const r = e.getBoundingClientRect(); return (r.right > vw + 1 || r.left < -1) && !clip(e); }).slice(0, 3).map(label),
        tiny: text.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 11 && (e.textContent || '').trim()).slice(0, 3).map(label),
        // a link inside a sentence may be as low as the line (WCAG 2.5.8); anything standing alone needs 24 px
        small: [...document.querySelectorAll('a[href],button,summary')].filter(seen).filter((e) => { const r = e.getBoundingClientRect(); return r.height < 24 && getComputedStyle(e).display !== 'inline'; }).slice(0, 3).map(label),
        dead: [...document.querySelectorAll('a:not([href])')].filter(seen).map(label),
        imgs: [...document.images].filter((i) => i.complete && !i.naturalWidth && i.loading !== 'lazy').map((i) => i.src)
      };
    });
    say(m.over <= 1, `${name}: no sideways scrolling`, `${m.over}px`);
    say(!m.off.length, `${name}: no text off the edge`, m.off.join(', '));
    say(m.h1 === 1 && m.main === 1, `${name}: one h1, one main`, `h1 ${m.h1}, main ${m.main}`);
    say(!m.tiny.length, `${name}: no text under 11px`, m.tiny.join(', '));
    say(!m.small.length, `${name}: buttons tall enough`, m.small.join(', '));
    say(!m.dead.length, `${name}: no buttons that do nothing`, `${m.dead.length}: ${[...new Set(m.dead)].slice(0, 3).join(', ')}`);
    say(!m.imgs.length, `${name}: pictures load`, m.imgs.join(', '));
    if (which !== 'firefox' && s.w !== 320) {
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      say(!axe.violations.length, `${name}: accessibility (axe, WCAG AA)`, axe.violations.map((v) => `${v.id} x${v.nodes.length} ${v.nodes[0].target}`).join('; '));
    }
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${s.w}-${new URL(url).pathname.replace(/\W+/g, '_') || 'home'}.png` }); }
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(`\n${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
