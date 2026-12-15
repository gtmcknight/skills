// node jumps.mjs <base url> [/path ...] [--device phone|desktop] [--clicks 12] [--click "css, css"] [--no-video] [--fresh] [--dir .speed]
// Everything that jumps, on load and after you use the page. One cold load per page (slow 4G phone, or desktop), then:
//   while loading    every layout shift and what moved (measure.mjs keeps the score; this lists the causes)
//   while scrolling  pictures or boxes that arrive without their size as you scroll down
//   after a click    clicks the page's own controls (buttons, tabs, menus, accordions, in-page links) and records anything
//                    that moves more than half a second later (data arriving, a banner, a spinner swapped for content),
//                    and buttons that change size when pressed and push what's next to them
//   numbers          an updating number (a counter, a price, a timer) whose width changes and nudges the text around it
// Films each page (MP4): the first run is the before, later runs the after, plus both side by side. Ends with a before and
// after table. Clicking is guarded: links that leave the page, submit buttons and words like buy, delete, send are skipped,
// every request that isn't a plain GET is blocked and named, pop-ups are closed and dialogs dismissed. Still: run flows that
// do real things (sign up, pay, post) on a local or preview build, not the live site.
import fs from 'node:fs';
import nodePath from 'node:path';
import { spawnSync } from 'node:child_process';
import { launch, page, PHONE, DESKTOP, args, join } from './lib.mjs';

const { flags, rest } = args(process.argv.slice(2));
const [base, ...paths] = rest;
if (!base) { console.error('usage: node jumps.mjs https://site.com / /about/ [--device phone|desktop] [--clicks 12] [--click "css, css"]'); process.exit(1); }
const dev = flags.device === 'desktop' ? DESKTOP : PHONE;
const maxClicks = Number(flags.clicks ?? 12), only = typeof flags.click === 'string' ? flags.click : '';
const video = !flags['no-video'], dir = flags.dir || '.speed', vdir = nodePath.join(dir, 'jumps');
const slow = dev.net ? 2 : 1; // (a throttled phone needs longer to settle)
const RISKY = /\b(buy|pay|checkout|order|purchase|delete|remove|discard|log ?out|sign ?out|sign ?up|send|submit|post|publish|subscribe|unsubscribe|mint|vote|like|follow|accept|agree|reject|confirm|donate|share|install|download|upload|reset)\b/i;
const slug = (p) => p.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';
const ffmpeg = video && spawnSync('ffmpeg', ['-version']).status === 0;
fs.mkdirSync(vdir, { recursive: true });
const file = nodePath.join(dir, `jumps-before-${dev.name}.json`);
const saved = fs.existsSync(file) && !flags.fresh ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};

// In the page: every layout shift with what moved, and every number whose text changes, with its width before and after.
function watch() {
  const name = (n) => !n || !n.tagName ? '' : n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (typeof n.className === 'string' && n.className.trim() ? '.' + n.className.trim().split(/\s+/)[0] : '');
  const J = window.__j = { shifts: [], numbers: [], seen: new WeakMap(), name };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) J.shifts.push({ t: e.startTime, v: e.value, input: e.hadRecentInput, what: [...new Set((e.sources || []).map((s) => name(s.node)).filter(Boolean))].slice(0, 3) }); }).observe({ type: 'layout-shift', buffered: true });
  const textW = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().width; };
  const digits = (s) => (s.match(/\d/g) || []).length;
  J.look = (el) => { const t = (el.textContent || '').trim(); if (t.length > 40 || !/\d/.test(t)) return; const w = textW(el); if (w) J.seen.set(el, { t, w }); };
  J.check = (el) => {
    const t = (el.textContent || '').trim(), was = J.seen.get(el);
    if (t.length > 40 || !/\d/.test(t)) return;
    const w = textW(el);
    // same text length and the same count of digits, yet a different width: the digits themselves aren't equal width
    if (was && was.t !== t && was.t.length === t.length && digits(was.t) === digits(t) && w && Math.abs(w - was.w) >= 0.5 && J.numbers.length < 50) {
      J.numbers.push({ el: name(el), from: was.t, to: t, w0: Math.round(was.w * 10) / 10, w1: Math.round(w * 10) / 10, tabular: getComputedStyle(el).fontVariantNumeric.includes('tabular') });
    }
    if (w) J.seen.set(el, { t, w });
  };
  new MutationObserver((ms) => { for (const m of ms) { const el = m.target.nodeType === 3 ? m.target.parentElement : m.target; if (el && el.nodeType === 1) J.check(el); } }).observe(document, { subtree: true, characterData: true, childList: true });
}

