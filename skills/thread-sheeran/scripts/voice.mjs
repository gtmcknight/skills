#!/usr/bin/env node
// Pull a handle's tweets for free and write the raw material for a voice profile.
//   node scripts/voice.mjs <handle> [tweet urls...] [--ids ids.txt] [--archive tweets.js] [--fresh]
// Quickest start: the handle plus 3 to 5 of your tweet URLs (threads expand to every tweet in them).
// IDs come from: tweet URLs or IDs after the handle, --ids (a file, e.g. from scripts/collect-ids.js in logged-in Chrome),
// --archive (X data export), or X's syndication feed (~20 recent, rate limited). fxtwitter hydrates each one,
// expanding self-threads. Writes ~/.thread-kit/voices/<handle>/{tweets.json, avatar.jpg, stats.md}; Claude writes voice.md.
import fs from 'node:fs';
import path from 'node:path';
import { VOICES, arg, positional } from './lib.mjs';

const [rawHandle, ...urls] = positional(['fresh']);
const handle = rawHandle?.replace(/^@/, '').replace(/^https?:\/\/(x|twitter)\.com\//, '').split('/')[0];
if (!handle) { console.error('usage: voice.mjs <handle> [tweet urls...] [--ids file] [--archive tweets.js] [--fresh]'); process.exit(1); }
const dir = path.join(VOICES, handle.toLowerCase());
fs.mkdirSync(dir, { recursive: true });
const cachePath = path.join(dir, 'tweets.json');
const cache = fs.existsSync(cachePath) && !process.argv.includes('--fresh') ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : { tweets: [] };
const byId = new Map(cache.tweets.map((t) => [t.id, t]));
const UA = { 'User-Agent': 'thread-kit' };

const profile = (await fx(`https://api.fxtwitter.com/${handle}`))?.user;
if (!profile) { console.error(`fxtwitter has no profile for @${handle} (check the handle, or try again in a minute)`); process.exit(1); }

let ids = [];
if (arg('ids') || urls.length) {
  const raw = [arg('ids') && (fs.existsSync(arg('ids')) ? fs.readFileSync(arg('ids'), 'utf8') : arg('ids')), ...urls].filter(Boolean).join('\n');
  ids = [...raw.matchAll(/(?:status\/)?(\d{15,})/g)].map((m) => m[1]);
} else if (arg('archive')) {
  const rows = JSON.parse(fs.readFileSync(arg('archive'), 'utf8').replace(/^[^=]*=\s*/, ''));
  for (const { tweet: t } of rows) {
    byId.set(t.id_str, {
      id: t.id_str, date: new Date(t.created_at).toISOString(), text: t.full_text,
      likes: +t.favorite_count, rts: +t.retweet_count, replies: 0, quotes: 0, bookmarks: 0, views: 0,
      conv: t.in_reply_to_screen_name?.toLowerCase() === handle.toLowerCase() ? t.in_reply_to_status_id_str : t.id_str,
      media: (t.extended_entities?.media || []).map((m) => m.type),
    });
  }
} else {
  ids = await syndication();
  if (!ids.length && !byId.size) {
    console.error(`no free timeline for @${handle} right now. Pass 3 to 5 tweet URLs: voice.mjs ${handle} https://x.com/${handle}/status/… (or collect IDs in logged-in Chrome with scripts/collect-ids.js and pass --ids ids.txt)`);
    process.exit(2);
  }
}

// Hydrate new IDs through fxtwitter; /2/thread expands a self-thread from any tweet in it.
const todo = ids.filter((id) => !byId.has(id));
for (let i = 0; i < todo.length; i += 4) {
  await Promise.all(todo.slice(i, i + 4).map(async (id) => {
    if (byId.has(id)) return;
    const j = await fx(`https://api.fxtwitter.com/2/thread/${id}`);
    const chain = j?.thread?.length ? j.thread : j?.status ? [j.status] : [];
    const head = chain[0]?.id;
    for (const s of chain) if (s.author?.screen_name?.toLowerCase() === handle.toLowerCase()) byId.set(s.id, norm(s, head));
  }));
  process.stderr.write(`\r${Math.min(i + 4, todo.length)}/${todo.length}`);
}
if (todo.length) process.stderr.write('\n');

const tweets = [...byId.values()].sort((a, b) => b.date.localeCompare(a.date));
fs.writeFileSync(cachePath, JSON.stringify({ handle, pulled: new Date().toISOString(), profile: { name: profile.name, bio: profile.description, followers: profile.followers }, tweets }, null, 1));
if (!fs.existsSync(path.join(dir, 'avatar.jpg')) && profile.avatar_url) {
  const r = await fetch(profile.avatar_url.replace('_normal.', '_400x400.'));
  if (r.ok) fs.writeFileSync(path.join(dir, 'avatar.jpg'), Buffer.from(await r.arrayBuffer()));
}
fs.writeFileSync(path.join(dir, 'stats.md'), stats(tweets));
console.log(`${tweets.length} tweets → ${path.join(dir, 'stats.md')}`);

async function fx(url) {
  for (let tries = 0; tries < 3; tries++) {
    const r = await fetch(url, { headers: UA }).catch(() => null);
    if (r?.ok) return r.json();
    if (r?.status === 404) return null;
    await new Promise((ok) => setTimeout(ok, 1500 * (tries + 1)));
  }
  return null;
}

function norm(s, head) {
  return {
    id: s.id, date: new Date(s.created_at).toISOString(), text: s.text,
    likes: s.likes, rts: s.reposts, replies: s.replies, quotes: s.quotes || 0, bookmarks: s.bookmarks || 0, views: s.views || 0,
    conv: s.replying_to ? head || s.id : s.id,
    media: (s.media?.all || []).map((m) => m.type),
  };
}

async function syndication() {
  const r = await fetch(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${handle}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }).catch(() => null);
  const html = r?.ok ? await r.text() : '';
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s);
  if (!m) { console.error(`syndication: ${r ? r.status : 'unreachable'}`); return []; }
  const entries = JSON.parse(m[1]).props?.pageProps?.timeline?.entries || [];
  return entries.map((e) => e.content?.tweet?.id_str).filter(Boolean);
}

