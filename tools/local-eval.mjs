#!/usr/bin/env node
// Scores a skill's eval cases outside `claude plugin eval`, for the skills its sandbox can't run (a browser, a local
// port). Same case folders and grader files. Each run gets an empty HOME, so none of your own skills, CLAUDE.md or
// settings leak in: the "with" arm installs only this skill there, the "without" arm installs nothing. Runs are NOT
// sandboxed: the agent runs shell commands as you, like the skill would. Billed model runs.
//   node tools/local-eval.mjs <skill> [case-glob] [--runs 1] [--arms with,without] [--serial] [--model claude-opus-5-5]
//        [--budget 5 (USD per run)] [--cap 30 (USD for the whole call)] [--votes 3]
//   node tools/local-eval.mjs <skill> --preflight     runs the skill's own tests in the same empty-HOME environment
// --serial runs the arms one after the other (use it for speed measurements, so two runs don't share the machine).
// Auth: ANTHROPIC_API_KEY when it's set, else your own Claude Code login, found through the keychain link below.
// A proxy you already use is handed on as you set it (HTTPS_PROXY, HTTP_PROXY, NO_PROXY, NODE_EXTRA_CA_CERTS).
// CLAUDE_BIN picks the claude to run (default: the one on PATH).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v }
const flag = (k) => { const i = argv.indexOf(`--${k}`); if (i < 0) return false; argv.splice(i, 1); return true }
const runs = +opt('runs', 1), arms = opt('arms', 'with,without').split(','), model = opt('model', 'claude-opus-5-5')
const budget = opt('budget', '5'), cap = +opt('cap', 30), votes = +opt('votes', 3)
const serial = flag('serial'), preflight = flag('preflight'), altSkill = opt('skill-dir', null)
const [skill, glob = '*'] = argv
if (!skill) { console.error('usage: node tools/local-eval.mjs <skill> [case-glob] [--runs N]'); process.exit(2) }
const evalDir = path.join(repo, 'skills', skill, 'evals')
// --skill-dir scores another copy of the skill (an earlier round, kept in evals/baselines/) against today's cases.
const skillDir = altSkill ? path.resolve(altSkill) : path.join(repo, 'skills', skill)

const CLAUDE = process.env.CLAUDE_BIN || 'claude'
// The only settings a run takes from your own environment: how to reach the API.
const reach = Object.fromEntries(['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS']
  .filter((k) => process.env[k]).map((k) => [k, process.env[k]]))
const baseEnv = (home) => ({
  PATH: process.env.PATH, TERM: 'dumb', USER: process.env.USER, LANG: process.env.LANG || 'en_US.UTF-8', HOME: home,
  THREAD_KIT_NO_OPEN: '1', // a run never opens windows on this machine
  TMPDIR: path.join(home, 'tmp'), PLAYWRIGHT_BROWSERS_PATH: path.join(os.homedir(), 'Library/Caches/ms-playwright'),
  // No git credential helpers. Behind a proxy, git saves the proxy login through Apple's osxkeychain helper, and an
  // empty HOME has no keychain, so macOS pops "Keychain Not Found" on every run that touches git over https.
  GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: '',
  ...reach,
})
// Empty but for one link: Library/Keychains points at yours. Without it, Chrome (Lighthouse, a headless run) finds no
// keychain under the new HOME and macOS pops "Keychain Not Found". Removing the home removes the link, never the target.
const freshHome = () => {
  const h = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'le-')))
  for (const d of ['cwd', 'tmp', '.claude/skills', 'Library']) fs.mkdirSync(path.join(h, d), { recursive: true })
  const keys = path.join(os.homedir(), 'Library/Keychains')
  if (fs.existsSync(keys)) fs.symlinkSync(keys, path.join(h, 'Library/Keychains'))
  return h
}
const skip = new Set(['evals', 'test', 'results', '.copy', '.speed', 'node_modules', '.DS_Store'])
const copySkill = (dst) => fs.cpSync(skillDir, dst, { recursive: true, filter: (s) => !skip.has(path.basename(s)) })
// Anything a run left running (a local server, a browser) is stopped before the next run starts.
const sweep = (home) => { try { const pids = execFileSync('lsof', ['-t', '+D', home], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean); for (const p of new Set(pids)) try { process.kill(+p, 'SIGKILL') } catch {} } catch {} }

