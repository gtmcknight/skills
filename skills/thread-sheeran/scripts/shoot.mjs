#!/usr/bin/env node
// Capture the live product, crop to the point, frame it: one PNG per shot, all in one shape, large enough to read in X.
//   node scripts/shoot.mjs <folder> [--only 1-rewards.png] [--out dir] [--layout studio|brand|bleed]
//   (--out: write the PNGs elsewhere, e.g. to try a crop; --layout: try another look without editing shots.json)
// Shots live in <folder>/shots.json, so re-running reshoots everything with fresh numbers:
//   { "style": "auto", "layout": "poster",
//     "shots": [{ "out": "1-rewards.png", "title": "What your agents earned", "icon": "logo.png", "url": "https://…",
//                 "crops": [{ "sel": ".now-box", "text": "Rewards" }, { "sel": ".row", "nth": 1, "to": ".row", "toNth": 3, "pad": 0 }] }] }
// A crop runs from the top of `sel` (the nth match, or the first whose text starts with `text`) to the bottom of `to`
// (same element if omitted), plus `pad` CSS px (default 14; `padBottom` overrides the bottom), and side to side only as
// wide as those elements (`fullWidth: true` keeps the page's width). Two crops stack. A shot's `width` is the viewport
// to capture at (default 430, a phone; 1200 for a desktop layout). `title` names it and `subtitle` says what it does, in
// plain words (leave both out when the crop already says it);
// `icon` (a file in the folder or a URL) sits beside it, and without one the product's own app icon does.
// Find selectors with: node scripts/find.mjs <url> "text on the page".
// Optional `steps` run before the shot: [{ "fill": "input", "text": "Kite" }, { "click": ".more" }, { "click": "button",
// "text": "Get code" } (the visible one whose words start so; `nth` picks another), { "eval": "js run in the page" },
// { "wait": 5000 }]. A dialog, menu or toast a step opens crops like anything else (fixed bars are hidden, it isn't).
// `settle` (ms, default 1500) is the wait before the capture, for scenes that animate in.
// Video: an `out` ending in .mp4 with `video: { "seconds": 6, "steps": [...] }` records the crop on the live page (its
// `steps` run once the recording is under way: start the scene, hover, type), or `video: { "file": "film.mp4", "from":
// 10, "seconds": 20 }` takes a clip the product already has (`url` still gives the frame its look). Either way the video
// sits in the same frame as the stills, the same shape as the set, with the headline and chip around it.
// style: "auto" (the default) is the product's own heading font, bold, in sentence case, with its own accent colour;
// "paper" is warm white with mono caps; or an object { ground, ink, font, caps, weight, accent } over auto.
// layout: "poster" (the default: the name and what it does at the top, then the product as large as the frame allows, on
// a tint of its own colour, in a panel of its own background with room around its words), "pinned" (Benji Taylor's Stageshow framing: the product fills most of the width on a tint of its accent and runs
// off the bottom, extended to the end of the list, table or article it sits in when the crop is short (`extend: false`
// keeps it whole);
// `chip: { label, value }` puts the result, in the page's own words, half outside its corner; a crop that is already the
// product's own card stands on the colour by itself (`panel: true` or `false` forces it); a shot's `accent` overrides
// the colour read from the page), "studio"
// (the crop whole, as a card on a soft ground), "brand" (studio on the accent tint) or "bleed" (edge to edge).
// Every image in a set gets one shape: a poster set of two or more is 1080×1620 (2:3, the most room X shows whole in a
// row); otherwise from the crops, 1440 square, 1080×1440, or 1440×1080 for a lone image (X crops a landscape image's
// sides in a row); `canvas` (square, portrait, tall, landscape) overrides.
// The image it replaces is kept in <out>/.prev/. Prints each crop's text, what changed since the last run, how much of
// the frame the subject fills and how big its smallest text shows on X (.readings.json), so the copy can follow the
// numbers and check.mjs can flag an image too small to read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KIT, arg, sh } from './lib.mjs';

