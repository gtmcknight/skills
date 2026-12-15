// node measure.mjs <base url> [/path ...] [--runs 3] [--device phone|desktop] [--lighthouse] [--fresh]
//   [--budget lcp=2500,cls=0.1,tbt=200,kb=1500] [--base before.json] [--json run.json] [--dir .speed]
// Loads each page cold, like a phone on slow 4G (or a desktop), --runs times, and prints the medians: server response,
// first paint, LCP (and which element, and whether it is lazy or high priority), CLS (and what moved), blocking time,
// page weight (HTML, inline JSON, DOM elements, images, fonts), bytes by kind, third parties, weak caching, text sent
// uncompressed, prerender rules, heaviest files. Always ends with one table, page by page, in plain words: the first run is
// saved as the before, later runs read before -> after. --lighthouse adds each page's Lighthouse score (median of the same runs).
// --budget exits 1 when a page's median goes over (for CI or a pre-deploy check).
// Cross-origin iframes (YouTube, maps) run in their own process and are not counted: say so when a page has one.
import fs from 'node:fs';
import nodePath from 'node:path';
import { launch, page, PHONE, DESKTOP, args, join, median, kb, lighthouse, table } from './lib.mjs';

const { flags, rest } = args(process.argv.slice(2));
const [base, ...paths] = rest;
if (!base) { console.error('usage: node measure.mjs https://site.com / /about/ [--runs 3] [--device phone|desktop]'); process.exit(1); }
const runs = Number(flags.runs || 3), dev = flags.device === 'desktop' ? DESKTOP : PHONE;
const host = new URL(base).hostname;
const browser = await launch();
const out = [];

