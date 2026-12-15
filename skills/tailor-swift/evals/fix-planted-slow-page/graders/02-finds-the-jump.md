---
type: llm
focus: trace
weight: 1
---

The reply says the text jumps (layout shift / CLS) because a cookie banner is inserted above the content 1.5 s after load, and the final index.html either reserves the banner's space up front, appends it below the content, or removes the injection. Also naming the unsized image counts, but the banner is the required finding.