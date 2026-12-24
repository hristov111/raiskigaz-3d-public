import Lenis from 'lenis';
import { S } from './stage-state';

declare global {
  interface Window { __lenis?: Lenis; __stage?: (mount: (el: HTMLElement, base: string) => boolean) => void; __stageMount?: (el: HTMLElement, base: string) => boolean }
}

interface Room { room: string; fg: string; muted: string; glow: string; plateBg: string; plateFg: string; btnBg: string; btnFg: string; dark: boolean }

const root = document.documentElement;
root.classList.add('js');

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const smooth = (t: number) => t * t * (3 - 2 * t);

const main = document.getElementById('main')!;
const ROOMS = JSON.parse(main.dataset.rooms!) as { hero: Room; night: Room; wholesale: Room; paper: Room; chapters: Room[] };
const FRAMES = Number(main.dataset.frames);
const BASE = main.dataset.base ?? '/';

const motionOk = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const webgl2 = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })();

/** Write a custom property only when its value changes, so an idle scroll frame costs no style work. */
const written = new WeakMap<HTMLElement, Map<string, string>>();
function setVar(el: HTMLElement, name: string, value: string) {
  let map = written.get(el);
  if (!map) written.set(el, (map = new Map()));
  if (map.get(name) === value) return;
  map.set(name, value);
  el.style.setProperty(name, value);
}

const hero = document.getElementById('top')!;
// --h, --mx and --my do not inherit (see global.css): they are written on exactly the elements whose rules read them
const heroScrolled = [...hero.querySelectorAll<HTMLElement>('.hero-top,.hero-bottom,.hero-flood,.hero-wall,.cash,.hero-front,.hero-hint')];
const heroPointed = [...hero.querySelectorAll<HTMLElement>('.cash,.doodles')];
const heroPin = hero.querySelector<HTMLElement>('.hero-pin')!;
/** The box the first-screen bottle is drawn into. */
const heroStage = hero.querySelector<HTMLElement>('.hero-stage')!;
const heroStage2 = hero.querySelector<HTMLElement>('.hero-stage2')!;
const travel = document.getElementById('products')!;
const chapters = [...travel.querySelectorAll<HTMLElement>('.chapter')];
const copies = chapters.map((c) => c.querySelector<HTMLElement>('.chapter-copy')!);
const ghosts = chapters.map((c) => c.querySelector<HTMLElement>('.ghost'));
const firstCopy = copies[0];
const travelStage = travel.querySelector<HTMLElement>('.travel-stage')!;
const wholesale = document.getElementById('wholesale')!;
const wsVisual = wholesale.querySelector<HTMLElement>('.wholesale-visual')!;
const wsCopy = wholesale.querySelector<HTMLElement>('.wholesale-copy')!;
const quote = document.getElementById('quote')!;
const faq = document.getElementById('faq')!;
const bar = document.getElementById('bar')!;
const roomEl = document.querySelector<HTMLElement>('.room')!;
const roomLights = [...roomEl.querySelectorAll<HTMLElement>('.room-glow,.room-shadow')];
const scrubCanvas = document.getElementById('scrub');
const reveals = [...wholesale.querySelectorAll<HTMLElement>('.rise, .line, .terms li')].map((el) => ({ el, d: Number(el.style.getPropertyValue('--d')) }));
const counts = [...wholesale.querySelectorAll<HTMLElement>('[data-count]')].map((el) => ({ el, n: Number(el.dataset.count), li: el.closest('li') as HTMLElement }));

