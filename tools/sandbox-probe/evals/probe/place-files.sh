#!/usr/bin/env bash
# Runs as you, outside the sandbox, in the case's working folder (its HOME is ..).
# The sandbox can't read your global node_modules or browser cache, so clone them in (APFS clones: instant, no extra disk).
set -eu
cp -R "$(dirname "$0")/files/." .
PW="$(dirname "$(command -v node)")/../lib/node_modules/playwright"
CACHE="/Users/$(id -un)/Library/Caches/ms-playwright"
mkdir -p node_modules ../Library/Caches/ms-playwright
cp -cR "$PW" node_modules/playwright 2>/dev/null || cp -R "$PW" node_modules/playwright
for b in "$CACHE"/chromium_headless_shell-* "$CACHE"/chromium-*; do [ -d "$b" ] && { cp -cR "$b" ../Library/Caches/ms-playwright/ 2>/dev/null || cp -R "$b" ../Library/Caches/ms-playwright/; }; done
echo "placed playwright and $(ls ../Library/Caches/ms-playwright | tr '\n' ' ')"