// The controls worth clicking, by what they are (not what they say): tabs, menus, accordions, in-page links, plain buttons
// outside forms. Each comes back as a CSS path so it can be found again.
function targets([only, risky]) {
  const re = new RegExp(risky, 'i');
  const path = (el) => { const out = []; while (el && el.nodeType === 1 && el !== document.body) { if (el.id) { out.unshift('#' + CSS.escape(el.id)); break; } const tag = el.tagName.toLowerCase(); const i = [...el.parentElement.children].filter((c) => c.tagName === el.tagName).indexOf(el) + 1; out.unshift(`${tag}:nth-of-type(${i})`); el = el.parentElement; } return (out[0] && out[0].startsWith('#') ? '' : 'body > ') + out.join(' > '); };
  const sel = only || 'summary, [aria-expanded], [role=tab], [role=button], button, a[href^="#"]';
  const out = [];
  for (const el of document.querySelectorAll(sel)) {
    const r = el.getBoundingClientRect(), label = (el.getAttribute('aria-label') || el.textContent || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!r.width || !r.height || (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))) continue;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    if (!only) {
      if (el.tagName === 'A' && !/^#./.test(el.getAttribute('href') || '')) continue; // (links that leave the page)
      if (el.tagName === 'BUTTON' && el.closest('form') && (el.type || 'submit') === 'submit') continue; // (submits a form)
      if (el.closest('a[href]:not([href^="#"])')) continue;
    }
    if (re.test(label) || re.test(el.id) || re.test(typeof el.className === 'string' ? el.className : '')) continue;
    out.push({ sel: path(el), label: label || el.tagName.toLowerCase() });
  }
  const seen = new Set();
  return out.filter((t) => !seen.has(t.sel) && seen.add(t.sel));
}

