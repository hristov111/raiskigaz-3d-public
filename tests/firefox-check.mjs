// The page in the installed Firefox, driven through geckodriver (no test-runner browser build needed).
//   PREVIEW_URL=http://127.0.0.1:4322/ node tests/firefox-check.mjs
// Checks that the page starts, which way it draws the bottles, the features the stylesheet leans on, every section
// on the way down, and anything Firefox reports as an error. Saves a picture of each scene to tests/artifacts/firefox/.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.env.PREVIEW_URL || 'http://127.0.0.1:4322/';
const PORT = 4460;
const out = path.join(process.cwd(), 'tests', 'artifacts', 'firefox');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const SIZES = [{ name: '1440x900', w: 1440, h: 900 }, { name: '768x1024', w: 768, h: 1024 }, { name: '500x900', w: 500, h: 900 }];

const driver = spawn('geckodriver', ['--port', String(PORT)], { stdio: ['ignore', 'ignore', 'pipe'] });
let driverLog = '';
driver.stderr.on('data', (d) => { driverLog = (driverLog + d).slice(-6000); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = `http://127.0.0.1:${PORT}`;
async function wd(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) });
  const j = await r.json();
  if (j.value && j.value.error) throw new Error(`${j.value.error}: ${j.value.message}`);
  return j.value;
}
for (let i = 0; i < 40; i++) { try { await fetch(base + '/status'); break; } catch { await sleep(250); } }

