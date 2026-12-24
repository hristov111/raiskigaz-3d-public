// How easily search engines (SEO), answer boxes (AEO) and AI assistants (GEO) can find, read and quote the site.
// Reads the pages the way most crawlers do: the plain HTML, with no JavaScript.
//   PREVIEW_URL=http://127.0.0.1:4322/ node tests/visibility.mjs
// FAIL = wrong or missing. warn = allowed, but weaker than it could be.
import { chromium } from 'playwright';
import fs from 'node:fs';

const ROOT = new URL(process.env.PREVIEW_URL || 'http://127.0.0.1:4322/');
const exe = [process.env.CHROMIUM_PATH, '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
const ctx = await browser.newContext(), page = await ctx.newPage();
const get = async (path) => { const r = await ctx.request.get(new URL(path, ROOT).href); return { status: r.status(), text: await r.text(), type: r.headers()['content-type'] || '' }; };

const score = {}; let failed = 0;
const line = (kind, ok, name, why, soft) => {
  const k = (score[kind] ||= { pass: 0, fail: 0, warn: 0 });
  if (ok) { k.pass++; return; }
  if (soft) k.warn++; else { k.fail++; failed++; }
  console.log(`${soft ? 'warn' : 'FAIL'}  ${kind}  ${name}${why ? ` | ${why}` : ''}`);
};
const must = (kind, ok, name, why) => line(kind, ok, name, why, false), should = (kind, ok, name, why) => line(kind, ok, name, why, true);

const read = async (path) => {
  const r = await get(path);
  const d = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const meta = (k) => doc.querySelector(`meta[name="${k}"],meta[property="${k}"]`)?.getAttribute('content') ?? '';
    const ld = [...doc.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent);
    const links = [...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    const imgs = [...doc.images].map((i) => ({ src: i.getAttribute('src'), alt: i.getAttribute('alt'), w: i.getAttribute('width') }));
    const heads = [...doc.querySelectorAll('h1,h2,h3,h4')].map((h) => ({ n: +h.tagName[1], t: h.textContent.replace(/\s+/g, ' ').trim() }));
    const asks = [...doc.querySelectorAll('summary')].map((e) => ({ n: 0, t: e.textContent.replace(/\s+/g, ' ').trim() }));
    const canonical = doc.querySelector('link[rel=canonical]')?.getAttribute('href') ?? '';
    const times = doc.querySelectorAll('time[datetime]').length;
    doc.querySelectorAll('script,style,svg,noscript').forEach((e) => e.remove());
    const main = (doc.querySelector('main') ?? doc.body).textContent.replace(/\s+/g, ' ').trim();
    return { lang: doc.documentElement.lang, title: doc.title, desc: meta('description'), robots: meta('robots'), canonical, ogt: meta('og:title'), ogd: meta('og:description'), ogi: meta('og:image'), ogu: meta('og:url'), tw: meta('twitter:card'), viewport: meta('viewport'), ld, links, imgs, heads, asks, times, main, all: doc.body.textContent.replace(/\s+/g, ' ').trim() };
  }, r.text);
  d.status = r.status; d.path = path; d.nodes = []; d.ldBad = [];
  for (const s of d.ld) try { const j = JSON.parse(s); d.nodes.push(...(j['@graph'] ?? [j])); } catch (e) { d.ldBad.push(e.message); }
  return d;
};