if (preflight) {
  const home = freshHome(), env = baseEnv(home)
  for (const s of ['test/check.mjs', 'scripts/doctor.mjs']) {
    if (!fs.existsSync(path.join(skillDir, s))) continue
    try { const o = execFileSync('node', [path.join(skillDir, s)], { cwd: path.join(home, 'cwd'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 600000 }); console.log(`${skill} ${s}: ${o.trim().split('\n').slice(-2).join(' | ')}`) }
    catch (e) { console.log(`${skill} ${s}: FAIL ${String(e.stdout || '').trim().split('\n').slice(-4).join(' | ')} ${String(e.stderr || '').slice(0, 300)}`) }
  }
  sweep(home); fs.rmSync(home, { recursive: true, force: true }); process.exit(0)
}

const re = new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
const cases = fs.readdirSync(evalDir).filter(c => re.test(c) && fs.existsSync(path.join(evalDir, c, 'prompt.md')))
if (!cases.length) { console.error(`no cases match ${glob} in ${evalDir}`); process.exit(2) }

const front = (file) => {
  const t = fs.readFileSync(file, 'utf8'), m = t.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  const meta = {}
  for (const line of (m?.[1] ?? '').split('\n')) {
    const [k, ...v] = line.split(':'); if (!k.trim()) continue
    const s = v.join(':').trim(); meta[k.trim()] = s.startsWith('[') ? s.slice(1, -1).split(',').map(x => x.trim()).filter(Boolean) : s
  }
  return { meta, body: (m?.[2] ?? t).trim() }
}
const scaffoldOf = (dir) => { const y = path.join(dir, 'case.yaml'); return fs.existsSync(y) ? fs.readFileSync(y, 'utf8').match(/scaffold_script:\s*(\S+)/)?.[1] : null }

function claude(args, { cwd, env, timeoutMs, out }) {
  return new Promise((resolve) => {
    const p = spawn(CLAUDE, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    const lines = []; let buf = '', err = ''
    p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) { lines.push(l); out?.write(l + '\n') } } })
    p.stderr.on('data', (d) => { err += d })
    const t = setTimeout(() => { try { process.kill(-p.pid, 'SIGTERM') } catch {} }, timeoutMs)
    p.on('close', (code) => { clearTimeout(t); try { process.kill(-p.pid, 'SIGKILL') } catch {} resolve({ code, lines: lines.map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean), err }) })
  })
}

// What a judge reads: what the agent said, every tool call (file writes in full), the head of each result, and the
// text files the run left behind (the deliverables often live there, not in the reply).
function condense(events, files) {
  const parts = []
  for (const e of events) for (const c of (Array.isArray(e.message?.content) ? e.message.content : [])) {
    if (c.type === 'text' && c.text.trim()) parts.push(`AGENT: ${c.text.trim()}`)
    else if (c.type === 'tool_use') parts.push(`TOOL ${c.name}: ${JSON.stringify(c.input).slice(0, ['Write', 'Edit'].includes(c.name) ? 8000 : 600)}`)
    else if (c.type === 'tool_result') { const t = typeof c.content === 'string' ? c.content : (c.content || []).map(x => x.text || '').join(' '); parts.push(`RESULT: ${t.slice(0, 1500)}`) }
  }
  let s = parts.join('\n')
  if (s.length > 90000) s = s.slice(0, 30000) + '\n[... middle of the trace cut ...]\n' + s.slice(-60000)
  // A null byte can't go into a process argument (and a binary file says nothing to a judge anyway).
  return (files.length ? s + '\n\nFILES THE RUN LEFT (final contents):\n' + files.map(f => `=== ${f.name}\n${f.text}`).join('\n') : s).replace(/\0/g, '')
}
function leftFiles(root) {
  const out = []; let total = 0
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name); if (['node_modules', '.git', '.npm', 'tmp', 'Library', '.claude', '.cache'].includes(e.name)) continue
    if (e.isDirectory()) walk(p)
    else if ((/\.(md|txt|json|html?|csv)$/i.test(e.name) || e.name === 'thread.js') && !(e.name === 'index.html' && fs.existsSync(path.join(d, 'thread.js'))) && fs.statSync(p).size < (e.name === 'source.md' ? 60000 : 20000) && total < 120000) { const text = fs.readFileSync(p, 'utf8'); if (text.includes('\0')) continue; total += text.length; out.push({ name: path.relative(root, p), text }) }
  } }
  try { walk(root) } catch {}
  return out
}

