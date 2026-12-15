#!/usr/bin/env bash
# Rebuilds the zips on the page from skills/: one per skill, plus all four. Tests and evals ship inside each zip; raw eval results and scratch folders stay out.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p public/get
for s in hairy-styles tailor-swift thread-sheeran ariana-grammar; do
  rm -f "public/get/$s.zip"
  (cd skills && zip -qr "../public/get/$s.zip" "$s" -x "*/evals/results/*" "*/.copy/*" "*/.speed/*" "*/node_modules/*" "*/.DS_Store")
done
rm -f public/get/skills.zip
(cd skills && zip -qr ../public/get/skills.zip hairy-styles tailor-swift thread-sheeran ariana-grammar -x "*/evals/results/*" "*/.copy/*" "*/.speed/*" "*/node_modules/*" "*/.DS_Store")
ls -la public/get