const dir = process.argv[2] && path.resolve(process.argv[2]);
if (!dir || !fs.existsSync(path.join(dir, 'shots.json'))) { console.error('usage: shoot.mjs <folder with shots.json> [--only <out>] [--out dir] [--layout studio|brand|bleed]'); process.exit(1); }
const only = arg('only');
const outDir = path.resolve(arg('out', dir));
fs.mkdirSync(outDir, { recursive: true });
const frame = fs.readFileSync(path.join(KIT, 'template', 'frame.html'), 'utf8');
const spec = JSON.parse(fs.readFileSync(path.join(dir, 'shots.json'), 'utf8'));
const { style = 'auto', shots: all, canvas: canvasPick = 'auto' } = Array.isArray(spec) ? { shots: spec } : spec;
const layout = arg('layout', spec.layout || 'poster');
// poster's headline: "row" (the default: the icon left of the name and what it does, left-aligned so X's peek at the next
// image in a row still shows them), "stack" (the icon above) or "center" (an Apple tile, the product off the bottom)
const headStyle = arg('head', spec.head || 'row');
const shots = all.filter((s) => !only || s.out === only);
if (!shots.length) { console.error(only ? `no shot named ${only} in shots.json` : 'shots.json has no shots yet'); process.exit(1); }
const readingsFile = path.join(dir, '.readings.json');
const before = fs.existsSync(readingsFile) ? JSON.parse(fs.readFileSync(readingsFile, 'utf8')) : {};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'thread-shoot-'));
const DPR = 4; // captured at 4x, so a crop can be shown up to 4x its CSS size and stay sharp

const PRESETS = {
  paper: { ground: '#f3f2ee', ink: '#141513', font: 'IBM Plex Mono', caps: true, weight: 700 },
};
// How wide X shows one image of each shape in a row of 3 or 4 (Post Preview for 𝕏's port of X's sizing); alone, 516.
const SHAPES = { square: [1440, 1440, 351], landscape: [1440, 1080, 413], portrait: [1080, 1440, 307], tall: [1080, 1620, 307] };

