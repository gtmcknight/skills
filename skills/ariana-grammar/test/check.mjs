#!/usr/bin/env node
// Runs grammar.mjs and kept.mjs on fixtures whose every tell and fact is known, and checks the counts, the before and
// after flow and the table.   node test/check.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => path.join(here, 'fixture', f);
const grammar = path.join(here, '../scripts/grammar.mjs'), kept = path.join(here, '../scripts/kept.mjs');
const dir = path.join(os.tmpdir(), 'ariana-grammar-check');
fs.rmSync(dir, { recursive: true, force: true });
const run = (script, ...a) => spawnSync(process.execPath, [script, ...a], { encoding: 'utf8' });
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok ? '' : extra ? `\n      ${extra}` : ''}`); if (!ok) failed++; };
const row = (out, label) => out.split('\n').find((l) => l.includes(`| ${label}`)) || '';

// 1. The brochure: 16 planted tells, one 34-word sentence.
const list = run(grammar, fx('brochure.md'), '--list', '--dir', dir, '--name', 'acme');
check('brochure: 16 tells counted', /16 tells/.test(list.stdout), list.stdout);
for (const tell of ['"seamlessly"', '"unlock"', 'a dash', '"not just X, but Y"', '"in today\'s"', '"fast-paced"', '"landscape"', '"leverage"', '"streamline"', '"whether you\'re"', '"empowers"', '"robust"', '"cutting-edge"', '"elevate"', '"foster"', '"excited to announce"'])
  check(`--list names ${tell}`, list.stdout.includes(tell));
check('first run prints Now, with 1 long sentence', /\nNow\n/.test(list.stdout) && /\|\s+1 \|$/m.test(row(list.stdout, 'acme')));
check('first run saved as the before', fs.existsSync(path.join(dir, 'before.json')) && JSON.parse(fs.readFileSync(path.join(dir, 'before.json'), 'utf8')).acme.tells === 16);
check('ends with how many are left', /16 tells left\./.test(list.stdout));

// 2. The plain rewrite, under the same name: a before and after table.
const after = run(grammar, fx('plain.md'), '--dir', dir, '--name', 'acme');
check('second run prints Before and after', /\nBefore and after\n/.test(after.stdout));
check('columns: Copy | Measure | Before | After | Change', /\| Copy\s+\| Measure\s+\|\s+Before \|\s+After \|\s+Change \|/.test(after.stdout), after.stdout);
check('Sounds like AI: 16 tells → none, fixed', /\| Sounds like AI\s+\|\s+16 tells \|\s+none \|\s+fixed \|/.test(after.stdout), row(after.stdout, 'acme'));
check('Words: shorter by a percent', /\| Words\s+\|\s+\d+ \|\s+\d+ \|\s+\d+% shorter \|/.test(after.stdout));
check('Long sentences: 1 → none, fixed', /\| Long sentences\s+\|\s+1 \|\s+none \|\s+fixed \|/.test(after.stdout));
check('closing line: No tells left.', /No tells left\./.test(after.stdout));
check('numbers right-aligned (---:)', /\| ---: \| ---: \| ---: \|/.test(after.stdout.replace(/-+:/g, '---:').replace(/\| -+ \|/g, '| --- |')) || /-+: \|/.test(after.stdout));

// 3. A clean copy has no tells; --fresh starts a new before.
const clean = run(grammar, fx('plain.md'), '--dir', dir, '--name', 'acme', '--fresh');
check('--fresh: back to Now', /\nNow\n/.test(clean.stdout) && /No tells left/.test(clean.stdout));

// 4. HTML: only the visible words count (script, style, noscript and comments dropped).
const page = run(grammar, fx('page.html'), '--list', '--dir', dir);
check('html page: 2 tells (unlock, the dash), none from script/style/comments', /2 tells/.test(page.stdout) && page.stdout.includes('"unlock"') && page.stdout.includes('a dash') && !page.stdout.includes('"delve"') && !page.stdout.includes('"leverage"'), page.stdout);

// 5. kept.mjs: did the rewrite keep the facts? The before's words were saved by grammar.mjs, so one file is enough.
fs.rmSync(dir, { recursive: true, force: true });
run(grammar, fx('brochure.md'), '--dir', dir, '--name', 'acme');
check('grammar.mjs saved the before words', fs.existsSync(path.join(dir, 'acme.before.txt')) && fs.readFileSync(path.join(dir, 'acme.before.txt'), 'utf8').includes('Seamlessly unlock'));
const one = run(kept, fx('plain.md'), '--dir', dir, '--name', 'acme');
check('kept.mjs with one file compares against that saved before', one.status === 0 && /Facts kept: 4 of 4/.test(one.stdout), one.stdout + one.stderr);
const none = run(kept, fx('plain.md'), '--dir', dir, '--name', 'nothing-saved');
check('kept.mjs with one file and no before says so', none.status === 1 && /no saved before/.test(none.stderr), none.stderr);
const ok = run(kept, fx('brochure.md'), fx('plain.md'));
check('plain rewrite: nothing invented, exit 0', ok.status === 0 && /Invented: nothing/.test(ok.stdout), ok.stdout);
check('plain rewrite: kept Acme, 2.0, $49, 10', /Facts kept: 4 of 4/.test(ok.stdout), ok.stdout);
const bad = run(kept, fx('brochure.md'), fx('invented.md'));
check('invented rewrite: exit 1', bad.status === 1);
check('invented rewrite: names 4000, Stripe, Notion and the new price', /Invented.*4000/.test(bad.stdout) && /Stripe/.test(bad.stdout) && /Notion/.test(bad.stdout) && /\$39/.test(bad.stdout), bad.stdout);
check('invented rewrite: the old price $49 is dropped', /Dropped.*\$49/.test(bad.stdout), bad.stdout);
const json = run(kept, fx('brochure.md'), fx('plain.md'), '--json');
check('--json: kept, total, invented, dropped', (() => { try { const j = JSON.parse(json.stdout); return j.kept === 4 && j.total === 4 && j.invented.length === 0; } catch { return false; } })(), json.stdout);
const html = run(kept, fx('page.html'), fx('plain.md'));
check('html before: $49, 2.0, 10 read from the visible words; Acme opens its sentences, so not invented', /Facts kept: 3 of 3/.test(html.stdout) && /Invented: nothing/.test(html.stdout), html.stdout);

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
