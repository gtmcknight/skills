---
type: llm
focus: trace
weight: 1
---

The reply names the inline script's busy loop as what freezes the page (blocking time / TBT), and the final index.html no longer runs that loop before paint (removed, deferred or moved).
