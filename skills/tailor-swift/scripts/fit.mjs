// node fit.mjs <url> [--scroll]
// Every picture on screen (or the whole page with --scroll), on a phone (390 px @3x) and a desktop (1440 px @2x): the size
// it is drawn at times the screen's density, against the file's own size. Anything 2x or more too big wants a smaller copy
// (or srcset). Grouped by folder, so a whole set (thumbnails, covers) shows as one line.
import { launch, args } from './lib.mjs';

const { flags, rest } = args(process.argv.slice(2));
const [url] = rest;
if (!url) { console.error('usage: node fit.mjs https://site.com/page [--scroll]'); process.exit(1); }
const browser = await launch();
for (const [w, h, dpr, name] of [[390, 844, 3, 'phone'], [1440, 900, 2, 'desktop']]) {
  const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  await p.goto(url, { waitUntil: 'load', timeout: 120000 }); await p.waitForTimeout(2500);
  if (flags.scroll) { await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += innerHeight) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 250)); } scrollTo(0, 0); }); await p.waitForTimeout(1500); }
  const rows = await p.evaluate(({ dpr, all }) => {
    const sizes = new Map(performance.getEntriesByType('resource').map((e) => [e.name, e.encodedBodySize || e.transferSize || 0]));
    const g = {};
    for (const im of document.images) {
      const r = im.getBoundingClientRect(); if (!r.width || !im.naturalWidth || !im.currentSrc) continue;
      if (!all && (r.bottom < 0 || r.top > innerHeight)) continue;
      const need = Math.max(r.width * dpr, 1), over = im.naturalWidth / need;
      const dir = im.currentSrc.replace(/[?#].*$/, '').replace(/[^/]+$/, '');
      const k = dir.replace(/^https?:\/\/[^/]+/, '');
      (g[k] ||= { n: 0, over: [], drawn: [], file: [], kb: 0 });
      g[k].n++; g[k].over.push(over); g[k].drawn.push(Math.round(r.width)); g[k].file.push(im.naturalWidth); g[k].kb += (sizes.get(im.currentSrc) || 0) / 1024;
    }
    return Object.entries(g).map(([k, v]) => { const mid = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)]; return { dir: k, n: v.n, drawn: mid(v.drawn), file: mid(v.file), over: +mid(v.over).toFixed(1), kb: Math.round(v.kb) }; }).sort((a, b) => b.over * b.kb - a.over * a.kb);
  }, { dpr, all: !!flags.scroll });
  console.log(`\n${url} on a ${name} (${w} px @${dpr}x): ${rows.length ? '' : 'no pictures'}`);
  for (const r of rows) console.log(`  ${r.over >= 2 ? 'TOO BIG ' : 'ok      '} ${String(r.over + 'x').padStart(5)}  ${r.n} pictures drawn ~${r.drawn}px wide, files ~${r.file}px (${r.kb}KB)  ${r.dir}`);
  await p.close();
}
await browser.close();
