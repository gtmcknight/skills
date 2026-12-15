#!/usr/bin/env node
// Make (or refresh) a thread folder and open its live preview.
//   node scripts/new.mjs <slug> --handle <handle> [--title "IMD backs"] [--format post|tweet|thread] [--no-open]
// The folder goes in THREADS_DIR, else ~/Desktop, else ~/threads. Never overwrites thread.js, facts.md or shots.json;
// re-running just refreshes the page files.
import fs from 'node:fs';
import path from 'node:path';
import { KIT, VOICES, THREADS, arg, openFile } from './lib.mjs';

const slug = process.argv[2];
const handle = arg('handle')?.replace(/^@/, '');
if (!slug || slug.startsWith('--') || !handle) { console.error('usage: new.mjs <slug> --handle <handle> [--title "..."] [--format post|tweet|thread] [--no-open]'); process.exit(1); }
const dir = path.join(THREADS, slug.endsWith('-thread') ? slug : `${slug}-thread`);
fs.mkdirSync(dir, { recursive: true });

for (const f of ['index.html', 'xlength.js', 'carousel.js']) fs.copyFileSync(path.join(KIT, 'template', f), path.join(dir, f));

const voiceDir = path.join(VOICES, handle.toLowerCase());
const avatar = path.join(dir, '.avatar.jpg');
const cached = path.join(voiceDir, 'avatar.jpg');
const tweetsJson = path.join(voiceDir, 'tweets.json');
let name = fs.existsSync(tweetsJson) ? JSON.parse(fs.readFileSync(tweetsJson, 'utf8')).profile?.name || handle : handle;
if (fs.existsSync(cached)) fs.copyFileSync(cached, avatar);
const user = await fetch(`https://api.fxtwitter.com/${handle}`, { headers: { 'User-Agent': 'thread-kit' } }).then((r) => r.json()).then((j) => j.user).catch(() => null);
if (user) {
  name = user.name || name;
  if (!fs.existsSync(avatar) && user.avatar_url) {
    const r = await fetch(user.avatar_url.replace('_normal.', '_400x400.'));
    if (r.ok) fs.writeFileSync(avatar, Buffer.from(await r.arrayBuffer()));
  }
}

const threadJs = path.join(dir, 'thread.js');
if (!fs.existsSync(threadJs)) {
  const meta = { title: arg('title', slug), name, handle, format: arg('format', 'post') };
  fs.writeFileSync(threadJs, `window.THREAD_META = ${JSON.stringify(meta)};
// One entry per beat. format "thread": each beat is a tweet. format "post": the beats go out as one long post, texts
// joined by a blank line, every image in order. format "tweet": the same, held to 280. media: a file in this folder or a list (up to 20 per post: photos, GIFs,
// videos). alts: other versions, only when asked for.
window.THREAD = [
  { media: "1-hero.png", text: "" },
];
`);
}
const facts = path.join(dir, 'facts.md');
if (!fs.existsSync(facts)) fs.writeFileSync(facts, `# Facts\n\nEvery number and claim in the thread, with where it was checked.\n\n| Claim | Value | Source |\n|---|---|---|\n`);

// Stills: the frame style is the handle's saved one (voices/<handle>/style.json), else "auto" (from the product's page).
const shots = path.join(dir, 'shots.json');
if (!fs.existsSync(shots)) {
  const style = fs.existsSync(path.join(voiceDir, 'style.json')) ? JSON.parse(fs.readFileSync(path.join(voiceDir, 'style.json'), 'utf8')) : 'auto';
  fs.writeFileSync(shots, JSON.stringify({ style, shots: [] }, null, 2) + '\n');
}

if (!process.argv.includes('--no-open')) openFile(path.join(dir, 'index.html'));
console.log(dir);