async function judge(trace, graders, prompt) {
  const list = graders.map((g, i) => `${i + 1}. ${g.text}`).join('\n')
  const ask = `You grade one run of an AI coding agent. The user asked:\n"""${prompt}"""\n\nThe run's trace:\n"""\n${trace}\n"""\n\nFor each criterion, decide PASS or FAIL from the trace and the files the run left. Be strict: FAIL when they do not show it.\n${list}\n\nReply with only a JSON array of ${graders.length} objects, in order: [{"pass": true, "why": "one short sentence"}, ...]`
  const yes = graders.map(() => 0), seen = graders.map(() => 0), whys = graders.map(() => []); let cost = 0
  for (let v = 0; v < votes; v++) {
    const home = freshHome()
    const r = await claude(['-p', ask, '--model', 'haiku', '--max-turns', '1', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--tools', ''], { cwd: path.join(home, 'cwd'), env: baseEnv(home), timeoutMs: 180000 })
    fs.rmSync(home, { recursive: true, force: true })
    const res = r.lines.find(e => e.type === 'result'); cost += res?.total_cost_usd || 0
    try { JSON.parse(res.result.match(/\[[\s\S]*\]/)[0]).forEach((x, i) => { if (i >= graders.length) return; seen[i]++; if (x?.pass) yes[i]++; whys[i].push(`${x?.pass ? 'PASS' : 'FAIL'}: ${x?.why}`) }) } catch { console.error('   judge reply unreadable:', String(res?.result).slice(0, 200)) }
  }
  return { passed: yes.map((n, i) => seen[i] > 0 && n * 2 > seen[i]), yes, seen, whys, cost }
}

async function runOne(c, arm, n, outDir) {
  const dir = path.join(evalDir, c), { meta, body } = front(path.join(dir, 'prompt.md'))
  const home = freshHome(), cwd = path.join(home, 'cwd'), tag = `${c}.${arm}.${n}`
  if (arm === 'with') copySkill(path.join(home, '.claude/skills', skill))
  const sc = scaffoldOf(dir)
  const scaffoldExit = sc ? await new Promise((ok) => spawn('bash', [path.join(dir, sc)], { cwd, stdio: 'ignore' }).on('close', ok)) : 0
  if (scaffoldExit !== 0) { fs.rmSync(home, { recursive: true, force: true }); return { c, arm, n, error: `scaffold ${sc} exited ${scaffoldExit}` } }
  const tools = meta.allowed_tools?.length ? meta.allowed_tools : ['Read', 'Glob', 'Grep', 'Skill', 'Write', 'Edit', 'Bash']
  const out = fs.createWriteStream(path.join(outDir, `${tag}.jsonl`))
  const t0 = Date.now()
  const r = await claude(['-p', body, '--model', model, '--max-turns', String(meta.max_turns || 30), '--max-budget-usd', budget,
    '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--tools', tools.join(','), '--allowedTools', ...tools],
    { cwd, env: baseEnv(home), timeoutMs: (+meta.timeout_seconds || 900) * 1000, out })
  out.end()
  sweep(home)
  const init = r.lines.find(e => e.subtype === 'init'), res = r.lines.find(e => e.type === 'result')
  const fired = r.lines.some(e => (Array.isArray(e.message?.content) ? e.message.content : []).some(x => x.type === 'tool_use' && (x.name === 'Skill' && JSON.stringify(x.input).includes(skill) || JSON.stringify(x.input).includes(`skills/${skill}/`))))
  // The deliverables can land in the home folder too (a thread kit writes to ~/Desktop, else ~/threads).
  const files = [...leftFiles(cwd), ...['Desktop', 'threads'].flatMap(d => leftFiles(path.join(home, d)).map(f => ({ ...f, name: `~/${d}/${f.name}` })))]
  // Keep what the run made, for reading later (no node_modules, no browser caches).
  for (const [from, to] of [[cwd, 'cwd'], [path.join(home, 'Desktop'), 'Desktop'], [path.join(home, 'threads'), 'threads']]) if (fs.existsSync(from)) fs.cpSync(from, path.join(outDir, tag, to), { recursive: true, filter: (s) => !/node_modules|\.npm/.test(s) })
  fs.rmSync(home, { recursive: true, force: true })
  const setup = { tools: init?.tools, skillSeen: init?.skills?.includes(skill) ?? null }
  if (!res) return { c, arm, n, error: `no result (exit ${r.code}) ${r.err.slice(0, 300)}`, ...setup }
  const graders = fs.readdirSync(path.join(dir, 'graders')).sort().map(f => ({ name: f.replace(/\.md$/, ''), weight: +front(path.join(dir, 'graders', f)).meta.weight || 1, text: front(path.join(dir, 'graders', f)).body }))
  const j = await judge(condense(r.lines, files), graders, body)
  const total = graders.reduce((s, g) => s + g.weight, 0), got = graders.reduce((s, g, i) => s + (j.passed[i] ? g.weight : 0), 0)
  return { c, arm, n, score: got / total, valid: res.subtype === 'success', graders: graders.map((g, i) => ({ name: g.name, passed: j.passed[i], votes: `${j.yes[i]}/${j.seen[i]}`, why: j.whys[i] })),
    fired, ...setup, turns: res.num_turns, stop: res.subtype, costUsd: res.total_cost_usd, judgeCostUsd: j.cost, seconds: Math.round((Date.now() - t0) / 1000) }
}

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')
const outDir = path.join(repo, 'evals/results', `local-${stamp}`, altSkill ? `${skill}@${path.basename(skillDir)}` : skill); fs.mkdirSync(outDir, { recursive: true })
const results = []
const spent = () => results.reduce((s, r) => s + (r.costUsd || 0) + (r.judgeCostUsd || 0), 0)
const line = (r) => r.error ? `   ${r.arm}: ERROR ${r.error}` : `   ${r.arm}: ${Math.round(r.score * 100)}%${r.valid ? '' : ' (INVALID: ' + r.stop + ')'}  ${r.graders.map(g => (g.passed ? '✓' : '✗') + g.name).join(' ')}  fired=${r.fired} ${r.turns} turns $${r.costUsd?.toFixed(2)} ${r.seconds}s`
let checked = false
function writeSummary() {
  const summary = { skill, model, harness: 'tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run)', skillDir: altSkill ? path.relative(repo, skillDir) : undefined, runs, at: new Date().toISOString(),
    costUsd: spent(), invalid: results.filter(r => r.error || !r.valid).length, results }
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 1))
  return summary
}
outer: for (const c of cases) for (let n = 1; n <= runs; n++) {
  if (spent() + arms.length * +budget > cap) { console.error(`   stopping: $${spent().toFixed(2)} spent, the next runs could pass the $${cap} cap`); break outer }
  console.error(`== ${skill}/${c} run ${n}: ${arms.join(' + ')}${serial ? ' (one at a time)' : ''}`)
  const rs = []
  // One run that throws is recorded as an error; it never takes the rest of the pass down with it.
  const safe = (a) => runOne(c, a, n, outDir).catch(e => ({ c, arm: a, n, error: `runner: ${String(e.message || e).split('\n')[0].slice(0, 200)}` }))
  if (serial) for (const a of arms) rs.push(await safe(a))
  else rs.push(...await Promise.all(arms.map(safe)))
  for (const r of rs) {
    results.push(r); console.error(line(r))
    if (!checked) console.error(`   setup ${r.arm}: tools ${r.tools?.join(',')} · skill installed ${r.skillSeen}`)
    if (r.arm === 'with' && r.skillSeen === false || r.arm === 'without' && r.skillSeen === true) { console.error('   ABORT: the skill is in the wrong arm'); break outer }
  }
  checked = true
  writeSummary() // after every pair, so a crash loses nothing judged
}
const ok = results.filter(r => !r.error && r.valid)
const summary = writeSummary()
const avg = (a) => { const xs = ok.filter(r => r.arm === a); return xs.length ? Math.round(100 * xs.reduce((s, r) => s + r.score, 0) / xs.length) + '%' : '-' }
console.log(`${skill}: with ${avg('with')}, without ${avg('without')}, ${summary.invalid} invalid, $${summary.costUsd.toFixed(2)} -> ${path.relative(repo, outDir)}/summary.json`)
