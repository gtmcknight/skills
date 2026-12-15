---
name: thread-sheeran
description: "Use when someone wants to post about something they shipped on X: a launch post, one tweet, one long post or a thread, with images, GIFs or video, or says thread sheeran. Reads what shipped, pitches three ideas to pick from, writes it in their own voice, crops real screenshots of the product into framed images, checks every number, and leaves a folder with a live X-style preview that switches between post and thread. Never posts."
---

# thread-sheeran

`/thread-sheeran <source> [@handle]` runs start to finish: read what shipped, pitch three ideas, then a finished folder. Sources: `owner/repo`, a repo or PR URL, a local path, several of these at once, optional `--days N`. Scripts live in this folder (`$KIT` below); run them with node 22+.

**First run on a machine:** `node $KIT/scripts/doctor.mjs`. Fix anything marked ✗ before going on (it prints the install command).

## 0. One question, and it comes after reading

Ask nothing before you've read the source, except the handle when you don't know it. The one question is the pitch (step 3): three ideas to pick from, in one message.

Skip the question when the user said "just do it", said not to ask, or already gave the angle and the words ("one tweet: we shipped dark mode..."): write the strongest idea and list the other two in a line each under it, so they can swap. After the pick, don't stop to check in until step 6; show the finished preview, not drafts along the way. Stop early only for a fact you can't verify or a source you can't read.

## 1. Voice

Voices live in `~/.thread-kit/voices/<handle>/`. Reuse `voice.md` if it's under 30 days old. Otherwise refresh it as below; if fxtwitter can't find the handle or its tweets, keep the saved `voice.md` whatever its age and tell the user it's stale:

1. Get seed tweets: 3 to 5 URLs of their own tweets they'd call typical (threads count; each expands to every tweet in it). Ask for them inside the pitch message (step 3), never as a question of their own; until they arrive, draft plain and fix the voice after. If Claude in Chrome is connected and they're logged in to x.com, you can collect instead: open `https://x.com/<handle>`, run `$KIT/scripts/collect-ids.js` in the page, save the IDs to a file. An X archive's `tweets.js` also works.
2. `node $KIT/scripts/voice.mjs <handle> <tweet urls...>` (or `--ids file`, or `--archive tweets.js`). Free: fxtwitter hydrates each one. It writes `tweets.json`, `avatar.jpg`, `stats.md`.
3. Read `stats.md` and write `voice.md`: casing, length, line breaks, how they open a thread and how they end one, words they use and never use, what their best posts share, and 5 of their tweets verbatim as exemplars. Rules come from what you measured. If the user has their own tone skill, it wins where they disagree.

With no tweets at all (a new account), write plain and specific in sentence case, and tell the user the voice is generic.

## 2. Story

