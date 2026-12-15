// Shared by the tailor-swift scripts: find Playwright, open Chrome, and the two devices every measurement uses.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export function playwright() {
  const local = [process.cwd(), path.dirname(fileURLToPath(import.meta.url))]; // (fileURLToPath: Windows paths too)
  const global = () => { try { return [execFileSync('npm', ['root', '-g'], { encoding: 'utf8', shell: process.platform === 'win32' }).trim()]; } catch { return []; } }; // only on a miss
  for (const base of [...local, ...global()]) {
    try { return createRequire(path.join(base, 'noop.js'))('playwright'); } catch {}
  }
  console.error('Playwright not found. In your project run: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

export async function launch() {
  const { chromium } = playwright();
  try { return await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] }); } // (real Chrome when installed)
  catch { return chromium.launch({ args: ['--mute-audio'] }); }
}

// Lighthouse's mobile setting: slow 4G (1.6 Mbps down, 750 Kbps up, 150 ms round trip) and a CPU 4x slower than this one.
export const PHONE = { name: 'phone', viewport: { width: 390, height: 844 }, dpr: 3, mobile: true, net: { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 }, cpu: 4 };
export const DESKTOP = { name: 'desktop', viewport: { width: 1440, height: 900 }, dpr: 2, mobile: false, net: null, cpu: 1 };

export async function page(browser, dev, { cold = true, video = null } = {}) {
  // video: a folder to film the page into (Playwright writes a .webm there; it is complete once the context closes)
  const ctx = await browser.newContext({ viewport: dev.viewport, deviceScaleFactor: dev.dpr, isMobile: dev.mobile, hasTouch: dev.mobile, ...(video ? { recordVideo: { dir: video, size: dev.viewport } } : {}) });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Network.enable');
  if (cold) await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (dev.net) await cdp.send('Network.emulateNetworkConditions', dev.net);
  if (dev.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: dev.cpu });
  return { ctx, p, cdp };
}

export const args = (argv) => {
  const flags = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) { const [k, v] = argv[i].slice(2).split('='); flags[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true); }
    else rest.push(argv[i]);
  }
  return { flags, rest };
};