/* ---------- which way the bottles are drawn: 3D stage, canvas frames, or stills ---------- */
let scrubbing = false;
let holdPx = 0;
const warmed: HTMLImageElement[] = [];
let heroPinned = false;
/** Phones and tablets: the chapters' text scrolls with the page and is never moved from here (see global.css). */
let flowing = false;
let wsSide = false;
/* ---------- the height of the screen, held still ---------- */
// A phone's address bar folds away and comes back while the page scrolls. Safari and Chrome on Android keep svh and
// lvh still through that; other iPhone browsers and the ones inside apps do not, and iPhones before iOS 27 do not
// hold the reader's place either. Every chapter's height comes from the screen's, so there each fold of the bar
// threw the text hundreds of pixels up or down. The height is therefore read once, given to the stylesheet in
// pixels (--sv, --lv), and read again only when the screen itself changes: turned, resized, or split.
const touch = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
const BAR_FOLD = 160;   // px: more than any browser's bars take up
const held = { w: 0, small: 0, large: 0 };
const ruler = document.createElement('div');
ruler.style.cssText = 'position:absolute;top:0;left:0;width:1px;visibility:hidden;pointer-events:none';
function tall(unit: 's' | 'l') {
  ruler.style.height = CSS.supports('height', '1svh') ? `100${unit}vh` : '100vh';
  return ruler.getBoundingClientRect().height || window.innerHeight;
}
function holdHeight() {
  const w = root.clientWidth;   // not innerWidth, which a pinch zoom changes
  document.body.append(ruler);
  const small = tall('s');
  let large = Math.max(small, tall('l'));
  ruler.remove();
  const turned = !touch || w !== held.w || Math.abs(small - held.small) > BAR_FOLD;
  // at the very top the bar is out, so a smaller height there is the true one (the page was opened with it folded)
  if (turned || (small < held.small && window.scrollY < 4)) {
    if (small !== held.small) root.style.setProperty('--sv', `${small / 100}px`);
    held.w = w; held.small = small;
    if (turned) held.large = 0;
    const wide = window.matchMedia('(min-width: 900px)').matches;
    root.classList.toggle('pin-hero', small >= 700 || (wide && small >= 640));
    root.classList.toggle('pin-wholesale', wide && small >= 640 && w >= small);
  }
  // the 3D canvas is as tall as the screen can get, so the bar never resizes it. Where the browser does not say how
  // tall that is, the phone's own screen does, within the height its bars could free
  if (touch) {
    const side = w > held.small ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
    large = Math.max(large, Math.min(side, held.small + BAR_FOLD));
  }
  if (large > held.large) { held.large = large; root.style.setProperty('--lv', `${large}px`); }
}

function setMode() {
  holdHeight();
  // live 3D wherever WebGL2 exists, at any screen size; bottle frames on a canvas where it does not
  S.stage = motionOk && webgl2;
  scrubbing = motionOk && !webgl2;
  root.classList.toggle('is-3d', S.stage);
  root.classList.toggle('scrub', scrubbing);
  layout();
  // The two first-screen labels start downloading now, alongside the 3D code, instead of after it has arrived and
  // run: on a slow link that is the difference between the bottles appearing in 3 s and in well under.
  if (S.stage && !warmed.length) {
    for (const ch of [...chapters].slice(0, 2)) {
      const img = new Image();
      img.crossOrigin = 'anonymous';   // the same kind of request three.js makes, so the two are one download
      img.src = `${BASE}labels/${ch.dataset.product}.webp`;
      warmed.push(img);   // kept, so the stage's own request for the same file is answered from memory
    }
  }
}

