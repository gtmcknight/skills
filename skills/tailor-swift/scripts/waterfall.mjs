// node waterfall.mjs <url> [--device phone|desktop] [--n 30]
// One cold load: every request in the order it started, when it finished, its size and priority, and which file the LCP
// was. Read it for: the LCP file starting late (set by a script, found late), something big ahead of it, or a wrong
// first file (a default that isn't the one the page shows).
import { launch, page, PHONE, DESKTOP, args, kb } from './lib.mjs';

const { flags, rest } = args(process.argv.slice(2));
const [url] = rest;
if (!url) { console.error('usage: node waterfall.mjs https://site.com/page [--device phone|desktop]'); process.exit(1); }
const dev = flags.device === 'desktop' ? DESKTOP : PHONE, n = Number(flags.n || 30);
const browser = await launch();
const { p, cdp } = await page(browser, dev);
await p.addInitScript(() => { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = [Math.round(e.startTime), e.url || (e.element && e.element.tagName) || '']; }).observe({ type: 'largest-contentful-paint', buffered: true }); });
const r = new Map(); let t0 = 0;
cdp.on('Network.requestWillBeSent', (e) => { if (!t0) t0 = e.timestamp; if (!r.has(e.requestId)) r.set(e.requestId, { url: e.request.url, start: e.timestamp, prio: e.request.initialPriority, by: e.initiator.type }); });
cdp.on('Network.loadingFinished', (e) => { const x = r.get(e.requestId); if (x) { x.end = e.timestamp; x.bytes = e.encodedDataLength; } });
await p.goto(url, { waitUntil: 'load', timeout: 120000 }); await p.waitForTimeout(dev.net ? 6000 : 3000);
const lcp = await p.evaluate(() => window.__lcp);
console.log(`${url} (${dev.name}): LCP ${lcp ? `${lcp[0]} ms, ${String(lcp[1]).slice(0, 100)}` : 'not found'}`);
console.log('start  end    size   priority  found by  file');
for (const x of [...r.values()].filter((x) => !x.url.startsWith('data:')).sort((a, b) => a.start - b.start).slice(0, n)) {
  const mark = lcp && lcp[1] && x.url === lcp[1] ? '  << LCP' : '';
  console.log(`${String(Math.round((x.start - t0) * 1000)).padStart(5)}  ${String(Math.round(((x.end || x.start) - t0) * 1000)).padStart(5)}  ${kb(x.bytes || 0).padStart(6)}  ${(x.prio || '').padEnd(8)}  ${(x.by || '').padEnd(8)}  ${x.url.replace(/^https?:\/\//, '').slice(0, 90)}${mark}`);
}
await browser.close();
