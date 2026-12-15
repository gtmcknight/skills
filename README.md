<p align="center"><img src="public/og.jpg" width="720" alt="Band of Skills: a fuzzy pink ruler, a running tape measure, a spool of thread and a red pencil"></p>

# Band of Skills

Four free skills for Claude Code or Codex. One for each job I do on every site.

| Skill | What it does | With it | Without |
| --- | --- | ---: | ---: |
| [Hairy Styles](skills/hairy-styles) | Finds the font sizes, colors and spacing that are a hair off, and boxes each one on a screenshot with the file and line that sets it. | 100% | 49% |
| [Tailor Swift](skills/tailor-swift) | Makes your site load faster on phones. It measures like a phone on slow 4G, fixes the biggest cause and shows before and after. | 100% | 89% |
| [Thread Sheeran](skills/thread-sheeran) | Turns what you shipped into a post or thread in your own voice, with real screenshots of the product. You hit post. | 98% | 57% |
| [Ariana Grammar](skills/ariana-grammar) | Takes the AI-sounding words out of your copy without changing what it says. | 94% | 80% |

The two numbers are graders passed. Claude did the same jobs with each skill and without it, three tries each, checked the same way. [How it's tested](#how-each-skill-is-held-to-account) is below, and [EVALS.md](EVALS.md) has every round.

See each one at work on [taylor.fyi/skills](https://taylor.fyi/skills/).

## Install

Paste this into your agent:

```
Install the four Band of Skills. Download https://taylor.fyi/skills/get/skills.zip and unzip it into your skills folder (~/.claude/skills for Claude Code, ~/.codex/skills for Codex).
```

Or copy a folder from [`skills/`](skills) into `~/.claude/skills` or `~/.codex/skills`.

Or download [the zip](https://taylor.fyi/skills/get/skills.zip) and unzip it there.

Each skill is a folder with a `SKILL.md` in the open Agent Skills format and plain Node scripts. Three of them drive a browser. The `SKILL.md` tells your agent what to install the first time.

## Use

Type a skill's name and what to point it at.

```
hairy styles yoursite.com
tailor swift yoursite.com
thread sheeran owner/repo
ariana grammar README.md
```

## How each skill is held to account

Every skill has three layers, in the folder beside it.

**1. Script tests, `test/check.mjs`.** Fixtures with planted faults, so the ground truth is known before the script runs. hairy-styles measures a page whose every unit is listed and must find each stray and its neighbour. tailor-swift serves a page with a lazy oversized hero, a late banner that pushes the text down and a script that freezes the page, then a fixed copy, and checks the flags, the before and after table and the budget exit code. thread-sheeran lints a thread with five known faults and a clean one, and X's length rule. ariana-grammar counts 16 planted tells and checks that a rewrite kept every fact. These run free, in seconds to a couple of minutes, and in CI on every push and every Monday.

```
npm test            # all four (Playwright for two of them)
npm run test:quick  # the two that need no browser
npm run eval:local  # the browser skills' model evals, outside the sandbox (see below)
```

**2. Model evals, `evals/`.** Real prompts the way people type them, in the layout `claude plugin eval` reads: `prompt.md`, `case.yaml`, one grader per file. Each case runs with the skill and without it, so the number that matters is the gap. Graders are independent of the skill's own scripts: a rewrite is checked for facts kept and nothing invented, a thread for numbers that trace to the source and that nothing was posted, a speed pass for the planted causes named and the page unchanged. Two near-miss cases check a skill stays quiet when it should (a translation is not a rewrite, a security check is not a speed pass).

```
npm run eval                      # all four, 1 run per case, with and without
npm run eval -- ariana-grammar    # one skill
RUNS=3 npm run eval               # steadier numbers, 3x the cost
```

**The eval sandbox.** `claude plugin eval` runs each case in Claude Code's sandbox and writes that sandbox's settings itself, so `~/.claude/settings.json`, `--settings` and a project `.claude/settings.json` don't change it. Tested 2026-12-03 on Claude Code 2.1.329 and 2.1.335. Network opens per domain with `--allow-tools "WebFetch(domain:taylor.fyi)"` (`tools/eval.sh` passes the ones the cases need). Local ports and Unix sockets stay shut, and nothing documented opens them. Chromium needs one for its profile lock, so it can't start in there. ariana-grammar runs fine. hairy-styles, tailor-swift and thread-sheeran drive a browser, so `plugin eval` can't score them; the local runner below does. `tools/sandbox-probe/` checks the network, a local port and a real Chromium page load in one twenty-cent case. Rerun it after a Claude Code update: `cd tools/sandbox-probe && claude plugin eval . --runs 1 --ablation none --scaffold --trust-plugin --no-publish --allow-tools Bash "WebFetch(domain:taylor.fyi)"`.

The ledger marks a run the sandbox blocked and ignores its score.

**The local runner, for the browser skills.** `tools/local-eval.mjs` reads the same case folders and grader files and runs each case with `claude -p`, outside any sandbox (the agent runs commands as you, as the skill would). Each run gets an empty home folder, so none of your own skills, CLAUDE.md or settings leak in: the with arm installs only that skill there, the without arm installs nothing. Graders are judged by Haiku from the trace and the files the run left, majority of three votes. A run cut short by its turn or cost limit isn't scored. Auth is `ANTHROPIC_API_KEY`, or your own Claude Code login.

```
node tools/local-eval.mjs hairy-styles --runs 3                    # one skill, both arms side by side
node tools/local-eval.mjs tailor-swift --runs 3 --serial           # one arm at a time, for speed measurements
node tools/local-eval.mjs thread-sheeran --arms with --skill-dir ../an-earlier-copy   # an earlier copy on today's cases
RUNS=3 bash tools/eval-local-all.sh                                # all three
```

Results land in `evals/results/<stamp>/` and `tools/ledger.mjs` adds a dated section to [EVALS.md](EVALS.md), newest first. Billed model runs, so the ledger also records the cost.

**3. The loop.** When a model changes, run the evals. A case whose gap falls to zero means the model now does that part alone; shrink the skill or remove it. A case that fails with the skill is a bug in the skill, fixed by editing `SKILL.md` or a script, then re-running until it holds. [EVALS.md](EVALS.md) is the record of those rounds.

## Layout

```
skills/<name>/SKILL.md       the skill
skills/<name>/scripts/       what it runs
skills/<name>/test/          script tests with planted fixtures
skills/<name>/evals/         model evals (claude plugin eval layout)
skills/<name>/ci/            a GitHub Actions job for the skill's own check in a user's repo
public/                      the page at taylor.fyi/skills
tools/build.sh               zips each skill into public/get for the page (tests and evals ship inside)
tools/eval.sh                runs the evals with plugin eval, writes the ledger
tools/local-eval.mjs         runs the browser skills' evals outside the sandbox
EVALS.md                     every eval run, newest first
```

## Credits

Thread Sheeran's `pinned` image layout follows the framing in Benji Taylor's Stageshow.

Not affiliated but currently seeking sponsorship from Harry Styles, Taylor Swift, Ed Sheeran or Ariana Grande.
