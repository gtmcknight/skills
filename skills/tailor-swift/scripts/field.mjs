// node field.mjs <url> [--device phone|desktop]
// What real visitors got over the last 28 days (Chrome's field data, through Google's free PageSpeed Insights API): the
// 75th percentile of LCP, INP, CLS and server time for this page and for the whole site, which is what Google's ranking
// uses (not the Lighthouse score). A small site may have none: say so, and lean on the lab numbers. Needs PSI_KEY, a free
// key (Google Cloud > APIs > PageSpeed Insights API): the keyless quota is shared by everyone and is usually used up.
// --from saved.json reads a response saved from the API instead of calling it.
import fs from 'node:fs';
import { args } from './lib.mjs';

const { flags, rest } = args(process.argv.slice(2));
const [url] = rest;
if (!url) { console.error('usage: node field.mjs https://site.com/page [--device desktop]'); process.exit(1); }
const q = new URLSearchParams({ url, strategy: flags.device === 'desktop' ? 'desktop' : 'mobile', category: 'performance' });
if (process.env.PSI_KEY) q.set('key', process.env.PSI_KEY);
let d;
if (flags.from) d = JSON.parse(fs.readFileSync(flags.from, 'utf8'));
else {
  const r = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`);
  if (!r.ok) { console.error(`PageSpeed Insights answered ${r.status}${r.status === 429 ? ': the shared quota is used up. Set PSI_KEY to a free key (Google Cloud > APIs > PageSpeed Insights API), or skip field data and say so.' : ''}`); process.exit(2); }
  d = await r.json();
}
const GOOD = { LARGEST_CONTENTFUL_PAINT_MS: 2500, INTERACTION_TO_NEXT_PAINT: 200, CUMULATIVE_LAYOUT_SHIFT_SCORE: 10, EXPERIMENTAL_TIME_TO_FIRST_BYTE: 800 };
const NAME = { LARGEST_CONTENTFUL_PAINT_MS: 'LCP', INTERACTION_TO_NEXT_PAINT: 'INP', CUMULATIVE_LAYOUT_SHIFT_SCORE: 'CLS', EXPERIMENTAL_TIME_TO_FIRST_BYTE: 'server' };
const show = (label, x) => {
  const m = x && x.metrics;
  if (!m || !Object.keys(m).length) return console.log(`  ${label}: not enough real visits for field data`);
  const parts = Object.keys(NAME).filter((k) => m[k]).map((k) => { const p = m[k].percentile, v = k === 'CUMULATIVE_LAYOUT_SHIFT_SCORE' ? (p / 100).toFixed(2) : `${p} ms`; return `${NAME[k]} ${v}${p <= GOOD[k] ? '' : ' (needs work)'}`; });
  console.log(`  ${label}${x.id && x.id !== url ? ` (${x.id})` : ''}: ${parts.join(' · ')}  [${x.overall_category || 'no verdict'}]`);
};
console.log(`${url}  (real visitors, ${q.get('strategy')}, 75th percentile, last 28 days)`);
const le = d.loadingExperience;
show('this page', le && !le.origin_fallback ? le : null); // (with too few visits to the page, Google sends the site's numbers marked origin_fallback)
show('whole site', d.originLoadingExperience);
const lh = d.lighthouseResult;
if (lh) console.log(`  Google's own lab run: score ${Math.round(lh.categories.performance.score * 100)}, LCP ${Math.round(lh.audits['largest-contentful-paint'].numericValue)} ms`);