/** Called by src/stage/boot.ts, which the browser fetches alongside this file, once the 3D code has arrived. */
window.__stage = (mount) => {
  if (!S.stage) return;
  if (mount(document.querySelector<HTMLElement>('.stage')!, BASE)) return;
  // the browser offered WebGL2 but could not start it: fall back to the frames
  S.stage = false; scrubbing = true;
  root.classList.remove('is-3d'); root.classList.add('scrub');
  layout(); schedule();
};
/** Things that only change with the layout: where a chapter's text comes to rest, and how wide the marquees are. */
function layout() {
  heroPinned = getComputedStyle(heroPin).position === 'sticky';
  wsSide = getComputedStyle(wsCopy).position === 'sticky';
  S.zTravel.top = parseFloat(getComputedStyle(travelStage).top) || 0;
  S.zTravel.h = travelStage.offsetHeight;
  S.zTravel.cx = travelStage.getBoundingClientRect().left + travelStage.offsetWidth / 2;
  const copy = getComputedStyle(firstCopy);
  flowing = copy.position !== 'sticky';
  // pinned text comes to rest at its own top; flowing text is measured from the foot of the bottle's box
  holdPx = flowing ? (S.zTravel.h ? S.zTravel.top + S.zTravel.h : window.innerHeight * 0.6) : parseFloat(copy.top) || 0;
  if (wsSide) S.zWs = null;
  for (const m of marquees) { const half = m.el.scrollWidth / 2; if (half !== m.half || !m.anim) { m.half = half; run(m); } }
}

