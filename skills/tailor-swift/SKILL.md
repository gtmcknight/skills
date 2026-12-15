---
name: tailor-swift
description: "Use when someone wants a site to load faster or stop jumping while it loads (slow pages, heavy pictures or scripts, layout shift, Lighthouse or Core Web Vitals scores), or says tailor swift, optimize the site or speed pass. Measures the live site like a real phone and a desktop, finds the few causes, fixes the biggest, checks nothing looks different, and proves the gain live."
user-invocable: true
---

# tailor-swift

Tailor the site to fit, so it loads swift.

**Result:** a before and after table of the site's key pages, measured the same way on the live site, every change looked at, and a budget so the next deploy can't undo it.

Measure, don't guess. One run proves nothing: every number is the median of 3.

**Setup (once per project):** Node 18+, and Playwright where you run the scripts: `npm i -D playwright && npx playwright install chromium` (a global `npm i -g playwright` works too). Measuring changes nothing in the project: when it has no Playwright and the user only asked how fast it is, use a global install or a scratch folder, never their `package.json`. Lighthouse comes through npx and needs Chrome. Scripts are in this skill's `scripts/` folder; run them from the project: `node <this skill>/scripts/<name>.mjs ...`. Works on any stack and any host.

## 1. Measure the live site first

Pick 4 to 8 pages people land on: home, the main list or grid, a detail page, anything that feels slow.

