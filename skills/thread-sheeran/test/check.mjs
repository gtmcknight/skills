#!/usr/bin/env node
// Builds thread and post folders whose every fault is known, runs check.mjs on them and checks each error and warning,
// then X's length rule.   node test/check.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '../scripts/check.mjs');
const root = path.join(os.tmpdir(), 'thread-sheeran-check');
fs.rmSync(root, { recursive: true, force: true });
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok ? '' : extra ? `\n      ${extra}` : ''}`); if (!ok) failed++; };

// A real PNG of one colour, so imageSize reads its width and height.
function png(w, h) {
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return (~c) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 3 + 1) * h, 0x80); for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const folder = (name, tweets, facts, files, meta) => {
  const dir = path.join(root, name); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'thread.js'), `${meta ? `window.THREAD_META = ${JSON.stringify(meta)};\n` : ''}window.THREAD = ${JSON.stringify(tweets, null, 1)};\n`);
  fs.writeFileSync(path.join(dir, 'facts.md'), facts);
  for (const [f, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), data);
  return dir;
};
const run = (dir, ...a) => spawnSync(process.execPath, [script, dir, ...a], { encoding: 'utf8' });
const lines = (r, mark) => r.stdout.split('\n').filter((l) => l.startsWith(mark));

// 1. Five tweets, each with a known fault.
const small = png(300, 300);
const long = 'We rebuilt the whole thing — ' + 'and every page is faster than it was. '.repeat(7) + 'https://taylor.fyi/skills';
const bad = folder('bad-thread', [
  { text: long, media: ['1.png'] },
  { text: 'We shipped 3,412 fixes and 42 features in 7 days', media: [] },
  { text: 'see the clip', media: ['clip.webm'] },
  { text: 'the whole album', media: Array(21).fill('sq.png') },
  { text: '', media: [] },
], '42 features\n', { '1.png': small, 'clip.webm': Buffer.alloc(10), 'sq.png': png(1440, 1440) });
const r = run(bad);
const errors = r.stdout.split('\n').filter((l) => l.startsWith('✗')), warns = r.stdout.split('\n').filter((l) => l.startsWith('!'));
check('bad thread exits 1', r.status === 1, r.stdout + r.stderr);
check('5 errors, 3 warnings', errors.length === 5 && warns.length === 3, r.stdout);
check('1/ over 280 characters', errors.some((e) => /^✗ 1\/ \d+ characters \(max 280\)/.test(e)));
check('1/ has a dash', errors.some((e) => /^✗ 1\/ has a dash/.test(e)));
check('3/ webm refused: post MP4', errors.some((e) => /^✗ 3\/ clip\.webm: post MP4, not WebM/.test(e)));
check('4/ 21 media (max 20)', errors.some((e) => /^✗ 4\/ 21 media \(max 20\)/.test(e)));
check('5/ empty', errors.some((e) => /^✗ 5\/ empty/.test(e)));
check('2/ "3,412" is not in facts.md', warns.some((w) => /^! 2\/ "3,412" is not in facts\.md/.test(w)), warns.join('\n'));
check('2/ "42" is in facts.md (no warning)', !warns.some((w) => /"42"/.test(w)));
check('2/ "7 days" is a count, so a claim: not in facts.md', warns.some((w) => /^! 2\/ "7 days" is not in facts\.md/.test(w)), warns.join('\n'));
check('300×300 still flagged against the house sizes, once', warns.filter((w) => /300×300; stills are 1440 square, 1080×1620, 1080×1440 or 1440×1080/.test(w)).length === 1);
check('summary line: 5 tweets · 5 errors · 3 warnings', /5 tweets · 5 errors · 3 warnings · wrote thread\.txt/.test(r.stdout));
const txt = fs.readFileSync(path.join(bad, 'thread.txt'), 'utf8');
check('thread.txt written with media and X length per tweet', /^1\/ {2}\[1\.png\] {2}\(\d+ chars on X\)/.test(txt) && /2\/ {2}\[no media\]/.test(txt));

// 2. A clean thread: no errors, no warnings, exit 0.
const good = folder('good-thread', [
  { text: 'Band of Skills is live: 4 free skills for Claude Code or Codex. taylor.fyi/skills', media: ['1.png'] },
  { text: 'Tailor Swift took the home page from 8.6 s to 3.2 s on a phone.', media: ['2.png'] },
], '4 skills\n8.6 s → 3.2 s\n', { '1.png': png(1440, 1440), '2.png': png(1440, 1440) });
const g = run(good);
check('good thread: exit 0, 0 errors, 0 warnings', g.status === 0 && /2 tweets · 0 errors · 0 warnings/.test(g.stdout), g.stdout + g.stderr);

// 3. The same beats as one long post: no 280 limit, 20 media, more than 4 GIFs or videos sends you to Post Preview.
const gif = Buffer.from('GIF89a');
const beats = [
  { text: 'Band of Skills is live: four free skills for Claude Code or Codex, each one tested. taylor.fyi/skills', media: ['1.png', 'a.gif', 'b.gif'] },
  { text: 'Hairy Styles counts every font size, colour and gap on a page and boxes the ones a hair off. ' + 'It found 19 on our own about page. '.repeat(6), media: ['c.gif', 'd.gif', 'e.gif', 'f.gif'] },
  { text: 'Eight examples ship with it, and three chains are supported.', media: ['2.png'] },
];
const post = folder('long-post', beats, '4 skills (four)\n19 strays\n8 examples\n', { '1.png': png(1440, 1440), '2.png': png(1440, 1440), ...Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [`${k}.gif`, gif])) }, { format: 'post' });
const p = run(post);
check('post: one post from 3 beats, 0 errors, exit 0', p.status === 0 && /1 post \(3 beats\) · 0 errors/.test(p.stdout), p.stdout + p.stderr);
check('post: no 280 limit, a note says it needs Premium and shows the part before "Show more"', !lines(p, '✗').length && lines(p, '·').some((l) => /needs X Premium/.test(l)) && p.stdout.includes('Band of Skills is live'), p.stdout);
check('post: photos and GIFs share it (no mixing error)', !/can't share/.test(p.stdout));
check('post: 6 GIFs in one post point to Post Preview for 𝕏', lines(p, '!').some((l) => /^! post 6 GIFs or videos: X's website takes 4, so post it with Post Preview for 𝕏/.test(l)), p.stdout);
check('post: "Eight examples" matches 8 in facts.md; "three chains" is not in facts.md', !/Eight examples/.test(p.stdout) && lines(p, '!').some((l) => /"three chains" is not in facts\.md/.test(l)), p.stdout);
check('post: thread.txt holds one post with all 8 media in order', /^post {2}\[1\.png \+ a\.gif/.test(fs.readFileSync(path.join(post, 'thread.txt'), 'utf8')) && /f\.gif \+ 2\.png\]/.test(fs.readFileSync(path.join(post, 'thread.txt'), 'utf8')) && (fs.readFileSync(path.join(post, 'thread.txt'), 'utf8').match(/ \+ /g) || []).length === 7);
const asThread = run(post, '--format', 'thread');
check('--format thread: the same folder as 3 tweets, tweet 2 over 280', /3 tweets/.test(asThread.stdout) && lines(asThread, '✗').some((l) => /^✗ 2\/ \d+ characters \(max 280\)/.test(l)), asThread.stdout);

// 4. One tweet stays at 280: format "tweet", and a single beat with no format (how every folder worked before posts).
const over = 'Dark mode is out for every Ledgerly user, three weeks after the beta, and 1,204 of you turned it on in the first hour. ' + 'It follows your phone on mobile too. '.repeat(5);
const tw = folder('one-tweet', [{ text: over, media: ['1.png'] }], '1204\n', { '1.png': png(1440, 1440) }, { format: 'tweet' });
const t1 = run(tw);
check('tweet: over 280 is an error, not a Premium note', t1.status === 1 && lines(t1, '✗').some((l) => /^✗ tweet \d+ characters \(max 280\)/.test(l)) && !/needs X Premium/.test(t1.stdout), t1.stdout);
const bare = folder('one-beat-no-format', [{ text: over, media: ['1.png'] }], '1204\n', { '1.png': png(1440, 1440) });
const t2 = run(bare);
check('one beat with no format is a tweet: 280 holds', t2.status === 1 && /1 tweet \(1 beat\)/.test(t2.stdout), t2.stdout);

// 5. Legibility on X, from shoot.mjs's readings: a still whose text shows under 12 px is flagged at the size it will
// actually show (in a row of three or more, or alone), and two images side by side are flagged whatever they hold.
const sq = png(1440, 1440);
const row = folder('legible-row', [{ text: 'three stills', media: ['a.png', 'b.png', 'c.png'] }, { text: 'one still', media: ['d.png'] }, { text: 'two stills', media: ['e.png', 'f.png'] }], '', { 'a.png': sq, 'b.png': sq, 'c.png': sq, 'd.png': sq, 'e.png': sq, 'f.png': sq }, { format: 'thread' });
fs.writeFileSync(path.join(row, '.readings.json'), JSON.stringify({ 'a.png': { textAlone: 14, textInRow: 9.6 }, 'b.png': { textAlone: 18, textInRow: 12.4 }, 'c.png': { textAlone: 17, textInRow: 12 }, 'd.png': { textAlone: 11.5, textInRow: 8 } }));
const lr = run(row), lw = lines(lr, '!');
check('a still at 9.6 px in a row of three is flagged; 12 and up are not', lw.some((l) => /^! 1\/ a\.png's smallest text shows at 9\.6 px on X/.test(l)) && !lw.some((l) => /[bc]\.png's smallest/.test(l)), lr.stdout);
check('a lone still is judged at 516 px: 11.5 flagged', lw.some((l) => /^! 2\/ d\.png's smallest text shows at 11\.5 px/.test(l)), lr.stdout);
check('two images in one tweet are flagged as too small side by side', lw.some((l) => /^! 3\/ two images show side by side at 256 px/.test(l)), lr.stdout);

// 5b. The framing flags shoot.mjs leaves in its readings: a box in a box (with the selector and the chip text), a crop cut
// off at the side, and a subtitle running past two lines.
const fr = folder('framing', [{ text: 'three stills', media: ['g.png', 'h.png', 'i.png'] }], '', { 'g.png': sq, 'h.png': sq, 'i.png': sq }, { format: 'thread' });
fs.writeFileSync(path.join(fr, '.readings.json'), JSON.stringify({ 'g.png': { textInRow: 13, wells: [{ sel: '.c-hairy .art > :nth-child(1)', outside: 'Font sizes 9 → 6' }] }, 'h.png': { textInRow: 13, clipped: true }, 'i.png': { textInRow: 13, subLines: 4, videoFps: 3 } }));
const fo = run(fr), fw = lines(fo, '!');
check('a box in a box names the card to crop and the words for the chip', fw.some((l) => /g\.png is a box in a box: crop "\.c-hairy \.art > :nth-child\(1\)" and put "Font sizes 9 → 6" in "chip"/.test(l)), fo.stdout);
check('a crop cut off at the side says to capture wider', fw.some((l) => /h\.png is cut off at the side/.test(l)), fo.stdout);
check('a four-line subtitle is flagged', fw.some((l) => /i\.png's subtitle runs 4 lines/.test(l)), fo.stdout);
check('a video the recorder caught at 3 frames a second is flagged as choppy', fw.some((l) => /i\.png was recorded at 3 frames a second/.test(l)), fo.stdout);

// 6. X crops a landscape image's sides in a row of four; squares show whole.
const wide = png(1440, 1080), sq4 = png(1440, 1440);
const crop = folder('row-crop', [{ text: 'four wide', media: ['w1.png', 'w2.png', 'w3.png', 'w4.png'] }, { text: 'four square', media: ['s1.png', 's2.png', 's3.png', 's4.png'] }], '', { 'w1.png': wide, 'w2.png': wide, 'w3.png': wide, 'w4.png': wide, 's1.png': sq4, 's2.png': sq4, 's3.png': sq4, 's4.png': sq4 }, { format: 'thread' });
const cr = run(crop), cw = lines(cr, '!');
check('four 4:3 images in a row: X crops about 12% off each one\'s sides', cw.filter((l) => /^! 1\/ X crops 1[12]% off the sides of w\d\.png/.test(l)).length === 4, cr.stdout);
check('four squares in a row: nothing cropped', !cw.some((l) => /^! 2\/ X crops/.test(l)), cr.stdout);

// 7. X's length rule: links count 23, Latin 1, everything else 2.
await import(path.join(here, '../template/xlength.js'));
const x = globalThis.xLength;
check('a full link counts 23', x('https://taylor.fyi/skills') === 23);
check('a bare domain with a path counts 23', x('taylor.fyi/skills') === 23);
check('plain Latin counts per character', x('hello world') === 11);
check('accented Latin counts 1', x('héllo') === 5);
check('CJK counts 2', x('日本') === 4);
check('an emoji counts 2', x('😀') === 2);
check('a tweet of 280 Latin characters is exactly 280', x('a'.repeat(280)) === 280);

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