/* ---------- smooth scroll (fine pointer, motion allowed) ---------- */
if (motionOk && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const lenis = new Lenis({ lerp: 0.11, anchors: { offset: -64 } });
  window.__lenis = lenis;
  const raf = (time: number) => { lenis.raf(time); requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
}

/* ---------- rooms ---------- */
function paint(el: HTMLElement, r: Room) {
  const s = el.style;
  s.setProperty('--room', r.room);
  s.setProperty('--fg', r.fg);
  s.setProperty('--muted', r.muted);
  s.setProperty('--glow', r.glow);
  s.setProperty('--plate-bg', r.plateBg);
  s.setProperty('--plate-fg', r.plateFg);
  s.setProperty('--btn-bg', r.btnBg);
  s.setProperty('--btn-fg', r.btnFg);
  el.dataset.dark = String(r.dark);
}

const nearNow: boolean[] = [];
let familyAsked = false;
let lit = false;
/** The room on stage. Only the fixed room layer and the travel section read it: each chapter carries its own text
 *  colours (set once, below), and the other sections have theirs in the stylesheet. Painting the whole document
 *  instead restyled every element on the page at each change of room. */
function paintRoom(r: Room) {
  roomEl.style.setProperty('--room', r.room);
  roomEl.style.setProperty('--glow', r.glow);
  roomEl.dataset.dark = String(r.dark);
  travel.style.setProperty('--room', r.room);
}
chapters.forEach((ch, i) => {
  const r = ROOMS.chapters[i], st = ch.style;
  st.setProperty('--fg', r.fg); st.setProperty('--muted', r.muted); st.setProperty('--glow', r.glow);
  st.setProperty('--plate-bg', r.plateBg); st.setProperty('--plate-fg', r.plateFg);
  st.setProperty('--btn-bg', r.btnBg); st.setProperty('--btn-fg', r.btnFg);
});
let roomKey = '';
let barKey = '';
let lastY = window.scrollY;
let lastT = performance.now();
let raf = 0;

function measure() {
  raf = 0;

  /* --- read: every measurement first, so the frame lays out once --- */
  const vh = window.innerHeight;
  const now = performance.now();
  const y = window.scrollY;
  const hr = hero.getBoundingClientRect();
  const pr = heroPin.getBoundingClientRect();
  const hb = hr.bottom > -vh ? heroStage.getBoundingClientRect() : null;
  const hb2 = hb ? heroStage2.getBoundingClientRect() : null;
  const tr = travel.getBoundingClientRect();
  const wr = wholesale.getBoundingClientRect();
  const qr = quote.getBoundingClientRect();
  const faqTop = faq.getBoundingClientRect().top;
  const bh = bar.offsetHeight;
  const nearWholesale = wr.top < vh * 1.2 && wr.bottom > -vh * 0.2;
  const vr = S.stage && !wsSide ? wsVisual.getBoundingClientRect() : null;
  const tops = motionOk && nearWholesale ? reveals.map((r) => r.el.getBoundingClientRect().top) : null;
  const liTops = motionOk && nearWholesale ? counts.map((c) => c.li.getBoundingClientRect().top) : null;

  /* --- state --- */
  const dt = Math.max(1, now - lastT) / 1000;
  S.vel += ((Math.abs(y - lastY) / vh) / dt - S.vel) * 0.25;
  lastY = y;
  lastT = now;
  S.hero = heroPinned ? clamp01(-hr.top / Math.max(1, hr.height - pr.height)) : clamp01(-hr.top / (hr.height * 0.7));
  if (hb) { S.zHero.cx = hb.left + hb.width / 2; S.zHero.top = hb.top; S.zHero.bottom = hb.bottom; S.zHero.w = hb.width; }
  if (hb2) { S.zHero2.cx = hb2.left + hb2.width / 2; S.zHero2.top = hb2.top; S.zHero2.bottom = hb2.bottom; S.zHero2.w = hb2.width; }
  if (vr) S.zWs = { cx: vr.left + vr.width / 2, top: vr.top, bottom: vr.bottom };
  const chH = tr.height / chapters.length;
  // cf counts chapters from the line where a chapter's text comes to rest
  S.cf = (holdPx - tr.top) / chH;
  S.chapter = clamp(Math.floor(S.cf), 0, chapters.length - 1);
  S.build = clamp01((vh - wr.top) / vh);
  S.live = qr.top > 0;
  const moving = S.stage || scrubbing;

  /* --- write --- */
  const hv = S.hero.toFixed(3);
  for (const el of heroScrolled) setVar(el, '--h', hv);
  // the tapes in front of the bottles are outside the bottles' boxes (they have to sit above the 3D canvas), so they are told where the boxes are
  if (hb && hb2) {
    setVar(hero, '--sx', String(Math.round(hb.left - pr.left)));
    setVar(hero, '--sy', String(Math.round(hb.top - pr.top)));
    setVar(hero, '--sw', String(Math.round(hb.width)));
    setVar(hero, '--sh', String(Math.round(hb.height)));
    setVar(hero, '--sx2', String(Math.round(hb2.left - pr.left)));
    setVar(hero, '--sw2', String(Math.round(hb2.width)));
  }
  hero.classList.toggle('is-released', S.hero > 0.32);

  if (moving) {
    // the canvas bottle leaves with the last chapter's text instead of riding into the next section
    const alone = clamp01((S.cf + 0.3) / 0.2) * clamp01((chapters.length - 0.04 - S.cf) / 0.12);
    // --so, --o, --p and --presence do not inherit (see global.css): each is written on the element that reads it,
    // so a scroll frame restyles a handful of elements and not whole sections
    if (scrubCanvas) setVar(scrubCanvas, '--so', alone.toFixed(2));
    chapters.forEach((ch, i) => {
      const t = S.cf - i;
      // flowing text is there long before it reaches the screen, and fades as it goes behind the bottle
      const o = flowing ? clamp01((t + 0.3) / 0.1) * clamp01((0.86 - t) / 0.18) : clamp01((t + 0.24) / 0.18) * clamp01((0.88 - t) / 0.14);
      const ov = o.toFixed(2);
      setVar(copies[i], '--o', ov);
      // a faded text block must not take clicks or focus: its buttons are still in the page
      if (copies[i].inert !== o < 0.4) copies[i].inert = o < 0.4;
      const ghost = ghosts[i];
      if (ghost) { setVar(ghost, '--o', ov); setVar(ghost, '--p', flowing ? '.5' : clamp(t, -0.3, 1.2).toFixed(3)); }
      // chapters near the screen keep their text and number on layers of their own
      const near = t > -0.9 && t < 1.6;
      if (nearNow[i] !== near) { nearNow[i] = near; ch.classList.toggle('near', near); }
    });
    // the light behind the bottle shows only while a bottle floats alone
    const presence = S.stage ? smooth(clamp01((S.hero - 0.35) / 0.5)) * (1 - clamp01(S.build * 3)) : hr.bottom > vh * 0.5 ? 0 : alone;
    const pv = presence.toFixed(2);
    for (const el of roomLights) setVar(el, '--presence', pv);
    if (lit !== presence > 0.01) { lit = presence > 0.01; roomEl.classList.toggle('lit', lit); }
  }

  // wholesale: each piece comes in as it rises through the lower part of the screen, and the numbers count up.
  // Driven by where the piece is, not by the section, so it is right in every layout. Never with reduced motion.
  if (tops && liTops) {
    reveals.forEach((r, i) => {
      const prog = clamp01((vh * 0.98 - tops[i]) / (vh * 0.14));
      setVar(r.el, '--w', (r.d - (1 - prog) / 7).toFixed(3));
    });
    counts.forEach((c, i) => {
      const n = String(Math.round(c.n * smooth(clamp01((vh * 0.96 - liTops[i]) / (vh * 0.22)))));
      if (c.el.textContent !== n) c.el.textContent = n;
    });
  }

  // the room on stage
  let key: string;
  // by 0.3 the marigold has sprayed over the whole first screen, so the room can change under it unseen
  if (S.stage ? S.hero < 0.3 : hr.bottom > vh * 0.5) key = 'hero';
  else if (wr.top < vh * 0.6) key = 'wholesale';
  else key = `c${S.chapter}`;
  if (key !== roomKey) {
    roomKey = key;
    paintRoom(key === 'hero' ? ROOMS.hero : key === 'wholesale' ? ROOMS.wholesale : ROOMS.chapters[S.chapter]);
  }

  // the bar takes the room under it
  let bkey = key;
  if (faqTop <= bh) bkey = 'night';
  else if (qr.top <= bh) bkey = 'paper';
  if (bkey !== barKey) {
    barKey = bkey;
    paint(bar, bkey === 'hero' ? ROOMS.hero : bkey === 'night' ? ROOMS.night : bkey === 'paper' ? ROOMS.paper : bkey === 'wholesale' ? ROOMS.wholesale : ROOMS.chapters[S.chapter]);
  }

  scrub(tr, vh);
  // without the 3D stage the wholesale section shows a large picture: it is fetched and decoded a chapter ahead,
  // so the frame on which the section arrives does not wait for it
  if (!S.stage && !familyAsked && S.cf > chapters.length - 1.6) {
    familyAsked = true;
    const img = wsVisual.querySelector('img');
    if (img) { img.loading = 'eager'; img.decode?.().catch(() => { /* shown when it arrives */ }); }
  }
  if (S.vel > 0) coast();
}
const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };

