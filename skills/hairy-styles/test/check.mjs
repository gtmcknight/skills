#!/usr/bin/env node
// Runs units.mjs on the fixture page, whose every unit is known, and checks the counts and strays.
// Then edits a copy against a baseline, the way shot before and shot after run it.
//
//   node test/check.mjs

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, '../scripts/units.mjs')
const out = path.join(os.tmpdir(), 'hairy-styles-check')
const run = spawnSync(process.execPath, [script, path.join(here, 'fixture'), '--json', '--out', out], { encoding: 'utf8' })
if (run.status !== 0) { console.error(run.stderr || run.stdout); process.exit(1) }
const report = JSON.parse(run.stdout)

let failed = 0
const check = (name, ok) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) failed++ }
const values = (view, key) => report.views[view].values[key].map(v => `${v.value}×${v.n}`).join(' ')
const stray = (unit, value) => report.strays.find(s => s.unit === unit && s.value === value)

const d = 'desktop·night'
check('type sizes, without the hidden 22 and screen-reader 9', values(d, 'sizes') === '12×2 14×14 15×1 16×4 30×1')
check('spacing, without auto margins', values(d, 'spacing') === '8×1 15×1 16×10 32×2')
check('reveal-on-scroll text measured settled, at full alpha', report.views[d].values.colors.find(v => v.value === '#a1a1a1')?.n === 9)
check('oklch read as hex', values(d, 'colors').includes('#4ba3f7×1'))
check('opacity folded into the colour', values(d, 'colors').includes('#a1a1a1 60%×1'))
check('transparent utility shadows dropped', report.views[d].values.shadows.length === 1)
check('radius 50% on a square is full', values(d, 'radii') === '8×4 10×1 12×3 full×1')
check('per-item tints from style attributes left out', report.views[d].inline.colors.length === 2 && report.views[d].values.colors.length === 8)
check('day theme measured on its own', values('desktop·day', 'colors').includes('#525252×9'))
for (const [unit, value, near] of [['sizes', 15, 14], ['colors', '#a3a3a3', '#a1a1a1'], ['spacing', 15, 16], ['radii', 10, 8], ['controls', 38, 40], ['icons', '18', '16']]) {
  const s = stray(unit, value)
  check(`stray ${unit} ${value} near ${near}`, s?.kind === 'near' && s.near.value === near)
}
check('one-off weight 700 is on the scale, never snapped down to the more used 600', stray('weights', 700)?.kind === 'once' && !stray('weights', 700).snap)
check('one-off h1 size has no snap', stray('sizes', 30)?.kind === 'once' && !stray('sizes', 30).snap)
check('screenshots written', report.shots.length === 4)

// Against a baseline: the same page shows nothing new, and an edit shows only what it changed.
const site = path.join(os.tmpdir(), 'hairy-styles-site')
fs.rmSync(site, { recursive: true, force: true })
fs.cpSync(path.join(here, 'fixture'), site, { recursive: true })
const units = (...a) => spawnSync(process.execPath, [script, site, ...a], { encoding: 'utf8' })
const pngs = dir => fs.readdirSync(dir).filter(f => f.endsWith('.png')).sort().join(' ')
const baseline = path.join(out, 'before/units.json')
const quiet = units('--quiet', '--out', path.join(out, 'before'))
check('quiet: one line, a baseline, no screenshots', quiet.status === 0 && quiet.stdout.trim().split('\n').length === 1 && fs.existsSync(baseline) && !pngs(path.join(out, 'before')))
const same = units('--base', baseline, '--out', path.join(out, 'same'))
check('unchanged page: nothing new, nothing boxed', same.stdout.trim() === 'units  no new units or strays' && !pngs(path.join(out, 'same')))

// The edit snaps the 15px stray to 14 and adds a 13px line that only shows on desktop.
const html = path.join(site, 'index.html')
fs.writeFileSync(html, fs.readFileSync(html, 'utf8')
  .replace('.stray-size { font-size: 15px }', '.stray-size { font-size: 14px }\n  .added { font-size: 13px }\n  @media (max-width: 600px) { .added { display: none } }')
  .replace('<p class="meta">', '<p class="added">A new 13px line</p>\n  <p class="meta">'))
const edit = units('--base', baseline, '--out', path.join(out, 'after'))
const after = JSON.parse(fs.readFileSync(path.join(out, 'after/units.json'), 'utf8'))
const fresh = after.strays.filter(s => after.changes.strays.includes(s.no))
check('edit: header counts', edit.stdout.startsWith('units  1 new unit · 1 unit gone · 1 new stray · 1 stray fixed'))
check('edit: sizes gain 13 on desktop and lose 15 everywhere', after.changes.units.map(c => `${c.unit} ${c.view} +${c.added} -${c.gone}`).sort().join(', ') === 'sizes desktop·day +13 -15, sizes desktop·night +13 -15, sizes phone·day + -15, sizes phone·night + -15')
check('edit: the new stray is 13 near 14, the fixed one 15', fresh.length === 1 && fresh[0].value === 13 && fresh[0].near?.value === 14 && after.changes.fixed.map(f => f.value).join() === '15')
check('edit: only the views with a new stray get a screenshot', pngs(path.join(out, 'after')) === 'desktop-day.png desktop-night.png')
const none = units('--base', path.join(out, 'missing.json'), '--views', 'desktop', '--themes', 'night', '--out', path.join(out, 'none'))
check('missing baseline: one line that says so', none.status === 0 && none.stdout.trim().split('\n').length === 1 && none.stdout.includes('no baseline at') && !pngs(path.join(out, 'none')))

