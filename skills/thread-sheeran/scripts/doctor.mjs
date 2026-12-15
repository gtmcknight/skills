#!/usr/bin/env node
// Check what thread-kit needs and say how to get anything missing.
//   node scripts/doctor.mjs
import fs from 'node:fs';
import path from 'node:path';
import { HOME, VOICES, THREADS, has, sh } from './lib.mjs';

const rows = [];
const ok = (name, good, fix, need = true) => rows.push({ name, good, fix, need });

const major = Number(process.versions.node.split('.')[0]);
ok(`node ${process.versions.node}`, major >= 22, 'install Node 22 or newer: https://nodejs.org');

let ghOk = false;
if (has('gh')) { try { sh('gh', ['auth', 'status']); ghOk = true; } catch {} }
ok('gh (GitHub sources)', ghOk, `public repos work without it, through GitHub's API (60 requests an hour); for private repos and more: ${has('gh') ? 'gh auth login' : 'install the GitHub CLI (https://cli.github.com), then gh auth login'}`, false);

ok('agent-browser (stills)', has('agent-browser'), 'npm i -g agent-browser && agent-browser install');
ok('ffprobe (video checks)', has('ffprobe'), 'install ffmpeg: brew install ffmpeg · apt install ffmpeg · winget install ffmpeg', false);

let fx = false;
try { fx = (await fetch('https://api.fxtwitter.com/x', { signal: AbortSignal.timeout(8000) })).ok; } catch {}
ok('fxtwitter reachable (voice)', fx, 'check your network; fxtwitter is free and needs no key');

for (const { name, good, fix, need } of rows) console.log(`${good ? '✓' : need ? '✗' : '·'} ${name}${good ? '' : `\n    ${fix}${need ? '' : ' (optional)'}`}`);
const voices = fs.existsSync(VOICES) ? fs.readdirSync(VOICES).filter((h) => fs.existsSync(path.join(VOICES, h, 'voice.md'))) : [];
console.log(`\nvoices: ${voices.length ? voices.map((v) => '@' + v).join(', ') : 'none yet'} (${VOICES})`);
console.log(`threads go in: ${THREADS} (set THREADS_DIR to change)`);
console.log(`data: ${HOME} (set THREAD_KIT_HOME to change)`);
process.exit(rows.some((r) => r.need && !r.good) ? 1 : 0);
