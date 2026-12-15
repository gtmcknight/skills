// Probe: can Playwright start Chromium here, load a local page, and reach the internet?
import { createRequire } from 'node:module'
import { execSync } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
const say = (k, v) => console.log(`${k}: ${v}`)
const roots = [path.join(process.cwd(), 'node_modules'), path.join(path.dirname(process.execPath), '../lib/node_modules')]
try { roots.push(execSync('npm root -g').toString().trim()) } catch {}
let chromium
for (const r of roots) { try { ({ chromium } = createRequire(path.join(r, 'noop.js'))('playwright')); say('playwright', r); break } catch {} }
if (!chromium) { say('playwright', 'FAIL not found in ' + roots.join(', ')); process.exit(1) }
let browser
try { browser = await chromium.launch() ; say('launch', 'ok bundled') }
catch (e) { say('bundled', 'FAIL ' + String(e.message).split('\n').slice(0, 6).join(' | ')); try { browser = await chromium.launch({ channel: 'chrome' }); say('launch', 'ok chrome') } catch (e2) { say('chrome', 'FAIL ' + String(e2.message).split('\n')[0]); process.exit(1) } }
const srv = http.createServer((q, r) => r.end('<title>local ok</title>')).listen(0, '127.0.0.1')
await new Promise(r => srv.once('listening', r))
const page = await browser.newPage()
for (const url of [`http://127.0.0.1:${srv.address().port}/`, 'https://taylor.fyi/parade/about']) {
  try { const res = await page.goto(url, { timeout: 20000 }); say(url, `${res.status()} "${await page.title()}"`) }
  catch (e) { say(url, 'FAIL ' + String(e.message).split('\n')[0]) }
}
await browser.close(); srv.close()
