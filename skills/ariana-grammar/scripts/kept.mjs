// node kept.mjs <before> <after> [--json]      or      node kept.mjs <after> [--name label] [--dir .copy]
// Did the rewrite keep the facts? Compares the checkable things in two copies: numbers (prices, versions, percentages,
// counts), links and domains, and names (capitalised words that don't start a sentence). Lists what the after invented
// (not in the before) and what it dropped (in the before, gone from the after). Exit 1 if anything was invented.
// Reads .md, .txt or .html (visible words only), or a URL.
import fs from 'node:fs';
import path from 'node:path';

const flags = {}, rest = [];
for (let a = process.argv.slice(2), i = 0; i < a.length; i++) {
  if (a[i].startsWith('--')) { const [k, v] = a[i].slice(2).split('='); flags[k] = v ?? (['name', 'dir'].includes(k) && a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true); } else rest.push(a[i]);
}
// One file: compare it with the before that grammar.mjs saved for it (same name or --name, same --dir).
if (rest.length === 1) {
  const dir = flags.dir || '.copy', saved = fs.existsSync(path.join(dir, 'before.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'before.json'), 'utf8')) : {};
  const name = flags.name ? String(flags.name) : rest[0];
  const b = saved[name] && saved[name].text && path.join(dir, saved[name].text);
  if (!b || !fs.existsSync(b)) { console.error(`no saved before for ${name}: run grammar.mjs on the original first, or give both files`); process.exit(1); }
  rest.unshift(b);
}
if (rest.length !== 2) { console.error('usage: node kept.mjs before.md after.md [--json]   or   node kept.mjs after.md (against the before grammar.mjs saved)'); process.exit(1); }

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&#8217;/g, '’').replace(/&mdash;|&#8212;/g, '—').replace(/&ndash;|&#8211;/g, '–').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const visible = (html) => decode(html.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\/(p|div|li|h[1-6]|section|article|header|footer|br|tr|td|th)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '));
async function read(src) {
  if (/^https?:\/\//.test(src)) { const r = await fetch(src, { headers: { 'user-agent': 'ariana-grammar' } }); const t = await r.text(); return /html/.test(r.headers.get('content-type') || '') ? visible(t) : t; }
  const t = fs.readFileSync(src, 'utf8');
  return /\.html?$/i.test(src) ? visible(t) : t.replace(/^#+\s*/gm, '').replace(/[*_`>]/g, '');
}

// Words that start with a capital for reasons other than being a name.
const COMMON = new Set(['I', 'A', 'An', 'The', 'And', 'Or', 'But', 'If', 'So', 'We', 'You', 'It', 'In', 'On', 'At', 'To', 'For', 'Of', 'By', 'With', 'From', 'As', 'Is', 'Are', 'Was', 'Be', 'This', 'That', 'These', 'Those', 'Your', 'Our', 'My', 'Their', 'His', 'Her', 'Its', 'Not', 'No', 'Yes', 'Then', 'Now', 'Here', 'There', 'When', 'Where', 'What', 'Who', 'How', 'Why', 'Which', 'Every', 'Each', 'All', 'Any', 'Some', 'One', 'Two', 'Three', 'Before', 'After', 'Get', 'Go', 'See', 'Try', 'Use', 'Make', 'Run', 'Read', 'Open', 'Start', 'Home', 'About', 'Pricing', 'Docs', 'Blog', 'Contact', 'Login', 'Sign', 'Learn', 'More', 'New', 'Free', 'Pro', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
function facts(text) {
  const out = { numbers: new Set(), links: new Set(), names: new Set() };
  for (const m of text.matchAll(/https?:\/\/[^\s)>"']+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|fun|fyi|io|xyz|ai|dev|app|org|net|co|so|gg|me|sh|tv|to)\b(?:\/[^\s)>"']*)?/gi)) out.links.add(m[0].replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase());
  const noLinks = text.replace(/https?:\/\/[^\s)>"']+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|fun|fyi|io|xyz|ai|dev|app|org|net|co|so|gg|me|sh|tv|to)\b(?:\/[^\s)>"']*)?/gi, ' ');
  for (const m of noLinks.matchAll(/[$€£]?\d[\d,]*(?:\.\d+)?%?(?:\s?(?:k|m|bn|ms|s|kb|mb|gb|px|x))?\b/gi)) out.numbers.add(m[0].replace(/,/g, '').replace(/\s+/g, '').toLowerCase());
  // names: a capitalised word that isn't the first word of a sentence or line, or any word with a capital inside (iPhone, GitHub)
  const sentences = noLinks.split(/\n+|(?<=[.!?])\s+/);
  for (const s of sentences) {
    const words = s.trim().split(/\s+/).map((w) => w.replace(/^[("'“‘]+|[)"'”’:;,.!?]+$/g, '')).filter(Boolean);
    words.forEach((w, i) => {
      if (/^\d/.test(w)) return;
      if (/^[A-Z][a-z’']+$/.test(w) && (i === 0 || COMMON.has(w))) return;
      if (/^[A-Z]/.test(w) || /[a-z][A-Z]/.test(w)) out.names.add(w);
    });
  }
  return out;
}
const [before, after] = await Promise.all(rest.map(read));
const b = facts(before), a = facts(after);
// A name counts as kept if the word is anywhere in the other copy (a name can open a sentence there).
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const inText = (w, text) => new RegExp(`(^|[^A-Za-z])${esc(w)}(?![A-Za-z])`).test(text);
const diff = (kind) => ({
  invented: [...a[kind]].filter((x) => !b[kind].has(x) && !(kind === 'names' && inText(x, before))),
  dropped: [...b[kind]].filter((x) => !a[kind].has(x) && !(kind === 'names' && inText(x, after))),
  kept: [...b[kind]].filter((x) => a[kind].has(x) || (kind === 'names' && inText(x, after))).length, total: b[kind].size });
const r = { numbers: diff('numbers'), links: diff('links'), names: diff('names') };
const invented = Object.values(r).flatMap((x) => x.invented), dropped = Object.values(r).flatMap((x) => x.dropped);
const kept = Object.values(r).reduce((s, x) => s + x.kept, 0), total = Object.values(r).reduce((s, x) => s + x.total, 0);
if (flags.json) console.log(JSON.stringify({ kept, total, invented, dropped, ...r }, null, 1));
else {
  console.log(`Facts kept: ${kept} of ${total} (numbers, links, names)`);
  console.log(invented.length ? `Invented (in the after, not the before): ${invented.join(', ')}` : 'Invented: nothing');
  console.log(dropped.length ? `Dropped (in the before, gone now): ${dropped.join(', ')}` : 'Dropped: nothing');
}
process.exit(invented.length ? 1 : 0);
