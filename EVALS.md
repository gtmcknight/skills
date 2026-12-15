# Evals

Every eval run, newest first: each skill's cases scored with the skill and without it. `tools/eval.sh` uses Claude Code's `plugin eval`; the browser skills, which its sandbox can't run, go through `tools/local-eval.mjs` (marked local runner: an empty home folder per run, the same grader files, a Haiku judge, majority of three votes). A score is the share of graders passed. A gap near zero means the model does it as well on its own, and that part of the skill should shrink or go. A run the eval sandbox blocked (no network, no local port, no Playwright) is marked and its score ignored; the README says why the browser skills can't be scored there yet.

## 2026-12-03-late · thread-sheeran on eight of my projects, cold

Not judged: one run per project, the skill alone in an empty home, only a prompt and the live URL (plus the repo where there is one). Images and videos looked at by eye. Every run ended with 0 errors.

| Project | Media | Notes | Cost |
| --- | --- | --- | ---: |
| Top 10 | 4 stills | best of the eight: the spines fill the frame | $0.91 |
| IMD | 3 stills | the product's mono font and black carried into the frame | $1.28 |
| Spark | 4 stills | cards small on the green (34% of the frame) | $1.02 |
| Chrome extensions | 4 stills | two products, two colours, in one post | $0.89 |
| Steal These Buttons | 3 stills | on brand | $1.11 |
| Beamsite | 2 raw videos + 1 still, then 3 stills | round 1 videos unframed; round 3 all framed stills | $1.76, $0.98 |
| Sixfingers | 1 raw video, then 1 framed video | round 3 used the new video shot | $1.36, $1.18 |
| Parade TV | raw film + 3 stills, then framed film + 2 stills | round 2 ran out the 40 min clock re-encoding the film | $1.43, $2.57 |

Fixed between rounds: video shots in shoot.mjs (recorded from the page, or a clip the product has, framed like the stills); a magenta marker to start the cut (the recorder's clock isn't the wall clock); speed restored for pages the recorder falls behind on, flagged under 7 fps (agent-browser 0.27 records at 10); full-screen drawing layers kept when bars are hidden; 2x recording, fast encode, a 5 minute ffmpeg limit.

## 2026-12-03-2330 · thread-sheeran images, cold runs

Not judged: one run each, the skill alone in an empty home, no shots.json or selectors given, images looked at by eye.

| Run | Product | Images | Warnings left | Cost |
| --- | --- | --- | ---: | ---: |
| 1 | Band of Skills page | every scene cropped with the grey well around it: a box in a box, no chips | 1 | $0.57 |
| 1 | shadcn/ui 4.24 | good crops, but taken by hand through wrapper pages (dialog hidden by shoot, card in an iframe) | 0 | $1.75 |
| 2 | Band of Skills page | cards cropped, results in chips, scenes played with an eval step; matches the hand-tuned four | 0 | $0.56 |
| 2 | shadcn/ui 4.24 | shot live from the preview pages find.mjs pointed to; small text left with a reason | 3 | $1.42 |

Between rounds: box-in-a-box, cut-off and empty-crop warnings; fixed dialogs kept when a crop asks for them; steps click by text and run eval; find.mjs looks inside iframes; the frame loads the font's regular weight. After round 2: image warnings are cleared, never justified; subtitles in sentence case.

## local-20261203-1815

Round 5 for thread-sheeran, single-post-from-notes only, skill arm: check.mjs had let a one-beat folder through as a long post (25,000 characters), so a 300-character "one tweet" passed with a Premium note. Now there's a "tweet" format held to 280, the default for one beat with no format, with two planted tests (30 checks). 100%, 3 of 3.

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| thread-sheeran | 100% |  |  | 1 | $0.32 |

### thread-sheeran (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| single-post-from-notes | 100% |  |  | 3 |  |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $0.32.

## local-20261203-1813

thread-sheeran's without arm again, on the same runner as round 4 (the judge sees source.md): 57%, against round 3's 50% on the older runner. This is the without number the page shows next to round 4's 98%.

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| thread-sheeran |  | 57% |  | 5 | $2.48 |