// The condense plan: near-identical values merge into the more used one, spacing snaps to the
// 4px grid and weight 600 goes up to 700.
const plan = Object.fromEntries(Object.entries(report.plan).map(([k, v]) => [k, v.map.map(([a, b]) => `${a}→${b}`).join(' ')]))
check('plan merges each near pair into the more used unit', plan.sizes === '15→14' && plan.colors === '#a3a3a3→#a1a1a1' && plan.radii === '10→8' && plan.controls === '38→40')
check('plan snaps spacing to the 4px grid and 600 up to 700', plan.spacing === '15→16' && plan.weights === '600→700')
check('plan counts units before and after', report.plan.sizes.before === 5 && report.plan.sizes.after === 4)

// .hairy-styles.json: a kept unit is never a stray, and a scale replaces the near merges.
const cfg = path.join(os.tmpdir(), 'hairy-styles-config')
fs.rmSync(cfg, { recursive: true, force: true })
fs.mkdirSync(cfg)
fs.writeFileSync(path.join(cfg, '.hairy-styles.json'), JSON.stringify({ keep: [{ unit: 'sizes', value: 30, why: 'page headline' }], scale: { sizes: [12, 14, 20, 30, 56] } }))
const conf = JSON.parse(spawnSync(process.execPath, [script, site, '--json', '--views', 'desktop', '--themes', 'night', '--out', path.join(out, 'conf')], { encoding: 'utf8', cwd: cfg }).stdout)
check('kept: the 30px headline is not a stray', conf.kept === 1 && !conf.strays.some(s => s.unit === 'sizes' && s.value === 30))
check('scale: 13 and 16 snap onto 14, the step on each side', conf.plan.sizes.map.map(([a, b]) => `${a}→${b}`).join(' ') === '13→14 16→14')

// Where each stray is written, found with git grep in the repo around a local page.
const src = path.join(os.tmpdir(), 'hairy-styles-src')
fs.rmSync(src, { recursive: true, force: true })
fs.cpSync(path.join(here, 'fixture'), src, { recursive: true })
spawnSync('git', ['init', '-q', src])
const found = JSON.parse(spawnSync(process.execPath, [script, src, '--json', '--views', 'desktop', '--themes', 'night', '--out', path.join(out, 'src')], { encoding: 'utf8' }).stdout)
const at = (unit, value) => found.strays.find(s => s.unit === unit && s.value === value)?.source?.[0]
check('source: the 15px size, near grey and 38px button found in the stylesheet', at('sizes', 15) === 'index.html:12' && at('colors', '#a3a3a3') === 'index.html:24' && at('controls', 38) === 'index.html:20')

// --crawl: nav links each count, a list of four item links is one template, files are skipped.
const site2 = path.join(os.tmpdir(), 'hairy-styles-crawl')
fs.rmSync(site2, { recursive: true, force: true })
const page = (p, body) => { fs.mkdirSync(path.join(site2, p), { recursive: true }); fs.writeFileSync(path.join(site2, p, 'index.html'), `<!doctype html><meta charset=utf-8><style>body{font:400 14px/1.5 system-ui;margin:0;padding:16px}.odd{font-size:13px}</style>${body}`) }
page('', `<nav><a href="/a">A</a> <a href="/b">B</a> <a href="/file.pdf">PDF</a> <a href="https://example.com/x">Out</a></nav><ul>${[1, 2, 3, 4].map(i => `<li><a href="/items/${i}">${i}</a></li>`).join('')}</ul><p>Home</p><div class="heat">${[0.9, 0.7, 0.5, 0.3, 0.1].map(w => `<i style="--w:${w}"></i>`).join('')}</div><style>.heat i{display:inline-block;width:10px;height:10px;background:rgb(0 181 226 / var(--w))}</style>`)
page('a', '<p>Page A</p><p class="odd">Only here</p>')
const svg = (w, h) => `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'/%3E`
page('b', `<p>Page B</p><div class="row">${[40, 50, 70, 90].map(w => `<img src="${svg(w, 60)}" alt="">`).join('')}<img class="ic" src="${svg(10, 10)}" alt=""></div><p>Flags <img class="flag" src="${svg(24, 16)}" alt="">, and one a hair wider <img class="flag-uk" src="${svg(25, 16)}" alt=""></p><style>.row img{height:32px;width:auto}.row img.ic{width:24px;height:24px}</style>`)
for (const i of [1, 2, 3, 4]) page(`items/${i}`, `<p>Item ${i}</p>`)
const crawled = JSON.parse(spawnSync(process.execPath, [script, site2, '--crawl', '10', '--json', '--views', 'desktop', '--themes', 'night', '--out', path.join(out, 'crawl')], { encoding: 'utf8' }).stdout)
check('crawl: /, /a, one item page, then /b (lists take turns)', crawled.pages.join(' ') === '/ /a /items/1 /b')
check('data colours: five heat cells with --w are counted apart, not as strays', crawled.views['desktop·night'].inline.colors.length === 5 && !crawled.strays.some(s => s.unit === 'colors' && s.value.startsWith('#00b5e2')))
check('pictures: four photos 32px tall in their own proportions are not icon sizes; the 24px square icon is', (i => i.includes('24×') && !i.includes('×32'))(crawled.views['desktop·night'].values.icons.map(v => `${v.value}×${v.n}`).join(' ')))
check('lone icons still count: a 25×16 flag is a stray next to the 24×16 one', crawled.strays.some(s => s.unit === 'icons' && /^2[45]×16$/.test(String(s.value))))
check('crawl: the 13px line is a stray on /a, boxed on its own screenshot', crawled.strays.find(s => s.unit === 'sizes' && s.value === 13)?.where[0].page === '/a' && fs.existsSync(path.join(out, 'crawl/a-desktop-night.png')))

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