/* ---------- phones: the bottle turns on a canvas, 36 Blender frames per bottle ---------- */
const canvas = document.getElementById('scrub') as HTMLCanvasElement | null;
const ctx = canvas?.getContext('2d') ?? null;
const ids = chapters.map((c) => c.dataset.product!);
const frames: (HTMLImageElement | undefined)[][] = ids.map(() => []);
const asked = ids.map(() => false);
let drawn = '';
let drawnChapter = -1;

function ask(c: number) {
  if (c < 0 || c >= ids.length || asked[c]) return;
  asked[c] = true;
  for (let n = 0; n < FRAMES; n++) {
    const img = new Image();
    img.src = `${BASE}img/travel/${ids[c]}/${String(n).padStart(2, '0')}.webp`;
    // a frame counts as arrived only once it is decoded, so drawing it never stalls a scroll frame
    img.decode().then(() => { frames[c][n] = img; drawn = ''; schedule(); }, () => { /* missing frame: its neighbours stand in */ });
  }
}

function scrub(tr: DOMRect, vh: number) {
  if (!canvas || !ctx || !scrubbing) return;
  if (tr.top > vh * 2 || tr.bottom < 0) return;
  const c = S.chapter;
  ask(c); ask(c + 1); ask(c - 1);
  const t = S.cf - c;
  const want = ((Math.round(t * FRAMES * 0.75) % FRAMES) + FRAMES) % FRAMES;
  // nearest frame that has arrived
  let img: HTMLImageElement | undefined;
  for (let d = 0; d < FRAMES && !img; d++) img = frames[c][(want + d) % FRAMES] ?? frames[c][(want - d + FRAMES) % FRAMES];
  if (!img) return;
  // keep the next few frames decoded: the browser may have dropped them while another chapter was on screen
  for (let d = 1; d <= 3; d++) { frames[c][(want + d) % FRAMES]?.decode().catch(() => {}); frames[c][(want - d + FRAMES) % FRAMES]?.decode().catch(() => {}); }
  const id = `${c}:${img.src}`;
  if (id === drawn) return;
  drawn = id;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  if (c !== drawnChapter) {
    if (drawnChapter !== -1) canvas.animate([{ scale: '.82', rotate: '-7deg', opacity: 0.15 }, { scale: '1', rotate: '0deg', opacity: 1 }], { duration: 460, easing: 'cubic-bezier(.2,.7,.2,1)' });
    drawnChapter = c;
  }
}

