#!/usr/bin/env bash
# Every browser skill through tools/local-eval.mjs: hairy-styles and thread-sheeran side by side (thread-sheeran one arm at a time: its runs write to /tmp), then tailor-swift alone
# with its arms one at a time (it measures speed, so nothing else should share the machine). Logs to $LOGS (default .).
#   RUNS=3 CAP=40 bash tools/eval-local-all.sh
set -u
cd "$(dirname "$0")/.."
L=${LOGS:-.}; R=${RUNS:-3}; C=${CAP:-40}
node tools/local-eval.mjs hairy-styles --runs "$R" --cap "$C" > "$L/hairy-styles.log" 2>&1 &
node tools/local-eval.mjs thread-sheeran --runs "$R" --serial --cap "$C" > "$L/thread-sheeran.log" 2>&1 &
wait
node tools/local-eval.mjs tailor-swift --runs "$R" --serial --cap "$C" > "$L/tailor-swift.log" 2>&1
echo done > "$L/DONE"
