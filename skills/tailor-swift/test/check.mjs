#!/usr/bin/env node
// Serves a page whose faults are planted (a lazy, oversized, unsized hero; a cookie banner inserted after load that
// pushes the text down; a script that freezes the page) and a fixed copy, runs measure.mjs on both and checks what it flags, the before and after table and the budget.
//   node test/check.mjs          (needs Playwright, like the skill; about a minute)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '../scripts/measure.mjs');
const root = path.join(os.tmpdir(), 'tailor-swift-check');
fs.rmSync(root, { recursive: true, force: true });
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok ? '' : extra ? `\n      ${extra.trim().split('\n').slice(0, 12).join('\n      ')}` : ''}`); if (!ok) failed++; };

// A PNG: noisy pixels don't compress, so `big` is about a megabyte; `small` is a few KB.
function png(w, h, noisy) {
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return (~c) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h, 0x60);
  if (noisy) crypto.randomFillSync(raw);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: noisy ? 1 : 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const site = (name, hero, freeze, banner) => {
  const dir = path.join(root, name); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'hero.png'), hero.data);
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fixture</title>
<style>body{margin:0;font:16px/1.5 system-ui}main{padding:16px}img{width:100%;height:auto;display:block}</style>
${freeze ? '<script>const t0 = Date.now(); while (Date.now() - t0 < 400) {}</script>' : ''}
</head><body><main>
<img src="hero.png" alt="" ${hero.attrs}>
<h1>A page with a hero</h1>
${'<p>Some text under the hero that moves down when the picture arrives, if the picture has no size.</p>'.repeat(6)}
${banner ? `<script>setTimeout(() => { const b = document.createElement('div'); b.textContent = 'We use cookies.'; b.style.cssText = 'height:180px;padding:20px;background:#eee'; document.querySelector('main').prepend(b); }, 1500)</script>` : ''}
</main></body></html>`);
  return dir;
};
const slow = site('slow', { data: png(600, 600, true), attrs: 'loading="lazy"' }, true, true);
const fast = site('fast', { data: png(600, 600, false), attrs: 'width="600" height="600" fetchpriority="high"' }, false, false);
check('planted hero is about a megabyte, the fixed one a few KB', fs.statSync(path.join(slow, 'hero.png')).size > 800_000 && fs.statSync(path.join(fast, 'hero.png')).size < 20_000);

// One static server, no compression. /site/ serves whichever copy is current, so the before and the after are the same
// page, the way a real site is measured twice.
const types = { '.html': 'text/html; charset=utf-8', '.png': 'image/png' };
let current = slow;
const server = http.createServer((req, res) => {
  const [, , file] = req.url.split('?')[0].split('/');
  const p = path.join(current, file || 'index.html');
  if (!fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream', 'cache-control': 'public, max-age=31536000' });
  res.end(fs.readFileSync(p));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const speed = path.join(root, '.speed');
// async, so this process keeps serving the pages while the child measures them
const measure = (...a) => new Promise((resolve) => execFile(process.execPath, [script, base, ...a, '--runs', '1', '--dir', speed], { encoding: 'utf8', cwd: root, timeout: 300_000, maxBuffer: 1 << 24 }, (err, stdout, stderr) => resolve({ status: err ? (err.code ?? 1) : 0, stdout, stderr })));

// 1. The slow copy: what the skill must flag, and the first run saved as the before.
const a = await measure('/site/', '--budget', 'cls=0.1,tbt=200');
check('slow: ran', !/Playwright not found/.test(a.stderr) && /main content/.test(a.stdout), a.stderr || a.stdout);
check('slow: the LCP is the hero picture and it is lazy-loaded', /main content \(LCP element\): img/.test(a.stdout) && /<< loading="lazy" on the LCP/.test(a.stdout), a.stdout);
check('slow: says what moved', /^\s+moved: /m.test(a.stdout), a.stdout);
check('slow: first run prints Now and saves the before', /\nNow\n/.test(a.stdout) && /Saved as the before/.test(a.stdout) && fs.existsSync(path.join(speed, 'before-phone.json')), a.stdout);
check('slow: table has Loads in, Jumps and Frozen', /\| Page\s+\| Loads in \|\s+Jumps \|\s+Frozen/.test(a.stdout), a.stdout);
check('slow: jumps read as some or a lot', /\|\s+(some|a lot) \|/.test(a.stdout), a.stdout);
check('slow: key says phone on 4G, one run', /Phone on 4G, one run\./.test(a.stdout), a.stdout);
check('slow: over budget on jumps and frozen, exit 1', a.status === 1 && /OVER \/site\/: jumps/.test(a.stdout) && /OVER \/site\/: frozen/.test(a.stdout), a.stdout);
const before = JSON.parse(fs.readFileSync(path.join(speed, 'before-phone.json'), 'utf8'));
check('slow: the saved before has the page, its LCP over 2.5 s and CLS over 0.1', before.rows[0].path === '/site/' && before.rows[0].lcp > 2500 && before.rows[0].cls > 0.1, JSON.stringify(before.rows[0]).slice(0, 300));

current = fast;
// 2. The fixed copy against that before: a before and after table with the change in words.
const b = await measure('/site/', '--base', path.join(speed, 'before-phone.json'), '--json', path.join(speed, 'fast.json'), '--budget', 'cls=0.1,tbt=200');
check('fast: Before → after heading', /Before \(.*\) → after/.test(b.stdout), b.stdout);
check('fast: columns Page | Measure | Before | After | Change', /\| Page\s+\| Measure\s+\|\s+Before \|\s+After \|\s+Change \|/.test(b.stdout), b.stdout);
check('fast: Loads in is faster by a percent', /\| Loads in\s+\|\s+[\d.]+ s \|\s+[\d.]+ s \|\s+\d+% faster \|/.test(b.stdout), b.stdout);
check('fast: Jumps fixed', /\| Jumps\s+\|\s+(some|a lot) \|\s+none \|\s+fixed \|/.test(b.stdout), b.stdout);
check('fast: Frozen fixed', /\| Frozen\s+\|\s+[\d.]+ s \|\s+none \|\s+fixed \|/.test(b.stdout), b.stdout);
check('fast: Download smaller', /\| Download\s+\|\s+[\d.]+ (KB|MB) \|\s+\d+ KB \|\s+\d+% smaller \|/.test(b.stdout), b.stdout);
check('fast: Biggest win line on top', /^Biggest win: \/site\/ loads in [\d.]+ s instead of [\d.]+ s \(\d+% faster\)\./m.test(b.stdout), b.stdout);
check('fast: closing line, every page fast and still', /Every page loads in under 2\.5 s and holds still\./.test(b.stdout), b.stdout);
check('fast: within budget, exit 0', b.status === 0 && /ok {3}\/site\/: jumps/.test(b.stdout), b.stdout);
check('fast: --json saved the run', fs.existsSync(path.join(speed, 'fast.json')) && JSON.parse(fs.readFileSync(path.join(speed, 'fast.json'), 'utf8')).rows[0].path === '/site/');
check('fast: no LCP lazy warning, nothing moved', !/loading="lazy" on the LCP/.test(b.stdout) && !/^\s+moved: /m.test(b.stdout), b.stdout);

// 3. Desktop reads as a laptop; --fresh starts over.
const c = await measure('/site/', '--device', 'desktop', '--fresh');
check('desktop: key says laptop on fast internet; a fresh before', /Laptop on fast internet, one run\./.test(c.stdout) && /Saved as the before/.test(c.stdout), c.stdout);

server.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