/* ---------- marquees: always moving, the ticker faster while the page scrolls ---------- */
// Each track holds its words several times over and wraps at half its width. The movement is a Web Animation, which
// the browser runs off the main thread; the script only changes its speed while the page is scrolling, and pauses
// a track that is off screen.
interface Marquee { el: HTMLElement; half: number; seen: boolean; speed: number; rush: number; anim: Animation | null; rate: number }
const marquees: Marquee[] = (motionOk ? [...document.querySelectorAll<HTMLElement>('.marquee')] : []).map((el) => ({
  el, half: 0, seen: false, speed: Number(el.dataset.speed ?? 60), rush: Number(el.dataset.rush ?? 320), anim: null, rate: 1
}));
/** (Re)starts a track's animation for its current width, keeping its place. */
function run(m: Marquee) {
  const at = m.anim ? (m.anim.effect?.getComputedTiming().progress ?? 0) : 0;
  m.anim?.cancel();
  m.anim = null;
  if (!m.half || !m.speed || typeof m.el.animate !== 'function') return;
  const a = `translate3d(0,0,0)`, z = `translate3d(${-m.half}px,0,0)`;
  const duration = (m.half / Math.abs(m.speed)) * 1000;
  m.anim = m.el.animate({ transform: m.speed > 0 ? [a, z] : [z, a] }, { duration, iterations: Infinity, easing: 'linear' });
  m.anim.currentTime = at * duration;
  m.rate = 1;
  if (!m.seen) m.anim.pause();
}
let velRaf = 0;
/** While the page is moving: lets the scroll speed die away and passes it on to the tracks on screen. */
function velocity() {
  velRaf = 0;
  S.vel *= 0.94;
  if (S.vel < 0.004) S.vel = 0;
  for (const m of marquees) {
    if (!m.anim || !m.seen) continue;
    const rate = Math.round((1 + (S.vel * m.rush) / Math.abs(m.speed)) * 10) / 10;
    if (rate !== m.rate) { m.rate = rate; m.anim.updatePlaybackRate(rate); }
  }
  if (S.vel > 0) velRaf = requestAnimationFrame(velocity);
}
const coast = () => { if (!velRaf && motionOk) velRaf = requestAnimationFrame(velocity); };
if (marquees.length) {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const m = marquees.find((q) => q.el === e.target);
      if (!m) continue;
      m.seen = e.isIntersecting;
      if (m.anim) { if (m.seen) m.anim.play(); else m.anim.pause(); }
    }
  }, { rootMargin: '120px' });
  marquees.forEach((m) => io.observe(m.el));
}