export const join = (base, p) => new URL(p.replace(/^\//, ''), base.replace(/\/?$/, '/')).href;
export const median = (xs) => { const s = xs.filter((x) => x != null && !Number.isNaN(x)).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
export const kb = (b) => `${Math.round(b / 1024)}KB`;

// Lighthouse's mobile run of one URL (npx fetches it the first time; it needs Chrome). Returns the parsed report.
export const lighthouse = (url, preset) => JSON.parse(execFileSync('npx', ['-y', 'lighthouse@12', url, '--only-categories=performance', '--output=json', '--output-path=stdout', '--quiet', '--chrome-flags=--headless=new', ...(preset === 'desktop' ? ['--preset=desktop'] : [])], { maxBuffer: 1 << 28, encoding: 'utf8', shell: process.platform === 'win32' }));

// The table every run ends with, in words anyone reads: each page now, or before -> after against a saved run (--base).
const secs = (v) => (v == null ? '' : `${(v / 1000).toFixed(1)} s`);
const kbs = (v) => (v == null ? '' : v >= 1024 ? `${(v / 1024).toFixed(1)} MB` : `${Math.round(v)} KB`);
const jumps = (v) => (v < 0.02 ? 'none' : v <= 0.1 ? 'a little' : v <= 0.25 ? 'some' : 'a lot'); // (CLS)
const frozen = (v) => (v < 50 ? 'none' : secs(v)); // (TBT: time taps do nothing)
// [column, value, how it reads, which way is better, the change that counts (less is run-to-run noise), what counts as fine]
const COLS = [
  ['Loads in', (r) => r.lcp, secs, -1, 250, (v) => v <= 2500],
  ['Jumps', (r) => r.cls, jumps, -1, 0.02, (v) => v <= 0.1],
  ['Frozen', (r) => r.tbt, frozen, -1, 50, (v) => v < 200],
  ['Download', (r) => r.weight && r.weight.totalKB, kbs, -1, 10, () => true],
  ['Speed score', (r) => r.score, String, 1, 2, (v) => v >= 90],
];
const pageName = (p) => p || '/'; // the address, not a page name
// Change, in words: times get faster or slower, downloads smaller or bigger, a page that stopped jumping is fixed, a score
// moves in points. Percent of the before, rounded.
const pct = (w, v) => Math.round(Math.abs(v - w) / Math.max(Math.abs(w), 1e-9) * 100);
const change = (name, w, v) => {
  if (name === 'Speed score') return `${v > w ? '+' : '−'}${Math.abs(Math.round(v - w))} points`;
  if (name === 'Jumps') return v <= 0.1 && w > 0.1 ? 'fixed' : v < w ? `${pct(w, v)}% less` : `${pct(w, v)}% more`;
  if (name === 'Download') return v < w ? `${pct(w, v)}% smaller` : `${pct(w, v)}% bigger`;
  if (name === 'Frozen' && v < 50) return 'fixed';
  return v < w ? `${pct(w, v)}% faster` : `${pct(w, v)}% slower`;
};
export function table(rows, base, { device = 'phone', runs = 3 } = {}) {
  const cols = COLS.filter(([, get, fmt]) => rows.some((r) => get(r) != null) && (base || rows.some((r) => get(r) != null && fmt(get(r)) !== 'none')));
  const old = new Map((base || []).map((r) => [r.path, r]));
  let grid;
  if (base) {
    // like hairy-styles: Before in one column, After in the next, a row per page and measure (the page named once)
    grid = [['Page', 'Measure', 'Before', 'After', 'Change']];
    for (const r of rows) {
      const b = old.get(r.path); let first = true;
      for (const [name, get, fmt, better, noise, fine] of cols) {
        const v = get(r); if (v == null) continue;
        const w = b ? get(b) : null;
        const moved = w != null && Math.abs(v - w) >= Math.max(noise, Math.abs(w) * 0.03) && fmt(v) !== fmt(w);
        const worse = moved && (v - w) * better < 0;
        // a row earns its place: how fast it loads always; anything else only when it moved or is still a problem
        if (name !== 'Loads in' && !moved && fine(v)) continue;
        grid.push([first ? pageName(r.path) : '', name, w == null ? '' : fmt(w), fmt(v), moved ? change(name, w, v) : '']);
        first = false;
      }
    }
  } else grid = [['Page', ...cols.map((c) => c[0])], ...rows.map((r) => [pageName(r.path), ...cols.map(([, get, fmt]) => (get(r) == null ? '' : fmt(get(r))))])];
  // a markdown table with its columns lined up: it reads as a table in a terminal and renders as one when pasted into chat
  const width = grid[0].map((_, i) => Math.max(3, ...grid.map((row) => row[i].length)));
  const right = grid[0].map((h, i) => (base ? i >= 2 : i >= 1)); // (numbers line up on the right)
  const line = (row) => `| ${row.map((c, i) => (right[i] ? c.padStart(width[i]) : c.padEnd(width[i]))).join(' | ')} |`;
  const lines = [line(grid[0]), `| ${width.map((w, i) => (right[i] ? '-'.repeat(w - 1) + ':' : '-'.repeat(w))).join(' | ')} |`, ...grid.slice(1).map(line)];
  const shown = new Set(base ? grid.slice(1).map((row) => row[1]) : grid[0].slice(1));
  const n = runs === 1 ? 'one run' : `middle of ${runs} runs`;
  const key = [
    device === 'phone' ? `Phone on 4G, ${n}.` : `Laptop on fast internet, ${n}.`,
    'Loads in: when the main thing on screen appears; Google wants under 2.5 s.',
    shown.has('Jumps') ? 'Jumps: how much the page shifts while it loads.' : '',
    shown.has('Frozen') ? 'Frozen: how long taps do nothing.' : '',
  ].filter(Boolean).join(' ');
  // one closing line: how it went, in a sentence
  let worse = 0; for (const l of lines) if (/% (slower|bigger|more) |points \|/.test(l) && !/\+\d+ points/.test(l)) worse++;
  const slow = rows.filter((r) => r.lcp > 4000).length, okish = rows.filter((r) => r.lcp > 2500).length, jumpy = rows.filter((r) => r.cls > 0.1).length;
  const end = !base ? '' : worse ? `${worse} ${worse === 1 ? 'measure' : 'measures'} got worse. Find out why before shipping.`
    : slow || jumpy ? `Still to fix: ${[slow && `${slow} ${slow === 1 ? 'page loads' : 'pages load'} in over 4 s`, jumpy && `${jumpy} still ${jumpy === 1 ? 'jumps' : 'jump'}`].filter(Boolean).join(', ')}.`
    : okish ? `${okish} ${okish === 1 ? 'page still loads' : 'pages still load'} in over 2.5 s.`
    : 'Every page loads in under 2.5 s and holds still.';
  let win = null;
  if (base) for (const r of rows) { const b = old.get(r.path); if (b && b.lcp && r.lcp && b.lcp - r.lcp >= 250 && (!win || b.lcp - r.lcp > win.b.lcp - win.r.lcp)) win = { p: pct(b.lcp, r.lcp), r, b }; } // (the most seconds saved)
  const head = win ? `Biggest win: ${pageName(win.r.path)} loads in ${secs(win.r.lcp)} instead of ${secs(win.b.lcp)} (${win.p}% faster).\n\n` : '';
  return `${head}${lines.join('\n')}\n\n${key}${end ? `\n\n${end}` : ''}`;
}
