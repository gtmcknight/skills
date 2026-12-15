#!/usr/bin/env bash
# A finished four-tweet thread folder, with 1440 square stills made fresh.
set -eu
cp -R "$(dirname "$0")/files/." .
for f in 1-dark 2-export 3-search 4-keys; do
  ffmpeg -loglevel error -f lavfi -i "color=c=0x152238:s=1440x1440" -frames:v 1 -y "ledgerly-thread/$f.png"
done
