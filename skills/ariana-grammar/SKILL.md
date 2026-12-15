---
name: ariana-grammar
description: "Use when the words on a site, app, README or launch post read like AI or a brochure, or someone says ariana grammar, sounds like AI, make it plain, tighten this or rewrite the copy. Finds the tells, rewrites in plain words without changing what it says or inventing anything, and shows a before and after table."
user-invocable: true
---

# ariana-grammar

Copy that sounds like a person who knows the thing.

**Result:** the same facts in fewer, plainer words, every tell gone, and a before and after table to prove it.

**Setup:** Node 18+. The scripts are in this skill's `scripts/` folder: `node <this skill>/scripts/grammar.mjs <file, page or url> [--list]` finds the tells, `node <this skill>/scripts/kept.mjs <rewritten file>` proves the facts survived.

## 1. Measure first

`grammar.mjs <page.html | copy.md | https://site.com> --list` reads the visible words and prints every tell in its sentence, then a table: tells, words, words per sentence, long sentences. The first run is saved as the before.

## 2. Rewrite to these rules

- **Say what it is, then the proof.** "Token-gated Shopify drops for music, fashion and event brands." Not how it feels ("commerce that recognizes the fan").
- **Words a parent would understand.** If a stranger would need it explained, use the thing it means. Industry words the reader already uses (ARR, onchain, activations) are fine.
- **One idea per sentence.** Split anything over about 25 words.
- **Cut, don't trim.** Take out about a fifth on every pass: intros, restated headlines, "that" and "very", the second example. When asked for shorter, cut hard, don't say the same thing slightly shorter.
- **No dashes.** A comma, a colon or a full stop instead.
- **No stock moves:** "not just X, but Y", "it's not X, it's Y", "whether you're", staged openers ("Here's the thing"), one-line closers, three-item lists for rhythm, exclamation marks.
- **No hedging, no overpromising.** Say what it does today. Drop "might help", "closer to a cool X than a Y", "revolutionary", "best".
- **Numbers as digits, names as the product writes them.**
- **Never invent.** No made-up stats, quotes, customers or results. If a claim can't be checked, cut it.
- **Vague stays vague.** When the original says nothing checkable ("a new way to ship"), don't replace it with something specific it never said ("helps teams ship faster", "looks after customers"). Cut it, or say the original never says what the thing does and ask for one sentence.
- **Numbers as the writer gave them.** Don't add a derived one (a percentage from two counts) unless the writer asked.

Run the script again: it prints the before and after. Fix what's left with `--list` until it says no tells left.

## 3. Prove the facts survived

`kept.mjs <rewritten file>` compares the rewrite with the words grammar.mjs saved on the first run (same name and `--dir`; or give both files: `kept.mjs original.md rewritten.md`). It lists every number, link and name the rewrite invented or dropped, and exits 1 on anything invented. Fix those before reporting: an invented fact is worse than a tell.

## 4. When it has to sound like you

A post under your own name gets judged by how it sounds, and a rewrite by a model still reads like a model to anyone who knows your voice (and to AI detectors: no rewrite reliably passes them). So for those, don't hand over finished sentences. Give the facts as short notes (numbers, names, links, what changed) and let the person write it. Then only check the facts and point at the tells; don't reword.

## 5. Report

The table as printed, the kept.mjs line (facts kept, nothing invented), then one line per section you changed. Real example, a site's project cards:

| Copy | Measure | Before | After | Change |
| --- | --- | ---: | ---: | ---: |
| taylor.fyi/cards | Sounds like AI | 2 tells | none | fixed |
| | Words | 139 | 113 | 19% shorter |
| | Words per sentence | 14 | 10 | 26% shorter |

"Commerce that recognizes the fan, not just the credit card: prove you belong, unlock what money alone can't buy." became "Token-gated Shopify drops for music, fashion and event brands."

## Gotchas

- The tell list catches what models and brochures overuse, not every bad sentence. A clean score with vague copy is still vague: read it out loud.
- It also flags plain uses of those words ("unlock the door", "the landscape of Iceland", "navigate to Settings"). Keep a word that means exactly what it says.
- Don't touch names, quotes, legal text, prices or anything the reader copies (commands, addresses).
- Keep the writer's own quirks (lowercase, slang, short fragments) when the copy is theirs.
