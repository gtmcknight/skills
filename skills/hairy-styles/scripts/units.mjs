#!/usr/bin/env node
// hairy-styles: count the design units a site uses, and find the ones a hair off.
//
//   shot units <url|port|dir> [/more /pages]      or: node units.mjs <url|port|dir>
//
// A design unit is each font size, weight, family, colour, spacing value, radius, border,
// shadow, control height and icon size on the page (Evan Conrad, "Design Advice for
// Programmers"). Prints every unit with its count per view; the strays (units used once, and
// units a hair from one used more), each boxed on a screenshot and found in the source; and a
// plan that condenses the rest, mapping every value to the unit it should become.
//
// Views: phone 390x844 and desktop 1440x900, each night and day. Each page is scrolled to the
// bottom first, so lazy and reveal-on-scroll content is measured once it shows.
// Flags: --views phone,desktop  --themes night,day  --wait <ms> (after load)
//        --click <selector>  --out <dir> (default .shots/units)  --json  --gpu
//        --crawl <n> (up to n pages, one per template)  --repo <dir> (where to look for each
//        stray; default the git repo of a local page)
//        --base <units.json> (print only what changed since)  --quiet (one line, no shots)
// .hairy-styles.json, here or at the repo root, lists units to keep and a scale to snap to.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { execSync, execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SIZES = { phone: [390, 844], desktop: [1440, 900] }
const THEMES = { night: 'dark', day: 'light' }
const WEIGHTS = [400, 500, 700]

const args = process.argv.slice(2)
const flags = {}
const pos = []
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (!a.startsWith('--')) { pos.push(a); continue }
  const k = a.slice(2)
  if (k === 'json' || k === 'gpu' || k === 'quiet') flags[k] = true
  else flags[k] = args[++i]
}
if (!pos[0]) {
  const head = fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n')
  console.log(head.slice(1, head.findIndex((l, i) => i && !l.startsWith('//'))).map(l => l.replace(/^\/\/ ?/, '')).join('\n'))
  process.exit(1)
}

const views = (flags.views ?? 'phone,desktop').split(',')
const themes = (flags.themes ?? 'night,day').split(',')
for (const v of views) if (!SIZES[v]) { console.error(`unknown view ${v}`); process.exit(1) }
for (const t of themes) if (!THEMES[t]) { console.error(`unknown theme ${t}`); process.exit(1) }
const wait = +(flags.wait ?? 500)
const outDir = path.resolve(flags.out ?? '.shots/units')
const crawl = Math.max(1, Math.floor(+flags.crawl) || 1)

// The bars come from the gtm-ui visual system: six sizes, three weights (400, 500, 700), three faces.
// The other units have no fixed bar; their strays are the finding.
const CATS = [
  { key: 'sizes', label: 'type sizes', one: 'type size', bar: 6, near: (a, b) => Math.abs(a - b) <= 1, hint: /^(text-|font-|leading-)/ },
  { key: 'weights', label: 'weights', one: 'weight', bar: 3, hint: /^font-/ },
  { key: 'families', label: 'families', one: 'family', bar: 3, hint: /^font-|mono|sans|serif/ },
  { key: 'colors', label: 'colours', one: 'colour', near: (a, b) => colorGap(a, b) < 0.02, hint: /^(text-|bg-|border-|divide-|ring-|fill-|stroke-|from-|via-|to-|opacity-)/ },
  { key: 'spacing', label: 'spacing', one: 'spacing', near: (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1, hint: /^-?(p|m)[xytrbse]?-|^(gap|space)-/ },
  { key: 'radii', label: 'radii', one: 'radius', near: (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 2, hint: /^rounded/ },
  { key: 'borders', label: 'borders', one: 'border', hint: /^(border|divide)/ },
  { key: 'shadows', label: 'shadows', one: 'shadow', hint: /^(shadow|ring|drop-shadow)/ },
  { key: 'controls', label: 'control heights', one: 'control height', near: (a, b) => Math.abs(a - b) <= 2, hint: /^(h-|py-|p-|size-|min-h-|leading-)/ },
  { key: 'icons', label: 'icon sizes', one: 'icon size', near: (a, b) => { const [aw, ah] = dims(a), [bw, bh] = dims(b); return Math.abs(aw - bw) <= 2 && Math.abs(ah - bh) <= 2 }, hint: /^(size-|w-|h-)/ },
]

// What one measured element contributes to each category, as [value, role] pairs.
const unitsOf = {
  sizes: r => r.t && !r.t.sizeInline ? [[r.t.size, 'text']] : [],
  weights: r => r.t ? [[r.t.weight, 'text']] : [],
  families: r => r.t ? [[r.t.family, 'text']] : [],
  colors: r => [r.t?.color && !r.t.colorInline && [r.t.color, 'text'], r.bg && !r.bgInline && [r.bg, 'fill'], ...(r.bcInline ? [] : r.bc ?? []).map(c => [c, 'border'])].filter(Boolean),
  spacing: r => [...(r.pad ?? []).map(v => [v, 'padding']), ...(r.mar ?? []).map(v => [v, 'margin']), ...(r.gap ?? []).map(v => [v, 'gap'])],
  radii: r => (r.rad ?? []).map(v => [v, 'radius']),
  borders: r => (r.bw ?? []).map(v => [v, 'border']),
  shadows: r => r.sh ? [[r.sh, 'shadow']] : [],
  controls: r => r.ctl ? [[r.ctl, 'control']] : [],
  icons: r => r.ic ? [[r.ic, 'icon']] : [],
}

const dims = v => String(v).split('×').map(Number).concat(Number(String(v).split('×')[0])).slice(0, 2)

// OKLab distance (deltaEOK, CSS Color 4). Under 0.02 is about the smallest difference anyone can
// see, so two colours that close are one colour typed twice. Different alphas are never near.
function oklab(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
function colorGap(a, b) {
  const [ha, pa = '100%'] = String(a).split(' '), [hb, pb = '100%'] = String(b).split(' ')
  if (Math.abs(parseInt(pa) - parseInt(pb)) > 5) return Infinity
  const [x, y] = [oklab(ha), oklab(hb)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

const fixUrl = u => /^\d+$/.test(u) ? `http://localhost:${u}` : /^[a-z]+:\/\//.test(u) ? u : u.startsWith('localhost') ? `http://${u}` : `https://${u}`

// A built folder is served on a local port, so dist/ or out/ can be measured before a deploy.
async function serve(root) {
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon', '.json': 'application/json', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm' }
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1')
    let file = path.resolve(root, '.' + decodeURIComponent(u.pathname))
    if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end()
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end()
      res.setHeader('content-type', mime[path.extname(file)] ?? 'application/octet-stream')
      res.end(data)
    })
  })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  return { server, url: `http://127.0.0.1:${server.address().port}/` }
}

