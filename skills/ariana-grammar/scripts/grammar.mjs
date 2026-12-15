// node grammar.mjs <file or url> [more ...] [--name label] [--list] [--fresh] [--dir .copy]
// Reads the words on a page or in a file and counts what makes copy read like AI or a brochure: stock words, dashes,
// "not just X, but Y", filler phrases; plus words, words per sentence and long sentences. Ends with one table in plain
// words. The first run of each name is saved as the before (.copy/before.json, plus the words themselves for kept.mjs);
// every later run prints before and after
// with the change. --list prints each tell with the sentence it sits in, so you can fix it. --fresh starts a new before.
// An HTML page or file is read for its visible words (scripts, styles and tags dropped).
import fs from 'node:fs';
import path from 'node:path';

const flags = {}, rest = [];
for (let a = process.argv.slice(2), i = 0; i < a.length; i++) {
  if (a[i].startsWith('--')) { const [k, v] = a[i].slice(2).split('='); flags[k] = v ?? (a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true); } else rest.push(a[i]);
}
if (!rest.length) { console.error('usage: node grammar.mjs page.html | copy.md | https://site.com [--name label] [--list]'); process.exit(1); }

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&#8217;/g, '’').replace(/&mdash;|&#8212;/g, '—').replace(/&ndash;|&#8211;/g, '–').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const visible = (html) => decode(html.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\/(p|div|li|h[1-6]|section|article|header|footer|br|tr|td|th|span|a|button|label)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '));
async function read(src) {
  if (/^https?:\/\//.test(src)) { const r = await fetch(src, { headers: { 'user-agent': 'ariana-grammar' } }); const t = await r.text(); return /html/.test(r.headers.get('content-type') || '') ? visible(t) : t; }
  const t = fs.readFileSync(src, 'utf8');
  return /\.html?$/i.test(src) ? visible(t) : t.replace(/^#+\s*/gm, '').replace(/[*_`>]/g, '');
}

// What gives copy away. Words and phrases people only write when a model or a brochure wrote it first.
const WORDS = ['delve', 'leverage', 'seamless', 'seamlessly', 'unlock', 'unlocks', 'elevate', 'empower', 'empowers', 'robust', 'cutting-edge', 'game-changer', 'game changer', 'game-changing', 'revolutionize', 'revolutionary', 'tapestry', 'testament', 'realm', 'landscape', 'navigate', 'harness', 'synergy', 'streamline', 'innovative', 'transformative', 'holistic', 'paradigm', 'foster', 'crucial', 'pivotal', 'vibrant', 'bustling', 'intricate', 'meticulous', 'comprehensive', 'effortless', 'effortlessly', 'supercharge', 'reimagine', 'reimagined', 'curated', 'bespoke', 'embark', 'boasts', 'nestled', 'ever-evolving', 'fast-paced', 'next-level', 'world-class', 'best-in-class', 'state-of-the-art', 'unparalleled', 'unleash', 'elevated', 'journey', 'endeavor', 'utilize', 'myriad', 'plethora'];
const PHRASES = [
  [/\bnot (?:just|only|merely) [^.!?\n]{1,60}?,? but\b/gi, '"not just X, but Y"'],
  [/\bit[’']?s not [^.!?\n]{1,50}[,;] it[’']?s\b/gi, '"it\'s not X, it\'s Y"'],
  [/\bmore than (?:just )?an? [a-z]+/gi, '"more than a ..."'],
  [/\bwhether you[’']?re\b/gi, '"whether you\'re"'],
  [/\bin today[’']?s\b/gi, '"in today\'s"'],
  [/\blook no further\b/gi, '"look no further"'],
  [/\bto the next level\b/gi, '"to the next level"'],
  [/\b(?:it[’']?s )?worth noting\b/gi, '"worth noting"'],
  [/\bin conclusion\b/gi, '"in conclusion"'],
  [/\b(?:excited|thrilled|proud) to (?:announce|share|introduce)\b/gi, '"excited to announce"'],
  [/\bdive (?:in|into)\b|\bdeep dive\b/gi, '"dive into"'],
  [/\bat the end of the day\b/gi, '"at the end of the day"'],
  [/\bfeel less like [^.!?\n]{1,40} and more like\b/gi, '"less like X and more like Y"'],
  [/[—–]/g, 'a dash'],
];
const wordRe = new RegExp(`\\b(?:${WORDS.map((w) => w.replace(/[-]/g, '[- ]')).join('|')})\\b`, 'gi');

function measure(text) {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter((l) => /[a-z]/i.test(l));
  const sentences = lines.flatMap((l) => l.split(/(?<=[.!?])\s+(?=[A-Z0-9“"‘'])/)).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
  const words = (text.match(/[A-Za-z0-9][A-Za-z0-9’'$%.-]*/g) || []).length;
  const tells = [];
  for (const s of sentences) {
    for (const m of s.matchAll(wordRe)) tells.push([`"${m[0].toLowerCase()}"`, s]);
    for (const [re, name] of PHRASES) for (const _ of s.matchAll(re)) tells.push([name, s]);
  }
  const lens = sentences.map((s) => s.split(/\s+/).length);
  return { tells: tells.length, words, perSentence: lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0, long: lens.filter((n) => n > 25).length, list: tells };
}

const rows = [];
for (const src of rest) {
  const name = flags.name && rest.length === 1 ? String(flags.name) : src;
  const text = await read(src);
  const m = measure(text);
  rows.push({ name, ...m, text });
  if (flags.list) {
    console.log(`\n${name}: ${m.tells ? `${m.tells} ${m.tells === 1 ? 'tell' : 'tells'}` : 'no tells'}`);
    for (const [what, s] of m.list) console.log(`  ${what.padEnd(24)} ${s.length > 110 ? s.slice(0, 107) + '...' : s}`);
  }
}

// The before: the first run of each name, kept in .copy/before.json; later runs compare with it.
const dir = flags.dir || '.copy', file = path.join(dir, 'before.json');
const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
const before = {};
const slug = (n) => n.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
fs.mkdirSync(dir, { recursive: true });
for (const r of rows) {
  if (!flags.fresh && saved[r.name]) { before[r.name] = saved[r.name]; continue; }
  saved[r.name] = { at: new Date().toISOString(), tells: r.tells, words: r.words, perSentence: r.perSentence, long: r.long, text: `${slug(r.name)}.before.txt` };
  fs.writeFileSync(path.join(dir, saved[r.name].text), r.text); // the words as they were, for kept.mjs
}
fs.writeFileSync(file, JSON.stringify(saved, null, 1));

// The table: plain words, before and after in their own columns, a row only when it changed or still needs work.
const pct = (w, v) => Math.round(Math.abs(v - w) / Math.max(Math.abs(w), 1e-9) * 100);
const MEASURES = [
  ['Sounds like AI', (r) => r.tells, (v) => (v ? `${v} ${v === 1 ? 'tell' : 'tells'}` : 'none'), (w, v) => (v === 0 ? 'fixed' : v < w ? `${w - v} fewer` : `${v - w} more`), (v) => v === 0, true],
  ['Words', (r) => r.words, (v) => String(v), (w, v) => (v < w ? `${pct(w, v)}% shorter` : `${pct(w, v)}% longer`), () => true],
  ['Words per sentence', (r) => r.perSentence, (v) => String(Math.round(v)), (w, v) => (v < w ? `${pct(w, v)}% shorter` : `${pct(w, v)}% longer`), (v) => v <= 20],
  ['Long sentences', (r) => r.long, (v) => (v ? String(v) : 'none'), (w, v) => (v === 0 ? 'fixed' : v < w ? `${w - v} fewer` : `${v - w} more`), (v) => v === 0],
];
const anyBefore = Object.keys(before).length > 0;
let grid;
if (anyBefore) {
  grid = [['Copy', 'Measure', 'Before', 'After', 'Change']];
  for (const r of rows) {
    const b = before[r.name]; let first = true;
    for (const [label, get, fmt, change, fine, always] of MEASURES) {
      const v = get(r), w = b ? get(b) : null;
      const moved = w != null && fmt(w) !== fmt(v);
      if (!always && !moved && fine(v)) continue;
      grid.push([first ? r.name : '', label, w == null ? '' : fmt(w), fmt(v), moved ? change(w, v) : '']);
      first = false;
    }
  }
} else grid = [['Copy', ...MEASURES.map((m) => m[0])], ...rows.map((r) => [r.name, ...MEASURES.map(([, get, fmt]) => fmt(get(r)))])];
const width = grid[0].map((_, i) => Math.max(3, ...grid.map((row) => row[i].length)));
const right = grid[0].map((_, i) => (anyBefore ? i >= 2 : i >= 1));
const line = (row) => `| ${row.map((c, i) => (right[i] ? c.padStart(width[i]) : c.padEnd(width[i]))).join(' | ')} |`;
console.log(`\n${anyBefore ? 'Before and after' : 'Now'}\n\n${[line(grid[0]), `| ${width.map((w, i) => (right[i] ? '-'.repeat(w - 1) + ':' : '-'.repeat(w))).join(' | ')} |`, ...grid.slice(1).map(line)].join('\n')}`);
console.log('\nSounds like AI: stock words, dashes and stock phrases people rarely write unless a model or a brochure wrote it first. Long sentences: over 25 words.');
if (!anyBefore) console.log(`\nSaved as the before (${file}). Edit the copy, run it again for before and after; --fresh starts over.`);
const total = rows.reduce((s, r) => s + r.tells, 0);
console.log(total ? `\n${total} ${total === 1 ? 'tell' : 'tells'} left.${flags.list ? '' : ' --list shows each one in its sentence.'}` : '\nNo tells left.');
