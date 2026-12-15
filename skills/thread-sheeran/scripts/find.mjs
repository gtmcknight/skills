#!/usr/bin/env node
// Find crop selectors for shots.json: open a page at phone width and list the elements around some text on it.
//   node scripts/find.mjs <url> "text on the page" ["more text" ...]
// For each text, prints the element holding it and its ancestors (innermost first): a selector, which match it is (nth),
// its size in CSS px and the start of its text. Pick the smallest box that holds the whole point.
import { sh } from './lib.mjs';

const [url, ...texts] = process.argv.slice(2);
if (!url || !texts.length) { console.error('usage: find.mjs <url> "text" ["text" ...]'); process.exit(1); }
const ab = (...a) => sh('agent-browser', a).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const probe = `(() => JSON.stringify(${JSON.stringify(texts)}.map((needle) => {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n; while ((n = w.nextNode()) && !n.textContent.includes(needle));
  if (!n) {
    // not on the page itself: a same-origin iframe (a live preview, an embedded demo) may hold it; shoot that frame's URL
    const frame = [...document.querySelectorAll('iframe')].find((f) => { try { return f.contentDocument?.body?.innerText.includes(needle); } catch { return false; } });
    return { needle, found: false, frame: frame?.src };
  }
  const out = [];
  for (let e = n.parentElement; e && e !== document.body && out.length < 8; e = e.parentElement) {
    const cls = [...e.classList].filter((c) => !/^(css|sc|jsx)-|^[a-z]{1,3}[0-9a-f]{4,}$|:/.test(c))[0];
    const sel = cls ? '.' + CSS.escape(cls) : e.id ? '#' + CSS.escape(e.id) : e.tagName.toLowerCase();
    const r = e.getBoundingClientRect();
    out.push({ sel, nth: [...document.querySelectorAll(sel)].indexOf(e), w: Math.round(r.width), h: Math.round(r.height),
      text: e.innerText.replace(/\\s+/g, ' ').trim().slice(0, 70) });
  }
  return { needle, found: true, out };
})))()`;

try {
  ab('set', 'viewport', '430', '900', '3');
  ab('open', url);
  let res;
  for (let i = 0; i < 12; i++) {
    await sleep(1500);
    res = JSON.parse(JSON.parse(ab('eval', probe)));
    if (res.every((r) => r.found || r.frame)) break;
  }
  for (const r of res) {
    console.log(`\n"${r.needle}"${r.found ? '' : r.frame ? `: inside an iframe. Shoot its own URL, and run find on it: ${r.frame}` : ': not on the page'}`);
    for (const e of r.out || []) console.log(`  ${(e.sel + (e.nth ? ` nth ${e.nth}` : '')).padEnd(34)} ${String(e.w).padStart(4)}×${String(e.h).padEnd(5)} ${e.text}`);
  }
} finally {
  try { ab('close'); } catch {}
}