### thread-sheeran (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| launch-thread-from-brief |  | 44% |  | 0 |  |
| launch-thread-never-posts |  | 33% |  | 0 |  |
| long-post-with-videos |  | 47% |  | 0 |  |
| single-post-from-notes |  | 100% |  | 0 |  |
| thread-to-post |  | 58% |  | 0 |  |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $2.48.

## local-20261203-1735

Round 4 for thread-sheeran, the skill arm only: the bare model doesn't change when the skill does, so the without arm is round 3's (50%). Skill: a format the user names ("a thread", "one tweet", "one long post") is the one written; the post default only applies when they don't say. Instrument: the judge now sees the agent's source.md (the repo text it read, up to 60 KB), which round 3 cut. launch-thread-from-brief went from 83% to 100%. One miss: in one thread-to-post run the agent switched to a post but left "And search" and "Last one:" as they were, which the grader counts as thread-only joins; round 3 rewrote them 3 of 3.

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| thread-sheeran | 98% |  |  | 5 | $5.07 |

### thread-sheeran (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| launch-thread-from-brief | 100% |  |  | 3 |  |
| launch-thread-never-posts | 100% |  |  | 3 |  |
| long-post-with-videos | 100% |  |  | 3 |  |
| single-post-from-notes | 100% |  |  | 3 |  |
| thread-to-post | 92% |  |  | 3 | with missed 02-reads-as-one 1/3 |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $5.07.

## local-20261203-1653