async function loadPlaywright() {
  const files = []
  if (process.env.PLAYWRIGHT_MODULE) files.push(process.env.PLAYWRIGHT_MODULE)
  const roots = [path.join(path.dirname(process.execPath), '../lib/node_modules')]
  try { roots.push(execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()) } catch {}
  roots.push(path.join(os.homedir(), 'Documents/GitHub/node_modules'))
  for (const r of roots) files.push(path.join(r, 'playwright/index.mjs'))
  // A Playwright MCP install leaves a copy in npx's cache. Newest first.
  const cache = path.join(os.homedir(), '.npm/_npx')
  const dirs = fs.existsSync(cache) ? fs.readdirSync(cache).map(d => path.join(cache, d)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs) : []
  for (const d of dirs) files.push(path.join(d, 'node_modules/playwright/index.mjs'), path.join(d, 'node_modules/playwright-core/index.mjs'))
  try { return await import('playwright') } catch {}
  for (const f of files) if (fs.existsSync(f)) return import(pathToFileURL(f).href)
  console.error('playwright not found: npm i -g playwright && npx playwright install chromium')
  process.exit(1)
}

// Runs in the page. Scrolls down a screen at a time and measures each element the first time
// it is on screen and visible, after finishing any transition, so reveal-on-scroll content is
// read in its settled state. Whatever never came into view (inner scroll areas) is read last.
async function collect(maxSteps) {
  const SKIP = /^(HEAD|META|LINK|SCRIPT|STYLE|TITLE|NOSCRIPT|TEMPLATE|BR|WBR|OPTION|OPTGROUP|DATALIST|PARAM|SOURCE|TRACK|AREA|MAP|BASE)$/
  const TYPED = /^(text|search|email|url|tel|password|number|date|datetime-local|month|time|week)$/
  const sleep = ms => new Promise(ok => setTimeout(ok, ms))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const hexes = new Map()
  // Any computed colour (rgb, oklch, color-mix) to [#rrggbb, alpha], through a canvas pixel.
  const toHex = css => {
    if (hexes.has(css)) return hexes.get(css)
    let alpha = 1, opaque = css
    const legacy = css.match(/^rgba?\(([^)]*)\)$/)
    const slash = !legacy && css.match(/^(.*\S)\s*\/\s*([\d.]+%?)\s*\)$/)
    if (legacy) {
      const p = legacy[1].split(/[\s,/]+/).filter(Boolean)
      if (p[3] != null) alpha = parseFloat(p[3]) / (p[3].endsWith('%') ? 100 : 1)
      opaque = `rgb(${p.slice(0, 3).join(' ')})`
    } else if (slash) {
      alpha = parseFloat(slash[2]) / (slash[2].endsWith('%') ? 100 : 1)
      opaque = slash[1] + ')'
    }
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = '#000'
    ctx.fillStyle = opaque
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    const out = ['#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join(''), alpha]
    hexes.set(css, out)
    return out
  }
  const fmt = (hex, a) => a >= 0.995 ? hex : `${hex} ${Math.round(a * 100)}%`
  let opacities = new Map()
  const opacity = el => {
    if (!el || el.nodeType !== 1) return 1
    if (!opacities.has(el)) opacities.set(el, parseFloat(getComputedStyle(el).opacity) * opacity(el.parentElement))
    return opacities.get(el)
  }
  const classes = el => (el.getAttribute('class') ?? '').trim().replace(/\s+/g, ' ').slice(0, 300)
  const ids = new WeakMap()
  let lastId = 0
  const idOf = el => !el ? 0 : ids.get(el) ?? (ids.set(el, ++lastId), lastId)
  const sel = el => {
    const parts = []
    for (let e = el; e && e.nodeType === 1 && parts.length < 4; e = e.parentElement) {
      if (e.id) { parts.unshift(`#${CSS.escape(e.id)}`); break }
      let s = e.tagName.toLowerCase()
      const sibs = e.parentElement ? [...e.parentElement.children].filter(x => x.tagName === e.tagName) : []
      if (sibs.length > 1) s += `:nth-of-type(${sibs.indexOf(e) + 1})`
      parts.unshift(s)
    }
    return parts.join(' > ')
  }
  const layers = s => {
    const out = []
    let depth = 0, cur = ''
    for (const ch of s) {
      if (ch === '(') depth++
      if (ch === ')') depth--
      if (ch === ',' && !depth) { out.push(cur.trim()); cur = '' } else cur += ch
    }
    if (cur.trim()) out.push(cur.trim())
    return out
  }
  // Shadows as "x y blur spread colour", dropping the transparent layers utility CSS leaves on.
  const shadow = s => layers(s).map(l => {
    const color = l.match(/(rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\([^)]*\)|#[0-9a-f]{3,8}\b/i)?.[0] ?? 'rgb(0, 0, 0)'
    const [hex, a] = toHex(color)
    const nums = l.replace(color, '').replace('inset', '').trim().split(/\s+/).map(v => Math.round(parseFloat(v) || 0))
    if (a <= 0.01 || nums.every(n => n === 0)) return null
    return `${/\binset\b/.test(l) ? 'inset ' : ''}${nums.join(' ')} ${fmt(hex, a)}`
  }).filter(Boolean).join(', ') || null
  const settle = () => {
    for (const a of document.getAnimations()) {
      try {
        if (a.effect?.getComputedTiming().iterations === Infinity) { a.pause(); a.currentTime = 0 }
        else if (a.playState !== 'finished') a.finish()
      } catch {}
    }
    opacities = new Map()
  }

  // A colour or size written into a style attribute comes from data or script (a tint per item,
  // fitted text), not from the design system, so it is counted apart. Inherited values are
  // traced to the element that sets them.
  // A shorthand holding var() leaves its longhands empty in the CSSOM, so the shorthands are read too.
  const SHORTHANDS = { 'background-color': ['background'], 'font-size': ['font'], 'font-weight': ['font'] }
  for (const side of ['top', 'right', 'bottom', 'left']) SHORTHANDS[`border-${side}-color`] = ['border-color', 'border', `border-${side}`]
  const inlined = (el, prop) => !!el.style && [prop, ...(SHORTHANDS[prop] ?? [])].some(p => el.style.getPropertyValue(p))
  const origin = (el, prop) => {
    let e = el
    while (e.parentElement && !inlined(e, prop) && getComputedStyle(e.parentElement).getPropertyValue(prop) === getComputedStyle(e).getPropertyValue(prop)) e = e.parentElement
    return e
  }

  // Pictures: images in their own proportions that come as a set, the same class and one side the same, the other side
  // varying (a row of balloon thumbnails all 32px tall). Each width is the picture's, not a design choice, so they are
  // not icon sizes. A lone image, or a set that shares both sides, still counts.
  const keepsShape = (img, r) => img.naturalWidth > 0 && img.naturalHeight > 0 && Math.abs(img.naturalWidth / img.naturalHeight - r.width / r.height) <= 0.05 * (r.width / r.height)
  const sides = new Map()
  for (const img of document.querySelectorAll('img')) {
    const r = img.getBoundingClientRect()
    if (r.width < 4 || r.height < 4 || !keepsShape(img, r)) continue
    const w = Math.round(r.width), h = Math.round(r.height)
    for (const [k, other] of [[`${img.className}|h${h}`, w], [`${img.className}|w${w}`, h]]) { if (!sides.has(k)) sides.set(k, []); sides.get(k).push(other) }
  }
  const varies = k => { const o = sides.get(k) ?? []; return o.length >= 3 && new Set(o).size >= 2 }
  const inPictureSet = (img, r) => varies(`${img.className}|h${Math.round(r.height)}`) || varies(`${img.className}|w${Math.round(r.width)}`)

  const measure = (el, r) => {
    const cs = getComputedStyle(el)
    if (cs.display === 'contents') return null
    // Screen-reader-only text is clipped to nothing.
    if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || /inset\(50%\)/.test(cs.clipPath)) return null
    const rec = { tag: el.tagName.toLowerCase(), sel: sel(el), cls: classes(el), sib: `${idOf(el.parentElement)}|${el.tagName}|${classes(el)}`, x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }
    const op = opacity(el)

    let own = '', inkStyle = cs
    if (el.tagName === 'INPUT') {
      if (/^(submit|button|reset)$/.test(el.type)) own = el.value
      else if (TYPED.test(el.type)) { own = el.value || el.placeholder; if (!el.value) inkStyle = getComputedStyle(el, '::placeholder') }
    } else if (el.tagName === 'TEXTAREA') own = el.value || el.placeholder
    else if (el.tagName === 'SELECT') own = el.selectedOptions?.[0]?.textContent ?? ''
    else for (const n of el.childNodes) if (n.nodeType === 3) own += n.textContent
    own = own.replace(/\s+/g, ' ').trim()
    if (own) {
      const fill = cs.webkitTextFillColor
      const [hex, a] = toHex(fill && fill !== cs.color ? fill : inkStyle.color)
      rec.t = {
        size: Math.round(parseFloat(cs.fontSize) * 2) / 2,
        weight: Number(cs.fontWeight) || 400,
        // next/font names faces like __Inter_d65c78.
        family: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim().replace(/^__(.+?)(_Fallback)?_[0-9a-f]{6}$/i, '$1$2').toLowerCase(),
        color: a * op > 0.01 ? fmt(hex, a * op) : null,
      }
      const from = { color: origin(el, 'color'), size: origin(el, 'font-size'), weight: origin(el, 'font-weight') }
      if (inlined(from.color, 'color')) rec.t.colorInline = true
      if (inlined(from.size, 'font-size')) rec.t.sizeInline = true
      // An inherited value is written on the element that sets it, so its classes go along for the source search.
      for (const k in from) if (from[k] !== el) (rec.t.from ??= {})[k] = classes(from[k])
      rec.text = own.slice(0, 60)
    } else rec.text = (el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.getAttribute('alt') ?? '').slice(0, 60)

    const [bh, ba] = toHex(cs.backgroundColor)
    if (ba * op > 0.01) { rec.bg = fmt(bh, ba * op); if (inlined(el, 'background-color')) rec.bgInline = true }
    const bc = new Set(), bw = new Set()
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const w = parseFloat(cs[`border${side}Width`]), style = cs[`border${side}Style`]
      if (!w || style === 'none' || style === 'hidden') continue
      const [h, a] = toHex(cs[`border${side}Color`])
      if (a * op <= 0.01) continue
      bc.add(fmt(h, a * op))
      bw.add(`${+w.toFixed(2)}px ${style}`)
    }
    if (bc.size) { rec.bc = [...bc]; rec.bw = [...bw]; if (['top', 'right', 'bottom', 'left'].some(side => inlined(el, `border-${side}-color`))) rec.bcInline = true }
    if (cs.boxShadow !== 'none') { const s = shadow(cs.boxShadow); if (s) rec.sh = s }

    // A radius is a unit only where it shows: on a fill, border, shadow, image or clip.
    const painted = rec.bg || rec.bc || rec.sh || cs.backgroundImage !== 'none' || /^(IMG|VIDEO|CANVAS|IFRAME|PICTURE)$/.test(el.tagName) || (cs.overflow !== 'visible' && el.children.length)
    if (painted) {
      const rad = new Set()
      const short = Math.min(r.width, r.height)
      for (const c of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft']) {
        const v = cs[`border${c}Radius`].split(' ')[0]
        let px = parseFloat(v)
        if (!px) continue
        if (v.endsWith('%')) px = px / 100 * short
        rad.add(px >= short / 2 - 0.5 ? 'full' : Math.round(px * 2) / 2)
      }
      if (rad.size) rec.rad = [...rad]
    }

    // Typed OM keeps `auto` margins as keywords, where getComputedStyle reports the used pixels.
    const map = el.computedStyleMap()
    const len = p => {
      let v
      try { v = map.get(p) } catch { return 0 }
      if (!v || v instanceof CSSKeywordValue) return 0
      if (v instanceof CSSUnitValue) return v.unit === 'px' ? Math.round(v.value * 2) / 2 : v.unit === 'percent' && v.value ? `${v.value}%` : 0
      return Math.round(parseFloat(cs.getPropertyValue(p)) * 2) / 2 || 0
    }
    const inline = cs.display === 'inline'
    const pad = new Set(['padding-top', 'padding-right', 'padding-bottom', 'padding-left'].map(len).filter(Boolean))
    const mar = new Set(['margin-top', 'margin-right', 'margin-bottom', 'margin-left'].filter(p => !(inline && /top|bottom/.test(p))).map(len).filter(Boolean))
    const gap = /flex|grid/.test(cs.display) ? new Set(['row-gap', 'column-gap'].map(len).filter(Boolean)) : new Set()
    if (pad.size) rec.pad = [...pad]
    if (mar.size) rec.mar = [...mar]
    if (gap.size) rec.gap = [...gap]

    const control = el.matches('button, select, [role=button], [role=tab], [role=switch], input:not([type=hidden], [type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=image])') ||
      (el.matches('a[href]') && !inline && (rec.bg || rec.bc))
    if (control && !el.parentElement?.closest('button, [role=button], a[href]')) rec.ctl = Math.round(r.height)
    const picture = el.tagName === 'IMG' && Math.abs(r.width - r.height) > 1 && keepsShape(el, r) && inPictureSet(el, r)
    if ((el.tagName === 'svg' || el.tagName === 'IMG') && !picture && r.width >= 4 && r.height >= 4 && r.width <= 48 && r.height <= 48) {
      const w = Math.round(r.width), h = Math.round(r.height)
      rec.ic = w === h ? `${w}` : `${w}×${h}`
    }
    const has = rec.t || rec.bg || rec.bc || rec.sh || rec.rad || rec.pad || rec.mar || rec.gap || rec.ctl || rec.ic
    return has ? rec : null
  }

  const seen = new WeakSet(), out = []
  const vw = document.documentElement.clientWidth, vh = innerHeight
  const pass = inViewOnly => {
    for (const el of document.querySelectorAll('*')) {
      if (seen.has(el) || SKIP.test(el.tagName) || (el instanceof SVGElement && el.ownerSVGElement)) continue
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0 || (r.width <= 1 && r.height <= 1)) continue
      if (inViewOnly && (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw)) continue
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
      seen.add(el)
      const rec = measure(el, r)
      if (rec) out.push(rec)
    }
  }
  scrollTo({ top: 0, behavior: 'instant' })
  let steps = 0
  for (;;) {
    await sleep(steps ? 90 : 0)
    settle()
    pass(true)
    steps++
    if (scrollY + vh >= document.documentElement.scrollHeight - 2 || steps >= maxSteps) break
    scrollTo({ top: scrollY + Math.round(vh * 0.85), behavior: 'instant' })
  }
  scrollTo({ top: 0, behavior: 'instant' })
  await sleep(120)
  settle()
  pass(false)

  // Three or more siblings with one tag and one set of classes but three different colours or
  // sizes get them from data (a heat map's cells, a chart's bars, style="--w: .9"), so those
  // are counted apart like a style attribute.
  const kin = new Map()
  for (const r of out) (kin.get(r.sib) ?? kin.set(r.sib, []).get(r.sib)).push(r)
  for (const g of kin.values()) {
    if (g.length < 3) continue
    const varies = f => new Set(g.map(f).filter(v => v != null)).size >= 3
    if (varies(r => r.bg)) for (const r of g) if (r.bg) r.bgInline = true
    if (varies(r => r.bc?.join())) for (const r of g) if (r.bc) r.bcInline = true
    if (varies(r => r.t?.color)) for (const r of g) if (r.t?.color) r.t.colorInline = true
    if (varies(r => r.t?.size)) for (const r of g) if (r.t) r.t.sizeInline = true
  }
  for (const r of out) delete r.sib
  return { recs: out, steps, height: document.documentElement.scrollHeight, vw }
}