const ab = (...a) => sh('agent-browser', a).trim();
const evalJSON = (js) => { let v = JSON.parse(ab('eval', js)); while (typeof v === 'string') v = JSON.parse(v); return v; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// steps: fill a field (the page's check then runs), click, run a line of setup, wait. `pause` is the wait before each
// action: long enough for a page to settle before the shot, short while a video is recording.
async function runSteps(list = [], s, pause = 2000) {
  for (const st of list) {
    if (st.fill) { await sleep(pause); ab('fill', st.fill, st.text); }
    // click: a selector; with `text`, the visible match whose words start with it (the nth, default the first)
    if (st.click && st.text === undefined) { await sleep(pause); ab('click', st.click); }
    if (st.click && st.text !== undefined) {
      await sleep(pause);
      const hit = evalJSON(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(st.click)})].filter((e) => e.getClientRects().length && e.innerText.trim().startsWith(${JSON.stringify(st.text)})); const e = all.at(${+st.nth || 0}); if (e) e.click(); return all.length; })()`);
      if (!hit) throw new Error(`${s.out}: no visible ${st.click} reading "${st.text}" to click`);
    }
    // eval: any setup the page needs (open a panel, unclip a scroller, start an animation); runs in the page
    if (st.eval) { await sleep(Math.min(pause, 1000)); ab('eval', `(() => { ${st.eval}\n; return 1 })()`); }
    if (st.wait) await sleep(st.wait);
  }
}
const media = (f) => { const j = JSON.parse(sh('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,color_range:format=duration', '-of', 'json', f])); return { w: j.streams[0].width, h: j.streams[0].height, dur: +j.format.duration || 0, range: j.streams[0].color_range }; };
// The recorder writes full-range colour and says so only in the file, so ffmpeg's decoder reads it as TV range and every
// light colour comes out brighter than the page. Read the range from the file.
const inRange = (f) => (media(f).range === 'pc' ? 'pc' : 'auto');
// ffmpeg with a limit, so a stuck encode fails with a message instead of hanging the shoot
const ff = (args) => { try { return sh('ffmpeg', ['-v', 'error', '-y', ...args], { timeout: 300000 }); } catch (e) { throw new Error(`ffmpeg ${e.signal ? 'ran past 5 minutes' : 'failed'}: ${String(e.stderr || e.message).slice(0, 300)}`); } };

// Video: the moving version of a shot, in the same frame as the stills. Recorded from the live page (the crop, while the
// page plays, `video.steps` running once the recording is under way), or a clip the product already has (`video.file`).
async function record(s, vw, tall) {
  if (s.crops.length !== 1) throw new Error(`${s.out}: a video shot takes one crop`);
  const webm = path.join(tmp, s.out.replace(/\.\w+$/, '') + '.webm');
  // 2x is sharp at 1080; a large viewport records at 1x, or the recorder falls behind and the video stutters
  const scale = vw * tall * 4 > 2.5e6 ? 1 : 2;
  ab('set', 'viewport', String(vw), String(tall), String(scale));
  const t0 = Date.now();
  ab('record', 'start', webm); // a fresh context on the same page, at the same viewport and scale
  await runSteps(s.steps, s);
  await sleep(s.settle ?? 1500);
  ab('eval', 'window.scrollTo(0, 0); 1');
  const mv = evalJSON(measure(s.crops));
  if (mv.bands.includes(null)) { ab('record', 'stop'); throw new Error(`${s.out}: crop not found while recording`); }
  // The recorder's clock isn't the wall clock (a busy page records fewer frames), so mark the start in the picture: a
  // magenta square in the corner for a moment. The video starts on the first frame after it.
  const from = (Date.now() - t0) / 1000;
  ab('eval', `(() => { const m = document.createElement('div'); m.style.cssText = 'position:fixed;left:0;top:0;width:8px;height:8px;background:#ff00ff;z-index:2147483647'; document.documentElement.append(m); setTimeout(() => m.remove(), 500); return 1; })()`);
  await sleep(500);
  await runSteps(s.video.steps, s, 300);
  await sleep((s.video.seconds || 6) * 1000);
  const wall = (Date.now() - t0) / 1000;
  ab('record', 'stop');
  const v = media(webm), k = v.w / vw, b = mv.bands[0]; // webm px per CSS px
  let start = null, frames = 0;
  try {
    const rows = sh('ffprobe', ['-v', 'error', '-f', 'lavfi', '-i', `movie=${webm.replace(/([:\\'])/g, '\\$1')},crop=4:4:${Math.round(k)}:${Math.round(k)},signalstats`, '-show_entries', 'frame=pts_time:frame_tags=lavfi.signalstats.UAVG,lavfi.signalstats.VAVG', '-of', 'csv=p=0'], { timeout: 120000 })
      .trim().split('\n').map((l) => l.split(',').map(Number));
    let seen = false;
    for (const [t, u, vv] of rows) { const mag = u > 170 && vv > 170; if (mag) seen = true; else if (seen && start === null) start = t; if (start !== null) frames++; }
  } catch {}
  if (start === null) { start = v.dur * (from + 0.5) / wall; frames = 0; } // no marker: the same share of the recording
  // A page the recorder can't keep up with comes out short and fast: stretch it back to the time it took, and say how
  // many frames a second it caught.
  const took = wall - from - 0.5, got = Math.max(0.5, v.dur - start), stretch = took / got > 1.2 ? took / got : 1;
  return { src: webm, from: start, seconds: got, stretch, fps: frames ? Math.round(frames / took) : null, crop: { x: b.x * k, y: b.y * k, w: Math.min(b.w * k, v.w - b.x * k), h: Math.min(b.h * k, v.h - b.y * k) } };
}
async function clip(s) { // (a finished clip plays as it is: stretch 1)
  const src = /^https?:/.test(s.video.file) ? s.video.file : path.resolve(dir, s.video.file);
  const v = media(src), from = s.video.from || 0, poster = path.join(tmp, s.out.replace(/\.\w+$/, '') + '-poster.png');
  ff(['-ss', String(from + 0.5), '-i', src, '-frames:v', '1', '-vf', `scale=in_range=${inRange(src)}`, poster]);
  // the frame still follows the product's page (font, colour, icon) when the shot names one
  let look = { bg: 'rgb(255, 255, 255)', font: 'Inter', accent: '', icon: '' };
  if (s.url) { ab('set', 'viewport', '430', '900', String(DPR)); ab('open', s.url); await sleep(s.settle ?? 2500); look = evalJSON(measure([])).look; }
  const m = { pageW: v.w, look, bands: [{ x: 0, y: 0, w: v.w, h: v.h, radius: Math.round(v.w * 0.025), inner: 0, card: true, minFont: 0, bg: look.bg, limit: v.h, text: '' }] };
  return { s, m, full: poster, pageH: v.h, clip: { src, from, seconds: Math.min(s.video.seconds || Infinity, v.dur - from), stretch: 1, crop: { x: 0, y: 0, w: v.w, h: v.h } } };
}
// The frame drawn for the still is the video's ground: the clip goes into the product's rectangle (rounded by a mask
// the frame draws itself), and whatever sits over the product, the chip, stays drawn on top.
async function compose(t, dest, W, H) {
  const base = path.join(tmp, path.basename(dest, '.mp4')), bg = base + '-bg.png', mask = base + '-mask.png';
  ab('screenshot', bg);
  const r = evalJSON(`JSON.stringify((() => { const b = document.querySelector('.shot').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })())`);
  ab('eval', `(() => {
    document.documentElement.style.background = '#000'; document.body.style.background = '#000';
    for (const e of document.querySelectorAll('body *')) e.style.visibility = 'hidden';
    Object.assign(document.querySelector('.shot').style, { visibility: 'visible', backgroundImage: 'none', backgroundColor: '#fff', boxShadow: 'none' });
    const ch = document.querySelector('.chip');
    if (ch) { Object.assign(ch.style, { visibility: 'visible', background: '#000', color: '#000', boxShadow: 'none' }); ch.querySelectorAll('*').forEach((e) => Object.assign(e.style, { visibility: 'visible', color: '#000' })); }
    return 1; })()`);
  ab('screenshot', mask);
  // the clip covers every pixel the mask lets through (rounded outward), so no edge of the pad shows at the product's side
  const even = (v) => 2 * Math.round(v / 2), up = (v) => 2 * Math.ceil(v / 2), rx = Math.floor(r.x), ry = Math.floor(r.y);
  const rw = Math.min(up(r.x + r.w - rx), W - rx), rh = Math.min(up(r.y + r.h - ry), H - ry), c = t.clip.crop;
  // composed in RGB, so the clip and the frame around it go through the same one conversion and match the stills
  const graph = `[1:v]setpts=(PTS-STARTPTS)*${t.clip.stretch},fps=30,crop=${even(c.w)}:${even(c.h)}:${Math.round(c.x)}:${Math.round(c.y)},scale=${rw}:${rh}:flags=lanczos:in_range=${inRange(t.clip.src)},format=rgba,setsar=1,pad=${W}:${H}:${rx}:${ry}:black[v];` +
    `[2:v]format=gray,scale=${W}:${H}[m];[v][m]alphamerge[vm];[0:v]format=rgba[bg];[bg][vm]overlay=0:0:shortest=1:format=rgb,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[o]`;
  ff(['-loop', '1', '-i', bg, '-ss', String(t.clip.from), '-t', String(t.clip.seconds), '-i', t.clip.src, '-loop', '1', '-i', mask, '-filter_complex', graph,
    '-map', '[o]', '-map', '1:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-r', '30', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-movflags', '+faststart', '-t', String(t.clip.seconds * t.clip.stretch), dest]);
}

// Runs in the page: hide fixed/sticky bars, find each crop's box in page coordinates, its text and smallest type, and
// read the product's look: ground, heading font, accent colour, app icon.
const measure = (crops) => `(() => {
  const pick = (sel, nth = 0, text) => {
    const all = [...document.querySelectorAll(sel)];
    return text ? all.find((e) => e.innerText.trim().startsWith(text)) : all[nth];
  };
  // hide fixed and sticky bars, but not what a crop asks for: a dialog opened by a step, a toast, a sticky footer
  const asked = ${JSON.stringify(crops)}.flatMap((c) => [pick(c.sel, c.nth, c.text), c.to && pick(c.to, c.toNth, c.toText)]).filter(Boolean);
  // A full-screen layer the page draws on (a canvas, or anything that lets clicks through) is part of the product, not a
  // bar: it stays. A full-screen layer that blocks the page (a cookie wall) goes like any bar.
  const layer = (e) => { const r = e.getBoundingClientRect(); return r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.6 && (/^(CANVAS|SVG|VIDEO)$/i.test(e.tagName) || getComputedStyle(e).pointerEvents === 'none'); };
  [...document.querySelectorAll('body *')].filter((e) => ['fixed', 'sticky'].includes(getComputedStyle(e).position) && !layer(e) && !asked.some((t) => e.contains(t) || t.contains(e))).forEach((e) => (e.style.visibility = 'hidden'));
  const y = (e, side) => e.getBoundingClientRect()[side] + scrollY;
  const bgOf = (e) => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\\(.*, 0\\)|transparent/.test(c)) return c; } return 'rgb(255, 255, 255)'; };
  const W = document.documentElement.clientWidth;
  const bands = ${JSON.stringify(crops)}.map((c) => {
    const a = pick(c.sel, c.nth, c.text), b = c.to ? pick(c.to, c.toNth, c.toText) : a;
    if (!a || !b) return null;
    const pad = c.pad ?? 14, padBottom = c.padBottom ?? pad;
    const top = Math.max(0, Math.round(y(a, 'top') - pad)), bottom = Math.round(y(b, 'bottom') + padBottom);
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const left = c.fullWidth ? 0 : Math.max(0, Math.round(Math.min(ra.left, rb.left) - pad));
    const right = c.fullWidth ? W : Math.min(W, Math.round(Math.max(ra.right, rb.right) + pad));
    // every text node from a through b, so a range crop reads every row in it; the smallest type in it, for legibility
    const r = document.createRange(); r.setStartBefore(a); r.setEndAfter(b);
    const w = document.createTreeWalker(r.commonAncestorContainer, NodeFilter.SHOW_TEXT), parts = [];
    let minFont = Infinity;
    for (let n; (n = w.nextNode());) if (r.intersectsNode(n) && n.parentElement.offsetParent !== null && n.textContent.trim()) {
      parts.push(n.textContent.trim());
      const f = parseFloat(getComputedStyle(n.parentElement).fontSize); if (f && f < minFont) minFont = f;
    }
    // a crop that is exactly a rounded card keeps its corners; its own ground decides the frame's
    // how far it may run on, for pinned: to the end of the list, table or article it sits in, never into what's next
    const box = b.closest('table, ul, ol, article, [class*="markdown"]');
    const limit = box ? Math.round(y(box, 'bottom')) : bottom;
    // a crop that is exactly a padded card (its own corners, its own inset) can be the hero by itself, no panel around it
    const cs = getComputedStyle(a), inner = pad === 0 ? Math.min(parseFloat(cs.paddingTop), parseFloat(cs.paddingLeft), parseFloat(cs.paddingRight)) || 0 : pad;
    // a card: its own background, set apart from what it sits on (a window on a grey card, a white post on a tint)
    const solid = (c) => !/rgba\\(.*, 0\\)|transparent/.test(c);
    const card = pad === 0 && solid(cs.backgroundColor) && cs.backgroundColor !== bgOf(a.parentElement);
    // box in a box: the crop is a coloured well and the product's own card sits inside it. Name the card's selector, and
    // any words left outside it (a result pill), which belong in the chip.
    // The crop's ground (its own colour, or what shows through it) differs from a rounded card filling most of it, and
    // at most a short label sits outside that card: the frame would draw the ground as a panel round the card.
    let well = null;
    if (pad === 0 && a === b && ra.width * ra.height > 0) {
      const A = ra.width * ra.height, ground = solid(cs.backgroundColor) ? cs.backgroundColor : bgOf(a);
      const kid = [...a.querySelectorAll('*')].find((d) => { const s = getComputedStyle(d), q = d.getBoundingClientRect();
        return solid(s.backgroundColor) && s.backgroundColor !== ground && parseFloat(s.borderTopLeftRadius) > 0 && q.width * q.height >= 0.4 * A; });
      if (kid) {
        const steps = []; for (let e = kid; e !== a; e = e.parentElement) steps.unshift(':nth-child(' + ([...e.parentElement.children].indexOf(e) + 1) + ')');
        const tw = document.createTreeWalker(a, NodeFilter.SHOW_TEXT), out = [];
        for (let n; (n = tw.nextNode());) if (!kid.contains(n) && n.parentElement.offsetParent !== null && n.textContent.trim()) out.push(n.textContent.trim());
        const label = out.join(' ');
        if (label.length <= 48) well = { sel: c.sel + ' > ' + steps.join(' > '), outside: label };
      }
    }
    // the element runs past the capture's sides (a desktop layout at phone width): the crop would cut it off
    const clipped = !c.fullWidth && (Math.min(ra.left, rb.left) < -1 || Math.max(ra.right, rb.right) > W + 1);
    return { y: top, h: bottom - top, x: left, w: right - left, radius: pad === 0 ? parseFloat(cs.borderTopLeftRadius) || 0 : 0, inner, card, well, clipped,
      bg: bgOf(a), minFont: minFont === Infinity ? 0 : minFont, limit, text: parts.join(' ') };
  });
  // the product's accent: the commonest saturated colour on its buttons and links, else its theme-color
  const sat = (c) => { const m = c.match(/[\\d.]+/g); if (!m || (m[3] !== undefined && +m[3] < 0.5)) return 0; const [r, g, b] = m.slice(0, 3).map(Number).map((v) => v / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; return mx === mn || l < 0.2 || l > 0.85 ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1)); };
  const count = {};
  for (const e of document.querySelectorAll('a, button, [role=button], [class*=btn], [class*=button]')) {
    if (!e.offsetParent) continue;
    const cs = getComputedStyle(e);
    for (const c of [cs.backgroundColor, cs.color]) if (sat(c) > 0.35) count[c] = (count[c] || 0) + (c === cs.backgroundColor ? 3 : 1);
  }
  const tc = document.querySelector('meta[name="theme-color"]')?.content, probe = document.createElement('i');
  probe.style.color = tc || ''; document.body.append(probe); const theme = getComputedStyle(probe).color; probe.remove();
  const accent = Object.entries(count).sort((p, q) => q[1] - p[1])[0]?.[0] || (tc && sat(theme) > 0.35 ? theme : '');
  const icons = [...document.querySelectorAll('link[rel~="apple-touch-icon"], link[rel~="icon"]')]
    .map((l) => ({ href: l.href, size: parseInt((l.sizes && l.sizes.value) || '') || (l.rel.includes('apple') ? 180 : 32), svg: /\\.svg/.test(l.href) }))
    .sort((p, q) => (q.svg - p.svg) || (q.size - p.size));
  const head = document.querySelector('h1, h2, h3') || document.body;
  return JSON.stringify({ bands, pageW: W, look: { bg: bgOf(document.body), font: getComputedStyle(head).fontFamily, accent, icon: icons[0]?.href || '' } });
})()`;

// "auto": the product's heading font (next/font hashes like __Inter_d65c78 unwrap to Inter), bold, sentence case; a
// ground a step away from the crop (a white crop on soft grey, a grey card on white, a dark one on black); its accent.
function resolveStyle(look) {
  if (typeof style === 'string' && PRESETS[style]) return { ...PRESETS[style], accent: look.accent };
  const family = look.font.split(',').map((f) => f.trim().replace(/^["']|["']$/g, '').replace(/^__(.+?)_[0-9a-f]{6}$/, '$1').replace(/_Fallback$/, ''))
    .find((f) => !/^(-apple-system|system-ui|BlinkMacSystemFont|sans-serif|serif|monospace|ui-\w+)$/i.test(f) && !f.startsWith('__')) || 'Inter';
  const [cr, cg, cb] = (look.crop || look.bg).match(/\d+/g).map(Number), cl = (0.2126 * cr + 0.7152 * cg + 0.0722 * cb) / 255;
  const ground = cl < 0.5 ? (cl < 0.06 ? '#161617' : '#000000') : (cl > 0.985 ? '#f5f5f7' : '#ffffff');
  const auto = { ground, ink: cl < 0.5 ? '#f5f5f7' : '#1d1d1f', font: family, caps: false, weight: 700, accent: look.accent, dark: cl < 0.5 };
  return typeof style === 'object' ? { ...(PRESETS[style.preset] || auto), ...style } : auto;
}

const after = { ...before };
const taken = [];
try {
  // 1. Capture and measure every shot.
  for (const s of shots) {
    if (s.video && !/\.mp4$/i.test(s.out)) throw new Error(`${s.out}: a video shot's "out" ends in .mp4`);
    if (s.video?.file) { taken.push(await clip(s)); continue; }
    const vw = String(s.width || 430);
    ab('set', 'viewport', vw, '900', String(DPR));
    ab('open', s.url);
    await runSteps(s.steps, s);
    // Wait until every crop is on the page and its text has stopped changing (prices load late).
    let m, last = '', start = Date.now();
    for (;;) {
      await sleep(1500);
      ab('eval', 'window.scrollTo(0, document.body.scrollHeight); window.scrollTo(0, 0); 1');
      m = evalJSON(measure(s.crops));
      const now = JSON.stringify(m.bands.map((b) => b && b.text));
      if (!m.bands.includes(null) && now === last) break;
      if (Date.now() - start > (s.timeout ?? 40) * 1000) {
        if (m.bands.includes(null)) throw new Error(`${s.out}: crop ${m.bands.indexOf(null) + 1} not found on ${s.url} (try find.mjs)`);
        break;
      }
      last = now;
    }
    // A full-page screenshot resizes the viewport and can move the layout, so make the viewport tall enough
    // to hold every crop, measure again in that state, and take a plain screenshot of it.
    // pinned runs the product off the bottom, so keep what follows the crop on the page, to extend it with
    const tall = String(Math.max(900, ...m.bands.map((b) => b.y + b.h + (layout === 'pinned' ? 1400 : 100))));
    ab('set', 'viewport', vw, tall, String(DPR));
    await sleep(s.settle ?? 1500);
    ab('eval', 'window.scrollTo(0, 0); 1');
    m = evalJSON(measure(s.crops));
    if (m.bands.includes(null)) throw new Error(`${s.out}: crop ${m.bands.indexOf(null) + 1} not found on ${s.url}`);
    const full = path.join(tmp, s.out.replace(/\.\w+$/, '') + '-full.png');
    ab('screenshot', full);
    taken.push({ s, m, full, pageH: +tall, clip: s.video ? await record(s, +vw, +tall) : null });
  }

  // 2. One shape for the whole set, from the crops' own proportions (a headline adds about a fifth to the height).
  const shapeOf = ({ s, m }) => { const w = Math.max(...m.bands.map((b) => b.w)), h = m.bands.reduce((a, b) => a + b.h, 0) * (s.title ? 1.25 : 1); return w / h > 1.2 ? 'landscape' : w / h < 0.85 ? 'portrait' : 'square'; };
  const votes = taken.map(shapeOf), tally = (k) => votes.filter((v) => v === k).length;
  // a clear majority picks the shape; a split set is square, the shape that suits both kinds. Landscape only for a lone
  // image: in a row of two to four, X caps each image's width and would crop a 4:3 frame's sides (about 12%).
  // A set of two or more in the poster look is tall (2:3): X shows it whole in a row, 307 px wide and 460 tall, 15% more
  // than a square, with room for the headline above the product.
  if (taken.length > 1) votes.forEach((v, i) => { if (v === 'landscape') votes[i] = 'square'; });
  const lead = ['square', 'landscape', 'portrait'].sort((a, b) => tally(b) - tally(a))[0];
  const shape = SHAPES[canvasPick] ? canvasPick : taken.length > 1 && layout === 'poster' ? 'tall' : tally(lead) * 2 > votes.length ? lead : 'square';
  const [W, H, rowW] = SHAPES[shape];

  // 3. Frame each one, twice when there are several: a first pass measures every headline, so the second can give the
  // whole set the tallest one's height and every panel sits in the same place.
  let headH = 0;
  const frameData = ({ s, m, full, pageH }) => {
    const look = resolveStyle({ ...m.look, accent: s.accent || m.look.accent, crop: m.bands[0].bg }); // a shot's `accent` wins
    // `icon`: the product's logo or character beside the headline (a file in the folder, or a URL); else its app icon
    const icon = s.icon ? (fs.existsSync(path.resolve(dir, s.icon)) ? 'file://' + path.resolve(dir, s.icon) : s.icon) : (s.title ? m.look.icon : '');
    return { look, d: { title: s.title || '', subtitle: s.subtitle || '', icon, chip: s.chip, panel: s.panel, style: look, layout, head: headStyle, W, H, headH, crops: m.bands.map((b) => ({ src: 'file://' + full, pageW: m.pageW, pageH: Math.min(pageH, b.limit), extend: s.extend !== false, x: b.x, w: b.w, y: b.y, h: b.h, radius: b.radius, inner: b.inner, card: b.card, minFont: b.minFont, bg: b.bg })) } };
  };
  const render = async (d, out) => {
    const page = path.join(tmp, 'frame.html');
    fs.writeFileSync(page, frame.replace('/*DATA*/null', JSON.stringify(d)));
    ab('set', 'viewport', String(W), String(H), '1');
    ab('open', 'file://' + page);
    let ready = false;
    for (let i = 0; i < 40 && !(ready = evalJSON('JSON.stringify(document.body.dataset.ready === "1")')); i++) await sleep(250);
    if (!ready) throw new Error(`${out}: frame did not render; nothing written`);
  };
  if (taken.length > 1) for (const t of taken) { await render(frameData(t).d, t.s.out); headH = Math.max(headH, +evalJSON('JSON.stringify(document.body.dataset.head || "0")') || 0); }
  for (const t of taken) {
    const { s, m } = t, { look, d } = frameData(t);
    await render(d, s.out);
    const fit = evalJSON('document.body.dataset.fit || "{}"'); // { fill, text: smallest type in canvas px, subLines }
    // keep the version this replaces, so a reshoot can be undone
    const dest = path.join(outDir, s.out);
    if (fs.existsSync(dest)) { fs.mkdirSync(path.join(outDir, '.prev'), { recursive: true }); fs.copyFileSync(dest, path.join(outDir, '.prev', s.out)); }
    if (t.clip) await compose(t, dest, W, H); else ab('screenshot', dest);

    const texts = m.bands.map((b) => b.text);
    const alone = fit.text ? Math.round(fit.text * 516 / W * 10) / 10 : null, inRow = fit.text ? Math.round(fit.text * rowW / W * 10) / 10 : null;
    console.log(`\n${s.out}  ${s.url || s.video.file}${t.clip ? ` (video, ${Math.round(t.clip.seconds * t.clip.stretch)} s)` : ''}  (${shape} ${W}×${H}, ${layout}, ${look.font}${look.caps ? ' caps' : ''}${look.accent ? ', accent ' + look.accent : ''})`);
    console.log(`  fills ${Math.round((fit.fill || 0) * 100)}% of the frame${fit.text ? ` · smallest text ${alone}px alone, ${inRow}px in a row of 3 or 4` : ''}`);
    if (fit.subLines > 2) console.log(`  ! the subtitle runs ${fit.subLines} lines: cut it to one short line in the post's own words`);
    if (fit.text && (taken.length > 2 ? inRow : alone) < 12) console.log(`  ! text too small to read on X: ${(s.width || 430) > 320 ? 'capture narrower ("width": 320) or ' : ''}crop tighter`);
    if (m.bands.some((b) => b?.clipped)) console.log(`  ! the crop runs off the side at width ${s.width || 430}: capture wider ("width": 1200) so it is whole`);
    if (t.clip?.fps && t.clip.fps < 7) console.log(`  ! the recording caught ${t.clip.fps} frames a second (the recorder takes 10; a heavy page or a big viewport falls behind), so it plays choppy: try a narrower "width", a shorter crop, or a still`);
    if (!t.clip && !fit.text && !fit.fill) console.log(`  ! nothing captured: the crop matched an empty or hidden element (try find.mjs)`);
    const wells = m.bands.filter((b) => b?.well).map((b) => b.well);
    for (const w of wells) console.log(`  ! box in a box: the crop is a well around a card. Crop "${w.sel}"${w.outside ? ` and put "${w.outside}" in "chip"` : ''}`);
    texts.forEach((t, i) => {
      const was = before[s.out]?.texts?.[i];
      console.log(`  now: ${t}`);
      if (was && was !== t) console.log(`  was: ${was}  (${before[s.out].at})`);
    });
    after[s.out] = { at: new Date().toISOString().slice(0, 16).replace('T', ' '), texts, shape, fill: fit.fill, textAlone: alone, textInRow: inRow, subLines: fit.subLines || 0, wells, clipped: m.bands.some((b) => b?.clipped), videoFps: t.clip?.fps ?? undefined };
  }
} finally {
  try { ab('close'); } catch {}
  fs.writeFileSync(readingsFile, JSON.stringify(after, null, 2) + '\n');
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nLook at the images side by side at 516 px next to the product's own page. Update thread.js and facts.md where the numbers moved, then run check.mjs.`);
