// node lighthouse.mjs <url> [--runs 3] [--all] [--json out.json]
// Lighthouse's mobile run (slow 4G, 4x CPU), --runs times: the median score, LCP, TBT, CLS and server response, the LCP
// element, each third party's KB and main-thread ms, the fixes Lighthouse estimates save 100 ms or more (--all: every
// failed audit, for chasing 100), and why Back and Forward can't restore the page instantly, if they can't.
// Needs Chrome on the machine; npx fetches Lighthouse the first time.
import fs from 'node:fs';
import path from 'node:path';
import { args, median, lighthouse } from './lib.mjs';

const { flags, rest } = args(process.argv.slice(2));
const [url] = rest;
if (!url) { console.error('usage: node lighthouse.mjs https://site.com/page [--runs 3]'); process.exit(1); }
const runs = Number(flags.runs || 3), reps = [];
for (let i = 0; i < runs; i++) {
  reps.push(lighthouse(url));
}
const a = (r, id) => r.audits[id] || {};
const pick = (f) => median(reps.map(f));
const mid = reps.slice().sort((x, y) => a(x, 'largest-contentful-paint').numericValue - a(y, 'largest-contentful-paint').numericValue)[Math.floor((runs - 1) / 2)];
const lcpEl = (() => { const d = a(mid, 'largest-contentful-paint-element').details; const it = d && d.items && d.items[0]; const n = it && (it.node || (it.items && it.items[0] && it.items[0].node)); return n ? `${n.nodeLabel || ''} ${n.snippet || ''}`.trim().slice(0, 160) : '(not found)'; })();
const third = ((a(mid, 'third-party-summary').details || {}).items || []).map((x) => ({ who: typeof x.entity === 'string' ? x.entity : (x.entity && x.entity.text) || '', kb: Math.round((x.transferSize || 0) / 1024), ms: Math.round(x.blockingTime || x.mainThreadTime || 0) })).sort((x, y) => y.ms - x.ms || y.kb - x.kb);
const fixes = Object.values(mid.audits).filter((x) => typeof x.score === 'number' && x.score < 0.9).map((x) => { /* (failed audits only: a passed one can still carry a saving) */ const ms = Math.max((x.metricSavings && (x.metricSavings.LCP || 0)) || 0, (x.metricSavings && (x.metricSavings.TBT || 0)) || 0, (x.details && x.details.overallSavingsMs) || 0); return { id: x.id, title: x.title, ms: Math.round(ms) }; }).filter((x) => flags.all || x.ms >= 100).sort((x, y) => y.ms - x.ms);
const res = {
  url, runs, score: Math.round(pick((r) => r.categories.performance.score) * 100),
  lcp: Math.round(pick((r) => a(r, 'largest-contentful-paint').numericValue)), tbt: Math.round(pick((r) => a(r, 'total-blocking-time').numericValue)),
  cls: +pick((r) => a(r, 'cumulative-layout-shift').numericValue).toFixed(3), server: Math.round(pick((r) => a(r, 'server-response-time').numericValue)),
  lcpEl, third, fixes,
};
console.log(`${url}  (Lighthouse mobile, median of ${runs})`);
console.log(`  score ${res.score} · LCP ${res.lcp} ms · TBT ${res.tbt} ms · CLS ${res.cls} · server ${res.server} ms`);
console.log(`  LCP element: ${res.lcpEl}`);
if (third.length) console.log(`  third parties: ${third.slice(0, 6).map((x) => `${x.who} ${x.kb}KB ${x.ms}ms`).join(' · ')}`);
console.log(fixes.length ? `  ${flags.all ? 'every failed audit' : 'fixes worth 100 ms+'}: ${fixes.map((x) => `${x.title}${x.ms ? ` (~${x.ms} ms)` : ''}`).join(' · ')}` : '  no fix Lighthouse rates at 100 ms or more');
const bf = a(mid, 'bf-cache');
if (typeof bf.score === 'number' && bf.score < 1) console.log(`  Back/Forward can't restore it instantly: ${((bf.details || {}).items || []).map((x) => x.reason || '').filter(Boolean).slice(0, 3).join(' · ') || bf.title}`);
if (flags.json) fs.mkdirSync(path.dirname(path.resolve(flags.json)), { recursive: true });
if (flags.json) fs.writeFileSync(flags.json, JSON.stringify(res, null, 1));