const browser = await launch();
const rows = [];
for (const pth of paths.length ? paths : ['/']) {
  const url = join(base, pth), started = Date.now();
  const tmp = fs.mkdtempSync(nodePath.join(vdir, '.raw-'));
  const { ctx, p } = await page(browser, dev, { video: video ? tmp : null });
  ctx.on('page', (np) => np.close().catch(() => {})); // (pop-ups and new tabs)
  p.on('dialog', (d) => d.dismiss().catch(() => {}));
  await p.addInitScript(watch);
  await p.goto(url, { waitUntil: 'load', timeout: 120000 }).catch((e) => console.error(pth, e.message));
  await p.waitForTimeout(dev.net ? 8000 : 4000); // (late pictures and data)
  // numbers: note every short text with digits now, then watch 3 s of the page sitting still (counters, timers, prices)
  await p.evaluate(() => { for (const el of document.querySelectorAll('body *')) if (el.children.length === 0 || [...el.childNodes].some((n) => n.nodeType === 3 && /\d/.test(n.textContent))) window.__j.look(el); });
  await p.waitForTimeout(3000);
  const loadShifts = await p.evaluate(() => window.__j.shifts.filter((x) => !x.input && x.v >= 0.005)).catch(() => []);
  const numbers = [];
  const harvest = async () => numbers.push(...(await p.evaluate(() => window.__j.numbers.splice(0)).catch(() => [])));

  // the click pass: nothing but GET leaves the page; anything else is blocked and named
  const blocked = [];
  let clicking = '';
  await p.route('**/*', (r) => (['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) ? r.continue() : (blocked.push(`"${clicking || 'the page itself'}" tried to ${r.request().method()} ${r.request().url().replace(/^https?:\/\/[^/]+/, '').slice(0, 60)}`), r.abort())));
  const list = maxClicks ? (await p.evaluate(targets, [only, RISKY.source]).catch(() => [])).slice(0, only ? 50 : maxClicks) : [];
  const late = [], resized = [], scrolling = [], skipped = [];
  const here = new URL(url);
  for (const t of list) {
    if (Date.now() - started > 150000) { skipped.push(`${list.length - list.indexOf(t)} more (out of time)`); break; }
    clicking = t.label;
    const h = await p.$(t.sel);
    if (!h) continue;
    // scroll it into view first, and let what that brings in arrive: shifts before the click are the scroll's, not the click's
    const s0 = await p.evaluate(() => performance.now());
    await h.evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {});
    await p.waitForTimeout(700 * slow);
    const t0 = await p.evaluate(() => performance.now());
    if (flags.debug) console.log('  [debug]', t.label, Math.round(s0), Math.round(t0));
    for (const s of await p.evaluate(([a, b]) => window.__j.shifts.filter((x) => x.t > a && x.t <= b && !x.input && x.v >= 0.005), [s0, t0])) scrolling.push({ near: t.label, ...s });
    const near = async () => h.evaluate((el) => {
      const b = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
      return { me: b(el), prev: el.previousElementSibling ? b(el.previousElementSibling) : null, next: el.nextElementSibling ? b(el.nextElementSibling) : null };
    }).catch(() => null);
    const before = await near();
    try { await h.click({ timeout: 3000 }); } catch { skipped.push(`"${t.label}" (covered or not clickable)`); continue; }
    await p.waitForTimeout(150);
    const pressed = await near();
    await p.waitForTimeout(2200 * slow - 150);
    // a button that changed size and moved itself or a neighbour sideways: the text next to it jumps when you press it
    if (before && pressed) {
      const dw = Math.abs(pressed.me.w - before.me.w), dh = Math.abs(pressed.me.h - before.me.h);
      const moved = Math.abs(pressed.me.x - before.me.x) >= 2 || ['prev', 'next'].some((k) => before[k] && pressed[k] && (Math.abs(pressed[k].x - before[k].x) >= 2 || Math.abs(pressed[k].y - before[k].y) >= 2));
      if ((dw >= 2 || dh >= 2) && moved) resized.push(`"${t.label}" changes size when pressed (${Math.round(before.me.w)} → ${Math.round(pressed.me.w)} px wide) and moves what's next to it`);
    }
    // what moved after the click, apart from the first half second (that is what you opened, and Chrome doesn't count it)
    const after = await p.evaluate((a) => window.__j.shifts.filter((x) => x.t > a && !x.input && x.v >= 0.001), t0);
    const sum = after.reduce((s, x) => s + x.v, 0);
    if (sum >= 0.005) late.push(`after "${t.label}": ${[...new Set(after.flatMap((x) => x.what))].slice(0, 3).join(', ') || 'something'} moved ${((after[0].t - t0) / 1000).toFixed(1)} s later (${sum.toFixed(2)})`);
    // put the page back: close what opened (Escape, then the toggle itself if it still says open), and come back if the
    // click left the page
    await p.keyboard.press('Escape').catch(() => {});
    if (await h.evaluate((el) => el.isConnected && (el.getAttribute('aria-expanded') === 'true' || (el.tagName === 'SUMMARY' && el.parentElement.open))).catch(() => false)) { await h.click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(400 * slow); }
    await p.waitForTimeout(600); // (Escape and that click are input too: Chrome excuses shifts for half a second after them)
    const now = new URL(p.url());
    if (now.pathname !== here.pathname || now.search !== here.search) { await harvest(); await p.goto(url, { waitUntil: 'load', timeout: 120000 }).catch(() => {}); await p.waitForTimeout(dev.net ? 6000 : 3000); }
  }
  clicking = '';
  if (flags.debug) console.log(JSON.stringify(await p.evaluate(() => window.__j.shifts.map((x) => [Math.round(x.t), +x.v.toFixed(4), x.input, x.what.join(' ')]))));
  await harvest();
  const j = { load: loadShifts, numbers };
  const vid = video ? p.video() : null;
  await ctx.close();

  // the film: first run is the before; later runs are the after, and both go side by side when ffmpeg is installed
  let films = [];
  if (vid && ffmpeg) {
    const raw = await vid.path();
    const side = saved[pth] ? 'after' : 'before';
    const mp4 = nodePath.join(vdir, `${dev.name}-${slug(pth)}-${side}.mp4`);
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', mp4]);
    films.push(mp4);
    const old = nodePath.join(vdir, `${dev.name}-${slug(pth)}-before.mp4`);
    if (side === 'after' && fs.existsSync(old)) {
      const both = nodePath.join(vdir, `${dev.name}-${slug(pth)}-before-after.mp4`);
      const labels = await Promise.all(['Before', 'After'].map(async (word) => {
        const lp = await browser.newPage({ viewport: { width: dev.viewport.width, height: 48 } });
        await lp.setContent(`<body style="margin:0;height:48px;display:grid;place-items:center;background:#111;color:#fff;font:600 22px system-ui">${word}</body>`);
        const f = nodePath.join(tmp, `${word}.png`); await lp.screenshot({ path: f }); await lp.close(); return f;
      }));
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', old, '-i', mp4, '-loop', '1', '-i', labels[0], '-loop', '1', '-i', labels[1], '-filter_complex', '[2:v][0:v]vstack=shortest=1[a];[3:v][1:v]vstack=shortest=1[b];[a][b]hstack=shortest=0,scale=trunc(iw/2)*2:trunc(ih/2)*2[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', both]);
      if (fs.existsSync(both)) films.push(both);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });

  const row = { path: pth, late: late.length, resized: resized.length, numbers: new Set(j.numbers.map((n) => n.el)).size, scroll: scrolling.length, clicked: list.length - skipped.length };
  rows.push(row);
  console.log(`\n${pth} (${dev.name}, ${row.clicked} ${row.clicked === 1 ? 'control' : 'controls'} clicked)`);
  for (const s of j.load) console.log(`  while loading: ${s.what.join(', ') || 'something'} moved at ${(s.t / 1000).toFixed(1)} s (${s.v.toFixed(2)})`);
  for (const s of scrolling) console.log(`  while scrolling to "${s.near}": ${s.what.join(', ') || 'something'} moved (${s.v.toFixed(2)}): give it its size before it loads`);
  for (const l of late) console.log(`  ${l}`);
  for (const r of resized) console.log(`  ${r}`);
  const byEl = new Map(); for (const n of j.numbers) if (!byEl.has(n.el)) byEl.set(n.el, n);
  for (const n of byEl.values()) console.log(`  ${n.el} changes width as its number changes ("${n.from}" ${n.w0} px → "${n.to}" ${n.w1} px)${n.tabular ? '' : ': font-variant-numeric: tabular-nums'}`);
  for (const b of blocked) console.log(`  blocked, not sent: ${b}`);
  if (skipped.length) console.log(`  not clicked: ${skipped.join('; ')}`);
  for (const f of films) console.log(`  film: ${f}`);
}
await browser.close();

// The before: the first run of each page, kept in .speed/jumps-before-<device>.json; later runs compare with it.
const before = {};
for (const r of rows) { if (saved[r.path]) before[r.path] = saved[r.path]; else saved[r.path] = { at: new Date().toISOString(), ...r }; }
fs.writeFileSync(file, JSON.stringify(saved, null, 1));

const count = (v) => (v ? String(v) : 'none');
// [measure, value, how it reads]
const MEASURES = [
  ['Jumps after a click', (r) => r.late, count],
  ['Jumps while scrolling', (r) => r.scroll, count],
  ['Buttons that resize', (r) => r.resized, count],
  ['Numbers that change width', (r) => r.numbers, count],
];
const anyBefore = Object.keys(before).length > 0;
let grid;
if (anyBefore) {
  grid = [['Page', 'Measure', 'Before', 'After', 'Change']];
  for (const r of rows) {
    const b = before[r.path]; let first = true;
    for (const [label, get, fmt] of MEASURES) {
      const v = get(r), w = b ? get(b) : null;
      const moved = w != null && fmt(w) !== fmt(v);
      if (!moved && fmt(v) === 'none') continue; // (a row earns its place: it changed, or it still needs work)
      const change = !moved ? '' : fmt(v) === 'none' ? 'fixed' : v < w ? `${w - v} fewer` : `${v - w} more`;
      grid.push([first ? r.path : '', label, w == null ? '' : fmt(w), fmt(v), change]);
      first = false;
    }
    if (first) grid.push([r.path, 'Everything', b ? 'holds still' : '', 'holds still', '']);
  }
} else grid = [['Page', ...MEASURES.map((m) => m[0])], ...rows.map((r) => [r.path, ...MEASURES.map(([, get, fmt]) => fmt(get(r)))])];
const width = grid[0].map((_, i) => Math.max(3, ...grid.map((row) => row[i].length)));
const right = grid[0].map((_, i) => (anyBefore ? i >= 2 : i >= 1));
const line = (row) => `| ${row.map((c, i) => (right[i] ? c.padStart(width[i]) : c.padEnd(width[i]))).join(' | ')} |`;
console.log(`\n${[line(grid[0]), `| ${width.map((w, i) => (right[i] ? '-'.repeat(w - 1) + ':' : '-'.repeat(w))).join(' | ')} |`, ...grid.slice(1).map(line)].join('\n')}`);
console.log(`\n${dev.name === 'phone' ? 'Phone on 4G' : 'Laptop'}, one load per page, then each control clicked once. Jumps after a click: something besides what you opened moved later (data, a banner, a spinner swapped for content). Buttons that resize: a button that changes size when pressed and pushes what's next to it. Numbers that change width: an updating number that nudges the text around it.`);
if (!anyBefore) console.log(`\nSaved as the before (${file}${ffmpeg ? `, films in ${vdir}` : ''}). Fix, run it again for before and after; --fresh starts over.`);
else if (video && !ffmpeg) console.log('\nInstall ffmpeg for the before and after films.');
const left = rows.reduce((s, r) => s + r.late + r.resized + r.numbers + r.scroll, 0);
console.log(left ? `\n${left} ${left === 1 ? 'jump' : 'jumps'} left to fix.` : '\nNothing jumps after a click, while scrolling, or as numbers change.');