const rows = [];
const add = (size, name, ok, note = '') => { rows.push({ size, name, ok, note }); console.log(`${ok ? 'pass' : 'FAIL'} | ${size} | ${name}${note ? ' | ' + note : ''}`); };
let session;
try {
  const created = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless'] } } } });
  session = created.sessionId;
  const s = `/session/${session}`;
  console.log(`Firefox ${created.capabilities.browserVersion}`);

  // Errors: the classic WebDriver protocol cannot see the console (and the newer one drops this Firefox's
  // session), so a listener goes in as soon as the page is up and the page's own end state vouches for the start.
  const errors = [];
  const js = (script, args = []) => wd('POST', `${s}/execute/sync`, { script, args });
  const shot = async (size, name) => fs.writeFileSync(path.join(out, `${size}-${name}.png`), Buffer.from(await wd('GET', `${s}/screenshot`), 'base64'));
  const go = (y) => js('window.scrollTo({ top: arguments[0], behavior: "instant" }); return scrollY;', [Math.round(y)]);

  for (const size of SIZES) {
    await wd('POST', `${s}/window/rect`, { width: size.w, height: size.h + 85 });
    await wd('POST', `${s}/url`, { url: URL });
    await sleep(6000);
    await js(`window.__errs = []; addEventListener('error', (e) => window.__errs.push(String(e.message))); addEventListener('unhandledrejection', (e) => window.__errs.push(String(e.reason)));`);
    const info = await js(`
      const c = document.documentElement.classList;
      const sup = (p, v) => CSS.supports(p, v);
      return {
        vw: innerWidth, vh: innerHeight, classes: [...c].join(' '),
        mode: c.contains('is-3d') ? (c.contains('stage-ready') ? '3D' : '3D not ready') : c.contains('scrub') ? 'frames' : 'stills',
        webgl2: !!document.createElement('canvas').getContext('webgl2'),
        features: {
          '@property': typeof CSS.registerProperty === 'function', 'content-visibility': sup('content-visibility', 'auto'), 'color-mix': sup('color', 'color-mix(in srgb, red 50%, blue)'),
          'translate/scale/rotate': sup('translate', '10px 0') && sup('scale', '1.1'), 'svh units': sup('height', '1svh'), 'container queries': sup('container-type', 'size'),
          'text-wrap balance': sup('text-wrap', 'balance'), 'web animations': typeof Element.prototype.animate === 'function', 'createImageBitmap': typeof createImageBitmap === 'function'
        },
        h1: document.querySelector('h1').getBoundingClientRect().width > 100,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        fonts: document.fonts.check('700 20px Onest')
      };`);
    add(size.name, 'Page starts and its scripts ran to the end', info.classes.includes('js') && info.classes.includes('settled') && (info.mode !== '3D not ready'), `inner ${info.vw}x${info.vh}, bottles drawn as: ${info.mode}, WebGL2 ${info.webgl2 ? 'yes' : 'no'}`);
    const missing = Object.entries(info.features).filter(([, v]) => !v).map(([k]) => k);
    add(size.name, 'Features the page leans on', missing.length === 0, missing.length ? `missing: ${missing.join(', ')}` : 'all present');
    add(size.name, 'Headline shows, font loaded, no sideways overflow', info.h1 && info.fonts && !info.overflow, `headline ${info.h1}, font ${info.fonts}, overflow ${info.overflow}`);
    await shot(size.name, '1-first-screen');

    const at = await js(`
      const t = document.querySelector('#products'), n = t.querySelectorAll('.chapter').length, ch = t.offsetHeight / n;
      const foot = (() => { const z = t.querySelector('.travel-stage'), zs = getComputedStyle(z); return zs.display === 'none' ? 0 : (parseFloat(zs.top) || 0) + z.offsetHeight; })();
      const st = parseFloat(getComputedStyle(t.querySelector('.chapter-copy')).top) || 0, top = (el) => el.getBoundingClientRect().top + scrollY;
      const w = document.querySelector('#wholesale');
      const sticky = getComputedStyle(t.querySelector('.chapter-copy')).position === 'sticky';
      return { sticky, c: [0, 1, 2, 3].map((i) => Math.round(sticky || foot ? top(t) + (i + 0.5) * ch - (sticky ? st : foot) : top(t.querySelectorAll('.chapter')[i]) + 40)), ws: Math.round(top(w) + Math.max(0, w.offsetHeight - innerHeight) * 0.75),
        quote: Math.round(top(document.querySelector('#quote'))), end: document.documentElement.scrollHeight - innerHeight };`);

    // chapters: text at rest and readable, each in its own room
    const rooms = new Set(); const bad = [];
    for (let i = 0; i < 4; i++) {
      await go(at.c[i]); await sleep(1300);
      const c = await js(`
        const ch = document.querySelectorAll('.chapter')[arguments[0]], copy = ch.querySelector('.chapter-copy'), h2 = ch.querySelector('h2');
        const lum = (col) => { const [r, g, b] = col.match(/[\\d.]+/g).slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const room = getComputedStyle(document.querySelector('.room')).backgroundColor;
        const l1 = lum(getComputedStyle(h2).color), l2 = lum(room);
        const r = copy.getBoundingClientRect();
        return { room, opacity: Number(getComputedStyle(copy).opacity), contrast: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), inView: r.top < innerHeight && r.bottom > 0,
          ping: [...ch.querySelectorAll('.dot')].some((d) => d.getAnimations({ subtree: true }).some((a) => a.playState === 'running')) };`, [i]);
      rooms.add(c.room);
      if (c.opacity < 0.95) bad.push(`bottle ${i + 1}: text at ${Math.round(c.opacity * 100)}%`);
      if (c.contrast < 4.5) bad.push(`bottle ${i + 1}: heading contrast ${c.contrast.toFixed(1)}`);
      if (!c.inView) bad.push(`bottle ${i + 1}: text off screen`);
      if (i === 1) await shot(size.name, '2-bottle-2');
    }
    add(size.name, 'Four chapters: text at rest and readable', bad.length === 0, bad.join('; '));
    add(size.name, 'Each chapter has its own room colour', rooms.size === 4, `${rooms.size} colours`);

    // wholesale: reveals done, words and ticker moving
    await go(at.ws); await sleep(1600);
    const m1 = await js(`return [...document.querySelectorAll('.ws-word .marquee, .ticker .marquee')].map((m) => getComputedStyle(m).transform);`);
    await sleep(500);
    const w = await js(`
      const li = document.querySelector('.terms li:last-child');
      return { marq: [...document.querySelectorAll('.ws-word .marquee, .ticker .marquee')].map((m) => getComputedStyle(m).transform), liOpacity: Number(getComputedStyle(li).opacity), count: document.querySelector('[data-count]').textContent };`);
    await shot(size.name, '3-wholesale');
    add(size.name, 'Wholesale: list revealed, number counted up', w.liOpacity > 0.9 && Number(w.count) > 0, `last line at ${Math.round(w.liOpacity * 100)}%, first number ${w.count}`);
    add(size.name, 'Running words move', m1.slice(0, 2).some((t, i) => t !== w.marq[i]), '');

    await go(at.quote); await sleep(1500);
    const t1 = await js(`return getComputedStyle(document.querySelector('.ticker .marquee')).transform;`);
    await sleep(400);
    const q = await js(`return { ticker: getComputedStyle(document.querySelector('.ticker .marquee')).transform, digits: document.querySelector('.sheet-phone').classList.contains('in'), settled: document.documentElement.classList.contains('settled') };`);
    await shot(size.name, '4-quote');
    add(size.name, 'Ticker moves, phone number rolled in', t1 !== q.ticker && q.digits, `ticker ${t1 !== q.ticker}, digits ${q.digits}`);

    await go(at.end); await sleep(1200);
    const f = await js(`const r = document.querySelector('#contact').getBoundingClientRect(); return { footer: r.height > 100 && r.top < innerHeight, settled: document.documentElement.classList.contains('settled'), overflow: document.documentElement.scrollWidth > innerWidth + 1 };`);
    await shot(size.name, '5-footer');
    add(size.name, 'Footer laid out, lower sections settled, no overflow', f.footer && f.settled && !f.overflow, `footer ${f.footer}, settled ${f.settled}, overflow ${f.overflow}`);

    // smoothness on the way back up (software drawing in headless Firefox: a sanity check, not a benchmark)
    await js(`
      window.__fr = null; const out = []; const t0 = performance.now(); let last = t0; const y0 = scrollY;
      const step = (t) => { out.push(t - last); last = t; const k = (t - t0) / 3000; if (k < 1) { scrollTo({ top: y0 * (1 - k), behavior: 'instant' }); requestAnimationFrame(step); } else { const f = out.slice(2).sort((a, b) => a - b); window.__fr = { fps: Math.round(f.length / 3), p95: Math.round(f[Math.floor(f.length * 0.95)]) }; } };
      requestAnimationFrame(step);`);
    let fr = null;
    for (let i = 0; i < 40 && !fr; i++) { await sleep(250); fr = await js('return window.__fr;'); }
    fr ??= { fps: 0, p95: 999 };
    add(size.name, 'Scrolls the whole page without stalling', fr.p95 < 120, `${fr.fps} frames a second, 95% of frames under ${fr.p95} ms (headless, software drawing)`);
    await sleep(600);
    errors.splice(0, errors.length, ...(await js('return window.__errs;')));
    add(size.name, 'No script error on the way down and back', errors.length === 0, errors.slice(0, 3).join(' || '));
  }
} catch (e) {
  console.log('could not finish:', e.message);
  console.log(driverLog.split('\n').filter((l) => /crash|fatal|abort|GLX|EGL|killed|signal|WARN|ERROR/i.test(l)).slice(-12).join('\n'));
  process.exitCode = 1;
} finally {
  if (session) await wd('DELETE', `/session/${session}`).catch(() => {});
  // a snap-packaged geckodriver only takes signals from inside its own confinement
  let stopped = false;
  try { stopped = driver.kill(); } catch { /* not permitted */ }
  if (!stopped) spawnSync('snap', ['run', '--shell', 'firefox.geckodriver', '-c', `kill ${driver.pid}`]);
}
const failed = rows.filter((r) => !r.ok).length;
console.log(`\n${rows.length} checks in Firefox: ${rows.length - failed} pass, ${failed} fail. Pictures in ${out}`);
fs.writeFileSync(path.join(out, 'firefox-check.json'), JSON.stringify(rows, null, 1));
process.exit(failed || process.exitCode ? 1 : 0);