function stats(all) {
  const own = all.filter((t) => !/^RT @/.test(t.text));
  const heads = own.filter((t) => t.conv === t.id);
  const pct = (f, list = own) => `${Math.round((100 * list.filter(f).length) / Math.max(1, list.length))}%`;
  const clean = (s) => s.replace(/https?:\/\/(?:www\.)?([^/\s]+)\S*/g, '$1').trim();
  const lens = own.map((t) => clean(t.text).length).sort((a, b) => a - b);
  const openers = {};
  for (const t of heads) {
    const k = clean(t.text).toLowerCase().split(/\s+/).slice(0, 2).join(' ');
    if (k) openers[k] = (openers[k] || 0) + 1;
  }
  const score = (t) => t.likes + 2 * t.rts + 2 * t.bookmarks + 3 * t.quotes;
  const threads = Object.values(Object.groupBy(own, (t) => t.conv))
    .filter((g) => g.length > 1 && g.some((t) => t.id === t.conv))
    .map((g) => g.sort((a, b) => a.date.localeCompare(b.date)))
    .sort((a, b) => score(b[0]) - score(a[0]));
  const block = (t) => `> ${clean(t.text).replace(/\n/g, '\n> ')}\n\n${t.date.slice(0, 10)} · ${t.likes} likes · ${t.rts} rts · ${t.bookmarks} saves · ${t.views} views${t.media.length ? ` · ${t.media.join('+')}` : ''} · x.com/${handle}/status/${t.id}\n`;

  return `# @${handle}: raw voice data

${own.length} own posts (${all.length - own.length} retweets dropped), ${all.at(-1)?.date.slice(0, 10)} to ${all[0]?.date.slice(0, 10)}.

## Mechanics
- starts lowercase: ${pct((t) => /^[a-z$@]/.test(clean(t.text)))}
- median length: ${lens[lens.length >> 1]} chars (longest ${lens.at(-1)})
- blank-line paragraphs: ${pct((t) => /\n\s*\n/.test(t.text))}
- emoji: ${pct((t) => /\p{Extended_Pictographic}/u.test(t.text))} · em/en dash: ${pct((t) => /[—–]/.test(t.text))} · hashtag: ${pct((t) => /(^|\s)#\w/.test(t.text))} · question: ${pct((t) => /\?/.test(t.text))} · $ticker: ${pct((t) => /\$[a-z]{2,}/i.test(t.text))}
- link: ${pct((t) => /https?:\/\//.test(t.text))} · media: ${pct((t) => t.media.length)} (video ${pct((t) => t.media.includes('video'))})
- ends with . or !: ${pct((t) => /[.!]$/.test(clean(t.text)))}

## Common openers (thread heads)
${Object.entries(openers).sort((a, b) => b[1] - a[1]).filter(([, n]) => n > 1).slice(0, 12).map(([k, n]) => `- "${k}" ×${n}`).join('\n') || '- none repeat'}

## Best performing (likes + 2·rts + 2·saves + 3·quotes)
${[...heads].sort((a, b) => score(b) - score(a)).slice(0, 12).map(block).join('\n')}
## Their own threads (${threads.length}, best first)
${threads.slice(0, 6).map((g) => g.map((t, i) => `**${i + 1}/** ${block(t)}`).join('\n')).join('\n---\n\n')}
## Most recent
${heads.slice(0, 25).map(block).join('\n')}`;
}