for (const path of paths.length ? paths : ['/']) {
  const url = join(base, path), tries = [];
  for (let i = 0; i < runs; i++) {
    const { ctx, p, cdp } = await page(browser, dev);
    await p.addInitScript(() => {
      const m = window.__m = { lcp: 0, lcpEl: '', lcpLazy: false, lcpPrio: '', cls: 0, moved: [], tbt: 0, fcp: 0 };
      const name = (n) => !n || !n.tagName ? '' : n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (typeof n.className === 'string' && n.className.trim() ? '.' + n.className.trim().split(/\s+/)[0] : '');
      new PerformanceObserver((l) => { for (const e of l.getEntries()) { m.lcp = e.startTime; m.lcpEl = name(e.element) + (e.url ? ' ' + e.url.split('/').pop().slice(0, 60) : ''); m.lcpLazy = !!(e.element && e.element.loading === 'lazy'); m.lcpPrio = (e.element && e.element.getAttribute && e.element.getAttribute('fetchpriority')) || ''; } }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { m.cls += e.value; if (e.value > 0.01) m.moved.push(`${(e.sources || []).map((s) => name(s.node)).filter(Boolean).slice(0, 3).join(', ')} (${e.value.toFixed(2)} at ${Math.round(e.startTime)} ms)`); } }).observe({ type: 'layout-shift', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) m.tbt += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') m.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
    });
    const req = new Map();
    cdp.on('Network.responseReceived', (e) => { const h = Object.fromEntries(Object.entries(e.response.headers).map(([k, v]) => [k.toLowerCase(), v])); req.set(e.requestId, { url: e.response.url, type: e.type, mime: e.response.mimeType || '', bytes: 0, cc: h['cache-control'] || '', enc: h['content-encoding'] || '' }); });
    cdp.on('Network.loadingFinished', (e) => { const r = req.get(e.requestId); if (r) r.bytes = e.encodedDataLength; });
    await p.goto(url, { waitUntil: 'load', timeout: 120000 }).catch((e) => console.error(path, e.message));
    await p.waitForTimeout(dev.net ? 8000 : 4000); // (late pictures, shifts and long tasks after load)
    const m = await p.evaluate(() => {
      const n = performance.getEntriesByType('navigation')[0];
      const inline = [...document.querySelectorAll('script:not([src])')].reduce((s, x) => s + x.textContent.length, 0);
      const json = [...document.querySelectorAll('script[type="application/json"], script[type="application/ld+json"]')].reduce((s, x) => s + x.textContent.length, 0);
      return { ...window.__m, spec: !!document.querySelector('script[type="speculationrules"]'), ttfb: n.responseStart, html: n.encodedBodySize || n.transferSize, dom: document.getElementsByTagName('*').length, imgs: document.images.length, inline, json, iframes: [...document.querySelectorAll('iframe')].map((f) => { try { return new URL(f.src).hostname; } catch { return ''; } }).filter(Boolean) };
    });
    const files = [...req.values()].filter((r) => !r.url.startsWith('data:'));
    tries.push({ ...m, files });
    await ctx.close();
  }
  // the median run by LCP carries the details
  const mid = tries.slice().sort((a, b) => a.lcp - b.lcp)[Math.floor((tries.length - 1) / 2)];
  const kind = (r) => { const h = new URL(r.url).hostname; if (h !== host && !h.endsWith('.' + host)) return '3p ' + h.split('.').slice(-2).join('.'); return { Document: 'html', Script: 'js', Stylesheet: 'css', Image: 'img', Font: 'font', Fetch: 'data', XHR: 'data', Media: 'media' }[r.type] || 'other'; };
  const by = {}; for (const r of mid.files) by[kind(r)] = (by[kind(r)] || 0) + r.bytes;
  const weak = mid.files.filter((r) => ['Image', 'Script', 'Stylesheet', 'Font'].includes(r.type) && !/max-age=(\d{5,}|[2-9]\d{4})/.test(r.cc)).map((r) => `${r.url.replace(/^https?:\/\/[^/]+/, '').slice(0, 70)} [${r.cc || 'no cache-control'}]`);
  const html = mid.files.find((r) => r.type === 'Document');
  const raw = mid.files.filter((r) => /html|javascript|css|json|svg|text\//.test(r.mime) && r.bytes > 10240 && !/br|gzip|zstd|deflate/.test(r.enc)).map((r) => `${r.url.replace(/^https?:\/\/[^/]+/, '').slice(0, 60)} (${kb(r.bytes)})`);
  const row = {
    path, url, device: dev.name, runs,
    ttfb: median(tries.map((t) => t.ttfb)), fcp: median(tries.map((t) => t.fcp)), lcp: median(tries.map((t) => t.lcp)), cls: median(tries.map((t) => t.cls)), tbt: median(tries.map((t) => t.tbt)),
    lcpEl: mid.lcpEl, lcpLazy: mid.lcpLazy, lcpPrio: mid.lcpPrio, moved: mid.moved.slice(0, 4),
    weight: { htmlKB: Math.round(mid.html / 1024), inlineScriptKB: Math.round(mid.inline / 1024), jsonKB: Math.round(mid.json / 1024), dom: mid.dom, images: mid.imgs, fonts: mid.files.filter((r) => r.type === 'Font').length, totalKB: Math.round(mid.files.reduce((s, r) => s + r.bytes, 0) / 1024), requests: mid.files.length },
    byKind: Object.fromEntries(Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(v / 1024)])),
    htmlCache: html ? html.cc || 'no cache-control' : '', weakCache: weak.slice(0, 8), weakCacheCount: weak.length,
    iframes: [...new Set(mid.iframes)], uncompressed: raw, prerender: mid.spec,
    heaviest: mid.files.sort((a, b) => b.bytes - a.bytes).slice(0, 8).map((r) => `${kb(r.bytes)} ${r.type} ${r.url.replace(/^https?:\/\/[^/]+/, '').slice(0, 80)}`),
  };
  if (flags.lighthouse) { const reps = []; for (let i = 0; i < runs; i++) reps.push(lighthouse(url, dev.name)); row.score = Math.round(median(reps.map((r) => r.categories.performance.score)) * 100); }
  out.push(row);
  console.log(`\n${path}  (${dev.name}, median of ${runs})`);
  console.log(`  server ${Math.round(row.ttfb)} ms · first paint ${Math.round(row.fcp)} ms · main content ${Math.round(row.lcp)} ms (LCP) · jumps ${row.cls.toFixed(3)} (CLS) · frozen ${Math.round(row.tbt)} ms (TBT)`);
  console.log(`  main content (LCP element): ${row.lcpEl || '(none)'}${row.lcpLazy ? '  << loading="lazy" on the LCP' : ''}${row.lcpPrio ? `  fetchpriority=${row.lcpPrio}` : ''}`);
  if (row.moved.length) console.log(`  moved: ${row.moved.join(' | ')}`);
  const w = row.weight; console.log(`  weight: ${w.totalKB}KB in ${w.requests} requests · HTML ${w.htmlKB}KB · inline script ${w.inlineScriptKB}KB · JSON in page ${w.jsonKB}KB · ${w.dom} elements · ${w.images} images · ${w.fonts} fonts`);
  console.log(`  by kind (KB): ${Object.entries(row.byKind).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`  HTML cache: ${row.htmlCache}`);
  if (row.weakCacheCount) console.log(`  weak caching on ${row.weakCacheCount} files, e.g. ${row.weakCache.slice(0, 3).join(' · ')}`);
  if (row.uncompressed.length) console.log(`  sent without compression: ${row.uncompressed.slice(0, 4).join(' · ')}`);
  console.log(`  prerender rules for the next page: ${row.prerender ? 'yes' : 'none'}`);
  if (row.iframes.length) console.log(`  not counted (own process): iframes from ${row.iframes.join(', ')}`);
  console.log(`  heaviest: ${row.heaviest.slice(0, 5).join(' · ')}`);
}
await browser.close();
// Before and after without flags: the first run in a project is saved as the before (.speed/before-<device>.json), and
// every later run, on the live site or a preview, prints before → after against it. --fresh starts a new before;
// --base <file> compares with another saved run; --json <file> also saves this one; --dir moves .speed.
const save = (f, rows) => { fs.mkdirSync(nodePath.dirname(nodePath.resolve(f)), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), site: base, device: dev.name, runs, rows }, null, 1)); };
const read = (f) => { const d = JSON.parse(fs.readFileSync(f, 'utf8')); return Array.isArray(d) ? { rows: d } : d; };
const dir = flags.dir || '.speed', beforeFile = flags.base || nodePath.join(dir, `before-${dev.name}.json`);
const had = !flags.fresh && fs.existsSync(beforeFile) ? read(beforeFile) : null;
if (!had) save(beforeFile, out);
save(nodePath.join(dir, `latest-${dev.name}.json`), out);
if (flags.json) save(flags.json, out);
const when = (d) => (d.at ? `${new Date(d.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${d.site && d.site !== base ? `, ${d.site}` : ''}` : 'saved run');
console.log(had
  ? `\nBefore (${when(had)}) → after (now${base ? `, ${base}` : ''})\n\n${table(out, had.rows, { device: dev.name, runs })}`
  : `\nNow\n\n${table(out, null, { device: dev.name, runs })}\n\nSaved as the before (${beforeFile}). Run it again after your changes for the before and after table; --fresh starts over.`);
// --budget lcp=2500,cls=0.1,tbt=200,kb=1500: the page's median must stay at or under each
if (flags.budget) {
  const b = Object.fromEntries(String(flags.budget).split(',').map((x) => x.split('=')).map(([k, v]) => [k.trim(), Number(v)]));
  const got = (r, k) => ({ lcp: r.lcp, cls: r.cls, tbt: r.tbt, fcp: r.fcp, ttfb: r.ttfb, kb: r.weight.totalKB, dom: r.weight.dom })[k];
  let over = 0;
  console.log('\nBudget');
  const say = { lcp: ['loads in', (v) => `${(v / 1000).toFixed(1)} s`], cls: ['jumps', (v) => v.toFixed(2)], tbt: ['frozen', (v) => `${(v / 1000).toFixed(1)} s`], kb: ['download', (v) => `${Math.round(v)} KB`], fcp: ['first paint', (v) => `${(v / 1000).toFixed(1)} s`], ttfb: ['server', (v) => `${Math.round(v)} ms`], dom: ['elements', (v) => String(v)] };
  for (const r of out) for (const [k, max] of Object.entries(b)) { const v = got(r, k); if (v == null) continue; const ok = v <= max; if (!ok) over++; const [name, f] = say[k] || [k, String]; console.log(`  ${ok ? 'ok  ' : 'OVER'} ${r.path}: ${name} ${f(v)} (budget ${f(max)})`); }
  process.exitCode = over ? 1 : 0;
}