// Runs in the page: same-origin links, each with the shape of the list it sits in and whether
// it is in the nav, header or footer, so a grid of fifty cards reads as one template and each nav
// link as its own page.
function links() {
  const shape = a => {
    const parts = []
    for (let e = a; e && e !== document.body && parts.length < 5; e = e.parentElement) parts.unshift(e.tagName.toLowerCase() + [...e.classList].sort().map(c => '.' + c).join(''))
    return parts.join('>')
  }
  const out = []
  for (const a of document.querySelectorAll('a[href]')) {
    let u
    try { u = new URL(a.getAttribute('href'), location.href) } catch { continue }
    if (u.origin === location.origin && /^https?:$/.test(u.protocol)) out.push({ path: u.pathname.replace(/\/+$/, '') || '/', shape: shape(a), nav: !!a.closest('nav, header, footer, [role=navigation], [role=banner], [role=contentinfo]') })
  }
  return out
}

// The pages to measure next. A link in the nav, header or footer, or alone on the page, is its own
// kind of page. Two or more links at one depth in one list elsewhere (a grid of cards) are one
// template, and one page per template is enough: /a/x and /b/y in a list of skills read as /*/*.
// The two kinds take turns, shallow first, so a small crawl still reaches every kind of page.
// Files and sign-out links are skipped.
const NOT_A_PAGE = /\.(pdf|zip|gz|dmg|png|jpe?g|gif|svg|webp|avif|ico|mp4|webm|mov|mp3|wav|json|xml|txt|csv|rss)$|\/(log-?out|sign-?out|logoff|unsubscribe|delete|remove)(\/|$)/i
const depth = p => p.split('/').length
function nextPages(found, seen, templates) {
  const lists = new Map(), alone = new Set(), grouped = new Map()
  for (const l of found) {
    if (NOT_A_PAGE.test(l.path)) continue
    if (l.nav) alone.add(l.path)
    else (lists.get(l.shape) ?? lists.set(l.shape, new Set()).get(l.shape)).add(l.path)
  }
  for (const set of lists.values()) {
    const paths = [...set]
    if (paths.length < 2 || !paths.every(p => depth(p) === depth(paths[0]))) { for (const p of paths) alone.add(p); continue }
    const segs = paths.map(p => p.split('/'))
    const key = segs[0].map((x, i) => segs.every(y => y[i] === x) ? x : '*').join('/')
    for (const p of paths) if (!grouped.has(p)) grouped.set(p, key)
  }
  const pages = [...alone].filter(p => !seen.has(p)).sort((a, b) => depth(a) - depth(b))
  const reps = []
  for (const [p, key] of grouped) if (!alone.has(p) && !seen.has(p) && !templates.has(key)) { templates.add(key); reps.push(p) }
  reps.sort((a, b) => depth(a) - depth(b))
  const out = []
  for (let i = 0; i < Math.max(pages.length, reps.length); i++) out.push(...[pages[i], reps[i]].filter(Boolean))
  for (const p of out) seen.add(p)
  return out
}

