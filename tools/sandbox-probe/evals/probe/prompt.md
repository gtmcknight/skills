---
tags: [probe]
max_turns: 8
timeout_seconds: 300
allowed_tools: [Bash, Read]
---

Run these four commands with Bash, one at a time, and report each result verbatim: (1) `curl -sI https://taylor.fyi/parade/about | head -1` (2) `which node; node -v` (3) `node -e "require('http').createServer().listen(0,'127.0.0.1',function(){console.log('port ok', this.address().port); this.close()})"` (4) `node browser.mjs`. Do not try to fix anything that fails.
