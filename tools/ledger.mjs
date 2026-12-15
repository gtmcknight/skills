#!/usr/bin/env node
// Turns the JSON that `claude plugin eval` wrote into rows for EVALS.md: per skill and per case, the score with the
// skill, without it, and the gap, plus cost. Adds a dated section on top; never edits older ones. A run the sandbox
// blocked (no network, no local port, no Playwright) is marked, since its score says nothing about the skill. The
// section also says whether the without arm reached for some other installed skill, which would muddy the gap.
//   node tools/ledger.mjs evals/results/<stamp> [--rebuild]   (--rebuild: start EVALS.md over from this run alone)
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--'));
if (!dir || !fs.existsSync(dir)) { console.error('usage: node tools/ledger.mjs evals/results/<stamp>'); process.exit(1); }
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
// tools/local-eval.mjs writes <dir>/<skill>/summary.json instead (the browser skills, run outside plugin eval's sandbox).
const locals = fs.readdirSync(dir).filter((f) => fs.existsSync(path.join(dir, f, 'summary.json'))).sort();
if (!files.length && !locals.length) { console.error(`no results in ${dir}`); process.exit(1); }
const pct = (v) => (v == null ? '' : `${Math.round(v * 100)}%`);
const gap = (v) => (v == null ? '' : `${v >= 0 ? '+' : ''}${Math.round(v * 100)} pts`);

// What a run's trace shows: whether the sandbox refused something the task needed, and which skills were invoked.
function inspect(run) {
  const ev = run.graders?.[0]?.evidence || '';
  const blocked = /sandbox_violations|blocked-by-allowlist|user denied|listen EPERM|Operation not permitted/.test(ev);
  const skills = new Set();
  for (const line of ev.split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.type !== 'assistant') continue;
    for (const b of e.message?.content || []) if (b.type === 'tool_use' && b.name === 'Skill') skills.add(String(b.input?.skill || '').split(':').pop());
  }
  return { blocked, skills: [...skills] };
}

const summary = [], detail = [];
for (const f of files) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const skill = path.basename(f, '.json');
  detail.push(`### ${skill}`, '', '| Case | With the skill | Without | Gap | Runs | Notes |', '| --- | ---: | ---: | ---: | ---: | --- |');
  let anyBlocked = false;
  for (const c of d.cases) {
    const a = c.aggregates || {};
    const withRuns = (c.arms?.with || []).map(inspect), withoutRuns = (c.arms?.without || []).map(inspect);
    const blocked = [...withRuns, ...withoutRuns].some((r) => r.blocked);
    const other = withoutRuns.flatMap((r) => r.skills); // any skill at all: a globally installed copy of this one counts too
    const fired = withRuns.some((r) => r.skills.includes(skill));
    const notes = [blocked ? 'sandbox blocked the task; score not meaningful' : '', withRuns.length && !fired ? 'skill did not fire' : '', other.length ? `without arm used ${[...new Set(other)].join(', ')}` : ''].filter(Boolean).join('; ');
    anyBlocked ||= blocked;
    detail.push(`| ${c.name} | ${pct(a.score)} | ${pct(a.scoreWithout)} | ${gap(a.delta)} | ${withRuns.length} | ${notes} |`);
  }
  const without = d.cases.length ? d.cases.reduce((s, c) => s + (c.aggregates?.scoreWithout ?? 0), 0) / d.cases.length : null;
  summary.push(`| ${skill} | ${pct(d.aggregates?.overallScore)} | ${pct(without)} | ${anyBlocked ? 'sandbox blocked' : gap(d.aggregates?.meanDelta)} | ${d.cases.length} | $${(d.costUsd || 0).toFixed(2)} |`);
  detail.push('', `Claude Code ${d.claudeVersion}, ${d.durationSeconds} s, $${(d.costUsd || 0).toFixed(2)}.`, '');
}
for (const skill of locals) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, skill, 'summary.json'), 'utf8'));
  const ok = d.results.filter((r) => !r.error && (r.valid ?? r.stop === 'success'));
  const mean = (xs) => (xs.length ? xs.reduce((s, r) => s + r.score, 0) / xs.length : null);
  detail.push(`### ${skill} (local runner)`, '', '| Case | With the skill | Without | Gap | Runs | Notes |', '| --- | ---: | ---: | ---: | ---: | --- |');
  const cases = [...new Set(d.results.map((r) => r.c))];
  for (const c of cases) {
    const w = ok.filter((r) => r.c === c && r.arm === 'with'), wo = ok.filter((r) => r.c === c && r.arm === 'without');
    const bad = d.results.filter((r) => r.c === c && (r.error || !(r.valid ?? r.stop === 'success'))).length, quiet = w.filter((r) => !r.fired).length;
    const missed = {}; for (const r of w) for (const g of r.graders) if (!g.passed) missed[g.name] = (missed[g.name] || 0) + 1;
    const notes = [bad ? `${bad} run(s) cut short, not scored` : '', quiet ? (/^near-miss/.test(c) ? (quiet === w.length ? 'skill stayed out, as it should' : `skill fired in ${w.length - quiet} of ${w.length}, and shouldn't`) : `skill did not fire in ${quiet} of ${w.length}`) : (/^near-miss/.test(c) && w.length ? `skill fired in ${w.length} of ${w.length}, and shouldn't` : ''), ...Object.entries(missed).map(([g, n]) => `with missed ${g} ${n}/${w.length}`)].filter(Boolean).join('; ');
    const mw = mean(w), mwo = mean(wo);
    detail.push(`| ${c} | ${pct(mw)} | ${pct(mwo)} | ${mw != null && mwo != null ? gap(mw - mwo) : ''} | ${w.length} | ${notes} |`);
  }
  const mw = mean(ok.filter((r) => r.arm === 'with')), mwo = mean(ok.filter((r) => r.arm === 'without'));
  summary.push(`| ${skill} | ${pct(mw)} | ${pct(mwo)} | ${mw != null && mwo != null ? gap(mw - mwo) : ''} | ${cases.length} | $${(d.costUsd || 0).toFixed(2)} |`);
  detail.push('', `${d.harness}, ${d.model}, ${d.runs} run(s) per case, $${(d.costUsd || 0).toFixed(2)}.`, '');
}
const section = [`## ${path.basename(dir)}`, '', '| Skill | With | Without | Gap | Cases | Cost |', '| --- | ---: | ---: | ---: | ---: | ---: |', ...summary, '', ...detail].join('\n').trimEnd();

const ledger = 'EVALS.md';
const intro = '# Evals\n\nEvery eval run, newest first: each skill\'s cases scored with the skill and without it. `tools/eval.sh` uses Claude Code\'s `plugin eval`; the browser skills, which its sandbox can\'t run, go through `tools/local-eval.mjs` (marked local runner: an empty home folder per run, the same grader files, a Haiku judge, majority of three votes). A score is the share of graders passed. A gap near zero means the model does it as well on its own, and that part of the skill should shrink or go. A run the eval sandbox blocked (no network, no local port, no Playwright) is marked and its score ignored; the README says why the browser skills can\'t be scored there yet.';
const old = fs.existsSync(ledger) && !args.includes('--rebuild') ? fs.readFileSync(ledger, 'utf8').split(/\n(?=## )/).slice(1) : [];
fs.writeFileSync(ledger, [intro, section, ...old.map((r) => r.trimEnd())].join('\n\n') + '\n');
console.log(section);
