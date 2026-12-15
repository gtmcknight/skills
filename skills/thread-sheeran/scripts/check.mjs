#!/usr/bin/env node
// Lint a post or thread folder against X's limits and the playbook, then write thread.txt.
//   node scripts/check.mjs <folder> [--format post|thread]
// thread.js holds the beats; THREAD_META.format says how they go out: "post" (one long post, every beat and every image
// in it, needs X Premium past 280), "tweet" (the same, held to 280) or "thread" (one tweet per beat). Without a format, one
// beat is a tweet and several are a thread. --format overrides it for one check.
// Errors: over the length limit, dashes, missing media, more than 20 media, media X rejects.
// Warnings: numbers not in facts.md, media off the house spec, more than 4 GIFs or videos (needs Post Preview for 𝕏),
// a still whose smallest text shows under 12 px on X (from shoot.mjs's .readings.json), two images side by side, an
// image X would crop in its row.
import fs from 'node:fs';
import path from 'node:path';
import { readThread, xLength, xCarousel, sh, has, imageSize, arg } from './lib.mjs';

const dir = path.resolve(process.argv[2] || '.');
const { tweets: beats, meta } = readThread(dir);
const format = arg('format') || meta.format || (beats.length > 1 ? 'thread' : 'tweet');
const single = format !== 'thread';
// A post or a tweet is every beat in one: the texts joined by a blank line, the media in order.
const tweets = single
  ? [{ text: beats.map((t) => t.text).filter((x) => x?.trim()).join('\n\n'), media: beats.flatMap((t) => [].concat(t.media || [])), alts: [] }]
  : beats;
const LIMIT = format === 'post' ? 25000 : 280; // a tweet and each tweet of a thread: 280; a long post needs X Premium
const PREVIEW = 'https://chromewebstore.google.com/detail/post-preview-for-%F0%9D%95%8F/ikdbklgoggoopcefeldbpljoncbeklek';
const facts = fs.existsSync(path.join(dir, 'facts.md')) ? fs.readFileSync(path.join(dir, 'facts.md'), 'utf8').replace(/,/g, '') : '';
const errors = [];
const warns = [];
const notes = [];
const MB = 1 << 20;
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const COUNT = new RegExp(`\\b([2-9]|${WORDS.slice(2).join('|')})\\s+([a-z][a-z-]+)`, 'gi');
const ffprobe = has('ffprobe');
// shoot.mjs records how big each still's smallest text shows on X, alone (516 px) and in a row of 3 or 4
const readings = fs.existsSync(path.join(dir, '.readings.json')) ? JSON.parse(fs.readFileSync(path.join(dir, '.readings.json'), 'utf8')) : {};

