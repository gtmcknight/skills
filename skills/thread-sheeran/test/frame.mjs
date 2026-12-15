#!/usr/bin/env node
// Renders template/frame.html the way shoot.mjs does, on a planted screenshot whose "Yes" touches its top edge, and
// checks the poster look: a margin round the words, the name and what it does at the top, the subject filling what's
// left, the chip inside the frame and clear of the headline; and a card crop standing alone.   node test/frame.mjs   (needs Playwright)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(os.tmpdir(), 'thread-sheeran-frame');
fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true });
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok ? '' : `\n      ${extra}`}`); if (!ok) failed++; };

let chromium;
for (const base of [process.cwd(), execSync('npm root -g').toString().trim()]) { try { ({ chromium } = createRequire(path.join(base, 'noop.js'))('playwright')); break; } catch {} }
if (!chromium) { console.error('Playwright not found: npm i -g playwright && npx playwright install chromium'); process.exit(1); }
const browser = await chromium.launch();

// 1. A product's page, captured at 4x like shoot.mjs does: a card whose first word sits on its top edge.
const page = await browser.newPage({ viewport: { width: 400, height: 300 }, deviceScaleFactor: 4 });
await page.setContent('<body style="margin:0;background:#fff;font:14px system-ui"><h1 style="margin:0;font:700 64px system-ui;color:#178a3d">Yes</h1><p style="margin:8px 0">Was pull request 18202 merged?</p><p>54 yes, 0 no.</p></body>');
const shot = path.join(root, 'page.png');
await page.screenshot({ path: shot }); await page.close();

// 2. The frame, as shoot.mjs fills it in.
const W = 1440, H = 1440;
const d = { title: 'Judge', subtitle: 'A yes or no on anything, answered by 100 AI agents.', icon: '', chip: { label: 'Answered in', value: '89 seconds' }, layout: 'poster', W, H,
  style: { ground: '#f5f5f7', ink: '#1d1d1f', font: 'Inter', caps: false, weight: 700, accent: 'rgb(23, 138, 61)', dark: false },
  crops: [{ src: 'file://' + shot, pageW: 400, pageH: 300, x: 0, w: 400, y: 0, h: 300, radius: 0, minFont: 14, bg: 'rgb(255, 255, 255)' }] };
const html = path.join(root, 'frame.html');
fs.writeFileSync(html, fs.readFileSync(path.join(here, '../template/frame.html'), 'utf8').replace('/*DATA*/null', JSON.stringify(d)));
const f = await browser.newPage({ viewport: { width: W, height: H } });
await f.goto('file://' + html);
await f.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 15000 });
const m = await f.evaluate(() => {
  const r = (e) => { const b = e.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, height: b.height }; };
  const panel = document.querySelector('.crop'), img = panel.firstElementChild, title = document.querySelector('.title'), chip = document.querySelector('.chip');
  return { fit: JSON.parse(document.body.dataset.fit), panel: r(panel), img: r(img), title: r(title), chip: chip && r(chip), lineHeight: parseFloat(getComputedStyle(title).fontSize) * 1.04 };
});
await f.screenshot({ path: path.join(root, 'frame.png') });

// 3. A crop that is already the product's own card (rounded, its own background, its own inset) stands on the tint by
// itself: no panel around it, right under its headline.
const card = { ...d, crops: [{ ...d.crops[0], radius: 24, inner: 16, card: true }] };
fs.writeFileSync(html, fs.readFileSync(path.join(here, '../template/frame.html'), 'utf8').replace('/*DATA*/null', JSON.stringify(card)));
await f.goto('file://' + html);
await f.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 15000 });
const c = await f.evaluate(() => {
  const hero = document.querySelector('.hero'), t = document.querySelector('.title').getBoundingClientRect();
  return { hero: !!hero, panel: !!document.querySelector('.crop'), gap: hero ? hero.getBoundingClientRect().top - t.bottom : null };
});
await f.screenshot({ path: path.join(root, 'card.png') });
await browser.close();

check('the words get a margin: the screenshot sits inside the panel, not on its edge', m.img.top - m.panel.top >= 28 && m.img.left - m.panel.left >= 28, JSON.stringify({ panel: m.panel, img: m.img }));
check('the subject fills at least 40% of the frame under its headline', m.fit.fill >= 0.4, JSON.stringify(m.fit));
check('the headline (name and what it does) sits at the top, above the panel', m.title.top < 120 && m.title.bottom <= m.panel.top, JSON.stringify({ panel: m.panel, title: m.title }));
check('the chip is whole inside the frame and clear of the headline', m.chip && m.chip.top >= m.title.bottom && m.chip.right <= W, JSON.stringify({ chip: m.chip, title: m.title }));
check('the panel keeps a gutter at the bottom', m.panel.bottom <= H - 60, JSON.stringify(m.panel));
const scale = (m.img.right - m.img.left) / 400; // the screenshot's CSS px to frame px
check('the smallest text is reported at its framed size (14 px times the scale)', Math.abs(m.fit.text - 14 * scale) <= 1, JSON.stringify({ fit: m.fit, scale }));

check('a card crop stands alone: no panel around it, no box in a box', c.hero && !c.panel, JSON.stringify(c));
check('a card crop sits right under its headline, no gap above it', c.gap !== null && c.gap >= 0 && c.gap <= 120, JSON.stringify(c));

console.log(failed ? `\n${failed} failed (render: ${path.join(root, 'frame.png')})` : '\nall passed');
process.exit(failed ? 1 : 0);