1. `node $KIT/scripts/new.mjs <slug> --handle <handle> --title "<name>"` makes `<slug>-thread/` (on the Desktop, or `THREADS_DIR`) and opens the live preview. The page re-reads `thread.js` every second.
2. `node $KIT/scripts/source.mjs <source>... [--days N] --out <folder>`, then read `source.md`, the diff and the live product where it helps. Find what actually changed for a user, and the live URL that shows it (PR body, repo homepage, README, deploy previews).
3. Rank the beats: list every beat the source supports, rank them by what the reader gets from each. Every format keeps the top ones and drops the rest whole; show the cut beats in chat so the user can swap one back in.

   Formats (a format the user names, "a thread", "one tweet", "one long post", is the one you write; the default is only for when they don't say):
   - **Post** (the default; threads mostly exist for accounts without X Premium): one post with every beat. The first beat is the hook and has to work alone, because the timeline shows about 280 characters before "Show more". Up to 20 photos, GIFs or videos, each image one beat with its own headline. Past 280 characters it needs X Premium; say so, and offer the thread if they don't have it.
   - **One tweet** (a short post, or an account without Premium): the reveal and the payoff in 280 characters, the next beats in the images.
   - **Thread:** one tweet per beat, 280 each. 3: reveal, the strongest proof, the action. 10: room for the build story, a second audience's beat and the easter egg. If the source runs out at 7, stop at 7 and say so.

   Audience:
   - **Users:** what they can do now and what it gets them. Mechanism only where it changes what they get ("if a pool is too thin to take your whole bag, it says THIN"), never as its own beat.
   - **Builders:** the hard part, the trick, the numbers behind it. The product is the setup, the build is the story.
   - **Both:** lead with the user payoff, then one or two build beats marked by a turn ("how it works").
4. Name the bet for each idea in three lines: the reveal, who cares, the proof. Test every beat: would the reader you picked care? If the honest answer is "only the person who built it", cut it or rewrite it as what it gets them.

## 3. Pitch three

Three ideas that differ in kind, not in wording: a different angle, reader or format each. For example the user payoff as one post with six screenshots, the build story as a five-tweet thread, one surprising number as a short post with a GIF. For each: a name of two to four words, the format and length, the opening line exactly as it would post, and what the images show. Ask which one in one message (one AskUserQuestion call in Claude Code, each opening line as its option's preview); the user can also take one and mix in a beat from another. When there's no voice yet, the same message asks for 3 to 5 of their typical tweets. Save all three ideas in `ideas.md` in the folder.

## 4. Draft

Follow `references/playbook.md`. Write into `thread.js`: one entry per beat with `media` (planned filenames) and `text`, and `THREAD_META.format` set to `"post"`, `"tweet"` (one tweet, held to 280) or `"thread"`. A post joins the beats with a blank line and carries every image in order, so switching is that one field, and the preview's Post / Thread switch shows the other shape live. When the user switches, set the field, then reread the joins: a thread's tweets each stand alone, a post reads as one piece. One version of each tweet, your best; alternatives only if the user asks (`alts` shows them under the tweet). Every number and claim goes into `facts.md` with where you checked it, as the source states it: a count or a percentage you worked out yourself ("six things we shipped" from five bullets and a file name) isn't a fact until the user says it. Verify against the code, the chain or the API before it goes in a tweet.

## 5. Media

When the user gives their media in an order, post it in that order; suggest a different one in a line, don't make it. Files are numbered in posting order: `1-hero.png`, `2-anatomy.mp4`, … Stills and videos both come out of `shoot.mjs`, in one frame and one shape per set: never record or encode a video by hand. Show the real product, cropped to the one thing the tweet says, never a whole page: X shows images about 516 px wide, so page text must land at 29 px or more on the 1440 canvas.

Up to 20 photos, GIFs or videos per post; from two up, X lays them in a row that keeps each one's shape (the preview uses X's own sizing, from Post Preview for 𝕏). X's website takes only 4 GIFs or videos in a post: past that, the user posts with [Post Preview for 𝕏](https://chromewebstore.google.com/detail/post-preview-for-%F0%9D%95%8F/ikdbklgoggoopcefeldbpljoncbeklek), which posts up to 20 in this order. check.mjs says so; put it in the hand-off.

**Stills of a live page** (the default). The bar: images good enough that the user posts them as they come, without asking for changes.
1. **Shoot the designed parts first.** If the product has a marketing page with cards, scenes or illustrations, crop those: they were made to explain it. Crop the card itself (`"pad": 0`), not the coloured well it sits in: a rounded card with its own background stands on the frame by itself, so there is never a box inside a box, and a result pill beside it on the page goes in `chip`. A dialog, menu or toast opens with `steps` (`{ "click": "button", "text": "Get code" }`; `eval` for anything else) and crops like any card. When find.mjs says the text is inside an iframe, shoot the URL it prints. Every image comes out of shoot.mjs from the live page: no screenshots taken by hand, no wrapper pages, so a reshoot before posting still works. Raw app UI only when nothing is designed.
2. `node $KIT/scripts/find.mjs <url> "text you want in the shot"` lists the elements around that text at phone width, with selectors and sizes. Pick the smallest box that holds the whole point.
3. Add an entry to the folder's `shots.json` (format at the top of `scripts/shoot.mjs`):
   - `title`: what it is, the product's or feature's name.
   - `subtitle`: what it does, one short line (about eight words) in sentence case, taken from the post's own words. Never a paragraph: the post says the rest.
   - `chip`: when the image shows a result (a before and after, a count, a time), that result in the page's own words, value last: `{ "label": "Loads in", "value": "63% faster" }`.
   - `accent`: only when the features in one post have their own colours (one per skill, one per plan); otherwise the product's colour is read from its page.
   - `width: 320` when the element is a small card or scene: a narrower capture zooms it larger.
4. `node $KIT/scripts/shoot.mjs <folder> --out <scratch dir>` while tuning, then without `--out` for real. It captures at 4x, crops to the element and frames it: the app icon or mascot left of the name and its line at the top, then the product right under it, as large as the frame allows, on a tint of its colour, the chip on its corner. A post of two or more images is 1080×1620 (X shows that whole in a row, at 307×460), with every image's panel in the same place. It prints how much of the frame the product fills and how big its smallest text shows on X, and flags a subtitle over two lines or text under 12 px with the fix. A replaced image is kept in `.prev/`.
5. **Clear every flag shoot and check.mjs raise;** these are fixed, never explained away. Small text: `width: 320`, a tighter crop on the part that makes the point (the chart without its footnotes, three rows of a table, not ten), or one image instead of three (one shows at 516 px). A long subtitle: cut it. X crops a landscape image's sides in a row and shows two images at 256 px each, so a post has one image or three to four, never two.
6. Look at the images side by side at 516 px next to the product's own page. If the page looks better, the images are wrong: shoot the designed part, crop tighter, cut words. Take the numbers in the copy from what shoot printed.

Frame style comes from `shots.json` `style`: `"auto"` (the default) takes the product's own heading font (bold, sentence case), accent colour and app icon from its page; `"paper"` is warm white with mono caps; an object (`ground`, `ink`, `font` from Google Fonts, `caps`, `weight`) sets it by hand. `layout` is `"poster"` by default (framed by Benji Taylor's Stageshow rules: no box in a box, no gap above the product, one number big); `"pinned"` (the product runs off the bottom), `"studio"` and `"bleed"` exist for a product that needs them. `new.mjs` fills in the handle's saved style from `voices/<handle>/style.json` (a preset name or an object) when there is one; save one when a user settles on a look.