// ---- find the pages -------------------------------------------------------------------------------------------
const index = await get('sitemap-index.xml'), map = await get('sitemap-0.xml');
const locs = [...map.text.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
const inMap = locs.map((l) => new URL(l).pathname);
const pages = new Map(), depth = new Map([['/', 0]]), queue = ['/'];
while (queue.length) {
  const p = queue.shift(); if (pages.has(p)) continue;
  const d = await read(p.slice(1)); d.path = p; if (d.status !== 200) continue; pages.set(p, d);
  for (const h of d.links) { if (/^(tel:|mailto:)/.test(h)) continue; const u = new URL(h, new URL(p.slice(1), ROOT)); if (u.origin === ROOT.origin && !depth.has(u.pathname)) { depth.set(u.pathname, depth.get(p) + 1); queue.push(u.pathname); } }
}
const home = pages.get('/'), list = [...pages.values()];
console.log(`${list.length} pages: ${[...pages.keys()].join(' ')}\n`);

// ---- SEO ------------------------------------------------------------------------------------------------------
const robots = await get('robots.txt');
must('SEO', index.status === 200 && map.status === 200 && locs.length > 0, 'sitemap exists');
const named = robots.text.match(/^Sitemap:\s*(\S+)/mi)?.[1];
must('SEO', !!named && (await get(new URL(named).pathname.slice(1))).status === 200, 'robots.txt names a sitemap that exists', named || 'none');
must('SEO', !/^Disallow:\s*\/\s*$/mi.test(robots.text), 'robots.txt does not shut the site');
// a draft asks search engines to stay away; then it must not be in the sitemap either
const draft = (d) => /noindex/.test(d.robots);
for (const d of list) must('SEO', inMap.includes(d.path) !== draft(d), `${d.path} is ${draft(d) ? 'a draft and not' : ''} in the sitemap`);
if (list.some(draft)) console.log(`drafts, kept out of search: ${list.filter(draft).map((d) => d.path).join(' ')}\n`);
for (const p of inMap) must('SEO', pages.has(p), `${p} can be reached by links from the home page`);
should('SEO', /<lastmod>/.test(map.text), 'sitemap says when each page last changed');
const seenT = new Map(), seenD = new Map(), origin = home.canonical ? new URL(home.canonical).origin : '';
for (const d of list) {
  const p = d.path;
  must('SEO', d.lang === 'bg', `${p} language is bg`, d.lang);
  must('SEO', !!d.title && !seenT.has(d.title), `${p} has its own title`, seenT.get(d.title)); seenT.set(d.title, p);
  should('SEO', d.title.length >= 30 && d.title.length <= 62, `${p} title fits the search result (30-62)`, `${d.title.length}: ${d.title}`);
  must('SEO', !!d.desc && !seenD.has(d.desc), `${p} has its own description`, seenD.get(d.desc)); seenD.set(d.desc, p);
  should('SEO', d.desc.length >= 100 && d.desc.length <= 160, `${p} description fills the search result (100-160)`, String(d.desc.length));
  if (!draft(d)) must('SEO', d.canonical === origin + p, `${p} canonical is its own address`, d.canonical);
  must('SEO', d.heads.filter((h) => h.n === 1).length === 1, `${p} has one h1`);
  let jump = ''; d.heads.reduce((a, h) => { if (h.n > a + 1) jump ||= h.t; return h.n; }, 0);
  must('SEO', !jump, `${p} headings do not skip a level`, jump);
  must('SEO', d.imgs.every((i) => i.alt !== null), `${p} pictures have alt text`, d.imgs.filter((i) => i.alt === null).map((i) => i.src).join(', '));
  must('SEO', !!(d.ogt && d.ogd && d.ogi && d.ogu), `${p} has sharing tags`);
  should('SEO', d.tw === 'summary_large_image', `${p} has a large sharing card`);
  must('SEO', /width=device-width/.test(d.viewport), `${p} is set up for phones`);
  should('SEO', d.main.split(' ').length >= 150, `${p} has enough text to rank (150 words)`, `${d.main.split(' ').length} words`);
  should('SEO', p === '/' || d.nodes.some((n) => n['@type'] === 'BreadcrumbList'), `${p} has breadcrumbs`);
  must('SEO', (depth.get(p) ?? 9) <= 2, `${p} is at most two clicks from the home page`);
}
if (home.ogi) {
  const path = new URL(home.ogi).pathname.slice(1), res = await ctx.request.get(new URL(path, ROOT).href);
  must('SEO', res.ok() && /image/.test(res.headers()['content-type'] || ''), 'the sharing picture exists', home.ogi);
  if (res.ok()) {
    const b64 = (await res.body()).toString('base64');
    const size = await page.evaluate(async (b) => { const i = new Image(); i.src = 'data:image/jpeg;base64,' + b; await i.decode().catch(() => {}); return [i.naturalWidth, i.naturalHeight]; }, b64);
    should('SEO', size[0] >= 1200 && Math.abs(size[0] / size[1] - 1.91) < 0.03, 'the sharing picture is 1200x630', size.join('x'));
  }
}
const nf = await read('this-page-does-not-exist/');
must('SEO', nf.status === 404, 'a wrong address answers 404', String(nf.status));
should('SEO', /noindex/.test(nf.robots) || !nf.canonical, 'the 404 page asks not to be indexed', nf.robots || 'no robots tag');
const h1 = home.heads.find((h) => h.n === 1)?.t ?? '';
must('SEO', /диазотен оксид|N2O|E942/i.test(h1), 'the home h1 says what is sold', h1);
must('SEO', /софия/i.test(home.title) && /софия/i.test(home.main), 'the home page says where');

// ---- AEO: can an answer box lift a correct answer? --------------------------------------------------------------
const walk = (o, f, path = '') => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { f(k, v, `${path}.${k}`); walk(v, f, `${path}.${k}`); } };
const has = (v) => (Array.isArray(v) ? v.length > 0 : !!v); // an empty list is not an answer
const norm = (t) => String(t).replace(/<[^>]+>/g, '').replace(/[\s ]+/g, ' ').trim().toLowerCase();
for (const d of list) {
  must('AEO', !d.ldBad.length, `${d.path} structured data can be read`, d.ldBad.join('; '));
  const empty = []; for (const n of d.nodes) walk(n, (_k, v, p) => { if (v === null || v === '' || (Array.isArray(v) && !v.length)) empty.push(`${n['@type']}${p}`); });
  must('AEO', !empty.length, `${d.path} structured data has no empty values`, empty.join(', '));
  for (const n of d.nodes.filter((x) => x['@type'] === 'FAQPage')) for (const q of n.mainEntity ?? []) {
    must('AEO', norm(d.all).includes(norm(q.name)) && norm(d.all).includes(norm(q.acceptedAnswer?.text)), `${d.path} answer in the data is also on the page`, q.name);
    should('AEO', norm(q.acceptedAnswer?.text).split(' ').length <= 60, `${d.path} answer is short enough to be read out (60 words)`, q.name);
  }
}
const every = list.flatMap((d) => d.nodes.map((n) => ({ ...n, page: d.path })));
const biz = every.find((n) => /Store|LocalBusiness/.test(String(n['@type'])));
must('AEO', !!biz, 'the business is described as data');
if (biz) {
  for (const k of ['name', 'telephone', 'address', 'areaServed', 'url']) must('AEO', !!biz[k], `business data has ${k}`);
  for (const k of ['openingHoursSpecification', 'geo', 'email', 'sameAs']) should('AEO', has(biz[k]) || (k !== 'openingHoursSpecification' && has(every.find((n) => n['@type'] === 'Organization')?.[k])), `business data has ${k}`);
  const digits = (t) => String(t).replace(/\D/g, '').replace(/^359/, '0');
  const tel = digits(biz.telephone);
  must('AEO', list.every((d) => d.links.filter((h) => h.startsWith('tel:')).every((h) => digits(h) === tel)), 'one phone number everywhere');
  const o = [biz.openingHoursSpecification].flat()[0];
  if (o) { const shown = list.flatMap((d) => [...d.all.matchAll(/(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/g)].map((m) => `${m[1]}-${m[2]}`)); must('AEO', shown.every((s) => s === `${o.opens}-${o.closes}`), 'opening hours in the data match the pages', `data ${o.opens}-${o.closes}, pages ${[...new Set(shown)].join(', ')}`); }
}
const faqPage = list.find((d) => /faq|vaprosi/.test(d.path)) ?? home;
must('AEO', faqPage.nodes.some((n) => n['@type'] === 'FAQPage'), `${faqPage.path} questions are marked up as FAQPage`);
const prods = every.flatMap((n) => n['@type'] === 'ItemList' ? (n.itemListElement ?? []).map((i) => ({ ...i.item, page: n.page })) : n['@type'] === 'Product' ? [n] : []);
must('AEO', prods.length >= 4, 'all four bottles are described as Product data', String(prods.length));
for (const x of prods) {
  must('AEO', !!x.image && !!x.description, `${x.page} ${x.name}: has a picture and a description`);
  if (x.brand?.name) must('AEO', String(x.name).toLowerCase().includes(String(x.brand.name).toLowerCase()), `${x.page} ${x.name}: brand is the bottle's own`, x.brand.name);
}
const qh = list.flatMap((d) => [...d.heads, ...d.asks].filter((h) => /\?\s*$/.test(h.t)));
should('AEO', qh.length >= 5, 'at least five headings or fold-out titles ask a question people type', String(qh.length));

// ---- GEO: can an AI assistant fetch, understand and cite the site? -------------------------------------------------
const blocks = robots.text.split(/\n\s*\n/);
for (const bot of ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'Google-Extended', 'Applebot', 'Bingbot']) {
  const own = blocks.find((b) => new RegExp(`^User-agent:\\s*${bot}\\s*$`, 'mi').test(b)) ?? blocks.find((b) => /^User-agent:\s*\*\s*$/mi.test(b)) ?? '';
  must('GEO', !/^Disallow:\s*\/\s*$/mi.test(own), `${bot} may read the site`);
}
const llms = await get('llms.txt');
must('GEO', llms.status === 200 && /^# /.test(llms.text), 'llms.txt exists');
if (llms.status === 200) {
  for (const d of list) should('GEO', d.path === '/' || draft(d) || llms.text.includes(d.path), `llms.txt links to ${d.path}`);
  const tel = home.links.find((h) => h.startsWith('tel:'))?.replace(/\D/g, '').replace(/^359/, '0');
  must('GEO', !!tel && llms.text.replace(/\D/g, '').includes(tel), 'llms.txt has the same phone number');
  const org = every.find((n) => n['@type'] === 'Organization')?.name;
  must('GEO', !!org && llms.text.includes(org), 'llms.txt uses the same name', org);
}
for (const d of list) {
  must('GEO', d.main.length > 300, `${d.path} can be read without JavaScript`, `${d.main.length} characters`);
  if (d.path !== '/') should('GEO', d.times > 0 || d.nodes.some((n) => n.dateModified), `${d.path} says in data when it was updated`);
}
const outside = list.flatMap((d) => d.links.filter((h) => /^https?:/.test(h) && new URL(h).origin !== ROOT.origin));
const law = list.filter((d) => /чл\.\s*\d+|Регламент/.test(d.main));
if (law.length) should('GEO', outside.some((h) => /eur-lex|lex\.bg|dv\.parliament|bfsa|babh|efsa/.test(h)), 'pages that cite a law link to its official text', law.map((d) => d.path).join(' '));
should('GEO', list.some((d) => d.nodes.some((n) => n['@type'] === 'Organization' && [n.sameAs, n.legalName, n.taxID, n.vatID, n.identifier].some(has))), 'the company can be identified (register number, profiles)');

// ---- Audience: the site is for companies that work with food (AGENTS.md, "The site sells to companies only") -----
// Search and AI engines repeat this wording, so it is checked in the page, in the data and in llms.txt.
const WORDS = [/да се вдигн/i, /купон/i, /парти(?!д)/i, /балон/i, /еуфори|ейфори/i, /настроение/i, /за вкъщи/i, /за всеки джоб/i, /за хората\b|за хората(?=\s*[·/])/i, /едно ЕТ и си готов/i, /\bparty\b/i, /get high/i];
const told = (where, text) => { const hit = WORDS.map((w) => text.match(w)?.[0]).filter(Boolean); must('Audience', !hit.length, `${where} speaks to food businesses only`, hit.join(', ')); };
for (const d of list) { told(d.path, `${d.title} ${d.desc} ${d.all}`); told(`${d.path} (structured data)`, d.ld.join(' ')); }
told('llms.txt', llms.text);
must('Audience', /не продаваме на физически лица|само (за|на|с) (фирми|търговци)/i.test(home.all), 'the home page says it sells to companies only');

await browser.close();
console.log('');
for (const [k, v] of Object.entries(score)) console.log(`${k.padEnd(9)} ${v.pass} passed, ${v.fail} failed, ${v.warn} could be better`);
process.exit(failed ? 1 : 0);