- `field.mjs <url>`: what real visitors got (75th percentile, last 28 days). This is what Google ranks on, not the Lighthouse score. Needs `PSI_KEY`, a free Google API key; without one, skip it and say so. A small site has no field data: say that too.
- `lighthouse.mjs <url>`: score, LCP, TBT, CLS, server time, the LCP element, each third party's KB and main-thread ms, fixes worth 100 ms or more, and whether Back and Forward can restore the page instantly.
- `measure.mjs <site> /path /path --lighthouse`: a phone on slow 4G (Lighthouse's mobile setting), then once more with `--device desktop`. What moved, page weight, caching, compression, prerender rules, the heaviest files, and a plain-words table of every page. The first run in a project is saved as the before (`.speed/before-phone.json`); every later run prints before → after against it. `--fresh` starts a new before.

A page with LCP under 2.5 s, CLS under 0.1 and TBT under 200 ms (INP under 200 ms in the field) is fine. Say so and leave it.

## 2. Check each of these and write down the number

| Check | Good | When it isn't |
|---|---|---|
| LCP picture | in the HTML, the right file, not `loading="lazy"`, `fetchpriority="high"` | A script sets it after data loads, or a stale default loads first: put the right file in the HTML. `waterfall.mjs <url>` shows what it waited behind. |
| Picture size (`fit.mjs <url>`) | file under 2x the drawn width x screen density | WebP or AVIF copies at about 3x the drawn CSS width (or srcset) for lists and grids; keep the full file for big views and fall back to it if a copy is missing. |
| First screen of a grid | its first pictures load first | Lazy pictures near the top all start together and share the bandwidth: `fetchpriority="high"` on the first screen's (about 6 on a phone). |
| Layout shift | CLS under 0.1 | Content above the fold filled by a script (a title, a story, a box that changes shape): render it on the server or in the build, give pictures width and height, give the box its final size from the start. Late web fonts: `font-display: optional`, or a fallback with matching metrics. |
| Taps and clicks (INP in the field, TBT in the lab) | no task over 50 ms after load | Long JavaScript tasks: split them (`await scheduler.yield()`), defer scripts nothing on the first screen needs, hydrate less (server components, islands). |
| Caching | HTML cacheable at the CDN (s-maxage or a CDN rule); hashed or versioned files `max-age=31536000, immutable`; pictures replaced under the same name a day or a week | Flag `private`, `no-cache`, `max-age=0` on static files. If a bot check blocks the scripts, read the headers from the deploy config. |
| Compression | HTML, JS, CSS, JSON sent as brotli or gzip | Turn it on at the host or CDN. |
| Page weight | under ~1,500 DOM elements and ~100 KB of HTML | Render less up front, or `content-visibility: auto` on long lists below the fold. |
| Big pictures | photos under ~200 KB on a phone | 2000 px+ JPGs: WebP at 1280 and 640, chosen by screen width. Big PNG sprites and decorations: WebP. |
| Fonts | 1 or 2 files, only the weights on screen | Cut the rest, subset to the characters used, preload the one the first screen needs. |
| Third parties | each earns its KB and ms | Flag duplicate analytics. Load chat widgets and pixels after the page is up. A video embed: a poster first and the player on tap, unless autoplay is the point. |
| Back and Forward | restored instantly (bfcache) | Usual blockers: `Cache-Control: no-store` on HTML, `unload` handlers, open connections. |
| The next page | opens instantly | Speculation rules prerender likely links: `<script type="speculationrules">{"prerender":[{"where":{"href_matches":"/*"},"eagerness":"moderate"}]}</script>`. Exclude links that change something (log out, add to cart) and check analytics don't count prerenders as visits. |
| Data on every page | loads after the first screen | Before deferring a JSON file, find everything that reads it; if more than search needs it, keep it and fetch it with `priority: 'low'`. |

Use the framework's own tools before hand-rolled fixes: Next.js `next/image` (`priority`, `sizes`), `next/font`, `next/script` strategies; Astro `<Image>` and islands; Nuxt `<NuxtImg>`; SvelteKit `enhanced:img`. On Webflow, Framer, Wix or Shopify themes, the levers are the images you upload, the fonts you pick, the apps and embeds you add, and lazy loading below the first screen.

## 3. Rank, then fix the top 3

- Rank by milliseconds saved on LCP or TBT (the waterfall and Lighthouse's estimates). Skip anything under 100 ms. A jump (CLS over 0.1) is always on the list, whatever its milliseconds: Google fails a page on it. A banner, notice or ad that arrives late above the content gets its height reserved from the start, or shows as an overlay (fixed to the bottom), so nothing below it moves; the finished page looks the same, so that isn't a change that needs asking.
- Fix the top 3, one at a time, in a branch or worktree. Don't change how a page looks or works without asking.
- Measure each fix on a preview deploy with the same `measure.mjs` line (it compares with the saved before). A local server sends files differently from a CDN (HTTP/2 sends a grid's pictures all at once), so local numbers flatter. With no preview, measure locally and say so.
- Undo any fix that didn't move its number.

**Chasing 100.** When asked for a perfect score: after the top 3, run `lighthouse.mjs <url> --all` and keep going down its list, measuring each step. 90 and up is green; 100 is realistic on content pages. When the next point costs a feature (an autoplay video, a chat widget, a big hero video), stop and name the trade instead of making it. Scores swing about 5 points between runs; the median of 3 is the score.

## 4. Look before shipping

- `compare.mjs <live> <preview> /path /path`: the same pages side by side on a phone and a desktop in `speed-compare/index.html`. Open it and check every pair: pictures as sharp, nothing moved or missing.
- Run the project's tests.
- New picture sets add files, and hosts cap them (Cloudflare Workers caps files per version and 25 MiB a file; `wrangler dev` failed past ~10,000 files). Make only the copies the pages use.

## 5. Ship, prove it live, keep it fast

- Deploy, then run the same `measure.mjs` line on the live site (and the desktop one). It ends with the before → after table on its own; the Change column says how much faster, smaller or fixed each row got, or how much slower; differences inside run-to-run noise are left blank. New files are slow for the first minutes, until the CDN has them.
- Report the win line, the table, its key and its closing line exactly as printed (they're written for anyone, not developers), then one plain line per change and what's left. Name each slow page's main content (the LCP element `measure.mjs` prints: the poster image, the headline) and whether it loads first or lazily, even when it's fine: it's the thing "loads in" is timed on. Say "loads in", "jumps" and "frozen" in the report too, not LCP, CLS and TBT. Never claim a gain you didn't measure live:

A real one (taylor.fyi/parade, phone, live against live). Each page always shows how fast it loads; other rows appear only when they changed or still need work; a Speed score row joins with `--lighthouse`:

Biggest win: /nebuta/floats/ loads in 3.2 s instead of 8.6 s (63% faster).

| Page | Measure | Before | After | Change |
| --- | --- | ---: | ---: | ---: |
| / | Loads in | 3.3 s | 1.1 s | 67% faster |
| | Download | 625 KB | 567 KB | 9% smaller |
| /nebuta/floats/ | Loads in | 8.6 s | 3.2 s | 63% faster |
| | Download | 1.6 MB | 809 KB | 50% smaller |
| /nebuta/2015 | Loads in | 1.3 s | 0.5 s | 64% faster |
| | Jumps | a lot | none | fixed |
| | Download | 976 KB | 541 KB | 45% smaller |

Phone on 4G, middle of 3 runs. Loads in: when the main thing on screen appears; Google wants under 2.5 s. Jumps: how much the page shifts while it loads.

1 page still loads in over 2.5 s.

- Add a budget so it stays fast: `measure.mjs <site> /path --budget lcp=2500,cls=0.1,tbt=200,kb=1500` exits 1 when a page goes over. In CI: copy `ci/tailor-swift.yml` to `.github/workflows/` and `scripts/` to `.github/tailor-swift/`, set the site, pages and budget at its top. It measures every preview deploy and every Monday, puts the table in the run's summary, and fails over budget.
- Watch real visitors: field data from `field.mjs` once a month, or Core Web Vitals in the host's analytics (Cloudflare Web Analytics and Vercel Speed Insights show them per page).

## Gotchas

- `measure.mjs` can't see inside cross-origin iframes (YouTube, maps); it names them, and Lighthouse counts them.
- A slow server (over ~600 ms) is a hosting or caching problem: fix that before pictures.
- The biggest wins on a real site were boring: a hard-coded default picture loading the wrong year's cover, 640 px pictures drawn at 84 px, a 2560 px photo sent to phones, and a title filled in by a script after the data arrived.