**Refresh before posting:** live numbers drift. Re-run `shoot.mjs`: it reshoots everything and prints each crop's text next to what it read last time. Update `thread.js` and `facts.md` where the numbers moved.

A browser frame with the address bar only when the URL itself is the point. Video for anything that moves (a scene that plays, a hover, live updates): a shot whose `out` ends in `.mp4`, with `"video": { "seconds": 6, "steps": [...] }`, records its crop on the live page and frames it like the stills (`steps` there run once the recording is under way, to start the scene: replay an animation, hover, type). A film or demo the product already has: `"video": { "file": "film.mp4", "from": 20, "seconds": 8 }`, with `url` for the frame's look. Keep a video to the seconds that show the point. No live page to shoot (a library, a CLI): use a terminal recording, the README's own images, or one still of the code that matters. Tooling and source files stay out of the thread folder so it only holds what gets posted.

## 6. Check and hand off

`node $KIT/scripts/check.mjs <folder>` until it reports 0 errors; clear or justify every warning (a number not in facts.md is a claim you haven't checked). Image warnings (small text, a box in a box, a crop cut off) are cleared, not justified. It writes `thread.txt`. Then give the folder path, list the cut beats, and paste the final copy in chat: one code block for a post, one per tweet for a thread. Never post or fill the composer: the user posts it themselves.

When the user edits a beat, edit `thread.js` (the page updates) and re-run check. When they cut one, renumber the files, `shots.json` and the array together.