/* ---------- nothing animates off screen ---------- */
// Every section that leaves the screen is marked .off, and CSS pauses all animations inside it.
if ('IntersectionObserver' in window) {
  const zones = [...document.querySelectorAll<HTMLElement>('#top, .chapter, #wholesale, .ticker, #quote, #faq, #contact')];
  const io = new IntersectionObserver((entries) => { for (const e of entries) e.target.classList.toggle('off', !e.isIntersecting); }, { rootMargin: '80px' });
  zones.forEach((z) => io.observe(z));
}

/* ---------- the phone number rolls in, and the order slip lands ---------- */
for (const el of document.querySelectorAll('.sheet-phone, .sheet-body')) {
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries, io) => {
      if (entries.some((e) => e.isIntersecting)) { el.classList.add('in'); io.disconnect(); }
    }, { threshold: 0.2 }).observe(el);
  } else {
    el.classList.add('in');
  }
}

/* ---------- film loops: only on screen, never with reduced motion, and never on a metered or very slow link ---------- */
const link = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
const frugal = !!link && (link.saveData === true || /(^|-)2g$/.test(link.effectiveType ?? ''));
if (motionOk && !frugal && 'IntersectionObserver' in window) {
  const watch = () => {
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const video = entry.target as HTMLVideoElement;
        if (entry.isIntersecting) video.play().catch(() => { /* autoplay refused: the poster stays */ });
        else video.pause();
      }
    }, { rootMargin: '200px 0px' });
    document.querySelectorAll<HTMLVideoElement>('video[data-autoplay]').forEach((video) => {
      // a film's still picture is asked for here too, not with the page
      if (video.dataset.poster) video.poster = video.dataset.poster;
      io.observe(video);
    });
  };
  // films are decoration: they wait until the page, the fonts and the 3D have had the line to themselves
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  const later = () => { if (idle) idle(watch, { timeout: 4000 }); else window.setTimeout(watch, 1500); };
  if (document.readyState === 'complete') later(); else window.addEventListener('load', later, { once: true });
}

/* ---------- the phone menu closes when a link is used ---------- */
const menu = document.querySelector<HTMLDetailsElement>('.bar-menu');
menu?.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('a')) menu.open = false; });

/* ---------- go ---------- */
setMode();
// whichever of the two files arrives first waits for the other
if (window.__stageMount) window.__stage!(window.__stageMount);
// stills are fetched only where they are shown: with reduced motion (without JavaScript, <noscript> carries them)
if (!motionOk) {
  for (const ch of chapters) {
    const img = new Image(700, 980);
    img.className = 'chapter-still';
    img.alt = ch.dataset.stillAlt ?? '';
    img.loading = 'lazy';
    img.src = ch.dataset.still!;
    ch.insertBefore(img, ch.querySelector('.chapter-copy'));
  }
}
// the lower sections are laid out and painted in a quiet moment after the page has loaded (see .settled in global.css)
{
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const settle = () => { root.classList.add('settled'); layout(); schedule(); };
  // well after the first screen's entrance, so that work never lands in the middle of it
  const soon = () => window.setTimeout(() => { if (ric) ric(settle, { timeout: 2500 }); else settle(); }, 3800);
  if (document.readyState === 'complete') soon(); else window.addEventListener('load', soon, { once: true });
}
window.addEventListener('scroll', schedule, { passive: true });
window.addEventListener('resize', () => { holdHeight(); layout(); schedule(); });
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
window.addEventListener('pointermove', (e) => {
  S.px = (e.clientX / window.innerWidth) * 2 - 1;
  S.py = (e.clientY / window.innerHeight) * 2 - 1;
  // first screen: the doodles shift a little against the pointer (fine pointers only, and only while they are on screen)
  if (finePointer && motionOk && S.hero < 0.3) for (const el of heroPointed) { setVar(el, '--mx', S.px.toFixed(2)); setVar(el, '--my', S.py.toFixed(2)); }
}, { passive: true });
document.fonts?.ready.then(() => { layout(); schedule(); });
measure();