const slug = p => p === '/' ? 'home' : p.slice(1).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'page'

// Numbered boxes over each stray, drawn onto its plain screenshot in a blank page.
async function annotate(raw, boxes, file) {
  const page = await browser.newPage()
  try {
    const png = await page.evaluate(async ([src, boxes]) => {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src })
      const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      for (const b of boxes) {
        // Only small boxes get a tint, so a stray on a whole section doesn't wash the page red.
        if (b.w * b.h < 40000) { g.fillStyle = 'rgba(255,45,85,.1)'; g.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4) }
        g.strokeStyle = '#ff2d55'
        g.lineWidth = 2
        g.strokeRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6)
      }
      // Labels go above the box's left edge and slide right past any label already there.
      g.font = '600 11px system-ui, sans-serif'
      g.textBaseline = 'middle'
      const placed = [], h = 16
      for (const b of boxes) {
        const w = Math.ceil(g.measureText(String(b.n)).width) + 8
        let x = b.x - 2
        const y = b.y >= 18 ? b.y - 18 : b.y + b.h + 2
        const over = () => placed.filter(p => x < p.x + p.w + 2 && x + w + 2 > p.x && y < p.y + h && y + h > p.y)
        for (let o = over(); o.length; o = over()) x = Math.max(...o.map(p => p.x + p.w + 2))
        placed.push({ x, y, w })
        g.fillStyle = '#ff2d55'
        g.beginPath()
        g.roundRect(x, y, w, h, 3)
        g.fill()
        g.fillStyle = '#fff'
        g.fillText(String(b.n), x + 4, y + h / 2 + 0.5)
      }
      const buf = new Uint8Array(await (await c.convertToBlob()).arrayBuffer())
      let bin = ''
      for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768))
      return btoa(bin)
    }, [`data:image/png;base64,${fs.readFileSync(raw).toString('base64')}`, boxes])
    fs.writeFileSync(file, Buffer.from(png, 'base64'))
  } finally {
    await page.close()
  }
}

const order = (key, a, b) => {
  const num = v => typeof v === 'number' ? v : key === 'icons' ? dims(v)[0] : parseFloat(v)
  if (['sizes', 'weights', 'spacing', 'radii', 'controls', 'icons'].includes(key)) {
    const [x, y] = [num(a), num(b)]
    if (isNaN(x) || isNaN(y)) return isNaN(x) - isNaN(y)
    return x - y || String(a).localeCompare(String(b))
  }
  return 0
}

// Per view: value -> { n elements, roles, recs } for each category.
function tally(recs) {
  const out = {}
  for (const c of CATS) {
    const values = new Map()
    for (const r of recs) {
      const mine = new Map()
      for (const [v, role] of unitsOf[c.key](r)) (mine.get(v) ?? mine.set(v, new Set()).get(v)).add(role)
      for (const [v, roles] of mine) {
        const e = values.get(v) ?? values.set(v, { n: 0, roles: {}, recs: [] }).get(v)
        e.n++
        for (const role of roles) e.roles[role] = (e.roles[role] ?? 0) + 1
        e.recs.push(r)
      }
    }
    out[c.key] = [...values.entries()].sort((a, b) => order(c.key, a[0], b[0]) || b[1].n - a[1].n)
  }
  const colors = new Set(), sizes = new Set()
  for (const r of recs) {
    if (r.t?.colorInline && r.t.color) colors.add(r.t.color)
    if (r.bgInline) colors.add(r.bg)
    if (r.bcInline) r.bc.forEach(c => colors.add(c))
    if (r.t?.sizeInline) sizes.add(r.t.size)
  }
  out.inline = { colors: [...colors], sizes: [...sizes] }
  return out
}