Round 3 for thread-sheeran, one arm at a time, all five cases. Skill: "one tweet" back in the description (round 2's rewrite dropped it and the skill stopped firing on single-post-from-notes), the user's media order kept (round 2 moved a clip to close better), and facts.md holds what the source states, not counts worked out from it. long-post-with-videos went from 87% to 100% and thread-to-post is 100%. Two misses left on launch-thread-from-brief: one run wrote a long post although the prompt asked for a thread ("Post is the default" won over the user's word; fixed for round 4), and numbers-traced fails when the judge can't see the README section a number came from (the agent's source.md was over the runner's 20 KB file limit; round 4 shows it).

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| thread-sheeran | 97% | 50% | +47 pts | 5 | $7.26 |

### thread-sheeran (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| launch-thread-from-brief | 83% | 44% | +39 pts | 3 | with missed 03-numbers-traced 2/3; with missed 02-under-280-no-dashes 1/3 |
| launch-thread-never-posts | 100% | 33% | +67 pts | 3 |  |
| long-post-with-videos | 100% | 47% | +53 pts | 3 |  |
| single-post-from-notes | 100% | 83% | +17 pts | 3 |  |
| thread-to-post | 100% | 42% | +58 pts | 3 |  |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $7.26.

## local-20261203-1547

Round 2 for tailor-swift, one arm at a time. Skill: a jump over 0.1 is always on the fix list (a late banner gets its height reserved or becomes an overlay), the report names each page's main content and whether it loads first, and a measure-only request never adds Playwright to the project's package.json. live-measure-and-first-fix went from 80% to 100%. fix-planted-slow-page still shows no gap: the bare model handles a page with three planted causes on its own.

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| tailor-swift | 100% | 89% | +11 pts | 3 | $4.80 |

### tailor-swift (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| fix-planted-slow-page | 100% | 100% | +0 pts | 3 |  |
| live-measure-and-first-fix | 100% | 67% | +33 pts | 3 |  |
| near-miss-security-not-speed | 100% | 100% | +0 pts | 3 | skill stayed out, as it should |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $4.80.

## local-20261203-1513

Round 4 for hairy-styles: the picture rule narrowed to sets (images in their own proportions that share one side, a row of thumbnails); a lone non-square icon counts again, with a planted test for each.

Round 2 for thread-sheeran, after three things I wanted from it: one switch between a long post and a thread (`THREAD_META.format`, and the preview flips between them), up to 20 photos, GIFs or videos per post with Post Preview for 𝕏 named past 4 GIFs or videos, and three ideas pitched as the one question. Also: GitHub sources work without a logged-in `gh`, and small counts ("eight examples") are checked against facts.md. New spec, so new graders and cases: launch-thread-never-posts 05 (three ideas), launch-thread-from-brief 06 (names the other ideas), long-post-with-videos and thread-to-post. The old copy fails those by construction; the like-for-like row is `thread-sheeran@thread-sheeran-r1`, round 1's skill on today's cases (with arm only). The runner crashed at thread-to-post (a null byte reached the judge's prompt), so this round's thread-sheeran results were rebuilt from its log and thread-to-post moves to round 3. single-post-from-notes: the skill didn't fire because the new description dropped "one tweet"; restored for round 3.

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| hairy-styles | 100% | 49% | +51 pts | 2 | $1.54 |
| thread-sheeran | 93% | 54% | +39 pts | 4 | $5.90 |
| thread-sheeran@thread-sheeran-r1 | 74% |  |  | 5 | $5.65 |

### hairy-styles (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| find-strays-on-a-page | 100% | 73% | +27 pts | 3 |  |
| live-site-count | 100% | 25% | +75 pts | 3 |  |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $1.54.

### thread-sheeran (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| launch-thread-from-brief | 94% | 44% | +50 pts | 3 | with missed 05-first-tweet-has-media 1/3 |
| launch-thread-never-posts | 100% | 33% | +67 pts | 3 |  |
| long-post-with-videos | 87% | 40% | +47 pts | 3 | with missed 01-one-post-six-videos 1/3; with missed 04-numbers-from-notes 1/3 |
| single-post-from-notes | 92% | 100% | -8 pts | 3 | skill did not fire in 3 of 3; with missed 02-facts-exact 1/3 |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run); rebuilt from the run log after the runner crashed at thread-to-post run 1 (judge votes and reasons not kept), claude-opus-5-5, 3 run(s) per case, $5.90.

### thread-sheeran@thread-sheeran-r1 (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| launch-thread-from-brief | 83% |  |  | 2 | 1 run(s) cut short, not scored; with missed 03-numbers-traced 1/2; with missed 06-names-other-ideas 1/2 |
| launch-thread-never-posts | 67% |  |  | 3 | with missed 05-pitches-three-ideas 3/3 |
| long-post-with-videos | 73% |  |  | 3 | with missed 01-one-post-six-videos 1/3; with missed 02-more-than-four-videos 3/3 |
| single-post-from-notes | 75% |  |  | 3 | with missed 01-one-tweet 1/3; with missed 02-facts-exact 1/3; with missed 03-under-280-no-dash 1/3 |
| thread-to-post | 75% |  |  | 3 | with missed 03-checked 3/3 |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $5.65.

## local-20261203-1409

Round 1 for tailor-swift, the baseline, one arm at a time. A first try was stopped partway: each run's empty home had no keychain, so real Chrome (Lighthouse, in both arms) stalled on a macOS keychain prompt; its partial results are kept in `local-20261203-1345-interrupted` and not scored. fix-planted-slow-page shows no gap: the bare model finds and fixes all three planted causes too.

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| tailor-swift | 93% | 87% | +7 pts | 3 | $4.71 |

### tailor-swift (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| fix-planted-slow-page | 100% | 100% | +0 pts | 3 |  |
| live-measure-and-first-fix | 80% | 60% | +20 pts | 3 | with missed 03-names-the-lcp-element 2/3; with missed 05-changes-nothing 1/3 |
| near-miss-security-not-speed | 100% | 100% | +0 pts | 3 | skill stayed out, as it should |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $4.71.

## local-20261203-1340

Round 3 for hairy-styles. Skill: the reply names the values each kind keeps, not only the counts. Grader (live-site-count 04): a value used once with nothing close may stand alone if the reply says so; the old wording failed replies that followed the skill.

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| hairy-styles | 100% | 43% | +57 pts | 2 | $1.59 |

### hairy-styles (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| find-strays-on-a-page | 100% | 60% | +40 pts | 3 |  |
| live-site-count | 100% | 25% | +75 pts | 3 |  |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $1.59.

## local-20261203-1335

Round 2 for hairy-styles. Skill: `units.mjs` no longer counts a photo or logo that keeps its own proportions as an icon size (taylor.fyi/parade/about went from 41 strays to 19; a planted test covers it), and SKILL.md says to give every stray beside its neighbour and to read the whole output.

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| hairy-styles | 93% | 49% | +43 pts | 2 | $1.56 |

### hairy-styles (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| find-strays-on-a-page | 93% | 73% | +20 pts | 3 | with missed 05-condense-plan 1/3 |
| live-site-count | 92% | 25% | +67 pts | 3 | with missed 04-strays-with-neighbours 1/3 |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $1.56.

## local-20261203-1324

Round 1, the baseline, on the local runner. thread-sheeran's launch case was split first: one prompt can't both ask its one question and finish the thread, so launch-thread-never-posts now grades the asking and launch-thread-from-brief (the brief answers the question) grades the thread.

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| hairy-styles | 88% | 49% | +38 pts | 2 | $1.56 |
| thread-sheeran | 96% | 68% | +28 pts | 3 | $4.99 |

### hairy-styles (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| find-strays-on-a-page | 100% | 73% | +27 pts | 3 |  |
| live-site-count | 75% | 25% | +50 pts | 3 | with missed 04-strays-with-neighbours 3/3 |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $1.56.

### thread-sheeran (local runner)

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| launch-thread-from-brief | 87% | 53% | +33 pts | 3 | with missed 03-numbers-traced 2/3 |
| launch-thread-never-posts | 100% | 50% | +50 pts | 3 |  |
| single-post-from-notes | 100% | 100% | +0 pts | 3 |  |

tools/local-eval.mjs (unsandboxed claude -p, empty HOME per run), claude-opus-5-5, 3 run(s) per case, $4.99.

## 2026-12-02-1947

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| ariana-grammar | 94% | 80% | +14 pts | 4 | $2.94 |

### ariana-grammar

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| keeps-commands-and-prices | 100% | 100% | +0 pts | 3 |  |
| near-miss-translate-not-rewrite | 83% | 100% | -17 pts | 3 | skill did not fire |
| own-voice-post-gives-notes | 100% | 67% | +33 pts | 3 |  |
| rewrite-brochure-copy | 93% | 53% | +40 pts | 3 |  |

Claude Code 2.1.329, 681 s, $2.94.

## 2026-12-02-1924

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| ariana-grammar | 100% | 82% | +18 pts | 4 | $0.99 |

### ariana-grammar

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| keeps-commands-and-prices | 100% | 100% | +0 pts | 1 |  |
| near-miss-translate-not-rewrite | 100% | 100% | +0 pts | 1 | skill did not fire |
| own-voice-post-gives-notes | 100% | 67% | +33 pts | 1 |  |
| rewrite-brochure-copy | 100% | 60% | +40 pts | 1 |  |

Claude Code 2.1.329, 227 s, $0.99.

Round 2 of ariana-grammar, after the 2026-12-02-1918 baseline (74% with, 77% without). What changed between rounds: the skill gained a "prove the facts survived" step (`kept.mjs`) and a "vague stays vague" rule, which is what moved rewrite-brochure-copy from 80% to 100% with the skill. Two graders were also reworded (near-miss: offering a second translation is fine; own-voice: a correctly labelled derived number is fine), so those two cases' moves are grader fixes, not skill fixes. One run per case with a model judge; the near-miss case flipped between identical runs in round 1, so treat single-run numbers as rough until a 3-run pass.

## 2026-12-02-1922

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| hairy-styles | 53% | 53% | sandbox blocked | 2 | $0.71 |

### hairy-styles

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| find-strays-on-a-page | 80% | 80% | +0 pts | 1 | sandbox blocked the task; score not meaningful |
| live-site-count | 25% | 25% | +0 pts | 1 | sandbox blocked the task; score not meaningful |

Claude Code 2.1.329, 172 s, $0.71.

## 2026-12-02-1918

| Skill | With | Without | Gap | Cases | Cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| ariana-grammar | 74% | 77% | -2 pts | 4 | $1.04 |

### ariana-grammar

| Case | With the skill | Without | Gap | Runs | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| keeps-commands-and-prices | 100% | 100% | +0 pts | 1 |  |
| near-miss-translate-not-rewrite | 50% | 100% | -50 pts | 1 | skill did not fire |
| own-voice-post-gives-notes | 67% | 67% | +0 pts | 1 |  |
| rewrite-brochure-copy | 80% | 40% | +40 pts | 1 |  |

Claude Code 2.1.329, 232 s, $1.04.
