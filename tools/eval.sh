#!/usr/bin/env bash
# Runs each skill's model evals with Claude Code's own runner, with the skill and without it (the ablation arm), and
# keeps the JSON under evals/results/<date>/. Real, billed model runs: about 2 arms x runs x cases per skill.
#   tools/eval.sh [skill ...] [-- extra claude flags]      default: all four, 1 run per case
set -euo pipefail
cd "$(dirname "$0")/.."
skills=(); extra=()
while [ $# -gt 0 ]; do case "$1" in --) shift; extra=("$@"); break;; *) skills+=("$1"); shift;; esac; done
[ ${#skills[@]} -eq 0 ] && skills=(ariana-grammar hairy-styles tailor-swift thread-sheeran)
stamp=$(date +%Y-%m-%d-%H%M); out=evals/results/$stamp; mkdir -p "$out"
CLAUDE=${CLAUDE_BIN:-claude}
for s in "${skills[@]}"; do
  echo "== $s"
  (cd "skills/$s" && env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT "$CLAUDE" plugin eval . --runs "${RUNS:-1}" --no-publish --trust-plugin --scaffold --allow-tools Write,Edit,Bash,WebFetch "WebFetch(domain:taylor.fyi)" "WebFetch(domain:api.fxtwitter.com)" "WebFetch(domain:pbs.twimg.com)" "WebFetch(domain:github.com)" "WebFetch(domain:api.github.com)" "WebFetch(domain:raw.githubusercontent.com)" --json "../../$out/$s.json" --report "../../$out/$s.html" --output-dir "../../$out/$s-raw" ${extra[@]+"${extra[@]}"}) || echo "   $s: exit $?"
done
node tools/ledger.mjs "$out"