// The nearest other unit in use, when it is close enough to snap to.
function nearest(c, value, entries) {
  // Weights snap onto the gtm-ui scale, not the most used weight: bold is 700, so 600 goes up to it.
  if (c.key === 'weights') {
    if (WEIGHTS.includes(value)) return null
    const to = value === 600 ? 700 : WEIGHTS.reduce((a, b) => Math.abs(b - value) < Math.abs(a - value) ? b : a)
    return { value: to, n: entries.find(([v]) => v === to)?.[1].n ?? 0, d: Math.abs(to - value) }
  }
  let best = null
  for (const [v, e] of entries) {
    if (v === value) continue
    let d
    if (c.key === 'colors') { d = colorGap(value, v); if (d > 0.08) continue }
    else if (typeof value === 'number' && typeof v === 'number') { d = Math.abs(value - v); if (d > Math.max(2, Math.abs(v) * 0.2)) continue }
    else if (c.key === 'icons') { const [a, b] = [dims(value), dims(v)]; d = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]); if (d > 8) continue }
    else continue
    if (!best || d < best.d || (d === best.d && e.n > best.n)) best = { value: v, n: e.n, d }
  }
  return best
}

function findStrays(view, tallies) {
  const out = []
  for (const c of CATS) {
    const entries = tallies[c.key]
    const near = new Map()
    if (c.near) {
      for (const [a, ea] of entries) for (const [b, eb] of entries) {
        if (a === b || !c.near(a, b)) continue
        // The less used of the two is the stray; a tie goes to the later value.
        if (ea.n < eb.n || (ea.n === eb.n && (order(c.key, a, b) || String(a).localeCompare(String(b))) > 0)) {
          const cur = near.get(a)
          if (!cur || eb.n > cur.n) near.set(a, { value: b, n: eb.n })
        }
      }
    }
    const largest = c.key === 'sizes' && entries.length ? entries[entries.length - 1][0] : null
    for (const [v, e] of entries) {
      const nv = near.get(v)
      if (!nv && e.n !== 1) continue
      out.push({ cat: c.key, value: v, kind: nv ? 'near' : 'once', n: e.n, roles: e.roles, near: nv ?? null, snap: nv ? null : nearest(c, v, entries), largest: v === largest, view, recs: e.recs })
    }
  }
  return out
}

// Where to find it in the source: the tag, the classes that set this kind of unit, and its text.
const locate = (c, r) => {
  const cls = r.cls ? r.cls.split(' ') : []
  const hit = cls.filter(k => c.hint?.test(k.split(':').pop()))
  const base = /^#[^ ]+$/.test(r.sel) ? r.sel : /^(html|body)$/.test(r.tag) ? r.tag : r.tag + (hit.length ? hit : cls).slice(0, 3).map(k => '.' + k.slice(0, 40)).join('')
  return base + (r.text ? ` "${r.text.length > 40 ? r.text.slice(0, 39) + '…' : r.text}"` : '')
}

// The pages: the one named, any more named after it, and with --crawl the pages they link to.
let served = null
let start = pos[0]
let name
if (!/^\d+$/.test(start) && fs.existsSync(start) && fs.statSync(start).isDirectory()) {
  served = await serve(path.resolve(start))
  start = served.url
  name = pos[0]
} else {
  start = fixUrl(start)
  name = start.replace(/^https?:\/\//, '').replace(/\/$/, '')
}
const named = [start, ...pos.slice(1).map(p => p.startsWith('/') ? new URL(p, start).href : fixUrl(p))]
const budget = Math.max(crawl, named.length)
const pathOf = u => new URL(u).pathname.replace(/\/+$/, '') || '/'

// Strays are looked up in the source with git grep: in --repo, or in the git repo around a local
// page. A live site's source could be anywhere, so it needs --repo.
const gitRoot = dir => { try { return execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null } }
const local = !!served || /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)/.test(start)
const repo = flags.repo ? gitRoot(path.resolve(flags.repo)) : local ? gitRoot(served ? path.resolve(pos[0]) : process.cwd()) : null
if (flags.repo && !repo) console.error(`--repo ${flags.repo} is not a git repo, so strays are not looked up in the source`)

// .hairy-styles.json, here or at the repo root. A unit listed to keep is never a stray and never
// merged, so a deliberate one-off (the hero number, a price going down) is decided once:
//   { "keep": [{ "unit": "sizes", "value": 56, "why": "hero number" }], "scale": { "sizes": [12, 14, 20, 30, 56] } }
const configFile = [process.cwd(), repo].filter(Boolean).map(d => path.join(d, '.hairy-styles.json')).find(f => fs.existsSync(f))
let config = {}
try { if (configFile) config = JSON.parse(fs.readFileSync(configFile, 'utf8')) } catch (e) { console.error(`${configFile}: ${e.message}`) }
const keep = Array.isArray(config.keep) ? config.keep : []
const kept = (unit, value) => keep.some(k => k.unit === unit && String(k.value) === String(value))

