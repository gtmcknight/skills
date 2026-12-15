import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The skill folder (scripts, template, references). Read-only when installed as a plugin.
export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Your data: voice profiles. THREAD_KIT_HOME overrides.
export const HOME = process.env.THREAD_KIT_HOME || path.join(os.homedir(), '.thread-kit');
export const VOICES = path.join(HOME, 'voices');
// Where thread folders go: THREADS_DIR, else the Desktop, else ~/threads.
const desktop = path.join(os.homedir(), 'Desktop');
export const THREADS = process.env.THREADS_DIR || (fs.existsSync(desktop) ? desktop : path.join(os.homedir(), 'threads'));

import '../template/xlength.js';
import '../template/carousel.js';
export const xLength = globalThis.xLength;
export const xCarousel = globalThis.X_CAROUSEL; // X's sizing for a row of 2 to 20 media (from Post Preview for 𝕏)

// thread.js is `window.THREAD = [...]` (+ optional window.THREAD_META) so the page works from file://.
export function readThread(dir) {
  const src = fs.readFileSync(path.join(dir, 'thread.js'), 'utf8');
  const window = {};
  new Function('window', src)(window);
  return { tweets: window.THREAD || [], meta: window.THREAD_META || {} };
}

export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

// Positional arguments: everything that isn't a --flag or a flag's value. `bare` lists flags that take no value.
export function positional(bare = []) {
  const a = process.argv.slice(2);
  return a.filter((x, i) => !x.startsWith('--') && !(a[i - 1]?.startsWith('--') && !bare.includes(a[i - 1].slice(2))));
}

export function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
}

export function has(cmd) {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; }
}

// Open a file or URL in the default app (the preview page in the browser, thread.txt in a text editor).
export function openFile(p) {
  if (process.env.THREAD_KIT_NO_OPEN) return; // set by test and eval runners, so nothing opens on the machine
  const [cmd, args] = process.platform === 'darwin' ? ['open', [p]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', p]] : ['xdg-open', [p]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).unref(); } catch {}
}

// Width and height of a PNG or JPEG from its header, no dependencies.
export function imageSize(p) {
  const b = fs.readFileSync(p);
  if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + len;
    }
  }
  return { width: 0, height: 0 };
}