tweets.forEach((t, i) => {
  const at = single ? format : `${i + 1}/`;
  for (const [label, text] of [['', t.text], ...(t.alts || []).map((a, j) => [` alt ${j + 1}`, a])]) {
    const n = xLength(text);
    if (!text.trim()) errors.push(`${at}${label} empty`);
    if (n > LIMIT) errors.push(`${at}${label} ${n} characters (max ${LIMIT})`);
    if (format === 'post' && n > 280) notes.push(`${at} is ${n} characters: a long post, so it needs X Premium. The timeline shows this much before "Show more", so the hook has to land in it:\n    ${shown(text)}`);
    if (/[—–]/.test(text)) errors.push(`${at}${label} has a dash; use a comma, colon or period`);
  }
  for (const num of t.text.match(/\d[\d,.]*\d|\d/g) || []) {
    if (/^[1-9]$/.test(num)) continue;
    if (!facts.includes(num.replace(/,/g, ''))) warns.push(`${at} "${num}" is not in facts.md`);
  }
  // A small count is a claim too ("eight examples", "3 chains"): checked when it counts something, in words or digits.
  for (const [, n, what] of t.text.matchAll(COUNT)) {
    const d = WORDS.indexOf(n.toLowerCase()), digit = d > 0 ? String(d) : n;
    if (!new RegExp(`\\b(${digit}|${WORDS[+digit] || '_'})\\b`, 'i').test(facts)) warns.push(`${at} "${n} ${what}" is not in facts.md`);
  }

  const files = [].concat(t.media || []);
  if (i === 0 && !files.length) warns.push(`${at} the first tweet has no media`);
  if (files.length > 20) errors.push(`${at} ${files.length} media (max 20)`);
  // legibility on X: two images sit side by side at 256 px each, too small for an interface; three or more share a row
  const stills = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  if (files.length === 2 && stills.length) warns.push(`${at} two images show side by side at 256 px each on X, too small to read an interface: use one, or three or more`);
  for (const f of stills) {
    const r = readings[path.basename(f)], size = r && (files.length >= 3 ? r.textInRow : r.textAlone);
    if (size && size < 12) warns.push(`${at} ${f}'s smallest text shows at ${size} px on X: capture narrower ("width": 320 in shots.json) or crop tighter, until shoot.mjs reports 12 or more`);
    if (r?.subLines > 2) warns.push(`${at} ${f}'s subtitle runs ${r.subLines} lines: one short line, in the post's own words`);
    if (r?.videoFps && r.videoFps < 7) warns.push(`${at} ${f} was recorded at ${r.videoFps} frames a second and plays choppy: a narrower "width", a shorter crop, or a still`);
    if (r?.clipped) warns.push(`${at} ${f} is cut off at the side: capture wider ("width": 1200)`);
    for (const w of r?.wells || []) warns.push(`${at} ${f} is a box in a box: crop "${w.sel}"${w.outside ? ` and put "${w.outside}" in "chip"` : ''}`);
  }
  // in a row of two or more X keeps each image's shape only up to a width cap; past it, the sides are cropped
  if (files.length > 1 && stills.length === files.length && stills.every((f) => fs.existsSync(path.join(dir, f)))) {
    const aspects = stills.map((f) => { const { width: w, height: h } = imageSize(path.join(dir, f)); return w / h; });
    const r = xCarousel.sized(aspects, 516);
    stills.forEach((f, k) => { const shown = r.widths[k] / r.height, cut = Math.round((1 - shown / aspects[k]) * 100); if (cut >= 2) warns.push(`${at} X crops ${cut}% off the sides of ${f} in this row: make it square or taller`); });
  }
  const moving = files.filter((f) => /\.(mp4|mov|gif)$/i.test(f)).length;
  if (moving > 4) warns.push(`${at} ${moving} GIFs or videos: X's website takes 4, so post it with Post Preview for 𝕏 (${PREVIEW}), which posts up to 20 in this order`);
  for (const f of files) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) { errors.push(`${at} missing ${f}`); continue; }
    const size = fs.statSync(p).size;
    if (/\.(png|jpe?g|webp)$/i.test(f)) {
      if (size > 5 * MB) errors.push(`${at} ${f} is ${(size / MB).toFixed(1)} MB (images max 5 MB)`);
      const { width: w, height: h } = imageSize(p);
      if (Math.max(w, h) < 1080 || ![1, 4 / 3, 3 / 4, 2 / 3].some((a) => Math.abs(w / h - a) < 0.02)) warns.push(`${at} ${f} is ${w}×${h}; stills are 1440 square, 1080×1620, 1080×1440 or 1440×1080`);
    } else if (/\.(mp4|mov)$/i.test(f) && !ffprobe) {
      warns.push(`${at} ${f} not checked: install ffmpeg (ffprobe) to check codec, size and fps`);
      if (size > 512 * MB) errors.push(`${at} ${f} is over 512 MB`);
    } else if (/\.(mp4|mov)$/i.test(f)) {
      const { codec_name: codec, pix_fmt: pix, width: w, height: h, r_frame_rate: rate } = probe(p);
      const dur = Number(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p]).trim());
      const fps = rate.split('/').reduce((a, b) => a / b);
      if (codec !== 'h264' || pix !== 'yuv420p') errors.push(`${at} ${f} is ${codec}/${pix}; X wants h264/yuv420p (re-encode with -c:v libx264 -pix_fmt yuv420p -movflags +faststart)`);
      if (size > 512 * MB) errors.push(`${at} ${f} is over 512 MB`);
      if (dur > 140) warns.push(`${at} ${f} runs ${Math.round(dur)} s; over 2:20 needs Premium`);
      if (fps > 60) errors.push(`${at} ${f} is ${fps} fps (max 60)`);
      if (Math.max(w, h) < 1080 || ![1, 4 / 3, 3 / 4, 2 / 3].some((a) => Math.abs(w / h - a) < 0.02)) warns.push(`${at} ${f} is ${w}×${h}; videos take the set's shape (1080 square, 1080×1620, 1080×1440 or 1440×1080): give it a "video" shot in shots.json`);
    } else if (/\.gif$/i.test(f)) {
      if (size > 15 * MB) errors.push(`${at} ${f} is over 15 MB (gif max)`);
    } else if (/\.webm$/i.test(f)) {
      errors.push(`${at} ${f}: post MP4, not WebM`);
    }
  }
});

const txt = tweets.map((t, i) => `${single ? format : `${i + 1}/`}  [${[].concat(t.media || []).join(' + ') || 'no media'}]  (${xLength(t.text)} chars on X)\n\n${t.text}`).join('\n\n------\n\n');
fs.writeFileSync(path.join(dir, 'thread.txt'), txt + '\n');

for (const e of errors) console.log(`✗ ${e}`);
for (const w of warns) console.log(`! ${w}`);
for (const n of notes) console.log(`· ${n}`);
console.log(`${single ? `1 ${format} (${beats.length} beat${beats.length === 1 ? '' : 's'})` : `${tweets.length} tweets`} · ${errors.length} errors · ${warns.length} warnings · wrote thread.txt`);
process.exit(errors.length ? 1 : 0);

function probe(p) {
  return JSON.parse(sh('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,pix_fmt,width,height,r_frame_rate', '-of', 'json', p])).streams[0] || {};
}

// What the timeline shows of a long post before "Show more": up to 280 on X's count, cut at a space.
function shown(text) {
  let i = 0;
  while (i < text.length && xLength(text.slice(0, i + 1)) <= 280) i++;
  const cut = text.lastIndexOf(' ', i);
  return text.slice(0, i < text.length && cut > 0 ? cut : i).replace(/\n/g, ' ⏎ ') + (i < text.length ? ' …' : '');
}