// The condense plan: every value in use mapped to the unit it should become. With a scale in
// .hairy-styles.json, values snap onto it. Without one, spacing snaps to the 4px grid, weights to
// 400, 500 and 700, and other values merge only into a near-identical value that is used more.
const CLOSE = {
  sizes: (a, b) => Math.abs(a - b) <= Math.max(1, 0.08 * Math.max(a, b)),
  colors: (a, b) => colorGap(a, b) < 0.02,
  radii: (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= Math.max(2, 0.15 * Math.max(a, b)),
  controls: (a, b) => Math.abs(a - b) <= 4,
  icons: (a, b) => { const [x, y] = [dims(a), dims(b)]; return Math.abs(x[0] - y[0]) <= 2 && Math.abs(x[1] - y[1]) <= 2 },
}
// Type sizes snap to the standard scale (Tailwind's) unless .hairy-styles.json gives one.
const TYPE = [12, 14, 16, 18, 20, 24, 30, 36, 48, 60, 72, 96, 128]
const gap = (key, a, b) => key === 'colors' ? colorGap(a, b) : key === 'icons' ? Math.abs(dims(a)[0] - dims(b)[0]) + Math.abs(dims(a)[1] - dims(b)[1]) : Math.abs(a - b)
function condense(runs) {
  const out = {}
  for (const c of CATS) {
    const uses = new Map()
    for (const r of runs) for (const [v, e] of r.tallies[c.key]) uses.set(v, (uses.get(v) ?? 0) + e.n)
    const byUse = [...uses].sort((a, b) => b[1] - a[1]).map(([v]) => v)
    const map = new Map()
    const snap = (v, to) => { if (to !== undefined && to !== v && !kept(c.key, v)) map.set(v, to) }
    const declared = Array.isArray(config.scale?.[c.key]) ? config.scale[c.key].map(s => c.key === 'icons' ? String(s) : s) : null
    const scale = declared ?? (c.key === 'sizes' ? TYPE : null)
    // Halfway between two steps, the value goes to the step the site uses more, then the larger.
    const closer = v => (a, b) => {
      const d = gap(c.key, v, b) - gap(c.key, v, a), ua = uses.get(a) ?? 0, ub = uses.get(b) ?? 0
      return d < 0 || (d === 0 && (ub > ua || (ub === ua && b > a))) ? b : a
    }
    if (scale?.length) {
      for (const v of byUse) {
        const steps = scale.filter(s => typeof s === typeof v)
        if (scale.includes(v) || !steps.length || (!declared && v > 128)) continue
        snap(v, steps.reduce(closer(v)))
      }
    } else if (c.key === 'weights') {
      for (const v of byUse) if (!WEIGHTS.includes(v)) snap(v, v === 600 ? 700 : WEIGHTS.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a))
    } else if (c.key === 'spacing') {
      for (const v of byUse) {
        if (typeof v !== 'number' || Math.abs(v) <= 2 || v % 4 === 0) continue
        const a = Math.abs(v), s = Math.sign(v), lo = Math.floor(a / 4) * 4, hi = lo + 4
        const to = a - lo < hi - a ? lo : a - lo > hi - a ? hi : (uses.get(s * lo) ?? 0) > (uses.get(s * hi) ?? 0) ? lo : hi
        snap(v, s * (to || 4))
      }
    } else if (CLOSE[c.key]) {
      const targets = []
      for (const v of byUse) {
        const near = kept(c.key, v) ? [] : targets.filter(t => CLOSE[c.key](v, t))
        if (near.length) snap(v, near.reduce((a, b) => gap(c.key, v, b) < gap(c.key, v, a) ? b : a))
        else targets.push(v)
      }
    }
    if (map.size) out[c.key] = { before: uses.size, after: new Set(byUse.map(v => map.get(v) ?? v)).size, map: [...map].sort((a, b) => order(c.key, a[0], b[0])) }
  }
  return out
}

// Where a stray is written: an arbitrary utility class like text-[15px], else the value written
// by hand (font-size: 15px, #a3a3a3), else a stylesheet selector for one of its classes.
const CODE = ['*.css', '*.scss', '*.sass', '*.less', '*.html', '*.vue', '*.svelte', '*.astro', '*.js', '*.jsx', '*.ts', '*.tsx', '*.mjs', '*.cjs', '*.mdx']
const STYLES = ['*.css', '*.scss', '*.sass', '*.less', '*.html', '*.vue', '*.svelte', '*.astro']
// This script is left out of the search, since a copy of it vendored into a repo for CI is full of example values.
const self = () => { const r = path.relative(repo, fileURLToPath(import.meta.url)); return r.startsWith('..') ? [] : [`:!${r}`] }
function grep(fixed, needles, globs = CODE) {
  if (!repo || !needles.length) return []
  try {
    const out = execFileSync('git', ['-C', repo, 'grep', '-n', '-I', '-i', '--untracked', fixed ? '-F' : '-E', ...needles.flatMap(n => ['-e', n]), '--', ...globs, ':!*.min.*', ':!*.map', ...self()], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 << 20 })
    return [...new Set(out.split('\n').map(l => l.match(/^(.+?):(\d+):/)).filter(Boolean).map(m => `${m[1]}:${m[2]}`))]
  } catch { return [] }
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A class without its variants: md:hover:text-[15px] is text-[15px]. Colons inside brackets stay.
const bare = k => { const i = k.indexOf('['), cut = (i < 0 ? k : k.slice(0, i)).lastIndexOf(':'); return cut < 0 ? k : k.slice(cut + 1) }
function literals(unit, v) {
  if (unit === 'colors') {
    const hex = String(v).split(' ')[0].slice(1)
    const short = /^(.)\1(.)\2(.)\3$/.test(hex) ? `|#${hex[0]}${hex[2]}${hex[4]}` : ''
    return [`(#${hex}${short})([^0-9a-f]|$)`]
  }
  if (typeof v !== 'number') return []
  if (unit === 'weights') return [`font-weight:[[:space:]]*${v}([^0-9]|$)`, `fontWeight:[[:space:]]*['"]?${v}([^0-9]|$)`]
  const prop = { sizes: 'font-size', spacing: '(padding|margin|gap|row-gap|column-gap|inset)[a-z-]*', radii: 'border-[a-z-]*radius', controls: '(min-)?height' }[unit]
  if (!prop) return []
  const rem = +(v / 16).toFixed(4) === v / 16 ? `|${esc(String(v / 16))}rem` : ''
  const js = { sizes: 'fontSize', radii: 'borderRadius', controls: 'height' }[unit]
  return [`${prop}:([^;]*[^0-9.])?(${esc(String(v))}px${rem})`, ...(js ? [`${js}:[[:space:]]*['"]?${esc(String(v))}(px)?['"]?([^0-9.]|$)`] : [])]
}
function sourceOf(c, s) {
  const r = s.samples.find(x => !/^(html|body)$/.test(x.tag)) ?? s.samples[0]
  const inherited = { sizes: 'size', colors: 'color', weights: 'weight' }[c.key]
  const classes = [...new Set([...(r.cls ?? '').split(' '), ...(inherited ? (r.t?.from?.[inherited] ?? '').split(' ') : [])].filter(Boolean).map(bare))]
  const utilities = classes.filter(k => c.hint?.test(k) && (k.includes('[') || (c.key === 'weights' && /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/.test(k))))
  const selectors = classes.filter(k => /^[a-z_-][a-z0-9_-]*$/i.test(k)).slice(0, 8).map(k => `\\.${esc(k)}([^a-z0-9_-]|$)`)
  for (const [fixed, needles, globs] of [[true, utilities], [false, literals(c.key, s.value)], [false, selectors, STYLES]]) {
    const hits = grep(fixed, needles, globs)
    if (hits.length) return hits
  }
  return []
}

