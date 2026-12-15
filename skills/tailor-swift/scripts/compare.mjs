// node compare.mjs <before base> <after base> /path ... [--out speed-compare]
// The same pages from two places (the live site and a preview or local build), on a phone (390 px @3x) and a desktop
// (1440 px @2x), saved side by side in <out>/index.html. Open it and look at every pair before shipping: smaller pictures
// must look as sharp, nothing may move or go missing.
import fs from 'node:fs';
import path from 'node:path';
import { launch, args, join } from './lib.mjs';

const { flags, rest } = args(process.argv.slice(2));
const [a, b, ...paths] = rest;
if (!a || !b) { console.error('usage: node compare.mjs https://live.site http://localhost:3000 / /about/ [--out speed-compare]'); process.exit(1); }
const out = flags.out || 'speed-compare';
fs.mkdirSync(out, { recursive: true });
const browser = await launch();
const rows = [];
for (const [w, h, dpr, dev] of [[390, 844, 3, 'phone'], [1440, 900, 2, 'desktop']]) {
  for (const [base, side] of [[a, 'before'], [b, 'after']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    await ctx.route(/youtube\.com|youtube-nocookie|ytimg\.com|googlevideo/, (r) => r.abort()); // (a video's frame differs every run)
    const p = await ctx.newPage();
    for (const pth of paths.length ? paths : ['/']) {
      await p.goto(join(base, pth), { waitUntil: 'load', timeout: 120000 }).catch(() => {}); await p.waitForTimeout(3000);
      const f = `${dev}-${side}-${(pth.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home')}.png`;
      await p.screenshot({ path: path.join(out, f), fullPage: !!flags.full });
      rows.push({ dev, pth, side, f });
    }
    await ctx.close();
  }
}
await browser.close();
const keys = [...new Set(rows.map((r) => `${r.dev} ${r.pth}`))];
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Before and after</title><style>body{font:14px system-ui;margin:16px;background:#f4f4f4}h2{font-size:14px;margin:24px 0 8px}.p{display:grid;grid-template-columns:1fr 1fr;gap:12px}img{width:100%;border:1px solid #ccc;background:#fff}</style><h1>${a} (left) vs ${b} (right)</h1>${keys.map((k) => { const [dev, pth] = k.split(' '); const l = rows.find((r) => r.dev === dev && r.pth === pth && r.side === 'before'), r = rows.find((r) => r.dev === dev && r.pth === pth && r.side === 'after'); return `<h2>${pth} · ${dev}</h2><div class="p"><img src="${l.f}"><img src="${r.f}"></div>`; }).join('')}`);
console.log(`${rows.length} screenshots, side by side in ${path.resolve(out, 'index.html')}`);