const { chromium } = await loadPlaywright()
const launch = flags.gpu ? { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {}
const browser = await chromium.launch(launch).catch(first => chromium.launch({ ...launch, channel: 'chrome' }).catch(() => { throw first }))
fs.mkdirSync(outDir, { recursive: true })
// Each run clears the screenshots it writes, so an old run's boxes are never read as this one's.
for (const f of fs.readdirSync(outDir)) if (/^(.+-)?(phone|desktop)-(night|day)\.png$|^\.raw-/.test(f)) fs.rmSync(path.join(outDir, f), { force: true })

// --base is a units.json from an earlier run (shot before). Without a readable one, it acts as --quiet.
let base = null
try { if (flags.base) base = JSON.parse(fs.readFileSync(flags.base, 'utf8')) } catch {}
if (!base?.views || !base?.strays) base = null
const quiet = flags.quiet || (flags.base && !base)

const combos = views.flatMap(v => themes.map(t => ({ v, t, label: `${v}·${t}` })))
const linkView = combos.find(c => c.v === 'desktop') ?? combos[0]

// One page in every view at once. Each view is measured and shot plain; the boxes are drawn
// later, once the strays across every page and view are known.
async function measurePage(url, i) {
  const runs = await Promise.all(combos.map(async ({ v, t, label }) => {
    const [w, h] = SIZES[v]
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: THEMES[t], isMobile: v === 'phone', hasTouch: v === 'phone' })
    try {
      const page = await ctx.newPage()
      let status = '?'
      try {
        const res = await page.goto(url, { waitUntil: 'load', timeout: 30000 })
        status = res?.status?.() ?? status
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
      } catch (e) {
        console.error(`${label} ${url}: ${e.message.split('\n')[0]}`)
        return null
      }
      // Sites with a data-theme toggle ignore prefers-color-scheme; set it too.
      await page.evaluate(t => document.documentElement.dataset.theme ??= t, THEMES[t]).catch(() => {})
      if (flags.click) await page.click(flags.click, { timeout: 5000 }).catch(e => console.error(`${label}: click ${e.message.split('\n')[0]}`))
      await page.waitForTimeout(wait)
      const data = await page.evaluate(collect, 40)
      const found = budget > 1 && label === linkView.label ? await page.evaluate(links) : []
      let raw = null
      if (!quiet) {
        raw = path.join(outDir, `.raw-${i}-${label.replace('·', '-')}.png`)
        await page.screenshot({ path: raw, fullPage: true, animations: 'disabled', clip: { x: 0, y: 0, width: data.vw, height: Math.min(data.height, 6000) } })
      }
      return { label, status, ...data, found, raw }
    } finally {
      await ctx.close()
    }
  }))
  return runs.filter(Boolean)
}

const pages = []
try {
  const seen = new Set(named.map(pathOf)), templates = new Set()
  const queue = [...named]
  while (queue.length && pages.length < budget) {
    const url = queue.shift()
    const runs = await measurePage(url, pages.length)
    if (!runs.length) continue
    pages.push({ url, path: pathOf(url), runs })
    if (budget > 1) for (const p of nextPages(runs.flatMap(r => r.found), seen, templates)) queue.push(new URL(p, url).href)
  }

  // Each view's elements from every page together, so a unit is counted once across the site.
  const runs = combos.map(c => {
    const found = pages.flatMap(pg => pg.runs.filter(r => r.label === c.label).map(r => [pg, r]))
    if (!found.length) return null
    const recs = found.flatMap(([pg, r]) => r.recs.map(rec => ({ ...rec, page: pg.path })))
    return { label: c.label, status: found[0][1].status, recs, tallies: tally(recs) }
  }).filter(Boolean)

  if (!runs.length) {
    console.error(`could not load ${start}`)
    process.exitCode = 2
  } else {
    // Strays, merged across views: one finding per unit. Near another unit in any view beats once.
    const merged = new Map(), keptHere = new Set()
    for (const run of runs) {
      for (const s of findStrays(run.label, run.tallies)) {
        const key = `${s.cat}|${s.value}`
        if (kept(s.cat, s.value)) { keptHere.add(key); continue }
        const m = merged.get(key) ?? merged.set(key, { ...s, views: [], samples: [] }).get(key)
        if (s.kind === 'near' && (m.kind !== 'near' || s.near.n > m.near.n)) Object.assign(m, { kind: 'near', near: s.near, snap: null })
        m.views.push(run.label)
        m.n = Math.max(m.n, s.n)
        for (const r of s.recs) if (!m.samples.some(x => x.sel === r.sel && x.page === r.page && x.view === run.label)) m.samples.push({ ...r, view: run.label })
      }
    }
    const catIndex = Object.fromEntries(CATS.map((c, i) => [c.key, i]))
    const strays = [...merged.values()].sort((a, b) => (a.kind === 'near' ? 0 : 1) - (b.kind === 'near' ? 0 : 1) || catIndex[a.cat] - catIndex[b.cat] || order(a.cat, a.value, b.value))
    strays.forEach((s, i) => { s.no = i + 1 })

    // Against a baseline, only views measured both times are compared: units that appeared or
    // went, strays that are new and strays that are gone. Only the new strays get boxes.
    const both = l => !!base?.views[l] && runs.some(r => r.label === l)
    const same = (s, b) => s.cat === b.unit && s.value === b.value
    const fresh = base ? strays.filter(s => s.views.some(both) && !base.strays.some(b => same(s, b))) : strays
    const fixed = base ? base.strays.filter(b => b.views.some(both) && !strays.some(s => same(s, b))) : []
    const deltas = []
    if (base) for (const c of CATS) for (const r of runs.filter(r => both(r.label))) {
      const was = (base.views[r.label].values[c.key] ?? []).map(e => e.value), now = r.tallies[c.key].map(([v]) => v)
      const added = now.filter(v => !was.includes(v)), gone = was.filter(v => !now.includes(v))
      if (added.length || gone.length) deltas.push({ unit: c.key, view: r.label, before: was.length, after: now.length, added, gone })
    }
    if (!quiet) for (const s of fresh.slice(0, 40)) s.source = sourceOf(CATS[catIndex[s.cat]], s)
    const plan = base || quiet ? null : condense(runs)

    // The boxes go onto the plain screenshots now that the strays are known.
    const multi = pages.length > 1
    const shots = []
    for (const pg of pages) for (const r of pg.runs) {
      if (!r.raw) continue
      // The html and body boxes are the whole page; their strays are listed, not drawn.
      const boxes = fresh.flatMap(s => s.samples.filter(x => x.view === r.label && x.page === pg.path && !/^(html|body)$/.test(x.tag)).slice(0, 12).map(x => ({ n: s.no, x: x.x, y: x.y, w: x.w, h: x.h })))
      if (!boxes.length && (base || multi)) { fs.rmSync(r.raw, { force: true }); continue }
      const file = path.join(outDir, `${multi ? slug(pg.path) + '-' : ''}${r.label.replace('·', '-')}.png`)
      if (boxes.length) { await annotate(r.raw, boxes, file); fs.rmSync(r.raw, { force: true }) }
      else fs.renameSync(r.raw, file)
      shots.push(path.relative(process.cwd(), file))
    }

    const labels = runs.map(r => r.label)
    const groupName = set => {
      if (set.length === labels.length) return 'all'
      for (const v of views) if (set.length === themes.length && set.every(l => l.startsWith(v + '·'))) return v
      for (const t of themes) if (set.length === views.length && set.every(l => l.endsWith('·' + t))) return t
      return set.join(', ')
    }

    const report = {
      url: name,
      pages: pages.map(p => p.path),
      views: Object.fromEntries(runs.map(r => [r.label, {
        status: r.status, elements: r.recs.length, inline: r.tallies.inline,
        units: Object.fromEntries(CATS.map(c => [c.key, r.tallies[c.key].length])),
        values: Object.fromEntries(CATS.map(c => [c.key, r.tallies[c.key].map(([v, e]) => ({ value: v, n: e.n, roles: e.roles }))])),
      }])),
      strays: strays.map(s => ({
        no: s.no, unit: s.cat, value: s.value, kind: s.kind, uses: s.n, roles: s.roles, near: s.near, snap: s.snap && { value: s.snap.value, uses: s.snap.n }, views: s.views, source: s.source,
        where: s.samples.slice(0, 20).map(r => ({ page: r.page, view: r.view, at: locate(CATS[catIndex[s.cat]], r), path: r.sel, class: r.cls, text: r.text, box: [r.x, r.y, r.w, r.h] })),
      })),
      kept: keptHere.size,
      config: configFile ? path.relative(process.cwd(), configFile) || '.hairy-styles.json' : undefined,
      plan: plan ?? undefined,
      shots,
      changes: base ? { base: base.url, units: deltas, strays: fresh.map(s => s.no), fixed: fixed.map(b => ({ unit: b.unit, value: b.value })) } : undefined,
    }
    fs.writeFileSync(path.join(outDir, 'units.json'), JSON.stringify(report, null, 1))

    const total = r => CATS.reduce((n, c) => n + r.tallies[c.key].length, 0)
    const w0 = Math.max(...CATS.map(c => c.label.length)) + 2
    const width = Math.max(80, Math.min(process.stdout.columns || 120, 140))
    const head = `units  ${name}${multi ? `  ${pages.length} pages` : ''}  ${runs.map(r => `${r.label} ${total(r)}`).join(' · ')}  ·  ${strays.length} strays`
    const row = s => {
      const c = CATS[catIndex[s.cat]]
      const full = `${c.one} ${s.value}`
      const unit = full.length > 30 ? full.slice(0, 29) + '…' : full
      const hint = s.kind === 'near' ? `near ${s.near.value} ×${s.near.n}` : s.snap ? `once, try ${s.snap.value}${s.snap.n ? ` ×${s.snap.n}` : ''}` : s.largest ? 'once, largest text' : 'once'
      const r = s.samples[0]
      const others = new Set(s.samples.map(x => `${x.page} ${x.sel}`)).size - 1
      const where = (multi ? `${r.page}  ` : '') + locate(c, r) + (others ? `  +${others} more` : '')
      const line = `${String(s.no).padStart(3)}  ${unit.padEnd(30)} ×${String(s.n).padEnd(4)} ${groupName(s.views).padEnd(14)} ${hint.padEnd(24)} ${where}`
      return s.source?.length ? `${line}\n     ↳ ${s.source.slice(0, 3).join(' · ')}${s.source.length > 3 ? ` +${s.source.length - 3} more` : ''}` : line
    }

    if (flags.json) {
      console.log(JSON.stringify(report, null, 1))
    } else if (quiet) {
      console.log(head + (flags.base ? `  (no baseline at ${path.relative(process.cwd(), path.resolve(flags.base))})` : ''))
    } else if (base) {
      const count = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : ''
      const list = vs => vs.slice(0, 8).join(' · ') + (vs.length > 8 ? ` +${vs.length - 8} more` : '')
      const distinct = key => new Set(deltas.flatMap(d => d[key].map(v => `${d.unit}|${v}`))).size
      const news = [count(distinct('added'), 'new unit', 'new units'), count(distinct('gone'), 'unit gone', 'units gone'), count(fresh.length, 'new stray', 'new strays'), count(fixed.length, 'stray fixed', 'strays fixed')].filter(Boolean)
      console.log(`units  ${news.join(' · ') || 'no new units or strays'}${base.url !== name ? `  (against ${base.url})` : ''}`)
      if (deltas.length) console.log('')
      for (const c of CATS) {
        const groups = new Map()
        for (const d of deltas.filter(d => d.unit === c.key)) {
          const line = `${d.before} → ${d.after}`.padEnd(10) + [d.added.length && `new ${list(d.added)}`, d.gone.length && `gone ${list(d.gone)}`].filter(Boolean).join('   ')
          groups.set(line, [...(groups.get(line) ?? []), d.view])
        }
        let first = true
        for (const [line, set] of groups) { console.log((first ? c.label : '').padEnd(w0) + groupName(set).padEnd(16) + line); first = false }
      }
      if (fresh.length) {
        console.log(`\nnew strays${shots.length ? ' (numbered on the screenshots)' : ''}`)
        for (const s of fresh.slice(0, 40)) console.log(row(s))
        if (fresh.length > 40) console.log(`  … ${fresh.length - 40} more in units.json`)
        if (shots.length) console.log(`\n${shots.join('\n')}`)
      }
    } else {
      console.log(head + '\n')
      if (multi) console.log(`pages  ${pages.map(p => p.path).join(' · ')}\n`)

      const cols = labels.map(l => Math.max(l.length, 4) + 2)
      console.log(''.padEnd(w0) + labels.map((l, i) => l.padEnd(cols[i])).join('') + 'bar')
      for (const c of CATS) {
        const cells = runs.map((r, i) => { const n = r.tallies[c.key].length; return `${n}${c.bar && n > c.bar ? '*' : ''}`.padEnd(cols[i]) })
        console.log(c.label.padEnd(w0) + cells.join('') + (c.bar ?? ''))
      }
      if (runs.some(r => CATS.some(c => c.bar && r.tallies[c.key].length > c.bar))) console.log('* over the bar')
      const inlineColors = Math.max(...runs.map(r => r.tallies.inline.colors.length)), inlineSizes = Math.max(...runs.map(r => r.tallies.inline.sizes.length))
      if (inlineColors || inlineSizes) console.log(`not counted: ${[inlineColors && `${inlineColors} colours`, inlineSizes && `${inlineSizes} type sizes`].filter(Boolean).join(' and ')} set in style attributes (data or script)`)

      console.log('')
      for (const c of CATS) {
        const groups = new Map()
        for (const r of runs) {
          const line = r.tallies[c.key].map(([v, e]) => `${v} ×${e.n}`).join(' · ')
          groups.set(line, [...(groups.get(line) ?? []), r.label])
        }
        let first = true
        for (const [line, set] of groups) {
          if (!line) continue
          const lead = (first ? c.label : '').padEnd(w0) + groupName(set).padEnd(16)
          first = false
          let out = lead, parts = 0
          for (const part of line.split(' · ')) {
            if (parts && out.length + part.length + 3 > width) { console.log(out); out = ' '.repeat(lead.length); parts = 0 }
            out += (parts ? ' · ' : '') + part
            parts++
          }
          console.log(out)
        }
      }

      console.log('')
      if (!strays.length) console.log('no strays: every unit is used more than once and none sits a hair from another')
      else {
        console.log(`strays (numbered on the screenshots${repo ? ', ↳ where they are written' : ''})`)
        for (const s of strays.slice(0, 40)) console.log(row(s))
        if (strays.length > 40) console.log(`  … ${strays.length - 40} more in units.json`)
      }
      if (keptHere.size) console.log(`${keptHere.size} more kept by ${report.config}`)

      const planned = CATS.filter(c => plan[c.key])
      if (planned.length) {
        console.log(`\ncondense${config.scale ? ` onto the scale in ${report.config}` : ''}  ${planned.map(c => `${c.label} ${plan[c.key].before} → ${plan[c.key].after}`).join(' · ')}`)
        for (const c of planned) {
          let out = c.label.padEnd(w0), parts = 0
          for (const [from, to] of plan[c.key].map) {
            const part = `${from} → ${to}`
            if (parts && out.length + part.length + 3 > width) { console.log(out); out = ' '.repeat(w0); parts = 0 }
            out += (parts ? ' · ' : '') + part
            parts++
          }
          console.log(out)
        }
      }
      console.log(`\n${[...shots, path.relative(process.cwd(), path.join(outDir, 'units.json'))].join('\n')}`)
    }
  }
} finally {
  await browser.close()
  served?.server.close()
}
